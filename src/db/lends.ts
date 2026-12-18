import type { SQLiteDatabase } from 'expo-sqlite';
import { format } from 'date-fns';
import { isOverdue, parseISOStrict } from '../utils/dates';
import { formatINR } from '../utils/money';

export type LendDirection = 'lent' | 'borrowed';
export type LendStatus = 'pending' | 'settled';

export interface Person {
  id: number;
  name: string;
}

/** Raw `lends` row (schema v2 adds `waived_amount` and `settled_at`). */
interface LendRow {
  id: number;
  person_id: number;
  direction: LendDirection;
  amount: number; // integer paise
  note: string | null;
  date: string; // YYYY-MM-DD
  due_date: string | null; // YYYY-MM-DD
  status: LendStatus;
  waived_amount: number; // integer paise
  settled_at: string | null; // full ISO timestamp
}

interface RepaymentRow {
  id: number;
  lend_id: number;
  amount: number; // integer paise
  date: string; // YYYY-MM-DD
}

export interface CreateLendInput {
  personName: string;
  direction: LendDirection;
  amount: number; // integer paise
  note?: string | null;
  date: string; // YYYY-MM-DD
  dueDate?: string | null; // YYYY-MM-DD, optional (past dates allowed)
}

export interface CreateLendResult {
  lendId: number;
  personId: number;
  personName: string;
}

export interface AddRepaymentInput {
  lendId: number;
  amount: number; // integer paise
  date: string; // YYYY-MM-DD
}

export interface AddRepaymentResult {
  pendingAmount: number; // integer paise remaining after this repayment
  status: LendStatus;
}

export interface SettleLendResult {
  waivedAmount: number; // integer paise written off
  status: 'settled';
}

export interface PendingTotals {
  owedToMe: number; // paise: pending on 'lent' lends
  owedByMe: number; // paise: pending on 'borrowed' lends
  owedToMePeopleCount: number;
  owedByMePeopleCount: number;
  overdueCount: number;
}

export interface PersonLendGroup {
  personId: number;
  name: string;
  owedToMe: number; // paise
  owedByMe: number; // paise
  netPending: number; // owedToMe - owedByMe (paise)
  pendingCount: number;
  hasOverdue: boolean;
  earliestDueDate: string | null; // earliest due date among pending lends
}

export interface RepaymentItem {
  id: number;
  lendId: number;
  amount: number; // integer paise
  date: string; // YYYY-MM-DD
}

export interface PersonLedgerLend {
  id: number;
  personId: number;
  direction: LendDirection;
  amount: number; // integer paise
  note: string | null;
  date: string; // YYYY-MM-DD
  dueDate: string | null; // YYYY-MM-DD
  status: LendStatus;
  paidAmount: number; // sum of repayments (paise)
  pendingAmount: number; // 0 when settled (paise)
  waivedAmount: number; // integer paise
  settledAt: string | null; // full ISO timestamp
  isOverdue: boolean;
  repayments: RepaymentItem[];
}

export type LedgerTimelineType = 'lend' | 'repayment' | 'waived';

export interface LedgerTimelineEntry {
  type: LedgerTimelineType;
  date: string; // YYYY-MM-DD (local)
  lendId: number;
  repaymentId: number | null;
  direction: LendDirection;
  amount: number; // positive magnitude in paise
  delta: number; // signed change applied to the running balance (paise)
  /**
   * Running person balance after this entry (paise).
   * Convention: positive = they owe me; negative = I owe them.
   */
  balanceAfter: number;
  note: string | null;
}

export interface PersonLedgerSummary {
  owedToMe: number; // paise
  owedByMe: number; // paise
  netPending: number; // owedToMe - owedByMe (paise)
}

export interface PersonLedger {
  person: Person | null;
  lends: PersonLedgerLend[];
  summary: PersonLedgerSummary;
  timeline: LedgerTimelineEntry[];
}

const TIMELINE_TYPE_ORDER: Record<LedgerTimelineType, number> = {
  lend: 0,
  repayment: 1,
  waived: 2,
};

function assertPositivePaise(amount: number, label = 'Amount'): void {
  if (!Number.isInteger(amount) || amount <= 0) {
    throw new Error(`${label} must be a positive integer in paise.`);
  }
}

function assertValidDate(value: string, label: string): void {
  if (parseISOStrict(value) === null) {
    throw new Error(`${label} must be a valid YYYY-MM-DD date.`);
  }
}

