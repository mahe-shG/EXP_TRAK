import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { layout, motion, radii } from '../constants/theme';
import { useAppTheme } from './ThemeProvider';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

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
  const reducedMotion = useReducedMotion();
  const scale = useSharedValue(1);
  const isDisabled = disabled || loading;

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const isGradient = variant === 'primary' || variant === 'ai';
  const gradientColors =
    variant === 'ai'
      ? theme.gradients.aiSignature
      : theme.gradients.primaryCta;

  const backgroundColor =
    variant === 'destructive'
      ? theme.colors.danger
      : variant === 'secondary'
        ? theme.colors.surfaceElevated
        : 'transparent';

  const borderColor =
    variant === 'secondary'
      ? theme.colors.border
      : variant === 'destructive'
        ? theme.colors.danger
        : 'transparent';

  const textColor =
    variant === 'primary' || variant === 'ai' || variant === 'destructive'
      ? '#FFFFFF'
      : variant === 'ghost'
        ? theme.colors.accent
        : theme.colors.textPrimary;

  const handlePress = () => {
    if (Platform.OS !== 'web') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {
        // Ignore on devices without haptics.
      });
    }
    onPress();
  };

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
      onPress={handlePress}
      onPressIn={() => {
        if (!isDisabled && !reducedMotion) {
          scale.value = withSpring(motion.pressScaleButton, motion.springPress);
        }
      }}
      onPressOut={() => {
        if (!reducedMotion) {
          scale.value = withSpring(1, motion.springPress);
        }
      }}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      style={[
        styles.button,
        {
          backgroundColor,
          borderColor,
          borderWidth: variant === 'secondary' ? 1 : 0,
          borderRadius: radii.control,
          opacity: isDisabled ? 0.45 : 1,
        },
        animatedStyle,
        style,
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
