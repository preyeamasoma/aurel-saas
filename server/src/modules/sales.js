import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { q, one, tx } from '../db.js';
import { fail, parse, required, text, money, id, date, param, insert, update, find, list, audit, notFound } from '../lib/core.js';
import { roles } from '../lib/auth.js';
import { syncPurchase } from './vehicles.js';
import { pdf, letterhead, table, formatMoney } from '../lib/export.js';

export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(new Date());
const inDays = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(new Date(Date.now() + n * 864e5));
export const taxOn = (amount, bp) => Math.round((amount * bp) / 10000);

export async function createInvoice(c, user, { customer_id, deal_id = null, items, due_on, trade_in_credit = 0, status = 'draft', notes = '' }) {
  const d = await one('SELECT tax_bp, invoice_prefix FROM dealerships WHERE id=$1', [user.dealership_id], c);
  const subtotal = items.reduce((sum, i) => sum + i.quantity * i.unit_price, 0);
  if (!Number.isSafeInteger(subtotal) || subtotal <= 0 || subtotal > 1e15) fail(400, 'Invoice total must be above zero and within limits');
  const tax = taxOn(subtotal, d.tax_bp);
  const amount_due = subtotal + tax - trade_in_credit;
  if (amount_due < 0) fail(400, 'The trade-in is worth more than the invoice');
  // the counter row is locked until commit, so two invoices can never share a number
  const { last_number } = await one(`INSERT INTO invoice_counters (dealership_id,last_number) VALUES ($1,1)
    ON CONFLICT (dealership_id) DO UPDATE SET last_number=invoice_counters.last_number+1 RETURNING last_number`, [user.dealership_id], c);
  const inv = await insert(c, 'invoices', {
    dealership_id: user.dealership_id, number: `${d.invoice_prefix}-${String(last_number).padStart(5, '0')}`,
    customer_id, deal_id, status, issued_on: today(), due_on, tax_bp: d.tax_bp, subtotal, tax, trade_in_credit, amount_due, notes,
  });
  for (const item of items) await insert(c, 'invoice_items', { ...item, dealership_id: user.dealership_id, invoice_id: inv.id });
  await audit(c, user, 'created', 'invoice', inv.id, inv.number);
  return inv;
}

// ---- deals ----
export const dealRouter = Router();
dealRouter.use((req, res, next) => (req.method === 'GET' ? roles('manager', 'sales', 'accountant') : roles('manager', 'sales'))(req, res, next));

const tradeIn = z.object({ make: required(60), model: required(80), year: z.number().int().min(1900).max(2100), vin: required(30).transform((s) => s.toUpperCase()), mileage: z.number().int().min(0).default(0), colour: text(40).default('') });
const dealSchema = z.object({
  customer_id: id, vehicle_id: id, salesperson_id: id.optional(), price: money.min(1), discount: money.default(0),
  deposit: money.default(0), trade_in_value: money.default(0), trade_in: tradeIn.nullable().default(null),
});

async function checkDeal(c, req, b) {
  if (req.user.role === 'sales') b.salesperson_id = req.user.id;
  b.salesperson_id ||= req.user.id;
  await find('customers', req.did, b.customer_id, c);
  await find('users', req.did, b.salesperson_id, c);
  const v = await find('vehicles', req.did, b.vehicle_id, c);
  if (v.status === 'sold') fail(409, 'That car has been sold');
  if (b.discount > b.price) fail(400, 'Discount cannot be more than the price');
  if (b.trade_in_value > 0 && !b.trade_in) fail(400, 'Enter the trade-in car details');
  if (b.trade_in_value === 0) b.trade_in = null;
  const { tax_bp } = await one('SELECT tax_bp FROM dealerships WHERE id=$1', [req.did], c);
  const due = b.price - b.discount + taxOn(b.price - b.discount, tax_bp) - b.trade_in_value;
  if (due < 0) fail(400, 'The trade-in is worth more than the sale');
  if (b.deposit > due) fail(400, 'Deposit is more than the amount owed');
}

const dealSelect = `SELECT d.*, c.name AS customer, v.year||' '||v.make||' '||v.model AS vehicle, u.name AS salesperson,
  (SELECT id FROM invoices i WHERE i.deal_id=d.id AND i.status<>'void' LIMIT 1) AS invoice_id
  FROM deals d JOIN customers c ON c.id=d.customer_id JOIN vehicles v ON v.id=d.vehicle_id JOIN users u ON u.id=d.salesperson_id WHERE d.dealership_id=$1`;
const mine = (user) => (user.role === 'sales' ? ` AND d.salesperson_id=${Number(user.id)}` : '');

