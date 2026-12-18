import { useEffect } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { layout, radii, spacing } from '../constants/theme';
import { useTheme } from './ThemeProvider';

export interface SnackbarProps {
  visible: boolean;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  /** Called when the auto-dismiss timer fires. Omit to manage dismissal yourself. */
  onDismiss?: () => void;
  /** Auto-dismiss delay in ms. `0` disables the timer. */
  durationMs?: number;
  /** Distance from the bottom of the screen container. */
  bottomOffset?: number;
  style?: StyleProp<ViewStyle>;
}

export function Snackbar({
  visible,
  message,
  actionLabel,
  onAction,
  onDismiss,
  durationMs = 5000,
  bottomOffset = spacing.lg,
  style,
}: SnackbarProps) {
  const { theme } = useTheme();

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
      accessibilityRole="alert"
      style={[
        styles.container,
        {
          bottom: bottomOffset,
          borderRadius: radii.control,
          backgroundColor: theme.colors.surfaceElevated,
          borderColor: theme.colors.border,
          paddingLeft: spacing.lg,
        },
        style,
      ]}
    >
      <Text
        style={[theme.typography.body, styles.message, { color: theme.colors.textPrimary }]}
        numberOfLines={2}
      >
        {message}
      </Text>
      {actionLabel && onAction ? (
        <Pressable
          onPress={onAction}
          hitSlop={{ top: 4, bottom: 4, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
          style={styles.actionButton}
        >
          <Text
            style={[
              theme.typography.body,
              styles.actionText,
              { color: theme.colors.accent },
            ]}
          >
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
    left: spacing.lg,
    right: spacing.lg,
    minHeight: layout.minTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    borderWidth: 1,
    elevation: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
  },
  message: {
    flex: 1,
    paddingVertical: spacing.sm,
  },
  actionButton: {
    minHeight: layout.minTouchTarget,
    minWidth: layout.minTouchTarget,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
  },
  actionText: {
    fontWeight: '700',
    textTransform: 'uppercase',
  },
});
