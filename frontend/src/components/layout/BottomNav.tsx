import { motion } from 'framer-motion';
import { CalendarRange, Home, SlidersHorizontal, Wallet } from 'lucide-react';
import { useApp } from '../../context/contextStore';
import type { NavTab } from '../../types/finance';

interface NavItem {
  id: NavTab;
  label: string;
  Icon: typeof Home;
}

const NAV_ITEMS: readonly NavItem[] = [
  { id: 'home', label: 'Home', Icon: Home },
  { id: 'history', label: 'History', Icon: CalendarRange },
  { id: 'pocket', label: 'Budget', Icon: Wallet },
  { id: 'settings', label: 'Settings', Icon: SlidersHorizontal },
] as const;

export function BottomNav() {
  const { activeTab, setActiveTab } = useApp();

  return (
    <nav
      aria-label="Primary navigation"
      style={{ backgroundColor: 'var(--nav-backdrop)' }}
      className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[430px] z-30 backdrop-blur-md border-t border-subtle px-3 pt-2 safe-bottom-dock"
    >
      <div className="grid grid-cols-4 gap-1">
        {NAV_ITEMS.map(({ id, label, Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              aria-current={isActive ? 'page' : undefined}
              className="relative flex flex-col items-center justify-center py-2 px-1 rounded-2xl cursor-pointer select-none"
            >
              {isActive && (
                <motion.div
                  layoutId="activeNavPill"
                  transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                  className="absolute inset-0 rounded-2xl bg-accent"
                />
              )}
              <span
                className={`relative z-10 flex items-center justify-center transition-colors duration-150 ${
                  isActive ? 'text-accent-ink' : 'text-ink-muted'
                }`}
              >
                <Icon className="w-[18px] h-[18px]" strokeWidth={isActive ? 2.3 : 1.9} />
              </span>
              <span
                className={`relative z-10 mt-1 text-[11px] leading-none transition-colors duration-150 ${
                  isActive ? 'font-bold text-accent-ink' : 'font-medium text-ink-muted'
                }`}
              >
                {label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
