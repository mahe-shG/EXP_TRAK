import { Clipboard, Platform } from 'react-native';

/**
 * Isolated clipboard helper so UI components do not import React Native's
 * deprecated `Clipboard` API directly.
 *
 * Once `expo-clipboard` is installed (`npx expo install expo-clipboard`),
 * replace the native branch below with `await ExpoClipboard.setStringAsync(text)`.
 */
export async function copyTextToClipboard(text: string): Promise<void> {
  if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
    await navigator.clipboard.writeText(text);
    return;
  }
  Clipboard.setString(text);
}
