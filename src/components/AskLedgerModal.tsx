import { useSQLiteContext } from 'expo-sqlite';
import { Sparkles, X } from 'lucide-react-native';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Keyboard,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { AppTheme } from '../constants/theme';
import {
  runLedgerQuery,
  type LedgerQueryResult,
  type LedgerQuerySpec,
} from '../db/ledgerQuery';
import { parseLedgerQuestion } from '../services/ai';
import { AmountText, type AmountTone } from './AmountText';
import { AppButton } from './AppButton';
import { Card } from './Card';
import { Chip } from './Chip';
import { useTheme } from './ThemeProvider';

export interface AskLedgerModalProps {
  visible: boolean;
  onRequestClose: () => void;
}

interface AskResult {
  question: string;
  spec: LedgerQuerySpec;
  data: LedgerQueryResult;
}

function formatAskError(message: string): string {
  if (message === 'No API key saved. Add one in Settings.') {
    return 'No API key configured. Add your key in Settings → AI Assistant.';
  }
  return message;
}

function formatPaymentMode(mode: string): string {
  switch (mode) {
    case 'upi':
      return 'UPI';
    case 'cash':
      return 'Cash';
    case 'card':
      return 'Card';
    default:
      return mode;
  }
}

function formatTypeLabel(type: string | undefined): string | null {
  if (!type || type === 'all') {
    return null;
  }
  return type.charAt(0).toUpperCase() + type.slice(1);
}

function getGroupHeading(groupBy: LedgerQuerySpec['groupBy']): string | null {
  switch (groupBy) {
    case 'category':
      return 'Breakdown by category';
    case 'month':
      return 'Breakdown by month';
    case 'payment_mode':
      return 'Breakdown by payment mode';
    case 'person':
      return 'Breakdown by person';
    default:
      return null;
  }
}

