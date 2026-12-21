import { format } from 'date-fns';
import type { SQLiteDatabase } from 'expo-sqlite';
import { isOverdue, parseISOStrict } from '../utils/dates';
import { formatINR } from '../utils/money';

export type LendDirection = 'lent' | 'borrowed';
export type LendStatus = 'pending' | 'settled';

export interface Person {
  id: number;
  name: string;
}

export interface LendRow {
  id: number;
  person_id: number;
  direction: LendDirection;
  amount: number; // integer paise
  note: string | null;
  date: string; // YYYY-MM-DD (local)
  due_date: string | null; // YYYY-MM-DD (local)
  status: LendStatus;
  waived_amount: number; // integer paise
  settled_at: string | null; // full ISO timestamp
}

export interface Repayment {
  id: number;
  lend_id: number;
  amount: number; // integer paise
  date: string; // YYYY-MM-DD (local)
}

export interface CreateLendInput {
  personName: string;
  direction: LendDirection;
  amount: number; // positive integer paise
  note?: string | null;
  date: string; // YYYY-MM-DD
  dueDate?: string | null; // YYYY-MM-DD
}

export interface CreateLendResult {
  lendId: number;
  personId: number;
  personName: string;
}

export interface AddRepaymentInput {
  lendId: number;
  amount: number; // positive integer paise
  date: string; // YYYY-MM-DD
}

export interface AddRepaymentResult {
  pendingAmount: number; // integer paise
  status: LendStatus;
}

export interface SettleLendResult {
  waivedAmount: number; // integer paise
  status: LendStatus;
}

export interface PendingTotals {
  owedToMe: number; // integer paise
  owedByMe: number; // integer paise
  owedToMePeopleCount: number;
  owedByMePeopleCount: number;
  overdueCount: number;
}

export interface PersonLendSummary {
  personId: number;
  name: string;
  owedToMe: number; // integer paise
  owedByMe: number; // integer paise
  /** Total original principal for pending lends (integer paise). */
  pendingPrincipal: number;
  /** Total already repaid across pending lends (integer paise). */
  pendingPaid: number;
  netPending: number; // owedToMe - owedByMe (integer paise)
  pendingCount: number;
  hasOverdue: boolean;
  earliestDueDate: string | null; // YYYY-MM-DD
}

export interface LendWithRepayments {
  id: number;
  person_id: number;
  direction: LendDirection;
  amount: number; // integer paise
  note: string | null;
  date: string; // YYYY-MM-DD
  due_date: string | null; // YYYY-MM-DD
  status: LendStatus;
  paidAmount: number; // integer paise
  pendingAmount: number; // integer paise (0 if settled)
  waivedAmount: number; // integer paise
  settledAt: string | null; // full ISO timestamp
  isOverdue: boolean;
  repayments: Repayment[];
}

export type TimelineEntryKind = 'lend' | 'repayment' | 'waived';

/**
 * Running balance convention for a person's ledger:
 * - Positive balance (+): they owe me
 * - Negative balance (-): I owe them
 * - 'lent' adds +amount; repayment on 'lent' adds -amount; waiver on 'lent' adds -waived_amount
 * - 'borrowed' adds -amount; repayment on 'borrowed' adds +amount; waiver on 'borrowed' adds +waived_amount
 */
export interface LedgerTimelineEntry {
  id: string;
  kind: TimelineEntryKind;
  lendId: number;
  direction: LendDirection;
  date: string; // YYYY-MM-DD (local)
  amount: number; // positive integer paise
  delta: number; // signed integer paise effect on balance
  note: string | null;
  balanceAfter: number; // running balance in integer paise
}

export interface PersonLedger {
  person: Person | null;
  lends: LendWithRepayments[];
  summary: {
    owedToMe: number; // integer paise
    owedByMe: number; // integer paise
    netPending: number; // owedToMe - owedByMe (integer paise)
  };
  timeline: LedgerTimelineEntry[];
}

function normalizePersonName(rawName: string): string {
  return rawName.trim().replace(/\s+/g, ' ');
}

function assertPositivePaise(amount: number): void {
  if (!Number.isInteger(amount) || amount <= 0) {
    throw new Error('Amount must be a positive integer in paise.');
  }
}

