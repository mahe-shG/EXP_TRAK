import { format } from 'date-fns';
import { Stack, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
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
import { layout, radii, spacing, typography } from '../../src/constants/theme';
import {
  addRepayment,
  deleteLend,
  getPersonLedger,
  settleLend,
  type LedgerTimelineEntry,
  type LendWithRepayments,
  type PersonLedger,
} from '../../src/db/lends';
import { safeRefreshReminders } from '../../src/services/notifications';
import { LendNudgeModal } from '../../src/components/LendNudgeModal';
import type { LendNudgeInput } from '../../src/services/ai';
import {
  formatDisplayDate,
  parseISOStrict,
  todayISO,
  yesterdayISO,
} from '../../src/utils/dates';
import { formatINR, toPaise } from '../../src/utils/money';

function paiseToInput(paise: number): string {
  return paise % 100 === 0 ? String(paise / 100) : (paise / 100).toFixed(2);
}

function formatSettledTimestamp(isoTimestamp: string): string {
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) {
    return isoTimestamp;
  }
  return formatDisplayDate(format(parsed, 'yyyy-MM-dd'));
}

function goBackOrLent(): void {
  if (router.canGoBack()) {
    router.back();
  } else {
    router.replace('/(tabs)/lent');
  }
}

function timelineLabel(entry: LedgerTimelineEntry): string {
  if (entry.kind === 'lend') {
    return entry.direction === 'lent' ? 'Lent' : 'Borrowed';
  }
  if (entry.kind === 'repayment') {
    return entry.direction === 'lent' ? 'Repayment received' : 'Repayment paid';
  }
  return 'Waived';
}

