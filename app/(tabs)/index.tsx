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
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
} from '../../src/constants/categories';
import {
  getMonthTotals,
  listExpenses,
  restoreExpense,
  type Expense,
  type ExpenseFilters,
  type MonthTotals,
} from '../../src/db/expenses';
import { formatINR } from '../../src/utils/money';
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

const ExpenseRow = React.memo(function ExpenseRow({
  item,
  onPress,
}: {
  item: Expense;
  onPress: (id: number) => void;
}) {
  const isIncome = item.type === 'income';
  const paymentMode = formatPaymentMode(item.payment_mode);

  return (
    <Pressable
      onPress={() => onPress(item.id)}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
      accessibilityRole="button"
    >
      <View style={styles.rowLeft}>
        <Text style={styles.category}>{item.category}</Text>
        {item.note ? (
          <Text style={styles.note} numberOfLines={1}>
            {item.note}
          </Text>
        ) : null}
        {paymentMode ? (
          <Text style={styles.paymentMode}>{paymentMode}</Text>
        ) : null}
      </View>
      <Text
        style={[
          styles.amount,
          isIncome ? styles.incomeText : styles.expenseText,
        ]}
      >
        {isIncome ? '+' : '-'}
        {formatINR(item.amount)}
      </Text>
    </Pressable>
  );
});

const INITIAL_TOTALS: MonthTotals = {
  spent: 0,
  income: 0,
  balance: 0,
};