function assertValidISODate(date: string, label: string): void {
  if (parseISOStrict(date) === null) {
    throw new Error(`${label} must be a valid YYYY-MM-DD date.`);
  }
}

function toLocalDateFromTimestamp(
  timestamp: string | null,
  fallbackDate: string
): string {
  if (!timestamp) {
    return fallbackDate;
  }
  const parsed = new Date(timestamp);
  if (Number.isNaN(parsed.getTime())) {
    return fallbackDate;
  }
  return format(parsed, 'yyyy-MM-dd');
}

export async function listPeople(db: SQLiteDatabase): Promise<Person[]> {
  return db.getAllAsync<Person>(
    'SELECT id, name FROM people ORDER BY LOWER(name) ASC;'
  );
}

export async function findOrCreatePerson(
  db: SQLiteDatabase,
  rawName: string
): Promise<Person> {
  const normalized = normalizePersonName(rawName);
  if (!normalized) {
    throw new Error('Person name cannot be empty.');
  }

  const existing = await db.getFirstAsync<Person>(
    'SELECT id, name FROM people WHERE LOWER(name) = LOWER(?) LIMIT 1;',
    [normalized]
  );

  if (existing) {
    return existing;
  }

  const result = await db.runAsync('INSERT INTO people (name) VALUES (?);', [
    normalized,
  ]);

  return { id: result.lastInsertRowId, name: normalized };
}

export async function createLend(
  db: SQLiteDatabase,
  input: CreateLendInput
): Promise<CreateLendResult> {
  if (input.direction !== 'lent' && input.direction !== 'borrowed') {
    throw new Error("Direction must be 'lent' or 'borrowed'.");
  }
  assertPositivePaise(input.amount);
  assertValidISODate(input.date, 'Date');

  const dueDate = input.dueDate?.trim() || null;
  if (dueDate !== null) {
    assertValidISODate(dueDate, 'Due date');
  }

  const note = input.note?.trim() || null;

  let created: CreateLendResult = {
    lendId: 0,
    personId: 0,
    personName: '',
  };

  await db.withTransactionAsync(async () => {
    const person = await findOrCreatePerson(db, input.personName);
    const result = await db.runAsync(
      `INSERT INTO lends (person_id, direction, amount, note, date, due_date, status, waived_amount, settled_at)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', 0, NULL);`,
      [person.id, input.direction, input.amount, note, input.date, dueDate]
    );

    created = {
      lendId: result.lastInsertRowId,
      personId: person.id,
      personName: person.name,
    };
  });

  return created;
}

export async function addRepayment(
  db: SQLiteDatabase,
  input: AddRepaymentInput
): Promise<AddRepaymentResult> {
  assertPositivePaise(input.amount);
  assertValidISODate(input.date, 'Repayment date');

  let outcome: AddRepaymentResult = {
    pendingAmount: 0,
    status: 'pending',
  };

  await db.withTransactionAsync(async () => {
    const lend = await db.getFirstAsync<Pick<LendRow, 'id' | 'amount' | 'status'>>(
      'SELECT id, amount, status FROM lends WHERE id = ?;',
      [input.lendId]
    );

    if (!lend) {
      throw new Error('Lend record not found.');
    }
    if (lend.status === 'settled') {
      throw new Error('Cannot add a repayment to an already settled lend.');
    }

    const paidRow = await db.getFirstAsync<{ paid_total: number }>(
      'SELECT COALESCE(SUM(amount), 0) AS paid_total FROM repayments WHERE lend_id = ?;',
      [input.lendId]
    );
    const paidTotal = paidRow?.paid_total ?? 0;
    const pending = Math.max(0, lend.amount - paidTotal);

    if (input.amount > pending) {
      throw new Error(
        `Repayment exceeds the remaining pending amount of ${formatINR(pending)}.`
      );
    }

    await db.runAsync(
      'INSERT INTO repayments (lend_id, amount, date) VALUES (?, ?, ?);',
      [input.lendId, input.amount, input.date]
    );

    const remaining = pending - input.amount;
    if (remaining === 0) {
      await db.runAsync(
        `UPDATE lends
         SET status = 'settled', waived_amount = 0, settled_at = ?
         WHERE id = ?;`,
        [new Date().toISOString(), input.lendId]
      );
      outcome = { pendingAmount: 0, status: 'settled' };
    } else {
      outcome = { pendingAmount: remaining, status: 'pending' };
    }
  });

  return outcome;
}

