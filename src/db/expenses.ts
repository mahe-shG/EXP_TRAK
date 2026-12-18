import type { SQLiteBindValue, SQLiteDatabase } from 'expo-sqlite';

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
