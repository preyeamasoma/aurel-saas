import { Router } from 'express';
import crypto from 'node:crypto';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { q, one, tx } from '../db.js';
import { config } from '../config.js';
import { fail, parse, required, text, money, id, email, optionalId, param, insert, update, find, audit, notFound } from '../lib/core.js';
import { roles } from '../lib/auth.js';
import { PLANS, usage } from '../lib/plans.js';
import { upload, saveFile, sendFile } from '../lib/files.js';
import { recordPayment } from './sales.js';

// ---- settings ----
export const settingsRouter = Router();
const settings = z.object({
  name: required(80), address: text(200), phone: text(30), email: z.union([z.literal(''), email]),
  currency: z.enum(['NGN', 'USD', 'GHS', 'ZAR', 'KES']), tax_bp: z.number().int().min(0).max(5000),
  invoice_prefix: z.string().trim().regex(/^[A-Za-z0-9]{1,8}$/, 'Use 1 to 8 letters or numbers'),
}).partial();
settingsRouter.get('/', roles(), async (req, res) => res.json(await one('SELECT * FROM dealerships WHERE id=$1', [req.did])));
settingsRouter.put('/', roles(), async (req, res) => {
  const b = parse(settings, req.body);
  if (!Object.keys(b).length) fail(400, 'Nothing to change');
  await tx(async (c) => {
    const keys = Object.keys(b);
    await q(`UPDATE dealerships SET ${keys.map((k, i) => `${k}=$${i + 2}`).join(',')} WHERE id=$1`, [req.did, ...Object.values(b)], c);
    await audit(c, req.user, 'changed', 'settings', req.did, keys.join(', '));
  });
  res.json({ ok: true });
});
settingsRouter.post('/logo', roles(), upload, async (req, res) => {
  await tx(async (c) => {
    const d = await one('SELECT logo_file_id FROM dealerships WHERE id=$1 FOR UPDATE', [req.did], c);
    const fileId = await saveFile(c, req.did, req.file);
    await q('UPDATE dealerships SET logo_file_id=$1 WHERE id=$2', [fileId, req.did], c);
    if (d.logo_file_id) await q('DELETE FROM files WHERE id=$1 AND dealership_id=$2', [d.logo_file_id, req.did], c);
  });
  res.status(201).json({ ok: true });
});
settingsRouter.get('/logo', async (req, res) => {
  const d = await one('SELECT logo_file_id FROM dealerships WHERE id=$1', [req.did]);
  await sendFile(res, req.did, d.logo_file_id);
});

