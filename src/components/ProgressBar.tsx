import {
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { radii } from '../constants/theme';
import { useTheme } from './ThemeProvider';

export interface ProgressBarProps {
  /** Completion ratio, e.g. `spent / limit`. Values are clamped for the fill; >= 1 turns danger. */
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

  const safeRatio = Number.isFinite(ratio) ? ratio : 0;
  const clampedRatio = Math.min(1, Math.max(0, safeRatio));

  const fillColor =
    safeRatio >= 1
      ? theme.colors.danger
      : safeRatio >= 0.8
        ? theme.colors.warning
        : theme.colors.accent;

  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(clampedRatio * 100) }}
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
      <View
        style={[
          styles.fill,
          {
            width: `${clampedRatio * 100}%`,
            height,
            borderRadius: radii.pill,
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
