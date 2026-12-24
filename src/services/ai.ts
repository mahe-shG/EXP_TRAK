import { differenceInCalendarDays, format } from 'date-fns';
import * as SecureStore from 'expo-secure-store';
import type { SQLiteDatabase } from 'expo-sqlite';
import { z } from 'zod';
import {
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
} from '../constants/categories';
import { logAiEvent, type AiLogEntry } from '../db/aiLog';
import {
  findLocalCategoryCorrection,
  getRecentCorrections,
  type CategoryCorrection,
} from '../db/categoryCorrections';
import { LedgerQuerySpec } from '../db/ledgerQuery';
import { getSetting, setSetting, SETTING_KEYS } from '../db/settings';
import {
  isOverdue,
  isValidISODate,
  parseISOStrict,
  todayISO,
} from '../utils/dates';
import { formatINR, toPaise } from '../utils/money';

export const AI_API_KEY_STORAGE_KEY = 'exp_trak_ai_api_key';
export const DEFAULT_AI_BASE_URL = 'https://api.openai.com/v1';
export const DEFAULT_AI_MODEL = 'gpt-4o-mini';
export const AI_REQUEST_TIMEOUT_MS = 25_000;

const QUICK_ENTRY_TYPES = ['expense', 'income', 'lent', 'borrowed'] as const;
const PAYMENT_MODES = ['cash', 'upi', 'card'] as const;

export type QuickEntryType = (typeof QUICK_ENTRY_TYPES)[number];
export type QuickEntryPaymentMode = (typeof PAYMENT_MODES)[number];

export interface AiConfig {
  baseUrl: string;
  model: string;
}

function normalizeString(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizePaymentMode(value: unknown): QuickEntryPaymentMode | null {
  const normalized = normalizeString(value)?.toLowerCase();
  if (
    normalized === 'cash' ||
    normalized === 'upi' ||
    normalized === 'card'
  ) {
    return normalized;
  }
  return null;
}

function normalizeDate(value: unknown): string {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (isValidISODate(trimmed)) {
      return trimmed;
    }
    const firstTen = trimmed.slice(0, 10);
    if (isValidISODate(firstTen)) {
      return firstTen;
    }
  }
  return todayISO();
}

