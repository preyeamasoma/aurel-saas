import { Router } from 'express';
import { z } from 'zod';
import { q, one } from '../db.js';
import { fail, parse, date, list } from '../lib/core.js';
import { roles } from '../lib/auth.js';
import { toCsv, pdf, letterhead, table, formatMoney } from '../lib/export.js';
import { today } from './sales.js';

const lagos = (col) => `(${col} AT TIME ZONE 'Africa/Lagos')::date`;
function range(req) {
  const t = today();
  const b = parse(z.object({ from: date.default(`${t.slice(0, 8)}01`), to: date.default(t) }), { from: req.query.from || undefined, to: req.query.to || undefined });
  if (b.from > b.to) fail(400, 'The start date is after the end date');
  return b;
}

// revenue = payments received minus reversals, each counted on the day it happened
const moneyRows = (select) => `
  SELECT ${lagos('paid_at')} AS day, ${select('1')} FROM payments WHERE dealership_id=$1
  UNION ALL SELECT ${lagos('reversed_at')} AS day, ${select('-1')} FROM payments WHERE dealership_id=$1 AND reversed_at IS NOT NULL`;

export async function financials(did, from, to) {
  const money = await one(`SELECT COALESCE(SUM(amount),0)::bigint AS revenue, COALESCE(SUM(tax),0)::bigint AS tax
    FROM (${moneyRows((s) => `${s}*amount AS amount, ${s}*tax_part AS tax`)}) m WHERE day BETWEEN $2 AND $3`, [did, from, to]);
  const { expenses } = await one('SELECT COALESCE(SUM(amount),0)::bigint AS expenses FROM expenses WHERE dealership_id=$1 AND spent_on BETWEEN $2 AND $3', [did, from, to]);
  return { revenue: money.revenue, tax: money.tax, expenses, profit: money.revenue - money.tax - expenses };
}

export const insightRouter = Router();

insightRouter.get('/dashboard', async (req, res) => {
  const { from, to } = range(req);
  const { id, role } = req.user;
  const did = req.did;
  const out = { from, to };
  const stock = await one(`SELECT COUNT(*) FILTER (WHERE status<>'sold')::int AS in_stock,
    COUNT(*) FILTER (WHERE status='sold' AND ${lagos('sold_at')} BETWEEN $2 AND $3)::int AS sold FROM vehicles WHERE dealership_id=$1`, [did, from, to]);
  Object.assign(out, stock);
  if (role !== 'sales') {
    Object.assign(out, await financials(did, from, to));
    Object.assign(out, await one(`SELECT COALESCE(SUM(balance) FILTER (WHERE state IN ('sent','part_paid','overdue')),0)::bigint AS unpaid,
      COUNT(*) FILTER (WHERE state='overdue')::int AS overdue FROM invoice_view WHERE dealership_id=$1`, [did]));
    out.overdue_invoices = await q(`SELECT id,number,customer_name,balance,due_on FROM invoice_view WHERE dealership_id=$1 AND state='overdue' ORDER BY due_on LIMIT 8`, [did]);
  }
  if (role !== 'accountant') {
    const own = role === 'sales' ? ` AND l.salesperson_id=${Number(id)}` : '';
    Object.assign(out, await one(`SELECT COUNT(*)::int AS new_leads FROM leads l WHERE dealership_id=$1 AND ${lagos('created_at')} BETWEEN $2 AND $3${own}`, [did, from, to]));
    out.follow_ups = await q(`SELECT l.id,c.name AS customer,l.follow_up_on FROM leads l JOIN customers c ON c.id=l.customer_id
      WHERE l.dealership_id=$1 AND l.stage NOT IN ('won','lost') AND l.follow_up_on <= $2${own} ORDER BY l.follow_up_on LIMIT 8`, [did, today()]);
    out.test_drives = await q(`SELECT t.id,t.starts_at,c.name AS customer,v.make||' '||v.model AS vehicle FROM test_drives t JOIN customers c ON c.id=t.customer_id
      JOIN vehicles v ON v.id=t.vehicle_id WHERE t.dealership_id=$1 AND t.status='booked' AND t.ends_at>now() ORDER BY t.starts_at LIMIT 8`, [did]);
  }
  if (role === 'owner') out.activity = await activity(did, 10);
  res.json(out);
});

