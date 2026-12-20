import type { SQLiteDatabase } from 'expo-sqlite';

export type AiFeature =
  | 'parse_entry'
  | 'categorize'
  | 'insights'
  | 'draft_reminder';

export type AiLogStatus =
  | 'confirmed_unedited'
  | 'confirmed_edited'
  | 'cancelled'
  | 'error';

export interface AiLogEntry {
  feature: AiFeature;
  input_text: string;
  raw_output?: string | null;
  parsed_json?: string | null;
  accepted?: boolean;
  edited?: boolean;
  edited_fields?: string[] | null;
  latency_ms?: number | null;
  error?: string | null;
  created_at?: string;
}

export interface AiEvalSummary {
  total: number;
  accepted: number;
  edited: number;
  rejected: number;
  errorCount: number;
  avgLatencyMs: number;
}

function resolveStatus(entry: AiLogEntry): AiLogStatus {
  if (entry.error) {
    return 'error';
  }
  if (!entry.accepted) {
    return 'cancelled';
  }
  return entry.edited ? 'confirmed_edited' : 'confirmed_unedited';
}

function resolveEditedFields(entry: AiLogEntry): string | null {
  if (!entry.edited_fields || entry.edited_fields.length === 0) {
    return null;
  }
  return JSON.stringify(entry.edited_fields);
}

/**
 * Inserts an AI attempt/outcome into `ai_log`.
 *
 * The DB schema uses `status` and `edited_fields` rather than separate
 * accepted/edited/error columns, so those entry fields are mapped:
 * - error -> status `error`
 * - accepted + edited -> `confirmed_edited`
 * - accepted -> `confirmed_unedited`
 * - not accepted -> `cancelled`
 *
 * If an error message is provided and `raw_output`/`parsed_json` are empty,
 * the error text is preserved in one of those text columns.
 */
export async function logAiEvent(
  db: SQLiteDatabase,
  entry: AiLogEntry
): Promise<number> {
  const status = resolveStatus(entry);
  let rawOutput = entry.raw_output ?? null;
  let parsedJson = entry.parsed_json ?? null;

  if (entry.error) {
    if (rawOutput === null) {
      rawOutput = entry.error;
    } else if (parsedJson === null) {
      parsedJson = JSON.stringify({ error: entry.error });
    }
  }

  const result = await db.runAsync(
    `INSERT INTO ai_log
       (feature, input_text, raw_output, parsed_json, status, edited_fields,
        latency_ms, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
    [
      entry.feature,
      entry.input_text,
      rawOutput,
      parsedJson,
      status,
      resolveEditedFields(entry),
      entry.latency_ms ?? null,
      entry.created_at ?? new Date().toISOString(),
    ]
  );

  return result.lastInsertRowId;
}

interface AiEvalSummaryRow {
  total: number;
  accepted: number;
  edited: number;
  rejected: number;
  error_count: number;
  avg_latency_ms: number | null;
}

/**
 * Aggregates `ai_log` status rows for the Settings evaluation stats row.
 */
export async function getAiEvalSummary(
  db: SQLiteDatabase
): Promise<AiEvalSummary> {
  const row = await db.getFirstAsync<AiEvalSummaryRow>(
    `SELECT
       COUNT(*) AS total,
       COALESCE(SUM(CASE WHEN status IN ('confirmed_unedited', 'confirmed_edited') THEN 1 ELSE 0 END), 0) AS accepted,
       COALESCE(SUM(CASE WHEN status = 'confirmed_edited' THEN 1 ELSE 0 END), 0) AS edited,
       COALESCE(SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END), 0) AS rejected,
       COALESCE(SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END), 0) AS error_count,
       AVG(CASE WHEN latency_ms IS NOT NULL THEN latency_ms END) AS avg_latency_ms
     FROM ai_log;`
  );

  return {
    total: Number(row?.total ?? 0),
    accepted: Number(row?.accepted ?? 0),
    edited: Number(row?.edited ?? 0),
    rejected: Number(row?.rejected ?? 0),
    errorCount: Number(row?.error_count ?? 0),
    avgLatencyMs: Math.round(Number(row?.avg_latency_ms ?? 0)),
  };
}
