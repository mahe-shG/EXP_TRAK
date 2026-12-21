import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  useFonts,
} from '@expo-google-fonts/plus-jakarta-sans';
import * as Notifications from 'expo-notifications';
import { router, Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { SQLiteProvider, useSQLiteContext } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState, Platform, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { AppButton, ErrorBoundary } from '../src/components';
import { ThemeProvider, useTheme } from '../src/components/ThemeProvider';
import { layout, spacing } from '../src/constants/theme';
import { DB_NAME, migrate } from '../src/db/client';
import { runRecurringCatchUp } from '../src/db/recurring';
import { getSetting, SETTING_KEYS } from '../src/db/settings';
import {
  configureNotificationHandler,
  safeRefreshReminders,
} from '../src/services/notifications';
import { authenticateAppLock } from '../src/services/security';

if (Platform.OS !== 'web') {
  configureNotificationHandler();
  void SplashScreen.preventAutoHideAsync().catch(() => {
    // Ignore if splash screen is already prevented or unavailable.
  });
}

const LOCK_BACKGROUND_TIMEOUT_MS = 30_000;

function NativeNotificationListener() {
  const lastResponse = Notifications.useLastNotificationResponse();
  const handledIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!lastResponse) {
      return;
    }
    const id = lastResponse.notification.request.identifier;
    if (handledIdRef.current === id) {
      return;
    }
    handledIdRef.current = id;

    const data = lastResponse.notification.request.content.data as
      | { route?: unknown; personId?: unknown }
      | undefined;

    if (
      data?.route === '/person/[id]' &&
      data.personId !== undefined &&
      data.personId !== null &&
      String(data.personId).length > 0
    ) {
      router.navigate({
        pathname: '/person/[id]',
        params: { id: String(data.personId) },
      });
    } else {
      router.navigate('/(tabs)');
    }
  }, [lastResponse]);

  return null;
}

function NotificationBridge() {
  const db = useSQLiteContext();
  const appStateRef = useRef<string | null | undefined>(AppState.currentState);
  const catchUpStartedRef = useRef(false);

  useEffect(() => {
    if (catchUpStartedRef.current) {
      return;
    }
    catchUpStartedRef.current = true;
    void (async () => {
      try {
        const result = await runRecurringCatchUp(db);
        if (__DEV__ && result.insertedCount > 0) {
          console.log(
            '[Recurring] Generated entries on startup:',
            result.insertedCount
          );
        }
      } catch (err) {
        console.warn('[Recurring] Startup catch-up failed', err);
      }
    })();
  }, [db]);

  useEffect(() => {
    if (Platform.OS === 'web') {
      return;
    }
    safeRefreshReminders(db);

    const sub = AppState.addEventListener('change', (nextState) => {
      if (
        appStateRef.current?.match(/inactive|background/) &&
        nextState === 'active'
      ) {
        safeRefreshReminders(db);
      }
      appStateRef.current = nextState;
    });

    return () => {
      sub.remove();
    };
  }, [db]);

  if (Platform.OS === 'web') {
    return null;
  }

  return <NativeNotificationListener />;
}

