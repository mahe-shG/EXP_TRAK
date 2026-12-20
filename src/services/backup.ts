import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import type { SQLiteDatabase } from 'expo-sqlite';
import { z } from 'zod';
import { todayISO } from '../utils/dates';
import { safeRefreshReminders } from './notifications';

export const BACKUP_SCHEMA_VERSION = 2;
const BACKUP_APP_ID = 'EXP_TRAK';

const nullableString = z.string().nullable();
const nullableInt = z.number().int().nullable();

const expenseRowSchema = z.object({
  id: z.number().int(),
  amount: z.number().int(),
  type: z.enum(['expense', 'income']),
  category: z.string(),
  note: nullableString,
  payment_mode: z.enum(['cash', 'upi', 'card']).nullable(),
  date: z.string(),
  created_at: z.string(),
});

const personRowSchema = z.object({
  id: z.number().int(),
  name: z.string(),
});

const lendRowSchema = z.object({
  id: z.number().int(),
  person_id: z.number().int(),
  direction: z.enum(['lent', 'borrowed']),
  amount: z.number().int(),
  note: nullableString,
  date: z.string(),
  due_date: nullableString,
  status: z.enum(['pending', 'settled']),
  waived_amount: z.number().int().default(0),
  settled_at: nullableString.default(null),
});

const repaymentRowSchema = z.object({
  id: z.number().int(),
  lend_id: z.number().int(),
  amount: z.number().int(),
  date: z.string(),
});

const budgetRowSchema = z.object({
  category: z.string(),
  monthly_limit: z.number().int(),
  updated_at: z.string(),
});

const recurringRuleRowSchema = z.object({
  id: z.number().int(),
  amount: z.number().int(),
  type: z.enum(['expense', 'income']),
  category: z.string(),
  note: nullableString,
  payment_mode: z.enum(['cash', 'upi', 'card']).nullable(),
  day_of_month: z.number().int().min(1).max(28),
  last_generated_month: nullableString,
  active: z.number().int().min(0).max(1),
  created_at: z.string(),
});

const settingRowSchema = z.object({
  key: z.string(),
  value: nullableString,
});

const categoryCorrectionRowSchema = z.object({
  id: z.number().int(),
  note: z.string(),
  category: z.string(),
});

const aiLogRowSchema = z.object({
  id: z.number().int(),
  feature: z.enum(['parse_entry', 'categorize', 'insights', 'draft_reminder']),
  input_text: z.string(),
  raw_output: nullableString,
  parsed_json: nullableString,
  status: z.enum([
    'confirmed_unedited',
    'confirmed_edited',
    'cancelled',
    'error',
  ]),
  edited_fields: nullableString,
  latency_ms: nullableInt,
  created_at: z.string(),
});

const backupTablesSchema = z.object({
  expenses: z.array(expenseRowSchema),
  people: z.array(personRowSchema),
  lends: z.array(lendRowSchema),
  repayments: z.array(repaymentRowSchema),
  budgets: z.array(budgetRowSchema).default([]),
  recurring_rules: z.array(recurringRuleRowSchema).default([]),
  settings: z.array(settingRowSchema),
  category_corrections: z.array(categoryCorrectionRowSchema),
  ai_log: z.array(aiLogRowSchema).default([]),
});

const backupPayloadSchema = z.object({
  schemaVersion: z.number().int().min(1),
  exportedAt: z.string(),
  app: z.literal(BACKUP_APP_ID),
  tables: backupTablesSchema,
});

const backupEnvelopeSchema = z.object({
  schemaVersion: z.number().int().min(1),
  app: z.literal(BACKUP_APP_ID),
});

export type BackupPayload = z.infer<typeof backupPayloadSchema>;
export type BackupTables = BackupPayload['tables'];

export interface BackupTableCounts {
  expenses: number;
  people: number;
  lends: number;
  repayments: number;
  budgets: number;
  recurring_rules: number;
  settings: number;
  category_corrections: number;
  ai_log: number;
}

export interface BackupFileResult {
  fileName: string;
  uri: string;
  shared: boolean;
}

export interface PickedBackup {
  fileName: string;
  payload: BackupPayload;
  counts: BackupTableCounts;
}

type ExpenseExportRow = z.infer<typeof expenseRowSchema>;
type PersonExportRow = z.infer<typeof personRowSchema>;
type LendExportRow = z.infer<typeof lendRowSchema>;
type RepaymentExportRow = z.infer<typeof repaymentRowSchema>;
type BudgetExportRow = z.infer<typeof budgetRowSchema>;
type RecurringRuleExportRow = z.infer<typeof recurringRuleRowSchema>;
type SettingExportRow = z.infer<typeof settingRowSchema>;
type CategoryCorrectionExportRow = z.infer<typeof categoryCorrectionRowSchema>;
type AiLogExportRow = z.infer<typeof aiLogRowSchema>;