export function AskLedgerModal({
  visible,
  onRequestClose,
}: AskLedgerModalProps) {
  const db = useSQLiteContext();
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  useEffect(() => {
    const showEvent =
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent =
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, (event) => {
      const h = event.endCoordinates?.height;
      setKeyboardHeight(typeof h === 'number' && Number.isFinite(h) ? h : 0);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const [question, setQuestion] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isAsking, setIsAsking] = useState(false);
  const [result, setResult] = useState<AskResult | null>(null);

  const requestIdRef = useRef(0);
  const busyRef = useRef(false);

  useEffect(() => {
    if (!visible) {
      requestIdRef.current += 1;
      busyRef.current = false;
      setQuestion('');
      setError(null);
      setIsAsking(false);
      setResult(null);
    }
  }, [visible]);

  const runQuestion = useCallback(
    async (rawQuestion: string) => {
      if (busyRef.current) {
        return;
      }

      const trimmed = rawQuestion.trim();
      if (!trimmed) {
        setError('Enter a question about your ledger.');
        return;
      }

      Keyboard.dismiss();

      const requestId = requestIdRef.current + 1;
      requestIdRef.current = requestId;
      busyRef.current = true;
      setQuestion(trimmed);
      setError(null);
      setResult(null);
      setIsAsking(true);

      try {
        const parsed = await parseLedgerQuestion(db, trimmed);

        if (requestId !== requestIdRef.current) {
          return;
        }

        if (!parsed.ok) {
          setError(formatAskError(parsed.error));
          return;
        }

        let data: LedgerQueryResult;
        try {
          data = await runLedgerQuery(db, parsed.spec);
        } catch (err) {
          throw new Error(
            err instanceof Error
              ? err.message
              : 'Could not run the ledger query.'
          );
        }

        if (requestId !== requestIdRef.current) {
          return;
        }

        setResult({ question: trimmed, spec: parsed.spec, data });
      } catch (err) {
        if (requestId !== requestIdRef.current) {
          return;
        }
        setError(
          formatAskError(
            err instanceof Error
              ? err.message
              : 'Could not answer that question.'
          )
        );
      } finally {
        if (requestId === requestIdRef.current) {
          busyRef.current = false;
          setIsAsking(false);
        }
      }
    },
    [db]
  );

  const handleAsk = useCallback(() => {
    void runQuestion(question);
  }, [question, runQuestion]);

  const handleClose = useCallback(() => {
    requestIdRef.current += 1;
    busyRef.current = false;
    setIsAsking(false);
    onRequestClose();
  }, [onRequestClose]);

  const handleQuestionChange = useCallback(
    (text: string) => {
      setQuestion(text);
      if (error) {
        setError(null);
      }
    },
    [error]
  );

  const filterChips = useMemo(() => {
    if (!result) {
      return [] as string[];
    }

    const { spec, data } = result;
    const chips: string[] = [
      spec.target === 'expenses' ? 'Ledger: Expenses' : 'Ledger: Lends',
      `Date: ${data.dateRangeLabel}`,
    ];

    const typeLabel = formatTypeLabel(spec.type);
    if (typeLabel) {
      chips.push(`Type: ${typeLabel}`);
    }
    if (spec.category) {
      chips.push(`Category: ${spec.category}`);
    }
    if (spec.paymentMode) {
      chips.push(`Payment: ${formatPaymentMode(spec.paymentMode)}`);
    }
    if (spec.searchKeyword) {
      chips.push(`Search: ${spec.searchKeyword}`);
    }

    return chips;
  }, [result]);

  const resultTone: AmountTone = result
    ? result.spec.type === 'income'
      ? 'income'
      : result.spec.type === 'expense'
        ? 'expense'
        : 'neutral'
    : 'neutral';
  const groupHeading = result ? getGroupHeading(result.spec.groupBy) : null;

  const topOffset = insets.top + 12;
  const maxCardHeight = Math.max(
    220,
    windowHeight -
      topOffset -
      (keyboardHeight > 0
        ? keyboardHeight + 12
        : Math.max(insets.bottom, 16) + 16)
  );

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={handleClose}
    >
      <View
        style={[
          styles.overlay,
          { paddingTop: topOffset, backgroundColor: theme.colors.scrim },
        ]}
      >
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: theme.colors.surfaceSolid,
              borderColor: theme.colors.borderSpecular,
              maxHeight: maxCardHeight,
            },
          ]}
        >
          <ScrollView
            style={styles.sheetScroll}
            contentContainerStyle={styles.sheetContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.headerRow}>
              <View style={styles.titleRow}>
                <Sparkles
                  size={18}
                  color={theme.colors.accent}
                  strokeWidth={1.9}
                />
                <Text style={styles.sheetTitle}>Ask Ledger</Text>
              </View>
              <Pressable
                onPress={handleClose}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Close Ask Ledger"
                style={({ pressed }) => [
                  styles.closeBtn,
                  pressed && { opacity: 0.6 },
                ]}
              >
                <X
                  size={20}
                  color={theme.colors.textSecondary}
                  strokeWidth={2}
                />
              </Pressable>
            </View>

            <TextInput
              value={question}
              onChangeText={handleQuestionChange}
              placeholder="Ask a question…"
              placeholderTextColor={theme.colors.textMuted}
              multiline
              numberOfLines={2}
              maxLength={300}
              editable={!isAsking}
              textAlignVertical="top"
              accessibilityLabel="Question about your ledger"
              style={styles.questionInput}
            />

            {error ? (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            <View style={styles.actionsRow}>
              <AppButton
                label="Ask"
                variant="ai"
                onPress={handleAsk}
                loading={isAsking}
                disabled={isAsking}
                style={styles.actionBtn}
              />
            </View>

            {result ? (
              <Card style={styles.resultCard}>
                <Text style={styles.resultQuestion} numberOfLines={2}>
                  &quot;{result.question}&quot;
                </Text>
                <AmountText
                  paise={result.data.totalPaise}
                  tone={resultTone}
                  respectMask
                  fit
                  style={styles.resultAmount}
                />
                <Text style={styles.resultCount}>
                  {result.data.count}{' '}
                  {result.data.count === 1 ? 'entry' : 'entries'}
                </Text>

                <View style={styles.pillsRow}>
                  {filterChips.map((filterLabel) => (
                    <View key={filterLabel} style={styles.pill}>
                      <Text style={styles.pillText} numberOfLines={1}>
                        {filterLabel}
                      </Text>
                    </View>
                  ))}
                </View>

                {groupHeading ? (
                  <View style={styles.breakdownSection}>
                    <Text style={styles.breakdownHeading}>
                      {groupHeading}
                    </Text>
                    {result.data.rows.length === 0 ? (
                      <Text style={styles.emptyText}>
                        No matching entries.
                      </Text>
                    ) : (
                      <View style={styles.breakdownList}>
                        {result.data.rows.map((row, index) => (
                          <View
                            key={`${row.label}-${index}`}
                            style={styles.breakdownRow}
                          >
                            <View style={styles.breakdownInfo}>
                              <Text
                                style={styles.breakdownLabel}
                                numberOfLines={1}
                              >
                                {row.label}
                              </Text>
                              <Text style={styles.breakdownMeta}>
                                {row.count}{' '}
                                {row.count === 1 ? 'entry' : 'entries'}
                              </Text>
                            </View>
                            <AmountText
                              paise={row.totalPaise}
                              respectMask
                              fit
                              style={styles.breakdownAmount}
                            />
                          </View>
                        ))}
                      </View>
                    )}
                  </View>
                ) : null}
              </Card>
            ) : null}
          </ScrollView>
        </View>
        <Pressable
          style={styles.backdrop}
          onPress={handleClose}
          accessibilityLabel="Close Ask Ledger"
        />
      </View>
    </Modal>
  );
}

