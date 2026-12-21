import { LinearGradient } from 'expo-linear-gradient';
import { useSQLiteContext, type SQLiteDatabase } from 'expo-sqlite';
import { ArrowUp, Check, Mic, Sparkles, Square, X } from 'lucide-react-native';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  BackHandler,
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
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
} from '../constants/categories';
import type { AppTheme } from '../constants/theme';
import { logAiEvent } from '../db/aiLog';
import { recordCategoryCorrection } from '../db/categoryCorrections';
import { addExpense } from '../db/expenses';
import { createLend } from '../db/lends';
import { useVoiceInput } from '../hooks/useVoiceInput';
import {
  parseNaturalLanguageEntry,
  type ParsedQuickEntry,
  type QuickEntryPaymentMode,
  type QuickEntryType,
} from '../services/ai';
import { safeRefreshReminders } from '../services/notifications';
import { isValidISODate } from '../utils/dates';
import { toPaise } from '../utils/money';
import { AppButton } from './AppButton';
import { Card } from './Card';
import { Chip } from './Chip';
import { useTheme } from './ThemeProvider';

export interface AiQuickAddModalProps {
  visible: boolean;
  onRequestClose: () => void;
  /** Called after confirmed entries have been written to the ledger. */
  onSaved?: () => void;
  /**
   * When `true`, renders as an in-tree animated overlay (sibling of `BlurTargetView`)
   * with live native blur + Android `BackHandler` instead of a native `<Modal>`.
   */
  inline?: boolean;
}

interface EditableItem {
  key: string;
  position: number;
  selected: boolean;
  type: QuickEntryType;
  amountText: string;
  category: string;
  paymentMode: QuickEntryPaymentMode | null;
  personName: string;
  date: string;
  note: string;
  original: ParsedQuickEntry;
}

interface PendingParse {
  logId: number | null;
  inputText: string;
  latencyMs: number;
  items: ParsedQuickEntry[];
}

interface PreparedItem {
  item: EditableItem;
  amountPaise: number;
  date: string;
  note: string | null;
  personName: string | null;
  category: string;
  isLoan: boolean;
}

type LoggedOutcomeStatus =
  | 'confirmed_unedited'
  | 'confirmed_edited'
  | 'cancelled';

const QUICK_ADD_PLACEHOLDER = 'Type or speak…';

const TYPE_LABELS: Record<QuickEntryType, string> = {
  expense: 'Expense',
  income: 'Income',
  lent: 'Lent',
  borrowed: 'Borrowed',
};

const PAYMENT_MODE_OPTIONS: readonly {
  value: QuickEntryPaymentMode | null;
  label: string;
}[] = [
  { value: null, label: 'None' },
  { value: 'cash', label: 'Cash' },
  { value: 'upi', label: 'UPI' },
  { value: 'card', label: 'Card' },
];

function isLoanType(type: QuickEntryType): type is 'lent' | 'borrowed' {
  return type === 'lent' || type === 'borrowed';
}

function categoriesForType(type: QuickEntryType): readonly string[] {
  if (type === 'income') {
    return INCOME_CATEGORIES;
  }
  if (type === 'expense') {
    return EXPENSE_CATEGORIES;
  }
  return ['Other'];
}

function getTypeTone(theme: AppTheme, type: QuickEntryType): string {
  switch (type) {
    case 'income':
      return theme.colors.income;
    case 'lent':
      return theme.colors.warning;
    case 'borrowed':
      return theme.colors.info;
    default:
      return theme.colors.expense;
  }
}

function paiseToAmountText(paise: number): string {
  if (paise % 100 === 0) {
    return String(paise / 100);
  }
  return (paise / 100).toFixed(2);
}

function toEditableItem(parsed: ParsedQuickEntry, index: number): EditableItem {
  return {
    key: `item-${index}`,
    position: index + 1,
    selected: true,
    type: parsed.type,
    amountText: paiseToAmountText(parsed.amountPaise),
    category: parsed.category,
    paymentMode: parsed.paymentMode,
    personName: parsed.personName ?? '',
    date: parsed.date,
    note: parsed.note ?? '',
    original: parsed,
  };
}

