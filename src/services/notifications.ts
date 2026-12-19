import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Notifications from 'expo-notifications';
import type { SQLiteDatabase } from 'expo-sqlite';
import { Platform } from 'react-native';
import { getPendingTotals, type LendDirection } from '../db/lends';
import { getSetting, SETTING_KEYS } from '../db/settings';
import { parseISOStrict } from '../utils/dates';
import { formatINR } from '../utils/money';

export const REMINDERS_CHANNEL_ID = 'reminders';
export const DAILY_REMINDER_ID = 'daily-reminder';
export const LEND_DUE_PREFIX = 'lend-due-';
export const DEFAULT_REMINDER_TIME = '21:00';

export interface PermissionStatusResult {
  granted: boolean;
  canAskAgain: boolean;
  /** Standard OS values plus `'expo_go'` when native notifications are skipped in Expo Go. */
  status: string;
}

export type RefreshRemindersReason =
  | 'ok'
  | 'disabled'
  | 'no_permission'
  | 'expo_go';

export interface RefreshRemindersResult {
  scheduledDaily: boolean;
  dueCount: number;
  reason: RefreshRemindersReason;
}

export type SendTestNotificationReason = 'ok' | 'no_permission' | 'expo_go';

export interface SendTestNotificationResult {
  sent: boolean;
  reason: SendTestNotificationReason;
}

export interface ReminderDebugSummary {
  hasDaily: boolean;
  dueCount: number;
  total: number;
}

interface PendingDueLendRow {
  id: number;
  person_id: number;
  person_name: string;
  direction: LendDirection;
  amount: number;
  due_date: string;
  paid_total: number;
}

let handlerConfigured = false;
let syncChain: Promise<unknown> = Promise.resolve();

/**
 * Expo Go on Android can throw a native NullPointerException from
 * `setNotificationChannelAsync` (missing channel manager). Skip native
 * channel/schedule calls there; reminders are verified in the installed APK.
 */
function isExpoGoAndroid(): boolean {
  return (
    Platform.OS === 'android' &&
    Constants.executionEnvironment === ExecutionEnvironment.StoreClient
  );
}

/**
 * Configures foreground notification presentation. Call once at module level in app/_layout.tsx.
 */
export function configureNotificationHandler(): void {
  if (handlerConfigured) {
    return;
  }
  handlerConfigured = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

/**
 * Creates the Android 'reminders' channel. Must be called BEFORE requestPermissionsAsync()
 * on Android 13+ so the OS permission prompt fires reliably.
 * Returns `false` when skipped (Expo Go) or when native channel creation fails.
 */
export async function ensureAndroidChannel(): Promise<boolean> {
  if (Platform.OS !== 'android') {
    return true;
  }
  if (isExpoGoAndroid()) {
    return false;
  }
  try {
    await Notifications.setNotificationChannelAsync(REMINDERS_CHANNEL_ID, {
      name: 'Reminders',
      importance: Notifications.AndroidImportance.HIGH,
      description: 'Daily expense log and lend due-date reminders',
      lightColor: '#1E6B52',
    });
    return true;
  } catch (err) {
    if (__DEV__) {
      console.warn('[Notifications] Failed to create Android channel', err);
    }
    return false;
  }
}

export async function getPermissionStatus(): Promise<PermissionStatusResult> {
  if (isExpoGoAndroid()) {
    return { granted: false, canAskAgain: false, status: 'expo_go' };
  }
  const perm = await Notifications.getPermissionsAsync();
  return {
    granted: perm.granted,
    canAskAgain: perm.canAskAgain,
    status: perm.status,
  };
}

export async function requestNotificationPermission(): Promise<PermissionStatusResult> {
  if (isExpoGoAndroid()) {
    return { granted: false, canAskAgain: false, status: 'expo_go' };
  }
  await ensureAndroidChannel();
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) {
    return {
      granted: true,
      canAskAgain: current.canAskAgain,
      status: current.status,
    };
  }
  const requested = await Notifications.requestPermissionsAsync();
  return {
    granted: requested.granted,
    canAskAgain: requested.canAskAgain,
    status: requested.status,
  };
}

