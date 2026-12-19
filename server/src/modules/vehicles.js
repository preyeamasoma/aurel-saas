import { Router } from 'express';
import { z } from 'zod';
import { q, one, tx } from '../db.js';
import { fail, parse, required, text, money, date, param, insert, update, find, list, audit, notFound } from '../lib/core.js';
import { roles, canSeeCost } from '../lib/auth.js';
import { enforceLimit } from '../lib/plans.js';
import { upload, saveFile, sendFile } from '../lib/files.js';

const fields = {
  make: required(60), model: required(80), year: z.number().int().min(1900).max(2100),
  vin: required(30).transform((s) => s.toUpperCase()), colour: text(40), mileage: z.number().int().min(0).max(5_000_000),
  fuel: z.enum(['Petrol', 'Diesel', 'Hybrid', 'Electric']), transmission: z.enum(['Automatic', 'Manual']),
  condition: z.enum(['New', 'Used', 'Certified']), purchase_cost: money, asking_price: money,
  notes: text(2000), description: text(2000), acquired_on: date, status: z.enum(['available', 'in_repair']),
};
const createSchema = z.object(fields).partial().required({ make: true, model: true, year: true, vin: true, purchase_cost: true, asking_price: true });
const editSchema = z.object(fields).partial();

// one expense row mirrors the purchase price, so buying a car is counted exactly once
export async function syncPurchase(c, v, userId) {
  if (v.purchase_cost === 0) return q('DELETE FROM expenses WHERE vehicle_id=$1 AND is_purchase AND dealership_id=$2', [v.id, v.dealership_id], c);
  await q(`INSERT INTO expenses (dealership_id,category,amount,spent_on,vendor,vehicle_id,is_purchase,created_by)
    VALUES ($1,'Vehicle purchase',$2,$3,'',$4,true,$5) ON CONFLICT (vehicle_id) WHERE is_purchase DO UPDATE SET amount=$2, spent_on=$3`,
    [v.dealership_id, v.purchase_cost, v.acquired_on, v.id, userId], c);
}

const select = `SELECT v.*,
  (SELECT file_id FROM vehicle_photos p WHERE p.vehicle_id=v.id ORDER BY p.id LIMIT 1) AS photo_id,
  (COALESCE(v.sold_at::date, CURRENT_DATE) - v.acquired_on)::int AS days_in_stock,
  COALESCE((SELECT SUM(amount) FROM expenses e WHERE e.vehicle_id=v.id AND NOT e.is_purchase),0)::bigint AS extra_costs,
  (SELECT (d.price-d.discount) FROM deals d WHERE d.vehicle_id=v.id AND d.status='completed') AS sold_price
  FROM vehicles v WHERE v.dealership_id=$1`;

export function present(v, user) {
  const out = { ...v };
  if (!canSeeCost(user)) { delete out.purchase_cost; delete out.extra_costs; delete out.sold_price; return out; }
  out.profit = v.sold_price == null ? null : v.sold_price - v.purchase_cost - v.extra_costs;
  return out;
}

export const vehicleRouter = Router();

vehicleRouter.get('/', async (req, res) => {
  const params = [req.did];
  let sql = select;
  for (const key of ['status', 'make', 'fuel', 'condition']) {
    if (req.query[key]) { params.push(String(req.query[key])); sql += ` AND v.${key}=$${params.length}`; }
  }
  const sorts = { newest: 'x.created_at DESC, x.id DESC', price_low: 'x.asking_price ASC, x.id', price_high: 'x.asking_price DESC, x.id', year: 'x.year DESC, x.id', days: 'x.days_in_stock DESC, x.id' };
  const result = await list(req, { sql, params, search: ['make', 'model', 'vin', 'colour', 'year'], order: sorts[req.query.sort] || sorts.newest });
  result.rows = result.rows.map((v) => present(v, req.user));
  res.json(result);
});

vehicleRouter.get('/options', async (req, res) => {
  res.json(await q(`SELECT id, year||' '||make||' '||model AS label, status, asking_price FROM vehicles WHERE dealership_id=$1 ORDER BY make,model`, [req.did]));
});

vehicleRouter.get('/:id', async (req, res) => {
  const v = notFound(await one(`${select} AND v.id=$2`, [req.did, param(req)]), 'Vehicle');
  const photos = await q('SELECT id,file_id FROM vehicle_photos WHERE dealership_id=$1 AND vehicle_id=$2 ORDER BY id', [req.did, v.id]);
  const costs = canSeeCost(req.user) ? await q('SELECT id,category,amount,spent_on,vendor,is_purchase FROM expenses WHERE dealership_id=$1 AND vehicle_id=$2 ORDER BY spent_on,id', [req.did, v.id]) : undefined;
  res.json({ ...present(v, req.user), photos, costs });
});

