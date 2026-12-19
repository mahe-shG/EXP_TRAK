import type { SQLiteDatabase } from 'expo-sqlite';
import { currentMonthISO, todayISO } from '../utils/dates';
import type { ExpenseType, PaymentMode } from './expenses';

export interface RecurringRule {
  id: number;
  amount: number; // integer paise
  type: ExpenseType;
  category: string;
  note: string | null;
  payment_mode: PaymentMode | null;
  day_of_month: number; // 1..28
  last_generated_month: string | null; // YYYY-MM
  active: boolean;
  created_at: string;
}

export interface RecurringRuleInput {
  amount: number; // positive integer paise
  type: ExpenseType;
  category: string;
  dayOfMonth: number; // 1..28
  note?: string | null;
  paymentMode?: PaymentMode | null;
}

interface RecurringRuleRow {
  id: number;
  amount: number;
  type: ExpenseType;
  category: string;
  note: string | null;
  payment_mode: PaymentMode | null;
  day_of_month: number;
  last_generated_month: string | null;
  active: number;
  created_at: string;
}

const VALID_TYPES: readonly ExpenseType[] = ['expense', 'income'];
const VALID_PAYMENT_MODES: readonly PaymentMode[] = ['cash', 'upi', 'card'];

function mapRuleRow(row: RecurringRuleRow): RecurringRule {
  return {
    ...row,
    active: row.active === 1,
  };
}

export async function listRecurringRules(
  db: SQLiteDatabase
): Promise<RecurringRule[]> {
  const rows = await db.getAllAsync<RecurringRuleRow>(
    `SELECT * FROM recurring_rules
     ORDER BY day_of_month ASC, id ASC;`
  );
  return rows.map(mapRuleRow);
}

export async function createRecurringRule(
  db: SQLiteDatabase,
  input: RecurringRuleInput
): Promise<number> {
  if (!Number.isInteger(input.amount) || input.amount <= 0) {
    throw new Error('Amount must be a positive integer in paise.');
  }
  if (!VALID_TYPES.includes(input.type)) {
    throw new Error("Type must be 'expense' or 'income'.");
  }
  const category = input.category.trim();
  if (!category) {
    throw new Error('Category is required.');
  }
  if (
    !Number.isInteger(input.dayOfMonth) ||
    input.dayOfMonth < 1 ||
    input.dayOfMonth > 28
  ) {
    throw new Error('Day of month must be between 1 and 28.');
  }
  const paymentMode = input.paymentMode ?? null;
  if (paymentMode !== null && !VALID_PAYMENT_MODES.includes(paymentMode)) {
    throw new Error("Payment mode must be 'cash', 'upi', 'card' or null.");
  }

  const trimmedNote = input.note?.trim() ?? '';
  const note = trimmedNote.length > 0 ? trimmedNote : null;
  const createdAt = new Date().toISOString();

  const result = await db.runAsync(
    `INSERT INTO recurring_rules
       (amount, type, category, note, payment_mode, day_of_month, last_generated_month, active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, NULL, 1, ?);`,
    [
      input.amount,
      input.type,
      category,
      note,
      paymentMode,
      input.dayOfMonth,
      createdAt,
    ]
  );

  return result.lastInsertRowId;
}

export async function toggleRecurringRule(
  db: SQLiteDatabase,
  id: number,
  active: boolean
): Promise<void> {
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error('Invalid recurring rule id.');
  }
  await db.runAsync(
    'UPDATE recurring_rules SET active = ? WHERE id = ?;',
    [active ? 1 : 0, id]
  );
}

export async function deleteRecurringRule(
  db: SQLiteDatabase,
  id: number
): Promise<void> {
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error('Invalid recurring rule id.');
  }
  await db.runAsync('DELETE FROM recurring_rules WHERE id = ?;', [id]);
}

/**
 * Inserts at most one expense/income row per active rule for the current
 * calendar month once its day has arrived. Idempotent via last_generated_month.
 * Only writes to `expenses` and `recurring_rules` (never lends/repayments).
 */
export async function runRecurringCatchUp(
  db: SQLiteDatabase
): Promise<{ insertedCount: number }> {
  const currentMonth = currentMonthISO();
  const currentDay = Number(todayISO().slice(8, 10));
  let insertedCount = 0;

  await db.withTransactionAsync(async () => {
    const dueRules = await db.getAllAsync<RecurringRuleRow>(
      `SELECT * FROM recurring_rules
       WHERE active = 1
         AND day_of_month <= ?
         AND (last_generated_month IS NULL OR last_generated_month < ?)
       ORDER BY day_of_month ASC, id ASC;`,
      [currentDay, currentMonth]
    );

    for (const rule of dueRules) {
      // Claim the month first inside the transaction so concurrent catch-up
      // calls cannot insert duplicate rows for the same rule and month.
      const claim = await db.runAsync(
        `UPDATE recurring_rules
         SET last_generated_month = ?
         WHERE id = ?
           AND active = 1
           AND (last_generated_month IS NULL OR last_generated_month < ?);`,
        [currentMonth, rule.id, currentMonth]
      );

      if (claim.changes === 0) {
        continue;
      }

      const day = Math.min(28, Math.max(1, rule.day_of_month));
      const date = `${currentMonth}-${String(day).padStart(2, '0')}`;
      await db.runAsync(
        `INSERT INTO expenses (amount, type, category, note, payment_mode, date, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?);`,
        [
          rule.amount,
          rule.type,
          rule.category,
          rule.note,
          rule.payment_mode,
          date,
          new Date().toISOString(),
        ]
      );
      insertedCount += 1;
    }
  });

  return { insertedCount };
}