const DELETE_ORDER = [
  'repayments',
  'lends',
  'people',
  'expenses',
  'budgets',
  'recurring_rules',
  'settings',
  'category_corrections',
  'ai_log',
] as const;

function describeZodError(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) {
    return 'Invalid backup structure.';
  }
  const path = issue.path.length > 0 ? `${issue.path.join('.')}: ` : '';
  return `${path}${issue.message}`;
}

function countBackupRows(tables: BackupTables): BackupTableCounts {
  return {
    expenses: tables.expenses.length,
    people: tables.people.length,
    lends: tables.lends.length,
    repayments: tables.repayments.length,
    budgets: tables.budgets.length,
    recurring_rules: tables.recurring_rules.length,
    settings: tables.settings.length,
    category_corrections: tables.category_corrections.length,
    ai_log: tables.ai_log.length,
  };
}

async function writeAndShare(
  fileName: string,
  content: string,
  mimeType: string,
  dialogTitle: string
): Promise<BackupFileResult> {
  const file = new File(Paths.cache, fileName);
  file.create({ overwrite: true });
  await file.write(content);

  const shared = await Sharing.isAvailableAsync();
  if (shared) {
    await Sharing.shareAsync(file.uri, { mimeType, dialogTitle });
  }

  return { fileName, uri: file.uri, shared };
}

export async function exportBackupJson(
  db: SQLiteDatabase
): Promise<BackupFileResult> {
  const [
    expenses,
    people,
    lends,
    repayments,
    budgets,
    recurringRules,
    settings,
    categoryCorrections,
    aiLog,
  ] = await Promise.all([
    db.getAllAsync<ExpenseExportRow>(
      `SELECT id, amount, type, category, note, payment_mode, date, created_at
       FROM expenses ORDER BY id ASC;`
    ),
    db.getAllAsync<PersonExportRow>(
      'SELECT id, name FROM people ORDER BY id ASC;'
    ),
    db.getAllAsync<LendExportRow>(
      `SELECT id, person_id, direction, amount, note, date, due_date, status,
              waived_amount, settled_at
       FROM lends ORDER BY id ASC;`
    ),
    db.getAllAsync<RepaymentExportRow>(
      'SELECT id, lend_id, amount, date FROM repayments ORDER BY id ASC;'
    ),
    db.getAllAsync<BudgetExportRow>(
      'SELECT category, monthly_limit, updated_at FROM budgets ORDER BY category ASC;'
    ),
    db.getAllAsync<RecurringRuleExportRow>(
      `SELECT id, amount, type, category, note, payment_mode, day_of_month,
              last_generated_month, active, created_at
       FROM recurring_rules ORDER BY id ASC;`
    ),
    db.getAllAsync<SettingExportRow>(
      'SELECT key, value FROM settings ORDER BY key ASC;'
    ),
    db.getAllAsync<CategoryCorrectionExportRow>(
      'SELECT id, note, category FROM category_corrections ORDER BY id ASC;'
    ),
    db.getAllAsync<AiLogExportRow>(
      `SELECT id, feature, input_text, raw_output, parsed_json, status,
              edited_fields, latency_ms, created_at
       FROM ai_log ORDER BY id ASC;`
    ),
  ]);

  const payload: BackupPayload = {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    app: BACKUP_APP_ID,
    tables: {
      expenses,
      people,
      lends,
      repayments,
      budgets,
      recurring_rules: recurringRules,
      settings,
      category_corrections: categoryCorrections,
      ai_log: aiLog,
    },
  };

  return writeAndShare(
    `exp-trak-backup-${todayISO()}.json`,
    JSON.stringify(payload, null, 2),
    'application/json',
    'Share EXP TRAK backup'
  );
}

