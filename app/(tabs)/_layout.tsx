import { BlurTargetView } from 'expo-blur';
import { router, Tabs } from 'expo-router';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentRef,
  type MutableRefObject,
} from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AmbientBackdrop, useAppTheme } from '../../src/components';
import { AiQuickAddModal } from '../../src/components/AiQuickAddModal';
import {
  FloatingTabBar,
  type FloatingTabBarBaseProps,
} from '../../src/components/FloatingTabBar';
import { AiQuickAddProvider } from '../../src/context/AiQuickAddContext';
import { BlurTargetProvider } from '../../src/context/BlurTargetContext';

function TabBarCapture({
  props,
  emitterRef,
  navigateToTabRef,
  descriptorsRef,
  onStateChange,
}: {
  props: FloatingTabBarBaseProps;
  emitterRef: MutableRefObject<FloatingTabBarBaseProps['emitter'] | null>;
  navigateToTabRef: MutableRefObject<
    FloatingTabBarBaseProps['navigateToTab'] | null
  >;
  descriptorsRef: MutableRefObject<
    FloatingTabBarBaseProps['descriptors'] | null
  >;
  onStateChange: (next: FloatingTabBarBaseProps['state']) => void;
}) {
  useEffect(() => {
    emitterRef.current = props.emitter;
    navigateToTabRef.current = props.navigateToTab;
    descriptorsRef.current = props.descriptors;
    onStateChange(props.state);
  }, [
    props.state,
    props.emitter,
    props.navigateToTab,
    props.descriptors,
    emitterRef,
    navigateToTabRef,
    descriptorsRef,
    onStateChange,
  ]);

  return null;
}

export default function TabsLayout() {
  const { theme } = useAppTheme();
  const insets = useSafeAreaInsets();
  const blurTargetRef = useRef<ComponentRef<typeof View> | null>(null);
  const [blurTargetReady, setBlurTargetReady] = useState(false);

  const [aiVisible, setAiVisible] = useState(false);
  const [aiSavedTick, setAiSavedTick] = useState(0);
  const [tabState, setTabState] = useState<
    FloatingTabBarBaseProps['state'] | null
  >(null);

  const emitterRef = useRef<FloatingTabBarBaseProps['emitter'] | null>(null);
  const navigateToTabRef = useRef<
    FloatingTabBarBaseProps['navigateToTab'] | null
  >(null);
  const descriptorsRef = useRef<
    FloatingTabBarBaseProps['descriptors'] | null
  >(null);

  const handleStateChange = useCallback(
    (next: FloatingTabBarBaseProps['state']) => {
      setTabState((prev) =>
        prev &&
        prev.index === next.index &&
        prev.routes[prev.index]?.key === next.routes[next.index]?.key &&
        prev.routes.length === next.routes.length
          ? prev
          : next
      );
    },
    []
  );

  const handleBlurTargetLayout = useCallback(() => {
    if (blurTargetRef.current !== null) {
      setBlurTargetReady(true);
    }
  }, []);

  const openAiQuickAdd = useCallback(() => {
    setAiVisible(true);
  }, []);

  const closeAiQuickAdd = useCallback(() => {
    setAiVisible(false);
  }, []);

  const handleSaved = useCallback(() => {
    setAiVisible(false);
    setAiSavedTick((t) => t + 1);
    router.navigate('/(tabs)');
  }, []);

  const renderTabBarCapture = useCallback(
    (props: FloatingTabBarBaseProps) => (
      <TabBarCapture
        props={props}
        emitterRef={emitterRef}
        navigateToTabRef={navigateToTabRef}
        descriptorsRef={descriptorsRef}
        onStateChange={handleStateChange}
      />
    ),
    [handleStateChange]
  );

  const canRenderFloatingBar =
    tabState !== null &&
    emitterRef.current !== null &&
    navigateToTabRef.current !== null &&
    descriptorsRef.current !== null;

  return (
    <BlurTargetProvider targetRef={blurTargetRef} isReady={blurTargetReady}>
      <AiQuickAddProvider openAiQuickAdd={openAiQuickAdd} savedTick={aiSavedTick}>
        <View style={[styles.root, { backgroundColor: theme.colors.bg }]}>
          {/* Dedicated sibling BlurTargetView wrapping ONLY AmbientBackdrop so no BlurView can recurse */}
          <BlurTargetView
            ref={blurTargetRef}
            onLayout={handleBlurTargetLayout}
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, { backgroundColor: theme.colors.bg }]}
          >
            <AmbientBackdrop />
          </BlurTargetView>

          <Tabs
            tabBar={renderTabBarCapture}
            screenOptions={{
              animation: 'fade',
              sceneStyle: { backgroundColor: 'transparent' },
              headerStyle: { backgroundColor: 'transparent' },
              headerTintColor: theme.colors.textPrimary,
              headerTitleStyle: {
                fontFamily: theme.fonts.bold,
                color: theme.colors.textPrimary,
                fontSize: 18,
                letterSpacing: -0.3,
              },
              headerShadowVisible: false,
            }}
          >
            <Tabs.Screen
              name="index"
              options={{ title: 'Home', headerShown: false }}
            />
            <Tabs.Screen name="lent" options={{ title: 'Lent' }} />
            <Tabs.Screen name="summary" options={{ title: 'Summary' }} />
            <Tabs.Screen name="settings" options={{ title: 'Settings' }} />
          </Tabs>

          {/* Sibling AFTER Tabs & BlurTargetView */}
          {canRenderFloatingBar ? (
            <FloatingTabBar
              state={tabState}
              emitter={emitterRef.current!}
              navigateToTab={navigateToTabRef.current!}
              descriptors={descriptorsRef.current!}
              insets={insets}
              onAiPress={openAiQuickAdd}
            />
          ) : null}

          {/* In-tree blurred overlay with Android BackHandler (no key remount so exit animation plays) */}
          <AiQuickAddModal
            visible={aiVisible}
            inline
            onRequestClose={closeAiQuickAdd}
            onSaved={handleSaved}
          />
        </View>
      </AiQuickAddProvider>
    </BlurTargetProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
