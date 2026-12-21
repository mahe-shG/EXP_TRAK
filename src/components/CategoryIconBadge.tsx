import {
  Briefcase,
  Car,
  Film,
  Gift,
  GraduationCap,
  HeartPulse,
  Laptop,
  Receipt,
  ShoppingBag,
  ShoppingCart,
  Tag,
  Utensils,
  Wallet,
  type LucideIcon,
} from 'lucide-react-native';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useAppTheme } from './ThemeProvider';

interface CategoryVisual {
  Icon: LucideIcon;
  filled?: boolean;
}

/** Pure monochrome icon badges: filled for income, crisp frosted outline for expenses. */
const CATEGORY_VISUALS: Record<string, CategoryVisual> = {
  Salary: { Icon: Briefcase, filled: true },
  Freelance: { Icon: Laptop, filled: true },
  Allowance: { Icon: Wallet, filled: true },
  Gift: { Icon: Gift, filled: true },
  Groceries: { Icon: ShoppingCart },
  Food: { Icon: Utensils },
  Bills: { Icon: Receipt },
  Health: { Icon: HeartPulse },
  Shopping: { Icon: ShoppingBag },
  Entertainment: { Icon: Film },
  Transport: { Icon: Car },
  Education: { Icon: GraduationCap },
  Other: { Icon: Tag },
};

export function getCategoryVisual(category: string): CategoryVisual {
  return CATEGORY_VISUALS[category] ?? CATEGORY_VISUALS.Other;
}

export interface CategoryIconBadgeProps {
  category: string;
  size?: number;
  iconSize?: number;
  style?: StyleProp<ViewStyle>;
}

/** Pure B&W Lucide icon inside a circular frosted badge. */
export function CategoryIconBadge({
  category,
  size = 40,
  iconSize = 18,
  style,
}: CategoryIconBadgeProps) {
  const { theme } = useAppTheme();
  const { Icon, filled } = getCategoryVisual(category);

  const bgColor = filled
    ? theme.colors.primaryCta
    : theme.colors.surfaceElevated;
  const borderColor = filled
    ? theme.colors.primaryCta
    : theme.colors.border;
  const iconColor = filled
    ? theme.colors.onAccent
    : theme.colors.textPrimary;

  return (
    <View
      accessible={false}
      importantForAccessibility="no"
      style={[
        styles.badge,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: bgColor,
          borderColor,
        },
        style,
      ]}
    >
      <Icon size={iconSize} color={iconColor} strokeWidth={1.8} />
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
