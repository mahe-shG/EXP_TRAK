# Project Notes

App: Personal expense tracker Android app (manual expenses, lent/borrowed ledger, daily reminders, AI features). Offline-first, single user, no backend.

Stack: Expo (React Native) + TypeScript, expo-router, expo-sqlite, expo-notifications, zod, date-fns. No backend.

## Rules
- Money is stored as INTEGER PAISE, never floats. Convert only in the UI (`toPaise`, `formatINR`).
- Dates are ISO strings (`YYYY-MM-DD` for dates, full ISO for timestamps).
- Use `expo-sqlite` with `SQLiteProvider` and an `onInit` migration function. Use `PRAGMA user_version` for versioned migrations, and `PRAGMA foreign_keys = ON`.
- Only touch the files listed for the current task. Do not add features beyond the current phase.

## Folder Structure
```text
app/
  _layout.tsx
  (tabs)/
    _layout.tsx
    index.tsx
    lent.tsx
    summary.tsx
    settings.tsx
src/
  db/
    client.ts
  utils/
    money.ts
PROJECT_NOTES.md
```

## Database Schema
```sql
CREATE TABLE expenses (id INTEGER PRIMARY KEY AUTOINCREMENT, amount INTEGER NOT NULL, type TEXT NOT NULL, category TEXT NOT NULL, note TEXT, payment_mode TEXT, date TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE people (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE);
CREATE TABLE lends (id INTEGER PRIMARY KEY AUTOINCREMENT, person_id INTEGER NOT NULL REFERENCES people(id), direction TEXT NOT NULL, amount INTEGER NOT NULL, note TEXT, date TEXT NOT NULL, due_date TEXT, status TEXT NOT NULL DEFAULT 'pending');
CREATE TABLE repayments (id INTEGER PRIMARY KEY AUTOINCREMENT, lend_id INTEGER NOT NULL REFERENCES lends(id), amount INTEGER NOT NULL, date TEXT NOT NULL);
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE category_corrections (id INTEGER PRIMARY KEY AUTOINCREMENT, note TEXT NOT NULL, category TEXT NOT NULL);
CREATE INDEX idx_expenses_date ON expenses(date);
CREATE INDEX idx_lends_person ON lends(person_id);
CREATE INDEX idx_repayments_lend ON repayments(lend_id);
```

Current phase: Phase 1
