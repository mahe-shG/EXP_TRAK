import {
  Pressable,
  StyleSheet,
  Text,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useAppTheme } from '../constants/theme';

export type ChipTone = 'accent' | 'warning' | 'danger' | 'info';

export interface ChipProps {
  label: string;
  selected?: boolean;
  onPress: () => void;
  tone?: ChipTone;
  style?: StyleProp<ViewStyle>;
}

const HIT_SLOP = { top: 4, bottom: 4, left: 4, right: 4 };

export function Chip({
  label,
  selected = false,
  onPress,
  tone = 'accent',
  style,
}: ChipProps) {
  const theme = useAppTheme();

  const activeBg =
    tone === 'warning'
      ? theme.colors.warning
      : tone === 'danger'
        ? theme.colors.danger
        : tone === 'info'
          ? theme.colors.info
          : theme.colors.accent;

  return (
    <Pressable
      onPress={onPress}
      hitSlop={HIT_SLOP}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={({ pressed }) => [
        styles.chip,
        {
          backgroundColor: selected ? activeBg : theme.colors.surfaceElevated,
          borderColor: selected ? activeBg : theme.colors.border,
          borderRadius: theme.radii.pill,
          paddingHorizontal: theme.spacing.md,
          opacity: pressed ? 0.8 : 1,
        },
        style,
      ]}
    >
      <Text
        style={[
          theme.typography.badge,
          { color: selected ? '#FFFFFF' : theme.colors.textPrimary },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    minHeight: 40,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