const activity = (did, limit) => q(`SELECT a.id,a.action,a.entity,a.detail,a.created_at,u.name AS user FROM audit_log a LEFT JOIN users u ON u.id=a.user_id
  WHERE a.dealership_id=$1 ORDER BY a.id DESC LIMIT ${Number(limit)}`, [did]);

insightRouter.get('/audit', roles(), async (req, res) => {
  const sql = `SELECT a.*, u.name AS user_name FROM audit_log a LEFT JOIN users u ON u.id=a.user_id WHERE a.dealership_id=$1`;
  res.json(await list(req, { sql, params: [req.did], search: ['user_name', 'action', 'entity', 'detail'], order: 'x.id DESC' }));
});

insightRouter.get('/analytics', roles('manager', 'accountant'), async (req, res) => {
  const did = req.did;
  const months = Math.max(1, Math.min(24, parseInt(req.query.months, 10) || 12));
  const lagosMonth = (col) => `to_char(${col} AT TIME ZONE 'Africa/Lagos','YYYY-MM')`;
  const monthly = await q(`
    WITH months AS (SELECT to_char(date_trunc('month', $2::date) - (n||' months')::interval, 'YYYY-MM') AS month FROM generate_series(0, $3::int - 1) n),
    money AS (SELECT to_char(day,'YYYY-MM') AS month, SUM(amount) AS revenue, SUM(tax) AS tax FROM (${moneyRows((s) => `${s}*amount AS amount, ${s}*tax_part AS tax`)}) m GROUP BY 1),
    spent AS (SELECT to_char(spent_on,'YYYY-MM') AS month, SUM(amount) AS expenses FROM expenses WHERE dealership_id=$1 GROUP BY 1),
    sold AS (SELECT ${lagosMonth('completed_at')} AS month, COUNT(*) AS sales FROM deals WHERE dealership_id=$1 AND status='completed' GROUP BY 1),
    fresh AS (SELECT ${lagosMonth('created_at')} AS month, COUNT(*) AS leads FROM leads WHERE dealership_id=$1 GROUP BY 1)
    SELECT month, COALESCE(revenue,0)::bigint AS revenue, COALESCE(expenses,0)::bigint AS expenses,
      (COALESCE(revenue,0)-COALESCE(tax,0)-COALESCE(expenses,0))::bigint AS profit, COALESCE(sales,0)::int AS sales, COALESCE(leads,0)::int AS leads
    FROM months LEFT JOIN money USING (month) LEFT JOIN spent USING (month) LEFT JOIN sold USING (month) LEFT JOIN fresh USING (month) ORDER BY month`, [did, today(), months]);
  const byMake = await q(`SELECT v.make AS label, COUNT(*)::int AS value FROM deals d JOIN vehicles v ON v.id=d.vehicle_id WHERE d.dealership_id=$1 AND d.status='completed' GROUP BY 1 ORDER BY 2 DESC,1`, [did]);
  const bySales = await q(`SELECT u.name AS label, COUNT(*)::int AS value, SUM(d.price-d.discount)::bigint AS total FROM deals d JOIN users u ON u.id=d.salesperson_id WHERE d.dealership_id=$1 AND d.status='completed' GROUP BY u.id ORDER BY 2 DESC`, [did]);
  const stock = await q(`SELECT status AS label, COUNT(*)::int AS value FROM vehicles WHERE dealership_id=$1 GROUP BY 1 ORDER BY 2 DESC`, [did]);
  const leads = await q('SELECT stage AS label, COUNT(*)::int AS value FROM leads WHERE dealership_id=$1 GROUP BY 1', [did]);
  const total = leads.reduce((s, l) => s + l.value, 0);
  const won = leads.find((l) => l.label === 'won')?.value || 0;
  const { days } = await one(`SELECT COALESCE(ROUND(AVG(COALESCE(sold_at::date,CURRENT_DATE)-acquired_on)),0)::int AS days FROM vehicles WHERE dealership_id=$1`, [did]);
  // accountants have no access to leads, so they do not get lead figures either
  const hideLeads = req.user.role === 'accountant';
  res.json({ monthly: hideLeads ? monthly.map(({ leads: _, ...m }) => m) : monthly, byMake, bySales, stock, leads: hideLeads ? [] : leads, conversion: hideLeads ? null : total ? Math.round((won / total) * 100) : 0, averageDays: days });
});

