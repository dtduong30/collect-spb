// In-memory D1 fake over node:sqlite. Methods are sync; callers may `await` them.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

const migration = readFileSync(new URL('../migrations/0001_init.sql', import.meta.url), 'utf8');

export function makeDB() {
  const db = new DatabaseSync(':memory:');
  db.exec(migration);
  const prepare = (sql, args = []) => ({
    bind: (...a) => prepare(sql, a),
    all: () => ({ results: db.prepare(sql).all(...args) }),
    first: () => db.prepare(sql).get(...args) ?? null,
    run: () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
  });
  const batch = (stmts) => {
    db.exec('BEGIN');
    try {
      const out = stmts.map((s) => s.all());
      db.exec('COMMIT');
      return out;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  };
  return { prepare, batch };
}
