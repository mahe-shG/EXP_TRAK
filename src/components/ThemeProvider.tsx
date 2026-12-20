
import { useSQLiteContext } from 'expo-sqlite';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useColorScheme } from 'react-native';
import {
  getTheme,
  resolveIsDark,
  type AppTheme,
  type ThemeMode,
} from '../constants/theme';
import { getSetting, setSetting, SETTING_KEYS } from '../db/settings';

const THEME_MODES: readonly ThemeMode[] = ['dark', 'light', 'system'];

function isThemeMode(value: string | null): value is ThemeMode {
    return value !== null && (THEME_MODES as readonly string[]).includes(value);
}

export interface ThemeContextValue {
    theme: AppTheme;
    isDark: boolean;
    themeMode: ThemeMode;
    setThemeMode: (mode: ThemeMode) => void;
    toggleTheme: () => void;
    privacyMask: boolean;
    setPrivacyMask: (enabled: boolean) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export interface ThemeProviderProps {
    children: ReactNode;
}

/**
 * Loads persisted theme/privacy preferences from SQLite `settings`.
 * Defaults to stark `'dark'` mode with privacy mask off.
 */
export function ThemeProvider({ children }: ThemeProviderProps) {
    const db = useSQLiteContext();
    const systemScheme = useColorScheme();

    const [themeMode, setThemeModeState] = useState<ThemeMode>('dark');
    const [privacyMask, setPrivacyMaskState] = useState(false);

    useEffect(() => {
        let active = true;

        (async () => {
            try {
                const [storedMode, storedMask] = await Promise.all([
                    getSetting(db, SETTING_KEYS.THEME_MODE),
                    getSetting(db, SETTING_KEYS.PRIVACY_MASK),
                ]);

                if (!active) {
                    return;
                }
                if (isThemeMode(storedMode)) {
                    setThemeModeState(storedMode);
                }
                if (storedMask !== null) {
                    setPrivacyMaskState(storedMask === '1');
                }
            } catch (err) {
                if (__DEV__) {
                    console.warn('[ThemeProvider] Failed to load preferences', err);
                }
            }
        })();

        return () => {
            active = false;
        };
    }, [db]);

    const setThemeMode = useCallback(
        (mode: ThemeMode) => {
            setThemeModeState(mode);
            void setSetting(db, SETTING_KEYS.THEME_MODE, mode).catch(
                (err: unknown) => {
                    if (__DEV__) {
                        console.warn('[ThemeProvider] Failed to persist theme_mode', err);
                    }
                }
            );
        },
        [db]
    );

    const isDark = resolveIsDark(themeMode, systemScheme);

    const toggleTheme = useCallback(() => {
        setThemeMode(isDark ? 'light' : 'dark');
    }, [isDark, setThemeMode]);

    const setPrivacyMask = useCallback(
        (enabled: boolean) => {
            setPrivacyMaskState(enabled);
            void setSetting(db, SETTING_KEYS.PRIVACY_MASK, enabled ? '1' : '0').catch(
                (err: unknown) => {
                    if (__DEV__) {
                        console.warn('[ThemeProvider] Failed to persist privacy_mask', err);
                    }
                }
            );
        },
        [db]
    );

    const theme = useMemo(() => getTheme(isDark), [isDark]);

    const value = useMemo<ThemeContextValue>(
        () => ({
            theme,
            isDark,
            themeMode,
            setThemeMode,
            toggleTheme,
            privacyMask,
            setPrivacyMask,
        }),
        [theme, isDark, themeMode, setThemeMode, toggleTheme, privacyMask, setPrivacyMask]
    );

    return (
        <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
    );
}

export function useTheme(): ThemeContextValue {
    const context = useContext(ThemeContext);
    if (!context) {
        throw new Error('useTheme must be used within a ThemeProvider');
    }
    return context;
}

export const useAppTheme = useTheme;
