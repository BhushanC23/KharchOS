import { Users } from 'lucide-react';
import { CURRENCY_SYMBOL } from '../../config/appConfig';
import type { SplitStatus } from '../../types/finance';
import { roundMoney } from '../../utils/financeCalc';
import { formatCurrency } from '../../utils/format';
import { haptics } from '../../utils/haptics';

interface SplitBillSectionProps {
  enabled: boolean;
  onToggle: (nextEnabled: boolean) => void;
  totalPaidStr: string;
  onTotalPaidChange: (val: string) => void;
  myShareAmount: number;
  onMyShareChange: (nextShare: number) => void;
  splitWith: string;
  onSplitWithChange: (val: string) => void;
  splitStatus?: SplitStatus;
  onSplitStatusChange?: (status: 'Pending' | 'Settled') => void;
  showStatusToggle?: boolean;
}

const QUICK_RATIOS = [
  { label: '50%', factor: 0.5 },
  { label: '1/3', factor: 1 / 3 },
  { label: '1/4', factor: 0.25 },
] as const;

export function SplitBillSection({
  enabled,
  onToggle,
  totalPaidStr,
  onTotalPaidChange,
  myShareAmount,
  onMyShareChange,
  splitWith,
  onSplitWithChange,
  splitStatus = 'Pending',
  onSplitStatusChange,
  showStatusToggle = false,
}: SplitBillSectionProps) {
  const parsedTotal = Number(totalPaidStr);
  const validTotal = Number.isFinite(parsedTotal) && parsedTotal > 0 ? roundMoney(parsedTotal) : 0;
  const cleanShare = Number.isFinite(myShareAmount) && myShareAmount > 0 ? roundMoney(myShareAmount) : 0;
  const owed = validTotal > cleanShare ? roundMoney(validTotal - cleanShare) : 0;

  const handleApplyRatio = (factor: number) => {
    if (validTotal <= 0) return;
    haptics.light();
    const computedShare = Math.max(0.01, roundMoney(validTotal * factor));
    onMyShareChange(computedShare);
  };

  return (
    <div className="rounded-2xl bg-surface-elevated/80 border border-subtle overflow-hidden">
      <button
        type="button"
        onClick={() => {
          haptics.light();
          onToggle(!enabled);
        }}
        className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left cursor-pointer"
      >
        <div className="flex items-center gap-2">
          <span
            className={`w-6 h-6 rounded-xl flex items-center justify-center ${
              enabled ? 'bg-accent/15 text-accent' : 'bg-canvas border border-subtle text-ink-muted'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
          </span>
          <span className="text-xs font-semibold text-ink">Split with friend?</span>
          {enabled && owed > 0 && (
            <span className="px-2 py-0.5 rounded-full bg-warning/15 text-warning text-[10px] font-bold font-mono-nums">
              +{formatCurrency(owed)} owed
            </span>
          )}
        </div>
        <span
          className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
            enabled ? 'bg-accent text-accent-ink' : 'bg-canvas border border-subtle text-ink-muted'
          }`}
        >
          {enabled ? 'ON' : 'OFF'}
        </span>
      </button>

      {enabled && (
        <div className="px-3 pb-3 pt-1 border-t border-subtle space-y-2.5">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] font-semibold text-ink-muted mb-1">
                Total Paid ({CURRENCY_SYMBOL})
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                inputMode="decimal"
                value={totalPaidStr}
                onChange={(e) => onTotalPaidChange(e.target.value)}
                placeholder="400"
                className="w-full h-9 px-2.5 rounded-xl bg-canvas border border-subtle text-xs font-bold font-mono-nums text-ink focus:outline-none focus:border-accent"
              />
            </div>

            <div>
              <label className="block text-[10px] font-semibold text-ink-muted mb-1">
                My Share ({CURRENCY_SYMBOL})
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                inputMode="decimal"
                value={cleanShare > 0 ? String(cleanShare) : ''}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  onMyShareChange(Number.isFinite(val) && val >= 0 ? val : 0);
                }}
                placeholder="100"
                className="w-full h-9 px-2.5 rounded-xl bg-canvas border border-subtle text-xs font-bold font-mono-nums text-ink focus:outline-none focus:border-accent"
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {QUICK_RATIOS.map((ratio) => (
                <button
                  key={ratio.label}
                  type="button"
                  disabled={validTotal <= 0}
                  onClick={() => handleApplyRatio(ratio.factor)}
                  className="px-2.5 py-1 rounded-xl bg-canvas border border-subtle text-[11px] font-bold text-ink hover:border-accent/60 disabled:opacity-40 cursor-pointer"
                >
                  {ratio.label}
                </button>
              ))}
            </div>

            {showStatusToggle && onSplitStatusChange && (
              <div className="flex items-center p-0.5 rounded-xl bg-canvas border border-subtle">
                {(['Pending', 'Settled'] as const).map((statusOpt) => {
                  const active = splitStatus === statusOpt;
                  return (
                    <button
                      key={statusOpt}
                      type="button"
                      onClick={() => {
                        haptics.light();
                        onSplitStatusChange(statusOpt);
                      }}
                      className={`px-2 py-0.5 rounded-lg text-[10px] font-bold cursor-pointer transition-colors ${
                        active
                          ? statusOpt === 'Settled'
                            ? 'bg-accent text-accent-ink'
                            : 'bg-warning text-canvas'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      {statusOpt}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div>
            <input
              type="text"
              value={splitWith}
              onChange={(e) => onSplitWithChange(e.target.value)}
              maxLength={100}
              placeholder="Friend / Group Name (e.g. Vaishnavi)"
              className="w-full h-9 px-2.5 rounded-xl bg-canvas border border-subtle text-xs text-ink placeholder:text-ink-muted/65 focus:outline-none focus:border-accent"
            />
          </div>

          <div className="text-[11px] font-medium">
            {owed > 0 ? (
              <p className={splitStatus === 'Settled' ? 'text-accent' : 'text-warning'}>
                {splitStatus === 'Settled'
                  ? `Settled ✓ • ${splitWith.trim() || 'Friend'} paid back ${formatCurrency(owed)}`
                  : `${splitWith.trim() || 'Friend'} owes you ${formatCurrency(owed)} (Your spend counts as ${formatCurrency(cleanShare)})`}
              </p>
            ) : validTotal > 0 ? (
              <p className="text-ink-muted">
                Set Total Paid higher than your share ({formatCurrency(cleanShare)}) to track owed amount.
              </p>
            ) : (
              <p className="text-ink-muted">Enter Total Paid, then tap 50%, 1/3, or 1/4.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
