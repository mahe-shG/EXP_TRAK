import type { TextStyle } from 'react-native';
import { Easing } from 'react-native-reanimated';

/** User-selected theme preference. Default is `'dark'`. */
export type ThemeMode = 'dark' | 'light' | 'system';

export type GradientPair = readonly [string, string];
export type GradientTriple = readonly [string, string, string];
export type OrbTriple = readonly [string, string, string];
export type OrbOpacityTriple = readonly [number, number, number];

export interface ThemeGradients {
  heroCard: GradientTriple;
  /** Brushed silver/white (dark) or obsidian metallic (light) AI signature. */
  aiSignature: GradientTriple;
  income: GradientPair;
  expense: GradientPair;
  warning: GradientPair;
  primaryCta: GradientPair;
  /** Crisp glass specular catch-light edge overlay. */
  specularSheen: GradientTriple;
}

/** Pure Black & White Monochrome Glassmorphism tokens (zero color accents). */
export interface ThemeColors {
  bg: string;
  /** Frosted glass card surface tint. */
  surface: string;
  /** Elevated glass tint (active pill, sheets, inputs). */
  surfaceElevated: string;
  /** Opaque surface where native blur/opacity is unsuitable (Android Modal sheets). */
  surfaceSolid: string;
  /** 1px monochrome glass hairline border. */
  border: string;
  /** Backward-compatible alias for `border`. */
  borderHairline: string;
  /** Crisp top-left glass specular edge. */
  borderSpecular: string;
  /** Backward-compatible alias for hero card border. */
  heroBorder: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  /** Pure white (dark) / pure black (light) primary accent. */
  accent: string;
  /** High-contrast ink on `primaryCta` / `accent` fills. */
  onAccent: string;
  /** Primary button surface fill. */
  primaryCta: string;
  income: string;
  expense: string;
  lent: string;
  warning: string;
  danger: string;
  info: string;
  tabBarBg: string;
  tabActivePill: string;
  /** Drifting muted mineral orb colors behind frosted monochrome glass. */
  orbs: OrbTriple;
  orbOpacities: OrbOpacityTriple;
  /** Fine geometric hairline arc/ring color inside AmbientBackdrop. */
  backdropLineColor: string;
  /** Translucent diagonal sheen ribbon tint inside AmbientBackdrop. */
  backdropRibbonTint: string;
  /** Static clamped native BlurView intensity (always 1..100). */
  glassIntensity: number;
  /** Backdrop scrim behind overlays and bottom sheets. */
  scrim: string;
  /** High-contrast ink on `gradients.aiSignature`. */
  onGradient: string;
  /** Pure monochrome grayscale chart ramp. */
  chartRamp: readonly string[];
}

export const darkColors: ThemeColors = {
  bg: '#000000',
  surface: 'rgba(255, 255, 255, 0.06)',
  surfaceElevated: 'rgba(255, 255, 255, 0.11)',
  surfaceSolid: '#0E0E0E',
  border: 'rgba(255, 255, 255, 0.12)',
  borderHairline: 'rgba(255, 255, 255, 0.12)',
  borderSpecular: 'rgba(255, 255, 255, 0.24)',
  heroBorder: 'rgba(255, 255, 255, 0.24)',
  textPrimary: '#FFFFFF',
  textSecondary: 'rgba(255, 255, 255, 0.68)',
  textMuted: 'rgba(255, 255, 255, 0.44)',
  accent: '#FFFFFF',
  onAccent: '#000000',
  primaryCta: '#FFFFFF',
  income: '#6CC49B',
  expense: '#E08578',
  lent: '#D9B06A',
  warning: '#D9B06A',
  danger: '#E08578',
  info: '#D4D4D4',
  tabBarBg: 'rgba(14, 14, 14, 0.78)',
  tabActivePill: 'rgba(255, 255, 255, 0.14)',
  orbs: ['#383838', '#222222', '#474747'],
  orbOpacities: [0.58, 0.52, 0.48],
  backdropLineColor: 'rgba(255, 255, 255, 0.085)',
  backdropRibbonTint: 'rgba(255, 255, 255, 0.055)',
  glassIntensity: 28,
  scrim: 'rgba(0, 0, 0, 0.72)',
  onGradient: '#000000',
  chartRamp: [
    '#FFFFFF',
    '#6CC49B',
    '#A3A3A3',
    '#D9B06A',
    '#E08578',
    '#737373',
    '#404040',
  ],
};

