import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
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
  AmountText,
  AppButton,
  Card,
  Chip,
  EmptyState,
  ScreenContainer,
  useTheme,
} from '../src/components';
import { CATEGORIES_BY_TYPE } from '../src/constants/categories';
import type { AppTheme } from '../src/constants/theme';
import type { ExpenseType, PaymentMode } from '../src/db/expenses';
import {
  createRecurringRule,
  deleteRecurringRule,
  listRecurringRules,
  toggleRecurringRule,
  type RecurringRule,
} from '../src/db/recurring';
import { todayISO } from '../src/utils/dates';
import { toPaise } from '../src/utils/money';

const PAYMENT_MODES: { value: PaymentMode; label: string }[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'upi', label: 'UPI' },
  { value: 'card', label: 'Card' },
];

function paymentModeLabel(mode: PaymentMode | null): string | null {
  return PAYMENT_MODES.find((item) => item.value === mode)?.label ?? null;
}

function currentLocalDay(): number {
  const day = Number(todayISO().slice(8, 10));
  if (!Number.isFinite(day)) {
    return 1;
  }
  return Math.min(28, Math.max(1, day));
}

export default function RecurringScreen() {
  const db = useSQLiteContext();
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createStyles(theme), [theme]);

  const [rules, setRules] = useState<RecurringRule[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const [sheetVisible, setSheetVisible] = useState(false);
  const [type, setType] = useState<ExpenseType>('expense');
  const [amountText, setAmountText] = useState('');
  const [category, setCategory] = useState<string>(
    CATEGORIES_BY_TYPE.expense[0]
  );
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('upi');
  const [day, setDay] = useState(currentLocalDay);
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const loadRules = useCallback(async () => {
    try {
      const next = await listRecurringRules(db);
      setRules(next);
      setLoadError(null);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Failed to load recurring rules.'
      );
    } finally {
      setIsLoading(false);
    }
  }, [db]);

  useFocusEffect(
    useCallback(() => {
      void loadRules();
    }, [loadRules])
  );

  const openAddSheet = useCallback(() => {
    setType('expense');
    setAmountText('');
    setCategory(CATEGORIES_BY_TYPE.expense[0]);
    setPaymentMode('upi');
    setDay(currentLocalDay());
    setNote('');
    setFormError(null);
    setSheetVisible(true);
  }, []);

  const closeSheet = useCallback(() => {
    if (isSaving) {
      return;
    }
    setSheetVisible(false);
    setFormError(null);
  }, [isSaving]);

  const handleTypeChange = useCallback(
    (nextType: ExpenseType) => {
      if (nextType === type) {
        return;
      }
      setType(nextType);
      setFormError(null);
      const nextCategories: readonly string[] = CATEGORIES_BY_TYPE[nextType];
      if (!nextCategories.includes(category)) {
        setCategory(nextCategories[0]);
      }
    },
    [type, category]
  );

  const adjustDay = useCallback((delta: number) => {
    setDay((prev) => Math.min(28, Math.max(1, prev + delta)));
    setFormError(null);
  }, []);

  const handleSaveRule = useCallback(async () => {
    setFormError(null);

    const cleanedAmount = amountText.replace(/,/g, '').trim();
    if (!cleanedAmount) {
      setFormError('Enter an amount.');
      return;
    }
    if (!/^\d+(\.\d{1,2})?$/.test(cleanedAmount)) {
      setFormError('Enter a valid amount in rupees (up to 2 decimal places).');
      return;
    }
    const amountPaise = toPaise(Number(cleanedAmount));
    if (!Number.isInteger(amountPaise) || amountPaise <= 0) {
      setFormError('Amount must be greater than zero.');
      return;
    }

    if (!category.trim()) {
      setFormError('Please select a category.');
      return;
    }
    if (!Number.isInteger(day) || day < 1 || day > 28) {
      setFormError('Day of month must be between 1 and 28.');
      return;
    }

    try {
      setIsSaving(true);
      await createRecurringRule(db, {
        amount: amountPaise,
        type,
        category: category.trim(),
        dayOfMonth: day,
        paymentMode,
        note: note.trim() || null,
      });
      await loadRules();
      setSheetVisible(false);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Failed to save recurring rule.'
      );
    } finally {
      setIsSaving(false);
    }
  }, [
    amountText,
    category,
    day,
    db,
    loadRules,
    note,
    paymentMode,
    type,
  ]);

  const handleToggleRule = useCallback(
    async (rule: RecurringRule, nextActive: boolean) => {
      if (busyId !== null) {
        return;
      }
      setBusyId(rule.id);
      try {
        await toggleRecurringRule(db, rule.id, nextActive);
        setRules((prev) =>
          prev.map((item) =>
            item.id === rule.id ? { ...item, active: nextActive } : item
          )
        );
      } catch (err) {
        Alert.alert(
          'Could not update rule',
          err instanceof Error ? err.message : 'Please try again.'
        );
      } finally {
        setBusyId(null);
      }
    },
    [busyId, db]
  );

  const handleDeleteRule = useCallback(
    (rule: RecurringRule) => {
      Alert.alert(
        'Delete recurring rule?',
        `${rule.category} (day ${rule.day_of_month}) will stop generating entries automatically. Existing entries are kept.`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Delete',
            style: 'destructive',
            onPress: () => {
              void (async () => {
                if (busyId !== null) {
                  return;
                }
                setBusyId(rule.id);
                try {
                  await deleteRecurringRule(db, rule.id);
                  setRules((prev) => prev.filter((item) => item.id !== rule.id));
                } catch (err) {
                  Alert.alert(
                    'Could not delete rule',
                    err instanceof Error ? err.message : 'Please try again.'
                  );
                } finally {
                  setBusyId(null);
                }
              })();
            },
          },
        ]
      );
    },
    [busyId, db]
  );

  const categories = useMemo<readonly string[]>(
    () => CATEGORIES_BY_TYPE[type],
    [type]
  );

  return (
    <ScreenContainer
      scrollable
      edges={['bottom', 'left', 'right']}
      contentContainerStyle={styles.scrollContent}
    >
      <Text style={styles.intro}>
        Recurring rules create one expense or income entry each month on the
        chosen day (1–28). Entries are generated when the app opens on or after
        that day.
      </Text>

      {rules.length > 0 ? (
        <AppButton label="+ Add rule" onPress={openAddSheet} />
      ) : null}

      {loadError ? (
        <Card style={styles.errorCard}>
          <Text style={styles.errorText}>{loadError}</Text>
          <AppButton
            label="Retry"
            variant="secondary"
            onPress={() => void loadRules()}
            style={styles.retryButton}
          />
        </Card>
      ) : null}

      {isLoading ? (
        <View style={styles.centerState}>
          <ActivityIndicator size="large" color={theme.colors.accent} />
        </View>
      ) : rules.length === 0 ? (
        <EmptyState
          title="No recurring rules"
          subtitle="Add a monthly template for bills, salary, or subscriptions."
          actionLabel="+ Add rule"
          onAction={openAddSheet}
        />
      ) : (
        <View style={styles.list}>
          {rules.map((rule) => {
            const modeLabel = paymentModeLabel(rule.payment_mode);
            const isIncome = rule.type === 'income';
            const statusColor = rule.active
              ? theme.colors.income
              : theme.colors.textSecondary;
            return (
              <Card key={rule.id} style={styles.ruleCard}>
                <View style={styles.ruleHeader}>
                  <View style={styles.ruleMain}>
                    <Text style={styles.ruleCategory} numberOfLines={1}>
                      {rule.category}
                    </Text>
                    <Text style={styles.ruleMeta}>
                      Day {rule.day_of_month} of every month
                      {modeLabel ? ` · ${modeLabel}` : ''}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.badge,
                      {
                        backgroundColor: theme.colors.surfaceElevated,
                        borderColor: statusColor,
                      },
                    ]}
                  >
                    <Text style={[styles.badgeText, { color: statusColor }]}>
                      {rule.active ? 'Active' : 'Paused'}
                    </Text>
                  </View>
                </View>

                <View style={styles.amountRow}>
                  <AmountText
                    paise={rule.amount}
                    tone={isIncome ? 'income' : 'expense'}
                    signed
                    respectMask
                    style={styles.ruleAmount}
                  />
                  <Text style={styles.amountMeta}>
                    {isIncome ? 'Income' : 'Expense'}
                  </Text>
                </View>

                {rule.note ? (
                  <Text style={styles.ruleNote} numberOfLines={2}>
                    {rule.note}
                  </Text>
                ) : null}

                <View style={styles.actionsRow}>
                  <View style={styles.switchRow}>
                    <Text style={styles.switchLabel}>
                      {rule.active ? 'Active' : 'Paused'}
                    </Text>
                    <View style={styles.switchWrap}>
                      <Switch
                        value={rule.active}
                        onValueChange={(next) =>
                          void handleToggleRule(rule, next)
                        }
                        disabled={busyId !== null}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        trackColor={{
                          false: theme.colors.surfaceElevated,
                          true: theme.colors.accent,
                        }}
                        thumbColor={
                          rule.active
                            ? theme.colors.onAccent
                            : theme.colors.textSecondary
                        }
                        ios_backgroundColor={theme.colors.surfaceElevated}
                        accessibilityLabel={`${rule.category} recurring rule active`}
                      />
                    </View>
                  </View>
                  <AppButton
                    label="Delete"
                    variant="destructive"
                    onPress={() => handleDeleteRule(rule)}
                    disabled={busyId !== null}
                    accessibilityLabel={`Delete ${rule.category} recurring rule`}
                    style={styles.deleteButton}
                  />
                </View>
              </Card>
            );
          })}
        </View>
      )}

      <Modal
        visible={sheetVisible}
        transparent
        animationType="slide"
        onRequestClose={closeSheet}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <Pressable
            style={styles.modalBackdrop}
            onPress={closeSheet}
            accessibilityLabel="Close recurring rule sheet"
          />
          <View
            style={[
              styles.sheet,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                paddingBottom: Math.max(insets.bottom, theme.spacing.xl),
              },
            ]}
          >
            <View
              style={[
                styles.sheetHandle,
                { backgroundColor: theme.colors.border },
              ]}
            />
            <ScrollView
              style={styles.sheetScroll}
              contentContainerStyle={styles.sheetContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <Text style={styles.sheetTitle}>Add recurring rule</Text>

              <Text style={styles.fieldLabel}>Type</Text>
              <View style={styles.chipRow}>
                <Chip
                  label="Expense"
                  active={type === 'expense'}
                  onPress={() => handleTypeChange('expense')}
                  disabled={isSaving}
                />
                <Chip
                  label="Income"
                  active={type === 'income'}
                  onPress={() => handleTypeChange('income')}
                  disabled={isSaving}
                />
              </View>

              <Text style={styles.fieldLabel}>Amount (₹)</Text>
              <View
                style={[
                  styles.amountWrap,
                  {
                    backgroundColor: theme.colors.surfaceElevated,
                    borderColor: theme.colors.border,
                  },
                ]}
              >
                <Text style={styles.amountCurrency}>₹</Text>
                <TextInput
                  value={amountText}
                  onChangeText={(text) => {
                    setAmountText(text);
                    if (formError) {
                      setFormError(null);
                    }
                  }}
                  placeholder="0.00"
                  placeholderTextColor={theme.colors.textSecondary}
                  keyboardType="decimal-pad"
                  autoFocus
                  editable={!isSaving}
                  accessibilityLabel="Recurring amount in rupees"
                  style={[
                    theme.typography.title,
                    theme.typography.numeric,
                    styles.amountInput,
                    { color: theme.colors.textPrimary },
                  ]}
                />
              </View>

              <Text style={styles.fieldLabel}>Category</Text>
              <View style={styles.chipRow}>
                {categories.map((item) => (
                  <Chip
                    key={item}
                    label={item}
                    active={category === item}
                    onPress={() => {
                      setCategory(item);
                      if (formError) {
                        setFormError(null);
                      }
                    }}
                    disabled={isSaving}
                  />
                ))}
              </View>

              <Text style={styles.fieldLabel}>Payment mode</Text>
              <View style={styles.chipRow}>
                {PAYMENT_MODES.map((mode) => (
                  <Chip
                    key={mode.value}
                    label={mode.label}
                    active={paymentMode === mode.value}
                    onPress={() => setPaymentMode(mode.value)}
                    disabled={isSaving}
                  />
                ))}
              </View>

              <Text style={styles.fieldLabel}>Day of month (1–28)</Text>
              <View style={styles.dayRow}>
                <Pressable
                  onPress={() => adjustDay(-1)}
                  disabled={isSaving || day <= 1}
                  accessibilityRole="button"
                  accessibilityLabel="Decrease day of month"
                  accessibilityState={{ disabled: isSaving || day <= 1 }}
                  style={({ pressed }) => [
                    styles.dayButton,
                    {
                      backgroundColor: theme.colors.surfaceElevated,
                      borderColor: theme.colors.border,
                      opacity: isSaving || day <= 1 ? 0.4 : pressed ? 0.7 : 1,
                    },
                  ]}
                >
                  <Text
                    style={[
                      theme.typography.title,
                      { color: theme.colors.textPrimary },
                    ]}
                  >
                    −
                  </Text>
                </Pressable>
                <Text
                  style={[
                    theme.typography.title,
                    theme.typography.numeric,
                    { color: theme.colors.textPrimary },
                  ]}
                  accessibilityLabel={`Day ${day}`}
                >
                  {day}
                </Text>
                <Pressable
                  onPress={() => adjustDay(1)}
                  disabled={isSaving || day >= 28}
                  accessibilityRole="button"
                  accessibilityLabel="Increase day of month"
                  accessibilityState={{ disabled: isSaving || day >= 28 }}
                  style={({ pressed }) => [
                    styles.dayButton,
                    {
                      backgroundColor: theme.colors.surfaceElevated,
                      borderColor: theme.colors.border,
                      opacity: isSaving || day >= 28 ? 0.4 : pressed ? 0.7 : 1,
                    },
                  ]}
                >
                  <Text
                    style={[
                      theme.typography.title,
                      { color: theme.colors.textPrimary },
                    ]}
                  >
                    +
                  </Text>
                </Pressable>
              </View>

              <Text style={styles.fieldLabel}>Note (optional)</Text>
              <TextInput
                value={note}
                onChangeText={setNote}
                placeholder="e.g. Monthly rent"
                placeholderTextColor={theme.colors.textSecondary}
                editable={!isSaving}
                accessibilityLabel="Recurring rule note"
                style={[
                  theme.typography.body,
                  styles.textInput,
                  {
                    backgroundColor: theme.colors.surfaceElevated,
                    borderColor: theme.colors.border,
                    color: theme.colors.textPrimary,
                  },
                ]}
              />

              {formError ? (
                <Text style={styles.sheetError}>{formError}</Text>
              ) : null}

              <View style={styles.sheetActions}>
                <AppButton
                  label="Cancel"
                  variant="secondary"
                  onPress={closeSheet}
                  disabled={isSaving}
                  style={styles.actionBtn}
                />
                <AppButton
                  label="Save Rule"
                  onPress={handleSaveRule}
                  loading={isSaving}
                  disabled={isSaving}
                  style={styles.actionBtn}
                />
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </ScreenContainer>
  );
}

