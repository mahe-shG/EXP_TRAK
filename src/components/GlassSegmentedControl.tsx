import * as Haptics from 'expo-haptics';
import { useEffect, useState } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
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

export interface SegmentedOption<T extends string> {
  key: T;
  label: string;
}

export interface GlassSegmentedControlProps<T extends string> {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (next: T) => void;
  style?: StyleProp<ViewStyle>;
}

const TRACK_PADDING = 3;

export function GlassSegmentedControl<T extends string>({
  options,
  value,
  onChange,
  style,
}: GlassSegmentedControlProps<T>) {
  const { theme } = useAppTheme();
  const reducedMotion = useReducedMotion();
  const [trackWidth, setTrackWidth] = useState(0);

  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.key === value)
  );
  const count = Math.max(1, options.length);
  const safeTrackWidth =
    Number.isFinite(trackWidth) && trackWidth > TRACK_PADDING * 2
      ? trackWidth
      : 0;
  const innerWidth = Math.max(0, safeTrackWidth - TRACK_PADDING * 2);
  const pillWidth = innerWidth / count;

  const translateX = useSharedValue(0);

  useEffect(() => {
    const target = selectedIndex * pillWidth;
    if (!Number.isFinite(target) || pillWidth <= 0) {
      return;
    }
    if (reducedMotion) {
      translateX.set(target);
      return;
    }
    translateX.set(withSpring(target, theme.motion.springSnappy));
  }, [selectedIndex, pillWidth, reducedMotion, translateX, theme.motion.springSnappy]);

  const indicatorStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.get() }],
  }));

  const handleLayout = (event: LayoutChangeEvent) => {
    const nextWidth = event.nativeEvent.layout.width;
    if (Number.isFinite(nextWidth) && nextWidth > 0) {
      setTrackWidth(nextWidth);
    }
  };

  const handleSelect = (key: T) => {
    if (key === value) {
      return;
    }
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync().catch(() => {
        // Ignore on devices without haptics.
      });
    }
    onChange(key);
  };

  return (
    <View
      onLayout={handleLayout}
      accessibilityRole="tablist"
      style={[
        styles.track,
        {
          backgroundColor: theme.colors.surface,
          borderColor: theme.colors.border,
          borderRadius: theme.radii.pill,
          padding: TRACK_PADDING,
        },
        style,
      ]}
    >
      {pillWidth > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.indicator,
            {
              width: pillWidth,
              top: TRACK_PADDING,
              bottom: TRACK_PADDING,
              left: TRACK_PADDING,
              borderRadius: theme.radii.pill,
              backgroundColor: theme.colors.primaryCta,
              borderColor: theme.colors.borderSpecular,
            },
            indicatorStyle,
          ]}
        />
      ) : null}

      {options.map((option) => {
        const active = option.key === value;
        return (
          <Pressable
            key={option.key}
            onPress={() => handleSelect(option.key)}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            style={styles.segment}
          >
            <Text
              numberOfLines={1}
              style={[
                theme.typography.badge,
                {
                  color: active
                    ? theme.colors.onAccent
                    : theme.colors.textSecondary,
                  fontFamily: active ? theme.fonts.bold : theme.fonts.medium,
                },
              ]}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    borderWidth: 1,
    position: 'relative',
  },
  indicator: {
    position: 'absolute',
    borderWidth: StyleSheet.hairlineWidth,
  },
  segment: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
  },
});
