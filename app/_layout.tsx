import * as Notifications from 'expo-notifications';
import { router, Stack } from 'expo-router';
import { SQLiteProvider, useSQLiteContext } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { ThemeProvider, useTheme } from '../src/components/ThemeProvider';
import { DB_NAME, migrate } from '../src/db/client';
import { runRecurringCatchUp } from '../src/db/recurring';
import {
  configureNotificationHandler,
  safeRefreshReminders,
} from '../src/services/notifications';

configureNotificationHandler();

function NotificationBridge() {
  const db = useSQLiteContext();
  const lastResponse = Notifications.useLastNotificationResponse();
  const handledIdRef = useRef<string | null>(null);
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
          headerStyle: { backgroundColor: theme.colors.surface },
          headerTintColor: theme.colors.textPrimary,
          headerTitleStyle: { color: theme.colors.textPrimary },
        }}
      >
        <Stack.Screen name="(tabs)" />
        <Stack.Screen
          name="add-lend"
          options={{ headerShown: true, title: 'Add Lend / Borrow' }}
        />
        <Stack.Screen
          name="person/[id]"
          options={{ headerShown: true, title: 'Ledger' }}
        />
        <Stack.Screen
          name="recurring"
          options={{ headerShown: true, title: 'Recurring Rules' }}
        />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  return (
    <SQLiteProvider databaseName={DB_NAME} onInit={migrate}>
      <ThemeProvider>
        <RootNavigator />
      </ThemeProvider>
    </SQLiteProvider>
  );
}
