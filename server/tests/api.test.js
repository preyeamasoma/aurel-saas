import crypto from 'node:crypto';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import request from 'supertest';
import { app } from '../src/app.js';
import { pool, q, one } from '../src/db.js';
import { migrate } from '../scripts/migrate.js';
import { seed } from '../seeds/seed.js';
import { toCsv } from '../src/lib/export.js';

const PASSWORD = 'TestPassword123!';
const agents = {};

async function client() {
  const agent = request.agent(app);
  const { body } = await agent.get('/api/auth/csrf');
  const send = (method) => (url, data) => agent[method](url).set('x-csrf-token', body.token).send(data);
  return { agent, token: body.token, get: (u) => agent.get(u), post: send('post'), put: send('put'), del: send('delete') };
}
async function login(email) {
  const c = await client();
  const r = await c.post('/api/auth/login', { email, password: PASSWORD });
  expect(r.status).toBe(200);
  return c;
}
let n = 0;
async function newCar(extra = {}) {
  const r = await agents.owner.post('/api/vehicles', { make: 'Test', model: 'Car', year: 2024, vin: `TESTVIN${++n}`, purchase_cost: 800000, asking_price: 1000000, ...extra });
  expect(r.status).toBe(201);
  return r.body;
}
const newDeal = async (vehicle_id, extra = {}) => (await agents.owner.post('/api/deals', { customer_id: 1, vehicle_id, price: 1000000, ...extra })).body;
const openInvoice = async (unit_price = 100000) => (await agents.owner.post('/api/invoices', { customer_id: 1, due_on: '2099-01-01', items: [{ description: 'Item', quantity: 1, unit_price }] })).body;

