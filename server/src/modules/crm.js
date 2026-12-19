import { Router } from 'express';
import { z } from 'zod';
import { q, one, tx } from '../db.js';
import { fail, parse, required, text, id, optionalId, date, param, insert, update, find, list, audit, notFound } from '../lib/core.js';
import { roles } from '../lib/auth.js';

const emailOrBlank = z.union([z.literal(''), z.string().trim().toLowerCase().email('Enter a valid email')]);
const customerSchema = z.object({ name: required(100), email: emailOrBlank.default(''), phone: text(30).default(''), address: text(300).default(''), notes: text(2000).default('') });

export const customerRouter = Router();
customerRouter.use((req, res, next) => (req.method === 'GET' ? roles('manager', 'sales', 'accountant') : roles('manager', 'sales'))(req, res, next));

const hideNotes = (user, row) => { if (user.role === 'accountant') delete row.notes; return row; };

customerRouter.get('/', async (req, res) => {
  const out = await list(req, { sql: 'SELECT * FROM customers WHERE dealership_id=$1', params: [req.did], search: ['name', 'email', 'phone'], order: 'x.name, x.id' });
  out.rows.forEach((r) => hideNotes(req.user, r));
  res.json(out);
});
customerRouter.get('/options', async (req, res) => res.json(await q('SELECT id, name AS label FROM customers WHERE dealership_id=$1 ORDER BY name', [req.did])));

customerRouter.get('/:id', async (req, res) => {
  const c = hideNotes(req.user, await find('customers', req.did, param(req)));
  const role = req.user.role;
  const args = [req.did, c.id];
  const car = `v.year||' '||v.make||' '||v.model`;
  const history = {};
  if (role !== 'accountant') {
    history.enquiries = await q(`SELECT e.id,e.message,e.created_at, ${car} AS vehicle FROM enquiries e LEFT JOIN vehicles v ON v.id=e.vehicle_id WHERE e.dealership_id=$1 AND e.customer_id=$2 ORDER BY e.id DESC`, args);
    history.test_drives = await q(`SELECT t.id,t.starts_at,t.status, ${car} AS vehicle FROM test_drives t JOIN vehicles v ON v.id=t.vehicle_id WHERE t.dealership_id=$1 AND t.customer_id=$2 ORDER BY t.starts_at DESC`, args);
    const mine = role === 'sales' ? ` AND d.salesperson_id=${Number(req.user.id)}` : '';
    history.deals = await q(`SELECT d.id,d.status,d.price-d.discount AS price,d.created_at, ${car} AS vehicle FROM deals d JOIN vehicles v ON v.id=d.vehicle_id WHERE d.dealership_id=$1 AND d.customer_id=$2${mine} ORDER BY d.id DESC`, args);
  }
  if (role !== 'sales') history.payments = await q(`SELECT p.id,p.amount,p.method,p.paid_at,p.reversed_at,i.number FROM payments p JOIN invoices i ON i.id=p.invoice_id WHERE p.dealership_id=$1 AND i.customer_id=$2 ORDER BY p.id DESC`, args);
  res.json({ ...c, history });
});

const duplicates = (did, b, except = 0) => q(`SELECT id,name,email,phone FROM customers WHERE dealership_id=$1 AND id<>$5 AND
  (lower(name)=lower($2) OR ($3<>'' AND email=$3) OR ($4<>'' AND regexp_replace(phone,'\\D','','g')=regexp_replace($4,'\\D','','g'))) LIMIT 5`,
  [did, b.name, b.email, b.phone, except]);

customerRouter.post('/', async (req, res) => {
  const b = parse(customerSchema, req.body);
  if (!req.body.confirmDuplicate) {
    const found = await duplicates(req.did, b);
    if (found.length) return res.status(409).json({ error: `Possible duplicate: ${found.map((d) => `${d.name} (${d.phone || d.email || 'no contact'})`).join(', ')}`, duplicate: true });
  }
  const row = await tx(async (c) => {
    const r = await insert(c, 'customers', { ...b, dealership_id: req.did });
    await audit(c, req.user, 'created', 'customer', r.id, r.name);
    return r;
  });
  res.status(201).json(row);
});
customerRouter.put('/:id', async (req, res) => {
  const b = parse(customerSchema.partial(), req.body);
  // zod defaults would blank fields that were not sent
  for (const k of Object.keys(b)) if (!(k in req.body)) delete b[k];
  const row = await tx(async (c) => {
    const r = await update(c, 'customers', req.did, param(req), b);
    await audit(c, req.user, 'changed', 'customer', r.id, r.name);
    return r;
  });
  res.json(row);
});

// ---- leads ----
export const leadRouter = Router();
leadRouter.use(roles('manager', 'sales'));
const leadFields = {
  customer_id: id, vehicle_id: optionalId, salesperson_id: optionalId,
  stage: z.enum(['new', 'contacted', 'test_drive', 'negotiating', 'won', 'lost']),
  source: z.enum(['Walk-in', 'Website', 'Phone', 'Referral', 'Social media']),
  follow_up_on: z.preprocess((v) => v || null, date.nullable()), notes: text(2000),
};
// sales staff only ever see and touch leads assigned to them
const scope = (user) => (user.role === 'sales' ? ` AND l.salesperson_id=${Number(user.id)}` : '');