export async function pickAndParseBackupJson(): Promise<PickedBackup | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: ['application/json', 'text/plain', '*/*'],
    copyToCacheDirectory: true,
    multiple: false,
  });

  if (result.canceled) {
    return null;
  }

  const asset = result.assets[0];
  if (!asset) {
    throw new Error('No backup file was selected.');
  }

  let rawText: string;
  try {
    rawText = await new File(asset.uri).text();
  } catch {
    throw new Error('Could not read the selected backup file.');
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch {
    throw new Error('The selected file is not valid JSON.');
  }

  const envelope = backupEnvelopeSchema.safeParse(parsedJson);
  if (!envelope.success) {
    throw new Error(
      `This is not an EXP TRAK backup. ${describeZodError(envelope.error)}`
    );
  }
  if (envelope.data.schemaVersion > BACKUP_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported backup version ${envelope.data.schemaVersion}. This app supports up to version ${BACKUP_SCHEMA_VERSION}.`
    );
  }

  const parsed = backupPayloadSchema.safeParse(parsedJson);
  if (!parsed.success) {
    throw new Error(
      `Invalid backup file. ${describeZodError(parsed.error)}`
    );
  }

  return {
    fileName: asset.name || 'backup.json',
    payload: parsed.data,
    counts: countBackupRows(parsed.data.tables),
  };
}

async function insertBackupTables(
  db: SQLiteDatabase,
  tables: BackupTables
): Promise<void> {
  // Parents first: people -> lends -> repayments. Then the remaining tables.
  for (const row of tables.people) {
    await db.runAsync('INSERT INTO people (id, name) VALUES (?, ?);', [
      row.id,
      row.name,
    ]);
  }

  for (const row of tables.lends) {
    await db.runAsync(
      `INSERT INTO lends
         (id, person_id, direction, amount, note, date, due_date, status,
          waived_amount, settled_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        row.id,
        row.person_id,
        row.direction,
        row.amount,
        row.note,
        row.date,
        row.due_date,
        row.status,
        row.waived_amount,
        row.settled_at,
      ]
    );
  }

  for (const row of tables.repayments) {
    await db.runAsync(
      'INSERT INTO repayments (id, lend_id, amount, date) VALUES (?, ?, ?, ?);',
      [row.id, row.lend_id, row.amount, row.date]
    );
  }

  for (const row of tables.expenses) {
    await db.runAsync(
      `INSERT INTO expenses
         (id, amount, type, category, note, payment_mode, date, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        row.id,
        row.amount,
        row.type,
        row.category,
        row.note,
        row.payment_mode,
        row.date,
        row.created_at,
      ]
    );
  }

  for (const row of tables.budgets) {
    await db.runAsync(
      `INSERT INTO budgets (category, monthly_limit, updated_at)
       VALUES (?, ?, ?);`,
      [row.category, row.monthly_limit, row.updated_at]
    );
  }

  for (const row of tables.recurring_rules) {
    await db.runAsync(
      `INSERT INTO recurring_rules
         (id, amount, type, category, note, payment_mode, day_of_month,
          last_generated_month, active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        row.id,
        row.amount,
        row.type,
        row.category,
        row.note,
        row.payment_mode,
        row.day_of_month,
        row.last_generated_month,
        row.active,
        row.created_at,
      ]
    );
  }

  for (const row of tables.settings) {
    await db.runAsync('INSERT INTO settings (key, value) VALUES (?, ?);', [
      row.key,
      row.value,
    ]);
  }

  for (const row of tables.category_corrections) {
    await db.runAsync(
      'INSERT INTO category_corrections (id, note, category) VALUES (?, ?, ?);',
      [row.id, row.note, row.category]
    );
  }

  for (const row of tables.ai_log) {
    await db.runAsync(
      `INSERT INTO ai_log
         (id, feature, input_text, raw_output, parsed_json, status,
          edited_fields, latency_ms, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        row.id,
        row.feature,
        row.input_text,
        row.raw_output,
        row.parsed_json,
        row.status,
        row.edited_fields,
        row.latency_ms,
        row.created_at,
      ]
    );
  }
}

export async function restoreBackupJson(
  db: SQLiteDatabase,
  payload: BackupPayload
): Promise<void> {
  await db.withTransactionAsync(async () => {
    for (const table of DELETE_ORDER) {
      await db.runAsync(`DELETE FROM ${table};`);
    }

    await insertBackupTables(db, payload.tables);
  });

  safeRefreshReminders(db);
}

function csvField(value: string | number | null): string {
  if (value === null) {
    return '';
  }
  const text = String(value);
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export async function exportExpensesCsv(
  db: SQLiteDatabase
): Promise<BackupFileResult> {
  const rows = await db.getAllAsync<ExpenseExportRow>(
    `SELECT id, amount, type, category, note, payment_mode, date, created_at
     FROM expenses ORDER BY date DESC, id DESC;`
  );

  const lines: string[] = [
    'id,date,type,category,amount_inr,payment_mode,note,created_at',
  ];

  for (const row of rows) {
    lines.push(
      [
        row.id,
        row.date,
        row.type,
        row.category,
        (row.amount / 100).toFixed(2),
        row.payment_mode,
        row.note,
        row.created_at,
      ]
        .map(csvField)
        .join(',')
    );
  }

  const csv = `${lines.join('\r\n')}\r\n`;

  return writeAndShare(
    `exp-trak-expenses-${todayISO()}.csv`,
    csv,
    'text/csv',
    'Share expenses CSV'
  );
}
