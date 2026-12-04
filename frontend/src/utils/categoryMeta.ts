import {
  Building2,
  Navigation,
  ShoppingBag,
  Tag,
  TrendingUp,
  Utensils,
  type LucideIcon,
} from 'lucide-react';

export interface CategoryVisualMeta {
  Icon: LucideIcon;
  shortLabel: string;
}

const CATEGORY_MAP: Record<string, CategoryVisualMeta> = {
  'PG & Rent': {
    Icon: Building2,
    shortLabel: 'PG & Rent',
  },
  'Mess & Food': {
    Icon: Utensils,
    shortLabel: 'Mess & Food',
  },
  'Daily & Travel': {
    Icon: Navigation,
    shortLabel: 'Travel',
  },
  'Essentials & Misc': {
    Icon: ShoppingBag,
    shortLabel: 'Essentials',
  },
  Investments: {
    Icon: TrendingUp,
    shortLabel: 'Investments',
  },
};

export function getCategoryVisual(category: string): CategoryVisualMeta {
  return (
    CATEGORY_MAP[category] ?? {
      Icon: Tag,
      shortLabel: category,
    }
  );
}
