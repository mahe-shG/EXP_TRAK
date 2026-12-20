import { BlurView } from 'expo-blur';
import * as Haptics from 'expo-haptics';
import { Tabs } from 'expo-router';
import {
  ArrowLeftRight,
  Home,
  PieChart,
  Settings,
  type LucideIcon,
} from 'lucide-react-native';
import { Platform, StyleSheet, View, type ColorValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../src/components/ThemeProvider';
import { layout, radii } from '../../src/constants/theme';

const TAB_BAR_HEIGHT = 64;
const TAB_HORIZONTAL_MARGIN = 16;

function renderTabIcon(Icon: LucideIcon) {
  return function TabIcon({
    color,
    focused,
  }: {
    color: ColorValue;
    focused: boolean;
  }) {
    const { theme } = useTheme();
    const iconColor =
      typeof color === 'string'
        ? color
        : focused
          ? theme.colors.accent
          : theme.colors.textSecondary;
    return (
      <View
        style={[
          styles.iconPill,
          focused && { backgroundColor: theme.colors.tabActivePill },
        ]}
      >
        <Icon size={20} color={iconColor} strokeWidth={focused ? 2.1 : 1.75} />
      </View>
    );
  };
}

function triggerTabHaptic(): void {
  if (Platform.OS === 'web') {
    return;
  }
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {
    // Ignore on devices/simulators without haptic feedback.
  });
}

export default function TabsLayout() {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();

  const bottomOffset = Math.max(insets.bottom, 10);

  return (
    <Tabs
      screenListeners={{
        tabPress: () => {
          triggerTabHaptic();
        },
      }}
      screenOptions={{
        animation: 'none',
        headerStyle: { backgroundColor: theme.colors.bg },
        headerTintColor: theme.colors.textPrimary,
        headerTitleStyle: {
          fontFamily: theme.fonts.bold,
          color: theme.colors.textPrimary,
          fontSize: 20,
        },
        headerShadowVisible: false,
        tabBarActiveTintColor: theme.colors.accent,
        tabBarInactiveTintColor: theme.colors.textSecondary,
        tabBarBackground: () =>
          Platform.OS === 'web' ? (
            <View
              style={[
                StyleSheet.absoluteFill,
                styles.tabBarBgBase,
                { backgroundColor: theme.colors.tabBarBg },
              ]}
            />
          ) : (
            <View style={[StyleSheet.absoluteFill, styles.tabBarBgBase]}>
              <BlurView
                intensity={theme.isDark ? 36 : 48}
                tint={theme.isDark ? 'dark' : 'light'}
                style={StyleSheet.absoluteFill}
              />
              <View
                style={[
                  StyleSheet.absoluteFill,
                  { backgroundColor: theme.colors.tabBarBg },
                ]}
              />
            </View>
          ),
        tabBarStyle: {
          position: 'absolute',
          left: TAB_HORIZONTAL_MARGIN,
          right: TAB_HORIZONTAL_MARGIN,
          bottom: bottomOffset,
          height: TAB_BAR_HEIGHT,
          borderRadius: radii.card,
          borderTopWidth: StyleSheet.hairlineWidth,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: theme.colors.borderHairline,
          borderTopColor: theme.colors.borderHairline,
          backgroundColor: 'transparent',
          paddingTop: 6,
          paddingBottom: 6,
          elevation: 0,
        },
        tabBarLabelStyle: {
          fontFamily: theme.fonts.semiBold,
          fontSize: 11,
          marginTop: 2,
        },
        tabBarItemStyle: {
          minHeight: layout.minTouchTarget,
          justifyContent: 'center',
          alignItems: 'center',
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          tabBarIcon: renderTabIcon(Home),
        }}
      />
      <Tabs.Screen
        name="lent"
        options={{
          title: 'Lent',
          tabBarIcon: renderTabIcon(ArrowLeftRight),
        }}
      />
      <Tabs.Screen
        name="summary"
        options={{
          title: 'Summary',
          tabBarIcon: renderTabIcon(PieChart),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Settings',
          tabBarIcon: renderTabIcon(Settings),
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  tabBarBgBase: {
    borderRadius: radii.card,
    overflow: 'hidden',
  },
  iconPill: {
    width: 44,
    height: 30,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