function assertValidId(id: number, label: string): void {
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error(`Invalid ${label}.`);
  }
}

/** Trim and collapse repeated internal whitespace ("  Rahul   Sharma " → "Rahul Sharma"). */
function normalizePersonName(rawName: string): string {
  return rawName.trim().replace(/\s+/g, ' ');
}

/**
 * Convert a full ISO timestamp (`settled_at`) to the local YYYY-MM-DD date.
 * Uses date-fns local formatting, never `toISOString().slice(0, 10)`.
 */
function localDateFromTimestamp(timestamp: string | null): string | null {
  if (!timestamp) {
    return null;
  }
  const parsed = new Date(timestamp);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return format(parsed, 'yyyy-MM-dd');
}

async function getPaidTotalForLend(
  db: SQLiteDatabase,
  lendId: number
): Promise<number> {
  const row = await db.getFirstAsync<{ paid: number }>(
    'SELECT COALESCE(SUM(amount), 0) AS paid FROM repayments WHERE lend_id = ?;',
    [lendId]
  );
  return row?.paid ?? 0;
}

async function getPaidByLend(db: SQLiteDatabase): Promise<Map<number, number>> {
  const rows = await db.getAllAsync<{ lend_id: number; paid: number }>(
    'SELECT lend_id, COALESCE(SUM(amount), 0) AS paid FROM repayments GROUP BY lend_id;'
  );
  return new Map(rows.map((row) => [row.lend_id, row.paid]));
}

/** All people, A→Z case-insensitively (for autocomplete). */
export async function listPeople(db: SQLiteDatabase): Promise<Person[]> {
  return db.getAllAsync<Person>(
    'SELECT id, name FROM people ORDER BY LOWER(name) ASC;'
  );
}

/**
 * Case-insensitive person lookup/creation.
 * Deliberately runs WITHOUT its own transaction so callers (e.g. `createLend`)
 * can wrap it inside `withTransactionAsync()`.
 */
export async function findOrCreatePerson(
  db: SQLiteDatabase,
  rawName: string
): Promise<Person> {
  const name = normalizePersonName(rawName);
  if (!name) {
    throw new Error('Person name cannot be empty.');
  }

  const existing = await db.getFirstAsync<Person>(
    'SELECT id, name FROM people WHERE LOWER(name) = LOWER(?) LIMIT 1;',
    [name]
  );
  if (existing) {
    return existing;
  }

  try {
    const result = await db.runAsync(
      'INSERT INTO people (name) VALUES (?);',
      [name]
    );
    return { id: result.lastInsertRowId, name };
  } catch (err) {
    // Exact-name UNIQUE collision (e.g. race with another insert): reuse it.
    const fallback = await db.getFirstAsync<Person>(
      'SELECT id, name FROM people WHERE LOWER(name) = LOWER(?) LIMIT 1;',
      [name]
    );
    if (fallback) {
      return fallback;
    }
    throw err;
  }
}

export async function createLend(
  db: SQLiteDatabase,
  input: CreateLendInput
): Promise<CreateLendResult> {
  if (input.direction !== 'lent' && input.direction !== 'borrowed') {
    throw new Error('Direction must be "lent" or "borrowed".');
  }
  assertPositivePaise(input.amount);
  assertValidDate(input.date, 'Date');

  const trimmedDue = input.dueDate?.trim() ?? '';
  let dueDate: string | null = null;
  if (trimmedDue) {
    assertValidDate(trimmedDue, 'Due date');
    dueDate = trimmedDue;
  }

  const trimmedNote = input.note?.trim() ?? '';
  const note = trimmedNote ? trimmedNote : null;

  const outcome: { value: CreateLendResult | null } = { value: null };

  await db.withTransactionAsync(async () => {
    const person = await findOrCreatePerson(db, input.personName);

    const result = await db.runAsync(
      `INSERT INTO lends
         (person_id, direction, amount, note, date, due_date, status, waived_amount, settled_at)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', 0, NULL);`,
      [person.id, input.direction, input.amount, note, input.date, dueDate]
    );

    outcome.value = {
      lendId: result.lastInsertRowId,
      personId: person.id,
      personName: person.name,
    };
  });

  if (outcome.value === null) {
    throw new Error('Failed to create lend.');
  }
  return outcome.value;
}

