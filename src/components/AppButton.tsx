import { LinearGradient } from 'expo-linear-gradient';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { layout, radii } from '../constants/theme';
import { AnimatedPressable } from './AnimatedPressable';
import { useAppTheme } from './ThemeProvider';

export type AppButtonVariant =
  | 'primary'
  | 'ai'
  | 'secondary'
  | 'destructive'
  | 'ghost';

export interface AppButtonProps {
  label: string;
  onPress: () => void;
  variant?: AppButtonVariant;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}

export function AppButton({
  label,
  onPress,
  variant = 'primary',
  loading = false,
  disabled = false,
  style,
  accessibilityLabel,
}: AppButtonProps) {
  const { theme } = useAppTheme();
  const isDisabled = disabled || loading;

  const isGradient = variant === 'primary' || variant === 'ai';
  const gradientColors =
    variant === 'ai'
      ? theme.gradients.aiSignature
      : theme.gradients.primaryCta;

  const backgroundColor =
    variant === 'destructive'
      ? theme.isDark
        ? '#1A1A1A'
        : '#171717'
      : variant === 'secondary'
        ? theme.colors.surfaceElevated
        : 'transparent';

  const borderColor =
    variant === 'secondary'
      ? theme.colors.border
      : variant === 'destructive'
        ? theme.isDark
          ? 'rgba(255, 255, 255, 0.36)'
          : '#000000'
        : 'transparent';

  const textColor =
    variant === 'primary'
      ? theme.colors.onAccent
      : variant === 'ai'
        ? theme.colors.onGradient
        : variant === 'destructive'
          ? '#FFFFFF'
          : variant === 'ghost'
            ? theme.colors.accent
            : theme.colors.textPrimary;

  const innerContent = loading ? (
    <ActivityIndicator size="small" color={textColor} />
  ) : (
    <Text
      style={[
        theme.typography.body,
        styles.label,
        { fontFamily: theme.fonts.semiBold, color: textColor },
      ]}
    >
      {label}
    </Text>
  );

  return (
    <AnimatedPressable
      onPress={onPress}
      disabled={isDisabled}
      haptic={isDisabled ? 'none' : 'light'}
      pressScale={theme.motion.pressScaleButton}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      style={style}
      contentStyle={[
        styles.button,
        {
          backgroundColor,
          borderColor,
          borderWidth:
            variant === 'secondary' || variant === 'destructive' ? 1 : 0,
          borderRadius: radii.control,
          opacity: isDisabled ? 0.45 : 1,
        },
      ]}
    >
      {isGradient ? (
        <LinearGradient
          colors={gradientColors}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[StyleSheet.absoluteFill, styles.gradientFill]}
        />
      ) : null}
      <View style={styles.contentRow}>{innerContent}</View>
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: layout.minTouchTarget,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  gradientFill: {
    borderRadius: radii.control,
  },
  contentRow: {
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontWeight: '600',
  },
});
