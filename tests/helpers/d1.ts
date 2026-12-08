/**
 * پیاده‌سازی سبک D1 روی sqlite داخلی Node برای تست‌ها.
 * فقط بخشی از API که سامانه استفاده می‌کند پیاده شده است:
 * prepare().bind().first()/all()/run() و batch().
 */
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

class ShimStatement {
  private readonly boundSql: string;
  private readonly params: unknown[];

  constructor(
    private readonly db: DatabaseSync,
    sql: string,
    params: unknown[] = [],
  ) {
    this.boundSql = sql;
    this.params = params;
  }

  bind(...params: unknown[]): ShimStatement {
    return new ShimStatement(this.db, this.boundSql, params);
  }

  async first<T = unknown>(colName?: string): Promise<T | null> {
    const stmt = this.db.prepare(this.boundSql);
    const row = stmt.get(...(this.params as never[])) as Record<string, unknown> | undefined;
    if (!row) return null;
    if (colName) return (row[colName] as T) ?? null;
    return row as T;
  }

  async all<T = unknown>(): Promise<{ results: T[]; success: true; meta: Record<string, unknown> }> {
    const stmt = this.db.prepare(this.boundSql);
    const rows = stmt.all(...(this.params as never[])) as T[];
    return { results: rows, success: true, meta: {} };
  }

  async run(): Promise<{ success: true; meta: Record<string, unknown> }> {
    const stmt = this.db.prepare(this.boundSql);
    const result = stmt.run(...(this.params as never[]));
    return { success: true, meta: { changes: Number(result.changes) } };
  }
}

export type ShimDatabase = D1Database & { exec(sql: string): void; close(): void };

type AnyStatement = ReturnType<ShimDatabase['prepare']>;

export function createTestDatabase(options: { applyMigrations?: boolean } = {}): ShimDatabase {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');

  if (options.applyMigrations !== false) {
    const dir = join(process.cwd(), 'migrations');
    const files = readdirSync(dir)
      .filter((file) => file.endsWith('.sql'))
      .sort();
    for (const file of files) {
      db.exec(readFileSync(join(dir, file), 'utf8'));
    }
  }

  const shim = {
    prepare: (sql: string) => new ShimStatement(db, sql) as unknown as AnyStatement,
    batch: async (statements: AnyStatement[]) => {
      db.exec('BEGIN');
      try {
        const results = [];
        for (const statement of statements) {
          results.push(await statement.run());
        }
        db.exec('COMMIT');
        return results;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    exec: (sql: string) => db.exec(sql),
    close: () => db.close(),
  };

  return shim as unknown as ShimDatabase;
}
