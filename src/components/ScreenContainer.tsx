import type { ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { layout } from '../constants/theme';
import { useTheme } from './ThemeProvider';

export interface ScreenContainerProps {
  children: ReactNode;
  /** Wrap content in a `ScrollView` (use `false` for screens with a VirtualizedList). */
  scrollable?: boolean;
  /** Lift content above the keyboard. Use on form screens. */
  keyboardAware?: boolean;
  /** Reserve bottom space so a FAB or floating tab bar never covers the last item. */
  hasFabOrTabs?: boolean;
  /** Apply the 16dp horizontal screen padding. Defaults to `true`. */
  padded?: boolean;
  /** Let the ambient Skia backdrop show through (use inside tab screens). */
  transparent?: boolean;
  edges?: readonly Edge[];
  style?: StyleProp<ViewStyle>;
  contentContainerStyle?: StyleProp<ViewStyle>;
}

const DEFAULT_EDGES: readonly Edge[] = ['top', 'left', 'right'];

export function ScreenContainer({
  children,
  scrollable = false,
  keyboardAware = false,
  hasFabOrTabs = false,
  padded = true,
  transparent = false,
  edges = DEFAULT_EDGES,
  style,
  contentContainerStyle,
}: ScreenContainerProps) {
  const { theme } = useTheme();

  const horizontalPadding = padded ? layout.screenPadding : 0;
  const bottomPadding = hasFabOrTabs
    ? layout.bottomListPadding
    : theme.spacing.lg;

  const content = scrollable ? (
    <ScrollView
      style={styles.flex}
      contentContainerStyle={[
        styles.scrollContent,
        { paddingHorizontal: horizontalPadding, paddingBottom: bottomPadding },
        contentContainerStyle,
      ]}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      {children}
    </ScrollView>
  ) : (
    <View
      style={[
        styles.flex,
        { paddingHorizontal: horizontalPadding },
        contentContainerStyle,
      ]}
    >
      {children}
    </View>
  );

  return (
    <SafeAreaView
      edges={edges}
      style={[
        styles.flex,
        { backgroundColor: transparent ? 'transparent' : theme.colors.bg },
        style,
      ]}
    >
      {keyboardAware ? (
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          {content}
        </KeyboardAvoidingView>
      ) : (
        content
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
  },
});
