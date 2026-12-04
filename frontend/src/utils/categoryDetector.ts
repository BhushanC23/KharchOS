import { FEATURES } from '../config/appConfig';
import type { TransactionType } from '../types/finance';

export interface CategoryDetectionResult {
  category: string;
  type: TransactionType;
  matchedKeyword: string;
}

interface KeywordRule {
  category: string;
  type: TransactionType;
  keywords: readonly string[];
}

// Multi-word / unambiguous travel & rent phrases checked cleanly before single tokens.
const PHRASE_RULES: readonly KeywordRule[] = [
  {
    category: 'Daily & Travel',
    type: 'Expense',
    keywords: ['share auto', 'auto share', 'cab share', 'share cab'],
  },
  {
    category: 'PG & Rent',
    type: 'Expense',
    keywords: ['light bill', 'electric bill', 'room rent', 'pg rent'],
  },
  {
    category: 'Investments',
    type: 'Investment',
    keywords: ['mutual fund', 'emergency fund', 'share market'],
  },
] as const;

const KEYWORD_RULES: readonly KeywordRule[] = [
  {
    category: 'Investments',
    type: 'Investment',
    keywords: [
      'sip', 'mutual', 'mf', 'stock', 'stocks', 'nifty', 'gold', 'fd', 'rd',
      'ppf', 'invest', 'investment', 'saving', 'savings', 'emergency',
      'groww', 'zerodha', 'coin', 'upstox', 'share',
    ],
  },
  {
    category: 'Mess & Food',
    type: 'Expense',
    keywords: [
      'mess', 'food', 'khana', 'poha', 'chai', 'tea', 'coffee', 'lunch',
      'dinner', 'breakfast', 'snacks', 'snack', 'vadapav', 'misal', 'biryani',
      'thali', 'canteen', 'zomato', 'swiggy', 'cafe', 'juice', 'fruit', 'fruits',
      'water', 'milk', 'roti', 'tiffin', 'restaurant', 'hotel', 'maggi', 'pizza',
      'burger', 'dominos',
    ],
  },
  {
    category: 'Daily & Travel',
    type: 'Expense',
    keywords: [
      'auto', 'rickshaw', 'bus', 'pmpml', 'metro', 'cab', 'uber', 'ola',
      'rapido', 'petrol', 'fuel', 'travel', 'ticket', 'train', 'parking',
      'toll', 'commute',
    ],
  },
  {
    category: 'PG & Rent',
    type: 'Expense',
    keywords: [
      'pg', 'rent', 'room', 'hostel', 'deposit', 'electricity', 'wifi',
      'broadband', 'maintenance', 'maid', 'broker',
    ],
  },
  {
    category: 'Essentials & Misc',
    type: 'Expense',
    keywords: [
      'blinkit', 'zepto', 'instamart', 'kirana', 'grocery', 'laundry', 'dhobi',
      'recharge', 'mobile', 'soap', 'shampoo', 'medical', 'medicine',
      'pharmacy', 'haircut', 'salon', 'gym', 'clothes', 'shoes', 'repair',
      'laptop', 'charger', 'amazon', 'flipkart', 'stationery',
    ],
  },
] as const;

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesKeyword(normalizedNote: string, keyword: string): boolean {
  const escaped = escapeRegex(keyword);
  const pattern = keyword.includes(' ')
    ? new RegExp(`(?:^|\\s|[.,;:/-])${escaped}(?:$|\\s|[.,;:/-])`, 'i')
    : new RegExp(`\\b${escaped}\\b`, 'i');
  return pattern.test(normalizedNote);
}

export function detectCategoryFromNote(note: string): CategoryDetectionResult | null {
  const trimmed = note.trim();
  if (!trimmed) return null;

  const lower = trimmed.toLowerCase();

  for (const rule of PHRASE_RULES) {
    for (const kw of rule.keywords) {
      if (matchesKeyword(lower, kw)) {
        if (!FEATURES.INVESTMENTS && rule.type === 'Investment') {
          return {
            category: 'Essentials & Misc',
            type: 'Expense',
            matchedKeyword: kw,
          };
        }
        return {
          category: rule.category,
          type: rule.type,
          matchedKeyword: kw,
        };
      }
    }
  }

  for (const rule of KEYWORD_RULES) {
    for (const kw of rule.keywords) {
      if (matchesKeyword(lower, kw)) {
        if (!FEATURES.INVESTMENTS && rule.type === 'Investment') {
          return {
            category: 'Essentials & Misc',
            type: 'Expense',
            matchedKeyword: kw,
          };
        }
        return {
          category: rule.category,
          type: rule.type,
          matchedKeyword: kw,
        };
      }
    }
  }

  return null;
}
