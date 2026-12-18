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

const SCHEMA_V2_TABLES_SQL = `
  CREATE TABLE IF NOT EXISTS budgets (
    category TEXT PRIMARY KEY,
    monthly_limit INTEGER NOT NULL CHECK (monthly_limit > 0),
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS recurring_rules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    amount INTEGER NOT NULL CHECK (amount > 0),
    type TEXT NOT NULL CHECK (type IN ('expense', 'income')),
    category TEXT NOT NULL,
    note TEXT,
    payment_mode TEXT CHECK (payment_mode IN ('cash', 'upi', 'card') OR payment_mode IS NULL),
    day_of_month INTEGER NOT NULL CHECK (day_of_month BETWEEN 1 AND 28),
    last_generated_month TEXT,
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS ai_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    feature TEXT NOT NULL CHECK (feature IN ('parse_entry', 'categorize', 'insights', 'draft_reminder')),
    input_text TEXT NOT NULL,
    raw_output TEXT,
    parsed_json TEXT,
    status TEXT NOT NULL CHECK (status IN ('confirmed_unedited', 'confirmed_edited', 'cancelled', 'error')),
    edited_fields TEXT,
    latency_ms INTEGER,
    created_at TEXT NOT NULL
  );
`;

const SCHEMA_V2_INDEXES_SQL = `
  CREATE INDEX IF NOT EXISTS idx_expenses_cat_date ON expenses(category, date);
  CREATE INDEX IF NOT EXISTS idx_lends_status_due ON lends(status, due_date);
  CREATE INDEX IF NOT EXISTS idx_ai_log_feature_date ON ai_log(feature, created_at);
`;

export async function migrate(db: SQLiteDatabase): Promise<void> {
  // SQLite forbids changing journal_mode or foreign_keys inside a transaction.
  await db.execAsync('PRAGMA journal_mode = WAL;');
  await db.execAsync('PRAGMA foreign_keys = ON;');

  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version;');
  let currentVersion = row?.user_version ?? 0;

  if (currentVersion < 1) {
    await db.withTransactionAsync(async () => {
      await db.execAsync(SCHEMA_V1_SQL);
      await db.execAsync('PRAGMA user_version = 1;');
    });
    currentVersion = 1;
  }

  if (currentVersion < 2) {
    await db.withTransactionAsync(async () => {
      await db.execAsync(SCHEMA_V2_TABLES_SQL);

      const columns = await db.getAllAsync<{ name: string }>(
        'PRAGMA table_info(lends);'
      );
      const columnNames = new Set(columns.map((c) => c.name));

      if (!columnNames.has('waived_amount')) {
        await db.execAsync(
          'ALTER TABLE lends ADD COLUMN waived_amount INTEGER NOT NULL DEFAULT 0;'
        );
      }
      if (!columnNames.has('settled_at')) {
        await db.execAsync('ALTER TABLE lends ADD COLUMN settled_at TEXT;');
      }

      await db.execAsync(SCHEMA_V2_INDEXES_SQL);
      await db.execAsync('PRAGMA user_version = 2;');
    });
    currentVersion = 2;
  }

  if (__DEV__) {
    const versionRow = await db.getFirstAsync<{ user_version: number }>(
      'PRAGMA user_version;'
    );
    const journalRow = await db.getFirstAsync<{ journal_mode: string }>(
      'PRAGMA journal_mode;'
    );
    const tables = await db.getAllAsync<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name;"
    );
    console.log('[DB] user_version:', versionRow?.user_version ?? 0);
    console.log('[DB] journal_mode:', journalRow?.journal_mode ?? 'unknown');
    console.log(
      '[DB] Tables:',
      tables.map((t) => t.name)
    );
  }
}