function normalizeRupeeNumber(value: unknown): unknown {
  if (typeof value === 'number') {
    return value;
  }
  if (typeof value === 'string') {
    const cleaned = value.replace(/[₹,\s]/g, '').trim();
    if (!cleaned) {
      return value;
    }
    const parsed = Number(cleaned);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return value;
}

const rawQuickEntrySchema = z
  .object({
    type: z.preprocess(
      (value) =>
        typeof value === 'string' ? value.trim().toLowerCase() : value,
      z.enum(QUICK_ENTRY_TYPES)
    ),
    amountRupees: z.preprocess(
      normalizeRupeeNumber,
      z.number().positive().max(1_000_000_000)
    ),
    category: z.preprocess(
      (value) => normalizeString(value),
      z.string().nullable()
    ),
    paymentMode: z.preprocess(
      (value) => normalizePaymentMode(value),
      z.enum(PAYMENT_MODES).nullable()
    ),
    personName: z.preprocess(
      (value) => normalizeString(value),
      z.string().nullable()
    ),
    date: z.preprocess(
      (value) => normalizeDate(value),
      z.string().refine(isValidISODate, 'Expected a valid YYYY-MM-DD date.')
    ),
    note: z.preprocess((value) => normalizeString(value), z.string().nullable()),
  })
  .refine((value) => toPaise(value.amountRupees) > 0, {
    message: 'Amount must convert to at least 1 paise.',
    path: ['amountRupees'],
  });

function matchCategory(
  rawCategory: string | null,
  type: QuickEntryType
): string | null {
  if (!rawCategory) {
    return null;
  }
  if (type === 'lent' || type === 'borrowed') {
    return 'Other';
  }
  const options: readonly string[] =
    type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  const candidate = rawCategory.trim().toLowerCase();
  return (
    options.find((category) => category.toLowerCase() === candidate) ?? null
  );
}

function normalizeCategory(
  rawCategory: string | null,
  type: QuickEntryType
): string {
  return matchCategory(rawCategory, type) ?? 'Other';
}

/**
 * Validated quick-entry payload returned to UI screens. Money is also
 * provided as integer paise using `toPaise`.
 */
export const parsedQuickEntrySchema = rawQuickEntrySchema.transform((value) => {
  const amountPaise = toPaise(value.amountRupees);
  return {
    type: value.type,
    amountRupees: amountPaise / 100,
    amountPaise,
    category: normalizeCategory(value.category, value.type),
    paymentMode: value.paymentMode,
    personName:
      value.type === 'lent' || value.type === 'borrowed'
        ? value.personName
        : null,
    date: value.date,
    note: value.note,
  };
});

export type ParsedQuickEntry = z.infer<typeof parsedQuickEntrySchema>;

const parsedQuickEntryResponseSchema = z.object({
  items: z.array(parsedQuickEntrySchema).min(1),
});

export interface ParseEntrySuccess {
  ok: true;
  items: ParsedQuickEntry[];
  /** First parsed item, retained for existing callers such as Settings. */
  parsed: ParsedQuickEntry;
  logId: number | null;
  latencyMs: number;
}

export interface ParseEntryFailure {
  ok: false;
  error: string;
}

export type ParseEntryResult = ParseEntrySuccess | ParseEntryFailure;

export interface ParseLedgerSuccess {
  ok: true;
  spec: z.infer<typeof LedgerQuerySpec>;
  latencyMs: number;
}

export interface ParseLedgerFailure {
  ok: false;
  error: string;
}

export type ParseLedgerResult = ParseLedgerSuccess | ParseLedgerFailure;

// Map to allowed SQLite `ai_log.feature` CHECK values ('parse_entry', 'categorize', 'insights', 'draft_reminder').
const ASK_LEDGER_FEATURE: AiLogEntry['feature'] = 'insights';

const LEND_NUDGE_TONES = ['casual', 'friendly', 'direct'] as const;

export type LendNudgeTone = (typeof LEND_NUDGE_TONES)[number];

export interface LendNudgeInput {
  personName: string;
  /** Remaining unpaid amount in integer paise. */
  remainingPaise: number;
  note?: string | null;
  /** Local due date as YYYY-MM-DD. */
  dueDate?: string | null;
  /** Optional precomputed overdue day count. */
  daysOverdue?: number | null;
}

export interface DraftLendNudgeSuccess {
  ok: true;
  message: string;
  usedFallback: boolean;
}

export type DraftLendNudgeResult = DraftLendNudgeSuccess;

// Map to allowed SQLite `ai_log.feature` CHECK values ('parse_entry', 'categorize', 'insights', 'draft_reminder').
const LEND_NUDGE_FEATURE: AiLogEntry['feature'] = 'draft_reminder';

export async function getApiKey(): Promise<string | null> {
  try {
    const stored = await SecureStore.getItemAsync(AI_API_KEY_STORAGE_KEY);
    return normalizeString(stored);
  } catch (err) {
    if (__DEV__) {
      console.warn('[AI] Failed to read API key from SecureStore', err);
    }
    return null;
  }
}

export async function setApiKey(key: string): Promise<void> {
  const trimmed = key.trim();
  if (!trimmed) {
    throw new Error('API key cannot be empty.');
  }
  await SecureStore.setItemAsync(AI_API_KEY_STORAGE_KEY, trimmed);
}

export async function deleteApiKey(): Promise<void> {
  await SecureStore.deleteItemAsync(AI_API_KEY_STORAGE_KEY);
}

function normalizeBaseUrl(value: string): string {
  const trimmed = value.trim().replace(/\/+$/, '');
  return trimmed.length > 0 ? trimmed : DEFAULT_AI_BASE_URL;
}

function assertValidBaseUrl(baseUrl: string): void {
  if (!/^https?:\/\/[^\s/]+/i.test(baseUrl)) {
    throw new Error('Base URL must start with http:// or https://.');
  }
}

export async function getAiConfig(db: SQLiteDatabase): Promise<AiConfig> {
  const [baseUrlValue, modelValue] = await Promise.all([
    getSetting(db, SETTING_KEYS.AI_ENDPOINT),
    getSetting(db, SETTING_KEYS.AI_MODEL),
  ]);

  return {
    baseUrl: normalizeBaseUrl(baseUrlValue ?? ''),
    model: modelValue?.trim() || DEFAULT_AI_MODEL,
  };
}

export async function setAiConfig(
  db: SQLiteDatabase,
  config: AiConfig
): Promise<AiConfig> {
  const baseUrl = normalizeBaseUrl(config.baseUrl);
  assertValidBaseUrl(baseUrl);
  const model = config.model.trim() || DEFAULT_AI_MODEL;

  await Promise.all([
    setSetting(db, SETTING_KEYS.AI_ENDPOINT, baseUrl),
    setSetting(db, SETTING_KEYS.AI_MODEL, model),
  ]);

  return { baseUrl, model };
}

function buildChatCompletionsUrl(baseUrl: string): string {
  const normalized = normalizeBaseUrl(baseUrl);
  assertValidBaseUrl(normalized);
  if (/\/chat\/completions$/i.test(normalized)) {
    return normalized;
  }
  return `${normalized}/chat/completions`;
}

function buildQuickEntrySystemPrompt(
  corrections: readonly CategoryCorrection[]
): string {
  const today = todayISO();
  const lines = [
    'You convert a natural-language personal finance message into strict JSON.',
    `Today's local calendar date is ${today} (YYYY-MM-DD). Resolve relative dates such as today/yesterday against this date.`,
    '',
    'The message may contain one or several entries separated by commas, "and", or new lines.',
    'Return one item per stated entry. Do NOT invent extra entries, and do NOT perform split-bill math or divide a single amount between people. Extract only the amounts, people, and details explicitly stated.',
    '',
    'Return ONLY one valid JSON object with this exact shape and no markdown or extra text:',
    '{',
    '  "items": [',
    '    {',
    '      "type": "expense" | "income" | "lent" | "borrowed",',
    '      "amountRupees": positive number in Indian rupees (no currency symbol),',
    '      "category": string,',
    '      "paymentMode": "cash" | "upi" | "card" | null,',
    '      "personName": string | null,',
    `      "date": "YYYY-MM-DD",`,
    '      "note": string | null',
    '    }',
    '  ]',
    '}',
    '',
    'Always include at least one item. Keep each entry independent; never share or merge amounts, dates, or payment modes between entries.',
    `Expense categories (use exactly one): ${EXPENSE_CATEGORIES.join(', ')}.`,
    `Income categories (use exactly one): ${INCOME_CATEGORIES.join(', ')}.`,
    'Use "expense" for money spent and "income" for money received that is not a loan repayment.',
    'Use "lent" when the user lends money to someone and "borrowed" when the user borrows from someone; include the other person in "personName" and use category "Other".',
    'For non-loan entries set "personName" to null. If no payment mode or note is stated use null. If no date is stated use today\'s date.',
    'Never invent amounts or people. Keep each note short and faithful to that item.',
  ];

  if (corrections.length > 0) {
    lines.push(
      '',
      'Saved local category corrections (apply when the item text matches):',
      ...corrections.map(
        (correction) => `- ${correction.keyword} -> ${correction.category}`
      )
    );
  }

  return lines.join('\n');
}

/**
 * Resolves expense categories against locally learned keyword corrections.
 * Matching items use the saved category; others keep the model category.
 */
async function applyLocalCategoryCorrections(
  db: SQLiteDatabase,
  items: ParsedQuickEntry[],
  inputText: string
): Promise<ParsedQuickEntry[]> {
  const resolved: ParsedQuickEntry[] = [];

  const isMultiItem = items.length > 1;

  for (const item of items) {
    if (item.type !== 'expense') {
      resolved.push(item);
      continue;
    }

    const lookupText = item.note ?? (isMultiItem ? null : inputText);
    if (!lookupText) {
      resolved.push(item);
      continue;
    }

    let localCategory: string | null = null;
    try {
      localCategory = await findLocalCategoryCorrection(db, lookupText);
    } catch (err) {
      if (__DEV__) {
        console.warn('[AI] Failed to read category corrections', err);
      }
    }

    const normalizedLocal = localCategory
      ? matchCategory(localCategory, 'expense')
      : null;

    resolved.push(
      normalizedLocal ? { ...item, category: normalizedLocal } : item
    );
  }

  return resolved;
}

function buildLedgerQuerySystemPrompt(): string {
  const today = todayISO();
  return [
    'You convert a natural-language question about a personal finance ledger into ONE strict JSON query spec.',
    `Today's local calendar date is ${today} (YYYY-MM-DD). Resolve all relative dates against this date.`,
    '',
    'Return ONLY one valid JSON object with exactly these keys and no markdown or extra text:',
    '{',
    '  "target": "expenses" | "lends",',
    '  "type": "expense" | "income" | "all" | "lent" | "borrowed" (optional),',
    '  "category": string | null,',
    '  "paymentMode": "cash" | "upi" | "card" | null,',
    '  "startDate": "YYYY-MM-DD",',
    '  "endDate": "YYYY-MM-DD",',
    '  "groupBy": "none" | "category" | "month" | "payment_mode" | "person",',
    '  "searchKeyword": string | null',
    '}',
    '',
    'Rules:',
    '- Strict ledger separation: target "expenses" handles ONLY expense/income records; target "lends" handles ONLY lent/borrowed records. Never combine them.',
    '- For target "expenses": type is "expense", "income", or "all" ("spend"/"spent" means "expense"); groupBy is "none", "category", "month", or "payment_mode"; category must be one listed below or null; paymentMode is "cash", "upi", "card", or null.',
    '- For target "lends": type is "lent", "borrowed", or "all"; groupBy is "none", "month", or "person"; category and paymentMode must be null; "who owes me" -> type "lent"; "who do I owe" -> type "borrowed".',
    `Expense categories: ${EXPENSE_CATEGORIES.join(', ')}.`,
    `Income categories: ${INCOME_CATEGORIES.join(', ')}.`,
    'Set category to null unless the question explicitly names or clearly maps to one exact category above.',
    '- Dates are inclusive local calendar dates in YYYY-MM-DD. "this month" = first day through last day of the current calendar month containing today. "last 30 days" = today minus 29 days through today. "last 7 days" = today minus 6 days through today. "yesterday" = the day before today. "all time" = "1970-01-01" through today. Never output startDate after endDate.',
    '- Use groupBy "category" for category breakdowns / top categories, "month" for monthly trends, "payment_mode" for spend by payment mode, "person" for per-person lend totals, and "none" for a single total.',
    '- searchKeyword is a literal text filter on notes (and person names for lends) or null. Do not include numbers or SQL in it.',
    '- Output JSON only. The app validates and runs parameterized SQLite; never compute the totals yourself.',
  ].join('\n');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function readErrorMessage(response: Response): Promise<string> {
  let text = '';
  try {
    text = await response.text();
  } catch {
    return response.statusText || `HTTP ${response.status}`;
  }

  if (!text) {
    return response.statusText || `HTTP ${response.status}`;
  }

  try {
    const parsed: unknown = JSON.parse(text);
    if (isRecord(parsed)) {
      const errorField = parsed.error;
      if (isRecord(errorField) && typeof errorField.message === 'string') {
        return errorField.message.slice(0, 300);
      }
      if (typeof parsed.message === 'string') {
        return parsed.message.slice(0, 300);
      }
    }
  } catch {
    // Fall through to the plain-text body.
  }

  return text.slice(0, 300);
}

function extractAssistantContent(payload: unknown): string | null {
  if (!isRecord(payload) || !Array.isArray(payload.choices)) {
    return null;
  }
  const first = payload.choices[0];
  if (!isRecord(first)) {
    return null;
  }

  if (isRecord(first.message)) {
    const content = first.message.content;
    if (typeof content === 'string') {
      return normalizeString(content);
    }
    if (Array.isArray(content)) {
      const parts = content.map((part) => {
        if (typeof part === 'string') {
          return part;
        }
        if (isRecord(part) && typeof part.text === 'string') {
          return part.text;
        }
        return '';
      });
      return normalizeString(parts.join(''));
    }
  }

  if (typeof first.text === 'string') {
    return normalizeString(first.text);
  }

  return null;
}

function extractJsonPayload(content: string): string {
  let text = content.trim();
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) {
    text = fenced[1].trim();
  }
  if (
    (text.startsWith('{') && text.endsWith('}')) ||
    (text.startsWith('[') && text.endsWith(']'))
  ) {
    return text;
  }
  const objStart = text.indexOf('{');
  const objEnd = text.lastIndexOf('}');
  const arrStart = text.indexOf('[');
  const arrEnd = text.lastIndexOf(']');

  if (
    arrStart >= 0 &&
    arrEnd > arrStart &&
    (objStart === -1 || arrStart < objStart)
  ) {
    return text.slice(arrStart, arrEnd + 1);
  }
  if (objStart >= 0 && objEnd > objStart) {
    return text.slice(objStart, objEnd + 1);
  }
  return text;
}

function normalizeQuickEntryEnvelope(parsed: unknown): unknown {
  if (Array.isArray(parsed)) {
    return { items: parsed };
  }
  if (
    isRecord(parsed) &&
    !('items' in parsed) &&
    ('amountRupees' in parsed || 'type' in parsed)
  ) {
    return { items: [parsed] };
  }
  return parsed;
}

function extractJsonObject(content: string): string {
  let text = content.trim();
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) {
    text = fenced[1].trim();
  }
  if (text.startsWith('{') && text.endsWith('}')) {
    return text;
  }
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start >= 0 && end > start) {
    return text.slice(start, end + 1);
  }
  return text;
}