function AppLockGate({ children }: { children: ReactNode }) {
  const db = useSQLiteContext();
  const { theme } = useTheme();
  const [lockEnabled, setLockEnabled] = useState(false);
  const [locked, setLocked] = useState(false);
  const [statusMessage, setStatusMessage] = useState(
    'Authenticate to unlock EXP TRAK.'
  );
  const [isAuthenticating, setIsAuthenticating] = useState(false);

  const mountedRef = useRef(true);
  const isAuthenticatingRef = useRef(false);
  const lockEnabledRef = useRef(false);
  const appStateRef = useRef<string | null | undefined>(AppState.currentState);
  const backgroundedAtRef = useRef<number | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const unlock = useCallback(async () => {
    if (isAuthenticatingRef.current) {
      return;
    }
    if (!lockEnabledRef.current) {
      setLocked(false);
      return;
    }

    isAuthenticatingRef.current = true;
    setIsAuthenticating(true);
    setStatusMessage('Waiting for authentication…');

    try {
      const result = await authenticateAppLock('Unlock EXP TRAK');
      if (!mountedRef.current) {
        return;
      }
      if (result.success) {
        setLocked(false);
        setStatusMessage('Authenticate to unlock EXP TRAK.');
      } else if (result.error === 'user_cancel') {
        setStatusMessage('Authentication cancelled. Tap Unlock to try again.');
      } else {
        setStatusMessage('Authentication failed. Tap Unlock to try again.');
      }
    } catch (err) {
      if (__DEV__) {
        console.warn('[AppLock] Authentication failed', err);
      }
      if (mountedRef.current) {
        setStatusMessage(
          'Authentication is unavailable. Tap Unlock to try again.'
        );
      }
    } finally {
      isAuthenticatingRef.current = false;
      if (mountedRef.current) {
        setIsAuthenticating(false);
      }
    }
  }, []);

  // Cold launch: read the persisted flag and lock immediately when enabled.
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const value = await getSetting(db, SETTING_KEYS.APP_LOCK_ENABLED);
        if (!active) {
          return;
        }
        const enabled = value === '1';
        lockEnabledRef.current = enabled;
        setLockEnabled(enabled);
        if (enabled) {
          setLocked(true);
          setStatusMessage('Authenticate to unlock EXP TRAK.');
        }
      } catch (err) {
        if (__DEV__) {
          console.warn('[AppLock] Failed to load app lock setting', err);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [db]);

  // Prompt once whenever the lock engages. Cancel/failure leaves the overlay
  // visible and waits for the explicit Unlock button (no auto retry loop).
  useEffect(() => {
    if (!lockEnabled || !locked) {
      return;
    }
    void unlock();
  }, [lockEnabled, locked, unlock]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      const prevState = appStateRef.current;
      appStateRef.current = nextState;

      if (nextState === 'background' || nextState === 'inactive') {
        if (
          !isAuthenticatingRef.current &&
          (prevState === 'active' || prevState === 'unknown' || !prevState)
        ) {
          backgroundedAtRef.current = Date.now();
        }
        return;
      }

      if (nextState !== 'active') {
        return;
      }

      const backgroundedAt = backgroundedAtRef.current;
      backgroundedAtRef.current = null;
      const shouldLock =
        backgroundedAt !== null &&
        Date.now() - backgroundedAt > LOCK_BACKGROUND_TIMEOUT_MS;

      void (async () => {
        try {
          const value = await getSetting(db, SETTING_KEYS.APP_LOCK_ENABLED);
          if (!mountedRef.current) {
            return;
          }
          const enabled = value === '1';
          lockEnabledRef.current = enabled;
          setLockEnabled(enabled);

          if (!enabled) {
            setLocked(false);
            return;
          }
          if (shouldLock && !isAuthenticatingRef.current) {
            setLocked(true);
          }
        } catch (err) {
          if (__DEV__) {
            console.warn('[AppLock] Failed to re-check app lock', err);
          }
        }
      })();
    });

    return () => {
      sub.remove();
    };
  }, [db]);

  return (
    <View style={styles.gateRoot}>
      {children}
      {locked ? (
        <View
          style={[
            styles.lockOverlay,
            {
              backgroundColor: theme.colors.bg,
              paddingHorizontal: theme.layout.screenPadding,
            },
          ]}
          accessibilityViewIsModal
        >
          <Text
            style={[
              theme.typography.title,
              styles.lockTitle,
              { color: theme.colors.textPrimary },
            ]}
          >
            EXP TRAK is locked
          </Text>
          <Text
            style={[
              theme.typography.body,
              styles.lockMessage,
              { color: theme.colors.textSecondary },
            ]}
          >
            {statusMessage}
          </Text>
          <AppButton
            label="Unlock"
            onPress={() => {
              void unlock();
            }}
            loading={isAuthenticating}
            disabled={isAuthenticating}
            accessibilityLabel="Unlock EXP TRAK"
            style={styles.unlockButton}
          />
        </View>
      ) : null}
    </View>
  );
}

function RootNavigator() {
  const { theme, isDark } = useTheme();

  return (
    <>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <NotificationBridge />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: theme.colors.bg },
          headerStyle: { backgroundColor: theme.colors.bg },
          headerShadowVisible: false,
          headerTintColor: theme.colors.textPrimary,
          headerTitleStyle: {
            fontFamily: theme.fonts.bold,
            color: theme.colors.textPrimary,
          },
        }}
      >
        <Stack.Screen name="(tabs)" />
        <Stack.Screen
          name="add-expense"
          options={{
            headerShown: false,
            animation: 'slide_from_right',
            contentStyle: { backgroundColor: theme.colors.bg },
          }}
        />
        <Stack.Screen
          name="add-lend"
          options={{
            headerShown: true,
            title: 'Add Lend / Borrow',
            animation: 'slide_from_right',
            contentStyle: { backgroundColor: theme.colors.bg },
          }}
        />
        <Stack.Screen
          name="person/[id]"
          options={{
            headerShown: true,
            title: 'Ledger',
            animation: 'slide_from_right',
          }}
        />
        <Stack.Screen
          name="recurring"
          options={{
            headerShown: true,
            title: 'Recurring Rules',
            animation: 'slide_from_right',
          }}
        />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
  });

  useEffect(() => {
    if ((fontsLoaded || fontError) && Platform.OS !== 'web') {
      void SplashScreen.hideAsync().catch(() => {
        // Ignore if splash screen is already hidden.
      });
    }
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError && Platform.OS !== 'web') {
    return null;
  }

  return (
    <ErrorBoundary>
      <GestureHandlerRootView style={styles.gateRoot}>
        <SQLiteProvider databaseName={DB_NAME} onInit={migrate}>
          <ThemeProvider>
            <AppLockGate>
              <RootNavigator />
            </AppLockGate>
          </ThemeProvider>
        </SQLiteProvider>
      </GestureHandlerRootView>
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  gateRoot: {
    flex: 1,
  },
  lockOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: layout.minTouchTarget,
  },
  lockTitle: {
    textAlign: 'center',
  },
  lockMessage: {
    textAlign: 'center',
    marginTop: spacing.md,
  },
  unlockButton: {
    marginTop: spacing.xxl,
    alignSelf: 'stretch',
    minHeight: layout.minTouchTarget,
  },
});
