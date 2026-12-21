import { format, isToday, isValid, isYesterday, parse, parseISO } from 'date-fns';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  Moon,
  Plus,
  Search,
  Sparkles,
  Sun,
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
  FadeOutUp,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AmountText,
  AnimatedPressable,
  AppButton,
  CategoryIconBadge,
  Chip,
  EmptyState,
  GlassCard,
  ScreenContainer,
  Snackbar,
  useAppTheme,
} from '../../src/components';
import {
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
} from '../../src/constants/categories';
import type { AppTheme } from '../../src/constants/theme';
import { useAiQuickAdd } from '../../src/context/AiQuickAddContext';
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
  return format(parsed, 'dd MMM');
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
    minHeight: 64,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  rowPressed: {
    opacity: 0.65,
  },
  rowCenter: {
    flex: 1,
    gap: 2,
    minWidth: 0,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  metaTag: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
    borderWidth: 1,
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
  const { theme } = useAppTheme();
  const reducedMotion = useReducedMotion();
  const isIncome = item.type === 'income';
  const paymentMode = formatPaymentMode(item.payment_mode);
  const title = item.note?.trim() || item.category;
  const subLabel = item.note?.trim() ? item.category : null;

  const entering = reducedMotion
    ? undefined
    : FadeInDown.duration(220).delay(Math.min(index, 6) * 24);

  return (
    <Animated.View entering={entering}>
      <Pressable
        onPress={() => onPress(item.id)}
        style={({ pressed }) => [
          rowStyles.row,
          !isFirstInSection && {
            borderTopWidth: 1,
            borderTopColor: theme.colors.border,
          },
          pressed && rowStyles.rowPressed,
        ]}
        accessibilityRole="button"
      >
        <CategoryIconBadge category={item.category} size={40} iconSize={18} />

        <View style={rowStyles.rowCenter}>
          <Text
            style={[
              theme.typography.body,
              {
                fontFamily: theme.fonts.semiBold,
                color: theme.colors.textPrimary,
              },
            ]}
            numberOfLines={1}
          >
            {title}
          </Text>
          {subLabel || paymentMode ? (
            <View style={rowStyles.metaRow}>
              {subLabel ? (
                <Text
                  style={[
                    theme.typography.meta,
                    { color: theme.colors.textSecondary, flexShrink: 1 },
                  ]}
                  numberOfLines={1}
                >
                  {subLabel}
                </Text>
              ) : null}
              {paymentMode ? (
                <View
                  style={[
                    rowStyles.metaTag,
                    {
                      backgroundColor: theme.colors.surfaceElevated,
                      borderColor: theme.colors.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      theme.typography.badge,
                      { color: theme.colors.textSecondary, fontSize: 10 },
                    ]}
                  >
                    {paymentMode}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}
        </View>

        <AmountText
          paise={item.amount}
          tone={isIncome ? 'income' : 'expense'}
          signed
          style={[rowStyles.amount, { fontFamily: theme.fonts.bold }]}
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
  const { theme, isDark, toggleTheme, privacyMask, setPrivacyMask } =
    useAppTheme();
  const aiQuickAdd = useAiQuickAdd();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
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
  const [filtersOpen, setFiltersOpen] = useState(false);

  const chevronRotate = useSharedValue(0);

  useEffect(() => {
    const target = filtersOpen ? 180 : 0;
    chevronRotate.set(
      reducedMotion ? target : withSpring(target, theme.motion.springSnappy)
    );
  }, [filtersOpen, reducedMotion, chevronRotate, theme.motion.springSnappy]);

  const chevronAnimStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${chevronRotate.get()}deg` }],
  }));

  const [pendingUndo, setPendingUndo] = useState<Expense | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const aiSavedTick = aiQuickAdd?.savedTick ?? 0;
  useEffect(() => {
    if (aiSavedTick > 0) {
      setRefreshTick((t) => t + 1);
    }
  }, [aiSavedTick]);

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
    dateFilterError = 'Invalid start date (YYYY-MM-DD)';
  } else if (!endValid) {
    dateFilterError = 'Invalid end date (YYYY-MM-DD)';
  } else if (!rangeOrderValid) {
    dateFilterError = 'Start date must be ≤ end date';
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

  const handleToggleTheme = useCallback(() => {
    lightHaptic();
    toggleTheme();
  }, [toggleTheme]);

  const handleTogglePrivacy = useCallback(() => {
    lightHaptic();
    setPrivacyMask(!privacyMask);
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

  const handleToggleFilters = useCallback(() => {
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync().catch(() => {
        // Ignore on devices without haptics.
      });
    }
    setFiltersOpen((prev) => !prev);
  }, []);

  const handleOpenAiQuickAdd = useCallback(() => {
    lightHaptic();
    aiQuickAdd?.openAiQuickAdd();
  }, [aiQuickAdd]);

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

  const listHeaderElement = useMemo(
    () => (
      <View>
        {/* Minimal header */}
        <View style={styles.headerRow}>
          <Text style={styles.headerMonth}>{currentMonthLabel}</Text>
          <View style={styles.headerActions}>
            <Pressable
              onPress={handleToggleTheme}
              accessibilityRole="button"
              accessibilityLabel={
                isDark ? 'Switch to light mode' : 'Switch to dark mode'
              }
              style={({ pressed }) => [
                styles.iconBtn,
                pressed && styles.pressed,
              ]}
            >
              {isDark ? (
                <Sun
                  size={18}
                  color={theme.colors.textPrimary}
                  strokeWidth={1.75}
                />
              ) : (
                <Moon
                  size={18}
                  color={theme.colors.textPrimary}
                  strokeWidth={1.75}
                />
              )}
            </Pressable>
            <Pressable
              onPress={handleTogglePrivacy}
              accessibilityRole="button"
              accessibilityLabel={privacyMask ? 'Show amounts' : 'Hide amounts'}
              style={({ pressed }) => [
                styles.iconBtn,
                pressed && styles.pressed,
              ]}
            >
              {privacyMask ? (
                <EyeOff
                  size={18}
                  color={theme.colors.textPrimary}
                  strokeWidth={1.75}
                />
              ) : (
                <Eye
                  size={18}
                  color={theme.colors.textPrimary}
                  strokeWidth={1.75}
                />
              )}
            </Pressable>
          </View>
        </View>

        {/* Hero Net Balance glass card */}
        <Animated.View
          entering={reducedMotion ? undefined : FadeInDown.duration(220)}
        >
          <GlassCard
            blur
            tintColors={theme.gradients.heroCard}
            radius={theme.radii.card}
            padding={theme.spacing.lg}
            style={styles.heroCard}
          >
            <Text style={styles.balanceLabel}>NET BALANCE</Text>
            <AmountText
              paise={totals.balance}
              tone={totals.balance < 0 ? 'expense' : 'neutral'}
              respectMask
              fit
              style={styles.balanceValue}
            />
            <View style={styles.inOutRow}>
              <View style={styles.statPillIn}>
                <ArrowDownLeft
                  size={14}
                  color={theme.colors.income}
                  strokeWidth={2.2}
                />
                <Text style={styles.inOutLabel}>IN</Text>
                <AmountText
                  paise={totals.income}
                  tone="income"
                  respectMask
                  fit
                  style={styles.inOutValue}
                />
              </View>
              <View style={styles.statPillOut}>
                <ArrowUpRight
                  size={14}
                  color={theme.colors.expense}
                  strokeWidth={2.2}
                />
                <Text style={styles.inOutLabel}>OUT</Text>
                <AmountText
                  paise={totals.spent}
                  tone="expense"
                  respectMask
                  fit
                  style={styles.inOutValue}
                />
              </View>
            </View>
          </GlassCard>
        </Animated.View>

        {/* AI Quick Add command bar with 1.5px copper-to-patina-teal border */}
        <AnimatedPressable
          onPress={handleOpenAiQuickAdd}
          haptic="light"
          pressScale={0.985}
          accessibilityLabel="AI Quick Add"
          style={styles.aiBarWrap}
        >
          <LinearGradient
            colors={theme.gradients.aiSignature}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={styles.aiBarBorder}
          >
            <View style={styles.aiBarInner}>
              <LinearGradient
                colors={theme.gradients.aiSignature}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.aiIconBadge}
              >
                <Sparkles
                  size={15}
                  color={theme.colors.onGradient}
                  strokeWidth={2.2}
                />
              </LinearGradient>
              <Text style={styles.aiBarPlaceholder} numberOfLines={1}>
                Quick add…
              </Text>
              <ChevronRight
                size={16}
                color={theme.colors.textMuted}
                strokeWidth={1.8}
              />
            </View>
          </LinearGradient>
        </AnimatedPressable>

        {/* Optional read-only lent strip */}
        {lentTotals.owedToMe > 0 || lentTotals.owedByMe > 0 ? (
          <Pressable
            onPress={() => router.navigate('/(tabs)/lent')}
            accessibilityRole="button"
            accessibilityLabel="Open lent ledger"
            style={({ pressed }) => [
              styles.lentRow,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.lentText} numberOfLines={1}>
              {lentTotals.owedToMe > 0 ? (
                <>
                  {'Owed '}
                  <AmountText
                    paise={lentTotals.owedToMe}
                    tone="income"
                    respectMask
                    style={styles.lentAmount}
                  />
                </>
              ) : null}
              {lentTotals.owedToMe > 0 && lentTotals.owedByMe > 0
                ? '  ·  '
                : null}
              {lentTotals.owedByMe > 0 ? (
                <>
                  {'Owe '}
                  <AmountText
                    paise={lentTotals.owedByMe}
                    tone="expense"
                    respectMask
                    style={styles.lentAmount}
                  />
                </>
              ) : null}
            </Text>
            <ChevronRight
              size={16}
              color={theme.colors.textSecondary}
              strokeWidth={1.75}
            />
          </Pressable>
        ) : null}

        {/* Search + collapsible category filter toggle */}
        <View style={styles.filterSection}>
          <View style={styles.searchRow}>
            <View style={[styles.searchWrap, styles.flex1]}>
              <Search
                size={16}
                color={theme.colors.textMuted}
                strokeWidth={1.75}
              />
              <TextInput
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Search"
                placeholderTextColor={theme.colors.textMuted}
                style={styles.searchInput}
                clearButtonMode="while-editing"
                autoCapitalize="none"
                autoCorrect={false}
              />
            </View>

            <Pressable
              onPress={handleToggleFilters}
              hitSlop={4}
              accessibilityRole="button"
              accessibilityState={{ expanded: filtersOpen }}
              accessibilityLabel="Toggle category filters"
              style={({ pressed }) => [
                styles.filterTogglePill,
                (selectedCategory !== 'All' || hasDateRange) &&
                  styles.filterTogglePillActive,
                pressed && styles.pressed,
              ]}
            >
              {selectedCategory !== 'All' || hasDateRange ? (
                <View style={styles.filterDot} />
              ) : null}
              <Text style={styles.filterToggleText} numberOfLines={1}>
                {selectedCategory !== 'All' ? selectedCategory : 'Categories'}
              </Text>
              <Animated.View style={chevronAnimStyle}>
                <ChevronDown
                  size={16}
                  color={theme.colors.textPrimary}
                  strokeWidth={2}
                />
              </Animated.View>
            </Pressable>
          </View>

          {filtersOpen ? (
            <Animated.View
              entering={reducedMotion ? undefined : FadeInDown.duration(180)}
              exiting={reducedMotion ? undefined : FadeOutUp.duration(140)}
            >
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
                <Chip
                  label={showDateFilter ? 'Hide dates' : 'Dates'}
                  active={hasDateRange || showDateFilter}
                  onPress={() => setShowDateFilter((prev) => !prev)}
                />
                {hasActiveFilters ? (
                  <Chip label="Clear" onPress={handleClearFilters} />
                ) : null}
              </ScrollView>
            </Animated.View>
          ) : null}

          {showDateFilter && filtersOpen ? (
            <View style={styles.dateInputsWrap}>
              <View style={styles.dateInputsRow}>
                <TextInput
                  value={startDate}
                  onChangeText={setStartDate}
                  placeholder="From YYYY-MM-DD"
                  placeholderTextColor={theme.colors.textMuted}
                  style={[styles.dateInput, styles.flex1]}
                  autoCapitalize="none"
                  autoCorrect={false}
                />
                <TextInput
                  value={endDate}
                  onChangeText={setEndDate}
                  placeholder="To YYYY-MM-DD"
                  placeholderTextColor={theme.colors.textMuted}
                  style={[styles.dateInput, styles.flex1]}
                  autoCapitalize="none"
                  autoCorrect={false}
                />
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
      styles,
      currentMonthLabel,
      handleToggleTheme,
      isDark,
      theme.colors.textPrimary,
      theme.colors.textSecondary,
      theme.colors.textMuted,
      handleTogglePrivacy,
      privacyMask,
      reducedMotion,
      totals,
      lentTotals,
      searchQuery,
      selectedCategory,
      filtersOpen,
      handleToggleFilters,
      chevronAnimStyle,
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
          <ActivityIndicator size="small" color={theme.colors.textPrimary} />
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
          title="No matches"
          actionLabel="Clear filters"
          onAction={handleClearFilters}
        />
      );
    }

    return (
      <EmptyState
        style={styles.emptyState}
        title="No entries"
      />
    );
  }, [
    hasLoaded,
    error,
    handleRetry,
    hasActiveFilters,
    handleClearFilters,
    styles,
    theme.colors.textPrimary,
  ]);

  const handleAddPress = useCallback(() => {
    lightHaptic();
    router.push('/add-expense');
  }, []);

  const fabBottom = Math.max(insets.bottom, 10) + (pendingUndo !== null ? 148 : 88);

  return (
    <ScreenContainer transparent padded={false} edges={['top', 'left', 'right']}>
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
          { paddingBottom: Math.max(insets.bottom, 16) + 150 },
        ]}
        stickySectionHeadersEnabled={false}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      />

      <Snackbar
        visible={pendingUndo !== null}
        message="Deleted"
        actionLabel="Undo"
        onAction={handleUndo}
        bottomOffset={Math.max(insets.bottom, 10) + 84}
      />

      {/* Champagne sand / ink floating Add button */}
      <AnimatedPressable
        onPress={handleAddPress}
        haptic="light"
        pressScale={0.94}
        style={[styles.fabAnchor, { bottom: fabBottom }]}
        contentStyle={styles.fabSingle}
        accessibilityLabel="Add transaction"
      >
        <LinearGradient
          colors={theme.gradients.primaryCta}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        <Plus size={18} color={theme.colors.onAccent} strokeWidth={2.4} />
        <Text style={styles.addFabText}>Add</Text>
      </AnimatedPressable>
    </ScreenContainer>
  );
}

function createStyles(theme: AppTheme) {
  const { colors, spacing, radii, typography, layout } = theme;

  return StyleSheet.create({
    flex1: {
      flex: 1,
    },
    list: {
      flex: 1,
    },
    listContent: {
      paddingHorizontal: layout.screenPadding,
      paddingTop: spacing.xs,
      flexGrow: 1,
    },
    pressed: {
      opacity: 0.68,
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      minHeight: layout.minTouchTarget,
    },
    headerMonth: {
      ...typography.title,
      color: colors.textPrimary,
    },
    headerActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
    },
    iconBtn: {
      width: layout.minTouchTarget,
      height: layout.minTouchTarget,
      borderRadius: radii.pill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    heroCard: {
      marginTop: spacing.xs,
      marginBottom: spacing.md,
    },
    balanceLabel: {
      ...typography.sectionLabel,
      color: colors.textSecondary,
      marginBottom: spacing.xs,
    },
    balanceValue: {
      ...typography.hero,
      letterSpacing: -0.8,
      marginBottom: spacing.md,
    },
    inOutRow: {
      flexDirection: 'row',
      gap: spacing.sm,
    },
    statPillIn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      minWidth: 0,
      paddingVertical: 10,
      paddingHorizontal: 10,
      borderRadius: radii.control,
      backgroundColor: theme.isDark
        ? 'rgba(108, 196, 155, 0.09)'
        : 'rgba(31, 122, 90, 0.06)',
      borderWidth: 1,
      borderColor: theme.isDark
        ? 'rgba(108, 196, 155, 0.22)'
        : 'rgba(31, 122, 90, 0.18)',
    },
    statPillOut: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      minWidth: 0,
      paddingVertical: 10,
      paddingHorizontal: 10,
      borderRadius: radii.control,
      backgroundColor: theme.isDark
        ? 'rgba(224, 133, 120, 0.09)'
        : 'rgba(181, 74, 64, 0.06)',
      borderWidth: 1,
      borderColor: theme.isDark
        ? 'rgba(224, 133, 120, 0.22)'
        : 'rgba(181, 74, 64, 0.18)',
    },
    inOutLabel: {
      ...typography.sectionLabel,
      color: colors.textSecondary,
      fontSize: 10,
    },
    inOutValue: {
      ...typography.meta,
      fontFamily: theme.fonts.bold,
      flexShrink: 1,
    },
    aiBarWrap: {
      marginBottom: spacing.sm,
    },
    aiBarBorder: {
      borderRadius: radii.control + 1.5,
      padding: 1.5,
    },
    aiBarInner: {
      minHeight: 48,
      borderRadius: radii.control,
      backgroundColor: colors.surfaceSolid,
      paddingHorizontal: spacing.md,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    aiIconBadge: {
      width: 28,
      height: 28,
      borderRadius: 9,
      alignItems: 'center',
      justifyContent: 'center',
    },
    aiBarPlaceholder: {
      ...typography.body,
      color: colors.textSecondary,
      flex: 1,
      fontSize: 14,
    },
    lentRow: {
      minHeight: layout.minTouchTarget,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      paddingVertical: spacing.sm,
    },
    lentText: {
      ...typography.meta,
      color: colors.textSecondary,
      flex: 1,
    },
    lentAmount: {
      ...typography.meta,
      fontFamily: theme.fonts.semiBold,
    },
    filterSection: {
      paddingTop: spacing.md,
      gap: spacing.sm,
    },
    searchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    filterTogglePill: {
      minHeight: layout.minTouchTarget,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: spacing.md,
      borderRadius: radii.pill,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      maxWidth: 148,
    },
    filterTogglePillActive: {
      backgroundColor: colors.surfaceElevated,
      borderColor: colors.borderSpecular,
    },
    filterDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
      backgroundColor: colors.textPrimary,
    },
    filterToggleText: {
      ...typography.badge,
      color: colors.textPrimary,
      flexShrink: 1,
    },
    searchWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radii.control,
      paddingHorizontal: spacing.md,
      minHeight: layout.minTouchTarget,
    },
    searchInput: {
      flex: 1,
      ...typography.body,
      color: colors.textPrimary,
      paddingVertical: spacing.sm,
    },
    chipsScroll: {
      gap: spacing.sm,
      paddingVertical: spacing.xs,
    },
    dateInputsWrap: {
      gap: spacing.xs,
      paddingBottom: spacing.xs,
    },
    dateInputsRow: {
      flexDirection: 'row',
      gap: spacing.sm,
    },
    dateInput: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radii.control,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      minHeight: layout.minTouchTarget,
      ...typography.meta,
      color: colors.textPrimary,
    },
    filterErrorText: {
      ...typography.badge,
      color: colors.danger,
    },
    sectionHeaderWrap: {
      paddingTop: spacing.xl,
      paddingBottom: spacing.xs,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    sectionHeader: {
      ...typography.sectionLabel,
      color: colors.textSecondary,
    },
    centerState: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: 40,
    },
    emptyState: {
      paddingVertical: 40,
    },
    errorText: {
      ...typography.body,
      color: colors.danger,
      textAlign: 'center',
      marginBottom: spacing.md,
    },
    fabAnchor: {
      position: 'absolute',
      right: layout.screenPadding,
    },
    fabSingle: {
      height: 50,
      paddingHorizontal: 20,
      borderRadius: radii.pill,
      overflow: 'hidden',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.borderSpecular,
      shadowColor: theme.isDark ? '#FFFFFF' : '#000000',
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.22,
      shadowRadius: 10,
      elevation: 6,
    },
    addFabText: {
      ...typography.body,
      fontFamily: theme.fonts.bold,
      color: colors.onAccent,
    },
  });
}