async function safeLogAiEvent(
  db: SQLiteDatabase,
  entry: Parameters<typeof logAiEvent>[1]
): Promise<number | null> {
  try {
    return await logAiEvent(db, entry);
  } catch (err) {
    if (__DEV__) {
      console.warn('[AI] Failed to write ai_log entry', err);
    }
    return null;
  }
}

/**
 * Sends natural-language text to the configured OpenAI-compatible chat
 * completions endpoint, validates the JSON response with zod, converts money
 * to integer paise, and logs the attempt (success or failure) to `ai_log`.
 */
export async function parseNaturalLanguageEntry(
  db: SQLiteDatabase,
  userText: string
): Promise<ParseEntryResult> {
  const inputText = userText.trim();
  const startedAt = Date.now();
  let rawOutput: string | null = null;

  if (!inputText) {
    await safeLogAiEvent(db, {
      feature: 'parse_entry',
      input_text: userText,
      latency_ms: 0,
      error: 'Enter a description to parse.',
    });
    return { ok: false, error: 'Enter a description to parse.' };
  }

  try {
    const apiKey = await getApiKey();
    if (!apiKey) {
      throw new Error('No API key saved. Add one in Settings.');
    }

    const config = await getAiConfig(db);
    if (!config.model) {
      throw new Error('No AI model configured. Add one in Settings.');
    }
    const url = buildChatCompletionsUrl(config.baseUrl);

    let recentCorrections: CategoryCorrection[] = [];
    try {
      recentCorrections = await getRecentCorrections(db, 12);
    } catch (err) {
      if (__DEV__) {
        console.warn('[AI] Failed to read recent category corrections', err);
      }
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(
      () => controller.abort(),
      AI_REQUEST_TIMEOUT_MS
    );

    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: config.model,
          temperature: 0,
          messages: [
            {
              role: 'system',
              content: buildQuickEntrySystemPrompt(recentCorrections),
            },
            {
              role: 'user',
              content: inputText,
            },
          ],
        }),
        signal: controller.signal,
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error(
          `Request timed out after ${Math.round(AI_REQUEST_TIMEOUT_MS / 1000)}s.`
        );
      }
      throw new Error(
        'Network request failed. Check the base URL and your connection.'
      );
    } finally {
      clearTimeout(timeoutId);
    }

    if (!response.ok) {
      const detail = await readErrorMessage(response);
      throw new Error(`AI request failed (${response.status}): ${detail}`);
    }

    const responseText = await response.text();
    let payload: unknown;
    try {
      payload = JSON.parse(responseText);
    } catch {
      throw new Error('AI provider returned a non-JSON response.');
    }

    rawOutput = extractAssistantContent(payload);
    if (!rawOutput) {
      throw new Error('AI provider returned an empty response.');
    }

    const jsonCandidate = extractJsonPayload(rawOutput);
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(jsonCandidate);
    } catch {
      throw new Error('AI response was not valid JSON.');
    }

    const validation = parsedQuickEntryResponseSchema.safeParse(
      normalizeQuickEntryEnvelope(parsedJson)
    );
    if (!validation.success) {
      const issue = validation.error.issues[0];
      const location = issue?.path.length ? issue.path.join('.') : 'response';
      throw new Error(
        `AI response did not match schema: ${location}${issue ? ` (${issue.message})` : ''}`
      );
    }

    const items = await applyLocalCategoryCorrections(
      db,
      validation.data.items,
      inputText
    );
    const parsed = items[0];
    if (!parsed) {
      throw new Error('AI response contained no entries.');
    }

    const latencyMs = Date.now() - startedAt;
    const logId = await safeLogAiEvent(db, {
      feature: 'parse_entry',
      input_text: inputText,
      raw_output: rawOutput,
      parsed_json: JSON.stringify(items),
      accepted: true,
      edited: false,
      latency_ms: latencyMs,
      error: null,
    });

    return { ok: true, items, parsed, logId, latencyMs };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const errorMessage =
      err instanceof Error ? err.message : 'Could not parse the entry.';
    await safeLogAiEvent(db, {
      feature: 'parse_entry',
      input_text: inputText,
      raw_output: rawOutput,
      parsed_json: null,
      accepted: false,
      edited: false,
      latency_ms: latencyMs,
      error: errorMessage,
    });
    return { ok: false, error: errorMessage };
  }
}

