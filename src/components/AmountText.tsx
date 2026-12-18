import { StyleSheet, Text, type StyleProp, type TextStyle } from 'react-native';
import { useAppTheme } from '../constants/theme';
import { formatCompactINR, formatINR } from '../utils/money';

export type AmountTone =
  | 'default'
  | 'income'
  | 'expense'
  | 'warning'
  | 'danger'
  | 'accent'
  | 'muted';

export interface AmountTextProps {
  paise: number;
  tone?: AmountTone;
  compact?: boolean;
  showSign?: boolean;
  masked?: boolean;
  style?: StyleProp<TextStyle>;
}

export function AmountText({
  paise,
  tone = 'default',
  compact = false,
  showSign = false,
  masked = false,
  style,
}: AmountTextProps) {
  const theme = useAppTheme();

  const colorMap: Record<AmountTone, string> = {
    default: theme.colors.textPrimary,
    income: theme.colors.income,
    expense: theme.colors.expense,
    warning: theme.colors.warning,
    danger: theme.colors.danger,
    accent: theme.colors.accent,
    muted: theme.colors.textSecondary,
  };

  let displayValue: string;
  if (masked) {
    displayValue = '₹••••';
  } else {
    const formatted = compact ? formatCompactINR(paise) : formatINR(paise);
    if (showSign && paise >= 0 && tone === 'income') {
      displayValue = `+${formatted}`;
    } else if (showSign && paise >= 0 && (tone === 'expense' || tone === 'danger')) {
      displayValue = `-${formatted}`;
    } else {
      displayValue = formatted;
    }
  }

  return (
    <Text
      style={[
        styles.tabular,
        { color: colorMap[tone] },
        style,
      ]}
    >
      {displayValue}
    </Text>
  );
}

const styles = StyleSheet.create({
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