// ---- reports ----
const col = (key, label, type) => ({ key, label, type });
const car = `v.year||' '||v.make||' '||v.model`;
export const REPORTS = {
  sales: { title: 'Sales', columns: [col('date', 'Date'), col('vehicle', 'Vehicle'), col('customer', 'Customer'), col('salesperson', 'Salesperson'), col('price', 'Price after discount', 'money')],
    sql: `SELECT ${lagos('d.completed_at')}::text AS date, ${car} AS vehicle, c.name AS customer, u.name AS salesperson, d.price-d.discount AS price FROM deals d JOIN vehicles v ON v.id=d.vehicle_id JOIN customers c ON c.id=d.customer_id JOIN users u ON u.id=d.salesperson_id
      WHERE d.dealership_id=$1 AND d.status='completed' AND ${lagos('d.completed_at')} BETWEEN $2 AND $3 ORDER BY d.completed_at` },
  payments: { title: 'Payments', columns: [col('date', 'Date'), col('invoice', 'Invoice'), col('customer', 'Customer'), col('method', 'Method'), col('kind', 'Type'), col('amount', 'Amount', 'money')],
    sql: `SELECT m.day::text AS date, i.number AS invoice, c.name AS customer, p.method, CASE WHEN m.sign=1 THEN 'Payment' ELSE 'Reversal' END AS kind, m.sign*p.amount AS amount
      FROM (SELECT id, ${lagos('paid_at')} AS day, 1 AS sign FROM payments WHERE dealership_id=$1 UNION ALL SELECT id, ${lagos('reversed_at')}, -1 FROM payments WHERE dealership_id=$1 AND reversed_at IS NOT NULL) m
      JOIN payments p ON p.id=m.id JOIN invoices i ON i.id=p.invoice_id JOIN customers c ON c.id=i.customer_id WHERE m.day BETWEEN $2 AND $3 ORDER BY m.day, p.id` },
  outstanding: { title: 'Outstanding balances', note: 'Invoices issued in the date range', columns: [col('number', 'Invoice'), col('customer', 'Customer'), col('issued', 'Issued'), col('due', 'Due'), col('state', 'State'), col('balance', 'Balance', 'money')],
    sql: `SELECT number, customer_name AS customer, issued_on::text AS issued, due_on::text AS due, state, balance FROM invoice_view WHERE dealership_id=$1 AND state IN ('sent','part_paid','overdue') AND issued_on BETWEEN $2 AND $3 ORDER BY due_on` },
  expenses: { title: 'Expenses', columns: [col('date', 'Date'), col('category', 'Category'), col('vendor', 'Vendor'), col('vehicle', 'Vehicle'), col('amount', 'Amount', 'money')],
    sql: `SELECT e.spent_on::text AS date, e.category, e.vendor, ${car} AS vehicle, e.amount FROM expenses e LEFT JOIN vehicles v ON v.id=e.vehicle_id WHERE e.dealership_id=$1 AND e.spent_on BETWEEN $2 AND $3 ORDER BY e.spent_on, e.id` },
  inventory: { title: 'Inventory', note: 'Cars acquired in the date range that are not sold', columns: [col('vehicle', 'Vehicle'), col('vin', 'VIN'), col('status', 'Status'), col('days', 'Days in stock'), col('cost', 'Purchase cost', 'money'), col('price', 'Asking price', 'money')],
    sql: `SELECT ${car} AS vehicle, v.vin, v.status, (CURRENT_DATE-v.acquired_on)::int AS days, v.purchase_cost AS cost, v.asking_price AS price FROM vehicles v WHERE v.dealership_id=$1 AND v.status<>'sold' AND v.acquired_on BETWEEN $2 AND $3 ORDER BY v.acquired_on` },
  profit: { title: 'Profit per vehicle', columns: [col('date', 'Sold'), col('vehicle', 'Vehicle'), col('price', 'Sale price', 'money'), col('cost', 'Purchase', 'money'), col('extra', 'Other costs', 'money'), col('profit', 'Profit', 'money')],
    sql: `SELECT date, vehicle, price, cost, extra, price-cost-extra AS profit FROM (SELECT ${lagos('d.completed_at')}::text AS date, ${car} AS vehicle, d.price-d.discount AS price, v.purchase_cost AS cost,
      COALESCE((SELECT SUM(amount) FROM expenses e WHERE e.vehicle_id=v.id AND NOT e.is_purchase),0)::bigint AS extra FROM deals d JOIN vehicles v ON v.id=d.vehicle_id
      WHERE d.dealership_id=$1 AND d.status='completed' AND ${lagos('d.completed_at')} BETWEEN $2 AND $3) x ORDER BY date` },
  leads: { title: 'Leads', columns: [col('date', 'Created'), col('customer', 'Customer'), col('source', 'Source'), col('stage', 'Stage'), col('salesperson', 'Salesperson')],
    sql: `SELECT ${lagos('l.created_at')}::text AS date, c.name AS customer, l.source, l.stage, u.name AS salesperson FROM leads l JOIN customers c ON c.id=l.customer_id LEFT JOIN users u ON u.id=l.salesperson_id WHERE l.dealership_id=$1 AND ${lagos('l.created_at')} BETWEEN $2 AND $3 ORDER BY l.created_at` },
};