/**
 * Sends a tiny known prompt through the full parse/validate/log pipeline to
 * verify the saved API key, base URL, and model.
 */
/**
 * Turns a natural-language ledger question into a validated `LedgerQuerySpec`
 * via the configured OpenAI-compatible chat completions endpoint. The LLM is
 * never asked to compute totals; logging uses `feature: 'ask_ledger'`.
 */
export async function parseLedgerQuestion(
  db: SQLiteDatabase,
  question: string
): Promise<ParseLedgerResult> {
  const inputText = question.trim();
  const startedAt = Date.now();
  let rawOutput: string | null = null;

  if (!inputText) {
    await safeLogAiEvent(db, {
      feature: ASK_LEDGER_FEATURE,
      input_text: question,
      latency_ms: 0,
      error: 'Enter a question about your ledger.',
    });
    return { ok: false, error: 'Enter a question about your ledger.' };
  }

  try {
    const apiKey = await getApiKey();
    if (!apiKey) {
      throw new Error('No API key saved. Add one in Settings.');
    }

    const config = await getAiConfig(db);
    if (!config.model) {
      throw new Error('No AI model configured. Add one in Settings.');
    }
    const url = buildChatCompletionsUrl(config.baseUrl);

    const controller = new AbortController();
    const timeoutId = setTimeout(
      () => controller.abort(),
      AI_REQUEST_TIMEOUT_MS
    );

    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: config.model,
          temperature: 0,
          messages: [
            {
              role: 'system',
              content: buildLedgerQuerySystemPrompt(),
            },
            {
              role: 'user',
              content: inputText,
            },
          ],
        }),
        signal: controller.signal,
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error(
          `Request timed out after ${Math.round(AI_REQUEST_TIMEOUT_MS / 1000)}s.`
        );
      }
      throw new Error(
        'Network request failed. Check the base URL and your connection.'
      );
    } finally {
      clearTimeout(timeoutId);
    }

    if (!response.ok) {
      const detail = await readErrorMessage(response);
      throw new Error(`AI request failed (${response.status}): ${detail}`);
    }

    const responseText = await response.text();
    let payload: unknown;
    try {
      payload = JSON.parse(responseText);
    } catch {
      throw new Error('AI provider returned a non-JSON response.');
    }

    rawOutput = extractAssistantContent(payload);
    if (!rawOutput) {
      throw new Error('AI provider returned an empty response.');
    }

    const jsonCandidate = extractJsonObject(rawOutput);
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(jsonCandidate);
    } catch {
      throw new Error('AI response was not valid JSON.');
    }

    const validation = LedgerQuerySpec.safeParse(parsedJson);
    if (!validation.success) {
      const issue = validation.error.issues[0];
      const location = issue?.path.length ? issue.path.join('.') : 'response';
      throw new Error(
        `AI response did not match ledger query schema: ${location}${issue ? ` (${issue.message})` : ''}`
      );
    }

    const latencyMs = Date.now() - startedAt;
    await safeLogAiEvent(db, {
      feature: ASK_LEDGER_FEATURE,
      input_text: inputText,
      raw_output: rawOutput,
      parsed_json: JSON.stringify(validation.data),
      accepted: true,
      edited: false,
      latency_ms: latencyMs,
      error: null,
    });

    return { ok: true, spec: validation.data, latencyMs };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const errorMessage =
      err instanceof Error
        ? err.message
        : 'Could not understand the ledger question.';
    await safeLogAiEvent(db, {
      feature: ASK_LEDGER_FEATURE,
      input_text: inputText,
      raw_output: rawOutput,
      parsed_json: null,
      accepted: false,
      edited: false,
      latency_ms: latencyMs,
      error: errorMessage,
    });
    return { ok: false, error: errorMessage };
  }
}

