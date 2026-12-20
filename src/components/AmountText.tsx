import { StyleSheet, Text, type StyleProp, type TextStyle } from 'react-native';
import { formatCompactINR, formatINR } from '../utils/money';
import { useTheme } from './ThemeProvider';

export type AmountTone = 'neutral' | 'income' | 'expense' | 'danger' | 'warning';

export interface AmountTextProps {
  /** Amount in integer paise. */
  paise: number;
  tone?: AmountTone;
  /** Prefix with `+`/`-` so colour is never the only signal. */
  signed?: boolean;
  /** Use compact Indian units (₹1.2K, ₹1.5L) instead of full rupees. */
  compact?: boolean;
  /** Render `₹••••` while the global privacy mask is on. Defaults to `true`. */
  respectMask?: boolean;
  /** Fit on one line, shrinking font with tight tracking for hero numbers. */
  fit?: boolean;
  style?: StyleProp<TextStyle>;
  accessibilityLabel?: string;
}

export function AmountText({
  paise,
  tone = 'neutral',
  signed = false,
  compact = false,
  respectMask = true,
  fit = false,
  style,
  accessibilityLabel,
}: AmountTextProps) {
  const { theme, privacyMask } = useTheme();

  const colorMap: Record<AmountTone, string> = {
    neutral: theme.colors.textPrimary,
    income: theme.colors.income,
    expense: theme.colors.expense,
    danger: theme.colors.danger,
    warning: theme.colors.warning,
  };

  const isMasked = respectMask && privacyMask;
  const formatter = compact ? formatCompactINR : formatINR;

  let displayValue: string;
  if (isMasked) {
    displayValue = '₹••••';
  } else if (signed) {
    const sign =
      tone === 'income'
        ? '+'
        : tone === 'expense' || tone === 'danger'
          ? '-'
          : paise < 0
            ? '-'
            : '+';
    displayValue = `${sign}${formatter(Math.abs(paise))}`;
  } else {
    displayValue = formatter(paise);
  }

  return (
    <Text
      numberOfLines={fit ? 1 : undefined}
      adjustsFontSizeToFit={fit}
      minimumFontScale={fit ? 0.6 : undefined}
      accessibilityLabel={
        accessibilityLabel ?? (isMasked ? 'Amount hidden' : undefined)
      }
      style={[
        styles.base,
        { fontFamily: theme.fonts.semiBold, color: colorMap[tone] },
        fit && styles.fit,
        style,
      ]}
    >
      {displayValue}
    </Text>
  );
}

const styles = StyleSheet.create({
  base: {
    fontVariant: ['tabular-nums'],
  },
  fit: {
    flexShrink: 1,
    letterSpacing: -0.8,
  },
});
