import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  AppButton,
  Card,
  Chip,
  ScreenContainer,
  Snackbar,
  useTheme,
} from '../../src/components';
import type { AppTheme } from '../../src/constants/theme';
import { layout, radii } from '../../src/constants/theme';
import { getAiEvalSummary, type AiEvalSummary } from '../../src/db/aiLog';
import { getSetting, setSetting, SETTING_KEYS } from '../../src/db/settings';
import {
  DEFAULT_AI_BASE_URL,
  DEFAULT_AI_MODEL,
  deleteApiKey,
  getAiConfig,
  getApiKey,
  setAiConfig,
  setApiKey,
  testAiConnection,
} from '../../src/services/ai';
import {
  exportBackupJson,
  exportExpensesCsv,
  pickAndParseBackupJson,
  restoreBackupJson,
  type BackupTableCounts,
} from '../../src/services/backup';
import {
  DEFAULT_REMINDER_TIME,
  getPermissionStatus,
  getScheduledReminderDebugSummary,
  parseReminderTime,
  refreshReminders,
  requestNotificationPermission,
  sendTestNotification,
  type PermissionStatusResult,
  type RefreshRemindersResult,
  type ReminderDebugSummary,
} from '../../src/services/notifications';
import {
  authenticateAppLock,
  getBiometricCapabilities,
} from '../../src/services/security';
import { formatINR } from '../../src/utils/money';

const TIME_PRESETS: readonly { label: string; hour: number; minute: number }[] =
  [
    { label: '8:00 AM', hour: 8, minute: 0 },
    { label: '1:00 PM', hour: 13, minute: 0 },
    { label: '8:00 PM', hour: 20, minute: 0 },
    { label: '9:00 PM', hour: 21, minute: 0 },
    { label: '10:00 PM', hour: 22, minute: 0 },
  ];

const SNACKBAR_DURATION_MS = 2500;

type DataAction = 'export-json' | 'restore-json' | 'export-csv' | null;

type AiKeyAction = 'save' | 'clear' | null;

type AiTestTone = 'testing' | 'success' | 'error';

interface AiTestStatus {
  tone: AiTestTone;
  message: string;
}

function formatBackupCounts(counts: BackupTableCounts): string {
  return [
    `• ${counts.expenses} expenses`,
    `• ${counts.people} people`,
    `• ${counts.lends} lends`,
    `• ${counts.repayments} repayments`,
    `• ${counts.budgets} budgets`,
    `• ${counts.recurring_rules} recurring rules`,
    `• ${counts.settings} settings`,
    `• ${counts.category_corrections} category corrections`,
    `• ${counts.ai_log} AI log entries`,
  ].join('\n');
}

