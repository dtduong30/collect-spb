// In-memory D1 fake over node:sqlite. Async like real D1, so a missing `await` fails tests.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

const migration = readFileSync(new URL('../migrations/0001_init.sql', import.meta.url), 'utf8');
const plain = (row) => (row ? { ...row } : null); // node:sqlite rows have a null prototype

export function makeDB() {
  const db = new DatabaseSync(':memory:');
  db.exec(migration);
  const prepare = (sql, args = []) => {
    const allSync = () => ({ results: db.prepare(sql).all(...args).map(plain) });
    return {
      bind: (...a) => prepare(sql, a),
      allSync,
      all: async () => allSync(),
      first: async () => plain(db.prepare(sql).get(...args)),
      run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
    };
  };
  const batch = async (stmts) => {
    db.exec('BEGIN');
    try {
      const out = stmts.map((s) => s.allSync());
      db.exec('COMMIT');
      return out;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  };
  return { prepare, batch };
}
