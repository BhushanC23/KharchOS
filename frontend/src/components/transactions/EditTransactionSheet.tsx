import { useMemo, useState, type FormEvent } from 'react';
import { AnimatePresence, motion, type PanInfo } from 'framer-motion';
import { Trash2, X } from 'lucide-react';
import { CURRENCY_SYMBOL } from '../../config/appConfig';
import { useFinance } from '../../context/contextStore';
import type {
  LocalTransaction,
  PaymentMode,
  SplitStatus,
  TransactionType,
} from '../../types/finance';
import { getCategoryVisual } from '../../utils/categoryMeta';
import { haptics } from '../../utils/haptics';
import { SplitBillSection } from './SplitBillSection';

const MAX_AMOUNT = 10_000_000;
const PAYMENT_MODES: readonly PaymentMode[] = ['UPI', 'Cash', 'Card'] as const;
const FALLBACK_EXPENSE_CATS = [
  'Mess & Food',
  'Daily & Travel',
  'PG & Rent',
  'Essentials & Misc',
] as const;

function isValidCalendarDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function normalizePaymentMode(mode: string): PaymentMode {
  if (mode === 'Cash' || mode === 'Card' || mode === 'UPI') return mode;
  return 'UPI';
}

interface EditSheetInnerProps {
  txn: LocalTransaction;
  onClose: () => void;
}