export default function PersonLedgerScreen() {
  const db = useSQLiteContext();
  const { theme } = useTheme();
  const params = useLocalSearchParams<{
    id?: string | string[];
    openSettle?: string | string[];
  }>();

  const rawId = Array.isArray(params.id) ? params.id[0] : params.id;
  const openSettleParam = Array.isArray(params.openSettle)
    ? params.openSettle[0]
    : params.openSettle;
  const personId = Number(rawId);
  const isValidPersonId =
    rawId !== undefined && Number.isInteger(personId) && personId > 0;

  const today = useMemo(todayISO, []);
  const yesterday = useMemo(yesterdayISO, []);

  const [ledger, setLedger] = useState<PersonLedger | null>(null);
  const [isLoading, setIsLoading] = useState(isValidPersonId);
  const [error, setError] = useState<string | null>(null);
  const [showSettled, setShowSettled] = useState(true);
  const [snackbarMsg, setSnackbarMsg] = useState<string | null>(null);

  // Repayment bottom-sheet state
  const [repayTarget, setRepayTarget] = useState<LendWithRepayments | null>(null);
  const [repayAmountText, setRepayAmountText] = useState('');
  const [repayDateText, setRepayDateText] = useState(today);
  const [repayError, setRepayError] = useState<string | null>(null);
  const [isSubmittingRepay, setIsSubmittingRepay] = useState(false);

  // Lend nudge bottom-sheet state
  const [nudgeTarget, setNudgeTarget] = useState<LendWithRepayments | null>(
    null
  );
  const [didAutoOpenSettle, setDidAutoOpenSettle] = useState(false);

  const loadLedger = useCallback(async () => {
    if (!isValidPersonId) {
      setIsLoading(false);
      return;
    }
    try {
      setError(null);
      const data = await getPersonLedger(db, personId);
      setLedger(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load ledger.');
    } finally {
      setIsLoading(false);
    }
  }, [db, personId, isValidPersonId]);

  useFocusEffect(
    useCallback(() => {
      void loadLedger();
    }, [loadLedger])
  );

  const openRepaySheet = useCallback(
    (lend: LendWithRepayments) => {
      setRepayTarget(lend);
      setRepayAmountText('');
      setRepayDateText(today);
      setRepayError(null);
    },
    [today]
  );

  // When navigated from Lent tab's "Settle" button, open the first pending loan sheet automatically.
  useEffect(() => {
    if (openSettleParam !== '1' || didAutoOpenSettle || !ledger) {
      return;
    }
    const firstPending = ledger.lends.find(
      (lend) => lend.status === 'pending' && lend.pendingAmount > 0
    );
    if (firstPending) {
      setDidAutoOpenSettle(true);
      setRepayTarget(firstPending);
      setRepayAmountText('');
      setRepayDateText(today);
      setRepayError(null);
    }
  }, [openSettleParam, didAutoOpenSettle, ledger, today]);

  const closeRepaySheet = useCallback(() => {
    if (isSubmittingRepay) return;
    setRepayTarget(null);
    setRepayError(null);
  }, [isSubmittingRepay]);

  const openNudgeSheet = useCallback((lend: LendWithRepayments) => {
    if (
      lend.direction !== 'lent' ||
      lend.status !== 'pending' ||
      lend.pendingAmount <= 0
    ) {
      return;
    }
    setNudgeTarget(lend);
  }, []);

  const closeNudgeSheet = useCallback(() => {
    setNudgeTarget(null);
  }, []);

  const handleConfirmRepayment = useCallback(async () => {
    if (!repayTarget) return;
    setRepayError(null);

    const cleaned = repayAmountText.replace(/,/g, '').trim();
    if (!cleaned) {
      setRepayError('Enter a repayment amount.');
      return;
    }
    if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
      setRepayError('Enter a valid amount in rupees (up to 2 decimal places).');
      return;
    }
    const amountPaise = toPaise(Number(cleaned));
    if (amountPaise <= 0) {
      setRepayError('Amount must be greater than zero.');
      return;
    }

    const trimmedDate = repayDateText.trim();
    if (parseISOStrict(trimmedDate) === null) {
      setRepayError('Enter a valid date in YYYY-MM-DD format.');
      return;
    }

    try {
      setIsSubmittingRepay(true);
      const res = await addRepayment(db, {
        lendId: repayTarget.id,
        amount: amountPaise,
        date: trimmedDate,
      });
      safeRefreshReminders(db);
      setRepayTarget(null);
      await loadLedger();
      setSnackbarMsg(
        res.status === 'settled'
          ? 'Repayment recorded — settled!'
          : 'Repayment recorded'
      );
    } catch (err) {
      setRepayError(
        err instanceof Error ? err.message : 'Failed to record repayment.'
      );
    } finally {
      setIsSubmittingRepay(false);
    }
  }, [repayTarget, repayAmountText, repayDateText, db, loadLedger]);

  const handleSettle = useCallback(
    (lend: LendWithRepayments) => {
      const msg =
        lend.pendingAmount > 0
          ? `${formatINR(lend.pendingAmount)} remains unpaid and will be recorded as waived / settled early.`
          : 'Mark this lend as settled?';

      Alert.alert('Mark settled?', msg, [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Mark settled',
          onPress: () => {
            void (async () => {
              try {
                await settleLend(db, lend.id);
                safeRefreshReminders(db);
                await loadLedger();
                setSnackbarMsg('Marked as settled');
              } catch (err) {
                setSnackbarMsg(
                  err instanceof Error ? err.message : 'Failed to settle lend.'
                );
              }
            })();
          },
        },
      ]);
    },
    [db, loadLedger]
  );

  const handleDelete = useCallback(
    (lend: LendWithRepayments) => {
      Alert.alert(
        'Delete lend?',
        'This permanently deletes this lend and all of its repayments.',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Delete',
            style: 'destructive',
            onPress: () => {
              void (async () => {
                try {
                  await deleteLend(db, lend.id);
                  safeRefreshReminders(db);
                  const next = await getPersonLedger(db, personId);
                  if (next.lends.length === 0) {
                    router.replace('/(tabs)/lent');
                    return;
                  }
                  setLedger(next);
                  setSnackbarMsg('Lend deleted');
                } catch (err) {
                  setSnackbarMsg(
                    err instanceof Error ? err.message : 'Failed to delete lend.'
                  );
                }
              })();
            },
          },
        ]
      );
    },
    [db, personId]
  );

  const person = ledger?.person ?? null;
  const pendingLends = useMemo(
    () => (ledger?.lends ?? []).filter((l) => l.status === 'pending'),
    [ledger]
  );
  const settledLends = useMemo(
    () => (ledger?.lends ?? []).filter((l) => l.status === 'settled'),
    [ledger]
  );

  const nudgeInput = useMemo<LendNudgeInput | null>(() => {
    if (!nudgeTarget || !person || nudgeTarget.pendingAmount <= 0) {
      return null;
    }
    return {
      personName: person.name,
      remainingPaise: nudgeTarget.pendingAmount,
      note: nudgeTarget.note,
      dueDate: nudgeTarget.due_date,
    };
  }, [nudgeTarget, person]);

  if (isLoading) {
    return (
      <ScreenContainer edges={['bottom', 'left', 'right']} style={styles.center}>
        <Stack.Screen options={{ title: 'Ledger' }} />
        <ActivityIndicator size="large" color={theme.colors.accent} />
      </ScreenContainer>
    );
  }

  if (!isValidPersonId || !person) {
    return (
      <ScreenContainer edges={['bottom', 'left', 'right']} style={styles.center}>
        <Stack.Screen options={{ title: 'Ledger' }} />
        <EmptyState
          title="Person not found"
          subtitle={error ?? 'This ledger entry does not exist.'}
          actionLabel="Back"
          onAction={goBackOrLent}
        />
      </ScreenContainer>
    );
  }

  const { summary, timeline } = ledger!;
  const statusLabel =
    summary.netPending > 0
      ? 'Owes you'
      : summary.netPending < 0
        ? 'You owe'
        : 'All settled';
  const statusTone =
    summary.netPending > 0
      ? 'income'
      : summary.netPending < 0
        ? 'expense'
        : 'neutral';

  const renderLendCard = (lend: LendWithRepayments) => {
    const isLent = lend.direction === 'lent';
    const isPending = lend.status === 'pending';

    return (
      <Card
        key={lend.id}
        style={[
          styles.lendCard,
          lend.isOverdue && {
            borderLeftWidth: 3,
            borderLeftColor: theme.colors.danger,
          },
          !isPending && styles.settledCard,
        ]}
      >
        <View style={styles.lendHeaderRow}>
          <View style={styles.badgeRow}>
            <View
              style={[
                styles.badge,
                {
                  backgroundColor: isLent
                    ? theme.colors.income
                    : theme.colors.expense,
                },
              ]}
            >
              <Text style={[typography.badge, styles.badgeTextLight]}>
                {isLent ? 'Lent' : 'Borrowed'}
              </Text>
            </View>
            {lend.isOverdue ? (
              <View
                style={[styles.badge, { backgroundColor: theme.colors.danger }]}
              >
                <Text style={[typography.badge, styles.badgeTextLight]}>
                  Overdue
                </Text>
              </View>
            ) : null}
            {!isPending ? (
              <View
                style={[
                  styles.badge,
                  { backgroundColor: theme.colors.surfaceElevated },
                ]}
              >
                <Text
                  style={[
                    typography.badge,
                    { color: theme.colors.textSecondary },
                  ]}
                >
                  Settled
                </Text>
              </View>
            ) : null}
          </View>

          <View style={styles.lendHeaderActions}>
            {isLent && isPending && lend.pendingAmount > 0 ? (
              <AppButton
                label="Nudge"
                variant="secondary"
                onPress={() => openNudgeSheet(lend)}
                style={styles.nudgeBtn}
                accessibilityLabel={`Draft nudge for ${person.name}`}
              />
            ) : null}
            <Pressable
              onPress={() => handleDelete(lend)}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              accessibilityRole="button"
              accessibilityLabel="Delete lend"
              style={styles.deleteTouch}
            >
              <Text style={[typography.badge, { color: theme.colors.danger }]}>
                Delete
              </Text>
            </Pressable>
          </View>
        </View>

        {lend.note ? (
          <Text style={[typography.body, { color: theme.colors.textPrimary }]}>
            {lend.note}
          </Text>
        ) : null}

        <Text style={[typography.meta, { color: theme.colors.textSecondary }]}>
          {formatDisplayDate(lend.date)}
          {lend.due_date ? ` • Due ${formatDisplayDate(lend.due_date)}` : ''}
          {!isPending && lend.settledAt
            ? ` • Settled ${formatSettledTimestamp(lend.settledAt)}`
            : ''}
        </Text>

        <View
          style={[
            styles.amountsGrid,
            { borderTopColor: theme.colors.border },
          ]}
        >
          <View style={styles.amountCol}>
            <Text style={[typography.badge, { color: theme.colors.textSecondary }]}>
              Original
            </Text>
            <AmountText paise={lend.amount} style={typography.body} />
          </View>
          <View style={styles.amountCol}>
            <Text style={[typography.badge, { color: theme.colors.textSecondary }]}>
              Repaid
            </Text>
            <AmountText paise={lend.paidAmount} style={typography.body} />
          </View>
          <View style={styles.amountCol}>
            <Text style={[typography.badge, { color: theme.colors.textSecondary }]}>
              Pending
            </Text>
            <AmountText
              paise={lend.pendingAmount}
              tone={
                lend.pendingAmount > 0
                  ? isLent
                    ? 'income'
                    : 'expense'
                  : 'neutral'
              }
              style={typography.body}
            />
          </View>
        </View>

        {!isPending && lend.waivedAmount > 0 ? (
          <Text
            style={[typography.meta, { color: theme.colors.warning }]}
          >
            Settled early (waived {formatINR(lend.waivedAmount)})
          </Text>
        ) : null}

        {lend.repayments.length > 0 ? (
          <View
            style={[
              styles.repaymentsList,
              { backgroundColor: theme.colors.surfaceElevated },
            ]}
          >
            <Text
              style={[
                typography.badge,
                { color: theme.colors.textSecondary, marginBottom: 4 },
              ]}
            >
              Repayments
            </Text>
            {lend.repayments.map((rep) => (
              <View key={rep.id} style={styles.repaymentRow}>
                <Text
                  style={[typography.meta, { color: theme.colors.textSecondary }]}
                >
                  {formatDisplayDate(rep.date)}
                </Text>
                <AmountText paise={rep.amount} style={typography.meta} />
              </View>
            ))}
          </View>
        ) : null}

        {isPending ? (
          <View style={styles.actionsRow}>
            <AppButton
              label="Add repayment"
              onPress={() => openRepaySheet(lend)}
              style={styles.actionBtn}
            />
            <AppButton
              label="Mark settled"
              variant="secondary"
              onPress={() => handleSettle(lend)}
              style={styles.actionBtn}
            />
          </View>
        ) : null}
      </Card>
    );
  };

  return (
    <ScreenContainer
      edges={['bottom', 'left', 'right']}
      padded={false}
    >
      <Stack.Screen options={{ title: person.name }} />

      {/* Bounded per-person ledger rendered in one ScrollView to avoid nested VirtualizedLists */}
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <Card style={styles.summaryCard}>
          <Text style={[typography.meta, { color: theme.colors.textSecondary }]}>
            {person.name} • {statusLabel}
          </Text>
          <AmountText
            paise={Math.abs(summary.netPending)}
            tone={statusTone}
            fit
            style={typography.hero}
          />
          {summary.owedToMe > 0 && summary.owedByMe > 0 ? (
            <View
              style={[
                styles.splitRow,
                { borderTopColor: theme.colors.border },
              ]}
            >
              <View style={styles.splitCol}>
                <Text
                  style={[typography.badge, { color: theme.colors.textSecondary }]}
                >
                  Owes you
                </Text>
                <AmountText
                  paise={summary.owedToMe}
                  tone="income"
                  style={typography.section}
                />
              </View>
              <View style={styles.splitCol}>
                <Text
                  style={[typography.badge, { color: theme.colors.textSecondary }]}
                >
                  You owe
                </Text>
                <AmountText
                  paise={summary.owedByMe}
                  tone="expense"
                  style={typography.section}
                />
              </View>
            </View>
          ) : null}

          <AppButton
            label={`+ Add for ${person.name}`}
            variant="secondary"
            onPress={() =>
              router.navigate({
                pathname: '/add-lend',
                params: { personName: person.name },
              })
            }
            style={styles.addForBtn}
          />
        </Card>

        {pendingLends.length > 0 ? (
          <View style={styles.sectionBlock}>
            <Text
              style={[typography.section, { color: theme.colors.textPrimary }]}
            >
              Pending ({pendingLends.length})
            </Text>
            {pendingLends.map(renderLendCard)}
          </View>
        ) : null}

        {settledLends.length > 0 ? (
          <View style={styles.sectionBlock}>
            <Pressable
              onPress={() => setShowSettled((s) => !s)}
              accessibilityRole="button"
              style={styles.sectionToggle}
            >
              <Text
                style={[typography.section, { color: theme.colors.textPrimary }]}
              >
                Settled ({settledLends.length})
              </Text>
              <Text style={[typography.meta, { color: theme.colors.accent }]}>
                {showSettled ? 'Hide' : 'Show'}
              </Text>
            </Pressable>
            {showSettled ? settledLends.map(renderLendCard) : null}
          </View>
        ) : null}

        {timeline.length > 0 ? (
          <View style={styles.sectionBlock}>
            <Text
              style={[typography.section, { color: theme.colors.textPrimary }]}
            >
              Timeline
            </Text>
            <Text
              style={[typography.badge, { color: theme.colors.textSecondary }]}
            >
              Positive = owes you • Negative = you owe
            </Text>
            <Card style={styles.timelineCard}>
              {timeline.map((entry, idx) => (
                <View
                  key={entry.id}
                  style={[
                    styles.timelineRow,
                    idx > 0 && {
                      borderTopWidth: StyleSheet.hairlineWidth,
                      borderTopColor: theme.colors.border,
                    },
                  ]}
                >
                  <View style={styles.timelineLeft}>
                    <Text
                      style={[
                        typography.body,
                        { color: theme.colors.textPrimary },
                      ]}
                    >
                      {timelineLabel(entry)}
                    </Text>
                    <Text
                      style={[
                        typography.badge,
                        { color: theme.colors.textSecondary },
                      ]}
                    >
                      {formatDisplayDate(entry.date)}
                      {entry.note ? ` • ${entry.note}` : ''}
                    </Text>
                  </View>
                  <View style={styles.timelineRight}>
                    <AmountText
                      paise={entry.delta}
                      tone={entry.delta >= 0 ? 'income' : 'expense'}
                      signed
                      style={typography.body}
                    />
                    <Text
                      style={[
                        typography.badge,
                        typography.numeric,
                        { color: theme.colors.textSecondary },
                      ]}
                    >
                      Bal:{' '}
                      <AmountText
                        paise={entry.balanceAfter}
                        tone="neutral"
                        style={typography.badge}
                      />
                    </Text>
                  </View>
                </View>
              ))}
            </Card>
          </View>
        ) : null}
      </ScrollView>

      <Snackbar
        visible={snackbarMsg !== null}
        message={snackbarMsg ?? ''}
        onDismiss={() => setSnackbarMsg(null)}
      />

      {/* Bottom-sheet modal for adding partial or full repayment */}
      <Modal
        visible={repayTarget !== null}
        transparent
        animationType="slide"
        onRequestClose={closeRepaySheet}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <Pressable
            style={[styles.modalBackdrop, { backgroundColor: theme.colors.scrim }]}
            onPress={closeRepaySheet}
            accessibilityLabel="Close repayment sheet"
          />
          <View
            style={[
              styles.sheet,
              {
                backgroundColor: theme.colors.surfaceSolid,
                borderColor: theme.colors.borderSpecular,
              },
            ]}
          >
            <View
              style={[
                styles.sheetHandle,
                { backgroundColor: theme.colors.borderSpecular },
              ]}
            />
            <Text
              style={[typography.title, { color: theme.colors.textPrimary }]}
            >
              Add repayment
            </Text>
            {repayTarget ? (
              <Text
                style={[typography.meta, { color: theme.colors.textSecondary }]}
              >
                Remaining pending:{' '}
                <AmountText
                  paise={repayTarget.pendingAmount}
                  tone={repayTarget.direction === 'lent' ? 'income' : 'expense'}
                  style={typography.meta}
                />
              </Text>
            ) : null}

            <View style={styles.sheetChipRow}>
              {repayTarget ? (
                <Chip
                  label="Full amount"
                  onPress={() => {
                    setRepayAmountText(paiseToInput(repayTarget.pendingAmount));
                    setRepayError(null);
                  }}
                />
              ) : null}
            </View>

            <View
              style={[
                styles.amountWrap,
                {
                  backgroundColor: theme.colors.surfaceElevated,
                  borderColor: theme.colors.border,
                },
              ]}
            >
              <Text
                style={[
                  typography.title,
                  { color: theme.colors.textSecondary, marginRight: spacing.sm },
                ]}
              >
                ₹
              </Text>
              <TextInput
                value={repayAmountText}
                onChangeText={(t) => {
                  setRepayAmountText(t);
                  if (repayError) setRepayError(null);
                }}
                placeholder="0.00"
                placeholderTextColor={theme.colors.textSecondary}
                keyboardType="decimal-pad"
                autoFocus
                editable={!isSubmittingRepay}
                style={[
                  typography.title,
                  typography.numeric,
                  styles.amountInput,
                  { color: theme.colors.textPrimary },
                ]}
              />
            </View>

            <View style={styles.sheetChipRow}>
              <Chip
                label="Today"
                active={repayDateText === today}
                onPress={() => {
                  setRepayDateText(today);
                  setRepayError(null);
                }}
              />
              <Chip
                label="Yesterday"
                active={repayDateText === yesterday}
                onPress={() => {
                  setRepayDateText(yesterday);
                  setRepayError(null);
                }}
              />
            </View>

            <TextInput
              value={repayDateText}
              onChangeText={(t) => {
                setRepayDateText(t);
                if (repayError) setRepayError(null);
              }}
              placeholder="YYYY-MM-DD"
              placeholderTextColor={theme.colors.textSecondary}
              autoCapitalize="none"
              autoCorrect={false}
              editable={!isSubmittingRepay}
              style={[
                styles.dateInput,
                typography.body,
                {
                  backgroundColor: theme.colors.surfaceElevated,
                  borderColor: theme.colors.border,
                  color: theme.colors.textPrimary,
                },
              ]}
            />

            {repayError ? (
              <Text style={[typography.meta, { color: theme.colors.danger }]}>
                {repayError}
              </Text>
            ) : null}

            <View style={styles.sheetActions}>
              <AppButton
                label="Cancel"
                variant="secondary"
                onPress={closeRepaySheet}
                disabled={isSubmittingRepay}
                style={styles.actionBtn}
              />
              <AppButton
                label="Confirm"
                onPress={handleConfirmRepayment}
                loading={isSubmittingRepay}
                disabled={isSubmittingRepay}
                style={styles.actionBtn}
              />
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <LendNudgeModal
        visible={nudgeInput !== null}
        target={nudgeInput}
        onRequestClose={closeNudgeSheet}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  center: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    paddingHorizontal: layout.screenPadding,
    paddingTop: spacing.lg,
    paddingBottom: layout.bottomListPadding,
    gap: spacing.lg,
  },
  summaryCard: {
    gap: spacing.sm,
  },
  splitRow: {
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: spacing.md,
    gap: spacing.md,
  },
  splitCol: {
    flex: 1,
    gap: 2,
  },
  addForBtn: {
    marginTop: spacing.xs,
  },
  sectionBlock: {
    gap: spacing.sm,
  },
  sectionToggle: {
    minHeight: layout.minTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  lendCard: {
    gap: spacing.sm,
  },
  settledCard: {
    opacity: 0.85,
  },
  lendHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  lendHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flexShrink: 0,
  },
  nudgeBtn: {
    minHeight: layout.minTouchTarget,
    minWidth: 72,
    paddingHorizontal: spacing.md,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    flexShrink: 1,
    gap: spacing.xs,
  },
  badge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radii.pill,
  },
  badgeTextLight: {
    color: '#FFFFFF',
  },
  deleteTouch: {
    minHeight: 32,
    justifyContent: 'center',
    paddingHorizontal: spacing.xs,
  },
  amountsGrid: {
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: spacing.sm,
    gap: spacing.sm,
  },
  amountCol: {
    flex: 1,
    gap: 2,
  },
  repaymentsList: {
    borderRadius: radii.control,
    padding: spacing.sm,
    gap: 4,
  },
  repaymentRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  actionsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  actionBtn: {
    flex: 1,
  },
  timelineCard: {
    paddingVertical: spacing.xs,
  },
  timelineRow: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.sm,
    gap: spacing.md,
  },
  timelineLeft: {
    flex: 1,
    gap: 2,
  },
  timelineRight: {
    alignItems: 'flex-end',
    gap: 2,
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalBackdrop: {
    flex: 1,
  },
  sheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xxl,
    gap: spacing.sm,
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    marginBottom: spacing.xs,
  },
  sheetChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  amountWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 54,
    borderWidth: 1,
    borderRadius: radii.control,
    paddingHorizontal: spacing.md,
  },
  amountInput: {
    flex: 1,
    paddingVertical: spacing.sm,
  },
  dateInput: {
    minHeight: layout.minTouchTarget,
    borderWidth: 1,
    borderRadius: radii.control,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  sheetActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
});
