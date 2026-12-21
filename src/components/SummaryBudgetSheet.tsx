import {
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
import { EXPENSE_CATEGORIES } from '../constants/categories';
import { AppButton } from './AppButton';
import { Chip } from './Chip';
import { useAppTheme } from './ThemeProvider';

export interface SummaryBudgetSheetProps {
  visible: boolean;
  editCategory: string | null;
  categoryDraft: string;
  limitText: string;
  formError: string | null;
  submitAction: 'save' | 'delete' | null;
  onChangeCategory: (category: string) => void;
  onChangeLimit: (text: string) => void;
  onClose: () => void;
  onSave: () => void;
  onDelete: () => void;
}

/**
 * Bottom-sheet modal for creating, updating, or removing a monthly category budget.
 */
export function SummaryBudgetSheet({
  visible,
  editCategory,
  categoryDraft,
  limitText,
  formError,
  submitAction,
  onChangeCategory,
  onChangeLimit,
  onClose,
  onSave,
  onDelete,
}: SummaryBudgetSheetProps) {
  const { theme } = useAppTheme();
  const insets = useSafeAreaInsets();
  const isBusy = submitAction !== null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={styles.modalOverlay}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <Pressable
          style={[styles.modalBackdrop, { backgroundColor: theme.colors.scrim }]}
          onPress={onClose}
          accessibilityLabel="Close budget sheet"
        />
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: theme.colors.surfaceSolid,
              borderColor: theme.colors.borderSpecular,
              paddingBottom: Math.max(insets.bottom, theme.spacing.xl),
            },
          ]}
        >
          <View
            style={[
              styles.sheetHandle,
              { backgroundColor: theme.colors.borderSpecular },
            ]}
          />
          <ScrollView
            style={styles.sheetScroll}
            contentContainerStyle={styles.sheetContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <Text
              style={[
                theme.typography.title,
                { color: theme.colors.textPrimary },
              ]}
            >
              {editCategory ? `${editCategory} budget` : 'Set budget'}
            </Text>

            {editCategory === null ? (
              <View style={styles.sheetChipRow}>
                {EXPENSE_CATEGORIES.map((category) => (
                  <Chip
                    key={category}
                    label={category}
                    active={categoryDraft === category}
                    onPress={() => onChangeCategory(category)}
                    disabled={isBusy}
                  />
                ))}
              </View>
            ) : null}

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
                  theme.typography.title,
                  styles.amountCurrency,
                  { color: theme.colors.textSecondary },
                ]}
              >
                ₹
              </Text>
              <TextInput
                value={limitText}
                onChangeText={onChangeLimit}
                placeholder="0"
                placeholderTextColor={theme.colors.textMuted}
                keyboardType="decimal-pad"
                autoFocus={editCategory !== null}
                editable={!isBusy}
                accessibilityLabel="Monthly limit in rupees"
                style={[
                  theme.typography.title,
                  theme.typography.numeric,
                  styles.amountInput,
                  { color: theme.colors.textPrimary },
                ]}
              />
            </View>

            {formError ? (
              <Text
                style={[
                  theme.typography.meta,
                  { color: theme.colors.danger },
                ]}
              >
                {formError}
              </Text>
            ) : null}

            <View style={styles.sheetActions}>
              <AppButton
                label="Cancel"
                variant="secondary"
                onPress={onClose}
                disabled={isBusy}
                style={styles.flex1}
              />
              <AppButton
                label="Save"
                onPress={onSave}
                loading={submitAction === 'save'}
                disabled={isBusy}
                style={styles.flex1}
              />
            </View>

            {editCategory !== null ? (
              <AppButton
                label="Remove"
                variant="destructive"
                onPress={onDelete}
                loading={submitAction === 'delete'}
                disabled={isBusy}
              />
            ) : null}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex1: {
    flex: 1,
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalBackdrop: {
    flex: 1,
  },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 8,
    maxHeight: '85%',
  },
  sheetScroll: {
    flexShrink: 1,
  },
  sheetContent: {
    gap: 12,
    paddingBottom: 8,
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    marginBottom: 4,
  },
  sheetChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  amountWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 54,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
  },
  amountCurrency: {
    marginRight: 8,
  },
  amountInput: {
    flex: 1,
    paddingVertical: 8,
  },
  sheetActions: {
    flexDirection: 'row',
    gap: 8,
  },
});
