import * as Haptics from 'expo-haptics';
import type { ReactNode } from 'react';
import {
  Platform,
  Pressable,
  type Insets,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { useAppTheme } from './ThemeProvider';

export type HapticKind = 'none' | 'light' | 'selection';

export interface AnimatedPressableProps {
  children: ReactNode;
  onPress?: () => void;
  onLongPress?: () => void;
  disabled?: boolean;
  /** Target press scale (never 0). Defaults to `theme.motion.pressScaleButton`. */
  pressScale?: number;
  haptic?: HapticKind;
  hitSlop?: number | Insets;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  accessibilityState?: {
    disabled?: boolean;
    selected?: boolean;
    checked?: boolean | 'mixed';
    busy?: boolean;
    expanded?: boolean;
  };
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
}

const DEFAULT_RETENTION = { top: 14, bottom: 14, left: 14, right: 14 };

function triggerHaptic(kind: HapticKind): void {
  if (kind === 'none' || Platform.OS === 'web') {
    return;
  }
  if (kind === 'selection') {
    void Haptics.selectionAsync().catch(() => {
      // Ignore on devices without haptics.
    });
    return;
  }
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {
    // Ignore on devices without haptics.
  });
}

/**
 * Outer `Pressable` + inner `Animated.View` (avoids animating Pressable directly).
 * Respects OS reduced-motion by falling back to subtle opacity.
 */
export function AnimatedPressable({
  children,
  onPress,
  onLongPress,
  disabled = false,
  pressScale,
  haptic = 'none',
  hitSlop,
  accessibilityLabel,
  accessibilityHint,
  accessibilityState,
  style,
  contentStyle,
}: AnimatedPressableProps) {
  const { theme } = useAppTheme();
  const reducedMotion = useReducedMotion();
  const scale = useSharedValue(1);
  const opacity = useSharedValue(1);

  const targetScale = pressScale ?? theme.motion.pressScaleButton;

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
    opacity: opacity.value,
  }));

  const handlePressIn = () => {
    if (disabled) return;
    if (reducedMotion) {
      opacity.set(0.75);
      return;
    }
    scale.set(withSpring(targetScale, theme.motion.springPress));
    opacity.set(0.92);
  };

  const handlePressOut = () => {
    if (reducedMotion) {
      opacity.set(1);
      return;
    }
    scale.set(withSpring(1, theme.motion.springPress));
    opacity.set(1);
  };

  const handlePress = () => {
    if (disabled) return;
    triggerHaptic(haptic);
    onPress?.();
  };

  return (
    <Pressable
      onPress={onPress ? handlePress : undefined}
      onLongPress={onLongPress}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      disabled={disabled}
      hitSlop={hitSlop}
      pressRetentionOffset={DEFAULT_RETENTION}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={accessibilityState ?? { disabled }}
      style={style}
    >
      <Animated.View style={[contentStyle, animatedStyle]}>
        {children}
      </Animated.View>
    </Pressable>
  );
}
