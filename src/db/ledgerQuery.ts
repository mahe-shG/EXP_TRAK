import type { SQLiteBindValue, SQLiteDatabase } from 'expo-sqlite';
import { z } from 'zod';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from '../constants/categories';
import { isValidISODate } from '../utils/dates';

export const LEDGER_TARGETS = ['expenses', 'lends'] as const;
export const LEDGER_QUERY_TYPES = [
  'expense',
  'income',
  'all',
  'lent',
  'borrowed',
] as const;
export const LEDGER_PAYMENT_MODES = ['cash', 'upi', 'card'] as const;
export const LEDGER_GROUP_BY = [
  'none',
  'category',
  'month',
  'payment_mode',
  'person',
] as const;

const ALL_CATEGORIES = Array.from(
  new Set<string>([...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES])
);

function canonicalCategory(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  return (
    ALL_CATEGORIES.find(
      (category) => category.toLowerCase() === trimmed.toLowerCase()
    ) ?? trimmed
  );
}

const targetSchema = z.preprocess(
  (value) => (typeof value === 'string' ? value.trim().toLowerCase() : value),
  z.enum(LEDGER_TARGETS)
);

const optionalQueryTypeSchema = z.preprocess(
  (value) => {
    if (value === undefined || value === null) {
      return undefined;
    }
    if (typeof value === 'string') {
      const normalized = value.trim().toLowerCase();
      return normalized.length > 0 ? normalized : undefined;
    }
    return value;
  },
  z.enum(LEDGER_QUERY_TYPES).optional()
);

const categorySchema = z.preprocess(
  (value) => {
    if (value === undefined) {
      return undefined;
    }
    if (value === null) {
      return null;
    }
    if (typeof value !== 'string') {
      return value;
    }
    return canonicalCategory(value);
  },
  z
    .string()
    .refine((value) => ALL_CATEGORIES.includes(value), {
      message: `Category must be one of: ${ALL_CATEGORIES.join(', ')}.`,
    })
    .nullable()
    .optional()
);

const paymentModeSchema = z.preprocess(
  (value) => {
    if (value === undefined) {
      return undefined;
    }
    if (value === null) {
      return null;
    }
    if (typeof value === 'string') {
      const normalized = value.trim().toLowerCase();
      return normalized.length > 0 ? normalized : null;
    }
    return value;
  },
  z.enum(LEDGER_PAYMENT_MODES).nullable().optional()
);

const isoDateSchema = z.preprocess(
  (value) => (typeof value === 'string' ? value.trim() : value),
  z.string().refine(isValidISODate, {
    message: 'Expected a valid YYYY-MM-DD date.',
  })
);

const groupBySchema = z.preprocess(
  (value) => {
    if (typeof value === 'string') {
      const normalized = value.trim().toLowerCase();
      return normalized.length > 0 ? normalized : 'none';
    }
    return value;
  },
  z.enum(LEDGER_GROUP_BY)
);

const searchKeywordSchema = z.preprocess(
  (value) => {
    if (value === undefined) {
      return undefined;
    }
    if (value === null) {
      return null;
    }
    if (typeof value === 'string') {
      const trimmed = value.trim();
      return trimmed.length > 0 ? trimmed.slice(0, 120) : null;
    }
    return value;
  },
  z.string().nullable().optional()
);

/**
 * Strict schema for an LLM-produced ledger query spec.
 * The LLM only chooses filters; SQLite always computes the money totals.
 */
