import { useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, Flame, Layers, Plus, SlidersHorizontal } from 'lucide-react';
import { AnimatedAmount } from '../components/common/AnimatedAmount';
import { Amount } from '../components/common/Amount';
import { IosInstallBanner } from '../components/pwa/IosInstallBanner';
import { TransactionRow } from '../components/transactions/TransactionRow';
import { FEATURES } from '../config/appConfig';
import { useApp, useFinance } from '../context/contextStore';
import { getCategoryVisual } from '../utils/categoryMeta';
import { haptics } from '../utils/haptics';
import { formatISTShortDate, formatMonthYearLabel } from '../utils/istDate';

export function HomePage() {
  const { isCloudConfigured, jumpToHistoryWithCategory } = useApp();
  const { currentMonth, metrics, budget, openQuickAdd, openEditTransaction, openBudgetSheet } =
    useFinance();
  const [selectedDayDate, setSelectedDayDate] = useState<string | null>(null);

  const { summary, categoryBreakdown, last7Days, dailyBunches, todayIST } = metrics;

  const todayBunch = dailyBunches.find((b) => b.date === todayIST) ?? null;
  const maxWeekExpense = Math.max(...last7Days.map((d) => d.totalExpense), 0);
  const weekTotal = last7Days.reduce((acc, d) => acc + d.totalExpense, 0);

  const inspectedDay =
    selectedDayDate !== null
      ? (last7Days.find((d) => d.date === selectedDayDate) ?? null)
      : null;

  const isTodayOverSafe =
    summary.todaySpent > summary.safeToSpendToday && summary.safeToSpendToday > 0;

  return (
    <div className="space-y-4">
      {/* 1. Electric Mint Hero Card */}
      {!metrics.budgetConfigured ? (
        <section className="rounded-3xl bg-accent text-accent-ink p-5 relative overflow-hidden">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider opacity-85">
              Spent this month
            </span>
            <span className="px-2.5 py-1 rounded-full bg-black/12 text-[11px] font-bold font-mono-nums">
              {formatMonthYearLabel(currentMonth)}
            </span>
          </div>

          <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2">
            <AnimatedAmount
              value={summary.totalSpent}
              className="text-[36px] leading-none font-extrabold tracking-tight"
            />
            <span className="px-2.5 py-1 rounded-full bg-black/12 text-[11px] font-bold">
              No monthly budget set
            </span>
          </div>

          <div className="mt-5 flex items-center gap-2">
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={() => openBudgetSheet(currentMonth)}
              className="flex-1 py-3 px-4 rounded-2xl bg-white text-[#09090B] font-extrabold text-xs sm:text-sm flex items-center justify-center gap-1.5 shadow-xs cursor-pointer"
            >
              <SlidersHorizontal className="w-4 h-4" strokeWidth={2.4} />
              <span>Set Budget for {formatMonthYearLabel(currentMonth)}</span>
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.95 }}
              onClick={() => openQuickAdd('Expense')}
              className="py-3 px-3.5 rounded-2xl bg-black/14 hover:bg-black/20 text-accent-ink font-bold text-xs flex items-center justify-center gap-1 shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={2.5} />
              <span>Add Expense</span>
            </motion.button>
          </div>
        </section>
      ) : (
        <section className="rounded-3xl bg-accent text-accent-ink p-5 relative overflow-hidden">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider opacity-85">
              Remaining this month
            </span>

            <button
              type="button"
              onClick={() => openBudgetSheet(currentMonth)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/14 hover:bg-black/22 text-[11px] font-bold transition-colors cursor-pointer"
            >
              <SlidersHorizontal className="w-3 h-3" />
              <span>Reset / Edit</span>
            </button>
          </div>

          <div className="mt-3">
            <AnimatedAmount
              value={summary.remainingBalance}
              className="text-[36px] leading-none font-extrabold tracking-tight"
            />
          </div>

          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/12 text-[11px] font-bold">
              <span>Spent</span>
              <Amount value={summary.totalSpent} />
              <span className="opacity-70">/</span>
              <Amount value={budget.spendLimit ?? budget.monthlySalary} />
            </span>

            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/12 text-[11px] font-bold">
              <span>Save Goal</span>
              <Amount value={budget.savingsTarget} />
            </span>

            {FEATURES.INVESTMENTS && summary.totalInvested > 0 && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/12 text-[11px] font-bold">
                <span>Invested</span>
                <Amount value={summary.totalInvested} />
              </span>
            )}
          </div>

          <div className="mt-5 flex items-center gap-2">
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={() => openQuickAdd('Expense')}
              className="flex-1 py-3 px-4 rounded-2xl bg-white text-[#09090B] font-extrabold text-xs sm:text-sm flex items-center justify-center gap-1.5 shadow-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" strokeWidth={2.6} />
              <span>Quick Add Expense</span>
            </motion.button>

            {FEATURES.INVESTMENTS && (
              <motion.button
                type="button"
                whileTap={{ scale: 0.95 }}
                onClick={() => openQuickAdd('Investment')}
                className="py-3 px-3.5 rounded-2xl bg-black/14 hover:bg-black/20 text-accent-ink font-bold text-xs flex items-center justify-center gap-1 shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={2.5} />
                <span>Invest</span>
              </motion.button>
            )}
          </div>
        </section>
      )}

      {/* Optional iOS Safari Home Screen Install Banner (hidden on Android/Desktop/Standalone) */}
      <IosInstallBanner />

      {/* 2. Middle 2-Card Bento Row */}
      <div className="grid grid-cols-2 gap-3">
        {/* Left High-Contrast Today Card */}
        <section className="rounded-3xl bg-contrast text-contrast-ink p-4 flex flex-col justify-between min-h-[146px]">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold opacity-80">Today</span>
            <Flame className="w-4 h-4 text-warning" strokeWidth={2.2} />
          </div>

          <div className="my-2">
            <Amount
              value={summary.todaySpent}
              className="text-[26px] leading-none font-extrabold tracking-tight"
            />
          </div>

          {metrics.budgetConfigured ? (
            <div
              className={`inline-flex items-center gap-1 self-start px-2.5 py-1 rounded-full text-[11px] font-bold ${
                isTodayOverSafe
                  ? 'bg-danger/20 text-danger'
                  : 'bg-accent/18 text-accent'
              }`}
            >
              <span>Safe:</span>
              <Amount value={summary.safeToSpendToday} />
              <span>/day</span>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => openBudgetSheet(currentMonth)}
              className="inline-flex items-center gap-1 self-start px-2.5 py-1 rounded-full bg-white/15 text-[11px] font-bold hover:opacity-90 cursor-pointer"
            >
              <span>Set budget →</span>
            </button>
          )}
        </section>

        {/* Right Interactive Weekly Activity 7-Bar Card */}
        <section className="rounded-3xl bento-card p-4 flex flex-col justify-between min-h-[146px]">
          <div className="flex items-start justify-between gap-1">
            <div>
              <span className="text-xs font-semibold text-ink-muted block">
                Weekly Activity
              </span>
              <span className="text-[11px] font-semibold text-ink font-mono-nums mt-0.5 block">
                {inspectedDay ? (
                  <>
                    {formatISTShortDate(inspectedDay.date)} •{' '}
                    <Amount value={inspectedDay.totalExpense} />
                  </>
                ) : (
                  <>
                    7d: <Amount value={weekTotal} />
                  </>
                )}
              </span>
            </div>
          </div>

          <div className="flex items-end justify-between gap-1.5 h-[72px] pt-2">
            {last7Days.map((day) => {
              const ratio = maxWeekExpense > 0 ? day.totalExpense / maxWeekExpense : 0;
              const barHeightPct =
                day.totalExpense > 0 ? Math.max(16, Math.round(ratio * 100)) : 8;
              const isSelected = selectedDayDate === day.date;

              return (
                <button
                  key={day.date}
                  type="button"
                  onClick={() => {
                    haptics.light();
                    setSelectedDayDate((prev) => (prev === day.date ? null : day.date));
                  }}
                  aria-label={`${formatISTShortDate(day.date)}: ${day.totalExpense}`}
                  className="flex-1 h-full flex flex-col items-center justify-end gap-1 cursor-pointer group"
                >
                  <div className="w-full flex-1 flex items-end justify-center">
                    <motion.div
                      initial={{ scaleY: 0 }}
                      animate={{ scaleY: 1 }}
                      transition={{ type: 'spring', stiffness: 320, damping: 28 }}
                      style={{
                        height: `${barHeightPct}%`,
                        transformOrigin: 'bottom',
                      }}
                      className={`w-full max-w-[14px] rounded-full transition-colors ${
                        day.isToday
                          ? 'bg-accent'
                          : isSelected
                            ? 'bg-contrast'
                            : day.totalExpense > 0
                              ? 'bg-ink-muted/45 group-hover:bg-ink-muted/70'
                              : 'bg-surface-elevated border border-subtle'
                      }`}
                    />
                  </div>
                  <span
                    className={`text-[10px] font-mono-nums leading-none ${
                      day.isToday || isSelected
                        ? 'font-bold text-ink'
                        : 'text-ink-muted'
                    }`}
                  >
                    {day.dayLabel}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      </div>

      {/* 3. Interactive Category Health Strip (tap row to filter History) */}
      <section className="rounded-3xl bento-card p-4 space-y-2">
        <div className="flex items-center justify-between pb-1">
          <h2 className="text-sm font-bold text-ink">Category Health</h2>
          <span className="text-[11px] font-medium text-ink-muted">
            {summary.daysRemainingInMonth}d left in month
          </span>
        </div>

        <div className="space-y-1.5">
          {categoryBreakdown.map((cat) => {
            const { Icon } = getCategoryVisual(cat.category);
            const clampedWidth = Math.min(100, Math.max(cat.spent > 0 ? 4 : 0, cat.percent));
            const barColorClass =
              cat.status === 'danger'
                ? 'bg-danger'
                : cat.status === 'warning'
                  ? 'bg-warning'
                  : 'bg-accent';

            return (
              <button
                key={cat.category}
                type="button"
                onClick={() => jumpToHistoryWithCategory(cat.category)}
                className="w-full text-left rounded-2xl px-2 py-2 hover:bg-surface-elevated/60 active:scale-[0.99] transition-all space-y-1.5 cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-6 h-6 rounded-xl bg-surface-elevated border border-subtle flex items-center justify-center text-ink-muted shrink-0">
                      <Icon className="w-3.5 h-3.5" strokeWidth={2} />
                    </span>
                    <span className="font-semibold text-ink truncate">{cat.category}</span>
                  </div>

                  <div className="text-[11px] font-mono-nums text-ink-muted shrink-0">
                    <Amount value={cat.spent} className="text-ink font-semibold" />
                    <span className="mx-1">/</span>
                    <Amount value={cat.limit} />
                  </div>
                </div>

                <div className="h-1.5 w-full rounded-full bg-surface-elevated overflow-hidden">
                  <motion.div
                    initial={{ scaleX: 0 }}
                    animate={{ scaleX: 1 }}
                    transition={{ type: 'spring', stiffness: 280, damping: 28 }}
                    style={{
                      width: `${clampedWidth}%`,
                      transformOrigin: 'left',
                    }}
                    className={`h-full rounded-full ${barColorClass}`}
                  />
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 4. Today's Bunch Section (tappable rows + "See all ->" link) */}
      <section className="rounded-3xl bento-card p-4">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2 min-w-0">
            <Layers className="w-4 h-4 text-accent shrink-0" />
            <h2 className="text-sm font-bold text-ink truncate">Today&apos;s Bunch</h2>
            {todayBunch && todayBunch.count > 0 && (
              <span className="text-[10px] font-semibold font-mono-nums text-ink-muted px-2 py-0.5 rounded-full bg-surface-elevated border border-subtle shrink-0">
                {todayBunch.count} • <Amount value={todayBunch.totalExpense} />
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => jumpToHistoryWithCategory(null)}
            className="text-xs font-bold text-accent inline-flex items-center gap-1 shrink-0 hover:opacity-85 cursor-pointer"
          >
            <span>See all</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {!todayBunch || todayBunch.items.length === 0 ? (
          <div className="rounded-2xl bg-surface-elevated/60 border border-subtle px-4 py-6 text-center">
            <p className="text-xs font-semibold text-ink">No expenses logged today</p>
            <p className="text-[11px] text-ink-muted mt-1">
              Log chai, poha, auto, or SIPs in under 3 seconds.
            </p>
            <button
              type="button"
              onClick={() => openQuickAdd('Expense')}
              className="mt-3 px-4 py-2 rounded-2xl bg-accent text-accent-ink text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={2.5} />
              <span>Add first entry</span>
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            {todayBunch.items.map((item) => (
              <TransactionRow
                key={item.txn_id}
                txn={item}
                showSyncStatus={isCloudConfigured}
                onSelect={openEditTransaction}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