export function parseReminderTime(
  hhmm: string | null
): { hour: number; minute: number } {
  if (hhmm && /^\d{2}:\d{2}$/.test(hhmm)) {
    const [hStr, mStr] = hhmm.split(':');
    const hour = Number(hStr);
    const minute = Number(mStr);
    if (
      Number.isInteger(hour) &&
      Number.isInteger(minute) &&
      hour >= 0 &&
      hour <= 23 &&
      minute >= 0 &&
      minute <= 59
    ) {
      return { hour, minute };
    }
  }
  return { hour: 21, minute: 0 };
}

export async function buildDailyBody(db: SQLiteDatabase): Promise<string> {
  const totals = await getPendingTotals(db);
  if (totals.owedToMe > 0) {
    const peopleWord = totals.owedToMePeopleCount === 1 ? 'person' : 'people';
    return `Log today's expenses. You're owed ${formatINR(totals.owedToMe)} by ${totals.owedToMePeopleCount} ${peopleWord}.`;
  }
  return "Log today's expenses to keep your month on track.";
}

async function cancelAndDismiss(identifier: string): Promise<void> {
  try {
    await Notifications.cancelScheduledNotificationAsync(identifier);
  } catch {
    // Ignore if not currently scheduled.
  }
  try {
    await Notifications.dismissNotificationAsync(identifier);
  } catch {
    // Ignore if not present in notification tray.
  }
}

async function runRefreshReminders(
  db: SQLiteDatabase
): Promise<RefreshRemindersResult> {
  if (isExpoGoAndroid()) {
    return { scheduledDaily: false, dueCount: 0, reason: 'expo_go' };
  }

  const [enabledValue, timeValue] = await Promise.all([
    getSetting(db, SETTING_KEYS.REMINDER_ENABLED),
    getSetting(db, SETTING_KEYS.REMINDER_TIME),
  ]);

  await ensureAndroidChannel();

  if (enabledValue !== '1') {
    await cancelAndDismiss(DAILY_REMINDER_ID);
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    for (const req of scheduled) {
      if (req.identifier.startsWith(LEND_DUE_PREFIX)) {
        await cancelAndDismiss(req.identifier);
      }
    }
    return { scheduledDaily: false, dueCount: 0, reason: 'disabled' };
  }

  const permission = await getPermissionStatus();
  if (!permission.granted) {
    return { scheduledDaily: false, dueCount: 0, reason: 'no_permission' };
  }

  // Replace daily reminder cleanly with fresh DB body.
  const { hour, minute } = parseReminderTime(timeValue);
  const dailyBody = await buildDailyBody(db);

  await cancelAndDismiss(DAILY_REMINDER_ID);
  await Notifications.scheduleNotificationAsync({
    identifier: DAILY_REMINDER_ID,
    content: {
      title: 'EXP TRAK',
      body: dailyBody,
      sound: true,
      data: { route: '/(tabs)/index' },
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DAILY,
      hour,
      minute,
      channelId: REMINDERS_CHANNEL_ID,
    },
  });

  // Schedule 9:00 AM local one-time reminders for future pending lends.
  const pendingRows = await db.getAllAsync<PendingDueLendRow>(
    `SELECT
       l.id,
       l.person_id,
       p.name AS person_name,
       l.direction,
       l.amount,
       l.due_date,
       COALESCE(r.paid_total, 0) AS paid_total
     FROM lends l
     INNER JOIN people p ON p.id = l.person_id
     LEFT JOIN (
       SELECT lend_id, SUM(amount) AS paid_total
       FROM repayments
       GROUP BY lend_id
     ) r ON r.lend_id = l.id
     WHERE l.status = 'pending' AND l.due_date IS NOT NULL;`
  );

  const nowMs = Date.now();
  const desiredIds = new Set<string>();

  for (const row of pendingRows) {
    const pending = Math.max(0, row.amount - row.paid_total);
    if (pending <= 0) {
      continue;
    }
    const parsedDate = parseISOStrict(row.due_date);
    if (!parsedDate) {
      continue;
    }

    const target = new Date(
      parsedDate.getFullYear(),
      parsedDate.getMonth(),
      parsedDate.getDate(),
      9,
      0,
      0,
      0
    );
    if (target.getTime() <= nowMs) {
      continue;
    }

    const id = `${LEND_DUE_PREFIX}${row.id}`;
    desiredIds.add(id);

    try {
      await Notifications.cancelScheduledNotificationAsync(id);
    } catch {
      // Ignore if not previously scheduled.
    }

    const isLent = row.direction === 'lent';
    await Notifications.scheduleNotificationAsync({
      identifier: id,
      content: {
        title: isLent ? 'Lend due today' : 'Repayment due today',
        body: isLent
          ? `${row.person_name} owes you ${formatINR(pending)} today.`
          : `You owe ${row.person_name} ${formatINR(pending)} today.`,
        sound: true,
        data: { route: '/person/[id]', personId: String(row.person_id) },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: target,
        channelId: REMINDERS_CHANNEL_ID,
      },
    });
  }

  // Reconcile stale due-date reminders (settled, deleted, or past).
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  for (const req of scheduled) {
    if (
      req.identifier.startsWith(LEND_DUE_PREFIX) &&
      !desiredIds.has(req.identifier)
    ) {
      await cancelAndDismiss(req.identifier);
    }
  }

  return {
    scheduledDaily: true,
    dueCount: desiredIds.size,
    reason: 'ok',
  };
}