function createStyles(theme: AppTheme) {
  const { colors, spacing, radii, typography, layout } = theme;

  return StyleSheet.create({
    scrollContent: {
      paddingTop: spacing.lg,
      paddingBottom: layout.bottomListPadding,
      gap: spacing.md,
      flexGrow: 1,
    },
    intro: {
      ...typography.meta,
      color: colors.textSecondary,
    },
    errorCard: {
      gap: spacing.sm,
    },
    errorText: {
      ...typography.meta,
      color: colors.danger,
    },
    retryButton: {
      alignSelf: 'flex-start',
    },
    centerState: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: spacing.xxl,
    },
    list: {
      gap: spacing.md,
    },
    ruleCard: {
      gap: spacing.sm,
    },
    ruleHeader: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    ruleMain: {
      flex: 1,
      gap: 2,
    },
    ruleCategory: {
      ...typography.section,
      color: colors.textPrimary,
    },
    ruleMeta: {
      ...typography.meta,
      color: colors.textSecondary,
    },
    badge: {
      paddingHorizontal: spacing.sm,
      paddingVertical: 3,
      borderRadius: radii.pill,
      borderWidth: 1,
    },
    badgeText: {
      ...typography.badge,
    },
    amountRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    ruleAmount: {
      ...typography.title,
      flexShrink: 1,
    },
    amountMeta: {
      ...typography.badge,
      color: colors.textSecondary,
    },
    ruleNote: {
      ...typography.meta,
      color: colors.textSecondary,
    },
    actionsRow: {
      minHeight: layout.minTouchTarget,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
      paddingTop: spacing.sm,
    },
    switchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      minHeight: layout.minTouchTarget,
    },
    switchLabel: {
      ...typography.meta,
      fontWeight: '600',
      color: colors.textPrimary,
    },
    switchWrap: {
      minWidth: layout.minTouchTarget,
      minHeight: layout.minTouchTarget,
      alignItems: 'center',
      justifyContent: 'center',
    },
    deleteButton: {
      paddingHorizontal: spacing.lg,
    },
    modalOverlay: {
      flex: 1,
      justifyContent: 'flex-end',
    },
    modalBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.45)',
    },
    sheet: {
      borderTopLeftRadius: radii.card,
      borderTopRightRadius: radii.card,
      borderTopWidth: 1,
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.sm,
      maxHeight: '88%',
    },
    sheetScroll: {
      flexShrink: 1,
    },
    sheetContent: {
      gap: spacing.sm,
      paddingBottom: spacing.sm,
    },
    sheetHandle: {
      alignSelf: 'center',
      width: 40,
      height: 4,
      borderRadius: 2,
      marginBottom: spacing.sm,
    },
    sheetTitle: {
      ...typography.title,
      color: colors.textPrimary,
    },
    fieldLabel: {
      ...typography.meta,
      fontWeight: '600',
      color: colors.textSecondary,
      marginTop: spacing.xs,
    },
    chipRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
    },
    amountWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: 54,
      borderWidth: 1,
      borderRadius: radii.control,
      paddingHorizontal: spacing.md,
    },
    amountCurrency: {
      ...typography.title,
      color: colors.textSecondary,
      marginRight: spacing.sm,
    },
    amountInput: {
      flex: 1,
      paddingVertical: spacing.sm,
    },
    dayRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      minHeight: layout.minTouchTarget,
    },
    dayButton: {
      width: layout.minTouchTarget,
      height: layout.minTouchTarget,
      borderRadius: radii.control,
      borderWidth: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    textInput: {
      minHeight: layout.minTouchTarget,
      borderWidth: 1,
      borderRadius: radii.control,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
    },
    sheetError: {
      ...typography.meta,
      color: colors.danger,
    },
    sheetActions: {
      flexDirection: 'row',
      gap: spacing.sm,
      marginTop: spacing.sm,
    },
    actionBtn: {
      flex: 1,
    },
  });
}
