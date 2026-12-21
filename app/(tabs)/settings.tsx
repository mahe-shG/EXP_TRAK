import { differenceInCalendarDays } from 'date-fns';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import {
  Bell,
  ChevronDown,
  ChevronRight,
  Database,
  Minus,
  Plus,
  Repeat,
  Shield,
  Sparkles,
  type LucideIcon,
} from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AppButton,
  Chip,
  GlassSegmentedControl,
  ScreenContainer,
  Snackbar,
  useAppTheme,
} from '../../src/components';
import type { AppTheme, ThemeMode } from '../../src/constants/theme';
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

const THEME_OPTIONS: readonly { key: ThemeMode; label: string }[] = [
  { key: 'dark', label: 'Dark' },
  { key: 'light', label: 'Light' },
  { key: 'system', label: 'System' },
];

const TIME_PRESETS: readonly { label: string; hour: number; minute: number }[] =
  [
    { label: '8 AM', hour: 8, minute: 0 },
    { label: '1 PM', hour: 13, minute: 0 },
    { label: '8 PM', hour: 20, minute: 0 },
    { label: '9 PM', hour: 21, minute: 0 },
    { label: '10 PM', hour: 22, minute: 0 },
  ];

const SNACKBAR_DURATION_MS = 2500;

type DataAction = 'export-json' | 'restore-json' | 'export-csv' | null;
type AiKeyAction = 'save' | 'clear' | null;
type AiTestTone = 'testing' | 'success' | 'error';

interface AiTestStatus {
  tone: AiTestTone;
  message: string;
}

function lightHaptic(): void {
  if (Platform.OS === 'web') {
    return;
  }
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {
    // Ignore on devices without haptics.
  });
}

function MonoIcon({ Icon }: { Icon: LucideIcon }) {
  const { theme } = useAppTheme();
  return (
    <View
      style={[
        staticStyles.iconChip,
        {
          backgroundColor: theme.colors.surfaceElevated,
          borderColor: theme.colors.border,
        },
      ]}
    >
      <Icon size={17} color={theme.colors.textPrimary} strokeWidth={1.75} />
    </View>
  );
}

function formatLastBackupLabel(iso: string | null): {
  text: string;
  isStale: boolean;
} {
  if (!iso) {
    return { text: 'Last backup: Never', isStale: true };
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return { text: 'Last backup: Never', isStale: true };
  }
  const days = Math.max(0, differenceInCalendarDays(new Date(), date));
  if (days === 0) {
    return { text: 'Last backup: Today', isStale: false };
  }
  if (days === 1) {
    return { text: 'Last backup: Yesterday', isStale: false };
  }
  return {
    text: `Last backup: ${days} days ago`,
    isStale: days >= 14,
  };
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
        { text: 'Restore', style: 'destructive', onPress: () => finish(true) },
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
  const hourText = padHour ? String(hour12).padStart(2, '0') : String(hour12);
  return `${hourText}:${String(minute).padStart(2, '0')} ${suffix}`;
}

