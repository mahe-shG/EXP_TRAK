import type { SQLiteDatabase } from 'expo-sqlite';

export interface BudgetInfo {
  category: string;
  monthlyLimit: number; // integer paise
  spent: number; // integer paise (current month expense)
  remaining: number; // monthlyLimit - spent (integer paise, can be negative)
  utilisation: number; // spent / monthlyLimit, 0..1+
  isOverLimit: boolean;
}

/** Fetch all budgets as a flat map: category -> monthly_limit (paise). */
export async function listBudgets(
  db: SQLiteDatabase
): Promise<Record<string, number>> {
  const rows = await db.getAllAsync<{ category: string; monthly_limit: number }>(
    'SELECT category, monthly_limit FROM budgets ORDER BY category;'
  );
  return Object.fromEntries(rows.map((r) => [r.category, r.monthly_limit]));
}

/** Upsert a monthly budget for a category. Validates positive integer paise. */
export async function upsertBudget(
  db: SQLiteDatabase,
  category: string,
  monthlyLimitPaise: number
): Promise<void> {
  if (!Number.isInteger(monthlyLimitPaise) || monthlyLimitPaise <= 0) {
    throw new Error('monthlyLimitPaise must be a positive integer.');
  }

  const now = new Date().toISOString();
  await db.runAsync(
    `INSERT INTO budgets (category, monthly_limit, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(category) DO UPDATE SET
       monthly_limit = excluded.monthly_limit,
       updated_at = excluded.updated_at;`,
    [category, monthlyLimitPaise, now]
  );
}

/** Delete a budget for a category. */
export async function deleteBudget(
  db: SQLiteDatabase,
  category: string
): Promise<void> {
  await db.runAsync('DELETE FROM budgets WHERE category = ?;', [category]);
}