dealRouter.get('/', async (req, res) => {
  res.json(await list(req, { sql: dealSelect + mine(req.user), params: [req.did], search: ['customer', 'vehicle', 'salesperson', 'status'], order: 'x.id DESC' }));
});
dealRouter.get('/:id', async (req, res) => {
  res.json(notFound(await one(`${dealSelect}${mine(req.user)} AND d.id=$2`, [req.did, param(req)]), 'Deal'));
});
dealRouter.post('/', async (req, res) => {
  const b = parse(dealSchema, req.body);
  const row = await tx(async (c) => {
    await checkDeal(c, req, b);
    const r = await insert(c, 'deals', { ...b, dealership_id: req.did });
    await audit(c, req.user, 'created', 'deal', r.id);
    return r;
  });
  res.status(201).json(row);
});

async function lockDeal(c, req) {
  const d = await find('deals', req.did, param(req), c, true);
  if (req.user.role === 'sales' && d.salesperson_id !== req.user.id) fail(404, 'Record not found');
  return d;
}

dealRouter.put('/:id', async (req, res) => {
  const b = parse(dealSchema, req.body);
  const row = await tx(async (c) => {
    const d = await lockDeal(c, req);
    if (d.status !== 'draft') fail(409, 'Only draft deals can be edited');
    await checkDeal(c, req, b);
    const r = await update(c, 'deals', req.did, d.id, b);
    await audit(c, req.user, 'changed', 'deal', r.id);
    return r;
  });
  res.json(row);
});

async function claimVehicle(c, req, deal, status) {
  const v = await find('vehicles', req.did, deal.vehicle_id, c, true);
  if (deal.status === 'draft' && v.status !== 'available') fail(409, `This car is ${v.status.replace('_', ' ')}, so it cannot be ${status === 'sold' ? 'sold' : 'reserved'}`);
  await update(c, 'vehicles', req.did, v.id, { status, sold_at: status === 'sold' ? new Date() : null });
  return v;
}
async function setDeal(c, req, deal, values) {
  return update(c, 'deals', req.did, deal.id, values).catch((e) => {
    if (e.constraint === 'one_active_deal_per_vehicle') fail(409, 'This car is already in another active deal');
    throw e;
  });
}
async function ensureInvoice(c, req, deal, v) {
  if (await one(`SELECT 1 FROM invoices WHERE deal_id=$1 AND status<>'void'`, [deal.id], c)) return;
  const items = [{ description: `${v.year} ${v.make} ${v.model} (VIN ${v.vin})`, quantity: 1, unit_price: deal.price }];
  if (deal.discount) items.push({ description: 'Discount', quantity: 1, unit_price: -deal.discount });
  await createInvoice(c, req.user, {
    customer_id: deal.customer_id, deal_id: deal.id, items, due_on: inDays(7), trade_in_credit: deal.trade_in_value, status: 'sent',
    notes: deal.deposit ? `Deposit requested: ${formatMoney(deal.deposit)}` : '',
  });
}

// reserving and completing are manager actions; sales staff prepare drafts
dealRouter.post('/:id/reserve', roles('manager'), async (req, res) => {
  const row = await tx(async (c) => {
    const d = await lockDeal(c, req);
    if (d.status !== 'draft') fail(409, `This deal is already ${d.status}`);
    const v = await claimVehicle(c, req, d, 'reserved');
    const r = await setDeal(c, req, d, { status: 'reserved' });
    await ensureInvoice(c, req, r, v);
    await audit(c, req.user, 'reserved', 'deal', d.id);
    return r;
  });
  res.json(row);
});
dealRouter.post('/:id/complete', roles('manager'), async (req, res) => {
  const row = await tx(async (c) => {
    const d = await lockDeal(c, req);
    if (!['draft', 'reserved'].includes(d.status)) fail(409, `This deal is already ${d.status}`);
    const v = await claimVehicle(c, req, d, 'sold');
    const r = await setDeal(c, req, d, { status: 'completed', completed_at: new Date() });
    await ensureInvoice(c, req, r, v);
    if (d.trade_in_value > 0) {
      // added to stock at its agreed value. No cash left the business, so no expense is recorded.
      const t = d.trade_in;
      await insert(c, 'vehicles', { dealership_id: req.did, make: t.make, model: t.model, year: t.year, vin: t.vin, mileage: t.mileage, colour: t.colour, purchase_cost: d.trade_in_value, asking_price: d.trade_in_value, acquired_on: today(), notes: `Trade-in from deal #${d.id}` })
        .catch((e) => { if (e.code === '23505') fail(409, 'The trade-in VIN is already in your inventory'); throw e; });
    }
    await audit(c, req.user, 'completed', 'deal', d.id);
    return r;
  });
  res.json(row);
});
dealRouter.post('/:id/cancel', async (req, res) => {
  const row = await tx(async (c) => {
    const d = await lockDeal(c, req);
    if (d.status === 'cancelled' || d.status === 'completed') fail(409, `A ${d.status} deal cannot be cancelled`);
    if (d.status === 'reserved') {
      if (req.user.role === 'sales') fail(403, 'Ask a manager to cancel a reserved deal');
      const invoices = await q(`SELECT id FROM invoices WHERE deal_id=$1 AND status<>'void' FOR UPDATE`, [d.id], c);
      for (const i of invoices) {
        if (await one('SELECT 1 FROM payments WHERE invoice_id=$1 AND reversed_at IS NULL', [i.id], c)) fail(409, 'Reverse the payments on this deal before cancelling it');
        await q(`UPDATE invoices SET status='void' WHERE id=$1`, [i.id], c);
      }
      await q(`UPDATE vehicles SET status='available' WHERE id=$1 AND dealership_id=$2`, [d.vehicle_id, req.did], c);
    }
    const r = await setDeal(c, req, d, { status: 'cancelled' });
    await audit(c, req.user, 'cancelled', 'deal', d.id);
    return r;
  });
  res.json(row);
});

