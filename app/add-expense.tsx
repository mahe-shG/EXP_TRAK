import { format, isValid, parse, subDays } from 'date-fns';
import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppButton } from '../src/components';
import { CATEGORIES_BY_TYPE } from '../src/constants/categories';
import {
  addExpense,
  deleteExpense,
  getExpenseById,
  updateExpense,
  type Expense,
  type ExpenseType,
  type PaymentMode,
} from '../src/db/expenses';
import { toPaise } from '../src/utils/money';
import { setLastDeletedExpense } from '../src/utils/undo';

const PAYMENT_MODES: { value: PaymentMode; label: string }[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'upi', label: 'UPI' },
  { value: 'card', label: 'Card' },
];

function getTodayIso(): string {
  return format(new Date(), 'yyyy-MM-dd');
}

function getYesterdayIso(): string {
  return format(subDays(new Date(), 1), 'yyyy-MM-dd');
}

function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const parsed = parse(value, 'yyyy-MM-dd', new Date());
  return isValid(parsed) && format(parsed, 'yyyy-MM-dd') === value;
}

function paiseToInputString(paise: number): string {
  if (paise % 100 === 0) {
    return String(paise / 100);
  }
  return (paise / 100).toFixed(2);
}

export default function AddExpenseScreen() {
  const db = useSQLiteContext();
  const params = useLocalSearchParams<{ id?: string | string[] }>();

  const rawId = Array.isArray(params.id) ? params.id[0] : params.id;
  const parsedId = rawId !== undefined ? Number(rawId) : null;
  const hasIdParam = rawId !== undefined && rawId !== '';
  const isValidEditId =
    hasIdParam && parsedId !== null && Number.isInteger(parsedId) && parsedId > 0;

  const [amountText, setAmountText] = useState('');
  const [type, setType] = useState<ExpenseType>('expense');
  const [category, setCategory] = useState<string>(CATEGORIES_BY_TYPE.expense[0]);
  const [note, setNote] = useState('');
  const [paymentMode, setPaymentMode] = useState<PaymentMode | null>('upi');
  const [dateText, setDateText] = useState(getTodayIso);

  const [loadedEntry, setLoadedEntry] = useState<Expense | null>(null);
  const [isRepeatMode, setIsRepeatMode] = useState(false);
  const [isLoading, setIsLoading] = useState(hasIdParam);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const todayIso = useMemo(getTodayIso, []);
  const yesterdayIso = useMemo(getYesterdayIso, []);
  const isEditing = isValidEditId && !isRepeatMode;

  useEffect(() => {
    if (!hasIdParam) {
      return;
    }

    if (!isValidEditId || parsedId === null) {
      setLoadError('Invalid transaction ID.');
      setIsLoading(false);
      return;
    }

    let active = true;

    (async () => {
      try {
        const entry = await getExpenseById(db, parsedId);
        if (!active) {
          return;
        }
        if (!entry) {
          setLoadError('Transaction not found.');
          return;
        }
        setLoadedEntry(entry);
        setAmountText(paiseToInputString(entry.amount));
        setType(entry.type);
        setCategory(entry.category);
        setNote(entry.note ?? '');
        setPaymentMode(entry.payment_mode);
        setDateText(entry.date);
      } catch (err) {
        if (active) {
          setLoadError(
            err instanceof Error ? err.message : 'Failed to load transaction.'
          );
        }
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [db, hasIdParam, isValidEditId, parsedId]);

  const categories = useMemo(() => {
    const base: readonly string[] = CATEGORIES_BY_TYPE[type];
    if (category && !base.includes(category)) {
      return [...base, category];
    }
    return base;
  }, [type, category]);

  const handleTypeChange = useCallback(
    (nextType: ExpenseType) => {
      if (nextType === type) {
        return;
      }
      setType(nextType);
      setFormError(null);
      const nextCategories: readonly string[] = CATEGORIES_BY_TYPE[nextType];
      if (!nextCategories.includes(category)) {
        setCategory(nextCategories[0]);
      }
    },
    [type, category]
  );

  const handleSave = useCallback(async () => {
    setFormError(null);

    const cleanedAmount = amountText.replace(/,/g, '').trim();
    if (!cleanedAmount) {
      setFormError('Please enter an amount.');
      return;
    }
    if (!/^\d+(\.\d{1,2})?$/.test(cleanedAmount)) {
      setFormError('Enter a valid amount in rupees (up to 2 decimal places).');
      return;
    }

    const amountPaise = toPaise(Number(cleanedAmount));
    if (amountPaise <= 0) {
      setFormError('Amount must be greater than zero.');
      return;
    }

    if (!category.trim()) {
      setFormError('Please select a category.');
      return;
    }

    const trimmedDate = dateText.trim();
    if (!isValidIsoDate(trimmedDate)) {
      setFormError('Enter a valid date in YYYY-MM-DD format.');
      return;
    }

    const trimmedNote = note.trim();
    const input = {
      amount: amountPaise,
      type,
      category: category.trim(),
      note: trimmedNote.length > 0 ? trimmedNote : null,
      payment_mode: paymentMode,
      date: trimmedDate,
    };

    try {
      setIsSubmitting(true);
      if (isEditing && parsedId !== null) {
        await updateExpense(db, parsedId, input);
      } else {
        await addExpense(db, input);
      }
      router.back();
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Failed to save transaction.'
      );
      setIsSubmitting(false);
    }
  }, [amountText, category, dateText, note, type, paymentMode, isEditing, parsedId, db]);

  const handleRepeat = useCallback(() => {
    if (loadedEntry) {
      setAmountText(paiseToInputString(loadedEntry.amount));
      setType(loadedEntry.type);
      setCategory(loadedEntry.category);
      setNote(loadedEntry.note ?? '');
      setPaymentMode(loadedEntry.payment_mode);
    }
    setDateText(todayIso);
    setFormError(null);
    setIsRepeatMode(true);
  }, [loadedEntry, todayIso]);

  const confirmDelete = useCallback(() => {
    if (!isValidEditId || parsedId === null) {
      return;
    }

    Alert.alert(
      'Delete transaction?',
      'This will permanently remove this entry.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              try {
                setIsSubmitting(true);
                await deleteExpense(db, parsedId);
                if (loadedEntry) {
                  setLastDeletedExpense(loadedEntry);
                }
                router.back();
              } catch (err) {
                setFormError(
                  err instanceof Error
                    ? err.message
                    : 'Failed to delete transaction.'
                );
                setIsSubmitting(false);
              }
            })();
          },
        },
      ]
    );
  }, [db, isValidEditId, parsedId, loadedEntry]);

  if (isLoading) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.centerState}>
          <ActivityIndicator size="large" color="#111827" />
        </View>
      </SafeAreaView>
    );
  }

  if (loadError) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.centerState}>
          <Text style={styles.loadErrorText}>{loadError}</Text>
          <Pressable
            onPress={() => router.back()}
            style={styles.saveButton}
            accessibilityRole="button"
          >
            <Text style={styles.saveButtonText}>Go Back</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.header}>
          <Pressable
            onPress={() => router.back()}
            style={styles.backButton}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Text style={styles.backButtonText}>Back</Text>
          </Pressable>
          <Text style={styles.headerTitle}>
            {isEditing
              ? 'Edit Transaction'
              : isRepeatMode
                ? 'Repeat Transaction'
                : 'Add Transaction'}
          </Text>
          <View style={styles.headerSpacer} />
        </View>

        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.toggleRow}>
            <Pressable
              onPress={() => handleTypeChange('expense')}
              style={[
                styles.toggleButton,
                type === 'expense' && styles.toggleExpenseActive,
              ]}
              accessibilityRole="button"
            >
              <Text
                style={[
                  styles.toggleText,
                  type === 'expense' && styles.toggleTextActive,
                ]}
              >
                Expense
              </Text>
            </Pressable>
            <Pressable
              onPress={() => handleTypeChange('income')}
              style={[
                styles.toggleButton,
                type === 'income' && styles.toggleIncomeActive,
              ]}
              accessibilityRole="button"
            >
              <Text
                style={[
                  styles.toggleText,
                  type === 'income' && styles.toggleTextActive,
                ]}
              >
                Income
              </Text>
            </Pressable>
          </View>

          <Text style={styles.label}>Amount (₹)</Text>
          <View style={styles.amountInputWrap}>
            <Text style={styles.currencyPrefix}>₹</Text>
            <TextInput
              value={amountText}
              onChangeText={(text) => {
                setAmountText(text);
                if (formError) setFormError(null);
              }}
              placeholder="0.00"
              placeholderTextColor="#9CA3AF"
              keyboardType="decimal-pad"
              style={styles.amountInput}
              editable={!isSubmitting}
              autoFocus={!hasIdParam}
            />
          </View>

          <Text style={styles.label}>Category</Text>
          <View style={styles.chipGrid}>
            {categories.map((cat) => {
              const selected = cat === category;
              return (
                <Pressable
                  key={cat}
                  onPress={() => {
                    setCategory(cat);
                    if (formError) setFormError(null);
                  }}
                  style={[styles.chip, selected && styles.chipSelected]}
                  accessibilityRole="button"
                >
                  <Text
                    style={[
                      styles.chipText,
                      selected && styles.chipTextSelected,
                    ]}
                  >
                    {cat}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={styles.label}>Payment Mode</Text>
          <View style={styles.modeRow}>
            {PAYMENT_MODES.map((mode) => {
              const selected = paymentMode === mode.value;
              return (
                <Pressable
                  key={mode.value}
                  onPress={() => setPaymentMode(mode.value)}
                  style={[styles.modeButton, selected && styles.chipSelected]}
                  accessibilityRole="button"
                >
                  <Text
                    style={[
                      styles.chipText,
                      selected && styles.chipTextSelected,
                    ]}
                  >
                    {mode.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={styles.label}>Date (YYYY-MM-DD)</Text>
          <View style={styles.dateRow}>
            <Pressable
              onPress={() => {
                setDateText(todayIso);
                if (formError) setFormError(null);
              }}
              style={[
                styles.quickDateButton,
                dateText === todayIso && styles.chipSelected,
              ]}
              accessibilityRole="button"
            >
              <Text
                style={[
                  styles.chipText,
                  dateText === todayIso && styles.chipTextSelected,
                ]}
              >
                Today
              </Text>
            </Pressable>
            <Pressable
              onPress={() => {
                setDateText(yesterdayIso);
                if (formError) setFormError(null);
              }}
              style={[
                styles.quickDateButton,
                dateText === yesterdayIso && styles.chipSelected,
              ]}
              accessibilityRole="button"
            >
              <Text
                style={[
                  styles.chipText,
                  dateText === yesterdayIso && styles.chipTextSelected,
                ]}
              >
                Yesterday
              </Text>
            </Pressable>
          </View>
          <TextInput
            value={dateText}
            onChangeText={(text) => {
              setDateText(text);
              if (formError) setFormError(null);
            }}
            placeholder="YYYY-MM-DD"
            placeholderTextColor="#9CA3AF"
            autoCapitalize="none"
            autoCorrect={false}
            style={styles.textInput}
            editable={!isSubmitting}
          />

          <Text style={styles.label}>Note (optional)</Text>
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder="e.g. Lunch with friends"
            placeholderTextColor="#9CA3AF"
            style={styles.textInput}
            editable={!isSubmitting}
          />

          {formError ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{formError}</Text>
            </View>
          ) : null}

          <Pressable
            onPress={handleSave}
            disabled={isSubmitting}
            style={({ pressed }) => [
              styles.saveButton,
              (pressed || isSubmitting) && styles.buttonDisabled,
            ]}
            accessibilityRole="button"
          >
            <Text style={styles.saveButtonText}>
              {isSubmitting
                ? 'Saving...'
                : isEditing
                  ? 'Update Transaction'
                  : 'Save Transaction'}
            </Text>
          </Pressable>

          {isEditing ? (
            <AppButton
              label="Repeat"
              variant="secondary"
              onPress={handleRepeat}
              disabled={isSubmitting}
              accessibilityLabel="Repeat transaction with today's date"
              style={styles.repeatButton}
            />
          ) : null}

          {isEditing ? (
            <Pressable
              onPress={confirmDelete}
              disabled={isSubmitting}
              style={({ pressed }) => [
                styles.deleteButton,
                (pressed || isSubmitting) && styles.buttonDisabled,
              ]}
              accessibilityRole="button"
            >
              <Text style={styles.deleteButtonText}>Delete Transaction</Text>
            </Pressable>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#F5F6F8',
  },
  flex: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#E5E7EB',
    backgroundColor: '#FFFFFF',
  },
  backButton: {
    minWidth: 64,
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  backButtonText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#111827',
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#111827',
  },
  headerSpacer: {
    minWidth: 64,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 40,
  },
  toggleRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 16,
  },
  toggleButton: {
    flex: 1,
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  toggleExpenseActive: {
    backgroundColor: '#DC2626',
    borderColor: '#DC2626',
  },
  toggleIncomeActive: {
    backgroundColor: '#16A34A',
    borderColor: '#16A34A',
  },
  toggleText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#374151',
  },
  toggleTextActive: {
    color: '#FFFFFF',
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: '#374151',
    marginTop: 14,
    marginBottom: 8,
  },
  amountInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 12,
    paddingHorizontal: 14,
    minHeight: 56,
  },
  currencyPrefix: {
    fontSize: 22,
    fontWeight: '600',
    color: '#6B7280',
    marginRight: 8,
  },
  amountInput: {
    flex: 1,
    fontSize: 24,
    fontWeight: '700',
    color: '#111827',
    fontVariant: ['tabular-nums'],
    paddingVertical: 10,
  },
  chipGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipSelected: {
    backgroundColor: '#111827',
    borderColor: '#111827',
  },
  chipText: {
    fontSize: 14,
    fontWeight: '500',
    color: '#374151',
  },
  chipTextSelected: {
    color: '#FFFFFF',
  },
  modeRow: {
    flexDirection: 'row',
    gap: 8,
  },
  modeButton: {
    flex: 1,
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 8,
  },
  quickDateButton: {
    flex: 1,
    minHeight: 44,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  textInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 48,
    fontSize: 15,
    color: '#111827',
  },
  errorBox: {
    marginTop: 16,
    padding: 12,
    borderRadius: 10,
    backgroundColor: '#FEE2E2',
    borderWidth: 1,
    borderColor: '#FCA5A5',
  },
  errorText: {
    fontSize: 14,
    fontWeight: '500',
    color: '#991B1B',
  },
  saveButton: {
    marginTop: 20,
    minHeight: 50,
    borderRadius: 12,
    backgroundColor: '#111827',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  saveButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  repeatButton: {
    marginTop: 12,
  },
  deleteButton: {
    marginTop: 12,
    minHeight: 50,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#DC2626',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  deleteButtonText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#DC2626',
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  loadErrorText: {
    fontSize: 15,
    color: '#DC2626',
    textAlign: 'center',
    marginBottom: 16,
  },
});