function EditTransactionSheetInner({ txn, onClose }: EditSheetInnerProps) {
  const { budget, updateTransaction, deleteTransaction } = useFinance();

  const expenseCategories = useMemo(() => {
    const active = budget.categories
      .filter((c) => c.type === 'Expense' && c.active)
      .map((c) => c.key);
    const base = active.length > 0 ? active : [...FALLBACK_EXPENSE_CATS];
    if (txn.type === 'Expense' && txn.category && !base.includes(txn.category)) {
      return [...base, txn.category];
    }
    return base;
  }, [budget.categories, txn.type, txn.category]);

  const investmentCategories = useMemo(() => {
    const active = budget.categories
      .filter((c) => c.type === 'Investment' && c.active && c.key !== 'Savings_Target')
      .map((c) => c.key);
    const base = active.length > 0 ? active : ['Investments'];
    if (txn.type === 'Investment' && txn.category && !base.includes(txn.category)) {
      return [...base, txn.category];
    }
    return base;
  }, [budget.categories, txn.type, txn.category]);

  const [txnType, setTxnType] = useState<TransactionType>(txn.type);
  const [amountInput, setAmountInput] = useState<string>(String(txn.amount));
  const [category, setCategory] = useState<string>(txn.category);
  const [note, setNote] = useState<string>(txn.note);
  const [paymentMode, setPaymentMode] = useState<PaymentMode>(() =>
    normalizePaymentMode(txn.payment_mode)
  );
  const [dateInput, setDateInput] = useState<string>(txn.date);
  const [timeInput, setTimeInput] = useState<string>(txn.time.slice(0, 5));
  const [splitEnabled, setSplitEnabled] = useState<boolean>(
    () =>
      txn.type === 'Expense' &&
      typeof txn.split_total === 'number' &&
      txn.split_total > txn.amount
  );
  const [splitTotalStr, setSplitTotalStr] = useState<string>(() =>
    txn.split_total && txn.split_total > txn.amount ? String(txn.split_total) : ''
  );
  const [splitWith, setSplitWith] = useState<string>(() => txn.split_with ?? '');
  const [splitStatus, setSplitStatus] = useState<'Pending' | 'Settled'>(() =>
    txn.split_status === 'Settled' ? 'Settled' : 'Pending'
  );
  const [confirmDelete, setConfirmDelete] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const visibleCategories =
    txnType === 'Investment' ? investmentCategories : expenseCategories;

  const handleTypeSwitch = (nextType: TransactionType) => {
    if (nextType === txnType) return;
    haptics.light();
    setTxnType(nextType);
    if (nextType === 'Investment') {
      setSplitEnabled(false);
    }
    const pool = nextType === 'Investment' ? investmentCategories : expenseCategories;
    if (!pool.includes(category)) {
      setCategory(pool[0] ?? (nextType === 'Investment' ? 'Investments' : 'Mess & Food'));
    }
  };

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const parsedAmount = Number(amountInput);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0 || parsedAmount > MAX_AMOUNT) {
      haptics.error();
      setErrorMsg(`Amount must be between ₹0.01 and ₹1,00,00,000.`);
      return;
    }

    if (!isValidCalendarDate(dateInput)) {
      haptics.error();
      setErrorMsg('Please enter a valid YYYY-MM-DD date.');
      return;
    }

    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(timeInput)) {
      haptics.error();
      setErrorMsg('Please enter a valid HH:MM time.');
      return;
    }

    // Preserve original seconds if user did not alter HH:MM.
    const nextTime =
      timeInput === txn.time.slice(0, 5) && /^\d{2}:\d{2}:\d{2}$/.test(txn.time)
        ? txn.time
        : `${timeInput}:00`;

    let nextSplitTotal: number | null = null;
    let nextSplitWith = '';
    let nextSplitStatus: SplitStatus = '';

    if (txnType === 'Expense' && splitEnabled && splitTotalStr.trim() !== '') {
      const parsedTotal = Number(splitTotalStr);
      if (!Number.isFinite(parsedTotal) || parsedTotal <= parsedAmount || parsedTotal > MAX_AMOUNT) {
        haptics.error();
        setErrorMsg('Total Paid must be greater than your personal share.');
        return;
      }
      nextSplitTotal = parsedTotal;
      nextSplitWith = splitWith.trim().slice(0, 100);
      nextSplitStatus = splitStatus;
    }

    updateTransaction({
      txn_id: txn.txn_id,
      type: txnType,
      amount: parsedAmount,
      category,
      note,
      payment_mode: paymentMode,
      date: dateInput,
      time: nextTime,
      split_total: nextSplitTotal,
      split_with: nextSplitWith,
      split_status: nextSplitStatus,
    });
  };

  const handleDeleteClick = () => {
    if (!confirmDelete) {
      haptics.light();
      setConfirmDelete(true);
      return;
    }
    deleteTransaction(txn.txn_id);
  };

  const handleDragEnd = (_event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (info.offset.y > 90 || info.velocity.y > 500) {
      haptics.light();
      onClose();
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      onClick={onClose}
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
        aria-label="Edit Transaction"
        className="w-full max-w-[430px] rounded-t-[28px] bg-surface border-t border-x border-subtle px-4 pt-2.5 pb-5 safe-bottom-dock shadow-2xl max-h-[90dvh] overflow-y-auto"
      >
        {/* Drag handle */}
        <div className="flex justify-center pb-2 cursor-grab active:cursor-grabbing">
          <div className="w-10 h-1 rounded-full bg-ink-muted/35" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between gap-2 pb-3">
          <h2 className="text-sm font-bold text-ink">Edit Transaction</h2>
          <button
            type="button"
            onClick={() => {
              haptics.light();
              onClose();
            }}
            aria-label="Close Edit Sheet"
            className="w-8 h-8 rounded-full bg-surface-elevated border border-subtle flex items-center justify-center text-ink-muted hover:text-ink cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-3.5">
          {/* Type & Payment Mode Row */}
          <div className="flex items-center justify-between gap-2">
            <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-surface-elevated border border-subtle flex-1">
              {(['Expense', 'Investment'] as const).map((typeOption) => {
                const active = txnType === typeOption;
                return (
                  <button
                    key={typeOption}
                    type="button"
                    onClick={() => handleTypeSwitch(typeOption)}
                    className={`py-1.5 px-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                      active ? 'bg-accent text-accent-ink' : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    {typeOption}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center p-1 rounded-2xl bg-surface-elevated border border-subtle shrink-0">
              {PAYMENT_MODES.map((mode) => {
                const active = paymentMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => {
                      haptics.light();
                      setPaymentMode(mode);
                    }}
                    className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold transition-colors cursor-pointer ${
                      active ? 'bg-contrast text-contrast-ink' : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    {mode}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Amount */}
          <div>
            <label htmlFor="edit-amount" className="block text-xs font-semibold text-ink-muted mb-1">
              Amount ({CURRENCY_SYMBOL})
            </label>
            <div className="relative">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-base font-bold text-ink-muted font-mono-nums">
                {CURRENCY_SYMBOL}
              </span>
              <input
                id="edit-amount"
                type="number"
                step="0.01"
                min="0.01"
                max={MAX_AMOUNT}
                inputMode="decimal"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                className="w-full h-12 pl-8 pr-4 rounded-2xl bg-surface-elevated border border-subtle text-lg font-extrabold font-mono-nums text-ink focus:outline-none focus:border-accent"
              />
            </div>
          </div>

          {/* Category Pills */}
          <div>
            <span className="block text-xs font-semibold text-ink-muted mb-1.5">Category</span>
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
              {visibleCategories.map((cat) => {
                const { Icon, shortLabel } = getCategoryVisual(cat);
                const active = category === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => {
                      haptics.light();
                      setCategory(cat);
                    }}
                    className={`shrink-0 px-3 py-1.5 rounded-2xl text-xs font-semibold flex items-center gap-1.5 border transition-colors cursor-pointer ${
                      active
                        ? 'bg-accent text-accent-ink border-accent'
                        : 'bg-surface-elevated text-ink-muted border-subtle hover:text-ink'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" strokeWidth={2} />
                    <span>{shortLabel}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Note */}
          <div>
            <label htmlFor="edit-note" className="block text-xs font-semibold text-ink-muted mb-1">
              Note
            </label>
            <input
              id="edit-note"
              type="text"
              value={note}
              maxLength={200}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Optional note..."
              className="w-full h-10 px-3.5 rounded-2xl bg-surface-elevated border border-subtle text-xs text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent"
            />
          </div>

          {txnType === 'Expense' && (
            <SplitBillSection
              enabled={splitEnabled}
              onToggle={(nextEnabled) => {
                setSplitEnabled(nextEnabled);
                if (nextEnabled && !splitTotalStr) {
                  const cur = Number(amountInput);
                  if (Number.isFinite(cur) && cur > 0) {
                    setSplitTotalStr(String(cur));
                  }
                }
              }}
              totalPaidStr={splitTotalStr}
              onTotalPaidChange={setSplitTotalStr}
              myShareAmount={Number(amountInput) || 0}
              onMyShareChange={(share) => setAmountInput(share > 0 ? String(share) : '')}
              splitWith={splitWith}
              onSplitWithChange={setSplitWith}
              splitStatus={splitStatus}
              onSplitStatusChange={setSplitStatus}
              showStatusToggle
            />
          )}

          {/* Date & Time */}
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="edit-date" className="block text-xs font-semibold text-ink-muted mb-1">
                Date (IST)
              </label>
              <input
                id="edit-date"
                type="date"
                value={dateInput}
                onChange={(e) => setDateInput(e.target.value)}
                className="w-full h-10 px-3 rounded-2xl bg-surface-elevated border border-subtle text-xs font-mono-nums text-ink focus:outline-none focus:border-accent"
              />
            </div>

            <div>
              <label htmlFor="edit-time" className="block text-xs font-semibold text-ink-muted mb-1">
                Time (IST)
              </label>
              <input
                id="edit-time"
                type="time"
                value={timeInput}
                onChange={(e) => setTimeInput(e.target.value)}
                className="w-full h-10 px-3 rounded-2xl bg-surface-elevated border border-subtle text-xs font-mono-nums text-ink focus:outline-none focus:border-accent"
              />
            </div>
          </div>

          {errorMsg && (
            <p className="text-xs font-medium text-danger px-1">{errorMsg}</p>
          )}

          {/* Action Buttons */}
          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={handleDeleteClick}
              className={`py-3 px-4 rounded-2xl text-xs font-bold flex items-center justify-center gap-1.5 border transition-colors shrink-0 cursor-pointer ${
                confirmDelete
                  ? 'bg-danger text-white border-danger'
                  : 'bg-danger/12 text-danger border-danger/25 hover:bg-danger/20'
              }`}
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{confirmDelete ? 'Confirm Delete?' : 'Delete'}</span>
            </button>

            <button
              type="submit"
              className="flex-1 py-3 px-4 rounded-2xl bg-accent text-accent-ink font-extrabold text-sm active:scale-[0.98] transition-transform cursor-pointer"
            >
              Save Changes
            </button>
          </div>
        </form>
      </motion.div>
    </motion.div>
  );
}

export function EditTransactionSheet() {
  const { editingTransaction, closeEditTransaction } = useFinance();

  return (
    <AnimatePresence>
      {editingTransaction && (
        <EditTransactionSheetInner
          key={editingTransaction.txn_id}
          txn={editingTransaction}
          onClose={closeEditTransaction}
        />
      )}
    </AnimatePresence>
  );
}