// ---- invoices ----
export const invoiceRouter = Router();
invoiceRouter.use(roles('manager', 'accountant'));
const invoiceSchema = z.object({
  customer_id: id, due_on: date, notes: text(1000).default(''),
  items: z.array(z.object({ description: required(200), quantity: z.number().int().min(1).max(1000), unit_price: money })).min(1, 'Add at least one item').max(50),
});

invoiceRouter.get('/', async (req, res) => {
  const params = [req.did];
  let sql = 'SELECT * FROM invoice_view WHERE dealership_id=$1';
  if (req.query.state) { params.push(String(req.query.state)); sql += ' AND state=$2'; }
  res.json(await list(req, { sql, params, search: ['number', 'customer_name'], order: 'x.id DESC' }));
});
const fullInvoice = async (did, iid) => {
  const inv = notFound(await one('SELECT * FROM invoice_view WHERE dealership_id=$1 AND id=$2', [did, iid]), 'Invoice');
  inv.items = await q('SELECT description,quantity,unit_price FROM invoice_items WHERE dealership_id=$1 AND invoice_id=$2 ORDER BY id', [did, iid]);
  inv.payments = await q('SELECT * FROM payments WHERE dealership_id=$1 AND invoice_id=$2 ORDER BY id', [did, iid]);
  return inv;
};
invoiceRouter.get('/:id', async (req, res) => res.json(await fullInvoice(req.did, param(req))));
invoiceRouter.post('/', async (req, res) => {
  const b = parse(invoiceSchema, req.body);
  const row = await tx(async (c) => {
    await find('customers', req.did, b.customer_id, c);
    return createInvoice(c, req.user, b);
  });
  res.status(201).json(row);
});
for (const [action, status] of [['send', 'sent'], ['void', 'void']]) {
  invoiceRouter.post(`/:id/${action}`, async (req, res) => {
    await tx(async (c) => {
      const i = await find('invoices', req.did, param(req), c, true);
      if (i.status === 'void') fail(409, 'This invoice is void');
      if (action === 'send' && i.status !== 'draft') fail(409, 'Already sent');
      if (action === 'void') {
        if (await one('SELECT 1 FROM payments WHERE invoice_id=$1 AND reversed_at IS NULL', [i.id], c)) fail(409, 'Reverse its payments before voiding');
        if (await one(`SELECT 1 FROM deals WHERE id=$1 AND status IN ('reserved','completed')`, [i.deal_id], c)) fail(409, 'This invoice belongs to an active deal. Cancel the deal instead.');
      }
      await update(c, 'invoices', req.did, i.id, { status });
      await audit(c, req.user, action === 'void' ? 'voided' : 'marked sent', 'invoice', i.id, i.number);
    });
    res.json({ ok: true });
  });
}
invoiceRouter.get('/:id/pdf', async (req, res) => {
  const inv = await fullInvoice(req.did, param(req));
  const d = await one('SELECT * FROM dealerships WHERE id=$1', [req.did]);
  const customer = await find('customers', req.did, inv.customer_id);
  const m = (v) => formatMoney(v, d.currency);
  pdf(res, `${inv.number}.pdf`, (doc) => {
    letterhead(doc, d, `Invoice ${inv.number}${inv.status === 'void' ? ' (VOID)' : ''}`);
    doc.font('Helvetica').fontSize(10).text(`Bill to: ${customer.name}`).text(`Issued: ${inv.issued_on}    Due: ${inv.due_on}`).moveDown();
    table(doc, ['Description', 'Qty', 'Unit price', 'Amount'], inv.items.map((i) => [i.description, String(i.quantity), m(i.unit_price), m(i.quantity * i.unit_price)]));
    doc.moveDown().font('Helvetica').fontSize(10);
    const lines = [['Subtotal', inv.subtotal], [`Tax (${inv.tax_bp / 100}%)`, inv.tax], ...(inv.trade_in_credit ? [['Trade-in credit', -inv.trade_in_credit]] : []), ['Total due', inv.amount_due], ['Paid', inv.paid], ['Balance', inv.balance]];
    for (const [label, value] of lines) doc.text(`${label}: ${m(value)}`, { align: 'right' });
    if (inv.notes) doc.moveDown().text(inv.notes, 40);
  });
});