function normalizeOptional(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function formatParseError(message: string): string {
  if (message === 'No API key saved. Add one in Settings.') {
    return 'No API key configured. Add your key in Settings → AI Assistant.';
  }
  return message;
}

function computeEditedFields(
  item: EditableItem,
  prepared: PreparedItem
): string[] {
  const edited: string[] = [];

  if (prepared.amountPaise !== item.original.amountPaise) {
    edited.push('amount');
  }

  if (prepared.isLoan) {
    if (prepared.personName !== item.original.personName) {
      edited.push('personName');
    }
  } else {
    if (prepared.category !== item.original.category) {
      edited.push('category');
    }
    if (item.paymentMode !== item.original.paymentMode) {
      edited.push('paymentMode');
    }
  }

  if (prepared.date !== item.original.date) {
    edited.push('date');
  }
  if (prepared.note !== item.original.note) {
    edited.push('note');
  }

  return edited;
}

function prepareSelectedItems(
  items: EditableItem[]
): { prepared: PreparedItem[]; error: string | null } {
  const selected = items.filter((item) => item.selected);
  if (selected.length === 0) {
    return { prepared: [], error: 'Select at least one entry to save.' };
  }

  const prepared: PreparedItem[] = [];

  for (const item of selected) {
    const cleanedAmount = item.amountText.replace(/,/g, '').trim();
    if (!cleanedAmount) {
      return {
        prepared: [],
        error: `Entry ${item.position}: enter an amount.`,
      };
    }
    if (!/^\d+(\.\d{1,2})?$/.test(cleanedAmount)) {
      return {
        prepared: [],
        error: `Entry ${item.position}: enter a valid amount in rupees (up to 2 decimal places).`,
      };
    }

    const amountPaise = toPaise(Number(cleanedAmount));
    if (amountPaise <= 0) {
      return {
        prepared: [],
        error: `Entry ${item.position}: amount must be greater than zero.`,
      };
    }

    const date = item.date.trim();
    if (!isValidISODate(date)) {
      return {
        prepared: [],
        error: `Entry ${item.position}: enter a valid date in YYYY-MM-DD format.`,
      };
    }

    const isLoan = isLoanType(item.type);
    const personName = normalizeOptional(item.personName);
    if (isLoan && !personName) {
      return {
        prepared: [],
        error: `Entry ${item.position}: enter the person name for this lend/borrow.`,
      };
    }

    const categoryOptions = categoriesForType(item.type);
    const category = isLoan
      ? 'Other'
      : categoryOptions.includes(item.category)
        ? item.category
        : 'Other';

    prepared.push({
      item,
      amountPaise,
      date,
      note: normalizeOptional(item.note),
      personName: isLoan ? personName : null,
      category,
      isLoan,
    });
  }

  return { prepared, error: null };
}

function getCorrectionKeyword(item: EditableItem, pendingInput: string): string {
  return item.note.trim() || pendingInput.trim();
}

/**
 * Updates the `ai_log` row created by `parseNaturalLanguageEntry` with the
 * user's final outcome. Falls back to inserting a row only if the parse-time
 * log write failed (`logId === null`) and the user confirmed entries.
 */
async function recordAiLogOutcome(
  db: SQLiteDatabase,
  pending: PendingParse,
  status: LoggedOutcomeStatus,
  editedFields: string[]
): Promise<void> {
  const editedFieldsJson =
    editedFields.length > 0 ? JSON.stringify(editedFields) : null;

  try {
    if (pending.logId !== null) {
      await db.runAsync(
        'UPDATE ai_log SET status = ?, edited_fields = ? WHERE id = ?;',
        [status, editedFieldsJson, pending.logId]
      );
      return;
    }

    if (status === 'cancelled') {
      return;
    }

    await logAiEvent(db, {
      feature: 'parse_entry',
      input_text: pending.inputText,
      parsed_json: JSON.stringify(pending.items),
      accepted: true,
      edited: editedFields.length > 0,
      edited_fields: editedFields.length > 0 ? editedFields : null,
      latency_ms: pending.latencyMs,
    });
  } catch (err) {
    if (__DEV__) {
      console.warn('[AI Quick Add] Failed to update ai_log outcome', err);
    }
  }
}

export function AiQuickAddModal({
  visible,
  onRequestClose,
  onSaved,
  inline = false,
}: AiQuickAddModalProps) {
  const db = useSQLiteContext();
  const { theme, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createStyles(theme), [theme]);

  const [inputText, setInputText] = useState('');
  const [parseError, setParseError] = useState<string | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [pendingInput, setPendingInput] = useState<string | null>(null);
  const [items, setItems] = useState<EditableItem[] | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const pendingRef = useRef<PendingParse | null>(null);
  const parseBusyRef = useRef(false);
  const saveBusyRef = useRef(false);
  const parseRequestIdRef = useRef(0);
  const baseTextRef = useRef('');

  const reducedMotion = useReducedMotion();
  const pulseScale = useSharedValue(1);
  const pulseOpacity = useSharedValue(0);
  const overlayOpacity = useSharedValue(0);
  const sheetTranslateY = useSharedValue(56);
  const [shouldRender, setShouldRender] = useState(visible);
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const exitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const showEvent =
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent =
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, () => {
      setKeyboardVisible(true);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardVisible(false);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  useEffect(() => {
    if (!inline) {
      return;
    }
    if (exitTimerRef.current) {
      clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
    if (visible) {
      setShouldRender(true);
      if (reducedMotion) {
        overlayOpacity.set(1);
        sheetTranslateY.set(0);
      } else {
        overlayOpacity.set(0);
        sheetTranslateY.set(48);
        overlayOpacity.set(
          withTiming(1, {
            duration: 180,
            easing: theme.motion.easeOut,
          })
        );
        sheetTranslateY.set(
          withTiming(0, {
            duration: 220,
            easing: theme.motion.easeOut,
          })
        );
      }
    } else if (shouldRender) {
      Keyboard.dismiss();
      if (reducedMotion) {
        overlayOpacity.set(0);
        sheetTranslateY.set(48);
        setShouldRender(false);
      } else {
        overlayOpacity.set(
          withTiming(0, {
            duration: 150,
            easing: theme.motion.easeOut,
          })
        );
        sheetTranslateY.set(
          withTiming(48, {
            duration: 170,
            easing: theme.motion.easeOut,
          })
        );
        exitTimerRef.current = setTimeout(() => {
          setShouldRender(false);
          exitTimerRef.current = null;
        }, 180);
      }
    }

    return () => {
      if (exitTimerRef.current) {
        clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
    };
  }, [
    inline,
    visible,
    shouldRender,
    reducedMotion,
    overlayOpacity,
    sheetTranslateY,
    theme.motion.easeOut,
  ]);

  const inlineBackdropStyle = useAnimatedStyle(() => ({
    opacity: overlayOpacity.get(),
  }));

  const inlineSheetAnimStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: sheetTranslateY.get() }],
    opacity: overlayOpacity.get(),
  }));

  const handleVoiceTranscript = useCallback((spoken: string) => {
    const base = baseTextRef.current;
    setInputText(base ? `${base} ${spoken}` : spoken);
    setParseError(null);
  }, []);

  const {
    isAvailable: isVoiceAvailable,
    isListening,
    errorMessage: voiceError,
    clearError: clearVoiceError,
    startListening,
    stopListening,
    abortListening,
  } = useVoiceInput({
    lang: 'en-IN',
    onTranscript: handleVoiceTranscript,
  });

  useEffect(() => {
    if (isListening && !reducedMotion) {
      pulseScale.value = 1;
      pulseOpacity.value = 0.45;
      pulseScale.value = withRepeat(
        withSequence(
          withTiming(1.32, { duration: 650 }),
          withTiming(1, { duration: 650 })
        ),
        -1,
        false
      );
      pulseOpacity.value = withRepeat(
        withSequence(
          withTiming(0.08, { duration: 650 }),
          withTiming(0.45, { duration: 650 })
        ),
        -1,
        false
      );
    } else {
      cancelAnimation(pulseScale);
      cancelAnimation(pulseOpacity);
      pulseScale.value = 1;
      pulseOpacity.value = 0;
    }
  }, [isListening, reducedMotion, pulseScale, pulseOpacity]);

  const pulseRingStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulseScale.value }],
    opacity: pulseOpacity.value,
  }));

  const handleMicPress = useCallback(() => {
    if (isListening) {
      stopListening();
      return;
    }
    clearVoiceError();
    setParseError(null);
    baseTextRef.current = inputText.trim();
    void startListening();
  }, [isListening, stopListening, clearVoiceError, inputText, startListening]);

  useEffect(() => {
    if (!visible && (!inline || !shouldRender)) {
      abortListening();
      clearVoiceError();
      baseTextRef.current = '';
      parseRequestIdRef.current += 1;
      pendingRef.current = null;
      parseBusyRef.current = false;
      saveBusyRef.current = false;
      setInputText('');
      setParseError(null);
      setIsParsing(false);
      setPendingInput(null);
      setItems(null);
      setFormError(null);
      setIsSaving(false);
    }
  }, [visible, inline, shouldRender, abortListening, clearVoiceError]);

  const updateItem = useCallback(
    (key: string, patch: Partial<EditableItem>) => {
      setItems((prev) =>
        prev
          ? prev.map((item) =>
              item.key === key ? { ...item, ...patch } : item
            )
          : prev
      );
      setFormError(null);
    },
    []
  );

  const toggleItem = useCallback((key: string) => {
    setItems((prev) =>
      prev
        ? prev.map((item) =>
            item.key === key ? { ...item, selected: !item.selected } : item
          )
        : prev
    );
    setFormError(null);
  }, []);

  const handleInputChange = useCallback(
    (text: string) => {
      setInputText(text);
      setParseError(null);
      clearVoiceError();
    },
    [clearVoiceError]
  );

  const handleParse = useCallback(async () => {
    if (parseBusyRef.current || saveBusyRef.current) {
      return;
    }
    if (isListening) {
      abortListening();
    }
    clearVoiceError();

    const trimmedInput = inputText.trim();
    if (!trimmedInput) {
      setParseError('Enter a description to parse.');
      return;
    }

    const previousPending = pendingRef.current;
    if (previousPending) {
      pendingRef.current = null;
      void recordAiLogOutcome(db, previousPending, 'cancelled', []);
    }

    const requestId = parseRequestIdRef.current + 1;
    parseRequestIdRef.current = requestId;
    parseBusyRef.current = true;
    setIsParsing(true);
    setParseError(null);
    setItems(null);
    setPendingInput(null);
    setFormError(null);

    try {
      const result = await parseNaturalLanguageEntry(db, trimmedInput);

      if (requestId !== parseRequestIdRef.current) {
        if (result.ok) {
          void recordAiLogOutcome(
            db,
            {
              logId: result.logId,
              inputText: trimmedInput,
              latencyMs: result.latencyMs,
              items: result.items,
            },
            'cancelled',
            []
          );
        }
        return;
      }

      if (!result.ok) {
        setParseError(formatParseError(result.error));
        return;
      }

      pendingRef.current = {
        logId: result.logId,
        inputText: trimmedInput,
        latencyMs: result.latencyMs,
        items: result.items,
      };
      Keyboard.dismiss();
      setPendingInput(trimmedInput);
      setItems(result.items.map(toEditableItem));
    } catch (err) {
      if (requestId === parseRequestIdRef.current) {
        setParseError(
          formatParseError(
            err instanceof Error ? err.message : 'Could not parse the entry.'
          )
        );
      }
    } finally {
      if (requestId === parseRequestIdRef.current) {
        parseBusyRef.current = false;
        setIsParsing(false);
      }
    }
  }, [db, inputText, isListening, abortListening, clearVoiceError]);

  const handleBack = useCallback(() => {
    if (saveBusyRef.current || parseBusyRef.current) {
      return;
    }
    const pending = pendingRef.current;
    pendingRef.current = null;
    if (pending) {
      void recordAiLogOutcome(db, pending, 'cancelled', []);
    }
    setItems(null);
    setPendingInput(null);
    setFormError(null);
  }, [db]);

  const handleCancel = useCallback(() => {
    if (saveBusyRef.current) {
      return;
    }
    Keyboard.dismiss();
    abortListening();
    clearVoiceError();
    parseRequestIdRef.current += 1;
    const pending = pendingRef.current;
    pendingRef.current = null;
    parseBusyRef.current = false;
    setIsParsing(false);
    if (pending) {
      void recordAiLogOutcome(db, pending, 'cancelled', []);
    }
    onRequestClose();
  }, [db, onRequestClose, abortListening, clearVoiceError]);

  const handleConfirm = useCallback(async () => {
    if (saveBusyRef.current || parseBusyRef.current) {
      return;
    }

    const currentItems = items;
    const pending = pendingRef.current;
    if (!currentItems || !pending) {
      setFormError('Parse an entry before saving.');
      return;
    }

    const { prepared, error } = prepareSelectedItems(currentItems);
    if (error) {
      setFormError(error);
      return;
    }

    setFormError(null);

    const editedSet = new Set<string>();
    if (prepared.length !== currentItems.length) {
      editedSet.add('selection');
    }
    for (const preparedItem of prepared) {
      for (const field of computeEditedFields(preparedItem.item, preparedItem)) {
        editedSet.add(field);
      }
    }

    saveBusyRef.current = true;
    setIsSaving(true);

    try {
      let savedAnyLend = false;

      for (const preparedItem of prepared) {
        const item = preparedItem.item;
        const itemType = item.type;

        if (isLoanType(itemType)) {
          await createLend(db, {
            personName: preparedItem.personName as string,
            direction: itemType,
            amount: preparedItem.amountPaise,
            note: preparedItem.note,
            date: preparedItem.date,
          });
          savedAnyLend = true;
        } else {
          await addExpense(db, {
            amount: preparedItem.amountPaise,
            type: itemType,
            category: preparedItem.category,
            note: preparedItem.note,
            payment_mode: item.paymentMode,
            date: preparedItem.date,
          });

          if (
            itemType === 'expense' &&
            preparedItem.category !== item.original.category
          ) {
            const keyword = getCorrectionKeyword(item, pending.inputText);
            if (keyword) {
              try {
                await recordCategoryCorrection(
                  db,
                  keyword,
                  preparedItem.category
                );
              } catch (err) {
                if (__DEV__) {
                  console.warn(
                    '[AI Quick Add] Failed to save category correction',
                    err
                  );
                }
              }
            }
          }
        }
      }

      if (savedAnyLend) {
        safeRefreshReminders(db);
      }

      const editedFields = Array.from(editedSet);
      const status: LoggedOutcomeStatus =
        editedFields.length > 0 ? 'confirmed_edited' : 'confirmed_unedited';
      pendingRef.current = null;
      await recordAiLogOutcome(db, pending, status, editedFields);

      saveBusyRef.current = false;
      setIsSaving(false);
      onSaved?.();
      onRequestClose();
    } catch (err) {
      saveBusyRef.current = false;
      setIsSaving(false);
      setFormError(
        err instanceof Error ? err.message : 'Could not save the entries.'
      );
    }
  }, [db, items, onRequestClose, onSaved]);

  useEffect(() => {
    if (!inline || !visible || Platform.OS !== 'android') {
      return;
    }
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      handleCancel();
      return true;
    });
    return () => sub.remove();
  }, [inline, visible, handleCancel]);

  const selectedCount =
    items?.filter((item) => item.selected).length ?? 0;

  const sheetBottomPadding = keyboardVisible
    ? theme.spacing.md
    : Math.max(insets.bottom, theme.spacing.lg);

  const sheetHeader = (
    <View style={styles.headerRow}>
      <View style={styles.titleRow}>
        <Sparkles
          size={18}
          color={theme.colors.accent}
          strokeWidth={1.9}
        />
        <Text style={styles.sheetTitle}>Quick Add</Text>
      </View>
      <Pressable
        onPress={handleCancel}
        disabled={isSaving}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Close Quick Add"
        style={({ pressed }) => [
          styles.closeBtn,
          pressed && styles.closeBtnPressed,
        ]}
      >
        <X
          size={20}
          color={theme.colors.textSecondary}
          strokeWidth={2}
        />
      </Pressable>
    </View>
  );

  const sheetInner =
    items === null ? (
      <View style={styles.composerBlock}>
        {isListening ? (
          <Text style={styles.listeningLabel}>Listening…</Text>
        ) : null}

        <View style={styles.inputWithMicRow}>
          <TextInput
            value={inputText}
            onChangeText={handleInputChange}
            placeholder={QUICK_ADD_PLACEHOLDER}
            placeholderTextColor={theme.colors.textMuted}
            selectionColor={theme.colors.accent}
            cursorColor={theme.colors.accent}
            keyboardAppearance={isDark ? 'dark' : 'light'}
            multiline
            maxLength={400}
            editable={!isParsing && !isSaving}
            returnKeyType="send"
            submitBehavior="submit"
            onSubmitEditing={() => {
              void handleParse();
            }}
            textAlignVertical="center"
            accessibilityLabel="Quick add entry input"
            style={styles.descriptionInput}
          />

          <Pressable
            onPress={handleMicPress}
            disabled={isParsing || isSaving}
            accessibilityRole="button"
            accessibilityLabel={
              isListening ? 'Stop voice input' : 'Start voice input'
            }
            accessibilityState={{ selected: isListening }}
            style={styles.micTouch}
          >
            <Animated.View
              style={[
                styles.micPulseRing,
                { backgroundColor: theme.colors.accent },
                pulseRingStyle,
              ]}
              pointerEvents="none"
            />
            {isListening ? (
              <LinearGradient
                colors={theme.gradients.aiSignature}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.micCircle}
              >
                <Square
                  size={16}
                  color={theme.colors.onGradient}
                  fill={theme.colors.onGradient}
                  strokeWidth={2}
                />
              </LinearGradient>
            ) : (
              <View
                style={[
                  styles.micCircle,
                  styles.micIdle,
                  !isVoiceAvailable && styles.micUnavailable,
                ]}
              >
                <Mic
                  size={20}
                  color={theme.colors.textPrimary}
                  strokeWidth={1.8}
                />
              </View>
            )}
          </Pressable>

          <Pressable
            onPress={() => {
              void handleParse();
            }}
            disabled={isParsing || isSaving}
            accessibilityRole="button"
            accessibilityLabel="Send"
            style={({ pressed }) => [
              styles.sendBtn,
              (isParsing || isSaving) && { opacity: 0.6 },
              pressed && { opacity: 0.78 },
            ]}
          >
            <LinearGradient
              colors={theme.gradients.aiSignature}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
            {isParsing ? (
              <ActivityIndicator
                size="small"
                color={theme.colors.onGradient}
              />
            ) : (
              <ArrowUp
                size={20}
                color={theme.colors.onGradient}
                strokeWidth={2.4}
              />
            )}
          </Pressable>
        </View>

        {voiceError ? (
          <Text style={styles.voiceCaptionError}>{voiceError}</Text>
        ) : null}

        {parseError ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{parseError}</Text>
          </View>
        ) : null}
      </View>
    ) : (
      <View style={styles.reviewContainer}>
        <ScrollView
          style={styles.sheetScroll}
          contentContainerStyle={styles.sheetContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.stepBlock}>
            {pendingInput ? (
              <Text style={styles.sourceText} numberOfLines={2}>
                &quot;{pendingInput}&quot;
              </Text>
            ) : null}

            <View style={styles.checklist}>
                  {items.map((item) => {
                    const isLoan = isLoanType(item.type);
                    const typeTone = getTypeTone(theme, item.type);
                    const itemEditable = item.selected && !isSaving;

                    return (
                      <Card
                        key={item.key}
                        style={[
                          styles.itemCard,
                          !item.selected && styles.itemCardUnselected,
                        ]}
                      >
                        <View style={styles.itemHeader}>
                          <Pressable
                            onPress={() => toggleItem(item.key)}
                            disabled={isSaving}
                            accessibilityRole="checkbox"
                            accessibilityState={{
                              checked: item.selected,
                              disabled: isSaving,
                            }}
                            accessibilityLabel={`Include entry ${item.position}`}
                            style={styles.checkboxTouch}
                          >
                            <View
                              style={[
                                styles.checkbox,
                                {
                                  borderColor: item.selected
                                    ? theme.colors.accent
                                    : theme.colors.border,
                                  backgroundColor: item.selected
                                    ? theme.colors.accent
                                    : 'transparent',
                                },
                              ]}
                            >
                              {item.selected ? (
                                <Check
                                  size={16}
                                  color={theme.colors.onAccent}
                                  strokeWidth={2.8}
                                />
                              ) : null}
                            </View>
                          </Pressable>

                          <View
                            style={[
                              styles.typeBadge,
                              { borderColor: typeTone },
                            ]}
                          >
                            <Text
                              style={[
                                styles.typeBadgeText,
                                { color: typeTone },
                              ]}
                            >
                              {TYPE_LABELS[item.type]}
                            </Text>
                          </View>

                          <Text style={styles.itemPosition}>
                            Entry {item.position}
                          </Text>
                        </View>

                        <Text style={styles.fieldLabel}>Amount (₹)</Text>
                        <View style={styles.amountWrap}>
                          <Text style={styles.currencyPrefix}>₹</Text>
                          <TextInput
                            value={item.amountText}
                            onChangeText={(text) =>
                              updateItem(item.key, { amountText: text })
                            }
                            placeholder="0.00"
                            placeholderTextColor={theme.colors.textSecondary}
                            keyboardType="decimal-pad"
                            editable={itemEditable}
                            accessibilityLabel={`Amount in rupees for entry ${item.position}`}
                            style={styles.amountInput}
                          />
                        </View>

                        {isLoan ? (
                          <>
                            <Text style={styles.fieldLabel}>Person name</Text>
                            <TextInput
                              value={item.personName}
                              onChangeText={(text) =>
                                updateItem(item.key, { personName: text })
                              }
                              placeholder="Person"
                              placeholderTextColor={
                                theme.colors.textSecondary
                              }
                              autoCapitalize="words"
                              editable={itemEditable}
                              accessibilityLabel={`Person name for entry ${item.position}`}
                              style={styles.textInput}
                            />
                          </>
                        ) : (
                          <>
                            <Text style={styles.fieldLabel}>Category</Text>
                            <ScrollView
                              horizontal
                              showsHorizontalScrollIndicator={false}
                              keyboardShouldPersistTaps="handled"
                              contentContainerStyle={styles.chipScrollContent}
                            >
                              {categoriesForType(item.type).map((category) => (
                                <Chip
                                  key={category}
                                  label={category}
                                  active={item.category === category}
                                  onPress={() =>
                                    updateItem(item.key, { category })
                                  }
                                  disabled={!itemEditable}
                                />
                              ))}
                            </ScrollView>

                            <Text style={styles.fieldLabel}>
                              Payment mode
                            </Text>
                            <ScrollView
                              horizontal
                              showsHorizontalScrollIndicator={false}
                              keyboardShouldPersistTaps="handled"
                              contentContainerStyle={styles.chipScrollContent}
                            >
                              {PAYMENT_MODE_OPTIONS.map((option) => (
                                <Chip
                                  key={option.value ?? 'none'}
                                  label={option.label}
                                  active={item.paymentMode === option.value}
                                  onPress={() =>
                                    updateItem(item.key, {
                                      paymentMode: option.value,
                                    })
                                  }
                                  disabled={!itemEditable}
                                />
                              ))}
                            </ScrollView>
                          </>
                        )}

                        <Text style={styles.fieldLabel}>
                          Date (YYYY-MM-DD)
                        </Text>
                        <TextInput
                          value={item.date}
                          onChangeText={(text) =>
                            updateItem(item.key, { date: text })
                          }
                          placeholder="YYYY-MM-DD"
                          placeholderTextColor={theme.colors.textSecondary}
                          autoCapitalize="none"
                          autoCorrect={false}
                          editable={itemEditable}
                          accessibilityLabel={`Date for entry ${item.position}`}
                          style={styles.textInput}
                        />

                        <Text style={styles.fieldLabel}>Note (optional)</Text>
                        <TextInput
                          value={item.note}
                          onChangeText={(text) =>
                            updateItem(item.key, { note: text })
                          }
                          placeholder="Optional note"
                          placeholderTextColor={theme.colors.textSecondary}
                          maxLength={200}
                          editable={itemEditable}
                          accessibilityLabel={`Note for entry ${item.position}`}
                          style={styles.textInput}
                        />
                      </Card>
                    );
                  })}
                </View>

            {formError ? (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{formError}</Text>
              </View>
            ) : null}
          </View>
        </ScrollView>

        <View style={styles.actionsRow}>
          <AppButton
            label="Back"
            variant="secondary"
            onPress={handleBack}
            disabled={isSaving}
            style={styles.actionBtn}
          />
          <AppButton
            label={`Save (${selectedCount})`}
            variant="ai"
            onPress={handleConfirm}
            loading={isSaving}
            disabled={isSaving || selectedCount === 0}
            style={styles.actionBtn}
          />
        </View>
      </View>
    );

  if (inline) {
    if (!shouldRender) {
      return null;
    }

    return (
      <View style={styles.inlineRoot} accessibilityViewIsModal>
        <Animated.View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: theme.colors.scrim },
            inlineBackdropStyle,
          ]}
        />

        <KeyboardAvoidingView
          style={styles.overlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <Pressable
            style={styles.backdropTransparent}
            onPress={handleCancel}
            accessibilityLabel="Close Quick Add"
          />
          <Animated.View
            style={[
              styles.sheet,
              {
                backgroundColor: theme.colors.surfaceSolid,
                borderColor: theme.colors.borderSpecular,
                paddingBottom: sheetBottomPadding,
              },
              inlineSheetAnimStyle,
            ]}
          >
            <View
              style={[
                styles.sheetHandle,
                { backgroundColor: theme.colors.borderSpecular },
              ]}
            />
            {sheetHeader}
            {sheetInner}
          </Animated.View>
        </KeyboardAvoidingView>
      </View>
    );
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={handleCancel}
    >
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Pressable
          style={[styles.backdrop, { backgroundColor: theme.colors.scrim }]}
          onPress={handleCancel}
          accessibilityLabel="Close Quick Add"
        />
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: theme.colors.surfaceSolid,
              borderColor: theme.colors.borderSpecular,
              paddingBottom: sheetBottomPadding,
            },
          ]}
        >
          <View
            style={[
              styles.sheetHandle,
              { backgroundColor: theme.colors.borderSpecular },
            ]}
          />
          {sheetHeader}
          {sheetInner}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function createStyles(theme: AppTheme) {
  const { colors, spacing, typography, radii, layout } = theme;

  return StyleSheet.create({
    inlineRoot: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      zIndex: 50,
    },
    overlay: {
      flex: 1,
      justifyContent: 'flex-end',
    },
    backdrop: {
      flex: 1,
    },
    backdropTransparent: {
      flex: 1,
      backgroundColor: 'transparent',
    },
    sheet: {
      borderTopLeftRadius: 28,
      borderTopRightRadius: 28,
      borderTopWidth: StyleSheet.hairlineWidth,
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.sm,
      maxHeight: '88%',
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
    closeBtnPressed: {
      opacity: 0.6,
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
    stepLabel: {
      ...typography.badge,
      color: colors.accent,
    },
    sheetSubtitle: {
      ...typography.meta,
      color: colors.textSecondary,
    },
    stepBlock: {
      gap: spacing.sm,
    },
    fieldLabel: {
      ...typography.meta,
      fontWeight: '600',
      color: colors.textSecondary,
      marginTop: spacing.xs,
    },
    fieldHint: {
      ...typography.meta,
      color: colors.textSecondary,
    },
    composerBlock: {
      gap: spacing.sm,
      paddingTop: spacing.xs,
    },
    reviewContainer: {
      flexShrink: 1,
      gap: spacing.xs,
    },
    descriptionInput: {
      ...typography.body,
      flex: 1,
      minHeight: 48,
      maxHeight: 112,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radii.control,
      backgroundColor: colors.surfaceElevated,
      color: colors.textPrimary,
      paddingHorizontal: spacing.md,
      paddingVertical: 12,
      textAlignVertical: 'center',
    },
    fieldLabelRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: spacing.xs,
    },
    listeningLabel: {
      ...typography.badge,
      color: colors.accent,
    },
    inputWithMicRow: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      gap: spacing.sm,
    },
    sendBtn: {
      width: 48,
      height: 48,
      borderRadius: 24,
      overflow: 'hidden',
      alignItems: 'center',
      justifyContent: 'center',
    },
    micTouch: {
      width: layout.minTouchTarget,
      height: layout.minTouchTarget,
      alignItems: 'center',
      justifyContent: 'center',
    },
    micPulseRing: {
      position: 'absolute',
      width: 48,
      height: 48,
      borderRadius: 24,
    },
    micCircle: {
      width: 48,
      height: 48,
      borderRadius: 24,
      alignItems: 'center',
      justifyContent: 'center',
    },
    micIdle: {
      backgroundColor: colors.surfaceElevated,
      borderWidth: 1,
      borderColor: colors.border,
    },
    micUnavailable: {
      opacity: 0.7,
    },
    voiceCaptionError: {
      fontFamily: theme.fonts.medium,
      fontSize: 12,
      lineHeight: 16,
      color: colors.warning,
    },
    inputHint: {
      ...typography.meta,
      color: colors.textSecondary,
    },
    checklist: {
      gap: spacing.sm,
    },
    checklistHint: {
      ...typography.meta,
      color: colors.textSecondary,
    },
    itemCard: {
      backgroundColor: colors.surfaceElevated,
      borderColor: colors.border,
      padding: spacing.md,
    },
    itemCardUnselected: {
      opacity: 0.65,
    },
    itemHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      marginBottom: spacing.xs,
    },
    checkboxTouch: {
      width: layout.minTouchTarget,
      height: layout.minTouchTarget,
      alignItems: 'center',
      justifyContent: 'center',
    },
    checkbox: {
      width: 26,
      height: 26,
      borderRadius: 8,
      borderWidth: 1.8,
      alignItems: 'center',
      justifyContent: 'center',
    },
    checkboxMark: {
      fontSize: 16,
      lineHeight: 18,
      fontWeight: '700',
    },
    typeBadge: {
      minHeight: 28,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: spacing.sm,
      borderWidth: 1,
      borderRadius: radii.pill,
      backgroundColor: colors.surface,
    },
    typeBadgeText: {
      ...typography.badge,
    },
    itemPosition: {
      ...typography.badge,
      color: colors.textSecondary,
      marginLeft: 'auto',
    },
    chipScrollContent: {
      gap: spacing.sm,
      paddingVertical: spacing.xs,
    },
    sourceText: {
      ...typography.meta,
      color: colors.textSecondary,
      fontStyle: 'italic',
    },
    amountWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: layout.minTouchTarget,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radii.control,
      backgroundColor: colors.surface,
      paddingHorizontal: spacing.md,
    },
    currencyPrefix: {
      ...typography.section,
      color: colors.textSecondary,
      marginRight: spacing.sm,
    },
    amountInput: {
      ...typography.section,
      ...typography.numeric,
      flex: 1,
      color: colors.textPrimary,
      paddingVertical: spacing.sm,
    },
    textInput: {
      ...typography.body,
      minHeight: layout.minTouchTarget,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radii.control,
      backgroundColor: colors.surface,
      color: colors.textPrimary,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      textAlignVertical: 'center',
    },
    errorBox: {
      marginTop: spacing.sm,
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
      marginTop: spacing.sm,
    },
    actionBtn: {
      flex: 1,
    },
  });
}
