import {
  addDays,
  addMonths,
  format,
  isToday,
  isValid,
  isYesterday,
  parse,
  subDays,
} from 'date-fns';

/**
 * Current local calendar date as YYYY-MM-DD.
 * Never use new Date().toISOString().slice(0, 10) (breaks around midnight IST).
 */
export function todayISO(): string {
  return format(new Date(), 'yyyy-MM-dd');
}

/**
 * Yesterday's local calendar date as YYYY-MM-DD.
 */
export function yesterdayISO(): string {
  return format(subDays(new Date(), 1), 'yyyy-MM-dd');
}

/**
 * Current local calendar month as YYYY-MM.
 */
export function currentMonthISO(): string {
  return format(new Date(), 'yyyy-MM');
}

/**
 * Strictly parses a YYYY-MM-DD calendar date in local time.
 * Returns null for malformed or impossible dates (e.g. '2026-02-30').
 */
export function parseISOStrict(str: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    return null;
  }
  const parsed = parse(str, 'yyyy-MM-dd', new Date());
  if (!isValid(parsed) || format(parsed, 'yyyy-MM-dd') !== str) {
    return null;
  }
  return parsed;
}

/**
 * Validates a strict YYYY-MM-DD calendar date.
 */
export function isValidISODate(value: string): boolean {
  return parseISOStrict(value) !== null;
}

/**
 * Returns true iff dueDate passes parseISOStrict and is strictly before todayISO().
 */
export function isOverdue(dueDate: string | null | undefined): boolean {
  if (!dueDate || parseISOStrict(dueDate) === null) {
    return false;
  }
  return dueDate < todayISO();
}

/**
 * Formats a YYYY-MM-DD date as 'Today', 'Yesterday', or e.g. '19 Dec 2026'.
 * Returns the original string if invalid.
 */
export function formatDisplayDate(iso: string): string {
  const parsed = parseISOStrict(iso);
  if (!parsed) {
    return iso;
  }
  if (isToday(parsed)) {
    return 'Today';
  }
  if (isYesterday(parsed)) {
    return 'Yesterday';
  }
  return format(parsed, 'd MMM yyyy');
}

/**
 * Adds `days` in local time from `fromISO` (defaults to todayISO()).
 */
export function addDaysISO(days: number, fromISO?: string): string {
  const base = fromISO ? parseISOStrict(fromISO) : parseISOStrict(todayISO());
  const start = base ?? new Date();
  return format(addDays(start, days), 'yyyy-MM-dd');
}

/**
 * Shifts a 'YYYY-MM' month string by `delta` months safely in local time.
 */
export function shiftMonthISO(month: string, delta: number): string {
  if (!/^\d{4}-\d{2}$/.test(month)) {
    throw new Error(`Invalid month format: ${month}. Expected YYYY-MM.`);
  }
  const parsed = parseISOStrict(`${month}-01`);
  if (!parsed) {
    throw new Error(`Invalid month value: ${month}.`);
  }
  return format(addMonths(parsed, delta), 'yyyy-MM');
}