export default function HomeScreen() {
  const db = useSQLiteContext();
  const [totals, setTotals] = useState<MonthTotals>(INITIAL_TOTALS);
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
        const shouldQueryExpenses = !hasDateRange || !dateFilterError;
        const expensesPromise = shouldQueryExpenses
          ? listExpenses(db, filters)
          : null;

        const nextTotals = await totalsPromise;
        const nextExpenses = expensesPromise ? await expensesPromise : null;

        if (active) {
          setTotals(nextTotals);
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
    []
  );

  const listHeaderElement = useMemo(
    () => (
      <View>
        <View style={styles.summaryCard}>
          <Text style={styles.monthLabel}>{currentMonthLabel} (current month)</Text>
          <Text style={styles.balanceLabel}>Balance</Text>
          <Text
            style={[
              styles.balanceValue,
              totals.balance < 0 ? styles.expenseText : styles.balancePositive,
            ]}
          >
            {formatINR(totals.balance)}
          </Text>
          <View style={styles.summaryRow}>
            <View style={styles.summaryCol}>
              <Text style={styles.statLabel}>Spent</Text>
              <Text style={[styles.statValue, styles.expenseText]}>
                {formatINR(totals.spent)}
              </Text>
            </View>
            <View style={styles.summaryDivider} />
            <View style={styles.summaryCol}>
              <Text style={styles.statLabel}>Income</Text>
              <Text style={[styles.statValue, styles.incomeText]}>
                {formatINR(totals.income)}
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.filterSection}>
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search by note..."
            placeholderTextColor="#9CA3AF"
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
            {ALL_CATEGORIES.map((cat) => {
              const selected = cat === selectedCategory;
              return (
                <Pressable
                  key={cat}
                  onPress={() => setSelectedCategory(cat)}
                  style={[styles.chip, selected && styles.chipSelected]}
                  accessibilityRole="button"
                >
                  <Text
                    style={[
                      styles.chipText,
                      selected && styles.chipTextSelected,
                    ]}
                  >
                    {cat}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <View style={styles.filterActionsRow}>
            <Pressable
              onPress={() => setShowDateFilter((prev) => !prev)}
              style={[
                styles.dateToggleButton,
                hasDateRange && styles.dateToggleActive,
              ]}
              accessibilityRole="button"
            >
              <Text
                style={[
                  styles.dateToggleText,
                  hasDateRange && styles.chipTextSelected,
                ]}
              >
                {showDateFilter ? 'Hide Date Range' : 'Date Range'}
              </Text>
            </Pressable>

            {hasActiveFilters ? (
              <Pressable
                onPress={handleClearFilters}
                style={styles.clearButton}
                accessibilityRole="button"
              >
                <Text style={styles.clearButtonText}>Clear</Text>
              </Pressable>
            ) : null}
          </View>

          {showDateFilter ? (
            <View style={styles.dateInputsWrap}>
              <View style={styles.dateInputsRow}>
                <View style={styles.dateInputCol}>
                  <Text style={styles.dateInputLabel}>Start (YYYY-MM-DD)</Text>
                  <TextInput
                    value={startDate}
                    onChangeText={setStartDate}
                    placeholder="2026-12-01"
                    placeholderTextColor="#9CA3AF"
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
                    placeholderTextColor="#9CA3AF"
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
      searchQuery,
      selectedCategory,
      showDateFilter,
      hasDateRange,
      hasActiveFilters,
      handleClearFilters,
      startDate,
      endDate,
      dateFilterError,
    ]
  );

  const renderEmpty = useCallback(() => {
    if (!hasLoaded) {
      return (
        <View style={styles.centerState}>
          <ActivityIndicator size="large" color="#111827" />
        </View>
      );
    }

    if (error) {
      return (
        <View style={styles.centerState}>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable
            onPress={handleRetry}
            style={styles.retryButton}
            accessibilityRole="button"
          >
            <Text style={styles.retryText}>Retry</Text>
          </Pressable>
        </View>
      );
    }

    if (hasActiveFilters) {
      return (
        <View style={styles.centerState}>
          <Text style={styles.emptyTitle}>No matching transactions</Text>
          <Text style={styles.emptySubtitle}>
            Try adjusting your search or tap Clear to reset filters.
          </Text>
        </View>
      );
    }

    return (
      <View style={styles.centerState}>
        <Text style={styles.emptyTitle}>No transactions this month</Text>
        <Text style={styles.emptySubtitle}>
          Tap the + button to add your first expense or income.
        </Text>
      </View>
    );
  }, [hasLoaded, error, handleRetry, hasActiveFilters]);

  const handleAddPress = useCallback(() => {
    router.push('/add-expense');
  }, []);

  return (
    <View style={styles.container}>
      <SectionList
        sections={sections}
        keyExtractor={keyExtractor}
        renderItem={renderItem}
        renderSectionHeader={renderSectionHeader}
        ListHeaderComponent={listHeaderElement}
        ListEmptyComponent={renderEmpty}
        contentContainerStyle={[
          styles.listContent,
          pendingUndo && styles.listContentWithSnackbar,
        ]}
        stickySectionHeadersEnabled={false}
        keyboardShouldPersistTaps="handled"
      />

      {pendingUndo ? (
        <View style={styles.snackbar}>
          <Text style={styles.snackbarText}>Entry deleted</Text>
          <Pressable
            onPress={handleUndo}
            style={styles.undoButton}
            accessibilityRole="button"
          >
            <Text style={styles.undoButtonText}>Undo</Text>
          </Pressable>
        </View>
      ) : null}

      <Pressable
        onPress={handleAddPress}
        style={({ pressed }) => [
          styles.fab,
          pendingUndo && styles.fabRaised,
          pressed && styles.fabPressed,
        ]}
        accessibilityRole="button"
        accessibilityLabel="Add expense"
      >
        <Text style={styles.fabText}>+</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F5F6F8',
  },
  listContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 96,
    flexGrow: 1,
  },
  listContentWithSnackbar: {
    paddingBottom: 156,
  },
  summaryCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    marginBottom: 14,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
  },
  monthLabel: {
    fontSize: 13,
    fontWeight: '500',
    color: '#6B7280',
    marginBottom: 8,
  },
  balanceLabel: {
    fontSize: 13,
    color: '#6B7280',
  },
  balanceValue: {
    fontSize: 28,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    marginTop: 2,
    marginBottom: 16,
  },
  balancePositive: {
    color: '#111827',
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#E5E7EB',
    paddingTop: 12,
  },
  summaryCol: {
    flex: 1,
  },
  summaryDivider: {
    width: StyleSheet.hairlineWidth,
    height: 36,
    backgroundColor: '#E5E7EB',
    marginHorizontal: 12,
  },
  statLabel: {
    fontSize: 12,
    color: '#6B7280',
    marginBottom: 2,
  },
  statValue: {
    fontSize: 16,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  filterSection: {
    marginBottom: 10,
  },
  searchInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    minHeight: 46,
    fontSize: 15,
    color: '#111827',
    marginBottom: 10,
  },
  chipsScroll: {
    gap: 8,
    paddingBottom: 10,
  },
  chip: {
    minHeight: 38,
    paddingHorizontal: 14,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipSelected: {
    backgroundColor: '#111827',
    borderColor: '#111827',
  },
  chipText: {
    fontSize: 13,
    fontWeight: '500',
    color: '#374151',
  },
  chipTextSelected: {
    color: '#FFFFFF',
  },
  filterActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dateToggleButton: {
    minHeight: 38,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateToggleActive: {
    backgroundColor: '#111827',
    borderColor: '#111827',
  },
  dateToggleText: {
    fontSize: 13,
    fontWeight: '500',
    color: '#374151',
  },
  clearButton: {
    minHeight: 38,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: '#E5E7EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearButtonText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#111827',
  },
  dateInputsWrap: {
    marginTop: 10,
  },
  dateInputsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  dateInputCol: {
    flex: 1,
  },
  dateInputLabel: {
    fontSize: 12,
    fontWeight: '500',
    color: '#6B7280',
    marginBottom: 4,
  },
  dateInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 44,
    fontSize: 14,
    color: '#111827',
  },
  filterErrorText: {
    fontSize: 12,
    fontWeight: '500',
    color: '#DC2626',
    marginTop: 6,
  },
  sectionHeader: {
    fontSize: 13,
    fontWeight: '600',
    color: '#6B7280',
    marginTop: 8,
    marginBottom: 6,
    paddingHorizontal: 4,
  },
  row: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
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
    fontSize: 15,
    fontWeight: '600',
    color: '#111827',
  },
  note: {
    fontSize: 13,
    color: '#4B5563',
    marginTop: 2,
  },
  paymentMode: {
    fontSize: 12,
    color: '#6B7280',
    marginTop: 2,
  },
  amount: {
    fontSize: 15,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  expenseText: {
    color: '#DC2626',
  },
  incomeText: {
    color: '#16A34A',
  },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 36,
    paddingHorizontal: 24,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#111827',
    marginBottom: 6,
    textAlign: 'center',
  },
  emptySubtitle: {
    fontSize: 14,
    color: '#6B7280',
    textAlign: 'center',
  },
  errorText: {
    fontSize: 14,
    color: '#DC2626',
    textAlign: 'center',
    marginBottom: 12,
  },
  retryButton: {
    minHeight: 48,
    paddingHorizontal: 20,
    borderRadius: 10,
    backgroundColor: '#111827',
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
  },
  snackbar: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 16,
    minHeight: 52,
    borderRadius: 12,
    backgroundColor: '#1F2937',
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    elevation: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
  },
  snackbarText: {
    fontSize: 14,
    fontWeight: '500',
    color: '#F9FAFB',
  },
  undoButton: {
    minHeight: 44,
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
  undoButtonText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#93C5FD',
    textTransform: 'uppercase',
  },
  fab: {
    position: 'absolute',
    right: 20,
    bottom: 20,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#111827',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
  },
  fabRaised: {
    bottom: 84,
  },
  fabPressed: {
    opacity: 0.85,
  },
  fabText: {
    color: '#FFFFFF',
    fontSize: 30,
    lineHeight: 32,
    fontWeight: '400',
  },
});