const vinTaken = (e) => { if (e.constraint === 'vehicles_dealership_id_vin_key') fail(409, 'A car with this VIN already exists'); throw e; };

vehicleRouter.post('/', roles('manager'), async (req, res) => {
  const b = parse(createSchema, req.body);
  const v = await tx(async (c) => {
    await enforceLimit(c, req.did, 'vehicles');
    const row = await insert(c, 'vehicles', { ...b, dealership_id: req.did }).catch(vinTaken);
    await syncPurchase(c, row, req.user.id);
    await audit(c, req.user, 'created', 'vehicle', row.id, `${row.year} ${row.make} ${row.model}`);
    return row;
  });
  res.status(201).json(v);
});

vehicleRouter.put('/:id', roles('manager'), async (req, res) => {
  const b = parse(editSchema, req.body);
  const v = await tx(async (c) => {
    const old = await find('vehicles', req.did, param(req), c, true);
    if (b.status && b.status !== old.status && ['reserved', 'sold'].includes(old.status)) fail(409, 'This car is in a deal. Cancel the deal to change its status.');
    if (b.status && ['reserved', 'sold'].includes(old.status)) delete b.status;
    const row = await update(c, 'vehicles', req.did, old.id, b).catch(vinTaken);
    if (row.purchase_cost !== old.purchase_cost || row.acquired_on !== old.acquired_on) await syncPurchase(c, row, req.user.id);
    await audit(c, req.user, 'changed', 'vehicle', row.id, Object.keys(b).filter((k) => String(b[k]) !== String(old[k])).join(', '));
    return row;
  });
  res.json(v);
});

vehicleRouter.delete('/:id', roles('manager'), async (req, res) => {
  await tx(async (c) => {
    const v = await find('vehicles', req.did, param(req), c, true);
    const used = await one(`SELECT 1 FROM deals WHERE vehicle_id=$1 UNION ALL SELECT 1 FROM leads WHERE vehicle_id=$1 UNION ALL SELECT 1 FROM test_drives WHERE vehicle_id=$1
      UNION ALL SELECT 1 FROM enquiries WHERE vehicle_id=$1 UNION ALL SELECT 1 FROM expenses WHERE vehicle_id=$1 AND NOT is_purchase LIMIT 1`, [v.id], c);
    if (used) fail(409, 'This car has history (deals, leads or costs), so it cannot be deleted');
    const photos = await q('DELETE FROM vehicle_photos WHERE vehicle_id=$1 RETURNING file_id', [v.id], c);
    await q('DELETE FROM files WHERE id = ANY($1) AND dealership_id=$2', [photos.map((p) => p.file_id), req.did], c);
    await q('DELETE FROM expenses WHERE vehicle_id=$1 AND dealership_id=$2', [v.id, req.did], c);
    await q('DELETE FROM vehicles WHERE id=$1 AND dealership_id=$2', [v.id, req.did], c);
    await audit(c, req.user, 'deleted', 'vehicle', v.id, `${v.year} ${v.make} ${v.model}`);
  });
  res.json({ ok: true });
});

vehicleRouter.post('/:id/photos', roles('manager'), upload, async (req, res) => {
  const out = await tx(async (c) => {
    const v = await find('vehicles', req.did, param(req), c, true);
    const { n } = await one('SELECT COUNT(*)::int AS n FROM vehicle_photos WHERE vehicle_id=$1', [v.id], c);
    if (n >= 8) fail(400, 'A car can have up to 8 photos');
    const fileId = await saveFile(c, req.did, req.file);
    return insert(c, 'vehicle_photos', { dealership_id: req.did, vehicle_id: v.id, file_id: fileId });
  });
  res.status(201).json(out);
});
vehicleRouter.delete('/:id/photos/:photoId', roles('manager'), async (req, res) => {
  await tx(async (c) => {
    const p = notFound(await one('DELETE FROM vehicle_photos WHERE dealership_id=$1 AND vehicle_id=$2 AND id=$3 RETURNING file_id', [req.did, param(req), param(req, 'photoId')], c), 'Photo');
    await q('DELETE FROM files WHERE id=$1 AND dealership_id=$2', [p.file_id, req.did], c);
  });
  res.json({ ok: true });
});
vehicleRouter.get('/:id/photos/:fileId', async (req, res) => {
  const p = notFound(await one('SELECT file_id FROM vehicle_photos WHERE dealership_id=$1 AND vehicle_id=$2 AND file_id=$3', [req.did, param(req), param(req, 'fileId')]), 'Photo');
  await sendFile(res, req.did, p.file_id);
});