function normalizeLendNudgeTone(tone: string | null | undefined): LendNudgeTone {
  const normalized = (tone ?? '').trim().toLowerCase();
  if (normalized === 'casual' || normalized === 'direct') {
    return normalized;
  }
  return 'friendly';
}

function formatNudgeDate(isoDate: string): string {
  const parsed = parseISOStrict(isoDate);
  return parsed ? format(parsed, 'd MMM yyyy') : isoDate;
}

function resolveLendDaysOverdue(input: LendNudgeInput): number | null {
  const raw = input.daysOverdue;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const rounded = Math.floor(raw);
    if (rounded > 0) {
      return rounded;
    }
  }

  const dueDate = normalizeString(input.dueDate);
  if (!dueDate || !isOverdue(dueDate)) {
    return null;
  }
  const due = parseISOStrict(dueDate);
  const today = parseISOStrict(todayISO());
  if (!due || !today) {
    return null;
  }
  const diff = differenceInCalendarDays(today, due);
  return diff > 0 ? diff : null;
}

/**
 * Deterministic offline fallback for a payment reminder. Uses the exact
 * person name and formatted remaining amount, plus only supplied note and
 * due-date/overdue context. Never invents amounts or dates.
 */
export function buildOfflineLendNudge(
  input: LendNudgeInput,
  tone: LendNudgeTone = 'friendly'
): string {
  const normalizedTone = normalizeLendNudgeTone(tone);
  const personName =
    normalizeString(input.personName)?.replace(/\s+/g, ' ') ?? 'there';
  const remainingFormatted = formatINR(input.remainingPaise);
  const normalizedNote = normalizeString(input.note);
  const note = normalizedNote ? normalizedNote.slice(0, 120) : null;
  const notePart = note ? ` (${note})` : '';
  const rawDueDate = normalizeString(input.dueDate);
  const dueDate =
    rawDueDate && isValidISODate(rawDueDate) ? rawDueDate : null;
  const daysOverdue = resolveLendDaysOverdue(input);
  const dayWord = daysOverdue === 1 ? 'day' : 'days';

  let duePart = '';
  if (daysOverdue !== null) {
    duePart = dueDate
      ? `, which was due on ${formatNudgeDate(dueDate)} (${daysOverdue} ${dayWord} ago)`
      : `, which is now ${daysOverdue} ${dayWord} overdue`;
  } else if (dueDate) {
    duePart = `, due on ${formatNudgeDate(dueDate)}`;
  }

  switch (normalizedTone) {
    case 'casual':
      return `Hey ${personName}, just a gentle reminder about the ${remainingFormatted} you owe me${notePart}${duePart}. No rush—let me know whenever you can send it.`;
    case 'direct':
      return `Hi ${personName}, this is a reminder that ${remainingFormatted} remains unpaid${notePart}${duePart}. Please arrange to pay it soon. Thank you.`;
    case 'friendly':
    default:
      return `Hi ${personName}, hope you're doing well. A friendly reminder that ${remainingFormatted} is still pending from our lend${notePart}${duePart}. Whenever it's convenient, please send it over. Thank you!`;
  }
}

