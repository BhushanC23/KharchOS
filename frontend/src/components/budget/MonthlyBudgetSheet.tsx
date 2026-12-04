import { useMemo, useState, type FormEvent } from 'react';
import { AnimatePresence, motion, type PanInfo } from 'framer-motion';
import { ChevronDown, RotateCcw, Sparkles, SlidersHorizontal, X } from 'lucide-react';
import { CURRENCY_SYMBOL } from '../../config/appConfig';
import { useFinance } from '../../context/contextStore';
import type { MonthlyBudgetConfig, MonthlyCategoryKey } from '../../types/finance';
import {
  computeDashboardMetrics,
  createEmptyMonthlyBudget,
  MONTHLY_CATEGORY_KEYS,
  roundMoney,
} from '../../utils/financeCalc';
import { formatCurrency } from '../../utils/format';
import { haptics } from '../../utils/haptics';
import { formatMonthYearLabel } from '../../utils/istDate';

const MAX_BUDGET = 10_000_000;

const AUTO_SPLIT_RATIOS: Record<MonthlyCategoryKey, number> = {
  'PG & Rent': 0.5,
  'Mess & Food': 0.28,
  'Daily & Travel': 0.12,
  'Essentials & Misc': 0.1,
};

interface SheetInnerProps {
  monthKey: string;
  initialBudget: MonthlyBudgetConfig;
  alreadySpent: number;
  onClose: () => void;
}

