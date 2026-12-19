import type { SQLiteBindValue, SQLiteDatabase } from 'expo-sqlite';
import { shiftMonthISO } from '../utils/dates';

export type ExpenseType = 'expense' | 'income';
export type PaymentMode = 'cash' | 'upi' | 'card';

export interface Expense {
  id: number;
  amount: number; // integer paise
  type: ExpenseType;
  category: string;
  note: string | null;
  payment_mode: PaymentMode | null;
  date: string; // YYYY-MM-DD
  created_at: string; // full ISO timestamp
}

export interface ExpenseInput {
  amount: number; // integer paise
  type: ExpenseType;
  category: string;
  note?: string | null;
  payment_mode?: PaymentMode | null;
  date: string; // YYYY-MM-DD
}

export interface ExpenseFilters {
  month?: string; // YYYY-MM
  startDate?: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD
  category?: string;
  search?: string;
}

export interface MonthTotals {
  spent: number; // integer paise
  income: number; // integer paise
  balance: number; // income - spent (integer paise)
}

export interface CategoryBreakdownItem {
  category: string;
  total: number; // integer paise
  count: number;
  share: number; // 0..1 fraction of total expense for the month
}

export interface MonthTrendPoint extends MonthTotals {
  month: string; // YYYY-MM
}

function assertIntegerPaise(amount: number): void {
  if (!Number.isInteger(amount) || amount < 0) {
    throw new Error('Amount must be a non-negative integer in paise.');
  }
}

export async function addExpense(
  db: SQLiteDatabase,
  input: ExpenseInput
): Promise<number> {
  assertIntegerPaise(input.amount);

  const createdAt = new Date().toISOString();
  const result = await db.runAsync(
    `INSERT INTO expenses (amount, type, category, note, payment_mode, date, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?);`,
    [
      input.amount,
      input.type,
      input.category,
      input.note ?? null,
      input.payment_mode ?? null,
      input.date,
      createdAt,
    ]
  );

  return result.lastInsertRowId;
}

export async function updateExpense(
  db: SQLiteDatabase,
  id: number,
  input: ExpenseInput
): Promise<void> {
  assertIntegerPaise(input.amount);

  await db.runAsync(
    `UPDATE expenses
     SET amount = ?, type = ?, category = ?, note = ?, payment_mode = ?, date = ?
     WHERE id = ?;`,
    [
      input.amount,
      input.type,
      input.category,
      input.note ?? null,
      input.payment_mode ?? null,
      input.date,
      id,
    ]
  );
}

export async function deleteExpense(db: SQLiteDatabase, id: number): Promise<void> {
  await db.runAsync('DELETE FROM expenses WHERE id = ?;', [id]);
}

export async function restoreExpense(
  db: SQLiteDatabase,
  expense: Expense
): Promise<number> {
  assertIntegerPaise(expense.amount);

  const result = await db.runAsync(
    `INSERT INTO expenses (amount, type, category, note, payment_mode, date, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?);`,
    [
      expense.amount,
      expense.type,
      expense.category,
      expense.note,
      expense.payment_mode,
      expense.date,
      expense.created_at,
    ]
  );

  return result.lastInsertRowId;
}

export async function getExpenseById(
  db: SQLiteDatabase,
  id: number
): Promise<Expense | null> {
  return db.getFirstAsync<Expense>('SELECT * FROM expenses WHERE id = ?;', [id]);
}

export async function listExpenses(
  db: SQLiteDatabase,
  filters?: ExpenseFilters
): Promise<Expense[]> {
  const conditions: string[] = [];
  const params: SQLiteBindValue[] = [];

  if (filters?.month) {
    conditions.push('date >= ? AND date <= ?');
    params.push(`${filters.month}-01`, `${filters.month}-31`);
  }

  if (filters?.startDate) {
    conditions.push('date >= ?');
    params.push(filters.startDate);
  }

  if (filters?.endDate) {
    conditions.push('date <= ?');
    params.push(filters.endDate);
  }

  if (filters?.category) {
    conditions.push('category = ?');
    params.push(filters.category);
  }

  const searchTerm = filters?.search?.trim();
  if (searchTerm) {
    conditions.push("LOWER(COALESCE(note, '')) LIKE ?");
    params.push(`%${searchTerm.toLowerCase()}%`);
  }

  const whereClause =
    conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  return db.getAllAsync<Expense>(
    `SELECT * FROM expenses ${whereClause} ORDER BY date DESC, id DESC;`,
    params
  );
}

export async function getMonthTotals(
  db: SQLiteDatabase,
  month: string
): Promise<MonthTotals> {
  const row = await db.getFirstAsync<{ spent: number; income: number }>(
    `SELECT
       COALESCE(SUM(CASE WHEN type = 'expense' THEN amount ELSE 0 END), 0) AS spent,
       COALESCE(SUM(CASE WHEN type = 'income' THEN amount ELSE 0 END), 0) AS income
     FROM expenses
     WHERE date >= ? AND date <= ?;`,
    [`${month}-01`, `${month}-31`]
  );

  const spent = row?.spent ?? 0;
  const income = row?.income ?? 0;
  return {
    spent,
    income,
    balance: income - spent,
  };
}

/**
 * Expense-only category totals for a YYYY-MM month, sorted by spend descending.
 * Lends/repayments are never queried here (strict ledger separation).
 */
export async function getCategoryBreakdown(
  db: SQLiteDatabase,
  month: string
): Promise<CategoryBreakdownItem[]> {
  const rows = await db.getAllAsync<{
    category: string;
    total: number;
    count: number;
  }>(
    `SELECT
       category,
       COALESCE(SUM(amount), 0) AS total,
       COUNT(*) AS count
     FROM expenses
     WHERE type = 'expense' AND date >= ? AND date <= ?
     GROUP BY category
     ORDER BY total DESC, category ASC;`,
    [`${month}-01`, `${month}-31`]
  );

  const grandTotal = rows.reduce((sum, row) => sum + row.total, 0);

  return rows.map((row) => ({
    category: row.category,
    total: row.total,
    count: row.count,
    share: grandTotal > 0 ? row.total / grandTotal : 0,
  }));
}

/**
 * Six-month trend ending at `endMonth` (oldest to newest), e.g. shiftMonthISO(endMonth, -5)..endMonth.
 * Uses the same date bounds and type split as getMonthTotals so values match Home exactly.
 */
export async function getLastSixMonthsTotals(
  db: SQLiteDatabase,
  endMonth: string
): Promise<MonthTrendPoint[]> {
  const startMonth = shiftMonthISO(endMonth, -5);

  const rows = await db.getAllAsync<{
    month: string;
    spent: number;
    income: number;
  }>(
    `SELECT
       substr(date, 1, 7) AS month,
       COALESCE(SUM(CASE WHEN type = 'expense' THEN amount ELSE 0 END), 0) AS spent,
       COALESCE(SUM(CASE WHEN type = 'income' THEN amount ELSE 0 END), 0) AS income
     FROM expenses
     WHERE date >= ? AND date <= ?
     GROUP BY substr(date, 1, 7)
     ORDER BY month ASC;`,
    [`${startMonth}-01`, `${endMonth}-31`]
  );

  const byMonth = new Map(rows.map((row) => [row.month, row]));
  const result: MonthTrendPoint[] = [];

  for (let offset = 0; offset < 6; offset += 1) {
    const month = shiftMonthISO(startMonth, offset);
    const row = byMonth.get(month);
    const spent = row?.spent ?? 0;
    const income = row?.income ?? 0;
    result.push({
      month,
      spent,
      income,
      balance: income - spent,
    });
  }

  return result;
}
