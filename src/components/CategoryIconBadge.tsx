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
  color: string;
}

/** Semantic groups: neutral slate by default, soft emerald/violet/amber/rose where meaningful. */
const CATEGORY_VISUALS: Record<string, CategoryVisual> = {
  Salary: { Icon: Briefcase, color: '#10B981' },
  Freelance: { Icon: Laptop, color: '#10B981' },
  Allowance: { Icon: Wallet, color: '#10B981' },
  Gift: { Icon: Gift, color: '#8B5CF6' },
  Groceries: { Icon: ShoppingCart, color: '#10B981' },
  Food: { Icon: Utensils, color: '#F59E0B' },
  Bills: { Icon: Receipt, color: '#F59E0B' },
  Health: { Icon: HeartPulse, color: '#F43F5E' },
  Shopping: { Icon: ShoppingBag, color: '#8B5CF6' },
  Entertainment: { Icon: Film, color: '#8B5CF6' },
  Transport: { Icon: Car, color: '#64748B' },
  Education: { Icon: GraduationCap, color: '#6366F1' },
  Other: { Icon: Tag, color: '#64748B' },
};

function hexToRgba(hex: string, alpha: number): string {
  const cleaned = hex.replace('#', '');
  if (cleaned.length !== 6) {
    return `rgba(100, 116, 139, ${alpha})`;
  }
  const r = parseInt(cleaned.slice(0, 2), 16);
  const g = parseInt(cleaned.slice(2, 4), 16);
  const b = parseInt(cleaned.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function getCategoryVisual(category: string): CategoryVisual {
  return CATEGORY_VISUALS[category] ?? CATEGORY_VISUALS.Other;
}

export interface CategoryIconBadgeProps {
  category: string;
  size?: number;
  iconSize?: number;
  style?: StyleProp<ViewStyle>;
}

/** Soft-tinted Lucide icon inside a crisp circular badge. */
export function CategoryIconBadge({
  category,
  size = 40,
  iconSize = 18,
  style,
}: CategoryIconBadgeProps) {
  const { theme } = useAppTheme();
  const { Icon, color } = getCategoryVisual(category);
  const isNeutral = color === '#64748B';

  const bgColor = isNeutral
    ? theme.colors.surfaceElevated
    : hexToRgba(color, theme.isDark ? 0.14 : 0.1);
  const borderColor = isNeutral
    ? theme.colors.border
    : hexToRgba(color, theme.isDark ? 0.24 : 0.18);
  const iconColor = isNeutral ? theme.colors.textSecondary : color;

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
