import { Wallet } from 'lucide-react-native';
import type { ReactNode } from 'react';
import {
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { spacing } from '../constants/theme';
import { AppButton } from './AppButton';
import { useTheme } from './ThemeProvider';

export interface EmptyStateProps {
  title: string;
  subtitle?: string;
  /** Optional custom Lucide icon/node; defaults to Wallet inside a tinted circle. */
  icon?: ReactNode;
  /** Accent tint for the icon circle (hex color). Defaults to `theme.colors.accent`. */
  tintColor?: string;
  actionLabel?: string;
  onAction?: () => void;
  style?: StyleProp<ViewStyle>;
}

function hexToRgba(hex: string, alpha: number): string {
  const cleaned = hex.replace('#', '');
  if (cleaned.length !== 6) {
    return `rgba(16, 185, 129, ${alpha})`;
  }
  const r = parseInt(cleaned.slice(0, 2), 16);
  const g = parseInt(cleaned.slice(2, 4), 16);
  const b = parseInt(cleaned.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function EmptyState({
  title,
  subtitle,
  icon,
  tintColor,
  actionLabel,
  onAction,
  style,
}: EmptyStateProps) {
  const { theme } = useTheme();
  const resolvedTint = tintColor ?? theme.colors.accent;
  const circleBg = hexToRgba(resolvedTint, theme.isDark ? 0.14 : 0.12);

  return (
    <View
      style={[
        styles.container,
        { paddingVertical: spacing.xxl, paddingHorizontal: spacing.xl },
        style,
      ]}
    >
      <View
        style={[styles.symbol, { backgroundColor: circleBg }]}
        accessible={false}
        importantForAccessibility="no"
      >
        {icon ?? (
          <Wallet size={26} color={resolvedTint} strokeWidth={1.8} />
        )}
      </View>

      <Text
        style={[
          theme.typography.section,
          styles.centerText,
          { color: theme.colors.textPrimary },
        ]}
      >
        {title}
      </Text>

      {subtitle ? (
        <Text
          style={[
            theme.typography.meta,
            styles.centerText,
            { color: theme.colors.textSecondary, marginTop: spacing.xs },
          ]}
        >
          {subtitle}
        </Text>
      ) : null}

      {actionLabel && onAction ? (
        <AppButton
          label={actionLabel}
          onPress={onAction}
          style={{ marginTop: spacing.lg, minWidth: 160 }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  symbol: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  centerText: {
    textAlign: 'center',
  },
});
