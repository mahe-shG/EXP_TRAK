import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { Plus } from 'lucide-react-native';
import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  Pressable,
  StyleSheet,
  Text,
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
  EmptyState,
  ProgressBar,
  ScreenContainer,
  useAppTheme,
} from '../../src/components';
import { layout, radii, spacing } from '../../src/constants/theme';
import {
  getPendingTotals,
  listLendsByPerson,
  type PendingTotals,
  type PersonLendSummary,
} from '../../src/db/lends';
import { formatDisplayDate } from '../../src/utils/dates';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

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
}: {
  item: PersonLendSummary;
  index: number;
  isFirst: boolean;
  onPress: (personId: number) => void;
}) {
  const { theme } = useAppTheme();
  const reducedMotion = useReducedMotion();

  const isSettled = item.pendingCount === 0;
  const isOwedToMe = item.netPending > 0;
  const isOwedByMe = item.netPending < 0;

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
                      { color: theme.colors.danger, fontSize: 10 },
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

        {isSettled ? (
          <ProgressBar
            ratio={1}
            height={5}
            tone="income"
            style={styles.progress}
            accessibilityLabel="Settled"
          />
        ) : (
          <View style={styles.actionRow}>
            {isOwedToMe ? (
              <Pressable
                onPress={() => onPress(item.personId)}
                accessibilityRole="button"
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
              onPress={() => onPress(item.personId)}
              accessibilityRole="button"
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
        )}
      </Pressable>
    </Animated.View>
  );
});

export default function LentScreen() {
  const db = useSQLiteContext();
  const { theme } = useAppTheme();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const fabScale = useSharedValue(1);

  const [totals, setTotals] = useState<PendingTotals>(INITIAL_TOTALS);
  const [people, setPeople] = useState<PersonLendSummary[]>([]);
  const [filter, setFilter] = useState<LentFilter>('lent');
  const [hasLoaded, setHasLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const fabAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: fabScale.value }],
  }));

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
          if (active) setHasLoaded(true);
        }
      })();

      return () => {
        active = false;
      };
    }, [db, refreshTick])
  );

  const filteredPeople = useMemo(() => {
    if (filter === 'lent') {
      return people.filter((p) => p.pendingCount > 0 && p.owedToMe > 0);
    }
    if (filter === 'borrowed') {
      return people.filter((p) => p.pendingCount > 0 && p.owedByMe > 0);
    }
    return people.filter((p) => p.pendingCount === 0);
  }, [people, filter]);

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
      />
    ),
    [handlePersonPress]
  );

  const listHeader = useMemo(
    () => (
      <View style={styles.headerBlock}>
        {/* 2-column metric strip with subtle emerald vs rose top accent sheen */}
        <Animated.View
          entering={reducedMotion ? undefined : FadeInDown.duration(220)}
          style={styles.metricStrip}
        >
          <View
            style={[
              styles.metricCard,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              },
            ]}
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
          </View>

          <View
            style={[
              styles.metricCard,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              },
            ]}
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
          </View>
        </Animated.View>

        {/* Monochrome segmented pill filter */}
        <View
          style={[
            styles.segmentedBar,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
            },
          ]}
        >
          {FILTERS.map((opt) => {
            const active = filter === opt.key;
            return (
              <Pressable
                key={opt.key}
                onPress={() => handleFilterChange(opt.key)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={[
                  styles.segmentBtn,
                  active && { backgroundColor: theme.colors.accent },
                ]}
              >
                <Text
                  style={[
                    theme.typography.badge,
                    {
                      color: active
                        ? theme.colors.onAccent
                        : theme.colors.textSecondary,
                      fontFamily: active
                        ? theme.fonts.bold
                        : theme.fonts.medium,
                    },
                  ]}
                >
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    ),
    [
      reducedMotion,
      totals,
      filter,
      handleFilterChange,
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
          title="No lends yet"
          actionLabel="Add Lend"
          onAction={handleAddPress}
        />
      );
    }

    const emptyTitles: Record<LentFilter, string> = {
      lent: 'Nothing owed to you',
      borrowed: 'You owe nothing',
      settled: 'No settled records',
    };

    return <EmptyState title={emptyTitles[filter]} />;
  }, [hasLoaded, error, people.length, filter, theme, handleAddPress]);

  return (
    <ScreenContainer edges={['left', 'right']}>
      <FlatList
        data={filteredPeople}
        keyExtractor={keyExtractor}
        renderItem={renderItem}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={renderEmpty}
        contentContainerStyle={[
          styles.listContent,
          { paddingBottom: Math.max(insets.bottom, 16) + 92 },
        ]}
        showsVerticalScrollIndicator={false}
      />

      <AnimatedPressable
        onPress={handleAddPress}
        onPressIn={() => {
          if (!reducedMotion) {
            fabScale.value = withSpring(0.94, theme.motion.springPress);
          }
        }}
        onPressOut={() => {
          if (!reducedMotion) {
            fabScale.value = withSpring(1, theme.motion.springPress);
          }
        }}
        accessibilityRole="button"
        accessibilityLabel="Add lend or borrow"
        style={[styles.fab, fabAnimatedStyle]}
      >
        <LinearGradient
          colors={theme.gradients.primaryCta}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        <Plus size={18} color="#FFFFFF" strokeWidth={2.4} />
        <Text
          style={[
            theme.typography.body,
            { color: '#FFFFFF', fontFamily: theme.fonts.bold },
          ]}
        >
          Add
        </Text>
      </AnimatedPressable>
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
    borderRadius: radii.card,
    borderWidth: 1,
    padding: spacing.md,
    paddingTop: spacing.md + 2,
    gap: 4,
    overflow: 'hidden',
  },
  metricTopBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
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
    minWidth: 72,
    paddingHorizontal: spacing.md,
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
  fab: {
    position: 'absolute',
    right: layout.screenPadding,
    bottom: 16,
    height: 50,
    paddingHorizontal: 20,
    borderRadius: radii.pill,
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    shadowColor: '#6366F1',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 6,
  },
});
