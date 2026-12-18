import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { radii } from '../constants/theme';
import { useTheme } from './ThemeProvider';

export type AppButtonVariant = 'primary' | 'secondary' | 'destructive' | 'ghost';

export interface AppButtonProps {
  label: string;
  onPress: () => void;
  variant?: AppButtonVariant;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}

export function AppButton({
  label,
  onPress,
  variant = 'primary',
  loading = false,
  disabled = false,
  style,
  accessibilityLabel,
}: AppButtonProps) {
  const { theme } = useTheme();
  const isDisabled = disabled || loading;

  const backgroundColor =
    variant === 'primary'
      ? theme.colors.accent
      : variant === 'destructive'
        ? theme.colors.danger
        : variant === 'secondary'
          ? theme.colors.surfaceElevated
          : 'transparent';

  const borderColor =
    variant === 'secondary'
      ? theme.colors.border
      : variant === 'destructive' || variant === 'primary'
        ? backgroundColor
        : 'transparent';

  const textColor =
    variant === 'primary' || variant === 'destructive'
      ? theme.colors.onAccent
      : variant === 'ghost'
        ? theme.colors.accent
        : theme.colors.textPrimary;

  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      style={({ pressed }) => [
        styles.button,
        theme.typography.body,
        {
          backgroundColor,
          borderColor,
          borderWidth: 1,
          borderRadius: radii.control,
          opacity: isDisabled ? 0.5 : pressed ? 0.85 : 1,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={textColor} />
      ) : (
        <Text style={[styles.label, { color: textColor }]}>{label}</Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 48,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontSize: 15,
    fontWeight: '600',
  },
});
