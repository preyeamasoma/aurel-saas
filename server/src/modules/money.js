import { Router } from 'express';
import { z } from 'zod';
import { q, one, tx } from '../db.js';
import { fail, parse, required, text, money, date, optionalId, param, insert, update, find, list, audit } from '../lib/core.js';
import { roles } from '../lib/auth.js';
import { upload, saveFile, sendFile } from '../lib/files.js';

export const CATEGORIES = ['Repairs', 'Shipping', 'Clearing', 'Rent', 'Salaries', 'Marketing', 'Utilities', 'Other'];
const schema = z.object({
  category: z.enum(CATEGORIES), amount: money.min(1), spent_on: date, vendor: text(100).default(''),
  notes: text(500).default(''), vehicle_id: optionalId.default(null),
});

export const expenseRouter = Router();
expenseRouter.use(roles('manager', 'accountant'));
expenseRouter.get('/', async (req, res) => {
  const sql = `SELECT e.*, v.year||' '||v.make||' '||v.model AS vehicle FROM expenses e LEFT JOIN vehicles v ON v.id=e.vehicle_id WHERE e.dealership_id=$1`;
  res.json(await list(req, { sql, params: [req.did], search: ['category', 'vendor', 'vehicle', 'notes'], order: 'x.spent_on DESC, x.id DESC' }));
});
const editable = async (c, req) => {
  const e = await find('expenses', req.did, param(req), c, true);
  if (e.is_purchase) fail(409, 'This is a car purchase. Change the purchase cost on the car itself.');
  return e;
};
expenseRouter.post('/', async (req, res) => {
  const b = parse(schema, req.body);
  const row = await tx(async (c) => {
    if (b.vehicle_id) await find('vehicles', req.did, b.vehicle_id, c);
    const r = await insert(c, 'expenses', { ...b, dealership_id: req.did, created_by: req.user.id });
    await audit(c, req.user, 'created', 'expense', r.id, b.category);
    return r;
  });
  res.status(201).json(row);
});
expenseRouter.put('/:id', async (req, res) => {
  const b = parse(schema, req.body);
  const row = await tx(async (c) => {
    const e = await editable(c, req);
    if (b.vehicle_id) await find('vehicles', req.did, b.vehicle_id, c);
    await audit(c, req.user, 'changed', 'expense', e.id, b.category);
    return update(c, 'expenses', req.did, e.id, b);
  });
  res.json(row);
});
expenseRouter.delete('/:id', async (req, res) => {
  await tx(async (c) => {
    const e = await editable(c, req);
    await q('DELETE FROM expenses WHERE id=$1 AND dealership_id=$2', [e.id, req.did], c);
    if (e.receipt_file_id) await q('DELETE FROM files WHERE id=$1 AND dealership_id=$2', [e.receipt_file_id, req.did], c);
    await audit(c, req.user, 'deleted', 'expense', e.id, `${e.category} ${e.amount}`);
  });
  res.json({ ok: true });
});
expenseRouter.post('/:id/receipt', upload, async (req, res) => {
  await tx(async (c) => {
    const e = await find('expenses', req.did, param(req), c, true);
    const fileId = await saveFile(c, req.did, req.file, { pdf: true });
    await update(c, 'expenses', req.did, e.id, { receipt_file_id: fileId });
    if (e.receipt_file_id) await q('DELETE FROM files WHERE id=$1 AND dealership_id=$2', [e.receipt_file_id, req.did], c);
  });
  res.status(201).json({ ok: true });
});
expenseRouter.get('/:id/receipt', async (req, res) => {
  const e = await find('expenses', req.did, param(req));
  await sendFile(res, req.did, e.receipt_file_id);
});