// ---- payments ----
export async function recordPayment(c, user, { invoice_id, amount, method, reference = '' }) {
  const inv = await find('invoices', user.dealership_id, invoice_id, c, true); // lock: no overpaying by double click
  if (inv.status === 'void') fail(409, 'This invoice is void');
  const { paid } = await one('SELECT COALESCE(SUM(amount),0)::bigint AS paid FROM payments WHERE invoice_id=$1 AND reversed_at IS NULL', [inv.id], c);
  const balance = inv.amount_due - paid;
  if (amount > balance) fail(409, `Only ${formatMoney(balance)} is owed on this invoice`);
  const tax_part = inv.amount_due ? Math.round((inv.tax * amount) / inv.amount_due) : 0;
  const p = await insert(c, 'payments', { dealership_id: user.dealership_id, invoice_id: inv.id, amount, tax_part: Math.min(tax_part, amount), method, reference, created_by: user.id ?? null });
  if (inv.status === 'draft') await update(c, 'invoices', user.dealership_id, inv.id, { status: 'sent' });
  await audit(c, user, 'recorded', 'payment', p.id, `${formatMoney(amount)} on ${inv.number}`);
  return p;
}

export const paymentRouter = Router();
paymentRouter.use(roles('manager', 'accountant'));
const paymentSelect = `SELECT p.*, i.number, c.name AS customer FROM payments p JOIN invoices i ON i.id=p.invoice_id JOIN customers c ON c.id=i.customer_id WHERE p.dealership_id=$1`;
paymentRouter.get('/', async (req, res) => res.json(await list(req, { sql: paymentSelect, params: [req.did], search: ['number', 'customer', 'reference', 'method'], order: 'x.id DESC' })));
paymentRouter.post('/', async (req, res) => {
  const b = parse(z.object({ invoice_id: id, amount: money.min(1), method: z.enum(['cash', 'bank_transfer', 'card']), reference: text(100).default('') }), req.body);
  res.status(201).json(await tx((c) => recordPayment(c, req.user, b)));
});
paymentRouter.post('/:id/reverse', async (req, res) => {
  const b = parse(z.object({ reason: required(300) }), req.body);
  await tx(async (c) => {
    const p = await find('payments', req.did, param(req), c, true);
    if (p.reversed_at) fail(409, 'This payment is already reversed');
    await update(c, 'payments', req.did, p.id, { reversed_at: new Date(), reversal_reason: b.reason });
    await audit(c, req.user, 'reversed', 'payment', p.id, b.reason);
  });
  res.json({ ok: true });
});
paymentRouter.get('/:id/receipt', async (req, res) => {
  const p = notFound(await one(`${paymentSelect} AND p.id=$2`, [req.did, param(req)]), 'Payment');
  const d = await one('SELECT * FROM dealerships WHERE id=$1', [req.did]);
  const inv = await one('SELECT balance FROM invoice_view WHERE id=$1 AND dealership_id=$2', [p.invoice_id, req.did]);
  pdf(res, `receipt-${p.id}.pdf`, (doc) => {
    letterhead(doc, d, `Receipt #${p.id}${p.reversed_at ? ' (REVERSED)' : ''}`);
    table(doc, ['Detail', ''], [['Received from', p.customer], ['Invoice', p.number], ['Amount', formatMoney(p.amount, d.currency)], ['Method', p.method.replace('_', ' ')], ['Reference', p.reference || '-'],
      ['Date', p.paid_at.toLocaleString('en-GB', { timeZone: 'Africa/Lagos' })], ['Invoice balance now', formatMoney(inv.balance, d.currency)], ...(p.reversed_at ? [['Reversal reason', p.reversal_reason]] : [])]);
  });
});