function buildLendNudgeSystemPrompt(): string {
  return [
    'You draft a short, ready-to-send payment reminder message from the user to a friend about an unpaid lend.',
    'Return ONLY a JSON object with the shape {"message": "..."} and no markdown or extra text. The message must be 1-2 natural sentences containing only the reminder text.',
    'Use the exact person name and exact remaining amount text supplied in the user message. You may mention the note, due date, and days overdue only when they are supplied.',
    'Never invent amounts, dates, deadlines, interest, fees, threats, or other facts. Never claim payment was received and never promise a waiver.',
    'Tone guidance: casual = light and relaxed; friendly = warm and polite; direct = brief, clear, and firm but respectful.',
  ].join('\n');
}

function buildLendNudgeUserPrompt(
  input: LendNudgeInput,
  tone: LendNudgeTone
): string {
  const personName =
    normalizeString(input.personName)?.replace(/\s+/g, ' ') ?? 'there';
  const lines = [
    `Tone: ${tone}`,
    `Person name: ${personName}`,
    `Exact remaining amount: ${formatINR(input.remainingPaise)}`,
  ];

  const note = normalizeString(input.note);
  if (note) {
    lines.push(`Note: ${note.slice(0, 200)}`);
  }
  const dueDate = normalizeString(input.dueDate);
  if (dueDate && isValidISODate(dueDate)) {
    lines.push(`Due date (YYYY-MM-DD): ${dueDate}`);
  }
  const daysOverdue = resolveLendDaysOverdue(input);
  if (daysOverdue !== null) {
    lines.push(`Days overdue: ${daysOverdue}`);
  }

  return lines.join('\n');
}

