import { ArrowDownLeft, ArrowUpRight } from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, useReducedMotion } from 'react-native-reanimated';
import type { MonthTotals } from '../db/expenses';
import { AmountText } from './AmountText';
import { GlassCard } from './GlassCard';
import { useAppTheme } from './ThemeProvider';

export interface HomeHeroCardProps {
  totals: MonthTotals;
}

/**
 * Top Net Balance frosted glass card for Home with subtle IN/OUT pills.
 */
export function HomeHeroCard({ totals }: HomeHeroCardProps) {
  const { theme } = useAppTheme();
  const reducedMotion = useReducedMotion();

  return (
    <Animated.View
      entering={reducedMotion ? undefined : FadeInDown.duration(220)}
    >
      <GlassCard
        blur
        tintColors={theme.gradients.heroCard}
        radius={theme.radii.card}
        padding={theme.spacing.lg}
        style={styles.heroCard}
      >
        <Text
          style={[
            theme.typography.sectionLabel,
            styles.balanceLabel,
            { color: theme.colors.textSecondary },
          ]}
        >
          NET BALANCE
        </Text>
        <AmountText
          paise={totals.balance}
          tone={totals.balance < 0 ? 'expense' : 'neutral'}
          respectMask
          fit
          style={[theme.typography.hero, styles.balanceValue]}
        />
        <View style={styles.inOutRow}>
          <View
            style={[
              styles.statPill,
              {
                backgroundColor: theme.isDark
                  ? 'rgba(108, 196, 155, 0.09)'
                  : 'rgba(31, 122, 90, 0.06)',
                borderColor: theme.isDark
                  ? 'rgba(108, 196, 155, 0.22)'
                  : 'rgba(31, 122, 90, 0.18)',
              },
            ]}
          >
            <ArrowDownLeft
              size={14}
              color={theme.colors.income}
              strokeWidth={2.2}
            />
            <Text
              style={[
                theme.typography.sectionLabel,
                styles.inOutLabel,
                { color: theme.colors.textSecondary },
              ]}
            >
              IN
            </Text>
            <AmountText
              paise={totals.income}
              tone="income"
              respectMask
              fit
              style={[
                theme.typography.meta,
                styles.inOutValue,
                { fontFamily: theme.fonts.bold },
              ]}
            />
          </View>

          <View
            style={[
              styles.statPill,
              {
                backgroundColor: theme.isDark
                  ? 'rgba(224, 133, 120, 0.09)'
                  : 'rgba(181, 74, 64, 0.06)',
                borderColor: theme.isDark
                  ? 'rgba(224, 133, 120, 0.22)'
                  : 'rgba(181, 74, 64, 0.18)',
              },
            ]}
          >
            <ArrowUpRight
              size={14}
              color={theme.colors.expense}
              strokeWidth={2.2}
            />
            <Text
              style={[
                theme.typography.sectionLabel,
                styles.inOutLabel,
                { color: theme.colors.textSecondary },
              ]}
            >
              OUT
            </Text>
            <AmountText
              paise={totals.spent}
              tone="expense"
              respectMask
              fit
              style={[
                theme.typography.meta,
                styles.inOutValue,
                { fontFamily: theme.fonts.bold },
              ]}
            />
          </View>
        </View>
      </GlassCard>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  heroCard: {
    marginTop: 4,
    marginBottom: 8,
  },
  balanceLabel: {
    marginBottom: 4,
  },
  balanceValue: {
    letterSpacing: -0.8,
    marginBottom: 12,
  },
  inOutRow: {
    flexDirection: 'row',
    gap: 8,
  },
  statPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minWidth: 0,
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 14,
    borderWidth: 1,
  },
  inOutLabel: {
    fontSize: 11,
  },
  inOutValue: {
    flexShrink: 1,
  },
});