export async function settleLend(
  db: SQLiteDatabase,
  lendId: number
): Promise<SettleLendResult> {
  let outcome: SettleLendResult = {
    waivedAmount: 0,
    status: 'settled',
  };

  await db.withTransactionAsync(async () => {
    const lend = await db.getFirstAsync<
      Pick<LendRow, 'id' | 'amount' | 'status' | 'waived_amount'>
    >('SELECT id, amount, status, waived_amount FROM lends WHERE id = ?;', [
      lendId,
    ]);

    if (!lend) {
      throw new Error('Lend record not found.');
    }

    // Do not overwrite waived_amount or settled_at if already settled.
    if (lend.status === 'settled') {
      outcome = {
        waivedAmount: lend.waived_amount ?? 0,
        status: 'settled',
      };
      return;
    }

    const paidRow = await db.getFirstAsync<{ paid_total: number }>(
      'SELECT COALESCE(SUM(amount), 0) AS paid_total FROM repayments WHERE lend_id = ?;',
      [lendId]
    );
    const paidTotal = paidRow?.paid_total ?? 0;
    const pending = Math.max(0, lend.amount - paidTotal);

    await db.runAsync(
      `UPDATE lends
       SET status = 'settled', waived_amount = ?, settled_at = ?
       WHERE id = ?;`,
      [pending, new Date().toISOString(), lendId]
    );

    outcome = {
      waivedAmount: pending,
      status: 'settled',
    };
  });

  return outcome;
}

export async function deleteLend(
  db: SQLiteDatabase,
  lendId: number
): Promise<void> {
  await db.withTransactionAsync(async () => {
    // Delete child rows first because v1 schema has no ON DELETE CASCADE.
    await db.runAsync('DELETE FROM repayments WHERE lend_id = ?;', [lendId]);
    await db.runAsync('DELETE FROM lends WHERE id = ?;', [lendId]);
    // Keep the person row so their name stays available in autocomplete.
  });
}

export async function getPendingTotals(
  db: SQLiteDatabase
): Promise<PendingTotals> {
  const rows = await db.getAllAsync<{
    id: number;
    person_id: number;
    direction: LendDirection;
    amount: number;
    due_date: string | null;
    paid_total: number;
  }>(
    `SELECT
       l.id,
       l.person_id,
       l.direction,
       l.amount,
       l.due_date,
       COALESCE(r.paid_total, 0) AS paid_total
     FROM lends l
     LEFT JOIN (
       SELECT lend_id, SUM(amount) AS paid_total
       FROM repayments
       GROUP BY lend_id
     ) r ON r.lend_id = l.id
     WHERE l.status = 'pending';`
  );

  let owedToMe = 0;
  let owedByMe = 0;
  let overdueCount = 0;
  const owedToMePeople = new Set<number>();
  const owedByMePeople = new Set<number>();

  for (const row of rows) {
    const pending = Math.max(0, row.amount - row.paid_total);

    if (row.direction === 'lent') {
      owedToMe += pending;
      if (pending > 0) {
        owedToMePeople.add(row.person_id);
      }
    } else {
      owedByMe += pending;
      if (pending > 0) {
        owedByMePeople.add(row.person_id);
      }
    }

    if (isOverdue(row.due_date)) {
      overdueCount += 1;
    }
  }

  return {
    owedToMe,
    owedByMe,
    owedToMePeopleCount: owedToMePeople.size,
    owedByMePeopleCount: owedByMePeople.size,
    overdueCount,
  };
}

