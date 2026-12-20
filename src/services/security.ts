import * as LocalAuthentication from 'expo-local-authentication';

export interface BiometricCapabilities {
  hasHardware: boolean;
  isEnrolled: boolean;
  /** True only when hardware exists and biometrics are enrolled. */
  available: boolean;
}

/**
 * Checks whether the device supports biometric authentication and has an
 * enrolled fingerprint/face. Native errors are treated as unavailable.
 */
export async function getBiometricCapabilities(): Promise<BiometricCapabilities> {
  try {
    const [hasHardware, isEnrolled] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
    ]);
    return {
      hasHardware,
      isEnrolled,
      available: hasHardware && isEnrolled,
    };
  } catch {
    return { hasHardware: false, isEnrolled: false, available: false };
  }
}

/**
 * Prompts for biometrics or device credential (PIN/pattern/passcode).
 * Callers should handle native errors as well as unsuccessful results.
 */
export async function authenticateAppLock(
  promptMessage = 'Unlock EXP TRAK'
): Promise<LocalAuthentication.LocalAuthenticationResult> {
  return LocalAuthentication.authenticateAsync({
    promptMessage,
    cancelLabel: 'Cancel',
    disableDeviceFallback: false,
  });
}
