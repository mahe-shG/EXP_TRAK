import {
  Pressable,
  StyleSheet,
  Text,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { radii, spacing, typography } from '../constants/theme';
import { useTheme } from './ThemeProvider';

export interface ChipProps {
  label: string;
  active?: boolean;
  onPress: () => void;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** 40dp tall pill + 4dp vertical hitSlop = 48dp effective touch target. */
const HIT_SLOP = { top: 4, bottom: 4 };

export function Chip({
  label,
  active = false,
  onPress,
  disabled = false,
  style,
}: ChipProps) {
  const { theme } = useTheme();

  const backgroundColor = active
    ? theme.colors.accent
    : theme.colors.surface;
  const borderColor = active ? theme.colors.accent : theme.colors.border;
  const textColor = active ? theme.colors.onAccent : theme.colors.textPrimary;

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
          opacity: disabled ? 0.5 : pressed ? 0.8 : 1,
        },
        style,
      ]}
    >
      <Text style={[typography.badge, styles.label, { color: textColor }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    minHeight: 40,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
  },
});
