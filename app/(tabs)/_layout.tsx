import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { router, Tabs } from 'expo-router';
import {
  ArrowLeftRight,
  Home,
  PieChart,
  Settings,
  Sparkles,
  type LucideIcon,
} from 'lucide-react-native';
import { useCallback, useState, type ComponentProps } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { AiQuickAddModal } from '../../src/components/AiQuickAddModal';
import { useAppTheme } from '../../src/components/ThemeProvider';
import { layout, radii } from '../../src/constants/theme';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

const TAB_CONFIG: Record<string, { label: string; Icon: LucideIcon }> = {
  index: { label: 'Home', Icon: Home },
  lent: { label: 'Lent', Icon: ArrowLeftRight },
  summary: { label: 'Summary', Icon: PieChart },
  settings: { label: 'Settings', Icon: Settings },
};

const LEFT_ROUTES = ['index', 'lent'];
const RIGHT_ROUTES = ['summary', 'settings'];

function lightHaptic(): void {
  if (Platform.OS === 'web') {
    return;
  }
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {
    // Ignore on devices without haptics.
  });
}

type TabBarRenderProps = Parameters<
  NonNullable<ComponentProps<typeof Tabs>['tabBar']>
>[0];

function AuroraTabBar({
  state,
  emitter,
  navigateToTab,
  insets,
  onAiPress,
}: TabBarRenderProps & { onAiPress: () => void }) {
  const { theme } = useAppTheme();
  const reducedMotion = useReducedMotion();
  const aiScale = useSharedValue(1);

  const aiAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: aiScale.value }],
  }));

  const bottomPadding = Math.max(insets.bottom, 8);

  const renderTab = (routeName: string) => {
    const routeIndex = state.routes.findIndex((r) => r.name === routeName);
    if (routeIndex === -1) return null;
    const route = state.routes[routeIndex];
    const isFocused = state.index === routeIndex;
    const config = TAB_CONFIG[routeName];
    if (!config) return null;
    const { label, Icon } = config;
    const color = isFocused ? theme.colors.accent : theme.colors.textMuted;

    const onPress = () => {
      lightHaptic();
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
        <Icon size={20} color={color} strokeWidth={isFocused ? 2.2 : 1.7} />
        <Text
          style={[
            styles.tabLabel,
            {
              fontFamily: isFocused
                ? theme.fonts.bold
                : theme.fonts.medium,
              color: isFocused
                ? theme.colors.textPrimary
                : theme.colors.textMuted,
            },
          ]}
          numberOfLines={1}
        >
          {label}
        </Text>
        <View
          style={[
            styles.activeDot,
            {
              backgroundColor: isFocused ? theme.colors.accent : 'transparent',
            },
          ]}
        />
      </Pressable>
    );
  };

  return (
    <View
      style={[
        styles.barOuter,
        {
          backgroundColor: theme.colors.tabBarBg,
          borderTopColor: theme.colors.border,
          paddingBottom: bottomPadding,
        },
      ]}
    >
      <View style={styles.barRow}>
        <View style={styles.sideGroup}>{LEFT_ROUTES.map(renderTab)}</View>

        <View style={styles.centerSlot}>
          <AnimatedPressable
            onPress={() => {
              lightHaptic();
              onAiPress();
            }}
            onPressIn={() => {
              if (!reducedMotion) {
                aiScale.value = withSpring(0.9, theme.motion.springPress);
              }
            }}
            onPressOut={() => {
              if (!reducedMotion) {
                aiScale.value = withSpring(1, theme.motion.springPress);
              }
            }}
            accessibilityRole="button"
            accessibilityLabel="AI Quick Add"
            style={[styles.aiButtonWrap, aiAnimatedStyle]}
          >
            <LinearGradient
              colors={theme.gradients.aiSignature}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.aiButton}
            >
              <Sparkles size={22} color="#FFFFFF" strokeWidth={2.1} />
            </LinearGradient>
          </AnimatedPressable>
        </View>

        <View style={styles.sideGroup}>{RIGHT_ROUTES.map(renderTab)}</View>
      </View>
    </View>
  );
}

export default function TabsLayout() {
  const { theme } = useAppTheme();
  const [aiVisible, setAiVisible] = useState(false);

  const handleSaved = useCallback(() => {
    setAiVisible(false);
    router.navigate('/(tabs)');
  }, []);

  return (
    <>
      <Tabs
        tabBar={(props) => (
          <AuroraTabBar {...props} onAiPress={() => setAiVisible(true)} />
        )}
        screenOptions={{
          animation: 'none',
          headerStyle: { backgroundColor: theme.colors.bg },
          headerTintColor: theme.colors.textPrimary,
          headerTitleStyle: {
            fontFamily: theme.fonts.bold,
            color: theme.colors.textPrimary,
            fontSize: 18,
            letterSpacing: -0.3,
          },
          headerShadowVisible: false,
        }}
      >
        <Tabs.Screen
          name="index"
          options={{ title: 'Home', headerShown: false }}
        />
        <Tabs.Screen name="lent" options={{ title: 'Lent' }} />
        <Tabs.Screen name="summary" options={{ title: 'Summary' }} />
        <Tabs.Screen name="settings" options={{ title: 'Settings' }} />
      </Tabs>

      <AiQuickAddModal
        visible={aiVisible}
        onRequestClose={() => setAiVisible(false)}
        onSaved={handleSaved}
      />
    </>
  );
}

const styles = StyleSheet.create({
  barOuter: {
    borderTopWidth: 1,
    paddingTop: 6,
  },
  barRow: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 56,
  },
  sideGroup: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  tabItem: {
    flex: 1,
    minHeight: layout.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  tabLabel: {
    fontSize: 11,
    lineHeight: 14,
  },
  activeDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    marginTop: 1,
  },
  centerSlot: {
    width: 68,
    alignItems: 'center',
    justifyContent: 'center',
  },
  aiButtonWrap: {
    marginTop: -22,
    borderRadius: radii.pill,
    shadowColor: '#6366F1',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.42,
    shadowRadius: 12,
    elevation: 8,
  },
  aiButton: {
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
