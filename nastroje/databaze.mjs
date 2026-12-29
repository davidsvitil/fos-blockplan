// Místní databáze účtů pro zkoušení na počítači. Tváří se stejně jako Cloudflare D1.
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

export function otevri(soubor = process.env.FOS_DB || fileURLToPath(new URL('../lokal/konten.sqlite', import.meta.url))) {
  if (soubor !== ':memory:') fs.mkdirSync(new URL('../lokal/', import.meta.url), { recursive: true });
  const db = new DatabaseSync(soubor);
  db.exec(fs.readFileSync(new URL('../server/schema.sql', import.meta.url), 'utf8'));
  const prikaz = (sql, a = []) => ({
    bind: (...b) => prikaz(sql, b),
    first: async () => db.prepare(sql).get(...a) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...a) }),
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...a).changes) } }),
  });
  return { prepare: sql => prikaz(sql), batch: async l => { for (const p of l) await p.run(); } };
}