export async function listLendsByPerson(
  db: SQLiteDatabase
): Promise<PersonLendSummary[]> {
  const rows = await db.getAllAsync<{
    person_id: number;
    name: string;
    direction: LendDirection;
    amount: number;
    due_date: string | null;
    status: LendStatus;
    paid_total: number;
  }>(
    `SELECT
       p.id AS person_id,
       p.name AS name,
       l.direction,
       l.amount,
       l.due_date,
       l.status,
       COALESCE(r.paid_total, 0) AS paid_total
     FROM people p
     INNER JOIN lends l ON l.person_id = p.id
     LEFT JOIN (
       SELECT lend_id, SUM(amount) AS paid_total
       FROM repayments
       GROUP BY lend_id
     ) r ON r.lend_id = l.id;`
  );

  const byPerson = new Map<number, PersonLendSummary>();

  for (const row of rows) {
    let summary = byPerson.get(row.person_id);
    if (!summary) {
      summary = {
        personId: row.person_id,
        name: row.name,
        owedToMe: 0,
        owedByMe: 0,
        pendingPrincipal: 0,
        pendingPaid: 0,
        netPending: 0,
        pendingCount: 0,
        hasOverdue: false,
        earliestDueDate: null,
      };
      byPerson.set(row.person_id, summary);
    }

    if (row.status === 'pending') {
      const pending = Math.max(0, row.amount - row.paid_total);
      summary.pendingCount += 1;
      summary.pendingPrincipal += row.amount;
      summary.pendingPaid += Math.min(row.amount, row.paid_total);

      if (row.direction === 'lent') {
        summary.owedToMe += pending;
      } else {
        summary.owedByMe += pending;
      }

      if (isOverdue(row.due_date)) {
        summary.hasOverdue = true;
      }

      if (
        row.due_date &&
        parseISOStrict(row.due_date) !== null &&
        (summary.earliestDueDate === null || row.due_date < summary.earliestDueDate)
      ) {
        summary.earliestDueDate = row.due_date;
      }
    }
  }

  const summaries = Array.from(byPerson.values());
  for (const summary of summaries) {
    summary.netPending = summary.owedToMe - summary.owedByMe;
  }

  summaries.sort((a, b) => {
    // 1. Overdue people first, ordered by earliest due date ASC.
    if (a.hasOverdue !== b.hasOverdue) {
      return a.hasOverdue ? -1 : 1;
    }
    if (a.hasOverdue && b.hasOverdue) {
      if (a.earliestDueDate !== b.earliestDueDate) {
        if (a.earliestDueDate === null) return 1;
        if (b.earliestDueDate === null) return -1;
        return a.earliestDueDate < b.earliestDueDate ? -1 : 1;
      }
      return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
    }

    // 2. Other active pending people before settled-only people, by |netPending| DESC.
    const aActive = a.pendingCount > 0;
    const bActive = b.pendingCount > 0;
    if (aActive !== bActive) {
      return aActive ? -1 : 1;
    }
    if (aActive && bActive) {
      const diff = Math.abs(b.netPending) - Math.abs(a.netPending);
      if (diff !== 0) {
        return diff;
      }
      return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
    }

    // 3. Settled-only people alphabetically.
    return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
  });

  return summaries;
}

const TIMELINE_KIND_ORDER: Record<TimelineEntryKind, number> = {
  lend: 0,
  repayment: 1,
  waived: 2,
};

