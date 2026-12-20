import type { TextStyle } from 'react-native';

/** User-selected theme preference. Default is `'dark'`. */
export type ThemeMode = 'dark' | 'light' | 'system';

export type GradientPair = readonly [string, string];
export type GradientTriple = readonly [string, string, string];

export interface ThemeGradients {
  heroCard: GradientTriple;
  aiSignature: GradientTriple;
  income: GradientPair;
  expense: GradientPair;
  warning: GradientPair;
  primaryCta: GradientPair;
}

/** Midnight Aurora (Dark) & Pearl (Light) surface and semantic tokens. */
export interface ThemeColors {
  bg: string;
  surface: string;
  surfaceElevated: string;
  border: string;
  borderHairline: string;
  heroBorder: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  accent: string;
  onAccent: string;
  income: string;
  expense: string;
  warning: string;
  danger: string;
  info: string;
  tabBarBg: string;
  tabActivePill: string;
  chartRamp: readonly string[];
}

export const darkColors: ThemeColors = {
  bg: '#07070B',
  surface: '#0F1017',
  surfaceElevated: '#171824',
  border: '#232536',
  borderHairline: '#232536',
  heroBorder: 'rgba(99, 102, 241, 0.28)',
  textPrimary: '#F8FAFC',
  textSecondary: '#94A3B8',
  textMuted: '#64748B',
  accent: '#6366F1',
  onAccent: '#FFFFFF',
  income: '#10B981',
  expense: '#F43F5E',
  warning: '#F59E0B',
  danger: '#F43F5E',
  info: '#06B6D4',
  tabBarBg: '#0B0C13',
  tabActivePill: 'rgba(99, 102, 241, 0.16)',
  chartRamp: [
    '#6366F1',
    '#8B5CF6',
    '#06B6D4',
    '#10B981',
    '#F59E0B',
    '#F43F5E',
    '#64748B',
  ],
};

export const lightColors: ThemeColors = {
  bg: '#F6F7FB',
  surface: '#FFFFFF',
  surfaceElevated: '#EEF0F6',
  border: '#E2E5F0',
  borderHairline: '#E2E5F0',
  heroBorder: '#CBD5E1',
  textPrimary: '#0F172A',
  textSecondary: '#64748B',
  textMuted: '#94A3B8',
  accent: '#4F46E5',
  onAccent: '#FFFFFF',
  income: '#059669',
  expense: '#E11D48',
  warning: '#D97706',
  danger: '#E11D48',
  info: '#0891B2',
  tabBarBg: '#FFFFFF',
  tabActivePill: 'rgba(79, 70, 229, 0.10)',
  chartRamp: [
    '#4F46E5',
    '#7C3AED',
    '#0891B2',
    '#059669',
    '#D97706',
    '#E11D48',
    '#64748B',
  ],
};

export const darkGradients: ThemeGradients = {
  heroCard: ['#14162B', '#0F1C2E', '#0B1220'],
  aiSignature: ['#8B5CF6', '#6366F1', '#06B6D4'],
  income: ['#10B981', '#06B6D4'],
  expense: ['#F43F5E', '#FB923C'],
  warning: ['#F59E0B', '#FB923C'],
  primaryCta: ['#6366F1', '#8B5CF6'],
};

export const lightGradients: ThemeGradients = {
  heroCard: ['#FFFFFF', '#F0F4FF', '#ECFEFF'],
  aiSignature: ['#8B5CF6', '#6366F1', '#06B6D4'],
  income: ['#10B981', '#06B6D4'],
  expense: ['#F43F5E', '#FB923C'],
  warning: ['#F59E0B', '#FB923C'],
  primaryCta: ['#4F46E5', '#7C3AED'],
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
  card: 16,
  control: 12,
  pill: 999,
} as const;

export const layout = {
  screenPadding: 16,
  bottomListPadding: 108,
  minTouchTarget: 48,
  fabSize: 56,
} as const;

export const motion = {
  durationFast: 120,
  durationBase: 220,
  durationSlow: 300,
  pressScaleCard: 0.985,
  pressScaleButton: 0.97,
  springPress: {
    damping: 20,
    stiffness: 420,
    mass: 0.7,
  },
  springSnappy: {
    damping: 24,
    stiffness: 360,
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
    fontSize: 36,
    lineHeight: 42,
    letterSpacing: -0.8,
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
    fontSize: 11,
    lineHeight: 14,
    letterSpacing: 1.1,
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
    lineHeight: 20,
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

export interface AppTheme {
  isDark: boolean;
  colors: ThemeColors;
  gradients: ThemeGradients;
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
    gradients: isDark ? darkGradients : lightGradients,
    fonts,
    spacing,
    radii,
    layout,
    motion,
    typography,
  };
}

export function resolveIsDark(
  mode: ThemeMode,
  systemScheme: 'light' | 'dark' | null | undefined
): boolean {
  if (mode === 'system') {
    return systemScheme !== 'light';
  }
  return mode === 'dark';
}