export const LedgerQuerySpec = z
  .object({
    target: targetSchema,
    type: optionalQueryTypeSchema,
    category: categorySchema,
    paymentMode: paymentModeSchema,
    startDate: isoDateSchema,
    endDate: isoDateSchema,
    groupBy: groupBySchema,
    searchKeyword: searchKeywordSchema,
  })
  .superRefine((value, ctx) => {
    const addIssue = (path: [string], message: string) => {
      ctx.addIssue({ code: 'custom', path, message });
    };

    if (value.startDate > value.endDate) {
      addIssue(['endDate'], 'endDate must be on or after startDate.');
    }

    if (value.target === 'expenses') {
      if (value.type === 'lent' || value.type === 'borrowed') {
        addIssue(
          ['type'],
          'Expense queries can only use expense, income, or all types.'
        );
      }
      if (value.groupBy === 'person') {
        addIssue(['groupBy'], 'Expense queries cannot group by person.');
      }
    } else {
      if (value.type === 'expense' || value.type === 'income') {
        addIssue(
          ['type'],
          'Lend queries can only use lent, borrowed, or all types.'
        );
      }
      if (value.category != null) {
        addIssue(['category'], 'Category only applies to expense queries.');
      }
      if (value.paymentMode != null) {
        addIssue(
          ['paymentMode'],
          'Payment mode only applies to expense queries.'
        );
      }
      if (value.groupBy === 'category' || value.groupBy === 'payment_mode') {
        addIssue(
          ['groupBy'],
          'Lend queries can only group by none, month, or person.'
        );
      }
    }
  });

export type LedgerQuerySpec = z.infer<typeof LedgerQuerySpec>;

export interface LedgerQueryRow {
  label: string;
  totalPaise: number;
  count: number;
}

export interface LedgerQueryResult {
  totalPaise: number;
  count: number;
  rows: LedgerQueryRow[];
  dateRangeLabel: string;
}

function toInteger(value: unknown): number {
  const numeric = Number(value ?? 0);
  return Number.isFinite(numeric) ? Math.round(numeric) : 0;
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}

function mapGroupRows(
  rows: Array<{ label: string | null; total: unknown; count: unknown }>
): LedgerQueryRow[] {
  return rows.map((row) => ({
    label: row.label ?? 'Unspecified',
    totalPaise: toInteger(row.total),
    count: toInteger(row.count),
  }));
}

async function runExpensesQuery(
  db: SQLiteDatabase,
  spec: LedgerQuerySpec,
  dateRangeLabel: string
): Promise<LedgerQueryResult> {
  const conditions = ['date >= ?', 'date <= ?'];
  const params: SQLiteBindValue[] = [spec.startDate, spec.endDate];

  if (spec.type === 'expense' || spec.type === 'income') {
    conditions.push('type = ?');
    params.push(spec.type);
  }
  if (spec.category) {
    conditions.push('category = ?');
    params.push(spec.category);
  }
  if (spec.paymentMode) {
    conditions.push('payment_mode = ?');
    params.push(spec.paymentMode);
  }

  const keyword = spec.searchKeyword?.trim();
  if (keyword) {
    conditions.push("LOWER(COALESCE(note, '')) LIKE ? ESCAPE '\\'");
    params.push(`%${escapeLike(keyword.toLowerCase())}%`);
  }

  const where = conditions.join(' AND ');

  const summary = await db.getFirstAsync<{
    total: unknown;
    count: unknown;
  }>(
    `SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*) AS count
     FROM expenses
     WHERE ${where};`,
    params
  );

  let rows: LedgerQueryRow[] = [];

  if (spec.groupBy === 'category') {
    const grouped = await db.getAllAsync<{
      label: string | null;
      total: unknown;
      count: unknown;
    }>(
      `SELECT category AS label, COALESCE(SUM(amount), 0) AS total, COUNT(*) AS count
       FROM expenses
       WHERE ${where}
       GROUP BY category
       ORDER BY total DESC, label ASC;`,
      params
    );
    rows = mapGroupRows(grouped);
  } else if (spec.groupBy === 'month') {
    const grouped = await db.getAllAsync<{
      label: string | null;
      total: unknown;
      count: unknown;
    }>(
      `SELECT substr(date, 1, 7) AS label, COALESCE(SUM(amount), 0) AS total, COUNT(*) AS count
       FROM expenses
       WHERE ${where}
       GROUP BY substr(date, 1, 7)
       ORDER BY label ASC;`,
      params
    );
    rows = mapGroupRows(grouped);
  } else if (spec.groupBy === 'payment_mode') {
    const grouped = await db.getAllAsync<{
      label: string | null;
      total: unknown;
      count: unknown;
    }>(
      `SELECT COALESCE(payment_mode, 'Unspecified') AS label,
              COALESCE(SUM(amount), 0) AS total,
              COUNT(*) AS count
       FROM expenses
       WHERE ${where}
       GROUP BY payment_mode
       ORDER BY total DESC, label ASC;`,
      params
    );
    rows = mapGroupRows(grouped);
  }

  return {
    totalPaise: toInteger(summary?.total),
    count: toInteger(summary?.count),
    rows,
    dateRangeLabel,
  };
}

