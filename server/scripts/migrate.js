import fs from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { pool, tx, q } from '../src/db.js';

export async function migrate() {
  await q('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())');
  const dir = new URL('../migrations/', import.meta.url);
  for (const name of (await fs.readdir(dir)).filter((f) => f.endsWith('.sql')).sort()) {
    if ((await q('SELECT 1 FROM schema_migrations WHERE name=$1', [name])).length) continue;
    const sql = await fs.readFile(new URL(name, dir), 'utf8');
    await tx(async (c) => { await c.query(sql); await q('INSERT INTO schema_migrations (name) VALUES ($1)', [name], c); });
    console.log('Applied', name);
  }
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) { await migrate(); await pool.end(); }