export const lightColors: ThemeColors = {
  bg: '#FAFAFA',
  surface: 'rgba(255, 255, 255, 0.72)',
  surfaceElevated: 'rgba(255, 255, 255, 0.92)',
  surfaceSolid: '#FFFFFF',
  border: 'rgba(0, 0, 0, 0.09)',
  borderHairline: 'rgba(0, 0, 0, 0.09)',
  borderSpecular: 'rgba(255, 255, 255, 1.0)',
  heroBorder: 'rgba(0, 0, 0, 0.12)',
  textPrimary: '#000000',
  textSecondary: 'rgba(0, 0, 0, 0.64)',
  textMuted: 'rgba(0, 0, 0, 0.44)',
  accent: '#000000',
  onAccent: '#FFFFFF',
  primaryCta: '#000000',
  income: '#1F7A5A',
  expense: '#B54A40',
  lent: '#9A6F21',
  warning: '#9A6F21',
  danger: '#B54A40',
  info: '#404040',
  tabBarBg: 'rgba(255, 255, 255, 0.82)',
  tabActivePill: 'rgba(0, 0, 0, 0.08)',
  orbs: ['#C8C8C8', '#DCDCDC', '#BEBEBE'],
  orbOpacities: [0.7, 0.6, 0.56],
  backdropLineColor: 'rgba(0, 0, 0, 0.065)',
  backdropRibbonTint: 'rgba(255, 255, 255, 0.58)',
  glassIntensity: 38,
  scrim: 'rgba(0, 0, 0, 0.38)',
  onGradient: '#FFFFFF',
  chartRamp: [
    '#000000',
    '#1F7A5A',
    '#525252',
    '#9A6F21',
    '#B54A40',
    '#8C8C8C',
    '#C8C8C8',
  ],
};

export const darkGradients: ThemeGradients = {
  heroCard: [
    'rgba(255, 255, 255, 0.10)',
    'rgba(255, 255, 255, 0.05)',
    'rgba(255, 255, 255, 0.02)',
  ],
  aiSignature: ['#FFFFFF', '#D4D4D4', '#A3A3A3'],
  income: ['#6CC49B', '#4F9E7D'],
  expense: ['#E08578', '#B8665C'],
  warning: ['#D9B06A', '#B8904E'],
  primaryCta: ['#FFFFFF', '#E5E5E5'],
  specularSheen: [
    'rgba(255, 255, 255, 0.18)',
    'rgba(255, 255, 255, 0.04)',
    'rgba(255, 255, 255, 0.00)',
  ],
};

export const lightGradients: ThemeGradients = {
  heroCard: [
    'rgba(255, 255, 255, 0.94)',
    'rgba(255, 255, 255, 0.78)',
    'rgba(245, 245, 245, 0.72)',
  ],
  aiSignature: ['#171717', '#262626', '#404040'],
  income: ['#1F7A5A', '#2F9470'],
  expense: ['#B54A40', '#C96156'],
  warning: ['#9A6F21', '#B88732'],
  primaryCta: ['#000000', '#1A1A1A'],
  specularSheen: [
    'rgba(255, 255, 255, 0.9)',
    'rgba(255, 255, 255, 0.2)',
    'rgba(255, 255, 255, 0.0)',
  ],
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
  bottomListPadding: 124,
  minTouchTarget: 48,
  fabSize: 56,
} as const;

export const motion = {
  pressDuration: 120,
  microDuration: 180,
  transitionDuration: 260,
  durationFast: 120,
  durationBase: 200,
  durationSlow: 260,
  pressScaleCard: 0.985,
  pressScaleButton: 0.97,
  easeOut: Easing.bezier(0.23, 1, 0.32, 1),
  easeInOut: Easing.bezier(0.77, 0, 0.175, 1),
  springPress: {
    damping: 22,
    stiffness: 420,
    mass: 0.7,
  },
  springSnappy: {
    duration: 280,
    dampingRatio: 0.85,
  },
  springSheet: {
    duration: 300,
    dampingRatio: 0.86,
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
    fontSize: 11,
    lineHeight: 14,
    letterSpacing: 1.0,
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
