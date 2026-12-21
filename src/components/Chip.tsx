import {
  Pressable,
  StyleSheet,
  Text,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { radii, spacing } from '../constants/theme';
import { useTheme } from './ThemeProvider';

export interface ChipProps {
  label: string;
  active?: boolean;
  onPress: () => void;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}

const HIT_SLOP = { top: 5, bottom: 5, left: 2, right: 2 };

export function Chip({
  label,
  active = false,
  onPress,
  disabled = false,
  style,
}: ChipProps) {
  const { theme } = useTheme();

  const backgroundColor = active
    ? theme.colors.primaryCta
    : theme.colors.surface;
  const borderColor = active
    ? theme.colors.primaryCta
    : theme.colors.border;
  const textColor = active
    ? theme.colors.onAccent
    : theme.colors.textSecondary;

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={HIT_SLOP}
      accessibilityRole="button"
      accessibilityState={{ selected: active, disabled }}
      style={({ pressed }) => [
        styles.chip,
        {
          backgroundColor,
          borderColor,
          borderRadius: radii.pill,
          opacity: disabled ? 0.45 : pressed ? 0.78 : 1,
        },
        style,
      ]}
    >
      <Text
        style={[
          theme.typography.badge,
          {
            fontFamily: active ? theme.fonts.semiBold : theme.fonts.medium,
            color: textColor,
          },
        ]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    minHeight: 38,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