// ---- public showroom: only safe columns are ever selected ----
export const publicRouter = Router();
const safe = `v.id,v.make,v.model,v.year,v.colour,v.mileage,v.fuel,v.transmission,v.condition,v.asking_price,v.description`;
const dealer = async (slug) => notFound(await one('SELECT id,name,slug,address,phone,email,currency,logo_file_id FROM dealerships WHERE slug=$1', [slug]), 'Showroom');
publicRouter.get('/:slug', async (req, res) => {
  const d = await dealer(req.params.slug);
  const vehicles = await q(`SELECT ${safe}, (SELECT file_id FROM vehicle_photos p WHERE p.vehicle_id=v.id ORDER BY p.id LIMIT 1) AS photo_id FROM vehicles v WHERE v.dealership_id=$1 AND v.status='available' ORDER BY v.asking_price DESC`, [d.id]);
  const { id: _, ...info } = d;
  res.json({ dealership: info, vehicles });
});
publicRouter.get('/:slug/vehicles/:id', async (req, res) => {
  const d = await dealer(req.params.slug);
  const v = notFound(await one(`SELECT ${safe} FROM vehicles v WHERE v.dealership_id=$1 AND v.id=$2 AND v.status='available'`, [d.id, param(req)]), 'Vehicle');
  v.photos = (await q('SELECT file_id FROM vehicle_photos WHERE dealership_id=$1 AND vehicle_id=$2 ORDER BY id', [d.id, v.id])).map((p) => p.file_id);
  res.json({ dealership: { name: d.name, slug: d.slug, phone: d.phone, email: d.email, currency: d.currency }, vehicle: v });
});
publicRouter.get('/:slug/files/:fileId', async (req, res) => {
  const d = await dealer(req.params.slug);
  const fileId = param(req, 'fileId');
  // only photos of available cars and the logo are public; receipts never are
  const ok = fileId === d.logo_file_id || await one(`SELECT 1 FROM vehicle_photos p JOIN vehicles v ON v.id=p.vehicle_id WHERE p.dealership_id=$1 AND p.file_id=$2 AND v.status='available'`, [d.id, fileId]);
  if (!ok) fail(404, 'File not found');
  await sendFile(res, d.id, fileId);
});
const enquiryLimit = rateLimit({ windowMs: 10 * 60e3, limit: config.test ? 1000 : 5, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many enquiries. Please try again later.' } });
publicRouter.post('/:slug/enquiries', enquiryLimit, async (req, res) => {
  const b = parse(z.object({ name: required(100), email: z.union([z.literal(''), email]).default(''), phone: text(30).default(''), message: required(1000), vehicle_id: optionalId.default(null), website: z.string().max(200).default('') }), req.body);
  if (b.website) return res.status(201).json({ ok: true }); // hidden field: only bots fill it in
  if (!b.email && !b.phone) fail(400, 'Leave an email or phone number');
  const d = await dealer(req.params.slug);
  await tx(async (c) => {
    if (b.vehicle_id) notFound(await one(`SELECT 1 FROM vehicles WHERE dealership_id=$1 AND id=$2 AND status='available'`, [d.id, b.vehicle_id], c), 'Vehicle');
    let customer = await one(`SELECT id FROM customers WHERE dealership_id=$1 AND (($2<>'' AND email=$2) OR ($3<>'' AND phone=$3)) LIMIT 1`, [d.id, b.email, b.phone], c);
    customer ||= await insert(c, 'customers', { dealership_id: d.id, name: b.name, email: b.email, phone: b.phone });
    await insert(c, 'enquiries', { dealership_id: d.id, customer_id: customer.id, vehicle_id: b.vehicle_id, message: `${b.name}: ${b.message}` });
    const lead = await insert(c, 'leads', { dealership_id: d.id, customer_id: customer.id, vehicle_id: b.vehicle_id, source: 'Website', notes: b.message, follow_up_on: new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(new Date()) });
    await audit(c, { dealership_id: d.id }, 'created', 'lead', lead.id, 'from public showroom');
  });
  res.status(201).json({ ok: true });
});

// ---- Paystack (test mode only) ----
async function paystack(path, body) {
  if (!config.paystackKey) fail(503, 'Paystack is not set up. Add PAYSTACK_SECRET_KEY (a test key) to the server .env file.');
  const r = await fetch(`https://api.paystack.co${path}`, { method: 'POST', headers: { Authorization: `Bearer ${config.paystackKey}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await r.json().catch(() => ({}));
  if (!r.ok || !json.status) fail(502, `Paystack refused the request: ${json.message || r.status}`);
  return json.data;
}
const reference = () => `aur_${crypto.randomBytes(12).toString('hex')}`;

export const billingRouter = Router();
billingRouter.get('/', roles(), async (req, res) => {
  const d = await one('SELECT plan FROM dealerships WHERE id=$1', [req.did]);
  const sub = await one('SELECT renews_until, subscription_code IS NOT NULL AS recurring FROM subscriptions WHERE dealership_id=$1', [req.did]);
  res.json({ plan: d.plan, plans: PLANS, usage: await usage(undefined, req.did), subscription: sub || null, configured: Boolean(config.paystackKey && config.paystackPlan) });
});
billingRouter.post('/upgrade', roles(), async (req, res) => {
  if (!config.paystackPlan) fail(503, 'Set PAYSTACK_PRO_PLAN_CODE in the server .env file (create a monthly plan in your Paystack test dashboard).');
  const ref = reference();
  await q(`INSERT INTO paystack_events (reference,dealership_id,purpose,amount,currency) VALUES ($1,$2,'subscription',$3,'NGN')`, [ref, req.did, PLANS.pro.price]);
  const data = await paystack('/transaction/initialize', { email: req.user.email, amount: PLANS.pro.price, currency: 'NGN', reference: ref, plan: config.paystackPlan, callback_url: `${config.appUrl}/billing` });
  res.json({ url: data.authorization_url });
});
billingRouter.post('/cancel', roles(), async (req, res) => {
  const sub = await one('SELECT * FROM subscriptions WHERE dealership_id=$1', [req.did]);
  if (sub?.subscription_code && sub.email_token) await paystack('/subscription/disable', { code: sub.subscription_code, token: sub.email_token });
  await tx(async (c) => {
    await q(`UPDATE dealerships SET plan='free' WHERE id=$1`, [req.did], c);
    await q('DELETE FROM subscriptions WHERE dealership_id=$1', [req.did], c);
    await audit(c, req.user, 'cancelled', 'subscription', req.did);
  });
  res.json({ ok: true });
});

export const paystackRouter = Router();
paystackRouter.post('/initialize', roles('manager', 'accountant'), async (req, res) => {
  const b = parse(z.object({ invoice_id: id, amount: money.min(10000), email }), req.body);
  const inv = notFound(await one('SELECT * FROM invoice_view WHERE dealership_id=$1 AND id=$2', [req.did, b.invoice_id]), 'Invoice');
  if (inv.status === 'void' || b.amount > inv.balance) fail(409, 'That amount is more than is owed');
  const { currency } = await one('SELECT currency FROM dealerships WHERE id=$1', [req.did]);
  const ref = reference();
  await q(`INSERT INTO paystack_events (reference,dealership_id,invoice_id,purpose,amount,currency) VALUES ($1,$2,$3,'invoice',$4,$5)`, [ref, req.did, inv.id, b.amount, currency]);
  const data = await paystack('/transaction/initialize', { email: b.email, amount: b.amount, currency, reference: ref, callback_url: `${config.appUrl}/paid` });
  res.json({ url: data.authorization_url });
});

// no cookie or CSRF token here: Paystack proves who it is by signing the exact bytes it sends
export async function webhook(req, res) {
  const signature = req.get('x-paystack-signature') || '';
  const expected = crypto.createHmac('sha512', config.paystackKey || crypto.randomBytes(32)).update(req.body).digest('hex');
  if (signature.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return res.status(401).end();
  let event;
  try { event = JSON.parse(req.body); } catch { return res.status(400).end(); }
  const data = event.data || {};
  if (event.event === 'charge.success') await tx((c) => chargeSucceeded(c, data));
  if (event.event === 'subscription.create') {
    await q('UPDATE subscriptions SET subscription_code=$1, email_token=$2 WHERE email=$3 AND (customer_code=$4 OR customer_code IS NULL)', [data.subscription_code, data.email_token, data.customer?.email, data.customer?.customer_code]);
  }
  if (event.event === 'subscription.disable') {
    await tx(async (c) => {
      const sub = await one('DELETE FROM subscriptions WHERE subscription_code=$1 RETURNING dealership_id', [data.subscription_code], c);
      if (sub) await q(`UPDATE dealerships SET plan='free' WHERE id=$1`, [sub.dealership_id], c);
    });
  }
  res.json({ ok: true });
}

async function goPro(c, did, data, ref) {
  await q(`UPDATE dealerships SET plan='pro' WHERE id=$1`, [did], c);
  await q(`INSERT INTO subscriptions (dealership_id,email,customer_code,renews_until) VALUES ($1,$2,$3,now()+interval '32 days')
    ON CONFLICT (dealership_id) DO UPDATE SET renews_until=now()+interval '32 days'`, [did, data.customer?.email || '', data.customer?.customer_code || null], c);
  await audit(c, { dealership_id: did }, 'paid', 'subscription', did, ref);
}

async function chargeSucceeded(c, data) {
  // locking the row means a repeated event waits, then sees it was already processed
  let e = await one('SELECT * FROM paystack_events WHERE reference=$1 FOR UPDATE', [String(data.reference)], c);
  if (!e) {
    // monthly renewals arrive with a new reference that we did not create
    const sub = data.plan?.plan_code === config.paystackPlan && config.paystackPlan
      ? await one('SELECT dealership_id FROM subscriptions WHERE customer_code=$1', [data.customer?.customer_code], c) : null;
    if (!sub || data.amount !== PLANS.pro.price || data.currency !== 'NGN') return;
    const added = await one(`INSERT INTO paystack_events (reference,dealership_id,purpose,amount,currency,status) VALUES ($1,$2,'subscription',$3,'NGN','processed') ON CONFLICT DO NOTHING RETURNING reference`, [data.reference, sub.dealership_id, data.amount], c);
    if (added) await goPro(c, sub.dealership_id, data, data.reference);
    return;
  }
  if (e.status !== 'pending' || data.amount !== e.amount || data.currency !== e.currency) return;
  let status = 'processed';
  if (e.purpose === 'subscription') await goPro(c, e.dealership_id, data, e.reference);
  else {
    const inv = await one('SELECT * FROM invoices WHERE id=$1 AND dealership_id=$2 FOR UPDATE', [e.invoice_id, e.dealership_id], c);
    const { paid } = await one('SELECT COALESCE(SUM(amount),0)::bigint AS paid FROM payments WHERE invoice_id=$1 AND reversed_at IS NULL', [e.invoice_id], c);
    if (inv.status === 'void' || e.amount > inv.amount_due - paid) status = 'needs_refund';
    else await recordPayment(c, { dealership_id: e.dealership_id }, { invoice_id: inv.id, amount: e.amount, method: 'paystack', reference: e.reference });
  }
  await q('UPDATE paystack_events SET status=$1 WHERE reference=$2', [status, e.reference], c);
}
