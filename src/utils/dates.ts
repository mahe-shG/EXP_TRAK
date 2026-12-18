import {
  format,
  isToday,
  isValid,
  isYesterday,
  parse,
  parseISO,
  subDays,
} from 'date-fns';

/**
 * Current local calendar date as YYYY-MM-DD.
 * Never use new Date().toISOString().slice(0, 10) (breaks near IST midnight).
 */
export function todayISO(): string {
  return format(new Date(), 'yyyy-MM-dd');
}

/**
 * Current local calendar month as YYYY-MM.
 */
export function currentMonthISO(): string {
  return format(new Date(), 'yyyy-MM');
}

/**
 * Yesterday's local calendar date as YYYY-MM-DD.
 */
export function yesterdayISO(): string {
  return format(subDays(new Date(), 1), 'yyyy-MM-dd');
}

/**
 * Validates a strict YYYY-MM-DD calendar date (rejects impossible dates like 2026-02-31).
 */
export function isValidISODate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const parsed = parse(value, 'yyyy-MM-dd', new Date());
  return isValid(parsed) && format(parsed, 'yyyy-MM-dd') === value;
}

/**
 * Returns true if dueDate is a valid YYYY-MM-DD strictly before today (local time).
 */
export function isOverdue(
  dueDate: string | null | undefined,
  today: string = todayISO()
): boolean {
  if (!dueDate || !isValidISODate(dueDate)) {
    return false;
  }
  return dueDate < today;
}

/**
 * Formats an ISO YYYY-MM-DD date for display (e.g. "Today, 19 Dec" or "Wed, 16 Dec 2026").
 */
export function formatDisplayDate(iso: string): string {
  const parsed = parseISO(iso);
  if (Number.isNaN(parsed.getTime())) {
    return iso;
  }
  if (isToday(parsed)) {
    return `Today, ${format(parsed, 'd MMM')}`;
  }
  if (isYesterday(parsed)) {
    return `Yesterday, ${format(parsed, 'd MMM')}`;
  }
  return format(parsed, 'EEE, d MMM yyyy');
}
