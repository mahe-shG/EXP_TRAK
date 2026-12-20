import type { TextStyle } from 'react-native';

/** User-selected theme preference. `system` follows the OS light/dark setting. */
export type ThemeMode = 'system' | 'light' | 'dark';

/** Locked colour tokens. Every screen/component must read colours from here. */
export interface ThemeColors {
  bg: string;
  surface: string;
  surfaceElevated: string;
  borderHairline: string;
  /** Alias of `borderHairline` kept for existing screens. */
  border: string;
  textPrimary: string;
  textSecondary: string;
  accent: string;
  income: string;
  expense: string;
  warning: string;
  danger: string;
  info: string;
  onAccent: string;
  tabBarBg: string;
  tabActivePill: string;
}

export const lightColors: ThemeColors = {
  bg: '#F5F7FA',
  surface: '#FFFFFF',
  surfaceElevated: '#EEF1F5',
  borderHairline: 'rgba(15, 23, 42, 0.08)',
  border: 'rgba(15, 23, 42, 0.08)',
  textPrimary: '#0F172A',
  textSecondary: '#64748B',
  accent: '#059669',
  income: '#059669',
  expense: '#E11D48',
  warning: '#D97706',
  danger: '#E11D48',
  info: '#0284C7',
  onAccent: '#FFFFFF',
  tabBarBg: 'rgba(255, 255, 255, 0.92)',
  tabActivePill: 'rgba(5, 150, 105, 0.14)',
};

export const darkColors: ThemeColors = {
  bg: '#0A0B0E',
  surface: '#12141A',
  surfaceElevated: '#1A1D26',
  borderHairline: 'rgba(255, 255, 255, 0.08)',
  border: 'rgba(255, 255, 255, 0.08)',
  textPrimary: '#F4F5F7',
  textSecondary: '#94A3B8',
  accent: '#10B981',
  income: '#10B981',
  expense: '#F43F5E',
  warning: '#F59E0B',
  danger: '#F43F5E',
  info: '#38BDF8',
  onAccent: '#042F2E',
  tabBarBg: 'rgba(18, 20, 26, 0.90)',
  tabActivePill: 'rgba(16, 185, 129, 0.16)',
};

export const fonts = {
  regular: 'PlusJakartaSans_400Regular',
  medium: 'PlusJakartaSans_500Medium',
  semiBold: 'PlusJakartaSans_600SemiBold',
  bold: 'PlusJakartaSans_700Bold',
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
} as const;

export const radii = {
  card: 20,
  control: 14,
  pill: 999,
} as const;

export const layout = {
  screenPadding: 16,
  bottomListPadding: 112,
  minTouchTarget: 48,
  fabSize: 56,
} as const;

export const motion = {
  durationFast: 120,
  durationBase: 220,
  durationSlow: 360,
  pressScaleCard: 0.985,
  pressScaleButton: 0.97,
  springPress: {
    damping: 18,
    stiffness: 380,
    mass: 0.7,
  },
  springSnappy: {
    damping: 22,
    stiffness: 320,
    mass: 0.8,
  },
} as const;

export type TypographyToken =
  | 'hero'
  | 'title'
  | 'sectionLabel'
  | 'section'
  | 'body'
  | 'meta'
  | 'badge'
  | 'numeric';

export const typography: Record<TypographyToken, TextStyle> = {
  hero: {
    fontFamily: fonts.bold,
    fontSize: 34,
    lineHeight: 40,
    letterSpacing: -0.9,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  title: {
    fontFamily: fonts.bold,
    fontSize: 22,
    lineHeight: 28,
    letterSpacing: -0.4,
    fontWeight: '700',
  },
  sectionLabel: {
    fontFamily: fonts.semiBold,
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 0.6,
    fontWeight: '600',
    textTransform: 'uppercase',
  },
  section: {
    fontFamily: fonts.semiBold,
    fontSize: 16,
    lineHeight: 22,
    letterSpacing: -0.2,
    fontWeight: '600',
  },
  body: {
    fontFamily: fonts.medium,
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '500',
  },
  meta: {
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '400',
  },
  badge: {
    fontFamily: fonts.semiBold,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
  },
  numeric: {
    fontVariant: ['tabular-nums'],
  },
};

/** Fully resolved theme handed to screens through `useTheme()`. */
export interface AppTheme {
  isDark: boolean;
  colors: ThemeColors;
  fonts: typeof fonts;
  spacing: typeof spacing;
  radii: typeof radii;
  layout: typeof layout;
  motion: typeof motion;
  typography: typeof typography;
}

export function getTheme(isDark: boolean): AppTheme {
  return {
    isDark,
    colors: isDark ? darkColors : lightColors,
    fonts,
    spacing,
    radii,
    layout,
    motion,
    typography,
  };
}

/** Resolve the persisted mode against the OS scheme into a concrete light/dark flag. */
export function resolveIsDark(
  mode: ThemeMode,
  systemScheme: 'light' | 'dark' | null | undefined
): boolean {
  if (mode === 'system') {
    return systemScheme === 'dark';
  }
  return mode === 'dark';
}