export async function addRepayment(
  db: SQLiteDatabase,
  input: AddRepaymentInput
): Promise<AddRepaymentResult> {
  assertValidId(input.lendId, 'lend id');
  assertPositivePaise(input.amount);
  assertValidDate(input.date, 'Date');

  const outcome: { value: AddRepaymentResult | null } = { value: null };

  await db.withTransactionAsync(async () => {
    const lend = await db.getFirstAsync<LendRow>(
      'SELECT * FROM lends WHERE id = ?;',
      [input.lendId]
    );
    if (!lend) {
      throw new Error('Lend not found.');
    }
    if (lend.status === 'settled') {
      throw new Error('This lend is already settled.');
    }

    const paidTotal = await getPaidTotalForLend(db, input.lendId);
    const pending = Math.max(0, lend.amount - paidTotal);

    if (input.amount > pending) {
      throw new Error(
        `Repayment of ${formatINR(input.amount)} exceeds the pending amount. Remaining: ${formatINR(pending)}.`
      );
    }

    await db.runAsync(
      'INSERT INTO repayments (lend_id, amount, date) VALUES (?, ?, ?);',
      [input.lendId, input.amount, input.date]
    );

    const nextPending = pending - input.amount;
    let status: LendStatus = 'pending';

    if (nextPending === 0) {
      await db.runAsync(
        `UPDATE lends
            SET status = 'settled', waived_amount = 0, settled_at = ?
          WHERE id = ?;`,
        [new Date().toISOString(), input.lendId]
      );
      status = 'settled';
    }

    outcome.value = { pendingAmount: nextPending, status };
  });

  if (outcome.value === null) {
    throw new Error('Failed to add repayment.');
  }
  return outcome.value;
}

export async function settleLend(
  db: SQLiteDatabase,
  lendId: number
): Promise<SettleLendResult> {
  assertValidId(lendId, 'lend id');

  const outcome: { value: SettleLendResult | null } = { value: null };

  await db.withTransactionAsync(async () => {
    const lend = await db.getFirstAsync<LendRow>(
      'SELECT * FROM lends WHERE id = ?;',
      [lendId]
    );
    if (!lend) {
      throw new Error('Lend not found.');
    }

    // Already settled: do NOT overwrite waived_amount / settled_at.
    if (lend.status === 'settled') {
      outcome.value = {
        waivedAmount: lend.waived_amount ?? 0,
        status: 'settled',
      };
      return;
    }

    const paidTotal = await getPaidTotalForLend(db, lendId);
    const pending = Math.max(0, lend.amount - paidTotal);

    await db.runAsync(
      `UPDATE lends
          SET status = 'settled', waived_amount = ?, settled_at = ?
        WHERE id = ?;`,
      [pending, new Date().toISOString(), lendId]
    );

    outcome.value = { waivedAmount: pending, status: 'settled' };
  });

  if (outcome.value === null) {
    throw new Error('Failed to settle lend.');
  }
  return outcome.value;
}

export async function deleteLend(
  db: SQLiteDatabase,
  lendId: number
): Promise<void> {
  assertValidId(lendId, 'lend id');

  await db.withTransactionAsync(async () => {
    const lend = await db.getFirstAsync<{ id: number; person_id: number }>(
      'SELECT id, person_id FROM lends WHERE id = ?;',
      [lendId]
    );
    if (!lend) {
      return; // Nothing to delete.
    }

    // v1 schema has no ON DELETE CASCADE, so child repayments go first.
    await db.runAsync('DELETE FROM repayments WHERE lend_id = ?;', [lendId]);
    await db.runAsync('DELETE FROM lends WHERE id = ?;', [lendId]);

    // Policy: keep the `people` row even if this was their only lend.
    // Keeps autocomplete history intact; people with zero lends are already
    // excluded from listLendsByPerson() and getPendingTotals().
  });
}

