import { useEffect } from 'react';
import {
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { motion, radii } from '../constants/theme';
import { useTheme } from './ThemeProvider';

export interface ProgressBarProps {
  /** Completion ratio, e.g. `spent / limit`. Clamped visually; >= 0.8 turns amber, >= 1 turns coral. */
  ratio: number;
  height?: number;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}

export function ProgressBar({
  ratio,
  height = 8,
  style,
  accessibilityLabel,
}: ProgressBarProps) {
  const { theme } = useTheme();
  const reducedMotion = useReducedMotion();

  const safeRatio = Number.isFinite(ratio) ? ratio : 0;
  const clampedPercent = Math.min(1, Math.max(0, safeRatio)) * 100;

  const progressWidth = useSharedValue(reducedMotion ? clampedPercent : 0);

  useEffect(() => {
    if (reducedMotion) {
      progressWidth.value = clampedPercent;
      return;
    }
    progressWidth.value = withTiming(clampedPercent, {
      duration: motion.durationSlow,
      easing: Easing.out(Easing.cubic),
    });
  }, [clampedPercent, progressWidth, reducedMotion]);

  const fillColor =
    safeRatio >= 1
      ? theme.colors.danger
      : safeRatio >= 0.8
        ? theme.colors.warning
        : theme.colors.income;

  const fillStyle = useAnimatedStyle(() => ({
    width: `${progressWidth.value}%`,
  }));

  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(clampedPercent) }}
      style={[
        styles.track,
        {
          height,
          borderRadius: radii.pill,
          backgroundColor: theme.colors.surfaceElevated,
        },
        style,
      ]}
    >
      <Animated.View
        style={[
          styles.fill,
          {
            height,
            borderRadius: radii.pill,
            backgroundColor: fillColor,
          },
          fillStyle,
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    width: '100%',
    overflow: 'hidden',
  },
  fill: {
    position: 'absolute',
    left: 0,
    top: 0,
    minWidth: 0,
  },
});
