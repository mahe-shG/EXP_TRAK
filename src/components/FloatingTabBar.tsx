import { BlurView } from 'expo-blur';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import type { Tabs } from 'expo-router';
import {
  ArrowLeftRight,
  Home,
  PieChart,
  Settings,
  Sparkles,
  type LucideIcon,
} from 'lucide-react-native';
import { useEffect, useState, type ComponentProps } from 'react';
import {
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { useBlurTarget } from '../context/BlurTargetContext';
import { AnimatedPressable } from './AnimatedPressable';
import { clampBlurIntensity } from './GlassCard';
import { useAppTheme } from './ThemeProvider';

export type FloatingTabBarBaseProps = Parameters<
  NonNullable<ComponentProps<typeof Tabs>['tabBar']>
>[0];

export interface FloatingTabBarProps extends FloatingTabBarBaseProps {
  onAiPress: () => void;
}

const TAB_CONFIG: Record<string, { label: string; Icon: LucideIcon }> = {
  index: { label: 'Home', Icon: Home },
  lent: { label: 'Lent', Icon: ArrowLeftRight },
  summary: { label: 'Summary', Icon: PieChart },
  settings: { label: 'Settings', Icon: Settings },
};

const LEFT_ROUTES = ['index', 'lent'] as const;
const RIGHT_ROUTES = ['summary', 'settings'] as const;
const ORDERED_ROUTES = [...LEFT_ROUTES, ...RIGHT_ROUTES] as const;

function selectionHaptic(): void {
  if (Platform.OS === 'web') return;
  void Haptics.selectionAsync().catch(() => {
    // Ignore on devices without haptics.
  });
}

const BAR_HEIGHT = 64;
const BAR_HORIZONTAL_MARGIN = 14;
const CENTER_SLOT_WIDTH = 66;
const PILL_INSET = 5;

/**
 * Floating monochrome glass pill tab bar rendered as a sibling AFTER `<Tabs>`.
 * Targets the dedicated sibling `BlurTargetView` wrapping `<AmbientBackdrop />`.
 */
export function FloatingTabBar({
  state,
  emitter,
  navigateToTab,
  insets,
  onAiPress,
}: FloatingTabBarProps) {
  const { theme, isDark } = useAppTheme();
  const blurCtx = useBlurTarget();
  const reducedMotion = useReducedMotion();
  const [groupWidth, setGroupWidth] = useState(0);
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  useEffect(() => {
    const showEvent =
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent =
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, () => {
      setKeyboardVisible(true);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardVisible(false);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const activeRouteName = state.routes[state.index]?.name ?? 'index';
  const activeLogicalIdx = Math.max(
    0,
    ORDERED_ROUTES.indexOf(activeRouteName as (typeof ORDERED_ROUTES)[number])
  );
  const sideIdx = activeLogicalIdx < 2 ? activeLogicalIdx : activeLogicalIdx - 2;
  const isLeftSide = activeLogicalIdx < 2;

  const safeGroupWidth = Number.isFinite(groupWidth) && groupWidth > 0 ? groupWidth : 0;
  const pillWidth = safeGroupWidth > PILL_INSET * 2
    ? (safeGroupWidth - PILL_INSET * 2) / 2
    : 0;
  const leftPillX = useSharedValue(0);
  const rightPillX = useSharedValue(0);

  useEffect(() => {
    if (!Number.isFinite(pillWidth) || pillWidth <= 0) return;
    if (isLeftSide) {
      const target = sideIdx * pillWidth;
      if (Number.isFinite(target)) {
        leftPillX.set(
          reducedMotion ? target : withSpring(target, theme.motion.springSnappy)
        );
      }
    } else {
      const target = sideIdx * pillWidth;
      if (Number.isFinite(target)) {
        rightPillX.set(
          reducedMotion ? target : withSpring(target, theme.motion.springSnappy)
        );
      }
    }
  }, [
    isLeftSide,
    sideIdx,
    pillWidth,
    reducedMotion,
    leftPillX,
    rightPillX,
    theme.motion.springSnappy,
  ]);

  const leftPillStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: leftPillX.get() }],
  }));

  const rightPillStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: rightPillX.get() }],
  }));

  const handleGroupLayout = (event: LayoutChangeEvent) => {
    const w = event.nativeEvent.layout.width;
    if (Number.isFinite(w) && w > 0) {
      setGroupWidth(w);
    }
  };

  const bottomOffset = Math.max(insets.bottom, 10) + 6;
  const safeIntensity = clampBlurIntensity(theme.colors.glassIntensity, 26);
  const hasAndroidTarget =
    blurCtx !== null && blurCtx.isReady && blurCtx.targetRef.current !== null;
  const canLiveBlur =
    Platform.OS !== 'web' && (Platform.OS === 'ios' || hasAndroidTarget);

  const renderTab = (routeName: string) => {
    const routeIndex = state.routes.findIndex((r) => r.name === routeName);
    if (routeIndex === -1) return null;
    const route = state.routes[routeIndex];
    const isFocused = state.index === routeIndex;
    const config = TAB_CONFIG[routeName];
    if (!config) return null;
    const { label, Icon } = config;
    const color = isFocused
      ? theme.colors.textPrimary
      : theme.colors.textMuted;

    const onPress = () => {
      selectionHaptic();
      const event = emitter.emit({
        type: 'tabPress',
        target: route.key,
        canPreventDefault: true,
      });
      if (!isFocused && !event.defaultPrevented) {
        navigateToTab(route.key);
      }
    };

    return (
      <Pressable
        key={route.key}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityState={{ selected: isFocused }}
        accessibilityLabel={label}
        style={styles.tabItem}
      >
        <Icon size={20} color={color} strokeWidth={isFocused ? 2.2 : 1.75} />
        <Text
          numberOfLines={1}
          style={[
            styles.tabLabel,
            {
              fontFamily: isFocused ? theme.fonts.bold : theme.fonts.medium,
              color,
            },
          ]}
        >
          {label}
        </Text>
      </Pressable>
    );
  };

  return (
    <View
      pointerEvents={keyboardVisible ? 'none' : 'box-none'}
      style={[
        styles.wrapper,
        { bottom: bottomOffset, opacity: keyboardVisible ? 0 : 1 },
      ]}
    >
      <View
        style={[
          styles.pillContainer,
          {
            borderColor: theme.colors.border,
            backgroundColor: canLiveBlur ? 'transparent' : theme.colors.surfaceSolid,
            shadowColor: '#000000',
            shadowOpacity: isDark ? 0.55 : 0.14,
          },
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

        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: theme.colors.tabBarBg },
          ]}
        />

        <LinearGradient
          colors={theme.gradients.specularSheen}
          start={{ x: 0, y: 0 }}
          end={{ x: 0.7, y: 0.7 }}
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
        />

        <View
          pointerEvents="none"
          style={[
            styles.topHairline,
            { backgroundColor: theme.colors.borderSpecular },
          ]}
        />

        <View style={styles.barRow}>
          <View style={styles.sideGroup} onLayout={handleGroupLayout}>
            {pillWidth > 0 ? (
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.activePill,
                  {
                    width: pillWidth,
                    opacity: isLeftSide ? 1 : 0,
                    backgroundColor: theme.colors.tabActivePill,
                    borderColor: theme.colors.border,
                  },
                  leftPillStyle,
                ]}
              />
            ) : null}
            {LEFT_ROUTES.map(renderTab)}
          </View>

          <View style={styles.centerSpacer} />

          <View style={styles.sideGroup}>
            {pillWidth > 0 ? (
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.activePill,
                  {
                    width: pillWidth,
                    opacity: !isLeftSide ? 1 : 0,
                    backgroundColor: theme.colors.tabActivePill,
                    borderColor: theme.colors.border,
                  },
                  rightPillStyle,
                ]}
              />
            ) : null}
            {RIGHT_ROUTES.map(renderTab)}
          </View>
        </View>
      </View>

      {/* Center monochrome brushed AI Sparkle FAB (>= 56x56dp) */}
      <AnimatedPressable
        onPress={onAiPress}
        haptic="light"
        pressScale={0.92}
        accessibilityLabel="AI Quick Add"
        style={styles.aiFabAnchor}
        contentStyle={[
          styles.aiFabShadow,
          { shadowColor: isDark ? '#FFFFFF' : '#000000' },
        ]}
      >
        <LinearGradient
          colors={theme.gradients.aiSignature}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[
            styles.aiFab,
            { borderColor: theme.colors.borderSpecular },
          ]}
        >
          <Sparkles
            size={23}
            color={theme.colors.onGradient}
            strokeWidth={2.1}
          />
        </LinearGradient>
      </AnimatedPressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: BAR_HORIZONTAL_MARGIN,
    right: BAR_HORIZONTAL_MARGIN,
    height: BAR_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillContainer: {
    width: '100%',
    height: BAR_HEIGHT,
    borderRadius: 32,
    borderWidth: 1,
    overflow: 'hidden',
    shadowOffset: { width: 0, height: 10 },
    shadowRadius: 20,
    elevation: 10,
  },
  topHairline: {
    position: 'absolute',
    top: 0,
    left: 28,
    right: 28,
    height: StyleSheet.hairlineWidth,
    opacity: 0.9,
  },
  barRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  sideGroup: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    height: '100%',
    paddingHorizontal: PILL_INSET,
    position: 'relative',
  },
  activePill: {
    position: 'absolute',
    top: 6,
    bottom: 6,
    left: PILL_INSET,
    borderRadius: 26,
    borderWidth: StyleSheet.hairlineWidth,
  },
  centerSpacer: {
    width: CENTER_SLOT_WIDTH,
  },
  tabItem: {
    flex: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    zIndex: 1,
  },
  tabLabel: {
    fontSize: 11,
    lineHeight: 14,
    letterSpacing: 0.1,
  },
  aiFabAnchor: {
    position: 'absolute',
    top: -12,
    width: 58,
    height: 58,
    borderRadius: 29,
    alignItems: 'center',
    justifyContent: 'center',
  },
  aiFabShadow: {
    borderRadius: 29,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.24,
    shadowRadius: 12,
    elevation: 8,
  },
  aiFab: {
    width: 58,
    height: 58,
    borderRadius: 29,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
