import { useSQLiteContext } from 'expo-sqlite';
import { Sparkles } from 'lucide-react-native';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Keyboard,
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

const EXAMPLE_QUESTIONS = [
  'Food spend this month',
  'UPI spend last 30 days',
  'Who owes me money?',
  'Top categories this month',
] as const;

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
  const styles = useMemo(() => createStyles(theme), [theme]);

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

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={handleClose}
    >
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <Pressable
          style={styles.backdrop}
          onPress={handleClose}
          accessibilityLabel="Close Ask My Ledger"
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
            <View style={styles.titleRow}>
              <Sparkles
                size={20}
                color={theme.colors.accent}
                strokeWidth={1.9}
              />
              <Text style={styles.sheetTitle}>Ask My Ledger</Text>
            </View>
            <Text style={styles.sheetSubtitle}>
              Ask in plain English. AI only writes a validated query spec;
              SQLite calculates every paisa.
            </Text>

            <Text style={styles.sectionLabel}>Try an example</Text>
            <View style={styles.examplesRow}>
              {EXAMPLE_QUESTIONS.map((example) => (
                <Chip
                  key={example}
                  label={example}
                  onPress={() => {
                    void runQuestion(example);
                  }}
                  disabled={isAsking}
                />
              ))}
            </View>

            <Text style={styles.sectionLabel}>Your question</Text>
            <TextInput
              value={question}
              onChangeText={handleQuestionChange}
              placeholder="e.g. How much did I spend on Food this month?"
              placeholderTextColor={theme.colors.textSecondary}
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
                label="Close"
                variant="secondary"
                onPress={handleClose}
                style={styles.actionBtn}
              />
              <AppButton
                label="Ask"
                variant="ai"
                onPress={handleAsk}
                loading={isAsking}
                disabled={isAsking}
                style={styles.actionBtn}
              />
            </View>

            <Text style={styles.helperText}>
              {isAsking
                ? 'Reading your question…'
                : 'Only your question text is sent to the AI, never your ledger data.'}
            </Text>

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
      </KeyboardAvoidingView>
    </Modal>
  );
}

function createStyles(theme: AppTheme) {
  const { colors, spacing, typography, radii, layout } = theme;

  return StyleSheet.create({
    overlay: {
      flex: 1,
      justifyContent: 'flex-end',
    },
    backdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.6)',
    },
    sheet: {
      borderTopLeftRadius: 28,
      borderTopRightRadius: 28,
      borderTopWidth: StyleSheet.hairlineWidth,
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.sm,
      maxHeight: '88%',
    },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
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