async function runLendsQuery(
  db: SQLiteDatabase,
  spec: LedgerQuerySpec,
  dateRangeLabel: string
): Promise<LedgerQueryResult> {
  const conditions = ['l.date >= ?', 'l.date <= ?'];
  const params: SQLiteBindValue[] = [spec.startDate, spec.endDate];

  if (spec.type === 'lent' || spec.type === 'borrowed') {
    conditions.push('l.direction = ?');
    params.push(spec.type);
  }

  const keyword = spec.searchKeyword?.trim();
  if (keyword) {
    conditions.push(
      "(LOWER(COALESCE(l.note, '')) LIKE ? ESCAPE '\\' OR LOWER(p.name) LIKE ? ESCAPE '\\')"
    );
    const pattern = `%${escapeLike(keyword.toLowerCase())}%`;
    params.push(pattern, pattern);
  }

  const where = conditions.join(' AND ');
  const fromClause =
    'FROM lends l INNER JOIN people p ON p.id = l.person_id';

  const summary = await db.getFirstAsync<{
    total: unknown;
    count: unknown;
  }>(
    `SELECT COALESCE(SUM(l.amount), 0) AS total, COUNT(*) AS count
     ${fromClause}
     WHERE ${where};`,
    params
  );

  let rows: LedgerQueryRow[] = [];

  if (spec.groupBy === 'month') {
    const grouped = await db.getAllAsync<{
      label: string | null;
      total: unknown;
      count: unknown;
    }>(
      `SELECT substr(l.date, 1, 7) AS label,
              COALESCE(SUM(l.amount), 0) AS total,
              COUNT(*) AS count
       ${fromClause}
       WHERE ${where}
       GROUP BY substr(l.date, 1, 7)
       ORDER BY label ASC;`,
      params
    );
    rows = mapGroupRows(grouped);
  } else if (spec.groupBy === 'person') {
    const grouped = await db.getAllAsync<{
      label: string | null;
      total: unknown;
      count: unknown;
    }>(
      `SELECT p.name AS label,
              COALESCE(SUM(l.amount), 0) AS total,
              COUNT(*) AS count
       ${fromClause}
       WHERE ${where}
       GROUP BY p.id, p.name
       ORDER BY total DESC, label ASC;`,
      params
    );
    rows = mapGroupRows(grouped);
  }

  return {
    totalPaise: toInteger(summary?.total),
    count: toInteger(summary?.count),
    rows,
    dateRangeLabel,
  };
}

/**
 * Executes a validated `LedgerQuerySpec` using parameterized SQLite queries
 * only. Expense queries never touch lends/repayments, and lend queries never
 * touch expenses. All aggregate math happens in SQLite on integer paise.
 */
export async function runLedgerQuery(
  db: SQLiteDatabase,
  spec: LedgerQuerySpec
): Promise<LedgerQueryResult> {
  const dateRangeLabel =
    spec.startDate === spec.endDate
      ? spec.startDate
      : `${spec.startDate} to ${spec.endDate}`;

  if (spec.target === 'lends') {
    return runLendsQuery(db, spec, dateRangeLabel);
  }
  return runExpensesQuery(db, spec, dateRangeLabel);
}
