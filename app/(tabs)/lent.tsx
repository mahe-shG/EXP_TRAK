import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  AmountText,
  AppButton,
  Card,
  Chip,
  EmptyState,
  ScreenContainer,
  useTheme,
} from '../../src/components';
import { layout, radii, spacing, typography } from '../../src/constants/theme';
import {
  getPendingTotals,
  listLendsByPerson,
  type PendingTotals,
  type PersonLendSummary,
} from '../../src/db/lends';
import { formatDisplayDate } from '../../src/utils/dates';

type LentFilter = 'active' | 'overdue' | 'all';

const FILTERS: { key: LentFilter; label: string }[] = [
  { key: 'active', label: 'Active' },
  { key: 'overdue', label: 'Overdue' },
  { key: 'all', label: 'All' },
];

const INITIAL_TOTALS: PendingTotals = {
  owedToMe: 0,
  owedByMe: 0,
  owedToMePeopleCount: 0,
  owedByMePeopleCount: 0,
  overdueCount: 0,
};

function peopleCountLabel(count: number): string {
  return count === 1 ? '1 person' : `${count} people`;
}

const PersonRow = React.memo(function PersonRow({
  item,
  onPress,
}: {
  item: PersonLendSummary;
  onPress: (personId: number) => void;
}) {
  const { theme } = useTheme();

  const isSettled = item.pendingCount === 0;
  const isOwedToMe = item.netPending > 0;
  const isOwedByMe = item.netPending < 0;

  let statusLabel = 'Settled';
  let tone: 'income' | 'expense' | 'neutral' = 'neutral';
  if (isOwedToMe) {
    statusLabel = 'Owes you';
    tone = 'income';
  } else if (isOwedByMe) {
    statusLabel = 'You owe';
    tone = 'expense';
  } else if (!isSettled) {
    statusLabel = 'Balanced';
    tone = 'neutral';
  }

  let subtitle = 'Settled';
  if (!isSettled) {
    const parts = [`${item.pendingCount} pending`];
    if (item.earliestDueDate) {
      parts.push(`Due ${formatDisplayDate(item.earliestDueDate)}`);
    }
    subtitle = parts.join(' • ');
  }

  return (
    <Card
      onPress={() => onPress(item.personId)}
      accessibilityLabel={`${item.name}, ${statusLabel}`}
      style={[
        styles.personCard,
        item.hasOverdue && {
          borderLeftWidth: 3,
          borderLeftColor: theme.colors.danger,
        },
      ]}
    >
      <View style={styles.rowContent}>
        <View style={styles.rowLeft}>
          <View style={styles.nameRow}>
            <Text
              style={[typography.section, { color: theme.colors.textPrimary }]}
              numberOfLines={1}
            >
              {item.name}
            </Text>
            {item.hasOverdue ? (
              <View
                style={[
                  styles.overdueBadge,
                  { backgroundColor: theme.colors.danger },
                ]}
              >
                <Text style={[typography.badge, styles.overdueBadgeText]}>
                  Overdue
                </Text>
              </View>
            ) : null}
          </View>
          <Text
            style={[typography.meta, { color: theme.colors.textSecondary }]}
            numberOfLines={1}
          >
            {subtitle}
          </Text>
        </View>

        <View style={styles.rowRight}>
          <Text
            style={[
              typography.badge,
              {
                color:
                  tone === 'income'
                    ? theme.colors.income
                    : tone === 'expense'
                      ? theme.colors.expense
                      : theme.colors.textSecondary,
              },
            ]}
          >
            {statusLabel}
          </Text>
          <AmountText
            paise={Math.abs(item.netPending)}
            tone={tone}
            fit
            style={typography.section}
          />
        </View>
      </View>
    </Card>
  );
});

