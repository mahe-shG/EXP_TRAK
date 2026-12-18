import type { ReactNode } from 'react';
import {
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { layout, radii, spacing } from '../constants/theme';
import { useTheme } from './ThemeProvider';

export interface CardProps {
  children: ReactNode;
  /** Makes the whole card pressable (min 48dp hit target, pressed feedback). */
  onPress?: () => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

export function Card({
  children,
  onPress,
  accessibilityLabel,
  style,
}: CardProps) {
  const { theme } = useTheme();

  const surfaceStyle = [
    styles.card,
    {
      backgroundColor: theme.colors.surface,
      borderColor: theme.colors.border,
      borderRadius: radii.card,
      padding: spacing.lg,
    },
    style,
  ];

  if (!onPress) {
    return <View style={surfaceStyle}>{children}</View>;
  }

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [surfaceStyle, pressed && styles.pressed]}
    >
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    minHeight: layout.minTouchTarget,
  },
  pressed: {
    opacity: 0.85,
  },
});
