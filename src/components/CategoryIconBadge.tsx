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
import { useTheme } from './ThemeProvider';

interface CategoryVisual {
  Icon: LucideIcon;
  color: string;
}

const CATEGORY_VISUALS: Record<string, CategoryVisual> = {
  Food: { Icon: Utensils, color: '#F97316' },
  Transport: { Icon: Car, color: '#38BDF8' },
  Groceries: { Icon: ShoppingCart, color: '#10B981' },
  Bills: { Icon: Receipt, color: '#F59E0B' },
  Shopping: { Icon: ShoppingBag, color: '#EC4899' },
  Health: { Icon: HeartPulse, color: '#F43F5E' },
  Entertainment: { Icon: Film, color: '#A855F7' },
  Education: { Icon: GraduationCap, color: '#6366F1' },
  Salary: { Icon: Briefcase, color: '#10B981' },
  Allowance: { Icon: Wallet, color: '#14B8A6' },
  Freelance: { Icon: Laptop, color: '#38BDF8' },
  Gift: { Icon: Gift, color: '#F472B6' },
  Other: { Icon: Tag, color: '#94A3B8' },
};

function hexToRgba(hex: string, alpha: number): string {
  const cleaned = hex.replace('#', '');
  if (cleaned.length !== 6) {
    return `rgba(148, 163, 184, ${alpha})`;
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

export function CategoryIconBadge({
  category,
  size = 42,
  iconSize = 20,
  style,
}: CategoryIconBadgeProps) {
  const { theme } = useTheme();
  const { Icon, color } = getCategoryVisual(category);
  const bgColor = hexToRgba(color, theme.isDark ? 0.14 : 0.12);

  return (
    <View
      accessible={false}
      importantForAccessibility="no"
      style={[
        styles.badge,
        {
          width: size,
          height: size,
          borderRadius: size * 0.32,
          backgroundColor: bgColor,
        },
        style,
      ]}
    >
      <Icon size={iconSize} color={color} strokeWidth={1.8} />
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