function MonthlyBudgetSheetInner({
  monthKey,
  initialBudget,
  alreadySpent,
  onClose,
}: SheetInnerProps) {
  const { setMonthlyBudget, resetMonthlyBudget } = useFinance();

  const [totalStr, setTotalStr] = useState<string>(() =>
    initialBudget.is_configured && initialBudget.total_amount > 0
      ? String(initialBudget.total_amount)
      : ''
  );
  const [spendStr, setSpendStr] = useState<string>(() =>
    initialBudget.is_configured && initialBudget.spend_limit > 0
      ? String(initialBudget.spend_limit)
      : ''
  );
  const [savingsStr, setSavingsStr] = useState<string>(() =>
    initialBudget.is_configured && initialBudget.savings_target > 0
      ? String(initialBudget.savings_target)
      : ''
  );

  const [showCatLimits, setShowCatLimits] = useState<boolean>(() =>
    MONTHLY_CATEGORY_KEYS.some((k) => (initialBudget.categories?.[k] ?? 0) > 0)
  );

  const [catInputs, setCatInputs] = useState<Record<MonthlyCategoryKey, string>>(() => ({
    'PG & Rent':
      initialBudget.categories?.['PG & Rent'] > 0
        ? String(initialBudget.categories['PG & Rent'])
        : '',
    'Mess & Food':
      initialBudget.categories?.['Mess & Food'] > 0
        ? String(initialBudget.categories['Mess & Food'])
        : '',
    'Daily & Travel':
      initialBudget.categories?.['Daily & Travel'] > 0
        ? String(initialBudget.categories['Daily & Travel'])
        : '',
    'Essentials & Misc':
      initialBudget.categories?.['Essentials & Misc'] > 0
        ? String(initialBudget.categories['Essentials & Misc'])
        : '',
  }));

  const [confirmReset, setConfirmReset] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const parsedTotal = Number(totalStr);
  const parsedSpend = Number(spendStr);
  const validTotal = Number.isFinite(parsedTotal) && parsedTotal > 0 ? roundMoney(parsedTotal) : 0;
  const validSpend = Number.isFinite(parsedSpend) && parsedSpend >= 0 ? roundMoney(parsedSpend) : 0;
  const spendExceedsTotal =
    totalStr.trim() !== '' && spendStr.trim() !== '' && validSpend > validTotal;

  const newRemaining = validTotal > 0 ? roundMoney(validTotal - alreadySpent) : 0;

  const handleTotalChange = (nextRaw: string) => {
    setFormError(null);
    setTotalStr(nextRaw);
    const totalNum = Number(nextRaw);
    if (!nextRaw.trim() || !Number.isFinite(totalNum) || totalNum < 0) return;

    if (spendStr.trim() !== '' && Number.isFinite(Number(spendStr))) {
      const spendNum = roundMoney(Number(spendStr));
      setSavingsStr(String(Math.max(0, roundMoney(totalNum - spendNum))));
    } else if (savingsStr.trim() !== '' && Number.isFinite(Number(savingsStr))) {
      const savNum = roundMoney(Number(savingsStr));
      setSpendStr(String(Math.max(0, roundMoney(totalNum - savNum))));
    }
  };

  const handleSpendChange = (nextRaw: string) => {
    setFormError(null);
    setSpendStr(nextRaw);
    const spendNum = Number(nextRaw);
    if (
      totalStr.trim() !== '' &&
      Number.isFinite(Number(totalStr)) &&
      nextRaw.trim() !== '' &&
      Number.isFinite(spendNum)
    ) {
      const totalNum = Number(totalStr);
      setSavingsStr(String(Math.max(0, roundMoney(totalNum - spendNum))));
    }
  };

  const handleSavingsChange = (nextRaw: string) => {
    setFormError(null);
    setSavingsStr(nextRaw);
    const savNum = Number(nextRaw);
    if (
      totalStr.trim() !== '' &&
      Number.isFinite(Number(totalStr)) &&
      nextRaw.trim() !== '' &&
      Number.isFinite(savNum)
    ) {
      const totalNum = Number(totalStr);
      setSpendStr(String(Math.max(0, roundMoney(totalNum - savNum))));
    }
  };

  const handleAutoSplitCategories = () => {
    if (validSpend <= 0) return;
    haptics.light();
    const pg = Math.round(validSpend * AUTO_SPLIT_RATIOS['PG & Rent']);
    const mess = Math.round(validSpend * AUTO_SPLIT_RATIOS['Mess & Food']);
    const travel = Math.round(validSpend * AUTO_SPLIT_RATIOS['Daily & Travel']);
    const misc = Math.max(0, roundMoney(validSpend - pg - mess - travel));
    setCatInputs({
      'PG & Rent': String(pg),
      'Mess & Food': String(mess),
      'Daily & Travel': String(travel),
      'Essentials & Misc': String(misc),
    });
    setShowCatLimits(true);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!totalStr.trim() || !Number.isFinite(parsedTotal) || parsedTotal <= 0 || parsedTotal > MAX_BUDGET) {
      haptics.error();
      setFormError('Enter Total Amount Available (> 0 and <= ₹1,00,00,000).');
      return;
    }

    const spendVal = spendStr.trim() === '' ? 0 : Number(spendStr);
    if (!Number.isFinite(spendVal) || spendVal < 0 || spendVal > MAX_BUDGET) {
      haptics.error();
      setFormError('Max Spend Target must be a non-negative number.');
      return;
    }

    if (spendVal > parsedTotal) {
      haptics.error();
      setFormError('Max Spend Target cannot exceed Total Amount Available.');
      return;
    }

    const savingsVal =
      savingsStr.trim() === ''
        ? roundMoney(Math.max(0, parsedTotal - spendVal))
        : Number(savingsStr);
    if (!Number.isFinite(savingsVal) || savingsVal < 0 || savingsVal > parsedTotal) {
      haptics.error();
      setFormError('Savings Target must be between 0 and Total Amount Available.');
      return;
    }

    const cleanCategories: Record<MonthlyCategoryKey, number> = {
      'PG & Rent': 0,
      'Mess & Food': 0,
      'Daily & Travel': 0,
      'Essentials & Misc': 0,
    };

    for (const key of MONTHLY_CATEGORY_KEYS) {
      const rawCat = catInputs[key].trim();
      const num = rawCat === '' ? 0 : Number(rawCat);
      if (!Number.isFinite(num) || num < 0 || num > MAX_BUDGET) {
        haptics.error();
        setFormError(`${key} limit must be between 0 and ₹1,00,00,000.`);
        return;
      }
      cleanCategories[key] = roundMoney(num);
    }

    setMonthlyBudget(monthKey, {
      total_amount: roundMoney(parsedTotal),
      spend_limit: roundMoney(spendVal),
      savings_target: roundMoney(savingsVal),
      categories: cleanCategories,
    });
  };

  const handleResetTap = () => {
    if (!confirmReset) {
      haptics.light();
      setConfirmReset(true);
      return;
    }
    resetMonthlyBudget(monthKey);
  };

  return (
    <>
      <div className="flex justify-center pb-2 cursor-grab active:cursor-grabbing">
        <div className="w-10 h-1 rounded-full bg-ink-muted/35" />
      </div>

      <div className="flex items-center justify-between gap-2 pb-3">
        <div>
          <h2 className="text-sm font-bold text-ink">
            Budget for {formatMonthYearLabel(monthKey)}
          </h2>
          <p className="text-[11px] text-ink-muted">
            Variable per-month funds synced to Monthly_Budgets
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            haptics.light();
            onClose();
          }}
          aria-label="Close Monthly Budget Sheet"
          className="w-8 h-8 rounded-full bg-surface-elevated border border-subtle flex items-center justify-center text-ink-muted hover:text-ink cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3">
        <div>
          <label htmlFor="mb-total" className="block text-xs font-semibold text-ink-muted mb-1">
            Total Amount Available ({CURRENCY_SYMBOL})
          </label>
          <input
            id="mb-total"
            type="number"
            min="1"
            max={MAX_BUDGET}
            step="1"
            inputMode="decimal"
            value={totalStr}
            onChange={(e) => handleTotalChange(e.target.value)}
            placeholder="e.g. 16000"
            className="w-full h-11 px-3.5 rounded-2xl bg-surface-elevated border border-subtle text-base font-extrabold font-mono-nums text-ink focus:outline-none focus:border-accent"
          />
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label htmlFor="mb-spend" className="block text-xs font-semibold text-ink-muted mb-1">
              Max Spend Target ({CURRENCY_SYMBOL})
            </label>
            <input
              id="mb-spend"
              type="number"
              min="0"
              max={MAX_BUDGET}
              step="1"
              inputMode="decimal"
              value={spendStr}
              onChange={(e) => handleSpendChange(e.target.value)}
              placeholder="e.g. 12000"
              className="w-full h-11 px-3.5 rounded-2xl bg-surface-elevated border border-subtle text-sm font-bold font-mono-nums text-ink focus:outline-none focus:border-accent"
            />
          </div>

          <div>
            <label htmlFor="mb-savings" className="block text-xs font-semibold text-ink-muted mb-1">
              Savings Target ({CURRENCY_SYMBOL})
            </label>
            <input
              id="mb-savings"
              type="number"
              min="0"
              max={MAX_BUDGET}
              step="1"
              inputMode="decimal"
              value={savingsStr}
              onChange={(e) => handleSavingsChange(e.target.value)}
              placeholder="e.g. 4000"
              className="w-full h-11 px-3.5 rounded-2xl bg-surface-elevated border border-subtle text-sm font-bold font-mono-nums text-accent focus:outline-none focus:border-accent"
            />
          </div>
        </div>

        {spendExceedsTotal && (
          <p className="text-xs font-semibold text-danger px-1">
            Spend Target cannot exceed Total Amount Available.
          </p>
        )}

        {/* Live Impact Preview Pill */}
        <div className="rounded-2xl bg-surface-elevated/80 border border-subtle px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
          <span className="text-ink-muted font-medium">
            Already spent: <strong className="font-mono-nums text-ink">{formatCurrency(alreadySpent)}</strong>
          </span>
          {validTotal > 0 ? (
            <span
              className={`font-bold font-mono-nums ${
                newRemaining < 0 ? 'text-danger' : 'text-accent'
              }`}
            >
              New Remaining: {formatCurrency(newRemaining)}
            </span>
          ) : (
            <span className="text-[11px] text-ink-muted">Enter total to preview</span>
          )}
        </div>

        {/* Collapsible Category Limits (Optional) */}
        <div className="rounded-2xl bg-surface-elevated/60 border border-subtle overflow-hidden">
          <button
            type="button"
            onClick={() => {
              haptics.light();
              setShowCatLimits((o) => !o);
            }}
            className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left cursor-pointer"
          >
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-3.5 h-3.5 text-accent" />
              <span className="text-xs font-semibold text-ink">
                Category Limits (Optional)
              </span>
            </div>
            <ChevronDown
              className={`w-4 h-4 text-ink-muted transition-transform ${
                showCatLimits ? 'rotate-180' : ''
              }`}
            />
          </button>

          {showCatLimits && (
            <div className="px-3.5 pb-3 pt-1.5 border-t border-subtle space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-ink-muted">
                  Leave 0 to skip per-category cap
                </span>
                <button
                  type="button"
                  disabled={validSpend <= 0}
                  onClick={handleAutoSplitCategories}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-accent/15 text-accent text-[10px] font-bold disabled:opacity-40 cursor-pointer"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>Auto-split Spend Target</span>
                </button>
              </div>

              {MONTHLY_CATEGORY_KEYS.map((key) => (
                <div key={key} className="flex items-center justify-between gap-3">
                  <label htmlFor={`mb-cat-${key}`} className="text-xs font-medium text-ink truncate">
                    {key}
                  </label>
                  <input
                    id={`mb-cat-${key}`}
                    type="number"
                    min="0"
                    max={MAX_BUDGET}
                    step="1"
                    inputMode="decimal"
                    value={catInputs[key]}
                    onChange={(e) =>
                      setCatInputs((prev) => ({ ...prev, [key]: e.target.value }))
                    }
                    placeholder="0"
                    className="w-28 h-9 px-3 rounded-xl bg-canvas border border-subtle text-xs font-bold font-mono-nums text-right text-ink focus:outline-none focus:border-accent"
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        {formError && (
          <p className="text-xs font-medium text-danger px-1">{formError}</p>
        )}

        <div className="space-y-2 pt-1">
          <button
            type="submit"
            disabled={spendExceedsTotal}
            className="w-full py-3.5 px-4 rounded-2xl bg-accent text-accent-ink font-extrabold text-sm disabled:opacity-40 active:scale-[0.98] transition-all cursor-pointer"
          >
            Save Monthly Budget
          </button>

          <button
            type="button"
            onClick={handleResetTap}
            className={`w-full py-2.5 px-4 rounded-2xl text-xs font-bold flex items-center justify-center gap-1.5 border transition-colors cursor-pointer ${
              confirmReset
                ? 'bg-danger text-white border-danger'
                : 'bg-surface-elevated border-subtle text-ink-muted hover:text-ink'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>
              {confirmReset ? 'Confirm Reset?' : "Reset This Month's Budget"}
            </span>
          </button>
        </div>
      </form>
    </>
  );
}

export function MonthlyBudgetSheet() {
  const {
    budgetSheetOpen,
    budgetSheetMonth,
    closeBudgetSheet,
    monthlyBudgets,
    transactions,
  } = useFinance();

  const initialBudget = useMemo(
    () => monthlyBudgets[budgetSheetMonth] ?? createEmptyMonthlyBudget(budgetSheetMonth),
    [monthlyBudgets, budgetSheetMonth]
  );

  const alreadySpent = useMemo(() => {
    const m = computeDashboardMetrics(transactions, createEmptyMonthlyBudget(budgetSheetMonth) as never, budgetSheetMonth);
    return m.summary.totalSpent;
  }, [transactions, budgetSheetMonth]);

  const handleDragEnd = (_event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (info.offset.y > 90 || info.velocity.y > 500) {
      haptics.light();
      closeBudgetSheet();
    }
  };

  return (
    <AnimatePresence>
      {budgetSheetOpen && (
        <motion.div
          key="monthly-budget-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={closeBudgetSheet}
          className="fixed inset-0 z-40 bg-black/70 backdrop-blur-xs flex items-end justify-center"
        >
          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 380, damping: 34 }}
            drag="y"
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.4 }}
            onDragEnd={handleDragEnd}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Monthly Budget Setup"
            className="w-full max-w-[430px] max-h-[92dvh] overflow-y-auto rounded-t-[28px] bg-surface border-t border-x border-subtle px-4 pt-2.5 pb-5 safe-bottom-dock shadow-2xl"
          >
            <MonthlyBudgetSheetInner
              key={`${budgetSheetMonth}:${initialBudget.is_configured}:${initialBudget.updated_at ?? ''}`}
              monthKey={budgetSheetMonth}
              initialBudget={initialBudget}
              alreadySpent={alreadySpent}
              onClose={closeBudgetSheet}
            />
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
