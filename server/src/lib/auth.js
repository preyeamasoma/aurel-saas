import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { one } from '../db.js';
import { fail } from './core.js';

const cookieOptions = { httpOnly: true, sameSite: 'lax', secure: config.production, path: '/' };
export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
export const randomToken = () => crypto.randomBytes(32).toString('hex');

export function setSession(res, user) {
  res.cookie('session', jwt.sign({ uid: user.id, v: user.token_version }, config.jwtSecret, { expiresIn: '8h' }), { ...cookieOptions, maxAge: 8 * 3600e3 });
}
export const clearSession = (res) => res.clearCookie('session', cookieOptions);

// CSRF: a signed random value in a readable cookie must be echoed back in a header
const sign = (v) => crypto.createHmac('sha256', config.jwtSecret).update(v).digest('hex');
export function issueCsrf(res) {
  const v = randomToken();
  const token = `${v}.${sign(v)}`;
  res.cookie('csrf', token, { ...cookieOptions, httpOnly: false });
  return token;
}
export function csrf(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const header = req.get('x-csrf-token') || '';
  const [v, mac] = header.split('.');
  if (!v || header !== req.cookies.csrf || mac !== sign(v)) return res.status(403).json({ error: 'Your session expired. Refresh the page and try again.' });
  next();
}

// The dealership and role always come from the database row for the signed-in user.
export async function authenticate(req, res, next) {
  let payload;
  try { payload = jwt.verify(req.cookies.session || '', config.jwtSecret); } catch { fail(401, 'Please sign in'); }
  const user = await one('SELECT id,dealership_id,name,email,role,active,token_version,password_hash FROM users WHERE id=$1', [payload.uid]);
  if (!user || !user.active || user.token_version !== payload.v) fail(401, 'Please sign in');
  req.user = user;
  req.did = user.dealership_id;
  next();
}

export const roles = (...allowed) => (req, res, next) => {
  if (req.user.role !== 'owner' && !allowed.includes(req.user.role)) fail(403, 'Your role does not allow this');
  next();
};
export const canSeeCost = (user) => user.role !== 'sales';
