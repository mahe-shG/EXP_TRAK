import { format } from 'date-fns';
import * as Haptics from 'expo-haptics';
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Sparkles,
} from 'lucide-react-native';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { BarChart, PieChart } from 'react-native-gifted-charts';
import type { barDataItem, pieDataItem } from 'react-native-gifted-charts';
import Animated, { FadeInDown, useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AmountText,
  AppButton,
  Card,
  CategoryIconBadge,
  Chip,
  EmptyState,
  getCategoryVisual,
  ProgressBar,
  ScreenContainer,
  useTheme,
  type AmountTone,
} from '../../src/components';
import { AskLedgerModal } from '../../src/components/AskLedgerModal';
import { EXPENSE_CATEGORIES } from '../../src/constants/categories';
import type { AppTheme } from '../../src/constants/theme';
import { deleteBudget, listBudgets, upsertBudget } from '../../src/db/budgets';
import {
  getCategoryBreakdown,
  getLastSixMonthsTotals,
  getMonthTotals,
  type CategoryBreakdownItem,
  type MonthTotals,
  type MonthTrendPoint,
} from '../../src/db/expenses';
import {
  currentMonthISO,
  parseISOStrict,
  shiftMonthISO,
} from '../../src/utils/dates';
import { formatCompactINR, toPaise } from '../../src/utils/money';

const EMPTY_TOTALS: MonthTotals = {
  spent: 0,
  income: 0,
  balance: 0,
};

const CATEGORY_COLOR_INDEX: Readonly<Record<string, number>> =
  EXPENSE_CATEGORIES.reduce<Record<string, number>>((acc, category, index) => {
    acc[category] = index;
    return acc;
  }, {});

const TREND_BAR_WIDTH = 10;
const TREND_BAR_GAP = 4;
const TREND_SPACER_WIDTH = 4;
const TREND_Y_AXIS_WIDTH = 46;

function lightHaptic(): void {
  if (Platform.OS === 'web') {
    return;
  }
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {
    // Ignore on devices without haptics.
  });
}

function getCategoryColor(category: string): string {
  return getCategoryVisual(category).color;
}

function formatMonthLabel(month: string): string {
  const parsed = parseISOStrict(`${month}-01`);
  return parsed ? format(parsed, 'MMMM yyyy') : month;
}

function formatShortMonth(month: string): string {
  const parsed = parseISOStrict(`${month}-01`);
  return parsed ? format(parsed, 'MMM') : month;
}

function formatShare(share: number): string {
  if (!Number.isFinite(share) || share <= 0) {
    return '0%';
  }
  const pct = share * 100;
  if (pct < 1) {
    return '<1%';
  }
  return `${Math.round(pct)}%`;
}

function formatTrendYAxisLabel(label: string): string {
  const value = Number(label);
  return Number.isFinite(value) ? formatCompactINR(value) : label;
}

function formatBudgetPercent(spentPaise: number, limitPaise: number): string {
  if (limitPaise <= 0) {
    return '0%';
  }
  return `${Math.floor((spentPaise * 100) / limitPaise)}%`;
}

function paiseToLimitInput(paise: number): string {
  const rupees = paise / 100;
  if (Number.isInteger(rupees)) {
    return String(rupees);
  }
  return rupees.toFixed(2).replace(/0$/, '');
}

interface BudgetRow {
  category: string;
  limit: number; // integer paise
  spent: number; // integer paise
  ratio: number;
  percentLabel: string;
}

