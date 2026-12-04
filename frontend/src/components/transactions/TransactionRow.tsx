import { Check } from 'lucide-react';
import { FEATURES } from '../../config/appConfig';
import type { LocalTransaction } from '../../types/finance';
import { getCategoryVisual } from '../../utils/categoryMeta';
import { formatISTTime12h } from '../../utils/istDate';
import { Amount } from '../common/Amount';

interface TransactionRowProps {
  txn: LocalTransaction;
  showSyncStatus: boolean;
  onSelect: (txn: LocalTransaction) => void;
  subtitlePrefix?: string;
}

export function TransactionRow({
  txn,
  showSyncStatus,
  onSelect,
  subtitlePrefix,
}: TransactionRowProps) {
  const { Icon } = getCategoryVisual(txn.category);
  const isInvestment = FEATURES.INVESTMENTS && txn.type === 'Investment';
  const syncState = txn.syncStatus ?? 'synced';

  return (
    <button
      type="button"
      onClick={() => onSelect(txn)}
      className="w-full text-left rounded-2xl bg-surface-elevated/70 hover:bg-surface-elevated active:scale-[0.99] transition-all border border-subtle px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer"
    >
      <div className="flex items-center gap-3 min-w-0">
        <div
          className={`w-9 h-9 rounded-2xl flex items-center justify-center shrink-0 ${
            isInvestment
              ? 'bg-accent/15 text-accent'
              : 'bg-canvas border border-subtle text-ink-muted'
          }`}
        >
          <Icon className="w-4 h-4" strokeWidth={2} />
        </div>

        <div className="min-w-0">
          <p className="text-xs font-bold text-ink truncate">
            {txn.note || txn.category}
          </p>
          <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[10px] text-ink-muted">
            {subtitlePrefix && (
              <>
                <span className="font-mono-nums">{subtitlePrefix}</span>
                <span>•</span>
              </>
            )}
            <span className="font-mono-nums">{formatISTTime12h(txn.time)}</span>
            {txn.payment_mode && (
              <>
                <span>•</span>
                <span className="px-1.5 py-0.2 rounded-md bg-canvas border border-subtle font-semibold text-ink">
                  {txn.payment_mode}
                </span>
              </>
            )}
            {FEATURES.SPLITS &&
              typeof txn.split_total === 'number' &&
              txn.split_total > txn.amount && (
                txn.split_status === 'Settled' ? (
                  <span className="px-1.5 py-0.5 rounded-md bg-accent/15 text-accent font-semibold">
                    Settled ✓
                  </span>
                ) : (
                  <span className="px-1.5 py-0.5 rounded-md bg-warning/15 text-warning font-semibold">
                    Split • <Amount value={txn.split_owed ?? txn.split_total - txn.amount} /> owed
                  </span>
                )
              )}
            {showSyncStatus && (
              <span
                title={
                  syncState === 'pending'
                    ? 'Pending cloud sync'
                    : syncState === 'failed'
                      ? 'Sync failed'
                      : 'Synced to Sheet'
                }
                className="inline-flex items-center"
              >
                {syncState === 'pending' ? (
                  <span className="w-1.5 h-1.5 rounded-full bg-warning" />
                ) : syncState === 'failed' ? (
                  <span className="w-1.5 h-1.5 rounded-full bg-danger" />
                ) : (
                  <Check className="w-3 h-3 text-accent" strokeWidth={2.5} />
                )}
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="text-right shrink-0">
        <span
          className={`text-sm font-bold font-mono-nums ${
            isInvestment ? 'text-accent' : 'text-ink'
          }`}
        >
          {isInvestment ? '+' : '-'}
          <Amount value={txn.amount} />
        </span>
      </div>
    </button>
  );
}