const lendNudgeMessageSchema = z.object({
  message: z.string().trim().min(1).max(800),
});

function extractLendNudgeMessage(rawOutput: string): string | null {
  const trimmed = rawOutput.trim();
  if (!trimmed) {
    return null;
  }

  if (trimmed.includes('{')) {
    const objectCandidate = extractJsonObject(trimmed);
    try {
      const parsed: unknown = JSON.parse(objectCandidate);
      const validation = lendNudgeMessageSchema.safeParse(parsed);
      if (validation.success) {
        return validation.data.message;
      }
    } catch {
      // Fall through to plain-text handling.
    }
    if (trimmed.startsWith('{') || trimmed.startsWith('```')) {
      return null;
    }
  }

  let text = trimmed;
  const fenced = text.match(/^```(?:\w+)?\s*([\s\S]*?)\s*```$/);
  if (fenced?.[1]) {
    text = fenced[1].trim();
  }
  if (
    text.length >= 2 &&
    ((text.startsWith('"') && text.endsWith('"')) ||
      (text.startsWith("'") && text.endsWith("'")))
  ) {
    text = text.slice(1, -1).trim();
  }
  text = text.replace(/\s+/g, ' ').trim();
  return text.length > 0 && text.length <= 800 ? text : null;
}

/**
 * Drafts a short lend reminder via the configured OpenAI-compatible endpoint.
 * Falls back to the deterministic offline template (and still logs the
 * attempt/latency to `ai_log` with feature `lend_nudge`) on missing API key,
 * timeout, network/provider failure, or invalid output.
 */
