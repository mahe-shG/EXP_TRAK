import { format, isToday, isValid, isYesterday, parse, parseISO } from 'date-fns';
import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  SectionList,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  AmountText,
  AppButton,
  Card,
  Chip,
  EmptyState,
  ScreenContainer,
  Snackbar,
  useTheme,
} from '../../src/components';
import { AiQuickAddModal } from '../../src/components/AiQuickAddModal';
import {
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
} from '../../src/constants/categories';
import type { AppTheme } from '../../src/constants/theme';
import {
  getMonthTotals,
  listExpenses,
  restoreExpense,
  type Expense,
  type ExpenseFilters,
  type MonthTotals,
} from '../../src/db/expenses';
import { getPendingTotals, type PendingTotals } from '../../src/db/lends';
import { consumeLastDeletedExpense } from '../../src/utils/undo';

interface ExpenseSection {
  title: string;
  date: string;
  data: Expense[];
}

const ALL_CATEGORIES = [
  'All',
  ...Array.from(new Set([...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES])),
];

const UNDO_TIMEOUT_MS = 5000;

function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const parsed = parse(value, 'yyyy-MM-dd', new Date());
  return isValid(parsed) && format(parsed, 'yyyy-MM-dd') === value;
}

function formatDayHeader(isoDate: string): string {
  const parsed = parseISO(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return isoDate;
  }
  if (isToday(parsed)) {
    return `Today, ${format(parsed, 'd MMM')}`;
  }
  if (isYesterday(parsed)) {
    return `Yesterday, ${format(parsed, 'd MMM')}`;
  }
  return format(parsed, 'EEE, d MMM yyyy');
}

function groupExpensesByDay(expenses: Expense[]): ExpenseSection[] {
  const groups = new Map<string, Expense[]>();

  for (const item of expenses) {
    const existing = groups.get(item.date);
    if (existing) {
      existing.push(item);
    } else {
      groups.set(item.date, [item]);
    }
  }

  return Array.from(groups.entries()).map(([date, data]) => ({
    title: formatDayHeader(date),
    date,
    data,
  }));
}

function formatPaymentMode(mode: Expense['payment_mode']): string | null {
  if (!mode) {
    return null;
  }
  return mode === 'upi' ? 'UPI' : mode.charAt(0).toUpperCase() + mode.slice(1);
}

const rowStyles = StyleSheet.create({
  row: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 12,
    paddingHorizontal: 14,
    marginBottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  rowPressed: {
    opacity: 0.75,
  },
  rowLeft: {
    flex: 1,
  },
  category: {
    fontWeight: '600',
  },
  note: {
    marginTop: 2,
  },
  paymentMode: {
    marginTop: 2,
  },
  amount: {
    fontSize: 15,
    fontWeight: '600',
  },
});

const ExpenseRow = React.memo(function ExpenseRow({
  item,
  onPress,
}: {
  item: Expense;
  onPress: (id: number) => void;
}) {
  const { theme } = useTheme();
  const isIncome = item.type === 'income';
  const paymentMode = formatPaymentMode(item.payment_mode);

  return (
    <Pressable
      onPress={() => onPress(item.id)}
      style={({ pressed }) => [
        rowStyles.row,
        {
          backgroundColor: theme.colors.surface,
          borderColor: theme.colors.border,
        },
        pressed && rowStyles.rowPressed,
      ]}
      accessibilityRole="button"
    >
      <View style={rowStyles.rowLeft}>
        <Text
          style={[
            theme.typography.body,
            rowStyles.category,
            { color: theme.colors.textPrimary },
          ]}
          numberOfLines={1}
        >
          {item.category}
        </Text>
        {item.note ? (
          <Text
            style={[
              theme.typography.meta,
              rowStyles.note,
              { color: theme.colors.textSecondary },
            ]}
            numberOfLines={1}
          >
            {item.note}
          </Text>
        ) : null}
        {paymentMode ? (
          <Text
            style={[
              theme.typography.badge,
              rowStyles.paymentMode,
              { color: theme.colors.textSecondary },
            ]}
          >
            {paymentMode}
          </Text>
        ) : null}
      </View>
      <AmountText
        paise={item.amount}
        tone={isIncome ? 'income' : 'expense'}
        signed
        style={rowStyles.amount}
      />
    </Pressable>
  );
});

