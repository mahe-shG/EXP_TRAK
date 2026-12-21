import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { layout, radii, spacing } from '../constants/theme';
import { AnimatedPressable } from './AnimatedPressable';
import { GlassCard } from './GlassCard';
import { useTheme } from './ThemeProvider';

export interface CardProps {
  children: ReactNode;
  onPress?: () => void;
  /** Enable live BlurView on Android/iOS (keep `false` inside dense scrolling lists). */
  blur?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

export function Card({
  children,
  onPress,
  blur = false,
  accessibilityLabel,
  style,
}: CardProps) {
  const { theme } = useTheme();

  const inner = (
    <GlassCard
      blur={blur}
      radius={radii.card}
      padding={spacing.lg}
      style={[styles.card, { borderColor: theme.colors.border }, style]}
    >
      {children}
    </GlassCard>
  );

  if (!onPress) {
    return inner;
  }

  return (
    <AnimatedPressable
      onPress={onPress}
      pressScale={theme.motion.pressScaleCard}
      haptic="none"
      accessibilityLabel={accessibilityLabel}
    >
      <View>{inner}</View>
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  card: {
    minHeight: layout.minTouchTarget,
  },
});
