import { z } from 'zod';

export const BACKUP_SCHEMA_VERSION = 2;
export const BACKUP_APP_ID = 'EXP_TRAK';

const nullableString = z.string().nullable();
const nullableInt = z.number().int().nullable();

export const expenseRowSchema = z.object({
  id: z.number().int(),
  amount: z.number().int(),
  type: z.enum(['expense', 'income']),
  category: z.string(),
  note: nullableString,
  payment_mode: z.enum(['cash', 'upi', 'card']).nullable(),
  date: z.string(),
  created_at: z.string(),
});

export const personRowSchema = z.object({
  id: z.number().int(),
  name: z.string(),
});

export const lendRowSchema = z.object({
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

export const repaymentRowSchema = z.object({
  id: z.number().int(),
  lend_id: z.number().int(),
  amount: z.number().int(),
  date: z.string(),
});

export const budgetRowSchema = z.object({
  category: z.string(),
  monthly_limit: z.number().int(),
  updated_at: z.string(),
});

export const recurringRuleRowSchema = z.object({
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

export const settingRowSchema = z.object({
  key: z.string(),
  value: nullableString,
});

export const categoryCorrectionRowSchema = z.object({
  id: z.number().int(),
  note: z.string(),
  category: z.string(),
});

export const aiLogRowSchema = z.object({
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

export const backupTablesSchema = z.object({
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

export const backupPayloadSchema = z.object({
  schemaVersion: z.number().int().min(1),
  exportedAt: z.string(),
  app: z.literal(BACKUP_APP_ID),
  tables: backupTablesSchema,
});

export const backupEnvelopeSchema = z.object({
  schemaVersion: z.number().int().min(1),
  app: z.literal(BACKUP_APP_ID),
});
