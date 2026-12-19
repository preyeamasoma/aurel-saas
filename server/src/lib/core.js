import { z } from 'zod';
import { q, one } from '../db.js';

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export const fail = (status, message) => { throw new HttpError(status, message); };
export const notFound = (row, what = 'Record') => row || fail(404, `${what} not found`);

// input validation
export const text = (max = 200) => z.string().trim().max(max);
export const required = (max = 200) => z.string().trim().min(1, 'Required').max(max);
export const money = z.number().int().min(0).max(1_000_000_000_000_00);
export const id = z.coerce.number().int().positive().max(2147483647);
export const optionalId = z.preprocess((v) => (v === '' || v === null || v === undefined ? null : v), id.nullable());
export const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-01-31').refine((s) => !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s), 'Not a real date');
export const email = z.string().trim().toLowerCase().email('Enter a valid email').max(200);
export const password = z.string().min(8, 'At least 8 characters').max(72);
export const parse = (schema, data) => schema.parse(data ?? {});
export const param = (req, name = 'id') => {
  const r = id.safeParse(req.params[name]);
  return r.success ? r.data : fail(404, 'Record not found');
};

// SQL helpers. Column names always come from our own zod schemas, never from the request.
export async function insert(client, table, values) {
  const keys = Object.keys(values);
  return one(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(',')}) RETURNING *`, Object.values(values), client);
}
export async function update(client, table, dealershipId, rowId, values) {
  const keys = Object.keys(values);
  if (!keys.length) fail(400, 'Nothing to change');
  return notFound(await one(
    `UPDATE ${table} SET ${keys.map((k, i) => `${k}=$${i + 3}`).join(',')} WHERE dealership_id=$1 AND id=$2 RETURNING *`,
    [dealershipId, rowId, ...Object.values(values)], client));
}
export async function find(table, dealershipId, rowId, client, lock = false) {
  return notFound(await one(`SELECT * FROM ${table} WHERE dealership_id=$1 AND id=$2${lock ? ' FOR UPDATE' : ''}`, [dealershipId, rowId], client));
}

// paginated, searchable list
export async function list(req, { sql, params, search = [], order }) {
  const page = Math.max(1, Math.min(100000, parseInt(req.query.page, 10) || 1));
  const size = Math.max(1, Math.min(200, parseInt(req.query.size, 10) || 20));
  const p = [...params];
  let where = '';
  const term = String(req.query.q || '').trim().slice(0, 100);
  if (term && search.length) {
    p.push(`%${term.replace(/[\\%_]/g, '\\$&')}%`);
    where = ` WHERE (${search.map((c) => `x.${c}::text ILIKE $${p.length}`).join(' OR ')})`;
  }
  const rows = await q(`SELECT x.*, COUNT(*) OVER()::int AS _total FROM (${sql}) x${where} ORDER BY ${order} LIMIT ${size} OFFSET ${(page - 1) * size}`, p);
  const total = rows[0]?._total || 0;
  rows.forEach((r) => delete r._total);
  return { rows, total, page, size };
}

export const audit = (client, user, action, entity, entityId, detail = '') =>
  q('INSERT INTO audit_log (dealership_id,user_id,action,entity,entity_id,detail) VALUES ($1,$2,$3,$4,$5,$6)',
    [user.dealership_id, user.id ?? null, action, entity, entityId, detail], client);
