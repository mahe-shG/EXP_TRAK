import { Stack } from 'expo-router';
import { SQLiteProvider } from 'expo-sqlite';
import { DB_NAME, migrate } from '../src/db/client';

export default function RootLayout() {
  return (
    <SQLiteProvider databaseName={DB_NAME} onInit={migrate}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
      </Stack>
    </SQLiteProvider>
  );
}
