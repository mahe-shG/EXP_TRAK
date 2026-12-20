import { LinearGradient } from 'expo-linear-gradient';
import { useEffect } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { motion, radii } from '../constants/theme';
import { useAppTheme } from './ThemeProvider';

export interface ProgressBarProps {
  ratio: number;
  height?: number;
  /** Force gradient tone override (e.g. `'income'` for repayment bars). */
  tone?: 'auto' | 'income' | 'warning' | 'expense';
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}

export function ProgressBar({
  ratio,
  height = 6,
  tone = 'auto',
  style,
  accessibilityLabel,
}: ProgressBarProps) {
  const { theme } = useAppTheme();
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

  const gradientColors =
    tone === 'income'
      ? theme.gradients.income
      : tone === 'warning'
        ? theme.gradients.warning
        : tone === 'expense'
          ? theme.gradients.expense
          : safeRatio >= 1
            ? theme.gradients.expense
            : safeRatio >= 0.8
              ? theme.gradients.warning
              : theme.gradients.income;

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
          styles.fillWrap,
          { height, borderRadius: radii.pill },
          fillStyle,
        ]}
      >
        <LinearGradient
          colors={gradientColors}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    width: '100%',
    overflow: 'hidden',
  },
  fillWrap: {
    position: 'absolute',
    left: 0,
    top: 0,
    overflow: 'hidden',
  },
});
