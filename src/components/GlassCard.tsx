import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import {
  Platform,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useBlurTarget } from '../context/BlurTargetContext';
import { useAppTheme } from './ThemeProvider';

/** Strictly clamps BlurView intensity to 1..100 so Android never hits nativePtr null (<= 0). */
export function clampBlurIntensity(raw: number | undefined, fallback = 26): number {
  const value = typeof raw === 'number' && Number.isFinite(raw) ? raw : fallback;
  return Math.max(1, Math.min(100, Math.round(value)));
}

export interface GlassCardProps {
  children: ReactNode;
  /**
   * Enable live native `BlurView` when a dedicated sibling `BlurTargetContext`
   * is mounted and ready. Keep `false` for dense scrolling rows.
   */
  blur?: boolean;
  /** Optional override for elevated glass surface tint. */
  elevated?: boolean;
  /** Render crisp top-left specular catch-light gradient. */
  sheen?: boolean;
  /** Corner radius override (defaults to `theme.radii.card`). */
  radius?: number;
  /** Inner padding override (defaults to `theme.spacing.lg`). */
  padding?: number;
  /** Custom blur intensity override (clamped safely to 1..100). */
  intensity?: number;
  /** Optional extra monochrome gradient wash (e.g. heroCard tint). */
  tintColors?: readonly [string, string, ...string[]];
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
}

export function GlassCard({
  children,
  blur = false,
  elevated = false,
  sheen = true,
  radius,
  padding,
  intensity,
  tintColors,
  style,
  contentStyle,
}: GlassCardProps) {
  const { theme, isDark } = useAppTheme();
  const blurCtx = useBlurTarget();

  const resolvedRadius = radius ?? theme.radii.card;
  const resolvedPadding = padding ?? theme.spacing.lg;
  const safeIntensity = clampBlurIntensity(
    intensity ?? theme.colors.glassIntensity,
    theme.colors.glassIntensity
  );

  const hasAndroidTarget =
    blurCtx !== null && blurCtx.isReady && blurCtx.targetRef.current !== null;
  const canLiveBlur =
    blur &&
    Platform.OS !== 'web' &&
    (Platform.OS === 'ios' || hasAndroidTarget);

  const surfaceTint = elevated
    ? theme.colors.surfaceElevated
    : theme.colors.surface;

  return (
    <View
      style={[
        styles.outer,
        {
          borderRadius: resolvedRadius,
          borderColor: theme.colors.border,
          backgroundColor: canLiveBlur ? 'transparent' : surfaceTint,
          shadowColor: '#000000',
          shadowOpacity: isDark ? 0.42 : 0.08,
        },
        style,
      ]}
    >
      {canLiveBlur ? (
        <BlurView
          blurTarget={
            Platform.OS === 'android' && blurCtx ? blurCtx.targetRef : undefined
          }
          blurMethod={
            Platform.OS === 'android' ? 'dimezisBlurViewSdk31Plus' : undefined
          }
          blurReductionFactor={Platform.OS === 'android' ? 4 : undefined}
          intensity={safeIntensity}
          tint={isDark ? 'dark' : 'light'}
          style={StyleSheet.absoluteFill}
        />
      ) : null}

      {canLiveBlur ? (
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: surfaceTint }]}
        />
      ) : null}

      {tintColors ? (
        <LinearGradient
          colors={tintColors}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
        />
      ) : null}

      {sheen ? (
        <LinearGradient
          colors={theme.gradients.specularSheen}
          start={{ x: 0, y: 0 }}
          end={{ x: 0.7, y: 0.55 }}
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
        />
      ) : null}

      {/* Top hairline catch-light edge */}
      <View
        pointerEvents="none"
        style={[
          styles.specularTop,
          {
            backgroundColor: theme.colors.borderSpecular,
            left: resolvedRadius * 0.65,
            right: resolvedRadius * 0.65,
          },
        ]}
      />

      <View style={[{ padding: resolvedPadding }, contentStyle]}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    borderWidth: 1,
    overflow: 'hidden',
    shadowOffset: { width: 0, height: 8 },
    shadowRadius: 18,
  },
  specularTop: {
    position: 'absolute',
    top: 0,
    height: StyleSheet.hairlineWidth,
    opacity: 0.9,
  },
});
