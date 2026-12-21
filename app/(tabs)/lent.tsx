import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { Plus, Search, Users, X } from 'lucide-react-native';
import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated, {
  FadeInDown,
  useReducedMotion,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AmountText,
  AnimatedPressable,
  AppButton,
  EmptyState,
  GlassCard,
  GlassSegmentedControl,
  ProgressBar,
  ScreenContainer,
  useAppTheme,
} from '../../src/components';
import { layout, radii, spacing } from '../../src/constants/theme';
import { differenceInCalendarDays } from 'date-fns';
import {
  getPendingTotals,
  getPersonLedger,
  listLendsByPerson,
  type PendingTotals,
  type PersonLendSummary,
} from '../../src/db/lends';
import { LendNudgeModal } from '../../src/components/LendNudgeModal';
import type { LendNudgeInput } from '../../src/services/ai';
import {
  formatDisplayDate,
  parseISOStrict,
  todayISO,
} from '../../src/utils/dates';

type LentFilter = 'lent' | 'borrowed' | 'settled';

const FILTERS: { key: LentFilter; label: string }[] = [
  { key: 'lent', label: 'Lent' },
  { key: 'borrowed', label: 'Borrowed' },
  { key: 'settled', label: 'Settled' },
];

const INITIAL_TOTALS: PendingTotals = {
  owedToMe: 0,
  owedByMe: 0,
  owedToMePeopleCount: 0,
  owedByMePeopleCount: 0,
  overdueCount: 0,
};

function lightHaptic(): void {
  if (Platform.OS === 'web') {
    return;
  }
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {
    // Ignore on devices without haptics.
  });
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

const PersonRow = React.memo(function PersonRow({
  item,
  index,
  isFirst,
  onPress,
  onNudge,
  onSettle,
}: {
  item: PersonLendSummary;
  index: number;
  isFirst: boolean;
  onPress: (personId: number) => void;
  onNudge: (item: PersonLendSummary) => void;
  onSettle: (personId: number) => void;
}) {
  const { theme } = useAppTheme();
  const reducedMotion = useReducedMotion();

  const isSettled = item.pendingCount === 0;
  const isOwedToMe = item.netPending > 0;
  const isOwedByMe = item.netPending < 0;
  const hasPartialRepayment =
    !isSettled && item.pendingPaid > 0 && item.pendingPrincipal > 0;
  const repaidRatio = hasPartialRepayment
    ? item.pendingPaid / item.pendingPrincipal
    : 0;

  let tone: 'income' | 'expense' | 'neutral' = 'neutral';
  if (isOwedToMe) tone = 'income';
  else if (isOwedByMe) tone = 'expense';

  const metaParts: string[] = [];
  if (!isSettled) {
    metaParts.push(`${item.pendingCount} open`);
    if (item.earliestDueDate) {
      metaParts.push(`Due ${formatDisplayDate(item.earliestDueDate)}`);
    }
  } else {
    metaParts.push('Settled');
  }

  const entering = reducedMotion
    ? undefined
    : FadeInDown.duration(220).delay(Math.min(index, 6) * 24);

  return (
    <Animated.View entering={entering}>
      <Pressable
        onPress={() => onPress(item.personId)}
        accessibilityRole="button"
        accessibilityLabel={`${item.name} ledger`}
        style={({ pressed }) => [
          styles.row,
          !isFirst && {
            borderTopWidth: 1,
            borderTopColor: theme.colors.border,
          },
          pressed && styles.pressed,
        ]}
      >
        <View style={styles.rowTop}>
          {/* Monochrome initials circle */}
          <View
            style={[
              styles.avatar,
              {
                backgroundColor: theme.colors.surfaceElevated,
                borderColor: theme.colors.border,
              },
            ]}
          >
            <Text
              style={[
                theme.typography.badge,
                {
                  color: theme.colors.textPrimary,
                  fontFamily: theme.fonts.bold,
                },
              ]}
            >
              {getInitials(item.name)}
            </Text>
          </View>

          <View style={styles.rowCenter}>
            <View style={styles.nameRow}>
              <Text
                style={[
                  theme.typography.body,
                  {
                    color: theme.colors.textPrimary,
                    fontFamily: theme.fonts.semiBold,
                    flexShrink: 1,
                  },
                ]}
                numberOfLines={1}
              >
                {item.name}
              </Text>
              {item.hasOverdue ? (
                <View style={styles.overdueRow}>
                  <View
                    style={[
                      styles.overdueDot,
                      { backgroundColor: theme.colors.danger },
                    ]}
                  />
                  <Text
                    style={[
                      theme.typography.badge,
                      { color: theme.colors.danger, fontSize: 11 },
                    ]}
                  >
                    OVERDUE
                  </Text>
                </View>
              ) : null}
            </View>
            <Text
              style={[
                theme.typography.meta,
                { color: theme.colors.textSecondary },
              ]}
              numberOfLines={1}
            >
              {metaParts.join(' · ')}
            </Text>
          </View>

          <AmountText
            paise={Math.abs(item.netPending)}
            tone={tone}
            fit
            style={[theme.typography.section, { fontFamily: theme.fonts.bold }]}
          />
        </View>

        {hasPartialRepayment ? (
          <ProgressBar
            ratio={repaidRatio}
            height={5}
            tone="income"
            style={styles.progress}
            accessibilityLabel={`${Math.round(repaidRatio * 100)}% repaid`}
          />
        ) : null}

        {!isSettled ? (
          <View style={styles.actionRow}>
            {isOwedToMe ? (
              <Pressable
                onPress={() => onNudge(item)}
                accessibilityRole="button"
                accessibilityLabel={`Draft reminder for ${item.name}`}
                hitSlop={{ top: 6, bottom: 6 }}
                style={[
                  styles.smallBtn,
                  {
                    backgroundColor: theme.colors.surfaceElevated,
                    borderColor: theme.colors.border,
                  },
                ]}
              >
                <Text
                  style={[
                    theme.typography.badge,
                    { color: theme.colors.textPrimary },
                  ]}
                >
                  Nudge
                </Text>
              </Pressable>
            ) : null}
            <Pressable
              onPress={() => onSettle(item.personId)}
              accessibilityRole="button"
              accessibilityLabel={`Settle loan with ${item.name}`}
              hitSlop={{ top: 6, bottom: 6 }}
              style={[
                styles.smallBtn,
                {
                  backgroundColor: theme.colors.accent,
                  borderColor: theme.colors.accent,
                },
              ]}
            >
              <Text
                style={[
                  theme.typography.badge,
                  { color: theme.colors.onAccent },
                ]}
              >
                Settle
              </Text>
            </Pressable>
          </View>
        ) : null}
      </Pressable>
    </Animated.View>
  );
});