beforeAll(async () => {
  // this wipes the database, so refuse anything not clearly named as a test one
  const { name } = await one('SELECT current_database() AS name');
  if (!name.includes('test')) throw new Error(`Refusing to wipe "${name}": TEST_DATABASE_URL needs "test" in its name.`);
  await q('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
  await migrate();
  await seed({ password: PASSWORD });
  for (const role of ['owner', 'manager', 'sales', 'accountant']) agents[role] = await login(`${role}@aurelmotors.example`);
  agents.other = await login('owner@harborlane.example');
});
afterAll(() => pool.end());

describe('login', () => {
  it('rejects a wrong password and protects private routes', async () => {
    const c = await client();
    expect((await c.post('/api/auth/login', { email: 'owner@aurelmotors.example', password: 'nope' })).status).toBe(401);
    expect((await c.get('/api/vehicles')).status).toBe(401);
  });
  it('requires a CSRF token', async () => {
    expect((await request(app).post('/api/auth/login').send({})).status).toBe(403);
  });
  it('signs up a new dealership with its owner', async () => {
    const c = await client();
    const r = await c.post('/api/auth/signup', { dealership: 'New Motors', name: 'N', email: 'n@new.example', password: PASSWORD });
    expect(r.status).toBe(201);
    expect((await c.get('/api/vehicles')).body.total).toBe(0);
  });
  it('invite links work once and deactivated users are locked out', async () => {
    const inv = await agents.owner.post('/api/invites', { email: 'temp@aurelmotors.example', role: 'sales' });
    const token = inv.body.link.split('/').pop();
    const c = await client();
    const joined = await c.post('/api/auth/accept', { token, name: 'Temp', password: PASSWORD });
    expect(joined.status).toBe(201);
    expect((await (await client()).post('/api/auth/accept', { token, name: 'Again', password: PASSWORD })).status).toBe(400);
    await agents.owner.put(`/api/users/${joined.body.id}`, { active: false });
    expect((await c.get('/api/vehicles')).status).toBe(401);
  });
});

describe('roles', () => {
  it('hides cost and profit from sales staff', async () => {
    const list = (await agents.sales.get('/api/vehicles')).body.rows[0];
    expect(list.purchase_cost).toBeUndefined();
    expect(list.profit).toBeUndefined();
    const oneCar = (await agents.sales.get(`/api/vehicles/${list.id}`)).body;
    expect(oneCar.costs).toBeUndefined();
    expect((await agents.owner.get(`/api/vehicles/${list.id}`)).body.purchase_cost).toBeGreaterThan(0);
  });
  it('blocks what each role may not do', async () => {
    for (const url of ['/api/invoices', '/api/payments', '/api/expenses', '/api/reports/sales', '/api/settings', '/api/billing', '/api/users', '/api/audit', '/api/analytics']) {
      expect((await agents.sales.get(url)).status, url).toBe(403);
    }
    expect((await agents.manager.get('/api/settings')).status).toBe(403);
    expect((await agents.accountant.get('/api/leads')).status).toBe(403);
    expect((await agents.accountant.post('/api/vehicles', {})).status).toBe(403);
    expect((await agents.accountant.get('/api/reports/sales')).status).toBe(200);
  });
  it('limits sales staff to their own leads and draft deals', async () => {
    const all = (await agents.owner.get('/api/leads?size=100')).body;
    const mine = (await agents.sales.get('/api/leads?size=100')).body;
    expect(mine.total).toBeLessThan(all.total);
    const notMine = all.rows.find((l) => !mine.rows.some((m) => m.id === l.id));
    expect((await agents.sales.put(`/api/leads/${notMine.id}`, { stage: 'lost' })).status).toBe(404);
    const car = await newCar();
    const d = (await agents.sales.post('/api/deals', { customer_id: 1, vehicle_id: car.id, price: 1000000 })).body;
    expect((await agents.sales.post(`/api/deals/${d.id}/reserve`)).status).toBe(403);
    expect((await agents.sales.get('/api/customers/1')).body.history.payments).toBeUndefined();
  });
});

describe('dealership separation', () => {
  it('returns nothing when ids in the URL are changed', async () => {
    const car = (await agents.owner.get('/api/vehicles?size=100')).body.rows.find((v) => v.photo_id);
    for (const url of [`/api/vehicles/${car.id}`, `/api/vehicles/${car.id}/photos/${car.photo_id}`, '/api/customers/1', '/api/invoices/1', '/api/invoices/1/pdf', '/api/deals/1', '/api/payments/1/receipt']) {
      expect((await agents.other.get(url)).status, url).toBe(404);
    }
    expect((await agents.other.put(`/api/vehicles/${car.id}`, { asking_price: 1 })).status).toBe(404);
    expect((await agents.other.post('/api/payments/1/reverse', { reason: 'x' })).status).toBe(404);
  });
  it('refuses to link another dealership’s records', async () => {
    const theirCar = (await agents.other.get('/api/vehicles')).body.rows[0];
    expect((await agents.owner.post('/api/deals', { customer_id: 1, vehicle_id: theirCar.id, price: 100 })).status).toBe(404);
    expect((await agents.other.post('/api/leads', { customer_id: 1 })).status).toBe(404);
    await expect(q(`INSERT INTO leads (dealership_id,customer_id) VALUES (2,1)`)).rejects.toThrow(/foreign key/);
  });
});

describe('partial updates', () => {
  it('changing a lead stage keeps its other fields', async () => {
    const before = (await agents.owner.post('/api/leads', { customer_id: 1, vehicle_id: 20, salesperson_id: 3, follow_up_on: '2099-01-01' })).body;
    const after = (await agents.owner.put(`/api/leads/${before.id}`, { stage: 'contacted' })).body;
    expect(after).toMatchObject({ vehicle_id: 20, salesperson_id: 3, follow_up_on: '2099-01-01', stage: 'contacted' });
  });
});

describe('money', () => {
  it('calculates tax, totals and refuses overpayment', async () => {
    const inv = await openInvoice(100000);
    expect(inv).toMatchObject({ subtotal: 100000, tax: 7500, amount_due: 107500 });
    expect((await agents.accountant.post('/api/payments', { invoice_id: inv.id, amount: 107501, method: 'cash' })).status).toBe(409);
    const tries = await Promise.all([1, 2].map(() => agents.accountant.post('/api/payments', { invoice_id: inv.id, amount: 100000, method: 'cash' })));
    expect(tries.map((r) => r.status).sort()).toEqual([201, 409]);
    expect((await agents.owner.get(`/api/invoices/${inv.id}`)).body).toMatchObject({ balance: 7500, state: 'part_paid' });
  });
  it('counts reversals against revenue and keeps the invoice', async () => {
    const before = (await agents.owner.get('/api/dashboard')).body;
    const inv = await openInvoice(100000);
    expect((await agents.owner.get('/api/dashboard')).body.revenue).toBe(before.revenue); // an invoice is not revenue
    const p = (await agents.owner.post('/api/payments', { invoice_id: inv.id, amount: 50000, method: 'card' })).body;
    expect((await agents.owner.get('/api/dashboard')).body.revenue).toBe(before.revenue + 50000);
    await agents.owner.post(`/api/payments/${p.id}/reverse`, { reason: 'Bounced' });
    expect((await agents.owner.get('/api/dashboard')).body.revenue).toBe(before.revenue);
    expect((await agents.owner.post(`/api/invoices/${inv.id}/void`)).status).toBe(200);
  });
  it('counts a car purchase once and works out profit per car', async () => {
    const before = (await agents.owner.get('/api/dashboard')).body.expenses;
    const car = await newCar({ purchase_cost: 600000 });
    await agents.owner.put(`/api/vehicles/${car.id}`, { purchase_cost: 700000 });
    expect((await agents.owner.get('/api/dashboard')).body.expenses).toBe(before + 700000);
    await agents.owner.post('/api/expenses', { category: 'Repairs', amount: 50000, spent_on: '2026-01-05', vehicle_id: car.id });
    const d = await newDeal(car.id, { discount: 100000 });
    await agents.owner.post(`/api/deals/${d.id}/complete`);
    expect((await agents.owner.get(`/api/vehicles/${car.id}`)).body.profit).toBe(900000 - 700000 - 50000);
  });
  it('takes a trade-in off the cash owed and adds it to stock', async () => {
    const car = await newCar();
    const before = (await agents.owner.get('/api/dashboard')).body.expenses;
    const d = await newDeal(car.id, { trade_in_value: 200000, trade_in: { make: 'Old', model: 'Ride', year: 2015, vin: 'TRADEIN1' } });
    await agents.owner.post(`/api/deals/${d.id}/complete`);
    const inv = (await agents.owner.get(`/api/deals/${d.id}`)).body.invoice_id;
    expect((await agents.owner.get(`/api/invoices/${inv}`)).body.amount_due).toBe(1075000 - 200000);
    expect((await agents.owner.get('/api/vehicles?q=TRADEIN1')).body.rows[0].purchase_cost).toBe(200000);
    expect((await agents.owner.get('/api/dashboard')).body.expenses).toBe(before);
  });
  it('numbers invoices without repeats', async () => {
    const made = await Promise.all(Array.from({ length: 5 }, () => openInvoice()));
    expect(new Set(made.map((i) => i.number)).size).toBe(5);
  });
  it('handles very large amounts exactly', async () => {
    const inv = await openInvoice(900_000_000_000_00);
    expect(inv.amount_due).toBe(96_750_000_000_000);
  });
});

describe('clashes', () => {
  it('cannot sell one car twice, even at the same moment', async () => {
    const car = await newCar();
    const a = await newDeal(car.id);
    const b = await newDeal(car.id);
    const results = await Promise.all([a, b].map((d) => agents.owner.post(`/api/deals/${d.id}/reserve`)));
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const winner = results[0].status === 200 ? a : b;
    await agents.owner.post(`/api/deals/${winner.id}/cancel`);
    expect((await agents.owner.get(`/api/vehicles/${car.id}`)).body.status).toBe('available');
  });
  it('cannot double-book a car or salesperson', async () => {
    const car = await newCar();
    const car2 = await newCar();
    const starts_at = '2099-05-01T10:00:00+01:00';
    const body = { customer_id: 1, vehicle_id: car.id, salesperson_id: 1, starts_at };
    expect((await agents.owner.post('/api/test-drives', body)).status).toBe(201);
    expect((await agents.owner.post('/api/test-drives', { ...body, salesperson_id: 2, starts_at: '2099-05-01T10:30:00+01:00' })).body.error).toMatch(/car is already/);
    expect((await agents.owner.post('/api/test-drives', { ...body, vehicle_id: car2.id })).body.error).toMatch(/salesperson/);
    expect((await agents.owner.post('/api/test-drives', { ...body, starts_at: '2099-05-01T11:00:00+01:00' })).status).toBe(201);
  });
});

describe('Paystack webhooks', () => {
  const sign = (body, key = 'sk_test_unit') => crypto.createHmac('sha512', key).update(body).digest('hex');
  const hook = (data, key, event = 'charge.success') => {
    const body = JSON.stringify({ event, data });
    return request(app).post('/api/paystack/webhook').set('x-paystack-signature', sign(body, key)).set('Content-Type', 'application/json').send(body);
  };
  it('checks signature and amount, and counts a repeated event once', async () => {
    const fetchMock = vi.spyOn(global, 'fetch').mockResolvedValue({ ok: true, json: async () => ({ status: true, data: { authorization_url: 'https://checkout.example' } }) });
    const inv = await openInvoice(100000);
    expect((await agents.owner.post('/api/paystack/initialize', { invoice_id: inv.id, amount: 50000, email: 'a@b.example' })).body.url).toBe('https://checkout.example');
    fetchMock.mockRestore();
    const { reference } = await one('SELECT reference FROM paystack_events WHERE invoice_id=$1', [inv.id]);
    const paid = async () => (await agents.owner.get(`/api/invoices/${inv.id}`)).body.paid;
    expect((await hook({ reference, amount: 50000, currency: 'NGN' }, 'wrong')).status).toBe(401);
    await hook({ reference, amount: 1, currency: 'NGN' });
    await hook({ reference, amount: 50000, currency: 'USD' });
    expect(await paid()).toBe(0);
    await Promise.all([1, 2, 3].map(() => hook({ reference, amount: 50000, currency: 'NGN' })));
    expect(await paid()).toBe(50000);
  });
});

describe('plan limits', () => {
  it('stops the Free plan at 10 cars and 2 users, and Pro lifts it', async () => {
    const c = await client();
    await c.post('/api/auth/signup', { dealership: 'Small', name: 'S', email: 's@small.example', password: PASSWORD });
    const car = (i) => c.post('/api/vehicles', { make: 'A', model: 'B', year: 2020, vin: `SMALL${i}`, purchase_cost: 0, asking_price: 1 });
    for (let i = 0; i < 10; i++) expect((await car(i)).status).toBe(201);
    expect((await car(10)).status).toBe(402);
    expect((await c.post('/api/invites', { email: 'one@small.example', role: 'sales' })).status).toBe(201);
    expect((await c.post('/api/invites', { email: 'two@small.example', role: 'sales' })).status).toBe(402);
    const fetchMock = vi.spyOn(global, 'fetch').mockResolvedValue({ ok: true, json: async () => ({ status: true, data: { authorization_url: 'https://pay.example' } }) });
    expect((await c.post('/api/billing/upgrade')).status).toBe(200);
    fetchMock.mockRestore();
    const e = await one(`SELECT * FROM paystack_events WHERE purpose='subscription'`);
    const body = JSON.stringify({ event: 'charge.success', data: { reference: e.reference, amount: e.amount, currency: 'NGN', customer: { email: 's@small.example', customer_code: 'CUS_1' } } });
    await request(app).post('/api/paystack/webhook').set('x-paystack-signature', crypto.createHmac('sha512', 'sk_test_unit').update(body).digest('hex')).set('Content-Type', 'application/json').send(body);
    expect((await car(10)).status).toBe(201);
  });
});

describe('analytics', () => {
  it('returns a month series with sales and leads, and hides leads from accountants', async () => {
    const a = (await agents.owner.get('/api/analytics?months=12')).body;
    expect(a.monthly).toHaveLength(12);
    expect(a.monthly.reduce((s, m) => s + m.sales, 0)).toBeGreaterThan(10);
    expect(a.stock.length).toBeGreaterThan(0);
    expect((await agents.owner.get('/api/analytics?months=3')).body.monthly).toHaveLength(3);
    const acc = (await agents.accountant.get('/api/analytics')).body;
    expect(acc.monthly[0].leads).toBeUndefined();
    expect(acc.leads).toEqual([]);
  });
});

describe('exports and public showroom', () => {
  it('exports every report as CSV and PDF', async () => {
    for (const type of ['sales', 'payments', 'outstanding', 'expenses', 'inventory', 'profit', 'leads']) {
      const csv = await agents.owner.get(`/api/reports/${type}?from=2020-01-01&format=csv`);
      expect(csv.status, type).toBe(200);
      expect(csv.text.split('\r\n').length).toBeGreaterThan(1);
      const file = await agents.owner.get(`/api/reports/${type}?from=2020-01-01&format=pdf`).buffer();
      expect(file.headers['content-type']).toBe('application/pdf');
    }
  });
  it('neutralises spreadsheet formulas but keeps negative money numeric', () => {
    const out = toCsv({ columns: [{ key: 'a', label: 'A' }, { key: 'b', label: 'B', type: 'money' }], rows: [{ a: '=HYPERLINK("x")', b: -500 }] });
    expect(out).toContain(`"'=HYPERLINK(""x"")",-5`);
  });
  it('never exposes cost or notes, and an enquiry creates a lead', async () => {
    const r = await request(app).get('/api/public/aurel-motors');
    expect(r.body.vehicles.length).toBeGreaterThan(15);
    expect(JSON.stringify(r.body)).not.toMatch(/purchase_cost|notes|vin|Demo record/);
    const before = (await agents.owner.get('/api/leads')).body.total;
    const send = (extra) => request(app).post('/api/public/aurel-motors/enquiries').send({ name: 'Visitor', phone: '08000000000', message: 'Hello', ...extra });
    await send({ website: 'spam' });
    expect((await agents.owner.get('/api/leads')).body.total).toBe(before);
    expect((await send({})).status).toBe(201);
    expect((await agents.owner.get('/api/leads')).body.total).toBe(before + 1);
  });
  it('stores receipts and logos privately and limits their size', async () => {
    const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.alloc(20)]);
    const put = (url, data) => agents.owner.agent.post(url).set('x-csrf-token', agents.owner.token).attach('file', data, 'r.png');
    const e = (await agents.owner.post('/api/expenses', { category: 'Other', amount: 100, spent_on: '2026-02-01' })).body;
    expect((await put(`/api/expenses/${e.id}/receipt`, Buffer.from('%PDF-1.4 test'))).status).toBe(201);
    expect((await agents.accountant.get(`/api/expenses/${e.id}/receipt`)).status).toBe(200);
    expect((await agents.sales.get(`/api/expenses/${e.id}/receipt`)).status).toBe(403);
    expect((await agents.other.get(`/api/expenses/${e.id}/receipt`)).status).toBe(404);
    const { receipt_file_id } = await one('SELECT receipt_file_id FROM expenses WHERE id=$1', [e.id]);
    expect((await request(app).get(`/api/public/aurel-motors/files/${receipt_file_id}`)).status).toBe(404);
    expect((await put('/api/settings/logo', png)).status).toBe(201);
    expect((await agents.owner.get('/api/settings/logo')).headers['content-type']).toBe('image/png');
    expect((await put('/api/settings/logo', Buffer.alloc(4 * 1024 * 1024))).status).toBe(413);
  });
  it('rejects a fake image upload', async () => {
    const car = await newCar();
    const r = await agents.owner.agent.post(`/api/vehicles/${car.id}/photos`).set('x-csrf-token', agents.owner.token).attach('file', Buffer.from('<script>'), 'x.png');
    expect(r.status).toBe(400);
  });
});
