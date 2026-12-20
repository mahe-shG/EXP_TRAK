import { useSQLiteContext } from 'expo-sqlite';
import { MessageSquareText } from 'lucide-react-native';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Clipboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { AppTheme } from '../constants/theme';
import {
  buildOfflineLendNudge,
  draftLendNudge,
  type LendNudgeInput,
  type LendNudgeTone,
} from '../services/ai';
import { formatDisplayDate, isOverdue } from '../utils/dates';
import { AmountText } from './AmountText';
import { AppButton } from './AppButton';
import { Card } from './Card';
import { Chip } from './Chip';
import { useTheme } from './ThemeProvider';

export interface LendNudgeModalProps {
  visible: boolean;
  target: LendNudgeInput | null;
  onRequestClose: () => void;
}

const TONE_OPTIONS: readonly { value: LendNudgeTone; label: string }[] = [
  { value: 'casual', label: 'Casual' },
  { value: 'friendly', label: 'Friendly' },
  { value: 'direct', label: 'Direct' },
];

const DEFAULT_TONE: LendNudgeTone = 'friendly';

function isTargetOverdue(target: LendNudgeInput | null): boolean {
  if (!target) {
    return false;
  }
  if (
    typeof target.daysOverdue === 'number' &&
    Number.isFinite(target.daysOverdue) &&
    target.daysOverdue > 0
  ) {
    return true;
  }
  return isOverdue(target.dueDate);
}

function overdueLabel(target: LendNudgeInput): string {
  if (
    typeof target.daysOverdue === 'number' &&
    Number.isFinite(target.daysOverdue) &&
    target.daysOverdue > 0
  ) {
    const days = Math.floor(target.daysOverdue);
    return `Overdue · ${days} ${days === 1 ? 'day' : 'days'}`;
  }
  return 'Overdue';
}