function confirmRestoreBackup(
  fileName: string,
  counts: BackupTableCounts
): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: boolean) => {
      if (!settled) {
        settled = true;
        resolve(value);
      }
    };

    Alert.alert(
      'Restore backup?',
      `Replace all local data with "${fileName}"?\n\n${formatBackupCounts(
        counts
      )}\n\nThis cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel', onPress: () => finish(false) },
        {
          text: 'Restore',
          style: 'destructive',
          onPress: () => finish(true),
        },
      ],
      { cancelable: true, onDismiss: () => finish(false) }
    );
  });
}

function toHHMM(hour: number, minute: number): string {
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

function formatTime12(hour: number, minute: number, padHour = false): string {
  const suffix = hour >= 12 ? 'PM' : 'AM';
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  const hourText = padHour
    ? String(hour12).padStart(2, '0')
    : String(hour12);
  return `${hourText}:${String(minute).padStart(2, '0')} ${suffix}`;
}

function StepperButton({
  label,
  accessibilityLabel,
  onPress,
}: {
  label: string;
  accessibilityLabel: string;
  onPress: () => void;
}) {
  const { theme } = useTheme();

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [
        staticStyles.stepperButton,
        {
          backgroundColor: theme.colors.surfaceElevated,
          borderColor: theme.colors.border,
          opacity: pressed ? 0.7 : 1,
        },
      ]}
    >
      <Text style={[theme.typography.title, { color: theme.colors.textPrimary }]}>
        {label}
      </Text>
    </Pressable>
  );
}

export default function SettingsScreen() {
  const db = useSQLiteContext();
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

  const [reminderEnabled, setReminderEnabled] = useState(false);
  const [savedTime, setSavedTime] = useState(DEFAULT_REMINDER_TIME);
  const [hour, setHour] = useState(21);
  const [minute, setMinute] = useState(0);

  const [permission, setPermission] = useState<PermissionStatusResult | null>(
    null
  );
  const [debug, setDebug] = useState<ReminderDebugSummary | null>(null);
  const [refreshReason, setRefreshReason] = useState<
    RefreshRemindersResult['reason'] | null
  >(null);

  const [isSaving, setIsSaving] = useState(false);
  const [isSavingTime, setIsSavingTime] = useState(false);
  const [isSendingTest, setIsSendingTest] = useState(false);
  const [appLockEnabled, setAppLockEnabled] = useState(false);
  const [isSavingAppLock, setIsSavingAppLock] = useState(false);
  const [inlineNotice, setInlineNotice] = useState<string | null>(null);
  const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null);
  const [dataAction, setDataAction] = useState<DataAction>(null);

  const [aiApiKeyInput, setAiApiKeyInput] = useState('');
  const [hasSavedApiKey, setHasSavedApiKey] = useState(false);
  const [aiBaseUrl, setAiBaseUrl] = useState(DEFAULT_AI_BASE_URL);
  const [aiModel, setAiModel] = useState(DEFAULT_AI_MODEL);
  const [aiKeyAction, setAiKeyAction] = useState<AiKeyAction>(null);
  const [isSavingAiConfig, setIsSavingAiConfig] = useState(false);
  const [isTestingAi, setIsTestingAi] = useState(false);
  const [aiTestStatus, setAiTestStatus] = useState<AiTestStatus | null>(null);
  const [aiEvalSummary, setAiEvalSummary] = useState<AiEvalSummary | null>(null);

  const toggleBusyRef = useRef(false);
  const saveTimeBusyRef = useRef(false);
  const testBusyRef = useRef(false);
  const appLockBusyRef = useRef(false);
  const aiKeyBusyRef = useRef(false);
  const aiConfigBusyRef = useRef(false);
  const aiTestBusyRef = useRef(false);

  const refreshStatus = useCallback(async () => {
    const [nextPermission, nextDebug] = await Promise.all([
      getPermissionStatus(),
      getScheduledReminderDebugSummary(),
    ]);
    setPermission(nextPermission);
    setDebug(nextDebug);
  }, []);

  const load = useCallback(async () => {
    try {
      const [enabledValue, timeValue, appLockValue] = await Promise.all([
        getSetting(db, SETTING_KEYS.REMINDER_ENABLED),
        getSetting(db, SETTING_KEYS.REMINDER_TIME),
        getSetting(db, SETTING_KEYS.APP_LOCK_ENABLED),
      ]);

      const time = timeValue ?? DEFAULT_REMINDER_TIME;
      const parsed = parseReminderTime(time);

      setReminderEnabled(enabledValue === '1');
      setSavedTime(time);
      setHour(parsed.hour);
      setMinute(parsed.minute);
      setAppLockEnabled(appLockValue === '1');

      await refreshStatus();
    } catch (err) {
      if (__DEV__) {
        console.warn('[Settings] Failed to load reminder settings', err);
      }
      setInlineNotice('Could not load reminder settings. Pull back and try again.');
    }
  }, [db, refreshStatus]);

  const refreshAiEvalSummary = useCallback(async () => {
    try {
      const summary = await getAiEvalSummary(db);
      setAiEvalSummary(summary);
    } catch (err) {
      if (__DEV__) {
        console.warn('[Settings] Failed to load AI eval stats', err);
      }
    }
  }, [db]);

  const loadAiState = useCallback(async () => {
    try {
      const [config, storedKey] = await Promise.all([
        getAiConfig(db),
        getApiKey(),
      ]);
      setAiBaseUrl(config.baseUrl);
      setAiModel(config.model);
      setHasSavedApiKey(storedKey !== null);
      await refreshAiEvalSummary();
    } catch (err) {
      if (__DEV__) {
        console.warn('[Settings] Failed to load AI settings', err);
      }
    }
  }, [db, refreshAiEvalSummary]);

  useFocusEffect(
    useCallback(() => {
      void load();
      void loadAiState();
    }, [load, loadAiState])
  );

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void load();
        void loadAiState();
      }
    });
    return () => subscription.remove();
  }, [load, loadAiState]);

  const handleDismissSnackbar = useCallback(() => {
    setSnackbarMessage(null);
  }, []);

  const handleExportJson = useCallback(async () => {
    if (dataAction !== null) {
      return;
    }
    setDataAction('export-json');
    try {
      const result = await exportBackupJson(db);
      setSnackbarMessage(
        result.shared
          ? `Backup exported: ${result.fileName}`
          : `Backup saved to cache: ${result.fileName}`
      );
    } catch (err) {
      setSnackbarMessage(
        err instanceof Error ? err.message : 'Could not export backup.'
      );
    } finally {
      setDataAction(null);
    }
  }, [dataAction, db]);

  const handleRestoreJson = useCallback(async () => {
    if (dataAction !== null) {
      return;
    }
    setDataAction('restore-json');
    try {
      const picked = await pickAndParseBackupJson();
      if (!picked) {
        return;
      }

      const confirmed = await confirmRestoreBackup(
        picked.fileName,
        picked.counts
      );
      if (!confirmed) {
        return;
      }

      await restoreBackupJson(db, picked.payload);
      await load();
      await loadAiState();
      setSnackbarMessage(`Backup restored: ${picked.fileName}`);
    } catch (err) {
      setSnackbarMessage(
        err instanceof Error ? err.message : 'Could not restore backup.'
      );
    } finally {
      setDataAction(null);
    }
  }, [dataAction, db, load, loadAiState]);

  const handleExportCsv = useCallback(async () => {
    if (dataAction !== null) {
      return;
    }
    setDataAction('export-csv');
    try {
      const result = await exportExpensesCsv(db);
      setSnackbarMessage(
        result.shared
          ? `CSV exported: ${result.fileName}`
          : `CSV saved to cache: ${result.fileName}`
      );
    } catch (err) {
      setSnackbarMessage(
        err instanceof Error ? err.message : 'Could not export CSV.'
      );
    } finally {
      setDataAction(null);
    }
  }, [dataAction, db]);

  const handleToggle = useCallback(
    async (next: boolean) => {
      if (toggleBusyRef.current) {
        return;
      }
      toggleBusyRef.current = true;
      setIsSaving(true);
      setInlineNotice(null);

      try {
        if (next) {
          const perm = await requestNotificationPermission();
          setPermission(perm);

          if (perm.status === 'expo_go') {
            const result = await refreshReminders(db);
            setRefreshReason(result.reason);
            setReminderEnabled(false);
            setSnackbarMessage('Verify reminders in the installed APK');
          } else if (!perm.granted) {
            await setSetting(db, SETTING_KEYS.REMINDER_ENABLED, '0');
            setReminderEnabled(false);
            await refreshReminders(db);
            setInlineNotice(
              'Notifications are blocked for EXP TRAK. Allow them in Android Settings, then turn reminders on again.'
            );
          } else {
            await setSetting(db, SETTING_KEYS.REMINDER_ENABLED, '1');
            setReminderEnabled(true);
            const result = await refreshReminders(db);
            setRefreshReason(result.reason);
            setSnackbarMessage(
              result.reason === 'expo_go'
                ? 'Verify reminders in the installed APK'
                : 'Reminders enabled'
            );
          }
        } else {
          await setSetting(db, SETTING_KEYS.REMINDER_ENABLED, '0');
          setReminderEnabled(false);
          const result = await refreshReminders(db);
          setRefreshReason(result.reason);
          setSnackbarMessage('Reminders turned off');
        }

        await refreshStatus();
      } catch (err) {
        setInlineNotice(
          err instanceof Error
            ? err.message
            : 'Could not update reminders. Please try again.'
        );
        await load();
      } finally {
        toggleBusyRef.current = false;
        setIsSaving(false);
      }
    },
    [db, load, refreshStatus]
  );

  const handleToggleAppLock = useCallback(
    async (next: boolean) => {
      if (appLockBusyRef.current) {
        return;
      }
      appLockBusyRef.current = true;
      setIsSavingAppLock(true);

      try {
        if (next) {
          const capabilities = await getBiometricCapabilities();
          if (!capabilities.available) {
            setAppLockEnabled(false);
            setSnackbarMessage(
              capabilities.hasHardware
                ? 'Set up fingerprint or face unlock in device settings first.'
                : 'Biometric authentication is not available on this device.'
            );
            return;
          }

          const result = await authenticateAppLock('Confirm app lock');
          if (!result.success) {
            setAppLockEnabled(false);
            setSnackbarMessage(
              result.error === 'user_cancel'
                ? 'App lock was not enabled'
                : 'Authentication failed. App lock was not enabled.'
            );
            return;
          }

          await setSetting(db, SETTING_KEYS.APP_LOCK_ENABLED, '1');
          setAppLockEnabled(true);
          setSnackbarMessage('App lock enabled');
        } else {
          await setSetting(db, SETTING_KEYS.APP_LOCK_ENABLED, '0');
          setAppLockEnabled(false);
          setSnackbarMessage('App lock disabled');
        }
      } catch (err) {
        setSnackbarMessage(
          err instanceof Error
            ? err.message
            : 'Could not update app lock. Please try again.'
        );
        try {
          const value = await getSetting(db, SETTING_KEYS.APP_LOCK_ENABLED);
          setAppLockEnabled(value === '1');
        } catch {
          // Keep the last known state if re-reading the setting also fails.
        }
      } finally {
        appLockBusyRef.current = false;
        setIsSavingAppLock(false);
      }
    },
    [db]
  );

  const handleSaveApiKey = useCallback(async () => {
    if (aiKeyBusyRef.current) {
      return;
    }
    const key = aiApiKeyInput.trim();
    if (!key) {
      setSnackbarMessage('Enter an API key first');
      return;
    }

    aiKeyBusyRef.current = true;
    setAiKeyAction('save');
    try {
      await setApiKey(key);
      setAiApiKeyInput('');
      setHasSavedApiKey(true);
      setAiTestStatus(null);
      setSnackbarMessage('API key saved securely');
    } catch (err) {
      setSnackbarMessage(
        err instanceof Error ? err.message : 'Could not save API key.'
      );
    } finally {
      aiKeyBusyRef.current = false;
      setAiKeyAction(null);
    }
  }, [aiApiKeyInput]);

  const handleClearApiKey = useCallback(async () => {
    if (aiKeyBusyRef.current) {
      return;
    }

    aiKeyBusyRef.current = true;
    setAiKeyAction('clear');
    try {
      await deleteApiKey();
      setAiApiKeyInput('');
      setHasSavedApiKey(false);
      setAiTestStatus(null);
      setSnackbarMessage('API key cleared');
    } catch (err) {
      setSnackbarMessage(
        err instanceof Error ? err.message : 'Could not clear API key.'
      );
    } finally {
      aiKeyBusyRef.current = false;
      setAiKeyAction(null);
    }
  }, []);

  const handleSaveAiConfig = useCallback(async () => {
    if (aiConfigBusyRef.current) {
      return;
    }

    aiConfigBusyRef.current = true;
    setIsSavingAiConfig(true);
    try {
      const saved = await setAiConfig(db, {
        baseUrl: aiBaseUrl,
        model: aiModel,
      });
      setAiBaseUrl(saved.baseUrl);
      setAiModel(saved.model);
      setAiTestStatus(null);
      setSnackbarMessage('AI settings saved');
    } catch (err) {
      setSnackbarMessage(
        err instanceof Error ? err.message : 'Could not save AI settings.'
      );
    } finally {
      aiConfigBusyRef.current = false;
      setIsSavingAiConfig(false);
    }
  }, [aiBaseUrl, aiModel, db]);

  const handleTestAiConnection = useCallback(async () => {
    if (aiTestBusyRef.current || aiConfigBusyRef.current) {
      return;
    }

    aiTestBusyRef.current = true;
    setIsTestingAi(true);
    setAiTestStatus({ tone: 'testing', message: 'Testing AI connection…' });

    try {
      const saved = await setAiConfig(db, {
        baseUrl: aiBaseUrl,
        model: aiModel,
      });
      setAiBaseUrl(saved.baseUrl);
      setAiModel(saved.model);

      const result = await testAiConnection(db);
      await refreshAiEvalSummary();

      if (result.ok) {
        const parsed = result.parsed;
        const detailParts = [
          parsed.category,
          formatINR(parsed.amountPaise),
          parsed.paymentMode ? parsed.paymentMode.toUpperCase() : null,
        ].filter((part): part is string => part !== null);
        setAiTestStatus({
          tone: 'success',
          message: `Connected in ${result.latencyMs} ms · ${detailParts.join(' · ')}`,
        });
        setSnackbarMessage(`AI connection OK (${result.latencyMs} ms)`);
      } else {
        setAiTestStatus({ tone: 'error', message: result.error });
        setSnackbarMessage('AI connection test failed');
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Could not test AI connection.';
      setAiTestStatus({ tone: 'error', message });
      setSnackbarMessage(message);
    } finally {
      aiTestBusyRef.current = false;
      setIsTestingAi(false);
    }
  }, [aiBaseUrl, aiModel, db, refreshAiEvalSummary]);

  const draftTime = toHHMM(hour, minute);
  const isTimeDirty = draftTime !== savedTime;

  const savedParsed = useMemo(() => parseReminderTime(savedTime), [savedTime]);

  const handleSaveTime = useCallback(async () => {
    if (saveTimeBusyRef.current || draftTime === savedTime) {
      return;
    }
    saveTimeBusyRef.current = true;
    setIsSavingTime(true);
    setInlineNotice(null);

    try {
      await setSetting(db, SETTING_KEYS.REMINDER_TIME, draftTime);
      setSavedTime(draftTime);

      if (reminderEnabled) {
        const result = await refreshReminders(db);
        setRefreshReason(result.reason);
      }
      await refreshStatus();
      setSnackbarMessage('Reminder time updated');
    } catch (err) {
      setInlineNotice(
        err instanceof Error
          ? err.message
          : 'Could not save the reminder time.'
      );
    } finally {
      saveTimeBusyRef.current = false;
      setIsSavingTime(false);
    }
  }, [db, draftTime, reminderEnabled, refreshStatus, savedTime]);

  const handleSendTest = useCallback(async () => {
    if (testBusyRef.current) {
      return;
    }
    testBusyRef.current = true;
    setIsSendingTest(true);
    setInlineNotice(null);

    try {
      const result = await sendTestNotification(db);
      if (result.sent) {
        setSnackbarMessage('Test notification sent');
      } else if (result.reason === 'expo_go') {
        setRefreshReason('expo_go');
        setSnackbarMessage('Verify test notifications in the installed APK');
      } else {
        setInlineNotice(
          'Notification permission denied. Enable notifications in Android Settings.'
        );
      }
      await refreshStatus();
    } catch (err) {
      setInlineNotice(
        err instanceof Error
          ? err.message
          : 'Could not send a test notification.'
      );
      await refreshStatus();
    } finally {
      testBusyRef.current = false;
      setIsSendingTest(false);
    }
  }, [db, refreshStatus]);

  const handleOpenAppSettings = useCallback(() => {
    void Linking.openSettings();
  }, []);

  const adjustHour = useCallback((delta: number) => {
    setHour((prev) => (prev + delta + 24) % 24);
  }, []);

  const adjustMinute = useCallback((delta: number) => {
    setMinute((prevMinute) => {
      const total = prevMinute + delta;
      const nextMinute = ((total % 60) + 60) % 60;
      if (total >= 60 || total < 0) {
        setHour((prevHour) => (prevHour + Math.floor(total / 60) + 24) % 24);
      }
      return nextMinute;
    });
  }, []);

  const isExpoGo =
    permission?.status === 'expo_go' || refreshReason === 'expo_go';
  const effectiveReminderEnabled = isExpoGo ? false : reminderEnabled;

  const permissionLabel = isExpoGo
    ? 'Expo Go'
    : !permission
      ? 'Not set'
      : permission.granted
        ? 'Allowed'
        : permission.status === 'undetermined'
          ? 'Not set'
          : 'Blocked';

  const permissionColor = isExpoGo
    ? theme.colors.info
    : permissionLabel === 'Allowed'
      ? theme.colors.income
      : permissionLabel === 'Blocked'
        ? theme.colors.danger
        : theme.colors.textSecondary;

  const scheduledSummary = useMemo(() => {
    if (isExpoGo) {
      return 'Verify in the installed APK';
    }
    if (!debug) {
      return 'Checking scheduled reminders…';
    }
    if (debug.total === 0) {
      return 'No reminders scheduled';
    }

    const parts: string[] = [];
    if (debug.hasDaily) {
      parts.push('1 daily reminder');
    }
    if (debug.dueCount > 0) {
      parts.push(
        `${debug.dueCount} due-date reminder${debug.dueCount === 1 ? '' : 's'}`
      );
    }
    if (parts.length === 0) {
      parts.push(
        `${debug.total} notification${debug.total === 1 ? '' : 's'}`
      );
    }
    return `${parts.join(' + ')} scheduled`;
  }, [debug, isExpoGo]);

  const reminderSubtitle = `${formatTime12(
    savedParsed.hour,
    savedParsed.minute
  )} daily + 9:00 AM lend due dates`;

  const permissionWarning =
    !isExpoGo && reminderEnabled && permission && !permission.granted
      ? 'Notifications are blocked for EXP TRAK. Allow them in Android Settings to receive reminders.'
      : null;
  const noticeMessage = inlineNotice ?? permissionWarning;

  const canClearApiKey = hasSavedApiKey || aiApiKeyInput.length > 0;
  const aiKeyBusy = aiKeyAction !== null;
  const aiTestColor =
    aiTestStatus?.tone === 'success'
      ? theme.colors.income
      : aiTestStatus?.tone === 'error'
        ? theme.colors.danger
        : theme.colors.info;
  const aiStats = [
    { label: 'Total', value: aiEvalSummary?.total ?? 0 },
    { label: 'Accepted', value: aiEvalSummary?.accepted ?? 0 },
    { label: 'Edited', value: aiEvalSummary?.edited ?? 0 },
    { label: 'Errors', value: aiEvalSummary?.errorCount ?? 0 },
    { label: 'Avg ms', value: aiEvalSummary?.avgLatencyMs ?? 0 },
  ];

  return (
    <ScreenContainer
      padded={false}
      edges={['left', 'right']}
      keyboardAware
    >
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        <Card style={styles.card}>
          <Text style={styles.cardTitle}>Daily &amp; Due-Date Reminders</Text>

          <View style={styles.toggleRow}>
            <View style={styles.toggleTextCol}>
              <Text style={styles.rowTitle}>Reminders</Text>
              <Text style={styles.rowSubtitle}>{reminderSubtitle}</Text>
            </View>
            <View style={styles.switchWrap}>
              <Switch
                value={effectiveReminderEnabled}
                onValueChange={handleToggle}
                disabled={isSaving}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                trackColor={{
                  false: theme.colors.surfaceElevated,
                  true: theme.colors.accent,
                }}
                thumbColor={
                  effectiveReminderEnabled
                    ? theme.colors.onAccent
                    : theme.colors.textSecondary
                }
                ios_backgroundColor={theme.colors.surfaceElevated}
                accessibilityLabel="Reminders"
              />
            </View>
          </View>

          <View style={styles.divider} />

          <View style={styles.statusRow}>
            <View
              style={[
                styles.permissionBadge,
                {
                  backgroundColor: theme.colors.surfaceElevated,
                  borderColor: permissionColor,
                },
              ]}
            >
              <Text
                style={[theme.typography.badge, { color: permissionColor }]}
              >
                {permissionLabel}
              </Text>
            </View>
            <Text style={styles.statusText}>{scheduledSummary}</Text>
          </View>

          {isExpoGo ? (
            <View style={styles.helperBox}>
              <Text style={styles.helperText}>
                Expo Go can't create Android notification channels. Notification
                channels and background reminders should be verified in the
                installed APK.
              </Text>
            </View>
          ) : null}

          <Text style={styles.sectionLabel}>Reminder time</Text>
          <Text style={styles.timeDisplay}>
            {formatTime12(hour, minute, true)}
          </Text>
          <Text style={styles.timeHint}>
            Tap a preset or fine-tune below, then Save Time.
          </Text>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.presetScroll}
            keyboardShouldPersistTaps="handled"
          >
            {TIME_PRESETS.map((preset) => (
              <Chip
                key={preset.label}
                label={preset.label}
                active={hour === preset.hour && minute === preset.minute}
                onPress={() => {
                  setHour(preset.hour);
                  setMinute(preset.minute);
                }}
              />
            ))}
          </ScrollView>

          <View style={styles.stepperBlock}>
            <View style={styles.stepperRow}>
              <Text style={styles.stepperLabel}>Hour</Text>
              <View style={styles.stepperControls}>
                <StepperButton
                  label="−"
                  accessibilityLabel="Decrease hour"
                  onPress={() => adjustHour(-1)}
                />
                <Text style={styles.stepperValue}>
                  {String(hour).padStart(2, '0')}
                </Text>
                <StepperButton
                  label="+"
                  accessibilityLabel="Increase hour"
                  onPress={() => adjustHour(1)}
                />
              </View>
            </View>

            <View style={styles.stepperRow}>
              <Text style={styles.stepperLabel}>Minute</Text>
              <View style={styles.stepperControls}>
                <StepperButton
                  label="−"
                  accessibilityLabel="Decrease minute"
                  onPress={() => adjustMinute(-1)}
                />
                <Text style={styles.stepperValue}>
                  {String(minute).padStart(2, '0')}
                </Text>
                <StepperButton
                  label="+"
                  accessibilityLabel="Increase minute"
                  onPress={() => adjustMinute(1)}
                />
              </View>
            </View>
          </View>

          <AppButton
            label="Save Time"
            onPress={handleSaveTime}
            disabled={!isTimeDirty}
            loading={isSavingTime}
            style={styles.fullWidthButton}
          />

          {noticeMessage ? (
            <View style={styles.noticeBox}>
              <Text style={styles.noticeText}>{noticeMessage}</Text>
              {permission && !permission.granted ? (
                <AppButton
                  label="Open App Settings"
                  variant="secondary"
                  onPress={handleOpenAppSettings}
                  style={styles.noticeButton}
                />
              ) : null}
            </View>
          ) : null}

          <AppButton
            label="Send test notification"
            variant="secondary"
            onPress={handleSendTest}
            loading={isSendingTest}
            style={styles.fullWidthButton}
          />
          <Text style={styles.testHint}>
            {isExpoGo
              ? 'Test notifications should be verified in the installed APK.'
              : 'Fires a notification right away with the live reminder text.'}
          </Text>
        </Card>

        <Card style={styles.card}>
          <Text style={styles.cardTitle}>Battery reliability</Text>
          <Text style={styles.batteryIntro}>
            Android may silently stop reminders. Check these once:
          </Text>

          <View style={styles.bulletRow}>
            <Text style={styles.bullet}>•</Text>
            <Text style={styles.bulletText}>
              Allow background battery usage: Settings → Apps → EXP TRAK → App
              battery usage → Unrestricted (tap the label, not just the toggle).
            </Text>
          </View>
          <View style={styles.bulletRow}>
            <Text style={styles.bullet}>•</Text>
            <Text style={styles.bulletText}>
              Android pauses scheduled alerts if you Force stop the app. Reopen
              EXP TRAK to restore them.
            </Text>
          </View>
          <View style={styles.bulletRow}>
            <Text style={styles.bullet}>•</Text>
            <Text style={styles.bulletText}>
              Reminders use best-effort timing (no invasive alarm permission),
              so delivery can drift by a few minutes in Doze mode.
            </Text>
          </View>

          <AppButton
            label="Open Android App Settings"
            variant="secondary"
            onPress={handleOpenAppSettings}
            style={styles.fullWidthButton}
          />
        </Card>

        <Card style={styles.card}>
          <Pressable
            onPress={() => router.push('/recurring')}
            accessibilityRole="button"
            accessibilityLabel="Recurring rules"
            accessibilityHint="Opens recurring expense and income rules"
            style={({ pressed }) => [
              styles.linkRow,
              { opacity: pressed ? 0.7 : 1 },
            ]}
          >
            <View style={styles.linkTextCol}>
              <Text style={styles.rowTitle}>Recurring rules</Text>
              <Text style={styles.rowSubtitle}>
                Monthly expense and income templates
              </Text>
            </View>
            <Text style={styles.chevron}>›</Text>
          </Pressable>
        </Card>

        <Card style={styles.card}>
          <Text style={styles.cardTitle}>Security</Text>
          <View style={styles.toggleRow}>
            <View style={styles.toggleTextCol}>
              <Text style={styles.rowTitle}>App Lock</Text>
              <Text style={styles.rowSubtitle}>
                Require biometric or device PIN unlock on launch and after 30
                seconds in the background.
              </Text>
            </View>
            <View style={styles.switchWrap}>
              <Switch
                value={appLockEnabled}
                onValueChange={handleToggleAppLock}
                disabled={isSavingAppLock}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                trackColor={{
                  false: theme.colors.surfaceElevated,
                  true: theme.colors.accent,
                }}
                thumbColor={
                  appLockEnabled
                    ? theme.colors.onAccent
                    : theme.colors.textSecondary
                }
                ios_backgroundColor={theme.colors.surfaceElevated}
                accessibilityLabel="App lock"
              />
            </View>
          </View>
          <Text style={styles.securityHint}>
            Turning this on asks for authentication once to confirm it works.
          </Text>
        </Card>

        <Card style={styles.card}>
          <Text style={styles.cardTitle}>AI Assistant</Text>
          <Text style={styles.dataHint}>
            Connect any OpenAI-compatible chat completions provider. The API
            key is stored only in encrypted device secure storage.
          </Text>

          <Text style={styles.inputLabel}>API key</Text>
          <TextInput
            value={aiApiKeyInput}
            onChangeText={setAiApiKeyInput}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            editable={!aiKeyBusy}
            placeholder={
              hasSavedApiKey
                ? 'Saved securely — enter a new key to replace'
                : 'Paste API key'
            }
            placeholderTextColor={theme.colors.textSecondary}
            accessibilityLabel="AI API key"
            style={styles.textInput}
          />
          <Text
            style={[
              styles.keyStatusText,
              {
                color: hasSavedApiKey
                  ? theme.colors.income
                  : theme.colors.textSecondary,
              },
            ]}
          >
            {hasSavedApiKey
              ? 'API key saved securely on this device'
              : 'No API key saved'}
          </Text>
          <View style={styles.buttonRow}>
            <AppButton
              label="Save Key"
              onPress={handleSaveApiKey}
              loading={aiKeyAction === 'save'}
              disabled={
                aiKeyBusy ||
                (aiKeyAction === null && aiApiKeyInput.trim().length === 0)
              }
              style={styles.rowButton}
            />
            <AppButton
              label="Clear Key"
              variant="secondary"
              onPress={handleClearApiKey}
              loading={aiKeyAction === 'clear'}
              disabled={aiKeyBusy || (aiKeyAction === null && !canClearApiKey)}
              style={styles.rowButton}
            />
          </View>

          <Text style={styles.inputLabel}>Base URL</Text>
          <TextInput
            value={aiBaseUrl}
            onChangeText={setAiBaseUrl}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            editable={!isSavingAiConfig && !isTestingAi}
            placeholder={DEFAULT_AI_BASE_URL}
            placeholderTextColor={theme.colors.textSecondary}
            accessibilityLabel="AI base URL"
            style={styles.textInput}
          />

          <Text style={styles.inputLabel}>Model name</Text>
          <TextInput
            value={aiModel}
            onChangeText={setAiModel}
            autoCapitalize="none"
            autoCorrect={false}
            editable={!isSavingAiConfig && !isTestingAi}
            placeholder={DEFAULT_AI_MODEL}
            placeholderTextColor={theme.colors.textSecondary}
            accessibilityLabel="AI model name"
            style={styles.textInput}
          />
          <Text style={styles.aiHint}>
            The chat completions path is appended automatically. Works with
            OpenAI, OpenRouter, Groq, Gemini OpenAI-compatible endpoints, and
            others.
          </Text>

          <AppButton
            label="Save AI Settings"
            variant="secondary"
            onPress={handleSaveAiConfig}
            loading={isSavingAiConfig}
            disabled={isSavingAiConfig || isTestingAi}
            style={styles.fullWidthButton}
          />
          <AppButton
            label="Test AI Connection"
            onPress={handleTestAiConnection}
            loading={isTestingAi}
            disabled={isTestingAi || isSavingAiConfig}
            style={styles.fullWidthButton}
          />

          {aiTestStatus ? (
            <View
              style={[
                styles.aiStatusBox,
                {
                  backgroundColor: theme.colors.surfaceElevated,
                  borderColor: aiTestColor,
                },
              ]}
            >
              <Text style={[styles.aiStatusText, { color: aiTestColor }]}>
                {aiTestStatus.message}
              </Text>
            </View>
          ) : null}

          <Text style={styles.aiStatsTitle}>AI log stats</Text>
          <View style={styles.aiStatsRow}>
            {aiStats.map((stat) => (
              <View
                key={stat.label}
                style={[
                  styles.aiStat,
                  {
                    backgroundColor: theme.colors.surfaceElevated,
                    borderColor: theme.colors.border,
                  },
                ]}
                accessibilityLabel={`${stat.label}: ${stat.value}`}
              >
                <Text style={styles.aiStatValue}>{stat.value}</Text>
                <Text style={styles.aiStatLabel}>{stat.label}</Text>
              </View>
            ))}
          </View>
        </Card>

        <Card style={styles.card}>
          <Text style={styles.cardTitle}>Data &amp; Backup</Text>
          <Text style={styles.dataHint}>
            JSON backups include all app data and can be restored on this
            device. CSV exports expenses only, with amounts in rupees.
          </Text>
          <AppButton
            label="Export JSON Backup"
            onPress={handleExportJson}
            loading={dataAction === 'export-json'}
            disabled={dataAction !== null}
            style={styles.fullWidthButton}
          />
          <AppButton
            label="Restore JSON Backup"
            variant="secondary"
            onPress={handleRestoreJson}
            loading={dataAction === 'restore-json'}
            disabled={dataAction !== null}
            style={styles.fullWidthButton}
          />
          <AppButton
            label="Export Expenses CSV"
            variant="secondary"
            onPress={handleExportCsv}
            loading={dataAction === 'export-csv'}
            disabled={dataAction !== null}
            style={styles.fullWidthButton}
          />
        </Card>

        <Text style={styles.footerNote}>
          API keys stay in encrypted device storage.
        </Text>
      </ScrollView>

      <Snackbar
        visible={snackbarMessage !== null}
        message={snackbarMessage ?? ''}
        onDismiss={handleDismissSnackbar}
        durationMs={SNACKBAR_DURATION_MS}
      />
    </ScreenContainer>
  );
}

function createStyles(theme: AppTheme) {
  const { colors, spacing, radii, typography, layout } = theme;

  return StyleSheet.create({
    scroll: {
      flex: 1,
    },
    scrollContent: {
      paddingHorizontal: layout.screenPadding,
      paddingTop: spacing.lg,
      paddingBottom: layout.bottomListPadding,
    },
    card: {
      marginBottom: spacing.lg,
    },
    cardTitle: {
      ...typography.section,
      color: colors.textPrimary,
      marginBottom: spacing.md,
    },
    toggleRow: {
      minHeight: layout.minTouchTarget,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
    },
    toggleTextCol: {
      flex: 1,
    },
    rowTitle: {
      ...typography.body,
      fontWeight: '600',
      color: colors.textPrimary,
    },
    rowSubtitle: {
      ...typography.meta,
      color: colors.textSecondary,
      marginTop: 2,
    },
    switchWrap: {
      minWidth: layout.minTouchTarget,
      minHeight: layout.minTouchTarget,
      alignItems: 'center',
      justifyContent: 'center',
    },
    divider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: colors.border,
      marginVertical: spacing.md,
    },
    statusRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    permissionBadge: {
      minHeight: 28,
      paddingHorizontal: spacing.sm,
      borderRadius: radii.pill,
      borderWidth: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    statusText: {
      ...typography.meta,
      color: colors.textSecondary,
      flex: 1,
    },
    helperBox: {
      marginTop: spacing.md,
      padding: spacing.md,
      borderRadius: radii.control,
      borderWidth: 1,
      borderColor: colors.info,
      backgroundColor: colors.surfaceElevated,
    },
    helperText: {
      ...typography.meta,
      color: colors.info,
    },
    sectionLabel: {
      ...typography.badge,
      color: colors.textSecondary,
      marginTop: spacing.lg,
      marginBottom: spacing.xs,
    },
    timeDisplay: {
      ...typography.hero,
      color: colors.textPrimary,
    },
    timeHint: {
      ...typography.meta,
      color: colors.textSecondary,
      marginTop: 2,
    },
    presetScroll: {
      gap: spacing.sm,
      paddingTop: spacing.md,
      paddingBottom: spacing.sm,
    },
    stepperBlock: {
      marginTop: spacing.sm,
      gap: spacing.xs,
    },
    stepperRow: {
      minHeight: layout.minTouchTarget,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    stepperLabel: {
      ...typography.badge,
      color: colors.textSecondary,
    },
    stepperControls: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
    },
    stepperValue: {
      ...typography.section,
      ...typography.numeric,
      color: colors.textPrimary,
      minWidth: 32,
      textAlign: 'center',
    },
    fullWidthButton: {
      marginTop: spacing.md,
    },
    noticeBox: {
      marginTop: spacing.md,
      padding: spacing.md,
      borderRadius: radii.control,
      borderWidth: 1,
      borderColor: colors.danger,
      backgroundColor: colors.surfaceElevated,
    },
    noticeText: {
      ...typography.meta,
      color: colors.danger,
    },
    noticeButton: {
      marginTop: spacing.sm,
    },
    testHint: {
      ...typography.meta,
      color: colors.textSecondary,
      marginTop: spacing.sm,
    },
    batteryIntro: {
      ...typography.meta,
      color: colors.textSecondary,
      marginBottom: spacing.sm,
    },
    bulletRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
      marginBottom: spacing.sm,
    },
    bullet: {
      ...typography.body,
      color: colors.accent,
      lineHeight: 20,
    },
    bulletText: {
      ...typography.meta,
      color: colors.textPrimary,
      flex: 1,
      lineHeight: 20,
    },
    linkRow: {
      minHeight: layout.minTouchTarget,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
    },
    linkTextCol: {
      flex: 1,
    },
    chevron: {
      ...typography.title,
      color: colors.textSecondary,
    },
    dataHint: {
      ...typography.meta,
      color: colors.textSecondary,
      marginBottom: spacing.sm,
    },
    securityHint: {
      ...typography.meta,
      color: colors.textSecondary,
      marginTop: spacing.sm,
    },
    inputLabel: {
      ...typography.badge,
      color: colors.textSecondary,
      marginTop: spacing.md,
      marginBottom: spacing.xs,
    },
    textInput: {
      ...typography.body,
      minHeight: layout.minTouchTarget,
      borderRadius: radii.control,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceElevated,
      color: colors.textPrimary,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      textAlignVertical: 'center',
    },
    keyStatusText: {
      ...typography.meta,
      marginTop: spacing.xs,
    },
    buttonRow: {
      flexDirection: 'row',
      gap: spacing.sm,
      marginTop: spacing.md,
    },
    rowButton: {
      flex: 1,
    },
    aiHint: {
      ...typography.meta,
      color: colors.textSecondary,
      marginTop: spacing.sm,
    },
    aiStatusBox: {
      marginTop: spacing.md,
      padding: spacing.md,
      borderRadius: radii.control,
      borderWidth: 1,
    },
    aiStatusText: {
      ...typography.meta,
    },
    aiStatsTitle: {
      ...typography.badge,
      color: colors.textSecondary,
      marginTop: spacing.lg,
      marginBottom: spacing.xs,
    },
    aiStatsRow: {
      flexDirection: 'row',
      gap: spacing.xs,
    },
    aiStat: {
      flex: 1,
      minHeight: layout.minTouchTarget,
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: spacing.xs,
      borderRadius: radii.control,
      borderWidth: StyleSheet.hairlineWidth,
    },
    aiStatValue: {
      ...typography.section,
      ...typography.numeric,
      color: colors.textPrimary,
    },
    aiStatLabel: {
      ...typography.badge,
      color: colors.textSecondary,
      textAlign: 'center',
    },
    footerNote: {
      ...typography.meta,
      color: colors.textSecondary,
      textAlign: 'center',
    },
  });
}

const staticStyles = StyleSheet.create({
  stepperButton: {
    width: layout.minTouchTarget,
    height: layout.minTouchTarget,
    borderRadius: radii.control,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
