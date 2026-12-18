import type { TextStyle } from 'react-native';

/** User-selected theme preference. `system` follows the OS light/dark setting. */
export type ThemeMode = 'system' | 'light' | 'dark';

/** Locked colour tokens. Every screen/component must read colours from here. */
export interface ThemeColors {
  bg: string;
  surface: string;
  surfaceElevated: string;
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
}

export const lightColors: ThemeColors = {
  bg: '#F7F8FA',
  surface: '#FFFFFF',
  surfaceElevated: '#F0F2F6',
  border: '#E4E7EC',
  textPrimary: '#101828',
  textSecondary: '#667085',
  accent: '#1E6B52',
  income: '#15803D',
  expense: '#B91C1C',
  warning: '#B45309',
  danger: '#DC2626',
  info: '#1D4ED8',
  onAccent: '#FFFFFF',
};

export const darkColors: ThemeColors = {
  bg: '#0F1115',
  surface: '#171A21',
  surfaceElevated: '#20242E',
  border: '#2A2F3B',
  textPrimary: '#F2F4F7',
  textSecondary: '#98A2B3',
  accent: '#34B38A',
  income: '#4ADE80',
  expense: '#F87171',
  warning: '#FBBF24',
  danger: '#EF4444',
  info: '#60A5FA',
  onAccent: '#0F1115',
};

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
  bottomListPadding: 96,
  minTouchTarget: 48,
  fabSize: 56,
} as const;

export type TypographyToken =
  | 'hero'
  | 'title'
  | 'section'
  | 'body'
  | 'meta'
  | 'badge'
  | 'numeric';

export const typography: Record<TypographyToken, TextStyle> = {
  hero: {
    fontSize: 32,
    lineHeight: 38,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  title: { fontSize: 22, lineHeight: 28, fontWeight: '700' },
  section: { fontSize: 16, lineHeight: 22, fontWeight: '600' },
  body: { fontSize: 15, lineHeight: 20, fontWeight: '500' },
  meta: { fontSize: 13, lineHeight: 18, fontWeight: '400' },
  badge: { fontSize: 12, lineHeight: 16, fontWeight: '600' },
  numeric: { fontVariant: ['tabular-nums'] },
};

/** Fully resolved theme handed to screens through `useTheme()`. */
export interface AppTheme {
  isDark: boolean;
  colors: ThemeColors;
  spacing: typeof spacing;
  radii: typeof radii;
  layout: typeof layout;
  typography: typeof typography;
}

export function getTheme(isDark: boolean): AppTheme {
  return {
    isDark,
    colors: isDark ? darkColors : lightColors,
    spacing,
    radii,
    layout,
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