export default function LentScreen() {
  const db = useSQLiteContext();
  const { theme } = useTheme();

  const [totals, setTotals] = useState<PendingTotals>(INITIAL_TOTALS);
  const [people, setPeople] = useState<PersonLendSummary[]>([]);
  const [filter, setFilter] = useState<LentFilter>('active');
  const [hasLoaded, setHasLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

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
    if (filter === 'active') {
      return people.filter((p) => p.pendingCount > 0);
    }
    if (filter === 'overdue') {
      return people.filter((p) => p.hasOverdue);
    }
    return people;
  }, [people, filter]);

  const handlePersonPress = useCallback((personId: number) => {
    router.navigate({
      pathname: '/person/[id]',
      params: { id: String(personId) },
    });
  }, []);

  const handleAddPress = useCallback(() => {
    router.navigate('/add-lend');
  }, []);

  const keyExtractor = useCallback(
    (item: PersonLendSummary) => String(item.personId),
    []
  );

  const renderItem = useCallback(
    ({ item }: { item: PersonLendSummary }) => (
      <PersonRow item={item} onPress={handlePersonPress} />
    ),
    [handlePersonPress]
  );

  const listHeader = useMemo(
    () => (
      <View style={styles.headerBlock}>
        <View style={styles.summaryRow}>
          <Card style={styles.summaryCard}>
            <Text
              style={[typography.meta, { color: theme.colors.textSecondary }]}
            >
              You are owed
            </Text>
            <AmountText
              paise={totals.owedToMe}
              tone="income"
              fit
              style={[typography.title, styles.summaryAmount]}
            />
            <Text
              style={[typography.badge, { color: theme.colors.textSecondary }]}
            >
              {peopleCountLabel(totals.owedToMePeopleCount)}
            </Text>
          </Card>

          <Card style={styles.summaryCard}>
            <Text
              style={[typography.meta, { color: theme.colors.textSecondary }]}
            >
              You owe
            </Text>
            <AmountText
              paise={totals.owedByMe}
              tone="expense"
              fit
              style={[typography.title, styles.summaryAmount]}
            />
            <Text
              style={[typography.badge, { color: theme.colors.textSecondary }]}
            >
              {peopleCountLabel(totals.owedByMePeopleCount)}
            </Text>
          </Card>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}
        >
          {FILTERS.map((opt) => (
            <Chip
              key={opt.key}
              label={
                opt.key === 'overdue' && totals.overdueCount > 0
                  ? `${opt.label} (${totals.overdueCount})`
                  : opt.label
              }
              active={filter === opt.key}
              onPress={() => setFilter(opt.key)}
            />
          ))}
        </ScrollView>
      </View>
    ),
    [totals, filter, theme.colors.textSecondary]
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
          <Text style={[typography.body, { color: theme.colors.danger }]}>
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
          title="No lends recorded yet"
          subtitle="Track money you lend to or borrow from friends separately from expenses."
          actionLabel="Add Lend"
          onAction={handleAddPress}
        />
      );
    }

    if (filter === 'overdue') {
      return (
        <EmptyState
          title="No overdue lends"
          subtitle="You are all caught up on due dates."
        />
      );
    }

    return (
      <EmptyState
        title="No active lends"
        subtitle="Switch to All to view settled records, or tap + to add a new one."
      />
    );
  }, [hasLoaded, error, people.length, filter, theme.colors, handleAddPress]);

  return (
    <ScreenContainer edges={['left', 'right']}>
      <FlatList
        data={filteredPeople}
        keyExtractor={keyExtractor}
        renderItem={renderItem}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={renderEmpty}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
      />

      <Pressable
        onPress={handleAddPress}
        accessibilityRole="button"
        accessibilityLabel="Add lend or borrow"
        style={({ pressed }) => [
          styles.fab,
          {
            backgroundColor: theme.colors.accent,
            opacity: pressed ? 0.85 : 1,
          },
        ]}
      >
        <Text style={[styles.fabText, { color: theme.colors.onAccent }]}>+</Text>
      </Pressable>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  listContent: {
    paddingTop: spacing.lg,
    paddingBottom: layout.bottomListPadding,
    gap: spacing.sm,
    flexGrow: 1,
  },
  headerBlock: {
    marginBottom: spacing.sm,
    gap: spacing.md,
  },
  summaryRow: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  summaryCard: {
    flex: 1,
    gap: spacing.xs,
  },
  summaryAmount: {
    marginTop: 2,
  },
  filterRow: {
    gap: spacing.sm,
    paddingVertical: spacing.xs,
  },
  personCard: {
    minHeight: layout.minTouchTarget,
  },
  rowContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  rowLeft: {
    flex: 1,
    gap: spacing.xs,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flexShrink: 1,
  },
  overdueBadge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radii.pill,
  },
  overdueBadgeText: {
    color: '#FFFFFF',
  },
  rowRight: {
    alignItems: 'flex-end',
    gap: 2,
  },
  centerState: {
    paddingVertical: spacing.xxl,
    alignItems: 'center',
    gap: spacing.md,
  },
  retryBtn: {
    minWidth: 120,
  },
  fab: {
    position: 'absolute',
    right: spacing.lg,
    bottom: spacing.lg,
    width: layout.fabSize,
    height: layout.fabSize,
    borderRadius: layout.fabSize / 2,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
  },
  fabText: {
    fontSize: 30,
    lineHeight: 32,
    fontWeight: '400',
  },
});
