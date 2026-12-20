import { format } from 'date-fns';
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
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
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AmountText,
  AppButton,
  Card,
  Chip,
  EmptyState,
  ProgressBar,
  ScreenContainer,
  useTheme,
  type AmountTone,
} from '../../src/components';
import { AskLedgerModal } from '../../src/components/AskLedgerModal';
import { EXPENSE_CATEGORIES } from '../../src/constants/categories';
import type { AppTheme, ThemeColors } from '../../src/constants/theme';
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

/** Theme colour tokens cycled across the fixed category list (no hardcoded hex). */
const CHART_COLOR_TOKENS: readonly (keyof ThemeColors)[] = [
  'accent',
  'info',
  'warning',
  'expense',
  'income',
  'danger',
  'textSecondary',
];

const CATEGORY_COLOR_INDEX: Readonly<Record<string, number>> =
  EXPENSE_CATEGORIES.reduce<Record<string, number>>((acc, category, index) => {
    acc[category] = index;
    return acc;
  }, {});

const TREND_BAR_WIDTH = 9;
const TREND_BAR_GAP = 4;
const TREND_SPACER_WIDTH = 3;
const TREND_Y_AXIS_WIDTH = 44;

function getCategoryColor(theme: AppTheme, category: string): string {
  const index = CATEGORY_COLOR_INDEX[category];
  if (index === undefined) {
    return theme.colors.textSecondary;
  }
  const token = CHART_COLOR_TOKENS[index % CHART_COLOR_TOKENS.length];
  return theme.colors[token];
}

