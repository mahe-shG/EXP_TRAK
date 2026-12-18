import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAppTheme } from '../constants/theme';

export interface SnackbarProps {
  visible: boolean;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  onDismiss?: () => void;
  durationMs?: number;
  bottomOffset?: number;
}

export function Snackbar({
  visible,
  message,
  actionLabel,
  onAction,
  onDismiss,
  durationMs = 5000,
  bottomOffset = 16,
}: SnackbarProps) {
  const theme = useAppTheme();

  useEffect(() => {
    if (!visible || !onDismiss || durationMs <= 0) {
      return;
    }
    const timer = setTimeout(onDismiss, durationMs);
    return () => clearTimeout(timer);
  }, [visible, onDismiss, durationMs]);

  if (!visible) {
    return null;
  }

  return (
    <View
      accessibilityLiveRegion="polite"
      style={[
        styles.container,
        {
          bottom: bottomOffset,
          left: theme.spacing.lg,
          right: theme.spacing.lg,
          borderRadius: theme.radii.control,
          backgroundColor: theme.isDark ? '#2A2F3B' : '#101828',
          paddingHorizontal: theme.spacing.lg,
        },
      ]}
    >
      <Text style={[theme.typography.body, styles.message]} numberOfLines={2}>
        {message}
      </Text>
      {actionLabel && onAction ? (
        <Pressable
          onPress={onAction}
          hitSlop={{ top: 4, bottom: 4, left: 8, right: 8 }}
          accessibilityRole="button"
          style={styles.actionButton}
        >
          <Text style={[theme.typography.body, styles.actionText]}>
            {actionLabel}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    elevation: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
  },
  message: {
    flex: 1,
    color: '#F2F4F7',
  },
  actionButton: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  actionText: {
    color: '#34B38A',
    fontWeight: '700',
    textTransform: 'uppercase',
  },
});