export function LendNudgeModal({
  visible,
  target,
  onRequestClose,
}: LendNudgeModalProps) {
  const db = useSQLiteContext();
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createStyles(theme), [theme]);

  const [tone, setTone] = useState<LendNudgeTone>(DEFAULT_TONE);
  const [message, setMessage] = useState('');
  const [usedFallback, setUsedFallback] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const requestIdRef = useRef(0);
  const busyRef = useRef(false);

  const draftForTone = useCallback(
    async (nextTone: LendNudgeTone) => {
      if (!target || busyRef.current) {
        return;
      }

      const requestId = requestIdRef.current + 1;
      requestIdRef.current = requestId;
      busyRef.current = true;
      setTone(nextTone);
      setIsLoading(true);
      setError(null);
      setCopied(false);

      try {
        const result = await draftLendNudge(db, target, nextTone);
        if (requestId !== requestIdRef.current) {
          return;
        }
        setMessage(result.message);
        setUsedFallback(result.usedFallback);
      } catch (err) {
        if (requestId !== requestIdRef.current) {
          return;
        }
        setMessage(buildOfflineLendNudge(target, nextTone));
        setUsedFallback(true);
      } finally {
        if (requestId === requestIdRef.current) {
          busyRef.current = false;
          setIsLoading(false);
        }
      }
    },
    [db, target]
  );

  useEffect(() => {
    if (!visible || !target) {
      requestIdRef.current += 1;
      busyRef.current = false;
      setTone(DEFAULT_TONE);
      setMessage('');
      setUsedFallback(false);
      setIsLoading(false);
      setError(null);
      setCopied(false);
      return;
    }

    busyRef.current = false;
    setMessage('');
    setUsedFallback(false);
    setCopied(false);
    setError(null);
    void draftForTone(DEFAULT_TONE);
  }, [visible, target, draftForTone]);

  const handleClose = useCallback(() => {
    requestIdRef.current += 1;
    busyRef.current = false;
    setIsLoading(false);
    onRequestClose();
  }, [onRequestClose]);

  const handleTonePress = useCallback(
    (nextTone: LendNudgeTone) => {
      void draftForTone(nextTone);
    },
    [draftForTone]
  );

  const handleMessageChange = useCallback(
    (text: string) => {
      setMessage(text);
      setCopied(false);
      if (error) {
        setError(null);
      }
    },
    [error]
  );

  const handleShare = useCallback(async () => {
    const trimmed = message.trim();
    if (!trimmed) {
      setError('Draft a reminder message before sharing.');
      return;
    }
    setError(null);
    try {
      await Share.share({ message: trimmed });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not open the share sheet.'
      );
    }
  }, [message]);

  const handleCopy = useCallback(() => {
    const trimmed = message.trim();
    if (!trimmed) {
      setError('Draft a reminder message before copying.');
      return;
    }
    try {
      Clipboard.setString(trimmed);
      setError(null);
      setCopied(true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not copy the message.'
      );
    }
  }, [message]);

  const overdue = isTargetOverdue(target);
  const dueDate = target?.dueDate?.trim() || null;
  const canActOnMessage = !isLoading && message.trim().length > 0;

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
          accessibilityLabel="Close lend nudge"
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
              <MessageSquareText
                size={20}
                color={theme.colors.accent}
                strokeWidth={1.9}
              />
              <Text style={styles.sheetTitle}>Draft a nudge</Text>
            </View>
            <Text style={styles.sheetSubtitle}>
              A short reminder you can edit before sharing. Nothing is saved to
              your ledger.
            </Text>

            {target ? (
              <Card style={styles.recipientCard}>
                <View style={styles.recipientTopRow}>
                  <View style={styles.recipientInfo}>
                    <Text style={styles.recipientLabel}>Reminder for</Text>
                    <Text style={styles.personName} numberOfLines={1}>
                      {target.personName}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.statusChip,
                      {
                        backgroundColor: theme.colors.surface,
                        borderColor: overdue
                          ? theme.colors.danger
                          : theme.colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.statusChipText,
                        {
                          color: overdue
                            ? theme.colors.danger
                            : theme.colors.textSecondary,
                        },
                      ]}
                    >
                      {overdue ? overdueLabel(target) : 'Open'}
                    </Text>
                  </View>
                </View>

                <AmountText
                  paise={target.remainingPaise}
                  tone="income"
                  respectMask
                  fit
                  style={styles.recipientAmount}
                />

                <Text style={styles.recipientMeta}>
                  {overdue ? 'Open lend · past due' : 'Open lend'}
                  {dueDate ? ` · Due ${formatDisplayDate(dueDate)}` : ''}
                </Text>

                {target.note ? (
                  <Text style={styles.recipientNote} numberOfLines={2}>
                    Note: {target.note}
                  </Text>
                ) : null}
              </Card>
            ) : null}

            <Text style={styles.fieldLabel}>Tone</Text>
            <View style={styles.toneRow}>
              {TONE_OPTIONS.map((option) => (
                <Chip
                  key={option.value}
                  label={option.label}
                  active={tone === option.value}
                  onPress={() => handleTonePress(option.value)}
                  disabled={isLoading}
                />
              ))}
            </View>

            <View style={styles.draftHeaderRow}>
              <Text style={styles.fieldLabel}>Message</Text>
              {usedFallback && !isLoading ? (
                <View
                  style={[
                    styles.fallbackBadge,
                    {
                      backgroundColor: theme.colors.surfaceElevated,
                      borderColor: theme.colors.border,
                    },
                  ]}
                >
                  <Text style={styles.fallbackBadgeText}>Offline template</Text>
                </View>
              ) : null}
            </View>

            <TextInput
              value={message}
              onChangeText={handleMessageChange}
              placeholder={
                isLoading ? 'Drafting a reminder…' : 'Reminder message'
              }
              placeholderTextColor={theme.colors.textSecondary}
              multiline
              numberOfLines={5}
              maxLength={800}
              editable={!isLoading}
              textAlignVertical="top"
              accessibilityLabel="Editable reminder message"
              style={styles.messageInput}
            />

            {isLoading ? (
              <View style={styles.loadingRow}>
                <ActivityIndicator size="small" color={theme.colors.accent} />
                <Text style={styles.helperText}>
                  Drafting a {tone} reminder…
                </Text>
              </View>
            ) : (
              <Text style={styles.helperText}>
                {message.length}/800 · Edit freely before sharing.
              </Text>
            )}

            {error ? (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            <AppButton
              label="Share Message"
              onPress={() => {
                void handleShare();
              }}
              disabled={!canActOnMessage}
              style={styles.shareBtn}
              accessibilityLabel="Share reminder message"
            />

            <View style={styles.secondaryActionsRow}>
              <AppButton
                label="Close"
                variant="secondary"
                onPress={handleClose}
                style={styles.actionBtn}
              />
              <AppButton
                label="Copy"
                variant="secondary"
                onPress={handleCopy}
                disabled={!canActOnMessage}
                style={styles.actionBtn}
              />
            </View>

            {copied ? (
              <Text style={styles.copiedText}>Copied to clipboard</Text>
            ) : null}

            <Text style={styles.footerHint}>
              Only this lend&apos;s context is sent to AI. If AI is
              unavailable, an offline template is used.
            </Text>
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
    recipientCard: {
      backgroundColor: colors.surfaceElevated,
      borderColor: colors.border,
      padding: spacing.md,
      gap: spacing.xs,
      marginTop: spacing.xs,
    },
    recipientTopRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    recipientInfo: {
      flex: 1,
      gap: 2,
    },
    recipientLabel: {
      ...typography.badge,
      color: colors.textSecondary,
    },
    personName: {
      ...typography.section,
      color: colors.textPrimary,
    },
    statusChip: {
      minHeight: 28,
      justifyContent: 'center',
      borderWidth: 1,
      borderRadius: radii.pill,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
    },
    statusChipText: {
      ...typography.badge,
    },
    recipientAmount: {
      ...typography.hero,
      marginTop: spacing.xs,
    },
    recipientMeta: {
      ...typography.meta,
      color: colors.textSecondary,
    },
    recipientNote: {
      ...typography.meta,
      color: colors.textSecondary,
      marginTop: 2,
    },
    fieldLabel: {
      ...typography.meta,
      fontWeight: '600',
      color: colors.textSecondary,
      marginTop: spacing.xs,
    },
    toneRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
    },
    draftHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    fallbackBadge: {
      borderWidth: 1,
      borderRadius: radii.pill,
      paddingHorizontal: spacing.sm,
      paddingVertical: 2,
      marginTop: spacing.xs,
    },
    fallbackBadgeText: {
      ...typography.badge,
      color: colors.textSecondary,
    },
    messageInput: {
      ...typography.body,
      minHeight: 132,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radii.control,
      backgroundColor: colors.surfaceElevated,
      color: colors.textPrimary,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      textAlignVertical: 'top',
    },
    loadingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    helperText: {
      ...typography.meta,
      color: colors.textSecondary,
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
    shareBtn: {
      marginTop: spacing.xs,
      minHeight: layout.minTouchTarget,
    },
    secondaryActionsRow: {
      flexDirection: 'row',
      gap: spacing.sm,
    },
    actionBtn: {
      flex: 1,
    },
    copiedText: {
      ...typography.meta,
      color: colors.income,
      textAlign: 'center',
    },
    footerHint: {
      ...typography.meta,
      color: colors.textSecondary,
    },
  });
}
