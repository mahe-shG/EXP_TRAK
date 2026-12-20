import { MinusCircle } from 'lucide-react-native';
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
  icon?: ReactNode;
  tintColor?: string;
  actionLabel?: string;
  onAction?: () => void;
  style?: StyleProp<ViewStyle>;
}

export function EmptyState({
  title,
  subtitle,
  icon,
  actionLabel,
  onAction,
  style,
}: EmptyStateProps) {
  const { theme } = useTheme();

  return (
    <View
      style={[
        styles.container,
        { paddingVertical: spacing.xxl, paddingHorizontal: spacing.xl },
        style,
      ]}
    >
      <View
        style={[
          styles.symbol,
          {
            backgroundColor: theme.colors.surfaceElevated,
            borderColor: theme.colors.border,
          },
        ]}
        accessible={false}
        importantForAccessibility="no"
      >
        {icon ?? (
          <MinusCircle
            size={24}
            color={theme.colors.textSecondary}
            strokeWidth={1.75}
          />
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
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  centerText: {
    textAlign: 'center',
  },
});
