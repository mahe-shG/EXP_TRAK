import { LinearGradient } from 'expo-linear-gradient';
import { useEffect } from 'react';
import { Platform, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useAppTheme } from './ThemeProvider';

/**
 * Pure Black & White ambient shadow backdrop (zero Skia, zero color).
 * Renders soft monochrome light/shadow washes, tilted translucent sheen
 * ribbons, and concentric hairline arcs behind frosted glass chrome.
 */
export function AmbientBackdrop() {
  const { theme } = useAppTheme();
  const { width, height } = useWindowDimensions();
  const reducedMotion = useReducedMotion();

  const orb1X = useSharedValue(0);
  const orb1Y = useSharedValue(0);
  const orb2X = useSharedValue(0);
  const orb2Y = useSharedValue(0);
  const orb3X = useSharedValue(0);
  const orb3Y = useSharedValue(0);
  const ringDrift = useSharedValue(0);
  const ribbonShift = useSharedValue(0);

  useEffect(() => {
    // Keep the ambient backdrop static on Android (and when reducedMotion/web)
    // because Android's live BlurTargetView re-captures and re-blurs the entire
    // backdrop every frame whenever children animate, causing severe scroll jank.
    if (reducedMotion || Platform.OS === 'web' || Platform.OS === 'android') {
      cancelAnimation(orb1X);
      cancelAnimation(orb1Y);
      cancelAnimation(orb2X);
      cancelAnimation(orb2Y);
      cancelAnimation(orb3X);
      cancelAnimation(orb3Y);
      cancelAnimation(ringDrift);
      cancelAnimation(ribbonShift);
      orb1X.set(0);
      orb1Y.set(0);
      orb2X.set(0);
      orb2Y.set(0);
      orb3X.set(0);
      orb3Y.set(0);
      ringDrift.set(0);
      ribbonShift.set(0);
      return;
    }

    const drift = Easing.inOut(Easing.sin);
    orb1X.set(withRepeat(withTiming(34, { duration: 16000, easing: drift }), -1, true));
    orb1Y.set(withRepeat(withTiming(26, { duration: 19000, easing: drift }), -1, true));
    orb2X.set(withRepeat(withTiming(-36, { duration: 18000, easing: drift }), -1, true));
    orb2Y.set(withRepeat(withTiming(30, { duration: 22000, easing: drift }), -1, true));
    orb3X.set(withRepeat(withTiming(38, { duration: 21000, easing: drift }), -1, true));
    orb3Y.set(withRepeat(withTiming(-28, { duration: 24000, easing: drift }), -1, true));
    ringDrift.set(withRepeat(withTiming(1, { duration: 24000, easing: drift }), -1, true));
    ribbonShift.set(withRepeat(withTiming(24, { duration: 20000, easing: drift }), -1, true));

    return () => {
      cancelAnimation(orb1X);
      cancelAnimation(orb1Y);
      cancelAnimation(orb2X);
      cancelAnimation(orb2Y);
      cancelAnimation(orb3X);
      cancelAnimation(orb3Y);
      cancelAnimation(ringDrift);
      cancelAnimation(ribbonShift);
    };
  }, [
    reducedMotion,
    orb1X,
    orb1Y,
    orb2X,
    orb2Y,
    orb3X,
    orb3Y,
    ringDrift,
    ribbonShift,
  ]);

  const orb1Style = useAnimatedStyle(() => ({
    transform: [{ translateX: orb1X.get() }, { translateY: orb1Y.get() }],
  }));

  const orb2Style = useAnimatedStyle(() => ({
    transform: [{ translateX: orb2X.get() }, { translateY: orb2Y.get() }],
  }));

  const orb3Style = useAnimatedStyle(() => ({
    transform: [{ translateX: orb3X.get() }, { translateY: orb3Y.get() }],
  }));

  const topRingStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: ringDrift.get() * 14 },
      { rotate: `${ringDrift.get() * 6}deg` },
    ],
  }));

  const bottomRingStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: -ringDrift.get() * 12 },
      { rotate: `${-ringDrift.get() * 5}deg` },
    ],
  }));

  const ribbonStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: ribbonShift.get() }, { rotate: '-24deg' }],
  }));

  const [orb1Color, orb2Color, orb3Color] = theme.colors.orbs;
  const [orb1Opacity, orb2Opacity, orb3Opacity] = theme.colors.orbOpacities;
  const lineColor = theme.colors.backdropLineColor;
  const ribbonTint = theme.colors.backdropRibbonTint;

  const safeW = Number.isFinite(width) && width > 0 ? width : 360;
  const safeH = Number.isFinite(height) && height > 0 ? height : 780;

  const size1 = safeW * 1.28;
  const size2 = safeW * 1.12;
  const size3 = safeW * 1.2;

  const topRingSize = safeW * 0.96;
  const bottomRingSize = safeW * 1.12;

  return (
    <View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        { backgroundColor: theme.colors.bg, overflow: 'hidden' },
      ]}
    >
      {/* Layer 1: Soft monochrome light/shadow washes */}
      <Animated.View
        style={[
          styles.orb,
          {
            width: size1,
            height: size1,
            borderRadius: size1 / 2,
            top: -size1 * 0.28,
            left: -size1 * 0.3,
            opacity: orb1Opacity,
          },
          orb1Style,
        ]}
      >
        <LinearGradient
          colors={[orb1Color, orb1Color, 'transparent']}
          locations={[0, 0.36, 1]}
          start={{ x: 0.35, y: 0.35 }}
          end={{ x: 0.95, y: 0.95 }}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>

      <Animated.View
        style={[
          styles.orb,
          {
            width: size2,
            height: size2,
            borderRadius: size2 / 2,
            top: safeH * 0.14,
            right: -size2 * 0.34,
            opacity: orb2Opacity,
          },
          orb2Style,
        ]}
      >
        <LinearGradient
          colors={[orb2Color, orb2Color, 'transparent']}
          locations={[0, 0.34, 1]}
          start={{ x: 0.65, y: 0.32 }}
          end={{ x: 0.06, y: 0.92 }}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>

      <Animated.View
        style={[
          styles.orb,
          {
            width: size3,
            height: size3,
            borderRadius: size3 / 2,
            bottom: -size3 * 0.28,
            left: -size3 * 0.16,
            opacity: orb3Opacity,
          },
          orb3Style,
        ]}
      >
        <LinearGradient
          colors={[orb3Color, orb3Color, 'transparent']}
          locations={[0, 0.36, 1]}
          start={{ x: 0.45, y: 0.62 }}
          end={{ x: 0.65, y: 0.02 }}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>

      {/* Layer 2: Structured editorial geometry — tilted translucent sheen ribbons */}
      <Animated.View
        style={[
          styles.ribbon,
          {
            width: safeW * 1.9,
            height: 180,
            top: safeH * 0.22,
            left: -safeW * 0.45,
          },
          ribbonStyle,
        ]}
      >
        <LinearGradient
          colors={['transparent', ribbonTint, 'transparent']}
          locations={[0, 0.5, 1]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>

      <Animated.View
        style={[
          styles.ribbon,
          {
            width: safeW * 1.9,
            height: 120,
            top: safeH * 0.56,
            left: -safeW * 0.4,
          },
          ribbonStyle,
        ]}
      >
        <LinearGradient
          colors={['transparent', ribbonTint, 'transparent']}
          locations={[0, 0.5, 1]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>

      {/* Layer 2b: Concentric hairline arcs/rings */}
      <Animated.View
        style={[
          styles.ring,
          {
            width: topRingSize,
            height: topRingSize,
            borderRadius: topRingSize / 2,
            borderColor: lineColor,
            top: -topRingSize * 0.38,
            right: -topRingSize * 0.32,
          },
          topRingStyle,
        ]}
      >
        <View
          style={[
            styles.innerRing,
            {
              width: topRingSize * 0.72,
              height: topRingSize * 0.72,
              borderRadius: (topRingSize * 0.72) / 2,
              borderColor: lineColor,
            },
          ]}
        />
      </Animated.View>

      <Animated.View
        style={[
          styles.ring,
          {
            width: bottomRingSize,
            height: bottomRingSize,
            borderRadius: bottomRingSize / 2,
            borderColor: lineColor,
            bottom: -bottomRingSize * 0.44,
            left: -bottomRingSize * 0.36,
          },
          bottomRingStyle,
        ]}
      >
        <View
          style={[
            styles.innerRing,
            {
              width: bottomRingSize * 0.68,
              height: bottomRingSize * 0.68,
              borderRadius: (bottomRingSize * 0.68) / 2,
              borderColor: lineColor,
            },
          ]}
        />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  orb: {
    position: 'absolute',
    overflow: 'hidden',
  },
  ribbon: {
    position: 'absolute',
    overflow: 'hidden',
  },
  ring: {
    position: 'absolute',
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  innerRing: {
    borderWidth: 1,
  },
});
