import pg from 'pg';
import { config } from './config.js';

// BIGINT money arrives as a string. Convert it, and refuse anything JavaScript cannot hold exactly.
pg.types.setTypeParser(20, (v) => {
  const n = Number(v);
  if (!Number.isSafeInteger(n)) throw new Error('Number too large to handle safely');
  return n;
});
pg.types.setTypeParser(1082, (v) => v); // keep DATE as YYYY-MM-DD

export const pool = new pg.Pool({ connectionString: config.databaseUrl });
export const q = async (sql, params, client = pool) => (await client.query(sql, params)).rows;
export const one = async (sql, params, client = pool) => (await client.query(sql, params)).rows[0];

export async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}
