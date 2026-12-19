import { Router } from 'express';
import bcrypt from 'bcrypt';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { q, one, tx } from '../db.js';
import { config } from '../config.js';
import { fail, parse, required, email, password, param, audit, insert, notFound } from '../lib/core.js';
import { authenticate, roles, setSession, clearSession, issueCsrf, randomToken, sha256 } from '../lib/auth.js';
import { enforceLimit } from '../lib/plans.js';

export const slugify = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'dealer';
export const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, active: u.active });
const limiter = rateLimit({ windowMs: 15 * 60e3, limit: config.test ? 1000 : 20, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many attempts. Try again in 15 minutes.' } });
const DUMMY = bcrypt.hashSync('not-a-real-password', 12);

export const authRouter = Router();
authRouter.get('/csrf', (req, res) => res.json({ token: issueCsrf(res) }));

authRouter.post('/signup', limiter, async (req, res) => {
  const b = parse(z.object({ dealership: required(80), name: required(80), email, password }), req.body);
  const hash = await bcrypt.hash(b.password, 12);
  const user = await tx(async (c) => {
    if (await one('SELECT 1 FROM users WHERE email=$1', [b.email], c)) fail(409, 'That email already has an account');
    let slug = slugify(b.dealership);
    if (await one('SELECT 1 FROM dealerships WHERE slug=$1', [slug], c)) slug = `${slug}-${randomToken().slice(0, 6)}`;
    const d = await insert(c, 'dealerships', { name: b.dealership, slug, email: b.email });
    const u = await insert(c, 'users', { dealership_id: d.id, name: b.name, email: b.email, password_hash: hash, role: 'owner' });
    await audit(c, u, 'created', 'dealership', d.id, d.name);
    return u;
  });
  setSession(res, user);
  res.status(201).json(publicUser(user));
});

authRouter.post('/login', limiter, async (req, res) => {
  const b = parse(z.object({ email, password: z.string().max(72) }), req.body);
  const user = await one('SELECT * FROM users WHERE email=$1', [b.email]);
  const ok = await bcrypt.compare(b.password, user?.password_hash || DUMMY);
  if (!user || !ok || !user.active) fail(401, 'Wrong email or password');
  setSession(res, user);
  res.json(publicUser(user));
});

authRouter.post('/logout', (req, res) => { clearSession(res); res.json({ ok: true }); });

function printLink(label, path) {
  // no email service yet: links go to the server console, and only outside production
  if (config.test) return;
  if (config.production && !config.logAuthLinks) console.log(`${label} requested but not delivered. See docs/DEPLOY.md.`);
  else console.log(`\n${label}: ${config.appUrl}${path}\n`);
}

authRouter.post('/forgot', limiter, async (req, res) => {
  const b = parse(z.object({ email }), req.body);
  const user = await one('SELECT * FROM users WHERE email=$1 AND active', [b.email]);
  if (user) {
    const token = randomToken();
    await q(`INSERT INTO tokens (dealership_id,kind,token_hash,email,expires_at) VALUES ($1,'reset',$2,$3,now()+interval '1 hour')`, [user.dealership_id, sha256(token), user.email]);
    printLink('Password reset link', `/reset/${token}`);
  }
  res.json({ message: 'If that email has an account, a reset link has been created.' });
});

const takeToken = async (c, token, kind) => {
  const t = await one(`SELECT * FROM tokens WHERE token_hash=$1 AND kind=$2 AND used_at IS NULL AND expires_at>now() FOR UPDATE`, [sha256(String(token)), kind], c);
  if (!t) fail(400, 'This link is invalid, used or expired');
  await q('UPDATE tokens SET used_at=now() WHERE id=$1', [t.id], c);
  return t;
};

authRouter.post('/reset', limiter, async (req, res) => {
  const b = parse(z.object({ token: z.string().max(100), password }), req.body);
  const hash = await bcrypt.hash(b.password, 12);
  await tx(async (c) => {
    const t = await takeToken(c, b.token, 'reset');
    await q('UPDATE users SET password_hash=$1, token_version=token_version+1 WHERE email=$2 AND dealership_id=$3', [hash, t.email, t.dealership_id], c);
  });
  res.json({ ok: true });
});

authRouter.get('/invite/:token', async (req, res) => {
  const t = notFound(await one(`SELECT t.email,t.role,d.name AS dealership FROM tokens t JOIN dealerships d ON d.id=t.dealership_id
    WHERE token_hash=$1 AND kind='invite' AND used_at IS NULL AND expires_at>now()`, [sha256(req.params.token)]), 'Invite');
  res.json(t);
});

authRouter.post('/accept', limiter, async (req, res) => {
  const b = parse(z.object({ token: z.string().max(100), name: required(80), password }), req.body);
  const hash = await bcrypt.hash(b.password, 12);
  const user = await tx(async (c) => {
    const t = await takeToken(c, b.token, 'invite');
    await enforceLimit(c, t.dealership_id, 'users');
    const u = await insert(c, 'users', { dealership_id: t.dealership_id, name: b.name, email: t.email, password_hash: hash, role: t.role });
    await audit(c, u, 'joined', 'user', u.id, u.role);
    return u;
  });
  setSession(res, user);
  res.status(201).json(publicUser(user));
});

authRouter.get('/me', authenticate, async (req, res) => {
  const d = await one('SELECT id,name,slug,currency,tax_bp,plan,logo_file_id FROM dealerships WHERE id=$1', [req.did]);
  res.json({ user: publicUser(req.user), dealership: d });
});
authRouter.put('/me', authenticate, async (req, res) => {
  const b = parse(z.object({ name: required(80) }), req.body);
  await q('UPDATE users SET name=$1 WHERE id=$2 AND dealership_id=$3', [b.name, req.user.id, req.did]);
  res.json({ ok: true });
});
authRouter.post('/password', authenticate, limiter, async (req, res) => {
  const b = parse(z.object({ current: z.string().max(72), password }), req.body);
  if (!(await bcrypt.compare(b.current, req.user.password_hash))) fail(400, 'Current password is wrong');
  const u = await one('UPDATE users SET password_hash=$1, token_version=token_version+1 WHERE id=$2 RETURNING *', [await bcrypt.hash(b.password, 12), req.user.id]);
  setSession(res, u);
  res.json({ ok: true });
});

export const teamRouter = Router();

teamRouter.get('/staff', async (req, res) => {
  res.json(await q(`SELECT id,name,role FROM users WHERE dealership_id=$1 AND active ORDER BY name`, [req.did]));
});
teamRouter.get('/users', roles(), async (req, res) => {
  res.json({
    users: await q('SELECT id,name,email,role,active,created_at FROM users WHERE dealership_id=$1 ORDER BY active DESC,name', [req.did]),
    invites: await q(`SELECT id,email,role,expires_at FROM tokens WHERE dealership_id=$1 AND kind='invite' AND used_at IS NULL AND expires_at>now() ORDER BY id`, [req.did]),
  });
});
teamRouter.post('/invites', roles(), async (req, res) => {
  const b = parse(z.object({ email, role: z.enum(['manager', 'sales', 'accountant']) }), req.body);
  const token = randomToken();
  await tx(async (c) => {
    if (await one('SELECT 1 FROM users WHERE email=$1', [b.email], c)) fail(409, 'That email already has an account');
    await q(`UPDATE tokens SET used_at=now() WHERE dealership_id=$1 AND email=$2 AND kind='invite' AND used_at IS NULL`, [req.did, b.email], c);
    await enforceLimit(c, req.did, 'users');
    const t = await insert(c, 'tokens', { dealership_id: req.did, kind: 'invite', token_hash: sha256(token), email: b.email, role: b.role, expires_at: new Date(Date.now() + 72 * 3600e3) });
    await audit(c, req.user, 'invited', 'user', t.id, `${b.email} as ${b.role}`);
  });
  printLink(`Invite link for ${b.email}`, `/invite/${token}`);
  // only the owner receives this, so they can send it to the person themselves
  res.status(201).json({ link: `${config.appUrl}/invite/${token}` });
});
teamRouter.delete('/invites/:id', roles(), async (req, res) => {
  notFound(await one(`UPDATE tokens SET used_at=now() WHERE dealership_id=$1 AND id=$2 AND kind='invite' RETURNING id`, [req.did, param(req)]), 'Invite');
  res.json({ ok: true });
});
teamRouter.put('/users/:id', roles(), async (req, res) => {
  const b = parse(z.object({ role: z.enum(['manager', 'sales', 'accountant']).optional(), active: z.boolean().optional() }), req.body);
  const uid = param(req);
  await tx(async (c) => {
    const u = notFound(await one('SELECT * FROM users WHERE dealership_id=$1 AND id=$2 FOR UPDATE', [req.did, uid], c), 'User');
    if (u.role === 'owner') fail(400, 'The owner cannot be changed or deactivated');
    if (b.active === true && !u.active) await enforceLimit(c, req.did, 'users');
    await q('UPDATE users SET role=$1, active=$2, token_version=token_version+1 WHERE id=$3', [b.role ?? u.role, b.active ?? u.active, uid], c);
    await audit(c, req.user, b.active === false ? 'deactivated' : 'changed', 'user', uid, u.email);
  });
  res.json({ ok: true });
});
