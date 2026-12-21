import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { ChevronLeft } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppButton, Chip, useAppTheme } from '../src/components';
import { CATEGORIES_BY_TYPE } from '../src/constants/categories';
import type { AppTheme } from '../src/constants/theme';
import { listBudgets } from '../src/db/budgets';
import {
  addExpense,
  deleteExpense,
  getCategoryBreakdown,
  getExpenseById,
  updateExpense,
  type Expense,
  type ExpenseType,
  type PaymentMode,
} from '../src/db/expenses';
import { isValidISODate, todayISO, yesterdayISO } from '../src/utils/dates';
import { formatCompactINR, toPaise } from '../src/utils/money';
import { setLastDeletedExpense } from '../src/utils/undo';

const PAYMENT_MODES: { value: PaymentMode; label: string }[] = [
  { value: 'upi', label: 'UPI' },
  { value: 'cash', label: 'Cash' },
  { value: 'card', label: 'Card' },
];

function paiseToInputString(paise: number): string {
  if (paise % 100 === 0) {
    return String(paise / 100);
  }
  return (paise / 100).toFixed(2);
}

export default function AddExpenseScreen() {
  const db = useSQLiteContext();
  const { theme, isDark } = useAppTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const params = useLocalSearchParams<{ id?: string | string[] }>();

  const rawId = Array.isArray(params.id) ? params.id[0] : params.id;
  const parsedId = rawId !== undefined ? Number(rawId) : null;
  const hasIdParam = rawId !== undefined && rawId !== '';
  const isValidEditId =
    hasIdParam && parsedId !== null && Number.isInteger(parsedId) && parsedId > 0;

  const [amountText, setAmountText] = useState('');
  const [type, setType] = useState<ExpenseType>('expense');
  const [category, setCategory] = useState<string>(CATEGORIES_BY_TYPE.expense[0]);
  const [note, setNote] = useState('');
  const [paymentMode, setPaymentMode] = useState<PaymentMode | null>('upi');
  const [dateText, setDateText] = useState(todayISO);

  const [loadedEntry, setLoadedEntry] = useState<Expense | null>(null);
  const [isRepeatMode, setIsRepeatMode] = useState(false);
  const [isLoading, setIsLoading] = useState(hasIdParam);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [budgetsMap, setBudgetsMap] = useState<Record<string, number>>({});
  const [monthSpentMap, setMonthSpentMap] = useState<Record<string, number>>({});

  const todayIso = useMemo(todayISO, []);
  const yesterdayIso = useMemo(yesterdayISO, []);
  const isEditing = isValidEditId && !isRepeatMode;
  const keyboardAppearance = isDark ? 'dark' : 'light';
  const budgetMonth = isValidISODate(dateText.trim())
    ? dateText.trim().slice(0, 7)
    : todayIso.slice(0, 7);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const [nextBudgets, nextBreakdown] = await Promise.all([
          listBudgets(db),
          getCategoryBreakdown(db, budgetMonth),
        ]);
        if (!active) return;
        setBudgetsMap(nextBudgets);
        setMonthSpentMap(
          Object.fromEntries(nextBreakdown.map((item) => [item.category, item.total]))
        );
      } catch {
        // Non-fatal: budget alert cue is purely informational.
      }
    })();
    return () => {
      active = false;
    };
  }, [db, budgetMonth]);

  const budgetAlertCue = useMemo<{ text: string; isOver: boolean } | null>(() => {
    if (type !== 'expense') return null;
    const limit = budgetsMap[category];
    if (!limit || limit <= 0) return null;

    const cleaned = amountText.replace(/,/g, '').trim();
    const enteredPaise =
      /^\d+(\.\d{1,2})?$/.test(cleaned) ? toPaise(Number(cleaned)) : 0;

    let baseSpent = monthSpentMap[category] ?? 0;
    if (
      isEditing &&
      loadedEntry &&
      loadedEntry.type === 'expense' &&
      loadedEntry.category === category &&
      loadedEntry.date.slice(0, 7) === budgetMonth
    ) {
      baseSpent = Math.max(0, baseSpent - loadedEntry.amount);
    }

    const projected = baseSpent + enteredPaise;
    const pct = Math.round((projected * 100) / limit);
    if (pct >= 100) {
      return {
        text: `${category} budget: ${pct}% (${formatCompactINR(projected)} / ${formatCompactINR(limit)})`,
        isOver: true,
      };
    }
    if (pct >= 80) {
      return {
        text: `${category} budget: ${pct}% (${formatCompactINR(projected)} / ${formatCompactINR(limit)})`,
        isOver: false,
      };
    }
    return null;
  }, [
    type,
    budgetsMap,
    category,
    amountText,
    monthSpentMap,
    isEditing,
    loadedEntry,
    budgetMonth,
  ]);

  useEffect(() => {
    if (!hasIdParam) {
      return;
    }

    if (!isValidEditId || parsedId === null) {
      setLoadError('Invalid transaction ID.');
      setIsLoading(false);
      return;
    }

    let active = true;

    (async () => {
      try {
        const entry = await getExpenseById(db, parsedId);
        if (!active) {
          return;
        }
        if (!entry) {
          setLoadError('Transaction not found.');
          return;
        }
        setLoadedEntry(entry);
        setAmountText(paiseToInputString(entry.amount));
        setType(entry.type);
        setCategory(entry.category);
        setNote(entry.note ?? '');
        setPaymentMode(entry.payment_mode);
        setDateText(entry.date);
      } catch (err) {
        if (active) {
          setLoadError(
            err instanceof Error ? err.message : 'Failed to load transaction.'
          );
        }
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [db, hasIdParam, isValidEditId, parsedId]);

  const categories = useMemo(() => {
    const base: readonly string[] = CATEGORIES_BY_TYPE[type];
    if (category && !base.includes(category)) {
      return [...base, category];
    }
    return base;
  }, [type, category]);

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

  const handleSave = useCallback(async () => {
    setFormError(null);

    const cleanedAmount = amountText.replace(/,/g, '').trim();
    if (!cleanedAmount) {
      setFormError('Please enter an amount.');
      return;
    }
    if (!/^\d+(\.\d{1,2})?$/.test(cleanedAmount)) {
      setFormError('Enter a valid amount in rupees (up to 2 decimal places).');
      return;
    }

    const amountPaise = toPaise(Number(cleanedAmount));
    if (amountPaise <= 0) {
      setFormError('Amount must be greater than zero.');
      return;
    }

    if (!category.trim()) {
      setFormError('Please select a category.');
      return;
    }

    const trimmedDate = dateText.trim();
    if (!isValidISODate(trimmedDate)) {
      setFormError('Enter a valid date in YYYY-MM-DD format.');
      return;
    }

    const trimmedNote = note.trim();
    const input = {
      amount: amountPaise,
      type,
      category: category.trim(),
      note: trimmedNote.length > 0 ? trimmedNote : null,
      payment_mode: paymentMode,
      date: trimmedDate,
    };

    try {
      setIsSubmitting(true);
      if (isEditing && parsedId !== null) {
        await updateExpense(db, parsedId, input);
      } else {
        await addExpense(db, input);
      }
      Keyboard.dismiss();
      router.back();
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Failed to save transaction.'
      );
      setIsSubmitting(false);
    }
  }, [amountText, category, dateText, note, type, paymentMode, isEditing, parsedId, db]);

  const handleRepeat = useCallback(() => {
    if (loadedEntry) {
      setAmountText(paiseToInputString(loadedEntry.amount));
      setType(loadedEntry.type);
      setCategory(loadedEntry.category);
      setNote(loadedEntry.note ?? '');
      setPaymentMode(loadedEntry.payment_mode ?? 'upi');
    }
    setDateText(todayIso);
    setFormError(null);
    setIsRepeatMode(true);
  }, [loadedEntry, todayIso]);

  const confirmDelete = useCallback(() => {
    if (!isValidEditId || parsedId === null) {
      return;
    }

    Alert.alert(
      'Delete transaction?',
      'This will permanently remove this entry.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              try {
                setIsSubmitting(true);
                await deleteExpense(db, parsedId);
                if (loadedEntry) {
                  setLastDeletedExpense(loadedEntry);
                }
                Keyboard.dismiss();
                router.back();
              } catch (err) {
                setFormError(
                  err instanceof Error
                    ? err.message
                    : 'Failed to delete transaction.'
                );
                setIsSubmitting(false);
              }
            })();
          },
        },
      ]
    );
  }, [db, isValidEditId, parsedId, loadedEntry]);

  if (isLoading) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.centerState}>
          <ActivityIndicator size="large" color={theme.colors.accent} />
        </View>
      </SafeAreaView>
    );
  }

  if (loadError) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.centerState}>
          <Text style={styles.loadErrorText}>{loadError}</Text>
          <AppButton
            label="Go Back"
            onPress={() => router.back()}
            style={styles.goBackButton}
          />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.header}>
          <Pressable
            onPress={() => {
              Keyboard.dismiss();
              router.back();
            }}
            style={({ pressed }) => [
              styles.backButton,
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <ChevronLeft
              size={22}
              color={theme.colors.textPrimary}
              strokeWidth={2}
            />
            <Text style={styles.backButtonText}>Back</Text>
          </Pressable>
          <Text style={styles.headerTitle}>
            {isEditing
              ? 'Edit Transaction'
              : isRepeatMode
                ? 'Repeat Transaction'
                : 'Add Transaction'}
          </Text>
          <View style={styles.headerSpacer} />
        </View>

        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.toggleRow}>
            <Pressable
              onPress={() => handleTypeChange('expense')}
              style={({ pressed }) => [
                styles.toggleButton,
                type === 'expense' && styles.toggleButtonActive,
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityState={{ selected: type === 'expense' }}
            >
              {type === 'expense' ? (
                <LinearGradient
                  colors={theme.gradients.expense}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={StyleSheet.absoluteFill}
                />
              ) : null}
              <Text
                style={[
                  styles.toggleText,
                  type === 'expense' && styles.toggleTextActive,
                ]}
              >
                Expense
              </Text>
            </Pressable>

            <Pressable
              onPress={() => handleTypeChange('income')}
              style={({ pressed }) => [
                styles.toggleButton,
                type === 'income' && styles.toggleButtonActive,
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityState={{ selected: type === 'income' }}
            >
              {type === 'income' ? (
                <LinearGradient
                  colors={theme.gradients.income}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={StyleSheet.absoluteFill}
                />
              ) : null}
              <Text
                style={[
                  styles.toggleText,
                  type === 'income' && styles.toggleTextActive,
                ]}
              >
                Income
              </Text>
            </Pressable>
          </View>

          <View style={styles.heroAmountBlock}>
            <Text style={styles.heroAmountLabel}>AMOUNT</Text>
            <View style={styles.amountInputWrap}>
              <Text style={styles.currencyPrefix}>₹</Text>
              <TextInput
                value={amountText}
                onChangeText={(text) => {
                  setAmountText(text);
                  if (formError) setFormError(null);
                }}
                placeholder="0"
                placeholderTextColor={theme.colors.textMuted}
                selectionColor={theme.colors.accent}
                cursorColor={theme.colors.accent}
                keyboardAppearance={keyboardAppearance}
                keyboardType="decimal-pad"
                style={styles.amountInput}
                editable={!isSubmitting}
              />
            </View>
          </View>

          <Text style={styles.label}>CATEGORY</Text>
          <View style={styles.chipGrid}>
            {categories.map((cat) => (
              <Chip
                key={cat}
                label={cat}
                active={cat === category}
                disabled={isSubmitting}
                onPress={() => {
                  setCategory(cat);
                  if (formError) setFormError(null);
                }}
              />
            ))}
          </View>

          <Text style={styles.label}>PAYMENT MODE</Text>
          <View style={styles.modeRow}>
            {PAYMENT_MODES.map((mode) => {
              const selected = paymentMode === mode.value;
              return (
                <Pressable
                  key={mode.value}
                  onPress={() => setPaymentMode(mode.value)}
                  disabled={isSubmitting}
                  style={({ pressed }) => [
                    styles.modeButton,
                    selected && styles.modeButtonSelected,
                    pressed && styles.pressed,
                  ]}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                >
                  <Text
                    style={[
                      styles.modeText,
                      selected && styles.modeTextSelected,
                    ]}
                  >
                    {mode.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={styles.label}>DATE (YYYY-MM-DD)</Text>
          <View style={styles.dateRow}>
            <Pressable
              onPress={() => {
                setDateText(todayIso);
                if (formError) setFormError(null);
              }}
              disabled={isSubmitting}
              style={({ pressed }) => [
                styles.quickDateButton,
                dateText === todayIso && styles.modeButtonSelected,
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityState={{ selected: dateText === todayIso }}
            >
              <Text
                style={[
                  styles.modeText,
                  dateText === todayIso && styles.modeTextSelected,
                ]}
              >
                Today
              </Text>
            </Pressable>
            <Pressable
              onPress={() => {
                setDateText(yesterdayIso);
                if (formError) setFormError(null);
              }}
              disabled={isSubmitting}
              style={({ pressed }) => [
                styles.quickDateButton,
                dateText === yesterdayIso && styles.modeButtonSelected,
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityState={{ selected: dateText === yesterdayIso }}
            >
              <Text
                style={[
                  styles.modeText,
                  dateText === yesterdayIso && styles.modeTextSelected,
                ]}
              >
                Yesterday
              </Text>
            </Pressable>
          </View>
          <TextInput
            value={dateText}
            onChangeText={(text) => {
              setDateText(text);
              if (formError) setFormError(null);
            }}
            placeholder="YYYY-MM-DD"
            placeholderTextColor={theme.colors.textMuted}
            selectionColor={theme.colors.accent}
            cursorColor={theme.colors.accent}
            keyboardAppearance={keyboardAppearance}
            autoCapitalize="none"
            autoCorrect={false}
            style={styles.textInput}
            editable={!isSubmitting}
          />

          <Text style={styles.label}>NOTE (OPTIONAL)</Text>
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder="Note"
            placeholderTextColor={theme.colors.textMuted}
            selectionColor={theme.colors.accent}
            cursorColor={theme.colors.accent}
            keyboardAppearance={keyboardAppearance}
            style={styles.textInput}
            editable={!isSubmitting}
          />

          {budgetAlertCue ? (
            <View
              style={[
                styles.budgetCueBox,
                {
                  borderColor: budgetAlertCue.isOver
                    ? theme.colors.expense
                    : theme.colors.warning,
                },
              ]}
            >
              <Text
                style={[
                  styles.budgetCueText,
                  {
                    color: budgetAlertCue.isOver
                      ? theme.colors.expense
                      : theme.colors.warning,
                  },
                ]}
              >
                {budgetAlertCue.text}
              </Text>
            </View>
          ) : null}

          {formError ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{formError}</Text>
            </View>
          ) : null}

          <AppButton
            label={
              isSubmitting
                ? 'Saving...'
                : isEditing
                  ? 'Update Transaction'
                  : 'Save Transaction'
            }
            onPress={handleSave}
            loading={isSubmitting}
            disabled={isSubmitting}
            style={styles.saveButton}
          />

          {isEditing ? (
            <AppButton
              label="Repeat"
              variant="secondary"
              onPress={handleRepeat}
              disabled={isSubmitting}
              accessibilityLabel="Repeat transaction with today's date"
              style={styles.repeatButton}
            />
          ) : null}

          {isEditing ? (
            <AppButton
              label="Delete Transaction"
              variant="destructive"
              onPress={confirmDelete}
              disabled={isSubmitting}
              style={styles.deleteButton}
            />
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function createStyles(theme: AppTheme) {
  const { colors, spacing, radii, typography, layout } = theme;

  return StyleSheet.create({
    safeArea: {
      flex: 1,
      backgroundColor: colors.bg,
    },
    transparentSafeArea: {
      flex: 1,
      backgroundColor: 'transparent',
    },
    flex: {
      flex: 1,
    },
    pressed: {
      opacity: 0.72,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      backgroundColor: colors.bg,
    },
    backButton: {
      minWidth: 72,
      minHeight: layout.minTouchTarget,
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: spacing.xs,
      gap: 2,
    },
    backButtonText: {
      ...typography.body,
      fontFamily: theme.fonts.semiBold,
      color: colors.textPrimary,
    },
    headerTitle: {
      ...typography.section,
      fontFamily: theme.fonts.bold,
      color: colors.textPrimary,
    },
    headerSpacer: {
      minWidth: 72,
    },
    scrollContent: {
      padding: layout.screenPadding,
      paddingBottom: 40,
    },
    toggleRow: {
      flexDirection: 'row',
      gap: spacing.sm,
      marginBottom: spacing.md,
    },
    toggleButton: {
      flex: 1,
      minHeight: layout.minTouchTarget,
      borderRadius: radii.control,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      overflow: 'hidden',
      alignItems: 'center',
      justifyContent: 'center',
    },
    toggleButtonActive: {
      borderColor: colors.borderSpecular,
    },
    toggleText: {
      ...typography.body,
      fontFamily: theme.fonts.semiBold,
      color: colors.textSecondary,
    },
    toggleTextActive: {
      color: colors.onGradient,
    },
    label: {
      ...typography.sectionLabel,
      color: colors.textSecondary,
      marginTop: spacing.lg,
      marginBottom: spacing.sm,
    },
    heroAmountBlock: {
      alignItems: 'center',
      paddingVertical: spacing.lg,
      gap: spacing.xs,
    },
    heroAmountLabel: {
      ...typography.sectionLabel,
      color: colors.textSecondary,
    },
    amountInputWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 68,
      paddingHorizontal: spacing.md,
    },
    currencyPrefix: {
      fontSize: 30,
      lineHeight: 38,
      color: colors.textMuted,
      marginRight: 6,
      fontFamily: theme.fonts.semiBold,
    },
    amountInput: {
      ...typography.numeric,
      fontFamily: theme.fonts.bold,
      fontSize: 44,
      lineHeight: 52,
      letterSpacing: -1.5,
      minWidth: 110,
      textAlign: 'center',
      color: colors.textPrimary,
      paddingVertical: spacing.xs,
    },
    chipGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
    },
    modeRow: {
      flexDirection: 'row',
      gap: spacing.sm,
    },
    modeButton: {
      flex: 1,
      minHeight: layout.minTouchTarget,
      borderRadius: radii.control,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    modeButtonSelected: {
      backgroundColor: colors.primaryCta,
      borderColor: colors.primaryCta,
    },
    modeText: {
      ...typography.body,
      fontFamily: theme.fonts.medium,
      color: colors.textSecondary,
    },
    modeTextSelected: {
      fontFamily: theme.fonts.semiBold,
      color: colors.onAccent,
    },
    dateRow: {
      flexDirection: 'row',
      gap: spacing.sm,
      marginBottom: spacing.sm,
    },
    quickDateButton: {
      flex: 1,
      minHeight: layout.minTouchTarget,
      borderRadius: radii.control,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    textInput: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radii.control,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      minHeight: layout.minTouchTarget,
      ...typography.body,
      color: colors.textPrimary,
    },
    budgetCueBox: {
      marginTop: spacing.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderRadius: radii.control,
      backgroundColor: colors.surface,
      borderWidth: 1,
    },
    budgetCueText: {
      ...typography.badge,
    },
    errorBox: {
      marginTop: spacing.lg,
      padding: spacing.md,
      borderRadius: radii.control,
      backgroundColor: colors.surfaceElevated,
      borderWidth: 1,
      borderColor: colors.textPrimary,
    },
    errorText: {
      ...typography.meta,
      fontFamily: theme.fonts.medium,
      color: colors.danger,
    },
    saveButton: {
      marginTop: spacing.xl,
    },
    repeatButton: {
      marginTop: spacing.md,
    },
    deleteButton: {
      marginTop: spacing.md,
    },
    centerState: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      padding: spacing.xxl,
    },
    loadErrorText: {
      ...typography.body,
      color: colors.danger,
      textAlign: 'center',
      marginBottom: spacing.lg,
    },
    goBackButton: {
      minWidth: 140,
    },
  });
}
