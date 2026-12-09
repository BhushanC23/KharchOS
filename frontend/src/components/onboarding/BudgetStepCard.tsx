import { useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, Wallet } from 'lucide-react';
import { CURRENCY_SYMBOL } from '../../config/appConfig';
import type { SetMonthlyBudgetInput } from '../../context/contextStore';
import { roundMoney } from '../../utils/financeCalc';
import { formatCurrency } from '../../utils/format';
import { haptics } from '../../utils/haptics';
import { formatMonthYearLabel } from '../../utils/istDate';

const MAX_BUDGET = 10_000_000;

interface BudgetStepCardProps {
  monthKey: string;
  submitLabel?: string;
  onComplete: (budgetInput: SetMonthlyBudgetInput) => void;
  onSkip: () => void;
  onBack?: () => void;
}

export function BudgetStepCard({
  monthKey,
  submitLabel = 'Save Budget & Continue',
  onComplete,
  onSkip,
  onBack,
}: BudgetStepCardProps) {
  const [totalStr, setTotalStr] = useState('');
  const [spendStr, setSpendStr] = useState('');
  const [savingsStr, setSavingsStr] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const parsedTotal = Number(totalStr);
  const parsedSpend = Number(spendStr);
  const validTotal = Number.isFinite(parsedTotal) && parsedTotal > 0 ? roundMoney(parsedTotal) : 0;
  const validSpend = Number.isFinite(parsedSpend) && parsedSpend >= 0 ? roundMoney(parsedSpend) : 0;
  const spendExceedsTotal =
    totalStr.trim() !== '' && spendStr.trim() !== '' && validSpend > validTotal;

  const handleTotalChange = (nextRaw: string) => {
    setErrorMsg(null);
    setTotalStr(nextRaw);
    const totalNum = Number(nextRaw);
    if (!nextRaw.trim() || !Number.isFinite(totalNum) || totalNum < 0) return;

    if (spendStr.trim() !== '' && Number.isFinite(Number(spendStr))) {
      setSavingsStr(String(Math.max(0, roundMoney(totalNum - roundMoney(Number(spendStr))))));
    } else if (savingsStr.trim() !== '' && Number.isFinite(Number(savingsStr))) {
      setSpendStr(String(Math.max(0, roundMoney(totalNum - roundMoney(Number(savingsStr))))));
    } else {
      // Convenience initial split only after user manually enters Total: default Spend = Total, Savings = 0
      setSpendStr(String(roundMoney(totalNum)));
      setSavingsStr('0');
    }
  };

  const handleSpendChange = (nextRaw: string) => {
    setErrorMsg(null);
    setSpendStr(nextRaw);
    const spendNum = Number(nextRaw);
    if (
      totalStr.trim() !== '' &&
      Number.isFinite(Number(totalStr)) &&
      nextRaw.trim() !== '' &&
      Number.isFinite(spendNum)
    ) {
      setSavingsStr(String(Math.max(0, roundMoney(Number(totalStr) - spendNum))));
    }
  };

  const handleSavingsChange = (nextRaw: string) => {
    setErrorMsg(null);
    setSavingsStr(nextRaw);
    const savNum = Number(nextRaw);
    if (
      totalStr.trim() !== '' &&
      Number.isFinite(Number(totalStr)) &&
      nextRaw.trim() !== '' &&
      Number.isFinite(savNum)
    ) {
      setSpendStr(String(Math.max(0, roundMoney(Number(totalStr) - savNum))));
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!totalStr.trim() || !Number.isFinite(parsedTotal) || parsedTotal <= 0 || parsedTotal > MAX_BUDGET) {
      haptics.error();
      setErrorMsg('Enter your Total Money Available (> 0) for this month.');
      return;
    }

    const spendVal = spendStr.trim() === '' ? parsedTotal : Number(spendStr);
    if (!Number.isFinite(spendVal) || spendVal < 0 || spendVal > MAX_BUDGET) {
      haptics.error();
      setErrorMsg('Max Spend Limit must be a non-negative number.');
      return;
    }
    if (spendVal > parsedTotal) {
      haptics.error();
      setErrorMsg('Max Spend Limit cannot exceed Total Money Available.');
      return;
    }

    const savingsVal =
      savingsStr.trim() === ''
        ? roundMoney(Math.max(0, parsedTotal - spendVal))
        : Number(savingsStr);
    if (!Number.isFinite(savingsVal) || savingsVal < 0 || savingsVal > parsedTotal) {
      haptics.error();
      setErrorMsg('Savings Goal must be between 0 and Total Money Available.');
      return;
    }

    haptics.success();
    onComplete({
      total_amount: roundMoney(parsedTotal),
      spend_limit: roundMoney(spendVal),
      savings_target: roundMoney(savingsVal),
    });
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="w-full bento-card rounded-3xl p-5 space-y-3.5 text-left"
    >
      <div className="flex items-center gap-2.5 pb-1">
        <div className="w-9 h-9 rounded-2xl bg-accent/15 text-accent flex items-center justify-center shrink-0">
          <Wallet className="w-4 h-4" />
        </div>
        <div>
          <h2 className="text-sm font-bold text-ink">
            {formatMonthYearLabel(monthKey)} Budget
          </h2>
          <p className="text-[11px] text-ink-muted">
            Add the funds you want to track this month
          </p>
        </div>
      </div>

      <div>
        <label htmlFor="onb-total-budget" className="block text-xs font-semibold text-ink-muted mb-1">
          Total Money Available ({CURRENCY_SYMBOL})
        </label>
        <input
          id="onb-total-budget"
          type="number"
          min="1"
          max={MAX_BUDGET}
          step="1"
          inputMode="decimal"
          value={totalStr}
          onChange={(e) => handleTotalChange(e.target.value)}
          placeholder="e.g. 15000"
          className="w-full h-11 px-3.5 rounded-2xl bg-surface-elevated border border-subtle text-base font-extrabold font-mono-nums text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent"
        />
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <div>
          <label htmlFor="onb-spend-limit" className="block text-xs font-semibold text-ink-muted mb-1">
            Spend Limit ({CURRENCY_SYMBOL})
          </label>
          <input
            id="onb-spend-limit"
            type="number"
            min="0"
            max={MAX_BUDGET}
            step="1"
            inputMode="decimal"
            value={spendStr}
            onChange={(e) => handleSpendChange(e.target.value)}
            placeholder="e.g. 12000"
            className={`w-full h-10 px-3 rounded-2xl bg-surface-elevated border text-sm font-bold font-mono-nums text-ink placeholder:text-ink-muted/60 focus:outline-none ${
              spendExceedsTotal ? 'border-danger' : 'border-subtle focus:border-accent'
            }`}
          />
        </div>

        <div>
          <label htmlFor="onb-savings-goal" className="block text-xs font-semibold text-ink-muted mb-1">
            Savings Goal ({CURRENCY_SYMBOL})
          </label>
          <input
            id="onb-savings-goal"
            type="number"
            min="0"
            max={MAX_BUDGET}
            step="1"
            inputMode="decimal"
            value={savingsStr}
            onChange={(e) => handleSavingsChange(e.target.value)}
            placeholder="e.g. 3000"
            className="w-full h-10 px-3 rounded-2xl bg-surface-elevated border border-subtle text-sm font-bold font-mono-nums text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent"
          />
        </div>
      </div>

      {validTotal > 0 && !spendExceedsTotal && (
        <div className="rounded-2xl bg-accent/10 border border-accent/25 px-3 py-2 text-[11px] font-semibold text-accent flex items-center justify-between">
          <span>Monthly balance set</span>
          <span className="font-mono-nums">{formatCurrency(validTotal)}</span>
        </div>
      )}

      {errorMsg && (
        <p className="text-xs font-medium text-danger text-center">{errorMsg}</p>
      )}

      <div className="pt-1 space-y-2">
        <button
          type="submit"
          className="w-full py-3.5 px-4 rounded-2xl bg-accent text-accent-ink font-bold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-transform cursor-pointer"
        >
          <span>{submitLabel}</span>
          <ArrowRight className="w-4 h-4" strokeWidth={2.5} />
        </button>

        <div className="flex items-center justify-between gap-2">
          {onBack ? (
            <button
              type="button"
              onClick={() => {
                haptics.light();
                onBack();
              }}
              className="py-2 px-3 rounded-xl text-xs font-semibold text-ink-muted hover:text-ink flex items-center gap-1 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </button>
          ) : (
            <span />
          )}

          <button
            type="button"
            onClick={() => {
              haptics.light();
              onSkip();
            }}
            className="py-2 px-3 rounded-xl text-xs font-semibold text-ink-muted hover:text-ink cursor-pointer"
          >
            Set budget later
          </button>
        </div>
      </div>
    </form>
  );
}
