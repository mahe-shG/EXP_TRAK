import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  AppButton,
  Chip,
  ScreenContainer,
  useTheme,
} from '../src/components';
import { layout, radii, spacing, typography } from '../src/constants/theme';
import {
  createLend,
  listPeople,
  type LendDirection,
  type Person,
} from '../src/db/lends';
import { safeRefreshReminders } from '../src/services/notifications';
import {
  addDaysISO,
  isOverdue,
  parseISOStrict,
  todayISO,
  yesterdayISO,
} from '../src/utils/dates';
import { toPaise } from '../src/utils/money';

export default function AddLendScreen() {
  const db = useSQLiteContext();
  const { theme } = useTheme();
  const params = useLocalSearchParams<{
    personName?: string | string[];
    direction?: string | string[];
  }>();

  const initialPersonName = Array.isArray(params.personName)
    ? params.personName[0] ?? ''
    : params.personName ?? '';
  const initialDirectionRaw = Array.isArray(params.direction)
    ? params.direction[0]
    : params.direction;
  const initialDirection: LendDirection =
    initialDirectionRaw === 'borrowed' ? 'borrowed' : 'lent';

  const today = useMemo(todayISO, []);
  const yesterday = useMemo(yesterdayISO, []);

  const [direction, setDirection] = useState<LendDirection>(initialDirection);
  const [amountText, setAmountText] = useState('');
  const [personName, setPersonName] = useState(initialPersonName);
  const [people, setPeople] = useState<Person[]>([]);
  const [dateText, setDateText] = useState(today);
  const [dueDateText, setDueDateText] = useState('');
  const [note, setNote] = useState('');

  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    let active = true;
    listPeople(db)
      .then((rows) => {
        if (active) setPeople(rows);
      })
      .catch(() => {
        // Non-fatal: user can still type a name manually.
      });
    return () => {
      active = false;
    };
  }, [db]);

  const normalizedQuery = personName.trim().replace(/\s+/g, ' ').toLowerCase();

  const matchedExisting = useMemo(() => {
    if (!normalizedQuery) return null;
    return people.find((p) => p.name.toLowerCase() === normalizedQuery) ?? null;
  }, [people, normalizedQuery]);

  const suggestions = useMemo(() => {
    if (!people.length) return [];
    if (!normalizedQuery) return people.slice(0, 6);
    return people
      .filter((p) => p.name.toLowerCase().includes(normalizedQuery))
      .slice(0, 6);
  }, [people, normalizedQuery]);

  const trimmedDue = dueDateText.trim();
  const dueIsValid = !trimmedDue || parseISOStrict(trimmedDue) !== null;
  const dueIsAlreadyOverdue =
    Boolean(trimmedDue) && dueIsValid && isOverdue(trimmedDue);

  const handleSave = useCallback(async () => {
    setError(null);

    const cleanedAmount = amountText.replace(/,/g, '').trim();
    if (!cleanedAmount) {
      setError('Enter an amount.');
      return;
    }
    if (!/^\d+(\.\d{1,2})?$/.test(cleanedAmount)) {
      setError('Enter a valid amount in rupees (up to 2 decimal places).');
      return;
    }
    const amountPaise = toPaise(Number(cleanedAmount));
    if (amountPaise <= 0) {
      setError('Amount must be greater than zero.');
      return;
    }

    const cleanedPerson = personName.trim().replace(/\s+/g, ' ');
    if (!cleanedPerson) {
      setError('Enter a person name.');
      return;
    }

    const trimmedDate = dateText.trim();
    if (parseISOStrict(trimmedDate) === null) {
      setError('Enter a valid date in YYYY-MM-DD format.');
      return;
    }

    if (trimmedDue && parseISOStrict(trimmedDue) === null) {
      setError('Enter a valid due date in YYYY-MM-DD format.');
      return;
    }

    try {
      setIsSaving(true);
      await createLend(db, {
        personName: cleanedPerson,
        direction,
        amount: amountPaise,
        date: trimmedDate,
        dueDate: trimmedDue || null,
        note: note.trim() || null,
      });
      safeRefreshReminders(db);
      Keyboard.dismiss();
      router.back();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to save entry.'
      );
      setIsSaving(false);
    }
  }, [amountText, personName, dateText, trimmedDue, direction, note, db]);

  const inputStyle = [
    styles.textInput,
    typography.body,
    {
      backgroundColor: theme.colors.surface,
      borderColor: theme.colors.border,
      color: theme.colors.textPrimary,
    },
  ];

  const isLent = direction === 'lent';

  return (
    <ScreenContainer
      scrollable
      keyboardAware
      edges={['bottom', 'left', 'right']}
      contentContainerStyle={styles.scrollContent}
    >
      <View style={styles.toggleRow}>
        <Pressable
          onPress={() => setDirection('lent')}
          accessibilityRole="button"
          accessibilityState={{ selected: isLent }}
          style={[
            styles.toggleButton,
            {
              backgroundColor: isLent
                ? theme.colors.primaryCta
                : theme.colors.surface,
              borderColor: isLent
                ? theme.colors.primaryCta
                : theme.colors.border,
            },
          ]}
        >
          <Text
            style={[
              typography.body,
              styles.toggleTitle,
              {
                color: isLent
                  ? theme.colors.onAccent
                  : theme.colors.textPrimary,
              },
            ]}
          >
            Lent
          </Text>
          <Text
            style={[
              typography.badge,
              {
                color: isLent
                  ? theme.colors.onAccent
                  : theme.colors.textSecondary,
              },
            ]}
          >
            I gave money
          </Text>
        </Pressable>

        <Pressable
          onPress={() => setDirection('borrowed')}
          accessibilityRole="button"
          accessibilityState={{ selected: !isLent }}
          style={[
            styles.toggleButton,
            {
              backgroundColor: !isLent
                ? theme.colors.surfaceElevated
                : theme.colors.surface,
              borderColor: !isLent
                ? theme.colors.textPrimary
                : theme.colors.border,
            },
          ]}
        >
          <Text
            style={[
              typography.body,
              styles.toggleTitle,
              {
                color: !isLent
                  ? theme.colors.textPrimary
                  : theme.colors.textPrimary,
              },
            ]}
          >
            Borrowed
          </Text>
          <Text
            style={[
              typography.badge,
              {
                color: !isLent
                  ? theme.colors.textSecondary
                  : theme.colors.textSecondary,
              },
            ]}
          >
            I took money
          </Text>
        </Pressable>
      </View>

      <View style={styles.heroAmountBlock}>
        <Text
          style={[
            typography.sectionLabel,
            { color: theme.colors.textSecondary },
          ]}
        >
          AMOUNT
        </Text>
        <View style={styles.amountWrap}>
          <Text
            style={[
              styles.heroCurrency,
              { color: theme.colors.textMuted },
            ]}
          >
            ₹
          </Text>
          <TextInput
            value={amountText}
            onChangeText={(text) => {
              setAmountText(text);
              if (error) setError(null);
            }}
            placeholder="0"
            placeholderTextColor={theme.colors.textMuted}
            keyboardType="decimal-pad"
            editable={!isSaving}
            style={[
              typography.numeric,
              styles.amountInput,
              {
                color: theme.colors.textPrimary,
                fontFamily: theme.fonts.bold,
              },
            ]}
          />
        </View>
      </View>

      <Text style={[typography.meta, styles.label, { color: theme.colors.textSecondary }]}>
        Person
      </Text>
      <TextInput
        value={personName}
        onChangeText={(text) => {
          setPersonName(text);
          if (error) setError(null);
        }}
        placeholder="Name"
        placeholderTextColor={theme.colors.textSecondary}
        editable={!isSaving}
        style={inputStyle}
      />
      {matchedExisting && matchedExisting.name !== personName.trim() ? (
        <Text style={[typography.badge, styles.hint, { color: theme.colors.info }]}>
          Will link to existing {matchedExisting.name}
        </Text>
      ) : null}
      {suggestions.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.chipRow}
        >
          {suggestions.map((p) => (
            <Chip
              key={p.id}
              label={p.name}
              active={matchedExisting?.id === p.id}
              onPress={() => {
                setPersonName(p.name);
                if (error) setError(null);
              }}
            />
          ))}
        </ScrollView>
      ) : null}

      <Text style={[typography.meta, styles.label, { color: theme.colors.textSecondary }]}>
        Date (YYYY-MM-DD)
      </Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.chipRow}
      >
        <Chip
          label="Today"
          active={dateText === today}
          onPress={() => {
            setDateText(today);
            if (error) setError(null);
          }}
        />
        <Chip
          label="Yesterday"
          active={dateText === yesterday}
          onPress={() => {
            setDateText(yesterday);
            if (error) setError(null);
          }}
        />
      </ScrollView>
      <TextInput
        value={dateText}
        onChangeText={(text) => {
          setDateText(text);
          if (error) setError(null);
        }}
        placeholder="YYYY-MM-DD"
        placeholderTextColor={theme.colors.textSecondary}
        autoCapitalize="none"
        autoCorrect={false}
        editable={!isSaving}
        style={inputStyle}
      />

      <Text style={[typography.meta, styles.label, { color: theme.colors.textSecondary }]}>
        Due Date (optional)
      </Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.chipRow}
      >
        {[7, 15, 30].map((days) => {
          const target = addDaysISO(days);
          return (
            <Chip
              key={days}
              label={`+${days}d`}
              active={dueDateText === target}
              onPress={() => {
                setDueDateText(target);
                if (error) setError(null);
              }}
            />
          );
        })}
        {dueDateText ? (
          <Chip
            label="Clear"
            onPress={() => {
              setDueDateText('');
              if (error) setError(null);
            }}
          />
        ) : null}
      </ScrollView>
      <TextInput
        value={dueDateText}
        onChangeText={(text) => {
          setDueDateText(text);
          if (error) setError(null);
        }}
        placeholder="YYYY-MM-DD"
        placeholderTextColor={theme.colors.textSecondary}
        autoCapitalize="none"
        autoCorrect={false}
        editable={!isSaving}
        style={inputStyle}
      />
      {dueIsAlreadyOverdue ? (
        <Text style={[typography.badge, styles.hint, { color: theme.colors.warning }]}>
          This date is already overdue
        </Text>
      ) : null}

      <Text style={[typography.meta, styles.label, { color: theme.colors.textSecondary }]}>
        Note (optional)
      </Text>
      <TextInput
        value={note}
        onChangeText={setNote}
        placeholder="Note"
        placeholderTextColor={theme.colors.textSecondary}
        editable={!isSaving}
        style={inputStyle}
      />

      {error ? (
        <View
          style={[
            styles.errorBox,
            { borderColor: theme.colors.danger },
          ]}
        >
          <Text style={[typography.meta, { color: theme.colors.danger }]}>
            {error}
          </Text>
        </View>
      ) : null}

      <AppButton
        label="Save"
        onPress={handleSave}
        loading={isSaving}
        disabled={isSaving}
        style={styles.saveButton}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingTop: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  toggleRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  toggleButton: {
    flex: 1,
    minHeight: 56,
    borderRadius: radii.control,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  toggleTitle: {
    fontWeight: '700',
  },
  label: {
    marginTop: spacing.md,
    marginBottom: spacing.xs,
    fontWeight: '600',
  },
  heroAmountBlock: {
    alignItems: 'center',
    paddingVertical: spacing.lg,
    gap: spacing.xs,
  },
  amountWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 68,
    paddingHorizontal: spacing.md,
  },
  heroCurrency: {
    fontSize: 30,
    lineHeight: 38,
    marginRight: 6,
    fontWeight: '600',
  },
  amountInput: {
    fontSize: 44,
    lineHeight: 52,
    letterSpacing: -1.5,
    minWidth: 110,
    textAlign: 'center',
    paddingVertical: spacing.xs,
  },
  textInput: {
    minHeight: layout.minTouchTarget,
    borderWidth: 1,
    borderRadius: radii.control,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  chipRow: {
    gap: spacing.sm,
    paddingVertical: spacing.sm,
  },
  hint: {
    marginTop: spacing.xs,
  },
  errorBox: {
    marginTop: spacing.md,
    padding: spacing.md,
    borderRadius: radii.control,
    borderWidth: 1,
  },
  saveButton: {
    marginTop: spacing.xl,
  },
});
