import { format } from 'date-fns';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { ChevronLeft, ChevronRight, Sparkles } from 'lucide-react-native';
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
  AnimatedPressable,
  AppButton,
  Card,
  CategoryIconBadge,
  Chip,
  EmptyState,
  GlassCard,
  ProgressBar,
  ScreenContainer,
  useAppTheme,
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

const CATEGORY_INDEX: Readonly<Record<string, number>> =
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

function getRampColor(theme: AppTheme, index: number): string {
  const ramp = theme.colors.chartRamp;
  return ramp[index % ramp.length];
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
  return pct < 1 ? '<1%' : `${Math.round(pct)}%`;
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
  return Number.isInteger(rupees)
    ? String(rupees)
    : rupees.toFixed(2).replace(/0$/, '');
}

interface BudgetRow {
  category: string;
  limit: number;
  spent: number;
  ratio: number;
  percentLabel: string;
}

export default function SummaryScreen() {
  const db = useSQLiteContext();
  const { theme } = useAppTheme();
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

  const handleSaveBudget = useCallback(async () => {
    setBudgetFormError(null);

    const category = budgetEditCategory ?? budgetCategoryDraft;
    if (!category) {
      setBudgetFormError('Select a category.');
      return;
    }

    const cleaned = budgetLimitText.replace(/,/g, '').trim();
    if (!cleaned || !/^\d+(\.\d{1,2})?$/.test(cleaned)) {
      setBudgetFormError('Enter a valid amount in rupees.');
      return;
    }

    const limitPaise = toPaise(Number(cleaned));
    if (!Number.isInteger(limitPaise) || limitPaise <= 0) {
      setBudgetFormError('Amount must be > 0.');
      return;
    }

    try {
      setBudgetSubmitAction('save');
      await upsertBudget(db, category, limitPaise);
      setBudgets(await listBudgets(db));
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
    if (!budgetEditCategory) {
      return;
    }
    try {
      setBudgetFormError(null);
      setBudgetSubmitAction('delete');
      await deleteBudget(db, budgetEditCategory);
      setBudgets(await listBudgets(db));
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
      positiveBreakdown.map((item, idx) => ({
        value: item.total,
        color: getRampColor(theme, idx),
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
        const aIdx = CATEGORY_INDEX[a.category] ?? Number.MAX_SAFE_INTEGER;
        const bIdx = CATEGORY_INDEX[b.category] ?? Number.MAX_SAFE_INTEGER;
        return aIdx !== bIdx ? aIdx - bIdx : a.category.localeCompare(b.category);
      });
  }, [budgets, breakdown]);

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

  // Cohesive Aurora bars: emerald = In (income), rose = Out (spent)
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

  const bottomClearance = Math.max(insets.bottom, 16) + 112;

  return (
    <ScreenContainer transparent padded={false} edges={['left', 'right']}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: bottomClearance },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Clean month pill switcher */}
        <View style={styles.monthPill}>
          <Pressable
            onPress={handlePrevMonth}
            accessibilityRole="button"
            accessibilityLabel="Previous month"
            style={({ pressed }) => [
              styles.navButton,
              pressed && styles.pressed,
            ]}
          >
            <ChevronLeft
              size={20}
              color={theme.colors.textPrimary}
              strokeWidth={1.9}
            />
          </Pressable>

          <Pressable
            onPress={!isCurrentMonth ? handleJumpToCurrent : undefined}
            style={styles.monthCenter}
          >
            <Text style={styles.monthLabel} numberOfLines={1}>
              {monthLabel}
            </Text>
          </Pressable>

          <Pressable
            onPress={handleNextMonth}
            disabled={!canGoNext}
            accessibilityRole="button"
            accessibilityLabel="Next month"
            accessibilityState={{ disabled: !canGoNext }}
            style={({ pressed }) => [
              styles.navButton,
              !canGoNext && { opacity: 0.25 },
              pressed && canGoNext && styles.pressed,
            ]}
          >
            <ChevronRight
              size={20}
              color={theme.colors.textPrimary}
              strokeWidth={1.9}
            />
          </Pressable>
        </View>

        {error ? (
          <Card style={styles.messageCard}>
            <Text style={styles.errorText}>{error}</Text>
            <AppButton label="Retry" variant="secondary" onPress={handleRetry} />
          </Card>
        ) : !isMonthReady ? (
          <View style={styles.loadingWrap}>
            <ActivityIndicator size="small" color={theme.colors.textPrimary} />
          </View>
        ) : (
          <>
            {/* Balance hero strip */}
            <Animated.View
              entering={reducedMotion ? undefined : FadeInDown.duration(220)}
              style={styles.heroBlock}
            >
              <Text style={styles.sectionLabel}>NET BALANCE</Text>
              <AmountText
                paise={totals.balance}
                tone={totals.balance < 0 ? 'expense' : 'neutral'}
                respectMask
                fit
                style={styles.balanceValue}
              />
              <View style={styles.inOutRow}>
                <View style={styles.inOutItem}>
                  <Text style={styles.inOutLabel}>IN</Text>
                  <AmountText
                    paise={totals.income}
                    tone="income"
                    respectMask
                    fit
                    style={styles.inOutValue}
                  />
                </View>
                <View style={styles.inOutDivider} />
                <View style={styles.inOutItem}>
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
            </Animated.View>

            {/* Ask Ledger copper-to-patina-teal gradient pill */}
            <AnimatedPressable
              onPress={() => setAskLedgerVisible(true)}
              haptic="light"
              pressScale={0.97}
              accessibilityLabel="Ask Ledger"
              contentStyle={styles.askBtn}
            >
              <LinearGradient
                colors={theme.gradients.aiSignature}
                start={{ x: 0, y: 0.5 }}
                end={{ x: 1, y: 0.5 }}
                style={StyleSheet.absoluteFill}
              />
              <Sparkles
                size={16}
                color={theme.colors.onGradient}
                strokeWidth={2.1}
              />
              <Text style={styles.askBtnText}>Ask Ledger</Text>
            </AnimatedPressable>

            {/* Donut Breakdown */}
            <Animated.View
              entering={
                reducedMotion ? undefined : FadeInDown.duration(240).delay(40)
              }
              style={styles.section}
            >
              <Text style={styles.sectionLabelSpaced}>BREAKDOWN</Text>
              <GlassCard blur radius={theme.radii.card} padding={theme.spacing.lg}>
                {hasBreakdown ? (
                  <>
                    <View style={styles.donutWrap}>
                      <PieChart
                        data={pieData}
                        donut
                        radius={80}
                        innerRadius={56}
                        strokeWidth={2}
                        strokeColor={theme.colors.surfaceSolid}
                        innerCircleColor={theme.colors.surfaceSolid}
                        focusOnPress={false}
                        centerLabelComponent={() => (
                          <View style={styles.donutCenter}>
                            <Text style={styles.donutLabel}>OUT</Text>
                            <AmountText
                              paise={breakdownTotal}
                              compact
                              respectMask
                              style={styles.donutValue}
                            />
                          </View>
                        )}
                      />
                    </View>

                    <View style={styles.listBlock}>
                      {positiveBreakdown.map((item, idx) => (
                        <View
                          key={item.category}
                          style={[
                            styles.legendRow,
                            idx > 0 && styles.hairlineTop,
                          ]}
                        >
                          <View
                            style={[
                              styles.dot,
                              { backgroundColor: getRampColor(theme, idx) },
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
                    title="No spending"
                    style={styles.cardEmpty}
                  />
                )}
              </GlassCard>
            </Animated.View>

            {/* Top Categories */}
            {topCategories.length > 0 ? (
              <Animated.View
                entering={
                  reducedMotion ? undefined : FadeInDown.duration(240).delay(80)
                }
                style={styles.section}
              >
                <Text style={styles.sectionLabelSpaced}>TOP CATEGORIES</Text>
                <View style={styles.flatList}>
                  {topCategories.map((item, index) => (
                    <View
                      key={item.category}
                      style={[
                        styles.topRow,
                        index > 0 && styles.hairlineTop,
                      ]}
                    >
                      <CategoryIconBadge
                        category={item.category}
                        size={36}
                        iconSize={16}
                      />
                      <View style={styles.topInfo}>
                        <Text style={styles.topName} numberOfLines={1}>
                          {item.category}
                        </Text>
                        <Text style={styles.topMeta}>
                          {item.count} · {formatShare(item.share)}
                        </Text>
                      </View>
                      <AmountText
                        paise={item.total}
                        respectMask
                        style={styles.topAmount}
                      />
                    </View>
                  ))}
                </View>
              </Animated.View>
            ) : null}

            {/* Budgets */}
            <Animated.View
              entering={
                reducedMotion ? undefined : FadeInDown.duration(240).delay(110)
              }
              style={styles.section}
            >
              <View style={styles.sectionHeaderRow}>
                <Text style={styles.sectionLabel}>BUDGETS</Text>
                <Pressable
                  onPress={openNewBudgetSheet}
                  hitSlop={{ top: 10, bottom: 10, left: 12, right: 12 }}
                  accessibilityRole="button"
                >
                  <Text style={styles.actionLink}>+ Set</Text>
                </Pressable>
              </View>

              {budgetRows.length === 0 ? (
                <Card>
                  <EmptyState
                    title="No budgets"
                    actionLabel="Set budget"
                    onAction={openNewBudgetSheet}
                    style={styles.cardEmpty}
                  />
                </Card>
              ) : (
                <View style={styles.flatList}>
                  {budgetRows.map((item, index) => {
                    const isOver = item.ratio >= 1;
                    const isWarn = item.ratio >= 0.8 && item.ratio < 1;
                    const tone: AmountTone = isOver
                      ? 'danger'
                      : isWarn
                        ? 'warning'
                        : 'neutral';

                    return (
                      <Pressable
                        key={item.category}
                        onPress={() => openEditBudgetSheet(item.category)}
                        accessibilityRole="button"
                        accessibilityLabel={`Edit ${item.category} budget`}
                        style={({ pressed }) => [
                          styles.budgetRow,
                          index > 0 && styles.hairlineTop,
                          pressed && styles.pressed,
                        ]}
                      >
                        <View style={styles.budgetTopRow}>
                          <Text style={styles.budgetName} numberOfLines={1}>
                            {item.category}
                          </Text>
                          <View style={styles.budgetAmountsRow}>
                            <AmountText
                              paise={item.spent}
                              tone={tone}
                              respectMask
                              compact
                              style={styles.budgetSpent}
                            />
                            <Text style={styles.budgetSlash}>/</Text>
                            <AmountText
                              paise={item.limit}
                              respectMask
                              compact
                              style={styles.budgetLimit}
                            />
                          </View>
                        </View>
                        <ProgressBar
                          ratio={item.ratio}
                          height={6}
                          accessibilityLabel={`${item.category} ${item.percentLabel}`}
                        />
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </Animated.View>

            {/* 6-Month Trend */}
            <Animated.View
              entering={
                reducedMotion ? undefined : FadeInDown.duration(240).delay(140)
              }
              style={styles.section}
            >
              <View style={styles.sectionHeaderRow}>
                <Text style={styles.sectionLabel}>6-MONTH TREND</Text>
                <View style={styles.trendLegendRow}>
                  <View style={styles.legendItem}>
                    <View
                      style={[
                        styles.dot,
                        { backgroundColor: theme.colors.expense },
                      ]}
                    />
                    <Text style={styles.legendText}>Out</Text>
                  </View>
                  <View style={styles.legendItem}>
                    <View
                      style={[
                        styles.dot,
                        { backgroundColor: theme.colors.income },
                      ]}
                    />
                    <Text style={styles.legendText}>In</Text>
                  </View>
                </View>
              </View>

              <Card>
                {hasTrend ? (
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
                      barBorderTopLeftRadius={4}
                      barBorderTopRightRadius={4}
                      rulesColor={theme.colors.border}
                      rulesThickness={1}
                      xAxisColor={theme.colors.border}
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
                ) : (
                  <EmptyState
                    title="No 6-month data"
                    style={styles.cardEmpty}
                  />
                )}
              </Card>
            </Animated.View>
          </>
        )}
      </ScrollView>

      <AskLedgerModal
        visible={askLedgerVisible}
        onRequestClose={() => setAskLedgerVisible(false)}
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
            style={[styles.modalBackdrop, { backgroundColor: theme.colors.scrim }]}
            onPress={closeBudgetSheet}
            accessibilityLabel="Close budget sheet"
          />
          <View
            style={[
              styles.sheet,
              {
                backgroundColor: theme.colors.surfaceSolid,
                borderColor: theme.colors.borderSpecular,
                paddingBottom: Math.max(insets.bottom, theme.spacing.xl),
              },
            ]}
          >
            <View
              style={[
                styles.sheetHandle,
                { backgroundColor: theme.colors.borderSpecular },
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
                  ? `${budgetEditCategory} budget`
                  : 'Set budget'}
              </Text>

              {budgetEditCategory === null ? (
                <View style={styles.sheetChipRow}>
                  {EXPENSE_CATEGORIES.map((category) => (
                    <Chip
                      key={category}
                      label={category}
                      active={budgetCategoryDraft === category}
                      onPress={() => {
                        setBudgetCategoryDraft(category);
                        setBudgetFormError(null);
                      }}
                      disabled={budgetSubmitAction !== null}
                    />
                  ))}
                </View>
              ) : null}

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
                    if (budgetFormError) setBudgetFormError(null);
                  }}
                  placeholder="0"
                  placeholderTextColor={theme.colors.textMuted}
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
                  style={styles.flex1}
                />
                <AppButton
                  label="Save"
                  onPress={handleSaveBudget}
                  loading={budgetSubmitAction === 'save'}
                  disabled={budgetSubmitAction !== null}
                  style={styles.flex1}
                />
              </View>
              {budgetEditCategory !== null ? (
                <AppButton
                  label="Remove"
                  variant="destructive"
                  onPress={handleDeleteBudget}
                  loading={budgetSubmitAction === 'delete'}
                  disabled={budgetSubmitAction !== null}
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
    flex1: {
      flex: 1,
    },
    scroll: {
      flex: 1,
    },
    content: {
      paddingHorizontal: layout.screenPadding,
      paddingTop: spacing.sm,
    },
    pressed: {
      opacity: 0.65,
    },
    monthPill: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: spacing.xs,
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
      minHeight: layout.minTouchTarget,
    },
    monthLabel: {
      ...typography.section,
      color: colors.textPrimary,
    },
    loadingWrap: {
      paddingVertical: 48,
      alignItems: 'center',
    },
    messageCard: {
      marginTop: spacing.lg,
      alignItems: 'center',
      gap: spacing.md,
    },
    errorText: {
      ...typography.body,
      color: colors.danger,
      textAlign: 'center',
    },
    heroBlock: {
      paddingTop: spacing.xl,
      paddingBottom: spacing.xl,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    sectionLabel: {
      ...typography.sectionLabel,
      color: colors.textSecondary,
    },
    sectionLabelSpaced: {
      ...typography.sectionLabel,
      color: colors.textSecondary,
      marginBottom: spacing.sm,
    },
    balanceValue: {
      ...typography.hero,
      letterSpacing: -0.8,
      marginTop: spacing.xs,
      marginBottom: spacing.lg,
    },
    inOutRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.lg,
    },
    inOutItem: {
      flexDirection: 'row',
      alignItems: 'baseline',
      gap: spacing.sm,
      flex: 1,
      minWidth: 0,
    },
    inOutLabel: {
      ...typography.sectionLabel,
      color: colors.textMuted,
    },
    inOutValue: {
      ...typography.section,
      fontFamily: theme.fonts.bold,
    },
    inOutDivider: {
      width: 1,
      height: 18,
      backgroundColor: colors.border,
    },
    askBtn: {
      marginTop: spacing.lg,
      minHeight: layout.minTouchTarget,
      borderRadius: radii.pill,
      overflow: 'hidden',
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.borderSpecular,
      shadowColor: colors.accent,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.28,
      shadowRadius: 8,
      elevation: 4,
    },
    askBtnText: {
      ...typography.body,
      fontFamily: theme.fonts.bold,
      color: colors.onGradient,
    },
    section: {
      marginTop: spacing.xl,
    },
    sectionHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: spacing.sm,
      minHeight: 28,
    },
    actionLink: {
      ...typography.badge,
      color: colors.textPrimary,
    },
    flatList: {
      borderTopWidth: 1,
      borderBottomWidth: 1,
      borderColor: colors.border,
    },
    hairlineTop: {
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    donutWrap: {
      alignItems: 'center',
      paddingVertical: spacing.sm,
    },
    donutCenter: {
      alignItems: 'center',
    },
    donutLabel: {
      ...typography.sectionLabel,
      color: colors.textMuted,
      marginBottom: 2,
    },
    donutValue: {
      ...typography.section,
      fontFamily: theme.fonts.bold,
    },
    listBlock: {
      marginTop: spacing.md,
    },
    legendRow: {
      minHeight: 44,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.xs,
    },
    dot: {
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
      minWidth: 36,
      textAlign: 'right',
    },
    legendAmount: {
      ...typography.body,
      fontFamily: theme.fonts.semiBold,
      fontSize: 14,
      minWidth: 84,
      textAlign: 'right',
    },
    topRow: {
      minHeight: 60,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingVertical: 14,
    },
    topInfo: {
      flex: 1,
      minWidth: 0,
    },
    topName: {
      ...typography.body,
      fontFamily: theme.fonts.semiBold,
      color: colors.textPrimary,
    },
    topMeta: {
      ...typography.meta,
      color: colors.textSecondary,
      marginTop: 1,
    },
    topAmount: {
      ...typography.body,
      fontFamily: theme.fonts.bold,
      textAlign: 'right',
    },
    budgetRow: {
      minHeight: layout.minTouchTarget,
      paddingVertical: 14,
      gap: spacing.sm,
    },
    budgetTopRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    budgetName: {
      ...typography.body,
      fontFamily: theme.fonts.semiBold,
      color: colors.textPrimary,
      flex: 1,
    },
    budgetAmountsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    budgetSpent: {
      ...typography.meta,
      fontFamily: theme.fonts.bold,
    },
    budgetSlash: {
      ...typography.meta,
      color: colors.textMuted,
    },
    budgetLimit: {
      ...typography.meta,
      color: colors.textSecondary,
    },
    trendLegendRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
    },
    legendItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    legendText: {
      ...typography.badge,
      color: colors.textSecondary,
    },
    chartWrap: {
      alignItems: 'center',
      paddingTop: spacing.xs,
    },
    cardEmpty: {
      paddingVertical: spacing.lg,
    },
    modalOverlay: {
      flex: 1,
      justifyContent: 'flex-end',
    },
    modalBackdrop: {
      flex: 1,
    },
    sheet: {
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      borderTopWidth: 1,
      borderLeftWidth: 1,
      borderRightWidth: 1,
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.sm,
      maxHeight: '85%',
    },
    sheetScroll: {
      flexShrink: 1,
    },
    sheetContent: {
      gap: spacing.md,
      paddingBottom: spacing.sm,
    },
    sheetHandle: {
      alignSelf: 'center',
      width: 36,
      height: 4,
      borderRadius: 2,
      marginBottom: spacing.xs,
    },
    sheetTitle: {
      ...typography.title,
      color: colors.textPrimary,
    },
    sheetChipRow: {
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
    sheetError: {
      ...typography.meta,
      color: colors.danger,
    },
    sheetActions: {
      flexDirection: 'row',
      gap: spacing.sm,
    },
  });
}
