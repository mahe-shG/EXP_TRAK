import type { SQLiteDatabase } from 'expo-sqlite';

export const DB_NAME = 'expenses.db';

const SCHEMA_V1_SQL = `
  CREATE TABLE expenses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    amount INTEGER NOT NULL,
    type TEXT NOT NULL,
    category TEXT NOT NULL,
    note TEXT,
    payment_mode TEXT,
    date TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE people (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE
  );
  CREATE TABLE lends (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    person_id INTEGER NOT NULL REFERENCES people(id),
    direction TEXT NOT NULL,
    amount INTEGER NOT NULL,
    note TEXT,
    date TEXT NOT NULL,
    due_date TEXT,
    status TEXT NOT NULL DEFAULT 'pending'
  );
  CREATE TABLE repayments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lend_id INTEGER NOT NULL REFERENCES lends(id),
    amount INTEGER NOT NULL,
    date TEXT NOT NULL
  );
  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT
  );
  CREATE TABLE category_corrections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    note TEXT NOT NULL,
    category TEXT NOT NULL
  );
  CREATE INDEX idx_expenses_date ON expenses(date);
  CREATE INDEX idx_lends_person ON lends(person_id);
  CREATE INDEX idx_repayments_lend ON repayments(lend_id);
`;

export async function migrate(db: SQLiteDatabase): Promise<void> {
  await db.execAsync('PRAGMA foreign_keys = ON;');

  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version;');
  const currentVersion = row?.user_version ?? 0;

  if (currentVersion === 0) {
    await db.withTransactionAsync(async () => {
      await db.execAsync(SCHEMA_V1_SQL);
      await db.execAsync('PRAGMA user_version = 1;');
    });
  }

  if (__DEV__) {
    const tables = await db.getAllAsync<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name;"
    );
    console.log(
      '[DB] Tables:',
      tables.map((t) => t.name)
    );
  }
}
