import type { ReactNode } from 'react';
import {
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { layout, motion, radii, spacing } from '../constants/theme';
import { useTheme } from './ThemeProvider';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export interface CardProps {
  children: ReactNode;
  /** Makes the whole card pressable (min 48dp hit target, subtle spring press scale). */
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
  const reducedMotion = useReducedMotion();
  const scale = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const surfaceStyle = [
    styles.card,
    {
      backgroundColor: theme.colors.surface,
      borderColor: theme.colors.borderHairline,
      borderRadius: radii.card,
      padding: spacing.lg,
    },
    style,
  ];

  if (!onPress) {
    return <View style={surfaceStyle}>{children}</View>;
  }

  return (
    <AnimatedPressable
      onPress={onPress}
      onPressIn={() => {
        if (!reducedMotion) {
          scale.value = withSpring(motion.pressScaleCard, motion.springPress);
        }
      }}
      onPressOut={() => {
        if (!reducedMotion) {
          scale.value = withSpring(1, motion.springPress);
        }
      }}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={[surfaceStyle, animatedStyle]}
    >
      {children}
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    minHeight: layout.minTouchTarget,
  },
});
