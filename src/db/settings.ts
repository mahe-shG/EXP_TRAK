import type { SQLiteDatabase } from 'expo-sqlite';

export type SettingKey =
  | 'theme_mode'
  | 'privacy_mask'
  | 'reminder_enabled'
  | 'reminder_time'
  | 'app_lock_enabled'
  | 'ai_endpoint'
  | 'ai_model'
  | 'last_backup_at';

export const SETTING_KEYS = {
  THEME_MODE: 'theme_mode',
  PRIVACY_MASK: 'privacy_mask',
  REMINDER_ENABLED: 'reminder_enabled',
  REMINDER_TIME: 'reminder_time',
  APP_LOCK_ENABLED: 'app_lock_enabled',
  AI_ENDPOINT: 'ai_endpoint',
  AI_MODEL: 'ai_model',
  LAST_BACKUP_AT: 'last_backup_at',
} as const satisfies Record<string, SettingKey>;

export async function getSetting(
  db: SQLiteDatabase,
  key: SettingKey
): Promise<string | null> {
  const row = await db.getFirstAsync<{ value: string | null }>(
    'SELECT value FROM settings WHERE key = ?;',
    [key]
  );
  return row?.value ?? null;
}

export async function setSetting(
  db: SQLiteDatabase,
  key: SettingKey,
  value: string
): Promise<void> {
  await db.runAsync(
    `INSERT INTO settings (key, value)
     VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value;`,
    [key, value]
  );
}

export async function deleteSetting(
  db: SQLiteDatabase,
  key: SettingKey
): Promise<void> {
  await db.runAsync('DELETE FROM settings WHERE key = ?;', [key]);
}
