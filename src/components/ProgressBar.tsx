import {
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useAppTheme } from '../constants/theme';

export interface ProgressBarProps {
  /** Ratio from 0 to 1+ (e.g. spent / limit), or pass value/max instead. */
  progress?: number;
  value?: number;
  max?: number;
  height?: number;
  style?: StyleProp<ViewStyle>;
}

export function ProgressBar({
  progress,
  value,
  max,
  height = 8,
  style,
}: ProgressBarProps) {
  const theme = useAppTheme();

  let ratio = 0;
  if (typeof progress === 'number' && Number.isFinite(progress)) {
    ratio = Math.max(0, progress);
  } else if (
    typeof value === 'number' &&
    typeof max === 'number' &&
    max > 0 &&
    Number.isFinite(value) &&
    Number.isFinite(max)
  ) {
    ratio = Math.max(0, value / max);
  }

  const clampedPercent = Math.min(100, ratio * 100);
  const fillColor =
    ratio >= 1
      ? theme.colors.danger
      : ratio >= 0.8
        ? theme.colors.warning
        : theme.colors.accent;

  return (
    <View
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(clampedPercent) }}
      style={[
        styles.track,
        {
          height,
          borderRadius: theme.radii.pill,
          backgroundColor: theme.colors.surfaceElevated,
        },
        style,
      ]}
    >
      <View
        style={[
          styles.fill,
          {
            width: `${clampedPercent}%`,
            height,
            borderRadius: theme.radii.pill,
            backgroundColor: fillColor,
          },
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
    minWidth: 0,
  },
});