leadRouter.get('/', async (req, res) => {
  const params = [req.did];
  let sql = `SELECT l.*, c.name AS customer, c.phone, v.year||' '||v.make||' '||v.model AS vehicle, u.name AS salesperson FROM leads l
    JOIN customers c ON c.id=l.customer_id LEFT JOIN vehicles v ON v.id=l.vehicle_id LEFT JOIN users u ON u.id=l.salesperson_id WHERE l.dealership_id=$1${scope(req.user)}`;
  if (req.query.stage) { params.push(String(req.query.stage)); sql += ` AND l.stage=$2`; }
  res.json(await list(req, { sql, params, search: ['customer', 'vehicle', 'salesperson', 'source'], order: 'x.follow_up_on NULLS LAST, x.id DESC' }));
});
const references = async (did, b, c) => {
  if (b.customer_id) await find('customers', did, b.customer_id, c);
  if (b.vehicle_id) await find('vehicles', did, b.vehicle_id, c);
  if (b.salesperson_id) await find('users', did, b.salesperson_id, c);
};
leadRouter.post('/', async (req, res) => {
  const b = parse(z.object(leadFields).partial().required({ customer_id: true }), req.body);
  if (req.user.role === 'sales') b.salesperson_id = req.user.id;
  const row = await tx(async (c) => {
    await references(req.did, b, c);
    const r = await insert(c, 'leads', { ...b, dealership_id: req.did });
    await audit(c, req.user, 'created', 'lead', r.id);
    return r;
  });
  res.status(201).json(row);
});
leadRouter.put('/:id', async (req, res) => {
  const b = parse(z.object(leadFields).partial(), req.body);
  if (req.user.role === 'sales') delete b.salesperson_id;
  const row = await tx(async (c) => {
    const old = await find('leads', req.did, param(req), c, true);
    if (req.user.role === 'sales' && old.salesperson_id !== req.user.id) fail(404, 'Record not found');
    await references(req.did, b, c);
    const r = await update(c, 'leads', req.did, old.id, b);
    await audit(c, req.user, 'changed', 'lead', r.id, r.stage);
    return r;
  });
  res.json(row);
});

// ---- test drives (1 hour each) ----
export const testDriveRouter = Router();
testDriveRouter.use(roles('manager', 'sales'));
const when = z.string().datetime({ offset: true }).transform((s) => new Date(s));
const clash = (e) => {
  if (e.constraint === 'vehicle_clash') fail(409, 'That car is already booked at this time');
  if (e.constraint === 'salesperson_clash') fail(409, 'That salesperson already has a test drive at this time');
  throw e;
};
const hour = (d) => new Date(d.getTime() + 3600e3);

testDriveRouter.get('/', async (req, res) => {
  const sql = `SELECT t.*, c.name AS customer, v.year||' '||v.make||' '||v.model AS vehicle, u.name AS salesperson FROM test_drives t
    JOIN customers c ON c.id=t.customer_id JOIN vehicles v ON v.id=t.vehicle_id JOIN users u ON u.id=t.salesperson_id WHERE t.dealership_id=$1`;
  res.json(await list(req, { sql, params: [req.did], search: ['customer', 'vehicle', 'salesperson', 'status'], order: `(x.status<>'booked'), x.starts_at DESC` }));
});
testDriveRouter.post('/', async (req, res) => {
  const b = parse(z.object({ customer_id: id, vehicle_id: id, salesperson_id: id, starts_at: when, notes: text(1000).default('') }), req.body);
  if (b.starts_at < new Date()) fail(400, 'Choose a time in the future');
  const row = await tx(async (c) => {
    await references(req.did, b, c);
    const v = await find('vehicles', req.did, b.vehicle_id, c);
    if (v.status === 'sold') fail(409, 'That car has been sold');
    const r = await insert(c, 'test_drives', { ...b, ends_at: hour(b.starts_at), dealership_id: req.did }).catch(clash);
    await audit(c, req.user, 'booked', 'test drive', r.id);
    return r;
  });
  res.status(201).json(row);
});
testDriveRouter.put('/:id', async (req, res) => {
  const b = parse(z.object({ starts_at: when.optional(), status: z.enum(['completed', 'cancelled']).optional() }), req.body);
  const row = await tx(async (c) => {
    const t = await find('test_drives', req.did, param(req), c, true);
    if (t.status !== 'booked') fail(409, `This test drive is already ${t.status}`);
    const changes = {};
    if (b.starts_at) {
      if (b.starts_at < new Date()) fail(400, 'Choose a time in the future');
      Object.assign(changes, { starts_at: b.starts_at, ends_at: hour(b.starts_at) });
    }
    if (b.status) changes.status = b.status;
    const r = await update(c, 'test_drives', req.did, t.id, changes).catch(clash);
    await audit(c, req.user, b.status || 'rescheduled', 'test drive', r.id);
    return r;
  });
  res.json(row);
});
