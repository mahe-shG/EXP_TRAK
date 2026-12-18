import { useColorScheme, type TextStyle } from 'react-native';

export interface ColorTokens {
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
}

export const LIGHT_COLORS: ColorTokens = {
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
};

export const DARK_COLORS: ColorTokens = {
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
};

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  screenPadding: 16,
  scrollBottomPadding: 96,
} as const;

export const RADII = {
  card: 16,
  control: 12,
  pill: 999,
} as const;

export const TYPOGRAPHY: Record<
  'hero' | 'title' | 'cardHeader' | 'body' | 'meta' | 'badge',
  TextStyle
> = {
  hero: { fontSize: 32, fontWeight: '700' },
  title: { fontSize: 22, fontWeight: '700' },
  cardHeader: { fontSize: 16, fontWeight: '600' },
  body: { fontSize: 15, fontWeight: '500' },
  meta: { fontSize: 13, fontWeight: '400' },
  badge: { fontSize: 12, fontWeight: '600' },
};

export interface AppTheme {
  isDark: boolean;
  colors: ColorTokens;
  spacing: typeof SPACING;
  radii: typeof RADII;
  typography: typeof TYPOGRAPHY;
}

export function getTheme(scheme: 'light' | 'dark' | null | undefined): AppTheme {
  const isDark = scheme === 'dark';
  return {
    isDark,
    colors: isDark ? DARK_COLORS : LIGHT_COLORS,
    spacing: SPACING,
    radii: RADII,
    typography: TYPOGRAPHY,
  };
}

export function useAppTheme(): AppTheme {
  const scheme = useColorScheme();
  return getTheme(scheme);
}