export default function LentScreen() {
  const db = useSQLiteContext();
  const { theme } = useAppTheme();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();

  const [totals, setTotals] = useState<PendingTotals>(INITIAL_TOTALS);
  const [people, setPeople] = useState<PersonLendSummary[]>([]);
  const [filter, setFilter] = useState<LentFilter>('lent');
  const [hasLoaded, setHasLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [nudgeTarget, setNudgeTarget] = useState<LendNudgeInput | null>(null);

  useFocusEffect(
    useCallback(() => {
      let active = true;

      (async () => {
        try {
          if (active) setError(null);
          const [nextTotals, nextPeople] = await Promise.all([
            getPendingTotals(db),
            listLendsByPerson(db),
          ]);
          if (active) {
            setTotals(nextTotals);
            setPeople(nextPeople);
          }
        } catch (err) {
          if (active) {
            setError(
              err instanceof Error ? err.message : 'Failed to load lends.'
            );
          }
        } finally {
          if (active) {
            setHasLoaded(true);
            setIsRefreshing(false);
          }
        }
      })();

      return () => {
        active = false;
      };
    }, [db, refreshTick])
  );

  const filteredPeople = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return people.filter((p) => {
      if (filter === 'lent' && !(p.pendingCount > 0 && p.owedToMe > 0)) {
        return false;
      }
      if (filter === 'borrowed' && !(p.pendingCount > 0 && p.owedByMe > 0)) {
        return false;
      }
      if (filter === 'settled' && p.pendingCount !== 0) {
        return false;
      }
      if (q && !p.name.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [people, filter, searchQuery]);

  const handlePullRefresh = useCallback(() => {
    setIsRefreshing(true);
    setRefreshTick((t) => t + 1);
  }, []);

  const handleFilterChange = useCallback((next: LentFilter) => {
    lightHaptic();
    setFilter(next);
  }, []);

  const handlePersonPress = useCallback((personId: number) => {
    lightHaptic();
    router.navigate({
      pathname: '/person/[id]',
      params: { id: String(personId) },
    });
  }, []);

  const handleSettlePress = useCallback((personId: number) => {
    lightHaptic();
    router.navigate({
      pathname: '/person/[id]',
      params: { id: String(personId), openSettle: '1' },
    });
  }, []);

  const handleNudgePress = useCallback(
    (item: PersonLendSummary) => {
      lightHaptic();
      const today = parseISOStrict(todayISO());
      void (async () => {
        try {
          const ledger = await getPersonLedger(db, item.personId);
          const pendingLent = ledger?.lends.find(
            (l) =>
              l.direction === 'lent' &&
              l.status === 'pending' &&
              l.pendingAmount > 0
          );
          if (pendingLent) {
            const parsedDue = pendingLent.due_date
              ? parseISOStrict(pendingLent.due_date)
              : null;
            const daysOverdue =
              parsedDue && today
                ? Math.max(0, differenceInCalendarDays(today, parsedDue))
                : 0;
            setNudgeTarget({
              personName: item.name,
              remainingPaise: pendingLent.pendingAmount,
              dueDate: pendingLent.due_date,
              daysOverdue,
              note: pendingLent.note,
            });
            return;
          }
        } catch {
          // Fall back to summary row values if ledger fetch fails.
        }
        const parsedDue = item.earliestDueDate
          ? parseISOStrict(item.earliestDueDate)
          : null;
        const daysOverdue =
          parsedDue && today
            ? Math.max(0, differenceInCalendarDays(today, parsedDue))
            : 0;
        setNudgeTarget({
          personName: item.name,
          remainingPaise: item.owedToMe,
          dueDate: item.earliestDueDate,
          daysOverdue,
          note: null,
        });
      })();
    },
    [db]
  );

  const handleAddPress = useCallback(() => {
    lightHaptic();
    router.navigate('/add-lend');
  }, []);

  const keyExtractor = useCallback(
    (item: PersonLendSummary) => String(item.personId),
    []
  );

  const renderItem = useCallback(
    ({ item, index }: { item: PersonLendSummary; index: number }) => (
      <PersonRow
        item={item}
        index={index}
        isFirst={index === 0}
        onPress={handlePersonPress}
        onNudge={handleNudgePress}
        onSettle={handleSettlePress}
      />
    ),
    [handlePersonPress, handleNudgePress, handleSettlePress]
  );

  const listHeader = useMemo(
    () => (
      <View style={styles.headerBlock}>
        {/* 2-column glass metric strip with subtle emerald vs rose top accent sheen */}
        <Animated.View
          entering={reducedMotion ? undefined : FadeInDown.duration(220)}
          style={styles.metricStrip}
        >
          <GlassCard
            blur
            radius={radii.card}
            padding={spacing.md}
            style={styles.metricCard}
          >
            <LinearGradient
              colors={theme.gradients.income}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={styles.metricTopBar}
            />
            <Text
              style={[
                theme.typography.sectionLabel,
                { color: theme.colors.textSecondary },
              ]}
            >
              Owed to you
            </Text>
            <AmountText
              paise={totals.owedToMe}
              tone="income"
              fit
              style={[theme.typography.title, { fontFamily: theme.fonts.bold }]}
            />
          </GlassCard>

          <GlassCard
            blur
            radius={radii.card}
            padding={spacing.md}
            style={styles.metricCard}
          >
            <LinearGradient
              colors={theme.gradients.expense}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={styles.metricTopBar}
            />
            <Text
              style={[
                theme.typography.sectionLabel,
                { color: theme.colors.textSecondary },
              ]}
            >
              You owe
            </Text>
            <AmountText
              paise={totals.owedByMe}
              tone="expense"
              fit
              style={[theme.typography.title, { fontFamily: theme.fonts.bold }]}
            />
          </GlassCard>
        </Animated.View>

        {/* Sliding spring segmented pill filter */}
        <GlassSegmentedControl
          options={FILTERS}
          value={filter}
          onChange={handleFilterChange}
        />

        {/* Quick search */}
        <View
          style={[
            styles.searchWrap,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
            },
          ]}
        >
          <Search
            size={16}
            color={theme.colors.textMuted}
            strokeWidth={1.8}
          />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search people"
            placeholderTextColor={theme.colors.textMuted}
            autoCapitalize="none"
            autoCorrect={false}
            style={[
              theme.typography.body,
              styles.searchInput,
              { color: theme.colors.textPrimary },
            ]}
          />
          {searchQuery.length > 0 ? (
            <Pressable
              onPress={() => setSearchQuery('')}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
            >
              <X
                size={16}
                color={theme.colors.textSecondary}
                strokeWidth={2}
              />
            </Pressable>
          ) : null}
        </View>
      </View>
    ),
    [
      reducedMotion,
      totals,
      filter,
      handleFilterChange,
      searchQuery,
      theme.colors,
      theme.fonts,
      theme.typography,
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
          <Text
            style={[theme.typography.body, { color: theme.colors.danger }]}
          >
            {error}
          </Text>
          <AppButton
            label="Retry"
            onPress={() => setRefreshTick((t) => t + 1)}
            style={styles.retryBtn}
          />
        </View>
      );
    }

    if (people.length === 0) {
      return (
        <EmptyState
          title="No pending loans"
          actionLabel="Add Lend"
          onAction={handleAddPress}
          icon={
            <Users
              size={24}
              color={theme.colors.textSecondary}
              strokeWidth={1.75}
            />
          }
        />
      );
    }

    if (searchQuery.trim().length > 0) {
      return <EmptyState title="No matches" />;
    }

    const emptyTitles: Record<LentFilter, string> = {
      lent: 'No pending loans',
      borrowed: 'Nothing borrowed',
      settled: 'None settled',
    };

    return <EmptyState title={emptyTitles[filter]} />;
  }, [hasLoaded, error, people.length, searchQuery, filter, theme, handleAddPress]);

  return (
    <ScreenContainer transparent edges={['left', 'right']}>
      <FlatList
        data={filteredPeople}
        keyExtractor={keyExtractor}
        renderItem={renderItem}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={renderEmpty}
        contentContainerStyle={[
          styles.listContent,
          { paddingBottom: Math.max(insets.bottom, 16) + 150 },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={handlePullRefresh}
            tintColor={theme.colors.textPrimary}
            colors={[theme.colors.textPrimary]}
            progressBackgroundColor={theme.colors.surfaceSolid}
          />
        }
      />

      <AnimatedPressable
        onPress={handleAddPress}
        haptic="light"
        pressScale={0.94}
        accessibilityLabel="Add lend or borrow"
        style={[
          styles.fabAnchor,
          { bottom: Math.max(insets.bottom, 10) + 88 },
        ]}
        contentStyle={[
          styles.fab,
          { borderColor: theme.colors.borderSpecular },
        ]}
      >
        <LinearGradient
          colors={theme.gradients.primaryCta}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        <Plus size={18} color={theme.colors.onAccent} strokeWidth={2.4} />
        <Text
          style={[
            theme.typography.body,
            { color: theme.colors.onAccent, fontFamily: theme.fonts.bold },
          ]}
        >
          Add
        </Text>
      </AnimatedPressable>

      <LendNudgeModal
        visible={nudgeTarget !== null}
        target={nudgeTarget}
        onRequestClose={() => setNudgeTarget(null)}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  listContent: {
    paddingTop: spacing.xs,
    flexGrow: 1,
  },
  headerBlock: {
    gap: spacing.md,
    marginBottom: spacing.sm,
  },
  metricStrip: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingTop: spacing.xs,
  },
  metricCard: {
    flex: 1,
  },
  metricTopBar: {
    position: 'absolute',
    top: -12,
    left: -12,
    right: -12,
    height: 3,
  },
  segmentedBar: {
    flexDirection: 'row',
    borderRadius: radii.pill,
    borderWidth: 1,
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
  pressed: {
    opacity: 0.65,
  },
  row: {
    paddingVertical: 14,
    gap: spacing.sm,
    minHeight: layout.minTouchTarget,
  },
  rowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowCenter: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  overdueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  overdueDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  progress: {
    marginLeft: 52,
  },
  actionRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.sm,
    paddingLeft: 52,
  },
  smallBtn: {
    minHeight: 36,
    minWidth: 78,
    paddingHorizontal: spacing.lg,
    borderRadius: radii.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerState: {
    paddingVertical: 48,
    alignItems: 'center',
    gap: spacing.md,
  },
  retryBtn: {
    minWidth: 120,
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderWidth: 1,
    borderRadius: radii.control,
    paddingHorizontal: spacing.md,
    minHeight: layout.minTouchTarget,
  },
  searchInput: {
    flex: 1,
    paddingVertical: spacing.sm,
  },
  fabAnchor: {
    position: 'absolute',
    right: layout.screenPadding,
  },
  fab: {
    height: 50,
    paddingHorizontal: 20,
    borderRadius: radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.22,
    shadowRadius: 10,
    elevation: 6,
  },
});
