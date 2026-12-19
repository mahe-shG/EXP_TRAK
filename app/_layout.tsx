import { Stack } from 'expo-router';
import { SQLiteProvider } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import { ThemeProvider, useTheme } from '../src/components/ThemeProvider';
import { DB_NAME, migrate } from '../src/db/client';

function RootNavigator() {
  const { theme, isDark } = useTheme();

  return (
    <>
      <StatusBar style={isDark ? 'light' : 'dark'} />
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
