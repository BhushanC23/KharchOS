import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  CalendarRange,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { Amount } from '../components/common/Amount';
import { TransactionRow } from '../components/transactions/TransactionRow';
import { FEATURES } from '../config/appConfig';
import { useApp, useFinance } from '../context/contextStore';
import type { DailyBunch } from '../types/finance';
import { roundMoney } from '../utils/financeCalc';
import { haptics } from '../utils/haptics';
import {
  formatBunchHeading,
  formatMonthYearLabel,
  getDaysElapsedAndTotalInISTMonth,
  getISTDate,
  shiftISTDate,
  shiftISTMonthKey,
} from '../utils/istDate';

type FilterKind = 'All' | 'Expense' | 'Investment';

export function HistoryPage() {
  const { isCloudConfigured, historyCategoryFilter, setHistoryCategoryFilter } = useApp();
  const {
    currentMonth,
    selectedMonth,
    loadMonth,
    selectedMetrics,
    budget,
    openEditTransaction,
    openQuickAdd,
  } = useFinance();

  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<FilterKind>('All');
  const [expandedOverrides, setExpandedOverrides] = useState<Record<string, boolean>>({});

  const todayIST = getISTDate();
  const yesterdayIST = shiftISTDate(todayIST, -1);

  const expenseCategories = useMemo(() => {
    const active = budget.categories
      .filter((c) => c.type === 'Expense' && c.active)
      .map((c) => c.key);
    return active.length > 0
      ? active
      : ['PG & Rent', 'Mess & Food', 'Daily & Travel', 'Essentials & Misc'];
  }, [budget.categories]);

  const activeFilterLabel = historyCategoryFilter ?? typeFilter;

  const filteredTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return selectedMetrics.transactions.filter((txn) => {
      if (historyCategoryFilter) {
        if (txn.category !== historyCategoryFilter) return false;
      } else if (typeFilter !== 'All') {
        if (txn.type !== typeFilter) return false;
      }

      if (!q) return true;
      return (
        txn.note.toLowerCase().includes(q) ||
        txn.category.toLowerCase().includes(q) ||
        txn.payment_mode.toLowerCase().includes(q) ||
        String(txn.amount).includes(q)
      );
    });
  }, [selectedMetrics.transactions, historyCategoryFilter, typeFilter, searchQuery]);

  const filteredBunches = useMemo((): DailyBunch[] => {
    const map = new Map<string, DailyBunch>();
    for (const txn of filteredTransactions) {
      let bunch = map.get(txn.date);
      if (!bunch) {
        bunch = {
          date: txn.date,
          totalExpense: 0,
          totalInvestment: 0,
          count: 0,
          items: [],
        };
        map.set(txn.date, bunch);
      }
      bunch.count += 1;
      if (txn.type === 'Expense') {
        bunch.totalExpense = roundMoney(bunch.totalExpense + txn.amount);
      } else {
        bunch.totalInvestment = roundMoney(bunch.totalInvestment + txn.amount);
      }
      bunch.items.push(txn);
    }
    return Array.from(map.values()).sort((a, b) => b.date.localeCompare(a.date));
  }, [filteredTransactions]);

  const isBunchExpanded = (dateStr: string): boolean => {
    if (Object.prototype.hasOwnProperty.call(expandedOverrides, dateStr)) {
      return expandedOverrides[dateStr];
    }
    if (searchQuery.trim().length > 0 || historyCategoryFilter !== null) {
      return true;
    }
    return dateStr === todayIST || dateStr === yesterdayIST;
  };

  const toggleBunch = (dateStr: string) => {
    haptics.light();
    const currentlyOpen = isBunchExpanded(dateStr);
    setExpandedOverrides((prev) => ({
      ...prev,
      [dateStr]: !currentlyOpen,
    }));
  };

  const handleSelectChip = (chip: string) => {
    haptics.light();
    if (chip === 'All' || chip === 'Expense' || chip === 'Investment') {
      setHistoryCategoryFilter(null);
      setTypeFilter(chip);
    } else {
      setTypeFilter('All');
      setHistoryCategoryFilter(historyCategoryFilter === chip ? null : chip);
    }
  };

  const clearFilters = () => {
    haptics.light();
    setSearchQuery('');
    setTypeFilter('All');
    setHistoryCategoryFilter(null);
  };

  const isViewingCurrentMonth = selectedMonth === currentMonth;
  const { elapsedDays } = getDaysElapsedAndTotalInISTMonth(selectedMonth);
  const dailyAverageSpend =
    elapsedDays > 0 ? Math.round(selectedMetrics.summary.totalSpent / elapsedDays) : 0;
  const filterChips = FEATURES.INVESTMENTS
    ? (['All', 'Expense', 'Investment', ...expenseCategories] as const)
    : (['All', 'Expense', ...expenseCategories] as const);

  return (
    <div className="space-y-4">
      {/* 1. Month Selector + Monthly Totals Strip */}
      <section className="rounded-3xl bento-card p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CalendarRange className="w-4 h-4 text-accent" />
            <h2 className="text-sm font-bold text-ink">Daily Bunch Ledger</h2>
          </div>

          <div className="flex items-center gap-1.5">
            {!isViewingCurrentMonth && (
              <button
                type="button"
                onClick={() => {
                  haptics.light();
                  void loadMonth(currentMonth);
                }}
                className="px-2.5 py-1 rounded-full bg-accent/15 text-accent text-[11px] font-bold cursor-pointer"
              >
                Current
              </button>
            )}

            <div className="flex items-center gap-1 p-1 rounded-full bg-surface-elevated border border-subtle">
              <button
                type="button"
                onClick={() => {
                  haptics.light();
                  void loadMonth(shiftISTMonthKey(selectedMonth, -1));
                }}
                aria-label="Previous month"
                className="w-7 h-7 rounded-full flex items-center justify-center text-ink-muted hover:text-ink cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <span className="px-2 text-xs font-bold font-mono-nums text-ink min-w-[74px] text-center">
                {formatMonthYearLabel(selectedMonth)}
              </span>

              <button
                type="button"
                disabled={selectedMonth >= currentMonth}
                onClick={() => {
                  haptics.light();
                  void loadMonth(shiftISTMonthKey(selectedMonth, 1));
                }}
                aria-label="Next month"
                className="w-7 h-7 rounded-full flex items-center justify-center text-ink-muted hover:text-ink disabled:opacity-30 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Monthly Totals Strip */}
        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-2xl bg-surface-elevated/80 border border-subtle px-3 py-2">
            <span className="text-[10px] font-semibold text-ink-muted block">Expenses</span>
            <Amount
              value={selectedMetrics.summary.totalSpent}
              className="text-xs font-bold text-ink mt-0.5 block"
            />
          </div>
          <div className="rounded-2xl bg-surface-elevated/80 border border-subtle px-3 py-2">
            {FEATURES.INVESTMENTS ? (
              <>
                <span className="text-[10px] font-semibold text-ink-muted block">Invested</span>
                <Amount
                  value={selectedMetrics.summary.totalInvested}
                  className="text-xs font-bold text-accent mt-0.5 block"
                />
              </>
            ) : (
              <>
                <span className="text-[10px] font-semibold text-ink-muted block">Daily Avg</span>
                <Amount
                  value={dailyAverageSpend}
                  className="text-xs font-bold text-accent mt-0.5 block"
                />
              </>
            )}
          </div>
          <div className="rounded-2xl bg-surface-elevated/80 border border-subtle px-3 py-2">
            <span className="text-[10px] font-semibold text-ink-muted block">Total Txns</span>
            <span className="text-xs font-bold font-mono-nums text-ink mt-0.5 block">
              {selectedMetrics.transactions.length}
            </span>
          </div>
        </div>
      </section>

      {/* 2. Search & Filter Chips */}
      <section className="space-y-2.5">
        <div className="relative">
          <Search className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search notes, categories, amounts, UPI..."
            className="w-full h-10 pl-10 pr-9 rounded-2xl bento-card text-xs text-ink placeholder:text-ink-muted/65 focus:outline-none focus:border-accent"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full flex items-center justify-center text-ink-muted hover:text-ink cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
          {filterChips.map((chip) => {
            const label =
              chip === 'Expense' ? 'Expenses' : chip === 'Investment' ? 'Investments' : chip;
            const active = activeFilterLabel === chip;
            return (
              <button
                key={chip}
                type="button"
                onClick={() => handleSelectChip(chip)}
                className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                  active
                    ? 'bg-accent text-accent-ink border-accent'
                    : 'bento-card text-ink-muted hover:text-ink'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </section>

      {/* 3. Collapsible Daily Bunch Cards */}
      {filteredBunches.length === 0 ? (
        <section className="rounded-3xl bento-card p-6 text-center space-y-2.5">
          <p className="text-sm font-bold text-ink">No transactions found</p>
          <p className="text-xs text-ink-muted">
            {searchQuery || historyCategoryFilter || typeFilter !== 'All'
              ? 'Try clearing your search or category filter.'
              : `No entries logged for ${formatMonthYearLabel(selectedMonth)}.`}
          </p>
          <div className="pt-1 flex items-center justify-center gap-2">
            {(searchQuery || historyCategoryFilter || typeFilter !== 'All') && (
              <button
                type="button"
                onClick={clearFilters}
                className="px-4 py-2 rounded-2xl bg-surface-elevated border border-subtle text-xs font-semibold text-ink cursor-pointer"
              >
                Clear Filters
              </button>
            )}
            <button
              type="button"
              onClick={() => openQuickAdd('Expense')}
              className="px-4 py-2 rounded-2xl bg-accent text-accent-ink text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={2.5} />
              <span>Add Entry</span>
            </button>
          </div>
        </section>
      ) : (
        <div className="space-y-3">
          {filteredBunches.map((bunch) => {
            const expanded = isBunchExpanded(bunch.date);
            return (
              <section key={bunch.date} className="rounded-3xl bento-card overflow-hidden">
                <button
                  type="button"
                  onClick={() => toggleBunch(bunch.date)}
                  aria-expanded={expanded}
                  className="w-full px-4 py-3.5 flex items-center justify-between gap-2 hover:bg-surface-elevated/40 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-xs font-bold text-ink truncate">
                      {formatBunchHeading(bunch.date, todayIST)}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-surface-elevated border border-subtle text-[10px] font-semibold text-ink-muted shrink-0">
                      {bunch.count} {bunch.count === 1 ? 'item' : 'items'}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {FEATURES.INVESTMENTS && bunch.totalInvestment > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-accent/15 text-accent text-[11px] font-bold font-mono-nums">
                        +<Amount value={bunch.totalInvestment} />
                      </span>
                    )}
                    {bunch.totalExpense > 0 && (
                      <span className="text-xs font-bold font-mono-nums text-ink">
                        -<Amount value={bunch.totalExpense} />
                      </span>
                    )}
                    <motion.span
                      animate={{ rotate: expanded ? 180 : 0 }}
                      transition={{ duration: 0.18 }}
                      className="text-ink-muted flex items-center"
                    >
                      <ChevronDown className="w-4 h-4" />
                    </motion.span>
                  </div>
                </button>

                <AnimatePresence initial={false}>
                  {expanded && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.2, ease: 'easeOut' }}
                      className="overflow-hidden"
                    >
                      <div className="px-3 pb-3 pt-1 space-y-2 border-t border-subtle">
                        {bunch.items.map((txn) => (
                          <TransactionRow
                            key={txn.txn_id}
                            txn={txn}
                            showSyncStatus={isCloudConfigured}
                            onSelect={openEditTransaction}
                          />
                        ))}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
