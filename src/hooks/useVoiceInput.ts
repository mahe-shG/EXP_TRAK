import { isRunningInExpoGo } from 'expo';
import * as Haptics from 'expo-haptics';
import type {
  ExpoSpeechRecognitionErrorEvent,
  ExpoSpeechRecognitionModuleType,
  ExpoSpeechRecognitionResultEvent,
} from 'expo-speech-recognition/build/ExpoSpeechRecognitionModule.types';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';

export type VoiceInputStatus = 'idle' | 'starting' | 'listening' | 'error';

export interface UseVoiceInputOptions {
  lang?: string;
  onTranscript: (text: string, isFinal: boolean) => void;
}

export interface UseVoiceInputResult {
  isAvailable: boolean;
  isExpoGo: boolean;
  isListening: boolean;
  status: VoiceInputStatus;
  errorMessage: string | null;
  clearError: () => void;
  startListening: () => Promise<void>;
  stopListening: () => void;
  abortListening: () => void;
}

const CONTEXTUAL_STRINGS = [
  'chai',
  'auto',
  'UPI',
  'GPay',
  'PhonePe',
  'cash',
  'rupees',
  'mess',
  'dinner',
  'lunch',
  'petrol',
];

function lightHaptic(): void {
  if (Platform.OS === 'web') {
    return;
  }
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {
    // Ignore on devices without haptics.
  });
}

/**
 * Safely loads the native speech recognition module only when NOT in Expo Go or web.
 * Avoids any top-level runtime import that would crash Expo Go.
 */
function loadSpeechModule(): ExpoSpeechRecognitionModuleType | null {
  if (Platform.OS === 'web' || isRunningInExpoGo()) {
    return null;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const pkg = require('expo-speech-recognition') as {
      ExpoSpeechRecognitionModule?: ExpoSpeechRecognitionModuleType;
    };
    return pkg?.ExpoSpeechRecognitionModule ?? null;
  } catch {
    return null;
  }
}

function checkAvailability(
  mod: ExpoSpeechRecognitionModuleType | null
): boolean {
  if (!mod) {
    return false;
  }
  try {
    return Boolean(mod.isRecognitionAvailable());
  } catch {
    return false;
  }
}

function mapErrorMessage(error: ExpoSpeechRecognitionErrorEvent['error']): string | null {
  switch (error) {
    case 'aborted':
      return null;
    case 'not-allowed':
      return 'Microphone permission denied. Enable it in Settings.';
    case 'no-speech':
      return 'No speech detected. Try again.';
    case 'network':
      return 'Speech needs internet or an offline voice pack.';
    case 'too-many-requests':
      return 'Too many voice requests. Wait a moment and try again.';
    case 'service-not-allowed':
    case 'busy':
      return 'Voice service is unavailable right now. Try again.';
    default:
      return "Couldn't capture audio. Type or use keyboard mic.";
  }
}

export function useVoiceInput({
  lang = 'en-IN',
  onTranscript,
}: UseVoiceInputOptions): UseVoiceInputResult {
  const isExpoGo = useMemo(() => {
    if (Platform.OS === 'web') {
      return false;
    }
    try {
      return isRunningInExpoGo();
    } catch {
      return false;
    }
  }, []);

  const speechModule = useMemo(() => loadSpeechModule(), []);
  const isAvailable = useMemo(
    () => checkAvailability(speechModule),
    [speechModule]
  );

  const [status, setStatus] = useState<VoiceInputStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const statusRef = useRef<VoiceInputStatus>('idle');
  const sessionIdRef = useRef(0);
  const onTranscriptRef = useRef(onTranscript);
  onTranscriptRef.current = onTranscript;

  const setVoiceStatus = useCallback((next: VoiceInputStatus) => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  const clearError = useCallback(() => {
    setErrorMessage(null);
  }, []);

  useEffect(() => {
    if (!speechModule) {
      return;
    }

    const subs = [
      speechModule.addListener('start', () => {
        setVoiceStatus('listening');
        setErrorMessage(null);
      }),
      speechModule.addListener(
        'result',
        (event: ExpoSpeechRecognitionResultEvent) => {
          const text = event.results?.[0]?.transcript?.trim() ?? '';
          if (text) {
            onTranscriptRef.current(text, Boolean(event.isFinal));
          }
        }
      ),
      speechModule.addListener('end', () => {
        setVoiceStatus('idle');
      }),
      speechModule.addListener('nomatch', () => {
        setVoiceStatus('idle');
        setErrorMessage("Didn't catch that. Tap mic to try again.");
      }),
      speechModule.addListener(
        'error',
        (event: ExpoSpeechRecognitionErrorEvent) => {
          const msg = mapErrorMessage(event.error);
          if (msg !== null) {
            setErrorMessage(msg);
          }
          setVoiceStatus('idle');
        }
      ),
    ];

    return () => {
      try {
        speechModule.abort();
      } catch {
        // Ignore abort errors during unmount.
      }
      for (const sub of subs) {
        sub.remove();
      }
    };
  }, [speechModule, setVoiceStatus]);

  const startListening = useCallback(async (): Promise<void> => {
    if (!isAvailable || !speechModule) {
      setErrorMessage(
        isExpoGo
          ? 'Voice mic requires the APK / dev build. Use your keyboard mic for now.'
          : "Speech recognition isn't available on this device."
      );
      return;
    }

    if (statusRef.current === 'starting' || statusRef.current === 'listening') {
      return;
    }

    const sessionId = sessionIdRef.current + 1;
    sessionIdRef.current = sessionId;
    setErrorMessage(null);
    setVoiceStatus('starting');

    try {
      const result = await speechModule.requestPermissionsAsync();
      // Bail if abortListening() or a newer session ran while the OS dialog was open.
      if (sessionIdRef.current !== sessionId) {
        return;
      }
      if (!result.granted) {
        setVoiceStatus('idle');
        setErrorMessage('Microphone permission denied. Enable it in Settings.');
        return;
      }

      lightHaptic();

      speechModule.start({
        lang,
        interimResults: true,
        continuous: false,
        maxAlternatives: 1,
        contextualStrings: CONTEXTUAL_STRINGS,
      });
    } catch {
      setVoiceStatus('idle');
      setErrorMessage("Couldn't capture audio. Type or use keyboard mic.");
    }
  }, [isAvailable, isExpoGo, speechModule, lang, setVoiceStatus]);

  const stopListening = useCallback((): void => {
    if (!speechModule) {
      return;
    }
    lightHaptic();
    try {
      speechModule.stop();
    } catch {
      setVoiceStatus('idle');
    }
  }, [speechModule, setVoiceStatus]);

  const abortListening = useCallback((): void => {
    sessionIdRef.current += 1;
    if (speechModule) {
      try {
        speechModule.abort();
      } catch {
        // Ignore if not currently active.
      }
    }
    setVoiceStatus('idle');
  }, [speechModule, setVoiceStatus]);

  const isListening = status === 'listening' || status === 'starting';

  return {
    isAvailable,
    isExpoGo,
    isListening,
    status,
    errorMessage,
    clearError,
    startListening,
    stopListening,
    abortListening,
  };
}