insightRouter.get('/reports/:type', roles('manager', 'accountant'), async (req, res) => {
  const report = Object.hasOwn(REPORTS, req.params.type) ? REPORTS[req.params.type] : fail(404, 'Unknown report');
  const { from, to } = range(req);
  const rows = await q(report.sql, [req.did, from, to]);
  const data = { title: report.title, note: report.note || '', columns: report.columns, rows, from, to };
  const name = `${req.params.type}-${from}-to-${to}`;
  if (req.query.format === 'csv') {
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}.csv"` });
    return res.send(toCsv(data));
  }
  if (req.query.format === 'pdf') {
    const d = await one('SELECT * FROM dealerships WHERE id=$1', [req.did]);
    return pdf(res, `${name}.pdf`, (doc) => {
      letterhead(doc, d, `${report.title} report, ${from} to ${to}`);
      table(doc, report.columns.map((c) => c.label), rows.map((r) => report.columns.map((c) => (c.type === 'money' ? formatMoney(r[c.key], d.currency) : String(r[c.key] ?? '-')))));
    }, { layout: 'landscape' });
  }
  res.json(data);
});

// ---- notifications, worked out from live data ----
async function notifications(user) {
  const did = user.dealership_id;
  const out = [];
  if (user.role !== 'accountant') {
    const own = user.role === 'sales' ? ` AND salesperson_id=${Number(user.id)}` : '';
    for (const l of await q(`SELECT l.id,l.follow_up_on,c.name FROM leads l JOIN customers c ON c.id=l.customer_id WHERE l.dealership_id=$1 AND stage NOT IN ('won','lost') AND follow_up_on<=$2${own} ORDER BY follow_up_on`, [did, today()]))
      out.push({ key: `lead-${l.id}-${l.follow_up_on}`, title: `Follow up with ${l.name}`, detail: `Due ${l.follow_up_on}`, link: '/leads' });
    for (const t of await q(`SELECT t.id,t.starts_at,c.name FROM test_drives t JOIN customers c ON c.id=t.customer_id WHERE t.dealership_id=$1 AND status='booked' AND ends_at>now() AND starts_at<now()+interval '48 hours'${own} ORDER BY starts_at`, [did]))
      out.push({ key: `drive-${t.id}-${t.starts_at.getTime()}`, title: `Test drive with ${t.name}`, detail: t.starts_at.toISOString(), link: '/test-drives' });
  }
  if (user.role !== 'sales') {
    for (const i of await q(`SELECT id,number,customer_name,due_on FROM invoice_view WHERE dealership_id=$1 AND state='overdue' ORDER BY due_on`, [did]))
      out.push({ key: `invoice-${i.id}`, title: `${i.number} is overdue`, detail: `${i.customer_name}, due ${i.due_on}`, link: `/invoices/${i.id}` });
    for (const p of await q(`SELECT reference FROM paystack_events WHERE dealership_id=$1 AND status='needs_refund'`, [did]))
      out.push({ key: `refund-${p.reference}`, title: 'Online payment needs a refund', detail: `Paystack reference ${p.reference} arrived after the invoice was settled`, link: '/invoices' });
  }
  const read = new Set((await q('SELECT key FROM notification_reads WHERE user_id=$1', [user.id])).map((r) => r.key));
  return out.map((n) => ({ ...n, read: read.has(n.key) }));
}
insightRouter.get('/notifications', async (req, res) => res.json(await notifications(req.user)));
insightRouter.post('/notifications/read', async (req, res) => {
  for (const n of await notifications(req.user)) await q('INSERT INTO notification_reads (user_id,key) VALUES ($1,$2) ON CONFLICT DO NOTHING', [req.user.id, n.key]);
  res.json({ ok: true });
});
