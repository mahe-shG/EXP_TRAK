import type { ReactNode } from 'react';
import {
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useAppTheme } from '../constants/theme';
import { AppButton } from './AppButton';

export interface EmptyStateProps {
  title: string;
  message?: string;
  icon?: ReactNode;
  actionLabel?: string;
  onAction?: () => void;
  style?: StyleProp<ViewStyle>;
}

export function EmptyState({
  title,
  message,
  icon,
  actionLabel,
  onAction,
  style,
}: EmptyStateProps) {
  const theme = useAppTheme();

  return (
    <View style={[styles.container, { padding: theme.spacing.xxl }, style]}>
      {icon ? (
        <View style={{ marginBottom: theme.spacing.md }}>{icon}</View>
      ) : null}
      <Text
        style={[
          theme.typography.cardHeader,
          styles.textCenter,
          { color: theme.colors.textPrimary, marginBottom: theme.spacing.xs },
        ]}
      >
        {title}
      </Text>
      {message ? (
        <Text
          style={[
            theme.typography.meta,
            styles.textCenter,
            { color: theme.colors.textSecondary },
          ]}
        >
          {message}
        </Text>
      ) : null}
      {actionLabel && onAction ? (
        <AppButton
          label={actionLabel}
          onPress={onAction}
          style={{ marginTop: theme.spacing.lg, minWidth: 160 }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  textCenter: {
    textAlign: 'center',
  },
});