export async function draftLendNudge(
  db: SQLiteDatabase,
  input: LendNudgeInput,
  tone: LendNudgeTone
): Promise<DraftLendNudgeResult> {
  const normalizedTone = normalizeLendNudgeTone(tone);
  const userPrompt = buildLendNudgeUserPrompt(input, normalizedTone);
  const startedAt = Date.now();
  let rawOutput: string | null = null;

  try {
    if (!Number.isInteger(input.remainingPaise) || input.remainingPaise <= 0) {
      throw new Error('Remaining amount must be a positive integer in paise.');
    }

    const apiKey = await getApiKey();
    if (!apiKey) {
      throw new Error('No API key saved. Add one in Settings.');
    }

    const config = await getAiConfig(db);
    if (!config.model) {
      throw new Error('No AI model configured. Add one in Settings.');
    }
    const url = buildChatCompletionsUrl(config.baseUrl);

    const controller = new AbortController();
    const timeoutId = setTimeout(
      () => controller.abort(),
      AI_REQUEST_TIMEOUT_MS
    );

    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: config.model,
          messages: [
            {
              role: 'system',
              content: buildLendNudgeSystemPrompt(),
            },
            {
              role: 'user',
              content: userPrompt,
            },
          ],
        }),
        signal: controller.signal,
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error(
          `Request timed out after ${Math.round(AI_REQUEST_TIMEOUT_MS / 1000)}s.`
        );
      }
      throw new Error(
        'Network request failed. Check the base URL and your connection.'
      );
    } finally {
      clearTimeout(timeoutId);
    }

    if (!response.ok) {
      const detail = await readErrorMessage(response);
      throw new Error(`AI request failed (${response.status}): ${detail}`);
    }

    const responseText = await response.text();
    let payload: unknown;
    try {
      payload = JSON.parse(responseText);
    } catch {
      throw new Error('AI provider returned a non-JSON response.');
    }

    rawOutput = extractAssistantContent(payload);
    if (!rawOutput) {
      throw new Error('AI provider returned an empty response.');
    }

    const message = extractLendNudgeMessage(rawOutput);
    if (!message) {
      throw new Error('AI provider returned an empty or invalid reminder draft.');
    }

    const latencyMs = Date.now() - startedAt;
    await safeLogAiEvent(db, {
      feature: LEND_NUDGE_FEATURE,
      input_text: userPrompt,
      raw_output: rawOutput,
      parsed_json: JSON.stringify({ message, tone: normalizedTone }),
      accepted: true,
      edited: false,
      latency_ms: latencyMs,
      error: null,
    });

    return { ok: true, message, usedFallback: false };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const errorMessage =
      err instanceof Error ? err.message : 'Could not draft reminder with AI.';
    const fallbackMessage = buildOfflineLendNudge(input, normalizedTone);

    await safeLogAiEvent(db, {
      feature: LEND_NUDGE_FEATURE,
      input_text: userPrompt,
      raw_output: rawOutput,
      parsed_json: null,
      accepted: false,
      edited: false,
      latency_ms: latencyMs,
      error: errorMessage,
    });

    return { ok: true, message: fallbackMessage, usedFallback: true };
  }
}

export async function testAiConnection(
  db: SQLiteDatabase
): Promise<ParseEntryResult> {
  return parseNaturalLanguageEntry(db, 'chai 20 upi');
}