/**
 * Reconciles deterministic daily and per-lend due-date notifications.
 * Serialized so rapid concurrent calls never interleave or duplicate schedules.
 */
export function refreshReminders(
  db: SQLiteDatabase
): Promise<RefreshRemindersResult> {
  const next = syncChain.then(
    () => runRefreshReminders(db),
    () => runRefreshReminders(db)
  );
  syncChain = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

/**
 * Non-blocking wrapper for DB mutation hooks and app launch/resume.
 */
export function safeRefreshReminders(db: SQLiteDatabase): void {
  void refreshReminders(db).catch((err) => {
    if (__DEV__) {
      console.warn('[Notifications] Refresh failed:', err);
    }
  });
}

export async function sendTestNotification(
  db: SQLiteDatabase
): Promise<SendTestNotificationResult> {
  if (isExpoGoAndroid()) {
    return { sent: false, reason: 'expo_go' };
  }
  const perm = await requestNotificationPermission();
  if (perm.status === 'expo_go') {
    return { sent: false, reason: 'expo_go' };
  }
  if (!perm.granted) {
    return { sent: false, reason: 'no_permission' };
  }
  const body = await buildDailyBody(db);
  await Notifications.scheduleNotificationAsync({
    content: {
      title: 'EXP TRAK (Test)',
      body,
      sound: true,
      data: { route: '/(tabs)/index' },
    },
    trigger:
      Platform.OS === 'android'
        ? { channelId: REMINDERS_CHANNEL_ID }
        : null,
  });
  return { sent: true, reason: 'ok' };
}

export async function getScheduledReminderDebugSummary(): Promise<ReminderDebugSummary> {
  if (isExpoGoAndroid()) {
    return { hasDaily: false, dueCount: 0, total: 0 };
  }
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  let hasDaily = false;
  let dueCount = 0;

  for (const req of scheduled) {
    if (req.identifier === DAILY_REMINDER_ID) {
      hasDaily = true;
    } else if (req.identifier.startsWith(LEND_DUE_PREFIX)) {
      dueCount += 1;
    }
  }

  return {
    hasDaily,
    dueCount,
    total: scheduled.length,
  };
}