export async function getPersonLedger(
  db: SQLiteDatabase,
  personId: number
): Promise<PersonLedger> {
  const person = await db.getFirstAsync<Person>(
    'SELECT id, name FROM people WHERE id = ?;',
    [personId]
  );

  if (!person) {
    return {
      person: null,
      lends: [],
      summary: { owedToMe: 0, owedByMe: 0, netPending: 0 },
      timeline: [],
    };
  }

  const lendRows = await db.getAllAsync<LendRow>(
    `SELECT id, person_id, direction, amount, note, date, due_date, status, waived_amount, settled_at
     FROM lends
     WHERE person_id = ?;`,
    [personId]
  );

  const repaymentRows = await db.getAllAsync<Repayment>(
    `SELECT r.id, r.lend_id, r.amount, r.date
     FROM repayments r
     INNER JOIN lends l ON l.id = r.lend_id
     WHERE l.person_id = ?
     ORDER BY r.date ASC, r.id ASC;`,
    [personId]
  );

  const repaymentsByLend = new Map<number, Repayment[]>();
  for (const rep of repaymentRows) {
    const existing = repaymentsByLend.get(rep.lend_id);
    if (existing) {
      existing.push(rep);
    } else {
      repaymentsByLend.set(rep.lend_id, [rep]);
    }
  }

  let owedToMe = 0;
  let owedByMe = 0;

  const lends: LendWithRepayments[] = lendRows.map((row) => {
    const reps = repaymentsByLend.get(row.id) ?? [];
    const paidAmount = reps.reduce((sum, r) => sum + r.amount, 0);
    const pendingAmount =
      row.status === 'settled' ? 0 : Math.max(0, row.amount - paidAmount);
    const overdue = row.status === 'pending' && isOverdue(row.due_date);

    if (row.status === 'pending') {
      if (row.direction === 'lent') {
        owedToMe += pendingAmount;
      } else {
        owedByMe += pendingAmount;
      }
    }

    return {
      id: row.id,
      person_id: row.person_id,
      direction: row.direction,
      amount: row.amount,
      note: row.note,
      date: row.date,
      due_date: row.due_date,
      status: row.status,
      paidAmount,
      pendingAmount,
      waivedAmount: row.waived_amount ?? 0,
      settledAt: row.settled_at ?? null,
      isOverdue: overdue,
      repayments: reps,
    };
  });

  // Sort lends: pending (overdue first, newest date DESC, id DESC), then settled (date DESC, id DESC).
  lends.sort((a, b) => {
    if (a.status !== b.status) {
      return a.status === 'pending' ? -1 : 1;
    }
    if (a.status === 'pending' && a.isOverdue !== b.isOverdue) {
      return a.isOverdue ? -1 : 1;
    }
    if (a.date !== b.date) {
      return a.date > b.date ? -1 : 1;
    }
    return b.id - a.id;
  });

  // Build chronological timeline with deterministic tie-breakers (lends -> repayments -> waivers).
  const rawEvents: Array<{
    id: string;
    sortId: number;
    kind: TimelineEntryKind;
    lendId: number;
    direction: LendDirection;
    date: string;
    amount: number;
    delta: number;
    note: string | null;
  }> = [];

  for (const lend of lends) {
    const isLent = lend.direction === 'lent';

    rawEvents.push({
      id: `lend-${lend.id}`,
      sortId: lend.id,
      kind: 'lend',
      lendId: lend.id,
      direction: lend.direction,
      date: lend.date,
      amount: lend.amount,
      delta: isLent ? lend.amount : -lend.amount,
      note: lend.note,
    });

    for (const rep of lend.repayments) {
      rawEvents.push({
        id: `repayment-${rep.id}`,
        sortId: rep.id,
        kind: 'repayment',
        lendId: lend.id,
        direction: lend.direction,
        date: rep.date,
        amount: rep.amount,
        delta: isLent ? -rep.amount : rep.amount,
        note: null,
      });
    }

    if (lend.status === 'settled' && lend.waivedAmount > 0) {
      rawEvents.push({
        id: `waived-${lend.id}`,
        sortId: lend.id,
        kind: 'waived',
        lendId: lend.id,
        direction: lend.direction,
        date: toLocalDateFromTimestamp(lend.settledAt, lend.date),
        amount: lend.waivedAmount,
        delta: isLent ? -lend.waivedAmount : lend.waivedAmount,
        note: 'Settled early (waived)',
      });
    }
  }

  rawEvents.sort((a, b) => {
    if (a.date !== b.date) {
      return a.date < b.date ? -1 : 1;
    }
    const kindDiff = TIMELINE_KIND_ORDER[a.kind] - TIMELINE_KIND_ORDER[b.kind];
    if (kindDiff !== 0) {
      return kindDiff;
    }
    return a.sortId - b.sortId;
  });

  let runningBalance = 0;
  const timeline: LedgerTimelineEntry[] = rawEvents.map((ev) => {
    runningBalance += ev.delta;
    return {
      id: ev.id,
      kind: ev.kind,
      lendId: ev.lendId,
      direction: ev.direction,
      date: ev.date,
      amount: ev.amount,
      delta: ev.delta,
      note: ev.note,
      balanceAfter: runningBalance,
    };
  });

  return {
    person,
    lends,
    summary: {
      owedToMe,
      owedByMe,
      netPending: owedToMe - owedByMe,
    },
    timeline,
  };
}
