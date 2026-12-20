import { format, isToday, isValid, isYesterday, parse, parseISO } from 'date-fns';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronRight,
  Eye,
  EyeOff,
  Plus,
  Search,
  Sparkles,
} from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  SectionList,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated, {
  FadeInDown,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AmountText,
  AppButton,
  CategoryIconBadge,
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

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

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

function lightHaptic(): void {
  if (Platform.OS === 'web') {
    return;
  }
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {
    // Ignore on devices without haptics.
  });
}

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
    return 'Today';
  }
  if (isYesterday(parsed)) {
    return 'Yesterday';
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
    minHeight: 62,
    paddingVertical: 11,
    paddingHorizontal: 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  rowPressed: {
    opacity: 0.7,
  },
  rowCenter: {
    flex: 1,
    gap: 2,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  amount: {
    fontSize: 15,
  },
});

const ExpenseRow = React.memo(function ExpenseRow({
  item,
  index,
  isFirstInSection,
  onPress,
}: {
  item: Expense;
  index: number;
  isFirstInSection: boolean;
  onPress: (id: number) => void;
}) {
  const { theme } = useTheme();
  const reducedMotion = useReducedMotion();
  const isIncome = item.type === 'income';
  const paymentMode = formatPaymentMode(item.payment_mode);
  const subtitle = [item.note?.trim(), paymentMode].filter(Boolean).join(' · ');

  const entering = reducedMotion
    ? undefined
    : FadeInDown.duration(240).delay(Math.min(index, 8) * 28);

  return (
    <Animated.View entering={entering}>
      <Pressable
        onPress={() => onPress(item.id)}
        style={({ pressed }) => [
          rowStyles.row,
          !isFirstInSection && {
            borderTopWidth: StyleSheet.hairlineWidth,
            borderTopColor: theme.colors.borderHairline,
          },
          pressed && rowStyles.rowPressed,
        ]}
        accessibilityRole="button"
      >
        <CategoryIconBadge category={item.category} />

        <View style={rowStyles.rowCenter}>
          <Text
            style={[theme.typography.body, { color: theme.colors.textPrimary }]}
            numberOfLines={1}
          >
            {item.category}
          </Text>
          {subtitle ? (
            <View style={rowStyles.metaRow}>
              <Text
                style={[
                  theme.typography.meta,
                  { color: theme.colors.textSecondary, flexShrink: 1 },
                ]}
                numberOfLines={1}
              >
                {subtitle}
              </Text>
            </View>
          ) : null}
        </View>

        <AmountText
          paise={item.amount}
          tone={isIncome ? 'income' : 'expense'}
          signed
          style={rowStyles.amount}
        />
      </Pressable>
    </Animated.View>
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
  const { theme, privacyMask, setPrivacyMask } = useTheme();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const fabScale = useSharedValue(1);
  const styles = useMemo(() => createStyles(theme), [theme]);

  const [totals, setTotals] = useState<MonthTotals>(INITIAL_TOTALS);
  const [lentTotals, setLentTotals] =
    useState<PendingTotals>(INITIAL_LENT_TOTALS);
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

  const fabAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: fabScale.value }],
  }));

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

  const handleTogglePrivacy = useCallback(() => {
    lightHaptic();
    void setPrivacyMask(!privacyMask);
  }, [privacyMask, setPrivacyMask]);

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
    lightHaptic();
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
    ({ item, index }: { item: Expense; index: number }) => (
      <ExpenseRow
        item={item}
        index={index}
        isFirstInSection={index === 0}
        onPress={handleRowPress}
      />
    ),
    [handleRowPress]
  );

  const renderSectionHeader = useCallback(
    ({ section }: { section: ExpenseSection }) => (
      <View style={styles.sectionHeaderWrap}>
        <Text style={styles.sectionHeader}>{section.title}</Text>
      </View>
    ),
    [styles]
  );

  const heroColors: readonly [string, string, string] = theme.isDark
    ? ['#12151C', '#0F1C1A', '#112620']
    : ['#FFFFFF', '#F2FAF7', '#E5F5EE'];

  const listHeaderElement = useMemo(
    () => (
      <View>
        <Animated.View
          entering={reducedMotion ? undefined : FadeInDown.duration(260)}
        >
          <LinearGradient
            colors={heroColors}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.heroCard}
          >
            <View style={styles.heroTopRow}>
              <View>
                <Text style={styles.monthEyebrow}>{currentMonthLabel}</Text>
                <Text style={styles.balanceLabel}>Net Balance</Text>
              </View>
              <Pressable
                onPress={handleTogglePrivacy}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel={
                  privacyMask ? 'Show amounts' : 'Hide amounts'
                }
                style={({ pressed }) => [
                  styles.eyeButton,
                  pressed && { opacity: 0.7 },
                ]}
              >
                {privacyMask ? (
                  <EyeOff
                    size={19}
                    color={theme.colors.textSecondary}
                    strokeWidth={1.8}
                  />
                ) : (
                  <Eye
                    size={19}
                    color={theme.colors.textSecondary}
                    strokeWidth={1.8}
                  />
                )}
              </Pressable>
            </View>

            <AmountText
              paise={totals.balance}
              tone={totals.balance < 0 ? 'expense' : 'neutral'}
              respectMask
              fit
              style={styles.balanceValue}
            />

            <View style={styles.statsRow}>
              <View style={styles.statPill}>
                <View
                  style={[
                    styles.statIconWrap,
                    {
                      backgroundColor: theme.isDark
                        ? 'rgba(16, 185, 129, 0.16)'
                        : 'rgba(5, 150, 105, 0.12)',
                    },
                  ]}
                >
                  <ArrowDownLeft
                    size={15}
                    color={theme.colors.income}
                    strokeWidth={2.2}
                  />
                </View>
                <View style={styles.statTextWrap}>
                  <Text style={styles.statLabel}>Income</Text>
                  <AmountText
                    paise={totals.income}
                    tone="income"
                    respectMask
                    fit
                    style={styles.statValue}
                  />
                </View>
              </View>

              <View style={styles.statPill}>
                <View
                  style={[
                    styles.statIconWrap,
                    {
                      backgroundColor: theme.isDark
                        ? 'rgba(244, 63, 94, 0.16)'
                        : 'rgba(225, 29, 72, 0.12)',
                    },
                  ]}
                >
                  <ArrowUpRight
                    size={15}
                    color={theme.colors.expense}
                    strokeWidth={2.2}
                  />
                </View>
                <View style={styles.statTextWrap}>
                  <Text style={styles.statLabel}>Spent</Text>
                  <AmountText
                    paise={totals.spent}
                    tone="expense"
                    respectMask
                    fit
                    style={styles.statValue}
                  />
                </View>
              </View>
            </View>
          </LinearGradient>
        </Animated.View>

        <Animated.View
          entering={
            reducedMotion ? undefined : FadeInDown.duration(260).delay(50)
          }
          style={styles.quickActionRow}
        >
          <Pressable
            onPress={handleOpenAiQuickAdd}
            accessibilityRole="button"
            accessibilityLabel="AI Quick Add"
            style={({ pressed }) => [
              styles.aiPill,
              pressed && { opacity: 0.78 },
            ]}
          >
            <Sparkles
              size={16}
              color={theme.colors.accent}
              strokeWidth={1.9}
            />
            <Text style={styles.aiPillText}>AI Quick Add</Text>
          </Pressable>
          <Text style={styles.aiAddHint} numberOfLines={1}>
            Parse text & confirm before saving
          </Text>
        </Animated.View>

        {lentTotals.owedToMe > 0 || lentTotals.owedByMe > 0 ? (
          <Pressable
            onPress={() => router.navigate('/(tabs)/lent')}
            accessibilityRole="button"
            accessibilityLabel="View lent and borrowed ledger"
            style={({ pressed }) => [
              styles.lentPill,
              { opacity: pressed ? 0.78 : 1 },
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
              {lentTotals.owedToMe > 0 && lentTotals.owedByMe > 0
                ? '  ·  '
                : null}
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
            <ChevronRight
              size={16}
              color={theme.colors.textSecondary}
              strokeWidth={1.8}
            />
          </Pressable>
        ) : null}

        <View style={styles.filterSection}>
          <View style={styles.searchWrap}>
            <Search
              size={17}
              color={theme.colors.textSecondary}
              strokeWidth={1.8}
            />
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
          </View>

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
      reducedMotion,
      heroColors,
      currentMonthLabel,
      privacyMask,
      handleTogglePrivacy,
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
      theme.colors.accent,
      theme.colors.expense,
      theme.colors.income,
      theme.colors.textSecondary,
      theme.isDark,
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
  }, [
    hasLoaded,
    error,
    handleRetry,
    hasActiveFilters,
    styles,
    theme.colors.accent,
  ]);

  const handleAddPress = useCallback(() => {
    lightHaptic();
    router.push('/add-expense');
  }, []);

  const tabBarClearance = Math.max(insets.bottom, 10) + 78;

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
          { paddingBottom: tabBarClearance + 76 },
          pendingUndo !== null && { paddingBottom: tabBarClearance + 136 },
        ]}
        stickySectionHeadersEnabled={false}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      />

      <Snackbar
        visible={pendingUndo !== null}
        message="Entry deleted"
        actionLabel="Undo"
        onAction={handleUndo}
        bottomOffset={tabBarClearance}
      />

      <AnimatedPressable
        onPress={handleAddPress}
        onPressIn={() => {
          if (!reducedMotion) {
            fabScale.value = withSpring(0.92, theme.motion.springPress);
          }
        }}
        onPressOut={() => {
          if (!reducedMotion) {
            fabScale.value = withSpring(1, theme.motion.springPress);
          }
        }}
        style={[
          styles.fab,
          { bottom: pendingUndo !== null ? tabBarClearance + 64 : tabBarClearance },
          fabAnimatedStyle,
        ]}
        accessibilityRole="button"
        accessibilityLabel="Add expense"
      >
        <Plus size={26} color={theme.colors.onAccent} strokeWidth={2.4} />
      </AnimatedPressable>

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
      paddingTop: spacing.md,
      flexGrow: 1,
    },
    heroCard: {
      borderRadius: radii.card,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.borderHairline,
      padding: spacing.lg,
      marginBottom: spacing.md,
    },
    heroTopRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      marginBottom: spacing.xs,
    },
    monthEyebrow: {
      ...typography.badge,
      color: colors.textSecondary,
      marginBottom: 2,
    },
    balanceLabel: {
      ...typography.meta,
      color: colors.textSecondary,
    },
    eyeButton: {
      width: 48,
      height: 48,
      marginTop: -8,
      marginRight: -8,
      borderRadius: radii.pill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    balanceValue: {
      ...typography.hero,
      letterSpacing: -0.5,
      marginBottom: spacing.lg,
    },
    statsRow: {
      flexDirection: 'row',
      gap: spacing.sm,
    },
    statPill: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      backgroundColor: theme.isDark
        ? 'rgba(255, 255, 255, 0.05)'
        : 'rgba(255, 255, 255, 0.72)',
      borderRadius: radii.control,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.borderHairline,
      paddingVertical: 10,
      paddingHorizontal: 10,
    },
    statIconWrap: {
      width: 30,
      height: 30,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
    },
    statTextWrap: {
      flex: 1,
      minWidth: 0,
    },
    statLabel: {
      ...typography.badge,
      color: colors.textSecondary,
      fontSize: 11,
      marginBottom: 1,
    },
    statValue: {
      ...typography.body,
      fontFamily: theme.fonts.semiBold,
      fontSize: 14,
    },
    quickActionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      marginBottom: spacing.md,
    },
    aiPill: {
      minHeight: 42,
      paddingHorizontal: 14,
      borderRadius: radii.pill,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: theme.isDark
        ? 'rgba(16, 185, 129, 0.14)'
        : 'rgba(5, 150, 105, 0.10)',
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.isDark
        ? 'rgba(16, 185, 129, 0.30)'
        : 'rgba(5, 150, 105, 0.25)',
    },
    aiPillText: {
      ...typography.badge,
      color: colors.accent,
    },
    aiAddHint: {
      ...typography.meta,
      color: colors.textSecondary,
      flex: 1,
    },
    lentPill: {
      minHeight: layout.minTouchTarget,
      borderRadius: radii.control,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.borderHairline,
      backgroundColor: colors.surface,
      paddingHorizontal: spacing.md,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: spacing.md,
    },
    lentPillText: {
      ...typography.meta,
      color: colors.textSecondary,
      flex: 1,
    },
    lentPillAmount: {
      ...typography.meta,
      fontFamily: theme.fonts.semiBold,
    },
    filterSection: {
      marginBottom: spacing.xs,
    },
    searchWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      backgroundColor: colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.borderHairline,
      borderRadius: radii.control,
      paddingHorizontal: 14,
      minHeight: layout.minTouchTarget,
      marginBottom: spacing.md,
    },
    searchInput: {
      flex: 1,
      ...typography.body,
      color: colors.textPrimary,
      paddingVertical: spacing.sm,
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
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.borderHairline,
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
    sectionHeaderWrap: {
      paddingTop: spacing.md,
      paddingBottom: spacing.xs,
      paddingHorizontal: 2,
    },
    sectionHeader: {
      ...typography.sectionLabel,
      color: colors.textSecondary,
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
      right: spacing.lg,
      width: layout.fabSize,
      height: layout.fabSize,
      borderRadius: layout.fabSize / 2,
      backgroundColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center',
      elevation: 4,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.25,
      shadowRadius: 8,
    },
  });
}
