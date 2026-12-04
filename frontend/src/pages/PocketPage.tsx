import { useCallback, useMemo, useState, type FormEvent } from 'react';
import { motion } from 'framer-motion';
import {
  Check,
  Pencil,
  PiggyBank,
  Plus,
  RefreshCw,
  Sparkles,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { AnimatedAmount } from '../components/common/AnimatedAmount';
import { Amount } from '../components/common/Amount';
import { TransactionRow } from '../components/transactions/TransactionRow';
import { CURRENCY_SYMBOL, STORAGE_KEYS } from '../config/appConfig';
import { useApp, useFinance } from '../context/contextStore';
import { fetchAiInsightsViaApi, type AiInsightsResult } from '../services/aiClient';
import type { BudgetUpdateEntry } from '../types/finance';
import { buildAggregatedInsightsStats, roundMoney } from '../utils/financeCalc';
import { haptics } from '../utils/haptics';
import {
  formatMonthYearLabel,
  getDaysElapsedAndTotalInISTMonth,
} from '../utils/istDate';

const AI_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

interface CachedAiMonthEntry {
  cacheKey: string;
  cachedAt: number;
  result: AiInsightsResult;
}

function readAiCacheEntry(monthKey: string, expectedCacheKey: string): CachedAiMonthEntry | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.AI_INSIGHTS_CACHE);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, CachedAiMonthEntry>;
    const entry = map?.[monthKey];
    if (!entry || entry.cacheKey !== expectedCacheKey) return null;
    if (typeof entry.cachedAt !== 'number' || Date.now() - entry.cachedAt > AI_CACHE_TTL_MS) {
      return null;
    }
    return entry;
  } catch {
    return null;
  }
}

function writeAiCacheEntry(monthKey: string, entry: CachedAiMonthEntry): void {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.AI_INSIGHTS_CACHE);
    const map = raw ? (JSON.parse(raw) as Record<string, CachedAiMonthEntry>) : {};
    map[monthKey] = entry;
    localStorage.setItem(STORAGE_KEYS.AI_INSIGHTS_CACHE, JSON.stringify(map));
  } catch {
    // Ignore quota errors cleanly.
  }
}

const MAX_BUDGET_LIMIT = 10_000_000;

const SLICE_COLORS: Record<string, string> = {
  Investments: '#2CE584',
  'PG & Rent': '#38BDF8',
  'Mess & Food': '#F59E0B',
  'Daily & Travel': '#A78BFA',
  'Essentials & Misc': '#FB7185',
};
const FALLBACK_SLICE_COLOR = '#94A3B8';

interface DonutSlice {
  key: string;
  amount: number;
  percent: number;
  color: string;
  dashArray: string;
  dashOffset: number;
}