export async function getPendingTotals(
  db: SQLiteDatabase
): Promise<PendingTotals> {
  const pendingLends = await db.getAllAsync<
    Pick<LendRow, 'id' | 'person_id' | 'direction' | 'amount' | 'due_date'>
  >(
    `SELECT id, person_id, direction, amount, due_date
       FROM lends
      WHERE status = 'pending';`
  );
  const paidByLend = await getPaidByLend(db);

  let owedToMe = 0;
  let owedByMe = 0;
  let overdueCount = 0;
  const owedToMePeople = new Set<number>();
  const owedByMePeople = new Set<number>();

  for (const lend of pendingLends) {
    const paid = paidByLend.get(lend.id) ?? 0;
    const pending = Math.max(0, lend.amount - paid);

    if (lend.direction === 'lent') {
      owedToMe += pending;
      if (pending > 0) {
        owedToMePeople.add(lend.person_id);
      }
    } else {
      owedByMe += pending;
      if (pending > 0) {
        owedByMePeople.add(lend.person_id);
      }
    }

    if (isOverdue(lend.due_date)) {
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
): Promise<PersonLendGroup[]> {
  const lendRows = await db.getAllAsync<
    Pick<
      LendRow,
      'id' | 'person_id' | 'direction' | 'amount' | 'due_date' | 'status'
    > & { person_name: string }
  >(
    `SELECT l.id, l.person_id, l.direction, l.amount, l.due_date, l.status,
            p.name AS person_name
       FROM lends l
       JOIN people p ON p.id = l.person_id
      ORDER BY l.id ASC;`
  );
  const paidByLend = await getPaidByLend(db);

  const groups = new Map<number, PersonLendGroup>();

  for (const row of lendRows) {
    let group = groups.get(row.person_id);
    if (!group) {
      group = {
        personId: row.person_id,
        name: row.person_name,
        owedToMe: 0,
        owedByMe: 0,
        netPending: 0,
        pendingCount: 0,
        hasOverdue: false,
        earliestDueDate: null,
      };
      groups.set(row.person_id, group);
    }

    if (row.status !== 'pending') {
      continue;
    }

    const paid = paidByLend.get(row.id) ?? 0;
    const pending = Math.max(0, row.amount - paid);

    if (row.direction === 'lent') {
      group.owedToMe += pending;
    } else {
      group.owedByMe += pending;
    }
    group.pendingCount += 1;

    if (isOverdue(row.due_date)) {
      group.hasOverdue = true;
    }

    if (row.due_date && parseISOStrict(row.due_date) !== null) {
      if (
        group.earliestDueDate === null ||
        row.due_date < group.earliestDueDate
      ) {
        group.earliestDueDate = row.due_date;
      }
    }
  }

  const result = Array.from(groups.values());
  for (const group of result) {
    group.netPending = group.owedToMe - group.owedByMe;
  }

  const groupRank = (group: PersonLendGroup): number => {
    if (group.hasOverdue) {
      return 0;
    }
    if (group.pendingCount > 0) {
      return 1;
    }
    return 2;
  };

  const compareNames = (a: PersonLendGroup, b: PersonLendGroup): number =>
    a.name.toLowerCase().localeCompare(b.name.toLowerCase());

  result.sort((a, b) => {
    const rankA = groupRank(a);
    const rankB = groupRank(b);
    if (rankA !== rankB) {
      return rankA - rankB;
    }

    if (rankA === 0) {
      // Overdue people: earliest due date first, then alphabetically.
      const dateA = a.earliestDueDate ?? '9999-12-31';
      const dateB = b.earliestDueDate ?? '9999-12-31';
      if (dateA !== dateB) {
        return dateA.localeCompare(dateB);
      }
      return compareNames(a, b);
    }

    if (rankA === 1) {
      // Active pending people: largest |netPending| first, then alphabetically.
      const magnitudeDiff =
        Math.abs(b.netPending) - Math.abs(a.netPending);
      if (magnitudeDiff !== 0) {
        return magnitudeDiff;
      }
      return compareNames(a, b);
    }

    // Settled-only people alphabetically.
    return compareNames(a, b);
  });

  return result;
}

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
    'SELECT * FROM lends WHERE person_id = ? ORDER BY date DESC, id DESC;',
    [personId]
  );

  const repaymentRows = await db.getAllAsync<RepaymentRow>(
    `SELECT r.id, r.lend_id, r.amount, r.date
       FROM repayments r
       JOIN lends l ON l.id = r.lend_id
      WHERE l.person_id = ?
      ORDER BY r.date ASC, r.id ASC;`,
    [personId]
  );

  const repaymentsByLend = new Map<number, RepaymentItem[]>();
  for (const row of repaymentRows) {
    const item: RepaymentItem = {
      id: row.id,
      lendId: row.lend_id,
      amount: row.amount,
      date: row.date,
    };
    const list = repaymentsByLend.get(row.lend_id);
    if (list) {
      list.push(item);
    } else {
      repaymentsByLend.set(row.lend_id, [item]);
    }
  }

  const lends: PersonLedgerLend[] = lendRows.map((row) => {
    const repayments = repaymentsByLend.get(row.id) ?? [];
    const paidAmount = repayments.reduce((sum, r) => sum + r.amount, 0);
    const isSettled = row.status === 'settled';
    const pendingAmount = isSettled
      ? 0
      : Math.max(0, row.amount - paidAmount);

    return {
      id: row.id,
      personId: row.person_id,
      direction: row.direction,
      amount: row.amount,
      note: row.note,
      date: row.date,
      dueDate: row.due_date,
      status: row.status,
      paidAmount,
      pendingAmount,
      waivedAmount: row.waived_amount ?? 0,
      settledAt: row.settled_at,
      isOverdue: !isSettled && isOverdue(row.due_date),
      repayments,
    };
  });

  // Order: pending first (overdue first, then newest), then settled (newest).
  lends.sort((a, b) => {
    const aSettled = a.status === 'settled' ? 1 : 0;
    const bSettled = b.status === 'settled' ? 1 : 0;
    if (aSettled !== bSettled) {
      return aSettled - bSettled;
    }
    if (aSettled === 0 && a.isOverdue !== b.isOverdue) {
      return a.isOverdue ? -1 : 1;
    }
    const dateDiff = b.date.localeCompare(a.date);
    if (dateDiff !== 0) {
      return dateDiff;
    }
    return b.id - a.id;
  });

  let owedToMe = 0;
  let owedByMe = 0;
  for (const lend of lends) {
    if (lend.status !== 'pending') {
      continue;
    }
    if (lend.direction === 'lent') {
      owedToMe += lend.pendingAmount;
    } else {
      owedByMe += lend.pendingAmount;
    }
  }
  const summary: PersonLedgerSummary = {
    owedToMe,
    owedByMe,
    netPending: owedToMe - owedByMe,
  };

  /*
   * Running-balance timeline.
   * Convention: positive balance = they owe me; negative = I owe them.
   *  - 'lent' lend:     +amount   | 'borrowed' lend:     -amount
   *  - repayment on 'lent': -amount | repayment on 'borrowed': +amount
   *  - waived on 'lent': -waived_amount | waived on 'borrowed': +waived_amount
   * A settled lend with waived_amount > 0 emits a synthetic 'waived' entry
   * dated from local settled_at (fallback: lend date) so the final balance
   * always equals summary.netPending (0 when everything is settled).
   */
  const steps: Omit<LedgerTimelineEntry, 'balanceAfter'>[] = [];

  for (const lend of lends) {
    const isLent = lend.direction === 'lent';

    steps.push({
      type: 'lend',
      date: lend.date,
      lendId: lend.id,
      repaymentId: null,
      direction: lend.direction,
      amount: lend.amount,
      delta: isLent ? lend.amount : -lend.amount,
      note: lend.note,
    });

    for (const repayment of lend.repayments) {
      steps.push({
        type: 'repayment',
        date: repayment.date,
        lendId: lend.id,
        repaymentId: repayment.id,
        direction: lend.direction,
        amount: repayment.amount,
        delta: isLent ? -repayment.amount : repayment.amount,
        note: null,
      });
    }

    if (lend.status === 'settled' && lend.waivedAmount > 0) {
      const waivedDate =
        localDateFromTimestamp(lend.settledAt) ?? lend.date;
      steps.push({
        type: 'waived',
        date: waivedDate,
        lendId: lend.id,
        repaymentId: null,
        direction: lend.direction,
        amount: lend.waivedAmount,
        delta: isLent ? -lend.waivedAmount : lend.waivedAmount,
        note: null,
      });
    }
  }

  // Chronological; same-day tie-break: lends → repayments → waivers,
  // then by lend/repayment id for a deterministic order.
  steps.sort((a, b) => {
    const dateDiff = a.date.localeCompare(b.date);
    if (dateDiff !== 0) {
      return dateDiff;
    }
    const typeDiff =
      TIMELINE_TYPE_ORDER[a.type] - TIMELINE_TYPE_ORDER[b.type];
    if (typeDiff !== 0) {
      return typeDiff;
    }
    if (a.lendId !== b.lendId) {
      return a.lendId - b.lendId;
    }
    return (a.repaymentId ?? 0) - (b.repaymentId ?? 0);
  });

  let runningBalance = 0;
  const timeline: LedgerTimelineEntry[] = steps.map((step) => {
    runningBalance += step.delta;
    return { ...step, balanceAfter: runningBalance };
  });

  return { person, lends, summary, timeline };
}