export default function SummaryScreen() {
  const db = useSQLiteContext();
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const styles = useMemo(() => createStyles(theme), [theme]);

  const [selectedMonth, setSelectedMonth] = useState(currentMonthISO);
  const [totals, setTotals] = useState<MonthTotals>(EMPTY_TOTALS);
  const [breakdown, setBreakdown] = useState<CategoryBreakdownItem[]>([]);
  const [trend, setTrend] = useState<MonthTrendPoint[]>([]);
  const [budgets, setBudgets] = useState<Record<string, number>>({});
  const [loadedMonth, setLoadedMonth] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [budgetSheetVisible, setBudgetSheetVisible] = useState(false);
  const [askLedgerVisible, setAskLedgerVisible] = useState(false);
  const [budgetEditCategory, setBudgetEditCategory] = useState<string | null>(
    null
  );
  const [budgetCategoryDraft, setBudgetCategoryDraft] = useState<string>(
    EXPENSE_CATEGORIES[0]
  );
  const [budgetLimitText, setBudgetLimitText] = useState('');
  const [budgetFormError, setBudgetFormError] = useState<string | null>(null);
  const [budgetSubmitAction, setBudgetSubmitAction] = useState<
    'save' | 'delete' | null
  >(null);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      setError(null);

      (async () => {
        try {
          const [nextTotals, nextBreakdown, nextTrend, nextBudgets] =
            await Promise.all([
              getMonthTotals(db, selectedMonth),
              getCategoryBreakdown(db, selectedMonth),
              getLastSixMonthsTotals(db, selectedMonth),
              listBudgets(db),
            ]);

          if (!active) {
            return;
          }

          setTotals(nextTotals);
          setBreakdown(nextBreakdown);
          setTrend(nextTrend);
          setBudgets(nextBudgets);
          setLoadedMonth(selectedMonth);
        } catch (err) {
          if (!active) {
            return;
          }
          setError(
            err instanceof Error ? err.message : 'Failed to load summary.'
          );
        }
      })();

      return () => {
        active = false;
      };
    }, [db, selectedMonth, reloadKey])
  );

  const handlePrevMonth = useCallback(() => {
    lightHaptic();
    setSelectedMonth((prev) => shiftMonthISO(prev, -1));
  }, []);

  const handleNextMonth = useCallback(() => {
    lightHaptic();
    setSelectedMonth((prev) =>
      prev < currentMonthISO() ? shiftMonthISO(prev, 1) : prev
    );
  }, []);

  const handleJumpToCurrent = useCallback(() => {
    lightHaptic();
    setSelectedMonth(currentMonthISO());
  }, []);

  const handleRetry = useCallback(() => {
    setReloadKey((key) => key + 1);
  }, []);

  const handleOpenAskLedger = useCallback(() => {
    lightHaptic();
    setAskLedgerVisible(true);
  }, []);

  const handleCloseAskLedger = useCallback(() => {
    setAskLedgerVisible(false);
  }, []);

  const openNewBudgetSheet = useCallback(() => {
    const firstAvailable = EXPENSE_CATEGORIES.find(
      (category) => budgets[category] === undefined
    );
    setBudgetEditCategory(null);
    setBudgetCategoryDraft(firstAvailable ?? EXPENSE_CATEGORIES[0]);
    setBudgetLimitText('');
    setBudgetFormError(null);
    setBudgetSheetVisible(true);
  }, [budgets]);

  const openEditBudgetSheet = useCallback(
    (category: string) => {
      setBudgetEditCategory(category);
      setBudgetCategoryDraft(category);
      setBudgetLimitText(paiseToLimitInput(budgets[category] ?? 0));
      setBudgetFormError(null);
      setBudgetSheetVisible(true);
    },
    [budgets]
  );

  const closeBudgetSheet = useCallback(() => {
    if (budgetSubmitAction !== null) {
      return;
    }
    setBudgetSheetVisible(false);
    setBudgetFormError(null);
  }, [budgetSubmitAction]);

  const handleSelectBudgetCategory = useCallback((category: string) => {
    setBudgetCategoryDraft(category);
    setBudgetFormError(null);
  }, []);

  const handleSaveBudget = useCallback(async () => {
    setBudgetFormError(null);

    const category = budgetEditCategory ?? budgetCategoryDraft;
    if (!category) {
      setBudgetFormError('Select a category.');
      return;
    }

    const cleaned = budgetLimitText.replace(/,/g, '').trim();
    if (!cleaned) {
      setBudgetFormError('Enter a monthly limit.');
      return;
    }
    if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
      setBudgetFormError(
        'Enter a valid amount in rupees (up to 2 decimal places).'
      );
      return;
    }

    const limitPaise = toPaise(Number(cleaned));
    if (!Number.isInteger(limitPaise) || limitPaise <= 0) {
      setBudgetFormError('Limit must be greater than zero.');
      return;
    }

    try {
      setBudgetSubmitAction('save');
      await upsertBudget(db, category, limitPaise);
      const nextBudgets = await listBudgets(db);
      setBudgets(nextBudgets);
      setBudgetSheetVisible(false);
    } catch (err) {
      setBudgetFormError(
        err instanceof Error ? err.message : 'Failed to save budget.'
      );
    } finally {
      setBudgetSubmitAction(null);
    }
  }, [budgetCategoryDraft, budgetEditCategory, budgetLimitText, db]);

  const handleDeleteBudget = useCallback(async () => {
    const category = budgetEditCategory;
    if (!category) {
      return;
    }

    try {
      setBudgetFormError(null);
      setBudgetSubmitAction('delete');
      await deleteBudget(db, category);
      const nextBudgets = await listBudgets(db);
      setBudgets(nextBudgets);
      setBudgetSheetVisible(false);
    } catch (err) {
      setBudgetFormError(
        err instanceof Error ? err.message : 'Failed to remove budget.'
      );
    } finally {
      setBudgetSubmitAction(null);
    }
  }, [budgetEditCategory, db]);

  const currentMonth = currentMonthISO();
  const monthLabel = formatMonthLabel(selectedMonth);
  const isCurrentMonth = selectedMonth === currentMonth;
  const canGoNext = selectedMonth < currentMonth;
  const isMonthReady = loadedMonth === selectedMonth && !error;

  const positiveBreakdown = useMemo(
    () => breakdown.filter((item) => item.total > 0),
    [breakdown]
  );

  const breakdownTotal = useMemo(
    () => positiveBreakdown.reduce((sum, item) => sum + item.total, 0),
    [positiveBreakdown]
  );

  const hasBreakdown = positiveBreakdown.length > 0 && breakdownTotal > 0;

  const pieData = useMemo<pieDataItem[]>(
    () =>
      positiveBreakdown.map((item) => ({
        value: item.total,
        color: getCategoryColor(item.category),
      })),
    [positiveBreakdown]
  );

  const topCategories = useMemo(
    () => positiveBreakdown.slice(0, 5),
    [positiveBreakdown]
  );

  const budgetRows = useMemo<BudgetRow[]>(() => {
    const spentByCategory = new Map<string, number>();
    for (const item of breakdown) {
      spentByCategory.set(
        item.category,
        (spentByCategory.get(item.category) ?? 0) + item.total
      );
    }

    return Object.entries(budgets)
      .map(([category, limit]) => {
        const spent = spentByCategory.get(category) ?? 0;
        return {
          category,
          limit,
          spent,
          ratio: limit > 0 ? spent / limit : 0,
          percentLabel: formatBudgetPercent(spent, limit),
        };
      })
      .sort((a, b) => {
        const aIndex =
          CATEGORY_COLOR_INDEX[a.category] ?? Number.MAX_SAFE_INTEGER;
        const bIndex =
          CATEGORY_COLOR_INDEX[b.category] ?? Number.MAX_SAFE_INTEGER;
        if (aIndex !== bIndex) {
          return aIndex - bIndex;
        }
        return a.category.localeCompare(b.category);
      });
  }, [budgets, breakdown]);

  const existingDraftLimit = budgets[budgetCategoryDraft];

  const hasTrend = useMemo(
    () => trend.some((point) => point.spent > 0 || point.income > 0),
    [trend]
  );

  const trendMaxValue = useMemo(() => {
    const max = trend.reduce(
      (acc, point) => Math.max(acc, point.spent, point.income),
      0
    );
    return Math.max(400, Math.ceil(max / 400) * 400);
  }, [trend]);

  const trendChart = useMemo<{ data: barDataItem[]; labels: string[] }>(() => {
    const data: barDataItem[] = [];
    const labels: string[] = [];

    trend.forEach((point, index) => {
      data.push({
        value: point.spent,
        frontColor: theme.colors.expense,
        barWidth: TREND_BAR_WIDTH,
      });
      labels.push(formatShortMonth(point.month), '');

      data.push({
        value: point.income,
        frontColor: theme.colors.income,
        barWidth: TREND_BAR_WIDTH,
      });

      if (index < trend.length - 1) {
        data.push({
          value: 0,
          frontColor: 'transparent',
          barWidth: TREND_SPACER_WIDTH,
        });
        labels.push('');
      }
    });

    return { data, labels };
  }, [trend, theme.colors.expense, theme.colors.income]);

  const bottomClearance = Math.max(insets.bottom, 10) + 96;

  return (
    <ScreenContainer padded={false} edges={['left', 'right']}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: bottomClearance },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Month Switcher Pill */}
        <View style={styles.monthPill}>
          <Pressable
            onPress={handlePrevMonth}
            accessibilityRole="button"
            accessibilityLabel="Previous month"
            style={({ pressed }) => [
              styles.navButton,
              { opacity: pressed ? 0.65 : 1 },
            ]}
          >
            <ChevronLeft
              size={20}
              color={theme.colors.textPrimary}
              strokeWidth={2}
            />
          </Pressable>

          <View style={styles.monthCenter}>
            <Text style={styles.monthLabel} numberOfLines={1}>
              {monthLabel}
            </Text>
            {isCurrentMonth ? (
              <Text style={styles.monthHint}>Current month</Text>
            ) : (
              <Pressable
                onPress={handleJumpToCurrent}
                hitSlop={{ top: 6, bottom: 6, left: 10, right: 10 }}
              >
                <Text style={styles.jumpTodayText}>Jump to this month</Text>
              </Pressable>
            )}
          </View>

          <Pressable
            onPress={handleNextMonth}
            disabled={!canGoNext}
            accessibilityRole="button"
            accessibilityLabel="Next month"
            accessibilityState={{ disabled: !canGoNext }}
            style={({ pressed }) => [
              styles.navButton,
              { opacity: !canGoNext ? 0.3 : pressed ? 0.65 : 1 },
            ]}
          >
            <ChevronRight
              size={20}
              color={theme.colors.textPrimary}
              strokeWidth={2}
            />
          </Pressable>
        </View>

        {/* Integrated Ask Ledger CTA */}
        <Pressable
          onPress={handleOpenAskLedger}
          accessibilityRole="button"
          accessibilityLabel="Ask My Ledger"
          style={({ pressed }) => [
            styles.askLedgerCard,
            { opacity: pressed ? 0.8 : 1 },
          ]}
        >
          <View style={styles.askLedgerIconWrap}>
            <Sparkles
              size={18}
              color={theme.colors.accent}
              strokeWidth={1.9}
            />
          </View>
          <View style={styles.askLedgerTextWrap}>
            <Text style={styles.askLedgerTitle}>Ask Ledger</Text>
            <Text style={styles.askLedgerSubtitle} numberOfLines={1}>
              Ask questions about your spending & trends
            </Text>
          </View>
          <ChevronRight
            size={18}
            color={theme.colors.accent}
            strokeWidth={1.9}
          />
        </Pressable>

        {error ? (
          <Card style={styles.messageCard}>
            <Text style={styles.errorText}>{error}</Text>
            <AppButton label="Retry" variant="secondary" onPress={handleRetry} />
          </Card>
        ) : !isMonthReady ? (
          <Card style={styles.messageCard}>
            <ActivityIndicator size="large" color={theme.colors.accent} />
            <Text style={styles.loadingText}>Loading {monthLabel}…</Text>
          </Card>
        ) : (
          <>
            <Animated.View
              entering={reducedMotion ? undefined : FadeInDown.duration(240)}
            >
              <Card style={styles.card}>
                <Text style={styles.sectionLabel}>Net Balance</Text>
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
              </Card>
            </Animated.View>

            <Animated.View
              entering={
                reducedMotion ? undefined : FadeInDown.duration(260).delay(50)
              }
            >
              <Card style={styles.card}>
                <Text style={styles.cardTitle}>Category Breakdown</Text>
                {hasBreakdown ? (
                  <>
                    <View style={styles.donutWrap}>
                      <PieChart
                        data={pieData}
                        donut
                        radius={84}
                        innerRadius={56}
                        strokeWidth={2}
                        strokeColor={theme.colors.surface}
                        innerCircleColor={theme.colors.surface}
                        focusOnPress={false}
                        centerLabelComponent={() => (
                          <View style={styles.donutCenter}>
                            <Text style={styles.donutCenterLabel}>Spent</Text>
                            <AmountText
                              paise={breakdownTotal}
                              compact
                              respectMask
                              style={styles.donutCenterValue}
                            />
                          </View>
                        )}
                      />
                    </View>

                    <View style={styles.legendList}>
                      {positiveBreakdown.map((item, idx) => (
                        <View
                          key={item.category}
                          style={[
                            styles.legendRow,
                            idx > 0 && styles.hairlineTop,
                          ]}
                        >
                          <CategoryIconBadge
                            category={item.category}
                            size={32}
                            iconSize={16}
                          />
                          <Text style={styles.legendName} numberOfLines={1}>
                            {item.category}
                          </Text>
                          <Text style={styles.legendShare}>
                            {formatShare(item.share)}
                          </Text>
                          <AmountText
                            paise={item.total}
                            respectMask
                            fit
                            style={styles.legendAmount}
                          />
                        </View>
                      ))}
                    </View>
                  </>
                ) : (
                  <EmptyState
                    title="No spending this month"
                    subtitle="Add an expense to see where your money went."
                    style={styles.cardEmptyState}
                  />
                )}
              </Card>
            </Animated.View>

            <Animated.View
              entering={
                reducedMotion ? undefined : FadeInDown.duration(260).delay(100)
              }
            >
              <Card style={styles.card}>
                <Text style={styles.cardTitle}>Top 5 Categories</Text>
                {topCategories.length === 0 ? (
                  <Text style={styles.emptyText}>
                    No category spending this month.
                  </Text>
                ) : (
                  topCategories.map((item, index) => (
                    <View
                      key={item.category}
                      style={[
                        styles.topRow,
                        index > 0 && styles.hairlineTop,
                      ]}
                    >
                      <Text style={styles.rankNumber}>{index + 1}</Text>
                      <CategoryIconBadge
                        category={item.category}
                        size={38}
                        iconSize={18}
                      />
                      <View style={styles.topInfo}>
                        <Text style={styles.topName} numberOfLines={1}>
                          {item.category}
                        </Text>
                        <Text style={styles.topMeta} numberOfLines={1}>
                          {item.count}{' '}
                          {item.count === 1 ? 'transaction' : 'transactions'} ·{' '}
                          {formatShare(item.share)}
                        </Text>
                      </View>
                      <AmountText
                        paise={item.total}
                        respectMask
                        style={styles.topAmount}
                      />
                    </View>
                  ))
                )}
              </Card>
            </Animated.View>

            <Animated.View
              entering={
                reducedMotion ? undefined : FadeInDown.duration(260).delay(140)
              }
            >
              <Card style={styles.card}>
                <View style={styles.cardHeaderRow}>
                  <View style={styles.cardHeaderTextWrap}>
                    <Text style={styles.cardTitleCompact}>Category Budgets</Text>
                    <Text style={styles.cardSubtitleCompact}>
                      Monthly limits vs {monthLabel} spending
                    </Text>
                  </View>
                </View>

                {budgetRows.length === 0 ? (
                  <EmptyState
                    title="No budgets set"
                    subtitle="Set a monthly limit per category to track your spending."
                    actionLabel="+ Set budget"
                    onAction={openNewBudgetSheet}
                    style={styles.cardEmptyState}
                  />
                ) : (
                  <>
                    <View style={styles.budgetList}>
                      {budgetRows.map((item, index) => {
                        const isOver = item.ratio >= 1;
                        const isWarning = item.ratio >= 0.8 && item.ratio < 1;
                        const statusColor = isOver
                          ? theme.colors.danger
                          : isWarning
                            ? theme.colors.warning
                            : theme.colors.income;
                        const amountTone: AmountTone = isOver
                          ? 'danger'
                          : isWarning
                            ? 'warning'
                            : 'neutral';

                        return (
                          <Pressable
                            key={item.category}
                            onPress={() => openEditBudgetSheet(item.category)}
                            accessibilityRole="button"
                            accessibilityLabel={`Edit ${item.category} budget`}
                            accessibilityHint="Opens budget editor"
                            style={({ pressed }) => [
                              styles.budgetRow,
                              index > 0 && styles.hairlineTop,
                              { opacity: pressed ? 0.72 : 1 },
                            ]}
                          >
                            <View style={styles.budgetTopRow}>
                              <CategoryIconBadge
                                category={item.category}
                                size={32}
                                iconSize={16}
                              />
                              <View style={styles.budgetMetaCol}>
                                <Text
                                  style={styles.budgetName}
                                  numberOfLines={1}
                                >
                                  {item.category}
                                </Text>
                                <View style={styles.budgetAmountsRow}>
                                  <AmountText
                                    paise={item.spent}
                                    tone={amountTone}
                                    respectMask
                                    fit
                                    style={styles.budgetSpent}
                                  />
                                  <Text style={styles.budgetOf}>of</Text>
                                  <AmountText
                                    paise={item.limit}
                                    respectMask
                                    fit
                                    style={styles.budgetLimit}
                                  />
                                </View>
                              </View>
                              <Text
                                style={[
                                  styles.budgetPercent,
                                  { color: statusColor },
                                ]}
                              >
                                {item.percentLabel}
                              </Text>
                            </View>
                            <ProgressBar
                              ratio={item.ratio}
                              height={7}
                              accessibilityLabel={`${item.category} budget used ${item.percentLabel}`}
                            />
                          </Pressable>
                        );
                      })}
                    </View>
                    <AppButton
                      label="+ Set budget"
                      variant="secondary"
                      onPress={openNewBudgetSheet}
                      style={styles.setBudgetButton}
                    />
                  </>
                )}
              </Card>
            </Animated.View>

            <Animated.View
              entering={
                reducedMotion ? undefined : FadeInDown.duration(260).delay(180)
              }
            >
              <Card style={styles.card}>
                <Text style={styles.cardTitleCompact}>6-Month Trend</Text>
                <Text style={styles.cardSubtitle}>
                  Spent vs income · 6 months to {monthLabel}
                </Text>
                {hasTrend ? (
                  <>
                    <View style={styles.trendLegendRow}>
                      <View style={styles.trendLegendPill}>
                        <View
                          style={[
                            styles.legendDot,
                            { backgroundColor: theme.colors.expense },
                          ]}
                        />
                        <Text style={styles.trendLegendText}>Spent</Text>
                      </View>
                      <View style={styles.trendLegendPill}>
                        <View
                          style={[
                            styles.legendDot,
                            { backgroundColor: theme.colors.income },
                          ]}
                        />
                        <Text style={styles.trendLegendText}>Income</Text>
                      </View>
                    </View>
                    <View style={styles.chartWrap}>
                      <BarChart
                        data={trendChart.data}
                        xAxisLabelTexts={trendChart.labels}
                        height={180}
                        maxValue={trendMaxValue}
                        noOfSections={4}
                        barWidth={TREND_BAR_WIDTH}
                        spacing={TREND_BAR_GAP}
                        initialSpacing={8}
                        endSpacing={8}
                        barBorderTopLeftRadius={5}
                        barBorderTopRightRadius={5}
                        rulesColor={theme.colors.borderHairline}
                        rulesThickness={1}
                        xAxisColor={theme.colors.borderHairline}
                        xAxisThickness={1}
                        yAxisThickness={0}
                        yAxisLabelWidth={TREND_Y_AXIS_WIDTH}
                        yAxisTextStyle={{
                          fontFamily: theme.fonts.regular,
                          color: theme.colors.textSecondary,
                          fontSize: 10,
                        }}
                        xAxisLabelTextStyle={{
                          fontFamily: theme.fonts.medium,
                          color: theme.colors.textSecondary,
                          fontSize: 10,
                        }}
                        formatYLabel={formatTrendYAxisLabel}
                        disableScroll
                        showScrollIndicator={false}
                      />
                    </View>
                  </>
                ) : (
                  <EmptyState
                    title="No activity in the last 6 months"
                    subtitle="Add an expense or income to see your trend."
                    style={styles.cardEmptyState}
                  />
                )}
              </Card>
            </Animated.View>
          </>
        )}
      </ScrollView>

      <AskLedgerModal
        visible={askLedgerVisible}
        onRequestClose={handleCloseAskLedger}
      />

      <Modal
        visible={budgetSheetVisible}
        transparent
        animationType="slide"
        onRequestClose={closeBudgetSheet}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <Pressable
            style={styles.modalBackdrop}
            onPress={closeBudgetSheet}
            accessibilityLabel="Close budget sheet"
          />
          <View
            style={[
              styles.sheet,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.borderHairline,
                paddingBottom: Math.max(insets.bottom, theme.spacing.xl),
              },
            ]}
          >
            <View
              style={[
                styles.sheetHandle,
                { backgroundColor: theme.colors.borderHairline },
              ]}
            />
            <ScrollView
              style={styles.sheetScroll}
              contentContainerStyle={styles.sheetContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <Text style={styles.sheetTitle}>
                {budgetEditCategory
                  ? `Edit ${budgetEditCategory} budget`
                  : 'Set category budget'}
              </Text>

              {budgetEditCategory === null ? (
                <>
                  <Text style={styles.sheetLabel}>Expense category</Text>
                  <View style={styles.sheetChipRow}>
                    {EXPENSE_CATEGORIES.map((category) => (
                      <Chip
                        key={category}
                        label={category}
                        active={budgetCategoryDraft === category}
                        onPress={() => handleSelectBudgetCategory(category)}
                        disabled={budgetSubmitAction !== null}
                      />
                    ))}
                  </View>
                  {existingDraftLimit !== undefined ? (
                    <Text style={styles.sheetHint}>
                      Existing limit:{' '}
                      <AmountText
                        paise={existingDraftLimit}
                        respectMask
                        style={styles.sheetHintAmount}
                      />
                      . Saving will replace it.
                    </Text>
                  ) : null}
                </>
              ) : null}

              <Text style={styles.sheetLabel}>Monthly limit (₹)</Text>
              <View
                style={[
                  styles.amountWrap,
                  {
                    backgroundColor: theme.colors.surfaceElevated,
                    borderColor: theme.colors.borderHairline,
                  },
                ]}
              >
                <Text style={styles.amountCurrency}>₹</Text>
                <TextInput
                  value={budgetLimitText}
                  onChangeText={(text) => {
                    setBudgetLimitText(text);
                    if (budgetFormError) {
                      setBudgetFormError(null);
                    }
                  }}
                  placeholder="0.00"
                  placeholderTextColor={theme.colors.textSecondary}
                  keyboardType="decimal-pad"
                  autoFocus={budgetEditCategory !== null}
                  editable={budgetSubmitAction === null}
                  accessibilityLabel="Monthly limit in rupees"
                  style={[
                    theme.typography.title,
                    theme.typography.numeric,
                    styles.amountInput,
                    { color: theme.colors.textPrimary },
                  ]}
                />
              </View>

              {budgetFormError ? (
                <Text style={styles.sheetError}>{budgetFormError}</Text>
              ) : null}

              <View style={styles.sheetActions}>
                <AppButton
                  label="Cancel"
                  variant="secondary"
                  onPress={closeBudgetSheet}
                  disabled={budgetSubmitAction !== null}
                  style={styles.actionBtn}
                />
                <AppButton
                  label={budgetEditCategory ? 'Save' : 'Set Budget'}
                  onPress={handleSaveBudget}
                  loading={budgetSubmitAction === 'save'}
                  disabled={budgetSubmitAction !== null}
                  style={styles.actionBtn}
                />
              </View>
              {budgetEditCategory !== null ? (
                <AppButton
                  label="Remove Budget"
                  variant="destructive"
                  onPress={handleDeleteBudget}
                  loading={budgetSubmitAction === 'delete'}
                  disabled={budgetSubmitAction !== null}
                  style={styles.removeButton}
                />
              ) : null}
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
    scroll: {
      flex: 1,
    },
    content: {
      paddingHorizontal: layout.screenPadding,
      paddingTop: spacing.md,
    },
    monthPill: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderRadius: radii.pill,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.borderHairline,
      paddingHorizontal: spacing.xs,
      paddingVertical: 2,
      marginBottom: spacing.md,
    },
    navButton: {
      width: layout.minTouchTarget,
      height: layout.minTouchTarget,
      borderRadius: radii.pill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    monthCenter: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    monthLabel: {
      ...typography.section,
      color: colors.textPrimary,
    },
    monthHint: {
      ...typography.badge,
      color: colors.textSecondary,
      fontSize: 11,
    },
    jumpTodayText: {
      ...typography.badge,
      color: colors.accent,
      fontSize: 11,
    },
    askLedgerCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      minHeight: 58,
      borderRadius: radii.card,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.isDark
        ? 'rgba(16, 185, 129, 0.30)'
        : 'rgba(5, 150, 105, 0.25)',
      backgroundColor: theme.isDark
        ? 'rgba(16, 185, 129, 0.10)'
        : 'rgba(5, 150, 105, 0.08)',
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      marginBottom: spacing.md,
    },
    askLedgerIconWrap: {
      width: 36,
      height: 36,
      borderRadius: 12,
      backgroundColor: theme.isDark
        ? 'rgba(16, 185, 129, 0.16)'
        : 'rgba(5, 150, 105, 0.14)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    askLedgerTextWrap: {
      flex: 1,
      gap: 1,
    },
    askLedgerTitle: {
      ...typography.body,
      fontFamily: theme.fonts.semiBold,
      color: colors.accent,
    },
    askLedgerSubtitle: {
      ...typography.meta,
      color: colors.textSecondary,
    },
    card: {
      marginBottom: spacing.md,
    },
    sectionLabel: {
      ...typography.sectionLabel,
      color: colors.textSecondary,
      marginBottom: 4,
    },
    messageCard: {
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: spacing.xxl,
    },
    loadingText: {
      ...typography.meta,
      color: colors.textSecondary,
      marginTop: spacing.sm,
    },
    errorText: {
      ...typography.body,
      color: colors.danger,
      textAlign: 'center',
      marginBottom: spacing.md,
    },
    cardHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: spacing.sm,
    },
    cardHeaderTextWrap: {
      flex: 1,
    },
    cardTitle: {
      ...typography.section,
      color: colors.textPrimary,
      marginBottom: spacing.md,
    },
    cardTitleCompact: {
      ...typography.section,
      color: colors.textPrimary,
      marginBottom: 2,
    },
    cardSubtitleCompact: {
      ...typography.meta,
      color: colors.textSecondary,
    },
    cardSubtitle: {
      ...typography.meta,
      color: colors.textSecondary,
      marginBottom: spacing.sm,
    },
    balanceValue: {
      ...typography.hero,
      letterSpacing: -0.5,
      marginBottom: spacing.md,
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
      backgroundColor: colors.surfaceElevated,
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
    hairlineTop: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.borderHairline,
    },
    donutWrap: {
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: spacing.sm,
    },
    donutCenter: {
      alignItems: 'center',
      justifyContent: 'center',
    },
    donutCenterLabel: {
      ...typography.badge,
      color: colors.textSecondary,
      marginBottom: 2,
    },
    donutCenterValue: {
      ...typography.section,
      fontFamily: theme.fonts.bold,
    },
    legendList: {
      marginTop: spacing.md,
    },
    legendRow: {
      minHeight: 46,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: 6,
    },
    legendDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
    },
    legendName: {
      ...typography.body,
      color: colors.textPrimary,
      flex: 1,
      fontSize: 14,
    },
    legendShare: {
      ...typography.meta,
      ...typography.numeric,
      color: colors.textSecondary,
      minWidth: 38,
      textAlign: 'right',
    },
    legendAmount: {
      ...typography.body,
      fontFamily: theme.fonts.semiBold,
      fontSize: 14,
      minWidth: 88,
      maxWidth: 118,
      textAlign: 'right',
    },
    topRow: {
      minHeight: 58,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.sm,
    },
    rankNumber: {
      ...typography.meta,
      ...typography.numeric,
      fontFamily: theme.fonts.semiBold,
      color: colors.textSecondary,
      width: 18,
      textAlign: 'center',
    },
    topInfo: {
      flex: 1,
      minWidth: 0,
    },
    topName: {
      ...typography.body,
      color: colors.textPrimary,
    },
    topMeta: {
      ...typography.meta,
      color: colors.textSecondary,
      marginTop: 1,
    },
    topAmount: {
      ...typography.body,
      fontFamily: theme.fonts.semiBold,
      textAlign: 'right',
    },
    emptyText: {
      ...typography.meta,
      color: colors.textSecondary,
    },
    cardEmptyState: {
      paddingVertical: spacing.lg,
    },
    trendLegendRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      marginBottom: spacing.md,
    },
    trendLegendPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: colors.surfaceElevated,
      borderRadius: radii.pill,
      paddingHorizontal: 10,
      paddingVertical: 4,
    },
    trendLegendText: {
      ...typography.badge,
      color: colors.textSecondary,
    },
    chartWrap: {
      alignItems: 'center',
      marginTop: spacing.xs,
    },
    budgetList: {
      marginTop: spacing.xs,
    },
    budgetRow: {
      minHeight: layout.minTouchTarget,
      paddingVertical: spacing.md,
      gap: spacing.sm,
    },
    budgetTopRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    budgetMetaCol: {
      flex: 1,
      minWidth: 0,
      gap: 1,
    },
    budgetName: {
      ...typography.body,
      color: colors.textPrimary,
    },
    budgetPercent: {
      ...typography.body,
      ...typography.numeric,
      fontFamily: theme.fonts.bold,
    },
    budgetAmountsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    budgetSpent: {
      ...typography.meta,
      fontFamily: theme.fonts.semiBold,
    },
    budgetOf: {
      ...typography.meta,
      color: colors.textSecondary,
    },
    budgetLimit: {
      ...typography.meta,
      color: colors.textSecondary,
    },
    setBudgetButton: {
      marginTop: spacing.sm,
    },
    modalOverlay: {
      flex: 1,
      justifyContent: 'flex-end',
    },
    modalBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.55)',
    },
    sheet: {
      borderTopLeftRadius: radii.card,
      borderTopRightRadius: radii.card,
      borderTopWidth: StyleSheet.hairlineWidth,
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.sm,
      maxHeight: '85%',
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
    sheetLabel: {
      ...typography.meta,
      fontFamily: theme.fonts.semiBold,
      color: colors.textSecondary,
      marginTop: spacing.xs,
    },
    sheetChipRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
    },
    sheetHint: {
      ...typography.badge,
      color: colors.textSecondary,
    },
    sheetHintAmount: {
      ...typography.badge,
      fontFamily: theme.fonts.semiBold,
      color: colors.textPrimary,
    },
    amountWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: 54,
      borderWidth: StyleSheet.hairlineWidth,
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
    removeButton: {
      marginTop: spacing.xs,
    },
  });
}