export function PocketPage() {
  const { isCloudConfigured } = useApp();
  const {
    selectedMonth,
    selectedMetrics,
    metrics,
    transactions: allTransactions,
    budget,
    openQuickAdd,
    openEditTransaction,
    settleSplitTransaction,
    updateBudget,
  } = useFinance();

  const [selectedSliceKey, setSelectedSliceKey] = useState<string | null>(null);
  const [editingLimits, setEditingLimits] = useState(false);
  const [draftLimits, setDraftLimits] = useState<Record<string, string>>({});
  const [budgetError, setBudgetError] = useState<string | null>(null);

  const { summary, categoryBreakdown, transactions } = selectedMetrics;

  const pendingSplitTxns = useMemo(
    () =>
      allTransactions
        .filter(
          (t) =>
            t.type === 'Expense' &&
            typeof t.split_total === 'number' &&
            t.split_total > t.amount &&
            t.split_status !== 'Settled'
        )
        .sort((a, b) => b.date.localeCompare(a.date) || b.time.localeCompare(a.time)),
    [allTransactions]
  );

  const insightsCacheKey = `${selectedMonth}:${transactions.length}:${summary.totalSpent}:${summary.totalInvested}`;
  const [aiLiveResult, setAiLiveResult] = useState<{
    cacheKey: string;
    entry: CachedAiMonthEntry;
  } | null>(null);
  const [aiLoading, setAiLoading] = useState<boolean>(false);
  const [aiErrorState, setAiErrorState] = useState<{
    cacheKey: string;
    message: string;
  } | null>(null);

  const aiCachedEntry = useMemo(
    () =>
      (aiLiveResult?.cacheKey === insightsCacheKey ? aiLiveResult.entry : null) ??
      readAiCacheEntry(selectedMonth, insightsCacheKey),
    [aiLiveResult, insightsCacheKey, selectedMonth]
  );

  const aiError =
    aiErrorState?.cacheKey === insightsCacheKey ? aiErrorState.message : null;

  const handleAnalyzeMonth = useCallback(
    async (forceRefresh = false) => {
      if (!forceRefresh) {
        const cached = readAiCacheEntry(selectedMonth, insightsCacheKey);
        if (cached) {
          setAiLiveResult({ cacheKey: insightsCacheKey, entry: cached });
          setAiErrorState(null);
          return;
        }
      }

      haptics.light();
      setAiLoading(true);
      setAiErrorState(null);
      try {
        const statsPayload = buildAggregatedInsightsStats(selectedMetrics, budget);
        const res = await fetchAiInsightsViaApi(statsPayload);
        if (!res.ok) {
          setAiErrorState({ cacheKey: insightsCacheKey, message: res.error });
          return;
        }

        const entry: CachedAiMonthEntry = {
          cacheKey: insightsCacheKey,
          cachedAt: Date.now(),
          result: res.data,
        };
        writeAiCacheEntry(selectedMonth, entry);
        setAiLiveResult({ cacheKey: insightsCacheKey, entry });
        haptics.success();
      } finally {
        setAiLoading(false);
      }
    },
    [selectedMonth, insightsCacheKey, selectedMetrics, budget]
  );

  const investmentTxns = useMemo(
    () => transactions.filter((t) => t.type === 'Investment'),
    [transactions]
  );

  const goalPct =
    budget.savingsTarget > 0
      ? Math.min(100, Math.round((summary.totalInvested / budget.savingsTarget) * 100))
      : summary.totalInvested > 0
        ? 100
        : 0;
  const goalAchieved = budget.savingsTarget > 0 && summary.totalInvested >= budget.savingsTarget;

  // Build SVG Donut Ring geometry (r=44 -> circumference ~ 276.46).
  const radius = 44;
  const circumference = 2 * Math.PI * radius;

  const { slices, totalOutflow } = useMemo(() => {
    const rawItems: Array<{ key: string; amount: number; color: string }> = [];
    for (const cat of categoryBreakdown) {
      if (cat.spent > 0) {
        rawItems.push({
          key: cat.category,
          amount: cat.spent,
          color: SLICE_COLORS[cat.category] ?? FALLBACK_SLICE_COLOR,
        });
      }
    }
    if (summary.totalInvested > 0) {
      rawItems.push({
        key: 'Investments',
        amount: summary.totalInvested,
        color: SLICE_COLORS.Investments,
      });
    }

    const total = rawItems.reduce((sum, item) => sum + item.amount, 0);
    let cumulativeLen = 0;
    const computed: DonutSlice[] = rawItems.map((item) => {
      const ratio = total > 0 ? item.amount / total : 0;
      const segLen = ratio * circumference;
      const gap = rawItems.length > 1 ? Math.min(3, segLen * 0.2) : 0;
      const visibleLen = Math.max(0, segLen - gap);
      const slice: DonutSlice = {
        key: item.key,
        amount: item.amount,
        percent: Math.round(ratio * 100),
        color: item.color,
        dashArray: `${visibleLen} ${circumference - visibleLen}`,
        dashOffset: -cumulativeLen,
      };
      cumulativeLen += segLen;
      return slice;
    });

    return { slices: computed, totalOutflow: total };
  }, [categoryBreakdown, summary.totalInvested, circumference]);

  const activeSlice =
    selectedSliceKey !== null
      ? (slices.find((s) => s.key === selectedSliceKey) ?? null)
      : null;

  // Pace / Burn-rate calculations
  const { elapsedPct } = getDaysElapsedAndTotalInISTMonth(selectedMonth);
  const spendableBudget = Math.max(0, budget.monthlySalary - budget.savingsTarget);
  const spendableUsedPct =
    spendableBudget > 0
      ? Math.min(100, Math.round((summary.totalSpent / spendableBudget) * 1000) / 10)
      : summary.totalSpent > 0
        ? 100
        : 0;
  const expectedSpendToDate = spendableBudget * (elapsedPct / 100);
  const paceDelta = expectedSpendToDate - summary.totalSpent;
  const daysLeftForTrim = Math.max(1, summary.daysRemainingInMonth);
  const trimPerDay = paceDelta < 0 ? Math.ceil(Math.abs(paceDelta) / daysLeftForTrim) : 0;

  const editableExpenseCategories = useMemo(
    () => budget.categories.filter((c) => c.type === 'Expense' && c.active),
    [budget.categories]
  );

  const startEditingLimits = () => {
    haptics.light();
    const initial: Record<string, string> = {
      Monthly_Salary: String(budget.monthlySalary),
      Savings_Target: String(budget.savingsTarget),
    };
    for (const cat of editableExpenseCategories) {
      initial[cat.key] = String(cat.monthlyLimit);
    }
    setDraftLimits(initial);
    setBudgetError(null);
    setEditingLimits(true);
  };

  const handleSaveBudget = (e: FormEvent) => {
    e.preventDefault();
    setBudgetError(null);

    const updates: BudgetUpdateEntry[] = [];
    for (const [key, rawVal] of Object.entries(draftLimits)) {
      const num = Number(rawVal);
      if (!Number.isFinite(num) || num < 0 || num > MAX_BUDGET_LIMIT) {
        haptics.error();
        setBudgetError(`"${key}" limit must be between 0 and ₹1,00,00,000.`);
        return;
      }
      updates.push({ key, monthlyLimit: num });
    }

    updateBudget(updates);
    setEditingLimits(false);
  };

  return (
    <div className="space-y-4">
      {/* 1. Vibrant Electric Mint Investment Pocket Card */}
      <section className="rounded-3xl bg-accent text-accent-ink p-5 text-center relative overflow-hidden">
        <div className="flex flex-col items-center">
          <div className="w-11 h-11 rounded-2xl bg-black/12 flex items-center justify-center mb-2.5">
            <PiggyBank className="w-5 h-5" strokeWidth={2.2} />
          </div>

          <span className="text-xs font-bold uppercase tracking-wider opacity-85">
            Investment Pocket • {formatMonthYearLabel(selectedMonth)}
          </span>

          <div className="mt-2">
            <AnimatedAmount
              value={summary.totalInvested}
              className="text-[38px] leading-none font-extrabold tracking-tight"
            />
          </div>

          <div className="mt-2.5 inline-flex items-center gap-2 px-3 py-1 rounded-full bg-black/12 text-[11px] font-bold">
            <span>
              Goal: <Amount value={budget.savingsTarget} />
            </span>
            <span className="opacity-60">•</span>
            <span>
              {goalAchieved ? 'Goal achieved ✓' : `${goalPct}% of monthly goal`}
            </span>
          </div>
        </div>

        {/* Dual EcoFin Action Pills */}
        <div className="grid grid-cols-2 gap-2.5 mt-5">
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={() => openQuickAdd('Investment')}
            className="py-3 px-4 rounded-2xl bg-[#09090B] text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-xs cursor-pointer"
          >
            <Plus className="w-4 h-4" strokeWidth={2.5} />
            <span>Invest</span>
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={() => openQuickAdd('Expense')}
            className="py-3 px-4 rounded-2xl bg-black/14 hover:bg-black/20 text-accent-ink font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" strokeWidth={2.5} />
            <span>Expense</span>
          </motion.button>
        </div>
      </section>

      {/* 1B. Pending Friend Split Recoveries ("To Recover") */}
      <section className="rounded-3xl bento-card p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-warning" />
            <h2 className="text-sm font-bold text-ink">To Recover</h2>
          </div>
          <span
            className={`px-2.5 py-0.5 rounded-full text-xs font-bold font-mono-nums ${
              metrics.pendingRecoveriesTotal > 0
                ? 'bg-warning/15 text-warning'
                : 'bg-surface-elevated text-ink-muted'
            }`}
          >
            <Amount value={metrics.pendingRecoveriesTotal} />
          </span>
        </div>

        {pendingSplitTxns.length === 0 ? (
          <p className="text-xs text-ink-muted">
            All settled up — no pending friend recoveries.
          </p>
        ) : (
          <div className="space-y-2">
            {pendingSplitTxns.map((txn) => {
              const owed =
                typeof txn.split_owed === 'number' && txn.split_owed > 0
                  ? txn.split_owed
                  : roundMoney((txn.split_total ?? 0) - txn.amount);
              return (
                <div
                  key={txn.txn_id}
                  className="rounded-2xl bg-surface-elevated/75 border border-subtle px-3 py-2.5 flex items-center justify-between gap-2.5"
                >
                  <button
                    type="button"
                    onClick={() => openEditTransaction(txn)}
                    className="min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <p className="text-xs font-bold text-ink truncate">
                      {txn.split_with || 'Friend'} owes <Amount value={owed} className="text-warning" />
                    </p>
                    <p className="text-[11px] text-ink-muted truncate mt-0.5">
                      {txn.note || txn.category} • <span className="font-mono-nums">{txn.date.slice(5)}</span>
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => settleSplitTransaction(txn.txn_id)}
                    className="shrink-0 px-3 py-1.5 rounded-xl bg-accent/15 border border-accent/35 text-accent text-[11px] font-bold hover:bg-accent/25 active:scale-95 transition-all cursor-pointer"
                  >
                    Mark Settled ✓
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 1C. AI Spending Coach Card */}
      <section className="rounded-3xl bento-card p-5 space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-accent" />
            <div>
              <h2 className="text-sm font-bold text-ink">AI Coach</h2>
              <p className="text-[10px] text-ink-muted">
                Aggregated stats only • {formatMonthYearLabel(selectedMonth)}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={aiLoading}
            onClick={() => void handleAnalyzeMonth(true)}
            aria-label="Refresh AI insights"
            title="Refresh AI insights"
            className="w-8 h-8 rounded-xl bg-surface-elevated border border-subtle flex items-center justify-center text-ink-muted hover:text-ink disabled:opacity-40 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${aiLoading ? 'animate-spin text-accent' : ''}`} />
          </button>
        </div>

        {aiLoading ? (
          <div className="space-y-2 animate-pulse">
            <div className="h-4 w-3/4 rounded-lg bg-surface-elevated" />
            <div className="h-12 w-full rounded-2xl bg-surface-elevated" />
            <div className="h-12 w-full rounded-2xl bg-surface-elevated" />
          </div>
        ) : aiError ? (
          <div className="rounded-2xl bg-danger/10 border border-danger/25 p-3 space-y-2">
            <p className="text-xs font-medium text-danger">{aiError}</p>
            <button
              type="button"
              onClick={() => void handleAnalyzeMonth(true)}
              className="px-3 py-1.5 rounded-xl bg-surface-elevated border border-subtle text-[11px] font-bold text-ink cursor-pointer"
            >
              Try Again
            </button>
          </div>
        ) : aiCachedEntry ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 rounded-2xl bg-surface-elevated/80 border border-subtle px-3.5 py-2.5">
              <div className="min-w-0">
                <p className="text-xs font-bold text-ink">{aiCachedEntry.result.headline}</p>
                <p className="text-[11px] text-ink-muted mt-0.5">
                  Projected month-end:{' '}
                  <Amount
                    value={aiCachedEntry.result.projectedMonthEndSpend}
                    className="font-bold text-ink"
                  />
                </p>
              </div>
              <div
                className={`shrink-0 px-2.5 py-1 rounded-xl text-xs font-extrabold font-mono-nums ${
                  aiCachedEntry.result.healthScore >= 75
                    ? 'bg-accent/15 text-accent'
                    : aiCachedEntry.result.healthScore >= 45
                      ? 'bg-warning/15 text-warning'
                      : 'bg-danger/15 text-danger'
                }`}
              >
                {aiCachedEntry.result.healthScore}/100
              </div>
            </div>

            <div className="space-y-2">
              {aiCachedEntry.result.insights.slice(0, 3).map((item, idx) => (
                <div
                  key={`${item.title}-${idx}`}
                  className={`rounded-2xl border px-3 py-2.5 ${
                    item.tone === 'positive'
                      ? 'bg-accent/8 border-accent/25'
                      : item.tone === 'warning'
                        ? 'bg-warning/10 border-warning/25'
                        : 'bg-surface-elevated/70 border-subtle'
                  }`}
                >
                  <p className="text-xs font-bold text-ink">{item.title}</p>
                  <p className="text-[11px] text-ink-muted mt-0.5 leading-relaxed">{item.detail}</p>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="rounded-2xl bg-surface-elevated/60 border border-subtle p-3.5 flex items-center justify-between gap-3">
            <p className="text-xs text-ink-muted">
              Get 3 actionable spending &amp; burn-rate tips powered by Gemini.
            </p>
            <button
              type="button"
              onClick={() => void handleAnalyzeMonth(false)}
              className="shrink-0 px-3.5 py-2 rounded-xl bg-accent text-accent-ink text-xs font-extrabold cursor-pointer active:scale-95 transition-transform"
            >
              Analyze Month
            </button>
          </div>
        )}
      </section>

      {/* 2. Monthly Insights Card: SVG Donut + Pace / Burn-Rate */}
      <section className="rounded-3xl bento-card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-ink">Monthly Insights</h2>
          <span className="text-[11px] font-medium text-ink-muted">
            {formatMonthYearLabel(selectedMonth)}
          </span>
        </div>

        <div className="flex items-center gap-4">
          {/* Interactive SVG Donut Ring */}
          <div className="relative w-28 h-28 shrink-0 flex items-center justify-center">
            <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90">
              <circle
                cx="60"
                cy="60"
                r={radius}
                fill="none"
                stroke="var(--bg-surface-elevated)"
                strokeWidth="14"
              />
              {slices.map((slice) => {
                const isSelected = selectedSliceKey === slice.key;
                const dimmed = selectedSliceKey !== null && !isSelected;
                return (
                  <circle
                    key={slice.key}
                    cx="60"
                    cy="60"
                    r={radius}
                    fill="none"
                    stroke={slice.color}
                    strokeWidth={isSelected ? '16' : '14'}
                    strokeDasharray={slice.dashArray}
                    strokeDashoffset={slice.dashOffset}
                    strokeLinecap="butt"
                    opacity={dimmed ? 0.3 : 1}
                    className="transition-all duration-200 cursor-pointer"
                    onClick={() => {
                      haptics.light();
                      setSelectedSliceKey((prev) => (prev === slice.key ? null : slice.key));
                    }}
                  />
                );
              })}
            </svg>

            <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-2">
              <span className="text-[9px] font-semibold uppercase tracking-wide text-ink-muted truncate max-w-[66px]">
                {activeSlice ? `${activeSlice.percent}%` : 'Outflow'}
              </span>
              <Amount
                value={activeSlice ? activeSlice.amount : totalOutflow}
                className="text-xs font-extrabold text-ink mt-0.5"
              />
            </div>
          </div>

          {/* Interactive Legend */}
          <div className="flex-1 min-w-0 space-y-1.5">
            {slices.length === 0 ? (
              <p className="text-xs text-ink-muted">
                Log expenses or investments to see category allocation.
              </p>
            ) : (
              slices.map((slice) => {
                const isSelected = selectedSliceKey === slice.key;
                return (
                  <button
                    key={slice.key}
                    type="button"
                    onClick={() => {
                      haptics.light();
                      setSelectedSliceKey((prev) => (prev === slice.key ? null : slice.key));
                    }}
                    className={`w-full flex items-center justify-between gap-2 text-left rounded-xl px-2 py-1 transition-colors cursor-pointer ${
                      isSelected ? 'bg-surface-elevated' : 'hover:bg-surface-elevated/50'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: slice.color }}
                      />
                      <span className="text-[11px] font-semibold text-ink truncate">
                        {slice.key}
                      </span>
                    </div>
                    <span className="text-[11px] font-mono-nums text-ink-muted shrink-0">
                      {slice.percent}%
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Pace / Burn-Rate Indicator */}
        <div className="pt-3 border-t border-subtle space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-ink-muted">Spending Pace</span>
            <span
              className={`font-bold ${
                paceDelta >= 0 ? 'text-accent' : 'text-warning'
              }`}
            >
              {paceDelta >= 0 ? (
                <>
                  On track — <Amount value={Math.round(paceDelta)} /> ahead of pace
                </>
              ) : (
                <>
                  Slightly fast — trim <Amount value={trimPerDay} />/day
                </>
              )}
            </span>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[10px] font-mono-nums text-ink-muted">
              <span>Month Elapsed: {elapsedPct}%</span>
              <span>Spendable Used: {spendableUsedPct}%</span>
            </div>
            <div className="h-2 w-full rounded-full bg-surface-elevated relative overflow-hidden">
              <div
                style={{ width: `${Math.min(100, spendableUsedPct)}%` }}
                className={`h-full rounded-full transition-all duration-300 ${
                  paceDelta >= 0 ? 'bg-accent' : 'bg-warning'
                }`}
              />
              {/* Subtle vertical marker for month elapsed % */}
              <div
                style={{ left: `${Math.min(99, elapsedPct)}%` }}
                title="Month elapsed marker"
                className="absolute top-0 bottom-0 w-0.5 bg-contrast/80"
              />
            </div>
          </div>
        </div>
      </section>

      {/* 3. Budget & Salary Controls Card */}
      <section className="rounded-3xl bento-card p-5 space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-ink">Budget &amp; Salary Controls</h2>
            <p className="text-[11px] text-ink-muted">
              Syncs with Budget_Config in Google Sheets
            </p>
          </div>

          {!editingLimits ? (
            <button
              type="button"
              onClick={startEditingLimits}
              className="px-3 py-1.5 rounded-xl bg-surface-elevated border border-subtle text-xs font-semibold text-ink flex items-center gap-1.5 hover:opacity-90 cursor-pointer"
            >
              <Pencil className="w-3 h-3 text-accent" />
              <span>Edit Limits</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                haptics.light();
                setEditingLimits(false);
                setBudgetError(null);
              }}
              className="px-3 py-1.5 rounded-xl bg-surface-elevated border border-subtle text-xs font-semibold text-ink-muted hover:text-ink flex items-center gap-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Cancel</span>
            </button>
          )}
        </div>

        {!editingLimits ? (
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-2xl bg-surface-elevated/75 border border-subtle px-3 py-2.5">
                <span className="text-[11px] text-ink-muted block">Monthly Salary</span>
                <Amount value={budget.monthlySalary} className="text-sm font-bold text-ink mt-0.5 block" />
              </div>
              <div className="rounded-2xl bg-surface-elevated/75 border border-subtle px-3 py-2.5">
                <span className="text-[11px] text-ink-muted block">Savings Target</span>
                <Amount value={budget.savingsTarget} className="text-sm font-bold text-accent mt-0.5 block" />
              </div>
            </div>

            <div className="divide-y divide-subtle rounded-2xl bg-surface-elevated/55 border border-subtle px-3.5">
              {editableExpenseCategories.map((cat) => (
                <div key={cat.key} className="py-2.5 flex items-center justify-between text-xs">
                  <span className="font-semibold text-ink">{cat.key}</span>
                  <Amount value={cat.monthlyLimit} className="font-bold text-ink" />
                </div>
              ))}
            </div>
          </div>
        ) : (
          <form onSubmit={handleSaveBudget} className="space-y-3">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label
                  htmlFor="budget-Monthly_Salary"
                  className="block text-[11px] font-semibold text-ink-muted mb-1"
                >
                  Monthly Salary ({CURRENCY_SYMBOL})
                </label>
                <input
                  id="budget-Monthly_Salary"
                  type="number"
                  min="0"
                  max={MAX_BUDGET_LIMIT}
                  step="1"
                  inputMode="numeric"
                  value={draftLimits.Monthly_Salary ?? '0'}
                  onChange={(e) =>
                    setDraftLimits((prev) => ({ ...prev, Monthly_Salary: e.target.value }))
                  }
                  className="w-full h-10 px-3 rounded-2xl bg-surface-elevated border border-subtle text-xs font-bold font-mono-nums text-ink focus:outline-none focus:border-accent"
                />
              </div>

              <div>
                <label
                  htmlFor="budget-Savings_Target"
                  className="block text-[11px] font-semibold text-ink-muted mb-1"
                >
                  Savings Target ({CURRENCY_SYMBOL})
                </label>
                <input
                  id="budget-Savings_Target"
                  type="number"
                  min="0"
                  max={MAX_BUDGET_LIMIT}
                  step="1"
                  inputMode="numeric"
                  value={draftLimits.Savings_Target ?? '0'}
                  onChange={(e) =>
                    setDraftLimits((prev) => ({ ...prev, Savings_Target: e.target.value }))
                  }
                  className="w-full h-10 px-3 rounded-2xl bg-surface-elevated border border-subtle text-xs font-bold font-mono-nums text-ink focus:outline-none focus:border-accent"
                />
              </div>
            </div>

            <div className="space-y-2">
              {editableExpenseCategories.map((cat) => (
                <div key={cat.key} className="flex items-center justify-between gap-3">
                  <label
                    htmlFor={`budget-${cat.key}`}
                    className="text-xs font-semibold text-ink truncate"
                  >
                    {cat.key}
                  </label>
                  <input
                    id={`budget-${cat.key}`}
                    type="number"
                    min="0"
                    max={MAX_BUDGET_LIMIT}
                    step="1"
                    inputMode="numeric"
                    value={draftLimits[cat.key] ?? '0'}
                    onChange={(e) =>
                      setDraftLimits((prev) => ({ ...prev, [cat.key]: e.target.value }))
                    }
                    className="w-28 h-9 px-3 rounded-xl bg-surface-elevated border border-subtle text-xs font-bold font-mono-nums text-right text-ink focus:outline-none focus:border-accent"
                  />
                </div>
              ))}
            </div>

            {budgetError && (
              <p className="text-xs font-medium text-danger">{budgetError}</p>
            )}

            <button
              type="submit"
              className="w-full py-3 px-4 rounded-2xl bg-accent text-accent-ink font-extrabold text-sm flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform cursor-pointer"
            >
              <Check className="w-4 h-4" strokeWidth={2.5} />
              <span>Save &amp; Sync Budget</span>
            </button>
          </form>
        )}
      </section>

      {/* 4. Recent Investments List */}
      <section className="rounded-3xl bento-card p-4">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-accent" />
            <h2 className="text-sm font-bold text-ink">Recent Investments</h2>
          </div>
          <span className="text-[11px] font-semibold font-mono-nums text-ink-muted">
            {investmentTxns.length} {investmentTxns.length === 1 ? 'entry' : 'entries'}
          </span>
        </div>

        {investmentTxns.length === 0 ? (
          <div className="rounded-2xl bg-surface-elevated/60 border border-subtle px-4 py-5 text-center">
            <p className="text-xs font-semibold text-ink">
              No investments logged in {formatMonthYearLabel(selectedMonth)}
            </p>
            <button
              type="button"
              onClick={() => openQuickAdd('Investment')}
              className="mt-3 px-4 py-2 rounded-2xl bg-accent text-accent-ink text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={2.5} />
              <span>Log SIP / Investment</span>
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            {investmentTxns.map((txn) => (
              <TransactionRow
                key={txn.txn_id}
                txn={txn}
                showSyncStatus={isCloudConfigured}
                subtitlePrefix={txn.date.slice(5)}
                onSelect={openEditTransaction}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