const INITIAL_TOTALS: MonthTotals = {
  spent: 0,
  income: 0,
  balance: 0,
};

const INITIAL_LENT_TOTALS: PendingTotals = {
  owedToMe: 0,
  owedByMe: 0,
  owedToMePeopleCount: 0,
  owedByMePeopleCount: 0,
  overdueCount: 0,
};

export default function HomeScreen() {
  const db = useSQLiteContext();
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const [totals, setTotals] = useState<MonthTotals>(INITIAL_TOTALS);
  const [lentTotals, setLentTotals] = useState<PendingTotals>(INITIAL_LENT_TOTALS);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [showDateFilter, setShowDateFilter] = useState(false);

  const [pendingUndo, setPendingUndo] = useState<Expense | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [aiQuickAddVisible, setAiQuickAddVisible] = useState(false);

  const now = new Date();
  const currentMonth = format(now, 'yyyy-MM');
  const currentMonthLabel = format(now, 'MMMM yyyy');

  const trimmedStart = startDate.trim();
  const trimmedEnd = endDate.trim();
  const startValid = !trimmedStart || isValidIsoDate(trimmedStart);
  const endValid = !trimmedEnd || isValidIsoDate(trimmedEnd);
  const rangeOrderValid =
    !(trimmedStart && trimmedEnd && startValid && endValid) ||
    trimmedStart <= trimmedEnd;

  let dateFilterError: string | null = null;
  if (!startValid) {
    dateFilterError = 'Start date must be a valid YYYY-MM-DD date.';
  } else if (!endValid) {
    dateFilterError = 'End date must be a valid YYYY-MM-DD date.';
  } else if (!rangeOrderValid) {
    dateFilterError = 'Start date must be on or before end date.';
  }

  const hasDateRange = Boolean(trimmedStart || trimmedEnd);
  const hasActiveFilters = Boolean(
    searchQuery.trim() || selectedCategory !== 'All' || hasDateRange
  );

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) {
        clearTimeout(undoTimerRef.current);
      }
    };
  }, []);

  useFocusEffect(
    useCallback(() => {
      const deleted = consumeLastDeletedExpense();
      if (deleted) {
        if (undoTimerRef.current) {
          clearTimeout(undoTimerRef.current);
        }
        setPendingUndo(deleted);
        undoTimerRef.current = setTimeout(() => {
          setPendingUndo(null);
          undoTimerRef.current = null;
        }, UNDO_TIMEOUT_MS);
      }

      setRefreshTick((t) => t + 1);
    }, [])
  );

  useEffect(() => {
    if (refreshTick === 0) {
      return;
    }

    let active = true;

    const filters: ExpenseFilters = {};
    if (hasDateRange && !dateFilterError) {
      if (trimmedStart) {
        filters.startDate = trimmedStart;
      }
      if (trimmedEnd) {
        filters.endDate = trimmedEnd;
      }
    } else if (!hasDateRange) {
      filters.month = currentMonth;
    }

    if (selectedCategory !== 'All') {
      filters.category = selectedCategory;
    }

    const trimmedSearch = searchQuery.trim();
    if (trimmedSearch) {
      filters.search = trimmedSearch;
    }

    (async () => {
      try {
        if (active) {
          setError(null);
        }

        const totalsPromise = getMonthTotals(db, currentMonth);
        const lentTotalsPromise = getPendingTotals(db);
        const shouldQueryExpenses = !hasDateRange || !dateFilterError;
        const expensesPromise = shouldQueryExpenses
          ? listExpenses(db, filters)
          : null;

        const [nextTotals, nextLentTotals, nextExpenses] = await Promise.all([
          totalsPromise,
          lentTotalsPromise,
          expensesPromise ?? Promise.resolve(null),
        ]);

        if (active) {
          setTotals(nextTotals);
          setLentTotals(nextLentTotals);
          if (nextExpenses !== null) {
            setExpenses(nextExpenses);
          }
        }
      } catch (err) {
        if (active) {
          const message =
            err instanceof Error
              ? err.message
              : 'Failed to load transactions.';
          setError(message);
        }
      } finally {
        if (active) {
          setHasLoaded(true);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [
    db,
    refreshTick,
    currentMonth,
    searchQuery,
    selectedCategory,
    trimmedStart,
    trimmedEnd,
    hasDateRange,
    dateFilterError,
  ]);

  const handleRetry = useCallback(() => {
    setRefreshTick((t) => t + 1);
  }, []);

  const handleClearFilters = useCallback(() => {
    setSearchQuery('');
    setSelectedCategory('All');
    setStartDate('');
    setEndDate('');
    setShowDateFilter(false);
  }, []);

  const handleOpenAiQuickAdd = useCallback(() => {
    setAiQuickAddVisible(true);
  }, []);

  const handleCloseAiQuickAdd = useCallback(() => {
    setAiQuickAddVisible(false);
  }, []);

  const handleAiQuickAddSaved = useCallback(() => {
    setRefreshTick((t) => t + 1);
  }, []);

  const handleUndo = useCallback(async () => {
    if (!pendingUndo) {
      return;
    }

    const recordToRestore = pendingUndo;
    if (undoTimerRef.current) {
      clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    setPendingUndo(null);

    try {
      await restoreExpense(db, recordToRestore);
      setRefreshTick((t) => t + 1);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to restore transaction.'
      );
    }
  }, [db, pendingUndo]);

  const sections = useMemo(() => groupExpensesByDay(expenses), [expenses]);

  const keyExtractor = useCallback((item: Expense) => String(item.id), []);

  const handleRowPress = useCallback((id: number) => {
    router.push({ pathname: '/add-expense', params: { id: String(id) } });
  }, []);

  const renderItem = useCallback(
    ({ item }: { item: Expense }) => (
      <ExpenseRow item={item} onPress={handleRowPress} />
    ),
    [handleRowPress]
  );

  const renderSectionHeader = useCallback(
    ({ section }: { section: ExpenseSection }) => (
      <Text style={styles.sectionHeader}>{section.title}</Text>
    ),
    [styles]
  );

  const listHeaderElement = useMemo(
    () => (
      <View>
        <Card style={styles.summaryCard}>
          <Text style={styles.monthLabel}>
            {currentMonthLabel} (current month)
          </Text>
          <Text style={styles.balanceLabel}>Balance</Text>
          <AmountText
            paise={totals.balance}
            tone={totals.balance < 0 ? 'expense' : 'neutral'}
            fit
            style={styles.balanceValue}
          />
          <View style={styles.summaryRow}>
            <View style={styles.summaryCol}>
              <Text style={styles.statLabel}>Spent</Text>
              <AmountText
                paise={totals.spent}
                tone="expense"
                style={styles.statValue}
              />
            </View>
            <View style={styles.summaryDivider} />
            <View style={styles.summaryCol}>
              <Text style={styles.statLabel}>Income</Text>
              <AmountText
                paise={totals.income}
                tone="income"
                style={styles.statValue}
              />
            </View>
          </View>
        </Card>

        <View style={styles.aiAddRow}>
          <Chip label="AI Add" active onPress={handleOpenAiQuickAdd} />
          <Text style={styles.aiAddHint} numberOfLines={1}>
            Describe it, then confirm before saving
          </Text>
        </View>

        {lentTotals.owedToMe > 0 || lentTotals.owedByMe > 0 ? (
          <Pressable
            onPress={() => router.navigate('/(tabs)/lent')}
            accessibilityRole="button"
            accessibilityLabel="View lent and borrowed ledger"
            style={({ pressed }) => [
              styles.lentPill,
              { opacity: pressed ? 0.8 : 1 },
            ]}
          >
            <Text style={styles.lentPillText} numberOfLines={1}>
              {lentTotals.owedToMe > 0 ? (
                <>
                  {'Owed to you '}
                  <AmountText
                    paise={lentTotals.owedToMe}
                    tone="income"
                    respectMask
                    style={styles.lentPillAmount}
                  />
                </>
              ) : null}
              {lentTotals.owedToMe > 0 && lentTotals.owedByMe > 0 ? '  •  ' : null}
              {lentTotals.owedByMe > 0 ? (
                <>
                  {'You owe '}
                  <AmountText
                    paise={lentTotals.owedByMe}
                    tone="expense"
                    respectMask
                    style={styles.lentPillAmount}
                  />
                </>
              ) : null}
            </Text>
          </Pressable>
        ) : null}

        <View style={styles.filterSection}>
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search by note..."
            placeholderTextColor={theme.colors.textSecondary}
            style={styles.searchInput}
            clearButtonMode="while-editing"
            autoCapitalize="none"
            autoCorrect={false}
          />

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipsScroll}
            keyboardShouldPersistTaps="handled"
          >
            {ALL_CATEGORIES.map((cat) => (
              <Chip
                key={cat}
                label={cat}
                active={cat === selectedCategory}
                onPress={() => setSelectedCategory(cat)}
              />
            ))}
          </ScrollView>

          <View style={styles.filterActionsRow}>
            <Chip
              label={showDateFilter ? 'Hide Date Range' : 'Date Range'}
              active={hasDateRange}
              onPress={() => setShowDateFilter((prev) => !prev)}
            />
            {hasActiveFilters ? (
              <Chip label="Clear" onPress={handleClearFilters} />
            ) : null}
          </View>

          {showDateFilter ? (
            <View style={styles.dateInputsWrap}>
              <View style={styles.dateInputsRow}>
                <View style={styles.dateInputCol}>
                  <Text style={styles.dateInputLabel}>
                    Start (YYYY-MM-DD)
                  </Text>
                  <TextInput
                    value={startDate}
                    onChangeText={setStartDate}
                    placeholder="2026-12-01"
                    placeholderTextColor={theme.colors.textSecondary}
                    style={styles.dateInput}
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                </View>
                <View style={styles.dateInputCol}>
                  <Text style={styles.dateInputLabel}>End (YYYY-MM-DD)</Text>
                  <TextInput
                    value={endDate}
                    onChangeText={setEndDate}
                    placeholder="2026-12-31"
                    placeholderTextColor={theme.colors.textSecondary}
                    style={styles.dateInput}
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                </View>
              </View>
              {dateFilterError ? (
                <Text style={styles.filterErrorText}>{dateFilterError}</Text>
              ) : null}
            </View>
          ) : null}
        </View>
      </View>
    ),
    [
      currentMonthLabel,
      totals,
      lentTotals,
      searchQuery,
      selectedCategory,
      showDateFilter,
      hasDateRange,
      hasActiveFilters,
      handleClearFilters,
      handleOpenAiQuickAdd,
      startDate,
      endDate,
      dateFilterError,
      styles,
      theme.colors.textSecondary,
    ]
  );

  const renderEmpty = useCallback(() => {
    if (!hasLoaded) {
      return (
        <View style={styles.centerState}>
          <ActivityIndicator size="large" color={theme.colors.accent} />
        </View>
      );
    }

    if (error) {
      return (
        <View style={styles.centerState}>
          <Text style={styles.errorText}>{error}</Text>
          <AppButton label="Retry" onPress={handleRetry} />
        </View>
      );
    }

    if (hasActiveFilters) {
      return (
        <EmptyState
          style={styles.emptyState}
          title="No matching transactions"
          subtitle="Try adjusting your search or tap Clear to reset filters."
        />
      );
    }

    return (
      <EmptyState
        style={styles.emptyState}
        title="No transactions this month"
        subtitle="Tap the + button to add your first expense or income."
      />
    );
  }, [hasLoaded, error, handleRetry, hasActiveFilters, styles, theme.colors.accent]);

  const handleAddPress = useCallback(() => {
    router.push('/add-expense');
  }, []);

  return (
    <ScreenContainer padded={false} edges={['left', 'right']}>
      <SectionList
        style={styles.list}
        sections={sections}
        keyExtractor={keyExtractor}
        renderItem={renderItem}
        renderSectionHeader={renderSectionHeader}
        ListHeaderComponent={listHeaderElement}
        ListEmptyComponent={renderEmpty}
        contentContainerStyle={[
          styles.listContent,
          pendingUndo !== null && styles.listContentWithSnackbar,
        ]}
        stickySectionHeadersEnabled={false}
        keyboardShouldPersistTaps="handled"
      />

      <Snackbar
        visible={pendingUndo !== null}
        message="Entry deleted"
        actionLabel="Undo"
        onAction={handleUndo}
      />

      <Pressable
        onPress={handleAddPress}
        style={({ pressed }) => [
          styles.fab,
          pendingUndo !== null && styles.fabRaised,
          pressed && styles.fabPressed,
        ]}
        accessibilityRole="button"
        accessibilityLabel="Add expense"
      >
        <Text style={styles.fabText}>+</Text>
      </Pressable>

      <AiQuickAddModal
        visible={aiQuickAddVisible}
        onRequestClose={handleCloseAiQuickAdd}
        onSaved={handleAiQuickAddSaved}
      />
    </ScreenContainer>
  );
}

function createStyles(theme: AppTheme) {
  const { colors, spacing, radii, typography, layout } = theme;

  return StyleSheet.create({
    list: {
      flex: 1,
    },
    listContent: {
      paddingHorizontal: layout.screenPadding,
      paddingTop: spacing.lg,
      paddingBottom: layout.bottomListPadding,
      flexGrow: 1,
    },
    listContentWithSnackbar: {
      paddingBottom: layout.bottomListPadding + 60,
    },
    summaryCard: {
      marginBottom: spacing.md,
    },
    aiAddRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      marginBottom: spacing.md,
    },
    aiAddHint: {
      ...typography.meta,
      color: colors.textSecondary,
      flex: 1,
    },
    monthLabel: {
      ...typography.meta,
      color: colors.textSecondary,
      marginBottom: spacing.sm,
    },
    balanceLabel: {
      ...typography.meta,
      color: colors.textSecondary,
    },
    balanceValue: {
      ...typography.hero,
      marginTop: 2,
      marginBottom: spacing.lg,
    },
    summaryRow: {
      flexDirection: 'row',
      alignItems: 'center',
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
      paddingTop: spacing.md,
    },
    summaryCol: {
      flex: 1,
    },
    summaryDivider: {
      width: StyleSheet.hairlineWidth,
      height: 36,
      backgroundColor: colors.border,
      marginHorizontal: spacing.md,
    },
    statLabel: {
      ...typography.badge,
      color: colors.textSecondary,
      marginBottom: 2,
    },
    statValue: {
      ...typography.section,
    },
    lentPill: {
      minHeight: layout.minTouchTarget,
      borderRadius: radii.control,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      paddingHorizontal: spacing.md,
      justifyContent: 'center',
      marginBottom: spacing.md,
    },
    lentPillText: {
      ...typography.meta,
      color: colors.textSecondary,
    },
    lentPillAmount: {
      ...typography.meta,
      fontWeight: '600',
    },
    filterSection: {
      marginBottom: spacing.sm,
    },
    searchInput: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radii.control,
      paddingHorizontal: 14,
      paddingVertical: spacing.md,
      minHeight: layout.minTouchTarget,
      ...typography.body,
      color: colors.textPrimary,
      marginBottom: spacing.md,
    },
    chipsScroll: {
      gap: spacing.sm,
      paddingBottom: spacing.md,
    },
    filterActionsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    dateInputsWrap: {
      marginTop: spacing.md,
    },
    dateInputsRow: {
      flexDirection: 'row',
      gap: spacing.sm,
    },
    dateInputCol: {
      flex: 1,
    },
    dateInputLabel: {
      ...typography.badge,
      color: colors.textSecondary,
      marginBottom: spacing.xs,
    },
    dateInput: {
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
    filterErrorText: {
      ...typography.badge,
      color: colors.danger,
      marginTop: spacing.xs,
    },
    sectionHeader: {
      ...typography.meta,
      fontWeight: '600',
      color: colors.textSecondary,
      marginTop: spacing.sm,
      marginBottom: spacing.xs,
      paddingHorizontal: spacing.xs,
    },
    centerState: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: 36,
      paddingHorizontal: spacing.xxl,
    },
    emptyState: {
      paddingVertical: 36,
    },
    errorText: {
      ...typography.body,
      color: colors.danger,
      textAlign: 'center',
      marginBottom: spacing.md,
    },
    fab: {
      position: 'absolute',
      right: spacing.xl,
      bottom: spacing.xl,
      width: layout.fabSize,
      height: layout.fabSize,
      borderRadius: layout.fabSize / 2,
      backgroundColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center',
      elevation: 4,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.25,
      shadowRadius: 4,
    },
    fabRaised: {
      bottom: spacing.xl + 68,
    },
    fabPressed: {
      opacity: 0.85,
    },
    fabText: {
      color: colors.onAccent,
      fontSize: 30,
      lineHeight: 32,
      fontWeight: '400',
    },
  });
}