function createStyles(theme: AppTheme) {
  const { colors, spacing, typography, radii, layout } = theme;

  return StyleSheet.create({
    overlay: {
      flex: 1,
      justifyContent: 'flex-start',
      paddingHorizontal: spacing.md,
    },
    backdrop: {
      flex: 1,
    },
    sheet: {
      borderRadius: 24,
      borderWidth: 1,
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.md,
      paddingBottom: spacing.lg,
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 12 },
      shadowOpacity: 0.36,
      shadowRadius: 24,
      elevation: 16,
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    closeBtn: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
    },
    sheetScroll: {
      flexShrink: 1,
    },
    sheetContent: {
      paddingBottom: spacing.sm,
      gap: spacing.sm,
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
    sheetSubtitle: {
      ...typography.meta,
      color: colors.textSecondary,
    },
    sectionLabel: {
      ...typography.meta,
      fontWeight: '600',
      color: colors.textSecondary,
      marginTop: spacing.xs,
    },
    examplesRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
    },
    questionInput: {
      ...typography.body,
      minHeight: 76,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radii.control,
      backgroundColor: colors.surfaceElevated,
      color: colors.textPrimary,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      textAlignVertical: 'top',
    },
    errorBox: {
      padding: spacing.md,
      borderRadius: radii.control,
      borderWidth: 1,
      borderColor: colors.danger,
      backgroundColor: colors.surfaceElevated,
    },
    errorText: {
      ...typography.meta,
      color: colors.danger,
    },
    actionsRow: {
      flexDirection: 'row',
      gap: spacing.sm,
    },
    actionBtn: {
      flex: 1,
    },
    helperText: {
      ...typography.meta,
      color: colors.textSecondary,
    },
    resultCard: {
      backgroundColor: colors.surfaceElevated,
      borderColor: colors.border,
      padding: spacing.md,
      marginTop: spacing.xs,
    },
    resultQuestion: {
      ...typography.meta,
      color: colors.textSecondary,
      fontStyle: 'italic',
    },
    resultAmount: {
      ...typography.hero,
      marginTop: spacing.xs,
    },
    resultCount: {
      ...typography.meta,
      color: colors.textSecondary,
      marginTop: 2,
    },
    pillsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.xs,
      marginTop: spacing.sm,
    },
    pill: {
      minHeight: 28,
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radii.pill,
      backgroundColor: colors.surface,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
    },
    pillText: {
      ...typography.badge,
      color: colors.textSecondary,
    },
    breakdownSection: {
      marginTop: spacing.md,
    },
    breakdownHeading: {
      ...typography.meta,
      fontWeight: '600',
      color: colors.textSecondary,
      marginBottom: spacing.xs,
    },
    breakdownList: {
      gap: spacing.xs,
    },
    breakdownRow: {
      minHeight: layout.minTouchTarget,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
      paddingVertical: spacing.xs,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
    },
    breakdownInfo: {
      flex: 1,
    },
    breakdownLabel: {
      ...typography.body,
      fontWeight: '600',
      color: colors.textPrimary,
    },
    breakdownMeta: {
      ...typography.meta,
      color: colors.textSecondary,
      marginTop: 1,
    },
    breakdownAmount: {
      ...typography.body,
      fontWeight: '600',
      textAlign: 'right',
    },
    emptyText: {
      ...typography.meta,
      color: colors.textSecondary,
    },
  });
}
