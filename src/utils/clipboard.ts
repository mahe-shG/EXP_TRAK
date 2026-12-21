import * as ExpoClipboard from 'expo-clipboard';
import { Platform } from 'react-native';

/**
 * Copies plain text to the system clipboard using `expo-clipboard` on native
 * (with Web Clipboard API fallback on web).
 */
export async function copyTextToClipboard(text: string): Promise<void> {
  if (
    Platform.OS === 'web' &&
    typeof navigator !== 'undefined' &&
    navigator.clipboard
  ) {
    await navigator.clipboard.writeText(text);
    return;
  }
  await ExpoClipboard.setStringAsync(text);
}