function formatMonthLabel(month: string): string {
  const parsed = parseISOStrict(`${month}-01`);
  return parsed ? format(parsed, 'MMM yyyy') : month;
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
    setSelectedMonth((prev) => shiftMonthISO(prev, -1));
  }, []);

  const handleNextMonth = useCallback(() => {
    setSelectedMonth((prev) =>
      prev < currentMonthISO() ? shiftMonthISO(prev, 1) : prev
    );
  }, []);

  const handleJumpToCurrent = useCallback(() => {
    setSelectedMonth(currentMonthISO());
  }, []);

  const handleRetry = useCallback(() => {
    setReloadKey((key) => key + 1);
  }, []);

  const handleOpenAskLedger = useCallback(() => {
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
        color: getCategoryColor(theme, item.category),
      })),
    [positiveBreakdown, theme]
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
          frontColor: theme.colors.surface,
          barWidth: TREND_SPACER_WIDTH,
        });
        labels.push('');
      }
    });

    return { data, labels };
  }, [
    trend,
    theme.colors.expense,
    theme.colors.income,
    theme.colors.surface,
  ]);

  return (
    <ScreenContainer padded={false} edges={['left', 'right']}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.monthSwitcher}>
          <Pressable
            onPress={handlePrevMonth}
            accessibilityRole="button"
            accessibilityLabel="Previous month"
            style={({ pressed }) => [
              styles.navButton,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                opacity: pressed ? 0.7 : 1,
              },
            ]}
          >
            <Text style={styles.navButtonText}>‹</Text>
          </Pressable>

          <View style={styles.monthCenter}>
            <Text style={styles.monthLabel} numberOfLines={1}>
              {monthLabel}
            </Text>
            {isCurrentMonth ? (
              <Text style={styles.monthHint}>This month</Text>
            ) : (
              <Chip label="This Month" onPress={handleJumpToCurrent} />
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
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                opacity: !canGoNext ? 0.35 : pressed ? 0.7 : 1,
              },
            ]}
          >
            <Text style={styles.navButtonText}>›</Text>
          </Pressable>
        </View>

        <View style={styles.askLedgerRow}>
          <AppButton
            label="Ask Ledger"
            variant="secondary"
            onPress={handleOpenAskLedger}
            accessibilityLabel="Ask My Ledger"
          />
        </View>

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
            <Card style={styles.card}>
              <Text style={styles.cardEyebrow}>{monthLabel} totals</Text>
              <Text style={styles.balanceLabel}>Net Balance</Text>
              <AmountText
                paise={totals.balance}
                tone={totals.balance < 0 ? 'expense' : 'neutral'}
                respectMask
                fit
                style={styles.balanceValue}
              />
              <View style={styles.summaryRow}>
                <View style={styles.summaryCol}>
                  <Text style={styles.statLabel}>Spent</Text>
                  <AmountText
                    paise={totals.spent}
                    tone="expense"
                    respectMask
                    fit
                    style={styles.statValue}
                  />
                </View>
                <View style={styles.summaryDivider} />
                <View style={styles.summaryCol}>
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
            </Card>

            <Card style={styles.card}>
              <Text style={styles.cardTitle}>Category Breakdown</Text>
              {hasBreakdown ? (
                <>
                  <View style={styles.donutWrap}>
                    <PieChart
                      data={pieData}
                      donut
                      radius={82}
                      innerRadius={54}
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
                    {positiveBreakdown.map((item) => (
                      <View key={item.category} style={styles.legendRow}>
                        <View
                          style={[
                            styles.legendDot,
                            {
                              backgroundColor: getCategoryColor(
                                theme,
                                item.category
                              ),
                            },
                          ]}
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

            <Card style={styles.card}>
              <Text style={styles.cardTitle}>Top 5 Categories</Text>
              {topCategories.length === 0 ? (
                <Text style={styles.emptyText}>
                  No category spending this month.
                </Text>
              ) : (
                topCategories.map((item, index) => (
                  <View key={item.category} style={styles.topRow}>
                    <View
                      style={[
                        styles.rankBadge,
                        {
                          backgroundColor: getCategoryColor(
                            theme,
                            item.category
                          ),
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.rankText,
                          { color: theme.colors.onAccent },
                        ]}
                      >
                        {index + 1}
                      </Text>
                    </View>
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

            <Card style={styles.card}>
              <Text style={styles.cardTitle}>Category Budgets</Text>
              <Text style={styles.cardSubtitle}>
                Monthly limits vs {monthLabel} spending
              </Text>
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
                    {budgetRows.map((item) => {
                      const isOver = item.ratio >= 1;
                      const isWarning = item.ratio >= 0.8 && item.ratio < 1;
                      const statusColor = isOver
                        ? theme.colors.danger
                        : isWarning
                          ? theme.colors.warning
                          : theme.colors.textSecondary;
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
                            { opacity: pressed ? 0.75 : 1 },
                          ]}
                        >
                          <View style={styles.budgetTopRow}>
                            <Text
                              style={styles.budgetName}
                              numberOfLines={1}
                            >
                              {item.category}
                            </Text>
                            <Text
                              style={[
                                styles.budgetPercent,
                                { color: statusColor },
                              ]}
                            >
                              {item.percentLabel}
                            </Text>
                          </View>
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
                          <ProgressBar
                            ratio={item.ratio}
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

            <Card style={styles.card}>
              <Text style={styles.cardTitle}>6-Month Trend</Text>
              <Text style={styles.cardSubtitle}>
                Spent vs income · 6 months to {monthLabel}
              </Text>
              {hasTrend ? (
                <>
                  <View style={styles.trendLegendRow}>
                    <View style={styles.trendLegendItem}>
                      <View
                        style={[
                          styles.legendDot,
                          { backgroundColor: theme.colors.expense },
                        ]}
                      />
                      <Text style={styles.trendLegendText}>Spent</Text>
                    </View>
                    <View style={styles.trendLegendItem}>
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
                      height={176}
                      maxValue={trendMaxValue}
                      noOfSections={4}
                      barWidth={TREND_BAR_WIDTH}
                      spacing={TREND_BAR_GAP}
                      initialSpacing={8}
                      endSpacing={8}
                      barBorderRadius={4}
                      rulesColor={theme.colors.border}
                      rulesThickness={1}
                      xAxisColor={theme.colors.border}
                      xAxisThickness={1}
                      yAxisThickness={0}
                      yAxisLabelWidth={TREND_Y_AXIS_WIDTH}
                      yAxisTextStyle={{
                        color: theme.colors.textSecondary,
                        fontSize: 10,
                      }}
                      xAxisLabelTextStyle={{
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
                    borderColor: theme.colors.border,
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
      paddingTop: spacing.lg,
      paddingBottom: layout.bottomListPadding,
    },
    monthSwitcher: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      marginBottom: spacing.lg,
    },
    navButton: {
      width: layout.minTouchTarget,
      height: layout.minTouchTarget,
      borderRadius: radii.control,
      borderWidth: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    navButtonText: {
      fontSize: 26,
      lineHeight: 30,
      fontWeight: '500',
      color: colors.textPrimary,
    },
    monthCenter: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 2,
    },
    askLedgerRow: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      marginTop: -spacing.sm,
      marginBottom: spacing.lg,
    },
    monthLabel: {
      ...typography.title,
      color: colors.textPrimary,
    },
    monthHint: {
      ...typography.meta,
      color: colors.textSecondary,
    },
    card: {
      marginBottom: spacing.lg,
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
    cardEyebrow: {
      ...typography.meta,
      color: colors.textSecondary,
      marginBottom: spacing.sm,
    },
    cardTitle: {
      ...typography.section,
      color: colors.textPrimary,
      marginBottom: spacing.md,
    },
    cardSubtitle: {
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
      fontWeight: '700',
    },
    legendList: {
      marginTop: spacing.md,
      gap: spacing.xs,
    },
    legendRow: {
      minHeight: 32,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    legendDot: {
      width: 10,
      height: 10,
      borderRadius: 5,
    },
    legendName: {
      ...typography.meta,
      color: colors.textPrimary,
      flex: 1,
    },
    legendShare: {
      ...typography.meta,
      ...typography.numeric,
      color: colors.textSecondary,
      minWidth: 40,
      textAlign: 'right',
    },
    legendAmount: {
      ...typography.meta,
      fontWeight: '600',
      minWidth: 96,
      maxWidth: 120,
      textAlign: 'right',
    },
    topRow: {
      minHeight: layout.minTouchTarget,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingVertical: spacing.xs,
    },
    rankBadge: {
      width: 32,
      height: 32,
      borderRadius: 16,
      alignItems: 'center',
      justifyContent: 'center',
    },
    rankText: {
      ...typography.badge,
      fontWeight: '700',
    },
    topInfo: {
      flex: 1,
    },
    topName: {
      ...typography.body,
      fontWeight: '600',
      color: colors.textPrimary,
    },
    topMeta: {
      ...typography.meta,
      color: colors.textSecondary,
      marginTop: 2,
    },
    topAmount: {
      ...typography.body,
      fontWeight: '600',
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
      gap: spacing.lg,
      marginBottom: spacing.sm,
    },
    trendLegendItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
    },
    trendLegendText: {
      ...typography.meta,
      color: colors.textSecondary,
    },
    chartWrap: {
      alignItems: 'center',
      marginTop: spacing.xs,
    },
    budgetList: {
      gap: spacing.md,
    },
    budgetRow: {
      minHeight: layout.minTouchTarget,
      paddingVertical: spacing.xs,
      gap: spacing.xs,
    },
    budgetTopRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    budgetName: {
      ...typography.body,
      fontWeight: '600',
      color: colors.textPrimary,
      flex: 1,
    },
    budgetPercent: {
      ...typography.body,
      ...typography.numeric,
      fontWeight: '700',
    },
    budgetAmountsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
    },
    budgetSpent: {
      ...typography.meta,
      fontWeight: '600',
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
      marginTop: spacing.md,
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
      fontWeight: '600',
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
      fontWeight: '600',
      color: colors.textPrimary,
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