function StepperButton({
  kind,
  accessibilityLabel,
  onPress,
}: {
  kind: 'minus' | 'plus';
  accessibilityLabel: string;
  onPress: () => void;
}) {
  const { theme } = useAppTheme();
  const Icon = kind === 'minus' ? Minus : Plus;

  return (
    <Pressable
      onPress={() => {
        lightHaptic();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [
        staticStyles.stepperButton,
        {
          backgroundColor: theme.colors.surfaceElevated,
          borderColor: theme.colors.border,
          opacity: pressed ? 0.65 : 1,
        },
      ]}
    >
      <Icon size={17} color={theme.colors.textPrimary} strokeWidth={2} />
    </Pressable>
  );
}

export default function SettingsScreen() {
  const db = useSQLiteContext();
  const { theme, themeMode, setThemeMode } = useAppTheme();
  const insets = useSafeAreaInsets();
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
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(null);

  const [aiApiKeyInput, setAiApiKeyInput] = useState('');
  const [hasSavedApiKey, setHasSavedApiKey] = useState(false);
  const [aiBaseUrl, setAiBaseUrl] = useState(DEFAULT_AI_BASE_URL);
  const [aiModel, setAiModel] = useState(DEFAULT_AI_MODEL);
  const [aiKeyAction, setAiKeyAction] = useState<AiKeyAction>(null);
  const [isSavingAiConfig, setIsSavingAiConfig] = useState(false);
  const [isTestingAi, setIsTestingAi] = useState(false);
  const [aiTestStatus, setAiTestStatus] = useState<AiTestStatus | null>(null);
  const [aiEvalSummary, setAiEvalSummary] = useState<AiEvalSummary | null>(null);
  const [showAiAdvanced, setShowAiAdvanced] = useState(false);
  const [showAiDiagnostics, setShowAiDiagnostics] = useState(false);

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
      const [enabledValue, timeValue, appLockValue, lastBackupValue] =
        await Promise.all([
          getSetting(db, SETTING_KEYS.REMINDER_ENABLED),
          getSetting(db, SETTING_KEYS.REMINDER_TIME),
          getSetting(db, SETTING_KEYS.APP_LOCK_ENABLED),
          getSetting(db, SETTING_KEYS.LAST_BACKUP_AT),
        ]);

      const time = timeValue ?? DEFAULT_REMINDER_TIME;
      const parsed = parseReminderTime(time);

      setReminderEnabled(enabledValue === '1');
      setSavedTime(time);
      setHour(parsed.hour);
      setMinute(parsed.minute);
      setAppLockEnabled(appLockValue === '1');
      setLastBackupAt(lastBackupValue);

      await refreshStatus();
    } catch (err) {
      if (__DEV__) {
        console.warn('[Settings] Failed to load reminder settings', err);
      }
      setInlineNotice('Could not load settings.');
    }
  }, [db, refreshStatus]);

  const refreshAiEvalSummary = useCallback(async () => {
    try {
      setAiEvalSummary(await getAiEvalSummary(db));
    } catch {
      // Ignore stats error.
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
    } catch {
      // Ignore AI load error.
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

  const handleExportJson = useCallback(async () => {
    if (dataAction !== null) return;
    setDataAction('export-json');
    try {
      const result = await exportBackupJson(db);
      setLastBackupAt(await getSetting(db, SETTING_KEYS.LAST_BACKUP_AT));
      setSnackbarMessage(`Exported ${result.fileName}`);
    } catch (err) {
      setSnackbarMessage(
        err instanceof Error ? err.message : 'Export failed.'
      );
    } finally {
      setDataAction(null);
    }
  }, [dataAction, db]);

  const handleRestoreJson = useCallback(async () => {
    if (dataAction !== null) return;
    setDataAction('restore-json');
    try {
      const picked = await pickAndParseBackupJson();
      if (!picked) return;
      const confirmed = await confirmRestoreBackup(
        picked.fileName,
        picked.counts
      );
      if (!confirmed) return;
      await restoreBackupJson(db, picked.payload);
      await load();
      await loadAiState();
      setSnackbarMessage(`Restored ${picked.fileName}`);
    } catch (err) {
      setSnackbarMessage(
        err instanceof Error ? err.message : 'Restore failed.'
      );
    } finally {
      setDataAction(null);
    }
  }, [dataAction, db, load, loadAiState]);

  const handleExportCsv = useCallback(async () => {
    if (dataAction !== null) return;
    setDataAction('export-csv');
    try {
      const result = await exportExpensesCsv(db);
      setSnackbarMessage(`Exported ${result.fileName}`);
    } catch (err) {
      setSnackbarMessage(
        err instanceof Error ? err.message : 'CSV export failed.'
      );
    } finally {
      setDataAction(null);
    }
  }, [dataAction, db]);

  const handleToggle = useCallback(
    async (next: boolean) => {
      if (toggleBusyRef.current) return;
      lightHaptic();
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
            setSnackbarMessage('Verify in installed APK');
          } else if (!perm.granted) {
            await setSetting(db, SETTING_KEYS.REMINDER_ENABLED, '0');
            setReminderEnabled(false);
            await refreshReminders(db);
            setInlineNotice('Notifications blocked in Android Settings.');
          } else {
            await setSetting(db, SETTING_KEYS.REMINDER_ENABLED, '1');
            setReminderEnabled(true);
            const result = await refreshReminders(db);
            setRefreshReason(result.reason);
            setSnackbarMessage('Reminders enabled');
          }
        } else {
          await setSetting(db, SETTING_KEYS.REMINDER_ENABLED, '0');
          setReminderEnabled(false);
          const result = await refreshReminders(db);
          setRefreshReason(result.reason);
          setSnackbarMessage('Reminders off');
        }
        await refreshStatus();
      } catch (err) {
        setInlineNotice(
          err instanceof Error ? err.message : 'Could not update reminders.'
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
      if (appLockBusyRef.current) return;
      lightHaptic();
      appLockBusyRef.current = true;
      setIsSavingAppLock(true);

      try {
        if (next) {
          const capabilities = await getBiometricCapabilities();
          if (!capabilities.available) {
            setAppLockEnabled(false);
            setSnackbarMessage('Set up biometrics or device PIN first.');
            return;
          }
          const result = await authenticateAppLock('Confirm app lock');
          if (!result.success) {
            setAppLockEnabled(false);
            setSnackbarMessage('App lock cancelled');
            return;
          }
          await setSetting(db, SETTING_KEYS.APP_LOCK_ENABLED, '1');
          setAppLockEnabled(true);
          setSnackbarMessage('App lock on');
        } else {
          await setSetting(db, SETTING_KEYS.APP_LOCK_ENABLED, '0');
          setAppLockEnabled(false);
          setSnackbarMessage('App lock off');
        }
      } catch (err) {
        setSnackbarMessage(
          err instanceof Error ? err.message : 'App lock update failed.'
        );
      } finally {
        appLockBusyRef.current = false;
        setIsSavingAppLock(false);
      }
    },
    [db]
  );

  const handleSaveApiKey = useCallback(async () => {
    if (aiKeyBusyRef.current) return;
    const key = aiApiKeyInput.trim();
    if (!key) return;
    aiKeyBusyRef.current = true;
    setAiKeyAction('save');
    try {
      await setApiKey(key);
      setAiApiKeyInput('');
      setHasSavedApiKey(true);
      setAiTestStatus(null);
      setSnackbarMessage('API key saved');
    } catch (err) {
      setSnackbarMessage(
        err instanceof Error ? err.message : 'Save failed.'
      );
    } finally {
      aiKeyBusyRef.current = false;
      setAiKeyAction(null);
    }
  }, [aiApiKeyInput]);

  const handleClearApiKey = useCallback(async () => {
    if (aiKeyBusyRef.current) return;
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
        err instanceof Error ? err.message : 'Clear failed.'
      );
    } finally {
      aiKeyBusyRef.current = false;
      setAiKeyAction(null);
    }
  }, []);

  const handleSaveAiConfig = useCallback(async () => {
    if (aiConfigBusyRef.current) return;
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
        err instanceof Error ? err.message : 'Save failed.'
      );
    } finally {
      aiConfigBusyRef.current = false;
      setIsSavingAiConfig(false);
    }
  }, [aiBaseUrl, aiModel, db]);

  const handleTestAiConnection = useCallback(async () => {
    if (aiTestBusyRef.current || aiConfigBusyRef.current) return;
    aiTestBusyRef.current = true;
    setIsTestingAi(true);
    setAiTestStatus({ tone: 'testing', message: 'Testing…' });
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
        setAiTestStatus({
          tone: 'success',
          message: `OK · ${result.latencyMs} ms · ${formatINR(result.parsed.amountPaise)}`,
        });
      } else {
        setAiTestStatus({ tone: 'error', message: result.error });
      }
    } catch (err) {
      setAiTestStatus({
        tone: 'error',
        message: err instanceof Error ? err.message : 'Connection failed.',
      });
    } finally {
      aiTestBusyRef.current = false;
      setIsTestingAi(false);
    }
  }, [aiBaseUrl, aiModel, db, refreshAiEvalSummary]);

  const draftTime = toHHMM(hour, minute);
  const isTimeDirty = draftTime !== savedTime;
  const savedParsed = useMemo(() => parseReminderTime(savedTime), [savedTime]);

  const handleSaveTime = useCallback(async () => {
    if (saveTimeBusyRef.current || draftTime === savedTime) return;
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
      setSnackbarMessage('Time updated');
    } catch (err) {
      setInlineNotice(
        err instanceof Error ? err.message : 'Failed to save time.'
      );
    } finally {
      saveTimeBusyRef.current = false;
      setIsSavingTime(false);
    }
  }, [db, draftTime, reminderEnabled, refreshStatus, savedTime]);

  const handleSendTest = useCallback(async () => {
    if (testBusyRef.current) return;
    testBusyRef.current = true;
    setIsSendingTest(true);
    setInlineNotice(null);
    try {
      const result = await sendTestNotification(db);
      if (result.sent) {
        setSnackbarMessage('Test sent');
      } else if (result.reason === 'expo_go') {
        setRefreshReason('expo_go');
        setSnackbarMessage('Verify in installed APK');
      } else {
        setInlineNotice('Permission denied.');
      }
      await refreshStatus();
    } catch (err) {
      setInlineNotice(
        err instanceof Error ? err.message : 'Test notification failed.'
      );
    } finally {
      testBusyRef.current = false;
      setIsSendingTest(false);
    }
  }, [db, refreshStatus]);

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

  const permLabel = isExpoGo
    ? 'Expo Go'
    : permission?.granted
      ? 'Allowed'
      : permission?.status === 'undetermined' || !permission
        ? 'Not set'
        : 'Blocked';

  const permColor =
    permLabel === 'Allowed'
      ? theme.colors.income
      : permLabel === 'Blocked'
        ? theme.colors.danger
        : theme.colors.textSecondary;

  const scheduledText = isExpoGo
    ? 'Verify in APK'
    : !debug || debug.total === 0
      ? 'None scheduled'
      : `${debug.hasDaily ? '1 daily' : '0 daily'} · ${debug.dueCount} due`;

  const canClearApiKey = hasSavedApiKey || aiApiKeyInput.length > 0;
  const aiKeyBusy = aiKeyAction !== null;
  const aiTestColor =
    aiTestStatus?.tone === 'success'
      ? theme.colors.income
      : aiTestStatus?.tone === 'error'
        ? theme.colors.danger
        : theme.colors.textSecondary;

  const aiStats = [
    { label: 'Total', value: aiEvalSummary?.total ?? 0 },
    { label: 'OK', value: aiEvalSummary?.accepted ?? 0 },
    { label: 'Edited', value: aiEvalSummary?.edited ?? 0 },
    { label: 'Err', value: aiEvalSummary?.errorCount ?? 0 },
    { label: 'ms', value: aiEvalSummary?.avgLatencyMs ?? 0 },
  ];

  const lastBackupInfo = useMemo(
    () => formatLastBackupLabel(lastBackupAt),
    [lastBackupAt]
  );

  const switchTrack = {
    false: theme.colors.surfaceElevated,
    true: theme.colors.accent,
  };
  const switchThumb = theme.colors.onAccent;

  return (
    <ScreenContainer
      transparent
      padded={false}
      edges={['left', 'right']}
      keyboardAware
    >
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom, 16) + 112 },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* APPEARANCE */}
        <Text style={styles.sectionHeading}>APPEARANCE</Text>
        <GlassSegmentedControl
          options={THEME_OPTIONS}
          value={themeMode}
          onChange={setThemeMode}
        />

        {/* AI ASSISTANT */}
        <Text style={styles.sectionHeading}>AI ASSISTANT</Text>
        <View style={styles.group}>
          <View style={styles.rowHeader}>
            <MonoIcon Icon={Sparkles} />
            <View style={styles.flex1}>
              <Text style={styles.rowTitle}>Provider Key</Text>
              <Text style={styles.rowSubtitle}>Encrypted</Text>
            </View>
            {hasSavedApiKey ? (
              <LinearGradient
                colors={theme.gradients.aiSignature}
                start={{ x: 0, y: 0.5 }}
                end={{ x: 1, y: 0.5 }}
                style={styles.aiReadyBadge}
              >
                <Text style={styles.aiReadyBadgeText}>Ready</Text>
              </LinearGradient>
            ) : (
              <View style={styles.statusInline}>
                <View
                  style={[
                    styles.statusDot,
                    { backgroundColor: theme.colors.textMuted },
                  ]}
                />
                <Text style={styles.statusLabel}>Unset</Text>
              </View>
            )}
          </View>

          <TextInput
            value={aiApiKeyInput}
            onChangeText={setAiApiKeyInput}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            editable={!aiKeyBusy}
            placeholder={hasSavedApiKey ? 'Replace API key' : 'API key'}
            placeholderTextColor={theme.colors.textMuted}
            accessibilityLabel="AI API key"
            style={styles.input}
          />

          <View style={styles.btnRow}>
            <AppButton
              label="Save Key"
              onPress={handleSaveApiKey}
              loading={aiKeyAction === 'save'}
              disabled={
                aiKeyBusy ||
                (aiKeyAction === null && aiApiKeyInput.trim().length === 0)
              }
              style={styles.flex1}
            />
            <AppButton
              label="Clear"
              variant="secondary"
              onPress={handleClearApiKey}
              loading={aiKeyAction === 'clear'}
              disabled={aiKeyBusy || (aiKeyAction === null && !canClearApiKey)}
              style={styles.flex1}
            />
          </View>

          <Pressable
            onPress={() => {
              lightHaptic();
              setShowAiAdvanced((prev) => !prev);
            }}
            accessibilityRole="button"
            accessibilityState={{ expanded: showAiAdvanced }}
            style={({ pressed }) => [
              styles.linkFooterRow,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.rowSubtitle}>Advanced</Text>
            <ChevronDown
              size={16}
              color={theme.colors.textSecondary}
              strokeWidth={2}
              style={{
                transform: [{ rotate: showAiAdvanced ? '180deg' : '0deg' }],
              }}
            />
          </Pressable>

          {showAiAdvanced ? (
            <>
              <TextInput
                value={aiBaseUrl}
                onChangeText={setAiBaseUrl}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                editable={!isSavingAiConfig && !isTestingAi}
                placeholder={DEFAULT_AI_BASE_URL}
                placeholderTextColor={theme.colors.textMuted}
                accessibilityLabel="AI base URL"
                style={styles.input}
              />

              <TextInput
                value={aiModel}
                onChangeText={setAiModel}
                autoCapitalize="none"
                autoCorrect={false}
                editable={!isSavingAiConfig && !isTestingAi}
                placeholder={DEFAULT_AI_MODEL}
                placeholderTextColor={theme.colors.textMuted}
                accessibilityLabel="AI model name"
                style={styles.input}
              />

              <View style={styles.btnRow}>
                <AppButton
                  label="Save"
                  variant="secondary"
                  onPress={handleSaveAiConfig}
                  loading={isSavingAiConfig}
                  disabled={isSavingAiConfig || isTestingAi}
                  style={styles.flex1}
                />
                <AppButton
                  label="Test"
                  onPress={handleTestAiConnection}
                  loading={isTestingAi}
                  disabled={isTestingAi || isSavingAiConfig}
                  style={styles.flex1}
                />
              </View>
            </>
          ) : null}

          {aiTestStatus ? (
            <Text style={[styles.inlineStatus, { color: aiTestColor }]}>
              {aiTestStatus.message}
            </Text>
          ) : null}

          <Pressable
            onPress={() => {
              lightHaptic();
              setShowAiDiagnostics((prev) => !prev);
            }}
            accessibilityRole="button"
            accessibilityState={{ expanded: showAiDiagnostics }}
            style={({ pressed }) => [
              styles.linkFooterRow,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.rowSubtitle}>AI diagnostics</Text>
            <ChevronDown
              size={16}
              color={theme.colors.textSecondary}
              strokeWidth={2}
              style={{
                transform: [{ rotate: showAiDiagnostics ? '180deg' : '0deg' }],
              }}
            />
          </Pressable>

          {showAiDiagnostics ? (
            <View style={styles.statsStrip}>
              {aiStats.map((s) => (
                <View key={s.label} style={styles.statCell}>
                  <Text style={styles.statVal}>{s.value}</Text>
                  <Text style={styles.statLbl}>{s.label}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>

        {/* BUDGETS & RECURRING */}
        <Text style={styles.sectionHeading}>AUTOMATION</Text>
        <View style={styles.groupFlat}>
          <Pressable
            onPress={() => {
              lightHaptic();
              router.push('/recurring');
            }}
            accessibilityRole="button"
            style={({ pressed }) => [styles.listRow, pressed && styles.pressed]}
          >
            <MonoIcon Icon={Repeat} />
            <View style={styles.flex1}>
              <Text style={styles.rowTitle}>Recurring Rules</Text>
              <Text style={styles.rowSubtitle}>Monthly</Text>
            </View>
            <ChevronRight
              size={18}
              color={theme.colors.textSecondary}
              strokeWidth={1.75}
            />
          </Pressable>
        </View>

        {/* NOTIFICATIONS */}
        <Text style={styles.sectionHeading}>NOTIFICATIONS</Text>
        <View style={styles.group}>
          <View style={styles.rowHeader}>
            <MonoIcon Icon={Bell} />
            <View style={styles.flex1}>
              <Text style={styles.rowTitle}>Daily Reminders</Text>
              <Text style={styles.rowSubtitle}>
                {formatTime12(savedParsed.hour, savedParsed.minute)} · 9 AM due
              </Text>
            </View>
            <Switch
              value={effectiveReminderEnabled}
              onValueChange={handleToggle}
              disabled={isSaving}
              trackColor={switchTrack}
              thumbColor={
                effectiveReminderEnabled
                  ? switchThumb
                  : theme.colors.textSecondary
              }
              accessibilityLabel="Reminders"
            />
          </View>

          <View style={styles.statusInlineRow}>
            <View style={[styles.statusDot, { backgroundColor: permColor }]} />
            <Text style={[styles.statusLabel, { color: permColor }]}>
              {permLabel}
            </Text>
            <Text style={styles.rowSubtitle}>· {scheduledText}</Text>
          </View>

          {effectiveReminderEnabled ? (
            <>
              <Text style={styles.timeDisplay}>
                {formatTime12(hour, minute, true)}
              </Text>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.presetRow}
                keyboardShouldPersistTaps="handled"
              >
                {TIME_PRESETS.map((preset) => (
                  <Chip
                    key={preset.label}
                    label={preset.label}
                    active={hour === preset.hour && minute === preset.minute}
                    onPress={() => {
                      lightHaptic();
                      setHour(preset.hour);
                      setMinute(preset.minute);
                    }}
                  />
                ))}
              </ScrollView>

              <View style={styles.stepperRow}>
                <Text style={styles.rowSubtitle}>Hour</Text>
                <View style={styles.stepperControls}>
                  <StepperButton
                    kind="minus"
                    accessibilityLabel="Decrease hour"
                    onPress={() => adjustHour(-1)}
                  />
                  <Text style={styles.stepperValue}>
                    {String(hour).padStart(2, '0')}
                  </Text>
                  <StepperButton
                    kind="plus"
                    accessibilityLabel="Increase hour"
                    onPress={() => adjustHour(1)}
                  />
                </View>
              </View>

              <View style={styles.stepperRow}>
                <Text style={styles.rowSubtitle}>Minute</Text>
                <View style={styles.stepperControls}>
                  <StepperButton
                    kind="minus"
                    accessibilityLabel="Decrease minute"
                    onPress={() => adjustMinute(-1)}
                  />
                  <Text style={styles.stepperValue}>
                    {String(minute).padStart(2, '0')}
                  </Text>
                  <StepperButton
                    kind="plus"
                    accessibilityLabel="Increase minute"
                    onPress={() => adjustMinute(1)}
                  />
                </View>
              </View>

              <View style={styles.btnRow}>
                <AppButton
                  label="Save Time"
                  onPress={handleSaveTime}
                  disabled={!isTimeDirty}
                  loading={isSavingTime}
                  style={styles.flex1}
                />
                <AppButton
                  label="Test"
                  variant="secondary"
                  onPress={handleSendTest}
                  loading={isSendingTest}
                  style={styles.flex1}
                />
              </View>
            </>
          ) : null}

          {inlineNotice ? (
            <Text style={[styles.inlineStatus, { color: theme.colors.danger }]}>
              {inlineNotice}
            </Text>
          ) : null}

          <Pressable
            onPress={() => {
              lightHaptic();
              void Linking.openSettings();
            }}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.linkFooterRow,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.rowSubtitle}>Android App Settings</Text>
            <ChevronRight
              size={16}
              color={theme.colors.textSecondary}
              strokeWidth={1.75}
            />
          </Pressable>
        </View>

        {/* DATA & BACKUP */}
        <Text style={styles.sectionHeading}>DATA &amp; BACKUP</Text>
        <View style={styles.group}>
          <View style={styles.rowHeader}>
            <MonoIcon Icon={Database} />
            <View style={styles.flex1}>
              <Text style={styles.rowTitle}>Local Storage</Text>
              <Text
                style={[
                  styles.rowSubtitle,
                  lastBackupInfo.isStale && { color: theme.colors.warning },
                ]}
              >
                {lastBackupInfo.text}
              </Text>
            </View>
          </View>
          <AppButton
            label="Export JSON Backup"
            onPress={handleExportJson}
            loading={dataAction === 'export-json'}
            disabled={dataAction !== null}
          />
          <View style={styles.btnRow}>
            <AppButton
              label="Restore JSON"
              variant="secondary"
              onPress={handleRestoreJson}
              loading={dataAction === 'restore-json'}
              disabled={dataAction !== null}
              style={styles.flex1}
            />
            <AppButton
              label="Export CSV"
              variant="secondary"
              onPress={handleExportCsv}
              loading={dataAction === 'export-csv'}
              disabled={dataAction !== null}
              style={styles.flex1}
            />
          </View>
        </View>

        {/* SECURITY */}
        <Text style={styles.sectionHeading}>SECURITY</Text>
        <View style={styles.groupFlat}>
          <View style={styles.listRow}>
            <MonoIcon Icon={Shield} />
            <View style={styles.flex1}>
              <Text style={styles.rowTitle}>App Lock</Text>
              <Text style={styles.rowSubtitle}>Biometric</Text>
            </View>
            <Switch
              value={appLockEnabled}
              onValueChange={handleToggleAppLock}
              disabled={isSavingAppLock}
              trackColor={switchTrack}
              thumbColor={
                appLockEnabled ? switchThumb : theme.colors.textSecondary
              }
              accessibilityLabel="App lock"
            />
          </View>
        </View>
      </ScrollView>

      <Snackbar
        visible={snackbarMessage !== null}
        message={snackbarMessage ?? ''}
        onDismiss={() => setSnackbarMessage(null)}
        durationMs={SNACKBAR_DURATION_MS}
        bottomOffset={Math.max(insets.bottom, 10) + 84}
      />
    </ScreenContainer>
  );
}

function createStyles(theme: AppTheme) {
  const { colors, spacing, radii, typography, layout } = theme;

  return StyleSheet.create({
    flex1: {
      flex: 1,
    },
    scroll: {
      flex: 1,
    },
    scrollContent: {
      paddingHorizontal: layout.screenPadding,
      paddingTop: spacing.xs,
    },
    pressed: {
      opacity: 0.65,
    },
    sectionHeading: {
      ...typography.sectionLabel,
      color: colors.textSecondary,
      marginTop: spacing.xl,
      marginBottom: spacing.sm,
      paddingHorizontal: 2,
    },
    segmentedBar: {
      flexDirection: 'row',
      backgroundColor: colors.surface,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 3,
      gap: 3,
    },
    segmentBtn: {
      flex: 1,
      minHeight: 44,
      borderRadius: radii.pill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    group: {
      borderTopWidth: 1,
      borderBottomWidth: 1,
      borderColor: colors.border,
      paddingVertical: spacing.md,
      gap: spacing.md,
    },
    groupFlat: {
      borderTopWidth: 1,
      borderBottomWidth: 1,
      borderColor: colors.border,
    },
    rowHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      minHeight: layout.minTouchTarget,
    },
    listRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      minHeight: layout.minTouchTarget,
      paddingVertical: 14,
    },
    rowTitle: {
      ...typography.body,
      fontFamily: theme.fonts.semiBold,
      color: colors.textPrimary,
    },
    rowSubtitle: {
      ...typography.meta,
      color: colors.textSecondary,
      marginTop: 1,
    },
    statusInline: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    statusInlineRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    statusDot: {
      width: 7,
      height: 7,
      borderRadius: 4,
    },
    statusLabel: {
      ...typography.badge,
      color: colors.textSecondary,
    },
    aiReadyBadge: {
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: radii.pill,
    },
    aiReadyBadgeText: {
      ...typography.badge,
      color: colors.onGradient,
      fontSize: 11,
    },
    input: {
      ...typography.body,
      minHeight: layout.minTouchTarget,
      borderRadius: radii.control,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      color: colors.textPrimary,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
    },
    btnRow: {
      flexDirection: 'row',
      gap: spacing.sm,
    },
    inlineStatus: {
      ...typography.meta,
    },
    statsStrip: {
      flexDirection: 'row',
      borderTopWidth: 1,
      borderColor: colors.border,
      paddingTop: spacing.md,
    },
    statCell: {
      flex: 1,
      alignItems: 'center',
      gap: 2,
    },
    statVal: {
      ...typography.section,
      ...typography.numeric,
      color: colors.textPrimary,
    },
    statLbl: {
      ...typography.badge,
      color: colors.textMuted,
      fontSize: 11,
    },
    timeDisplay: {
      ...typography.hero,
      color: colors.textPrimary,
    },
    presetRow: {
      gap: spacing.sm,
    },
    stepperRow: {
      minHeight: layout.minTouchTarget,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    stepperControls: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    stepperValue: {
      ...typography.section,
      ...typography.numeric,
      color: colors.textPrimary,
      minWidth: 32,
      textAlign: 'center',
    },
    linkFooterRow: {
      minHeight: layout.minTouchTarget,
      borderTopWidth: 1,
      borderColor: colors.border,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingTop: spacing.sm,
    },
  });
}

const staticStyles = StyleSheet.create({
  iconChip: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperButton: {
    width: layout.minTouchTarget,
    height: layout.minTouchTarget,
    borderRadius: radii.control,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
