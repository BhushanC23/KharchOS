import { useCallback, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Plus, RefreshCw, SlidersHorizontal, Sparkles, Wallet } from 'lucide-react';
import { AnimatedAmount } from '../components/common/AnimatedAmount';
import { Amount } from '../components/common/Amount';
import { FEATURES, STORAGE_KEYS } from '../config/appConfig';
import { useFinance } from '../context/contextStore';
import { fetchAiInsightsViaApi, type AiInsightsResult } from '../services/aiClient';
import { buildAggregatedInsightsStats } from '../utils/financeCalc';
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

const SLICE_COLORS: Record<string, string> = {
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

export function PocketPage() {
  const {
    selectedMonth,
    selectedMetrics,
    selectedBudget,
    openQuickAdd,
    openBudgetSheet,
  } = useFinance();

  const [selectedSliceKey, setSelectedSliceKey] = useState<string | null>(null);

  const { summary, categoryBreakdown, transactions, budgetConfigured } = selectedMetrics;
  const totalBudgetAmount = budgetConfigured
    ? (selectedBudget.totalAmount ?? selectedBudget.monthlySalary)
    : 0;
  const spendTarget = budgetConfigured ? (selectedBudget.spendLimit ?? 0) : 0;
  const savingsTarget = budgetConfigured ? selectedBudget.savingsTarget : 0;

  const insightsCacheKey = `${selectedMonth}:${transactions.length}:${summary.totalSpent}:${totalBudgetAmount}`;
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
        const statsPayload = buildAggregatedInsightsStats(selectedMetrics, selectedBudget);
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
    [selectedMonth, insightsCacheKey, selectedMetrics, selectedBudget]
  );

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
    if (FEATURES.INVESTMENTS && summary.totalInvested > 0) {
      rawItems.push({
        key: 'Investments',
        amount: summary.totalInvested,
        color: '#2CE584',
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

  // Pace / Burn-rate calculations against monthly spend target
  const { elapsedPct } = getDaysElapsedAndTotalInISTMonth(selectedMonth);
  const spendableUsedPct =
    spendTarget > 0
      ? Math.min(100, Math.round((summary.totalSpent / spendTarget) * 1000) / 10)
      : 0;
  const expectedSpendToDate = spendTarget * (elapsedPct / 100);
  const paceDelta = expectedSpendToDate - summary.totalSpent;
  const daysLeftForTrim = Math.max(1, summary.daysRemainingInMonth);
  const trimPerDay = paceDelta < 0 ? Math.ceil(Math.abs(paceDelta) / daysLeftForTrim) : 0;

  const expenseCategories = useMemo(
    () => selectedBudget.categories.filter((c) => c.type === 'Expense' && c.active),
    [selectedBudget.categories]
  );

  return (
    <div className="space-y-4">
      {/* 1. Vibrant Electric Mint Monthly Budget & Savings Card */}
      <section className="rounded-3xl bg-accent text-accent-ink p-5 relative overflow-hidden">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-2xl bg-black/12 flex items-center justify-center shrink-0">
              <Wallet className="w-4 h-4" strokeWidth={2.2} />
            </div>
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider opacity-85 block">
                Monthly Budget
              </span>
              <span className="text-xs font-semibold font-mono-nums opacity-90">
                {formatMonthYearLabel(selectedMonth)}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => openBudgetSheet(selectedMonth)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/14 hover:bg-black/22 text-xs font-bold transition-colors cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>{budgetConfigured ? 'Set / Reset Budget' : 'Set Budget'}</span>
          </button>
        </div>

        {!budgetConfigured ? (
          <div className="mt-4 space-y-3">
            <div>
              <span className="text-xs font-semibold opacity-80 block">Spent so far</span>
              <AnimatedAmount
                value={summary.totalSpent}
                className="text-[36px] leading-none font-extrabold tracking-tight mt-1 block"
              />
            </div>

            <p className="text-xs font-semibold opacity-85">
              No monthly budget configured for {formatMonthYearLabel(selectedMonth)}.
            </p>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                onClick={() => openBudgetSheet(selectedMonth)}
                className="py-3 px-4 rounded-2xl bg-[#09090B] text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-xs cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Set Budget</span>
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
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            <div>
              <span className="text-xs font-semibold opacity-80 block">Remaining</span>
              <AnimatedAmount
                value={summary.remainingBalance}
                className="text-[38px] leading-none font-extrabold tracking-tight mt-1 block"
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-2xl bg-black/10 px-2.5 py-2">
                <span className="text-[10px] font-semibold opacity-75 block">Total Funds</span>
                <Amount value={totalBudgetAmount} className="text-xs font-extrabold mt-0.5 block" />
              </div>
              <div className="rounded-2xl bg-black/10 px-2.5 py-2">
                <span className="text-[10px] font-semibold opacity-75 block">Spend Target</span>
                <Amount value={spendTarget} className="text-xs font-extrabold mt-0.5 block" />
              </div>
              <div className="rounded-2xl bg-black/10 px-2.5 py-2">
                <span className="text-[10px] font-semibold opacity-75 block">Savings Goal</span>
                <Amount value={savingsTarget} className="text-xs font-extrabold mt-0.5 block" />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                onClick={() => openBudgetSheet(selectedMonth)}
                className="py-3 px-3 rounded-2xl bg-[#09090B] text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-xs cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Set / Reset Budget</span>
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
          </div>
        )}
      </section>

      {/* 2. AI Spending Coach Card */}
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

      {/* 3. Monthly Insights Card: SVG Donut + Pace / Burn-Rate */}
      <section className="rounded-3xl bento-card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-ink">Monthly Insights</h2>
          <span className="text-[11px] font-medium text-ink-muted">
            {formatMonthYearLabel(selectedMonth)}
          </span>
        </div>

        <div className="flex items-center gap-4">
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
                {activeSlice ? `${activeSlice.percent}%` : 'Spent'}
              </span>
              <Amount
                value={activeSlice ? activeSlice.amount : totalOutflow}
                className="text-xs font-extrabold text-ink mt-0.5"
              />
            </div>
          </div>

          <div className="flex-1 min-w-0 space-y-1.5">
            {slices.length === 0 ? (
              <p className="text-xs text-ink-muted">
                Log expenses to see category allocation.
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
        {budgetConfigured && spendTarget > 0 ? (
          <div className="pt-3 border-t border-subtle space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-ink-muted">Spending Pace</span>
              <span className={`font-bold ${paceDelta >= 0 ? 'text-accent' : 'text-warning'}`}>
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
                <div
                  style={{ left: `${Math.min(99, elapsedPct)}%` }}
                  title="Month elapsed marker"
                  className="absolute top-0 bottom-0 w-0.5 bg-contrast/80"
                />
              </div>
            </div>
          </div>
        ) : (
          <div className="pt-3 border-t border-subtle flex items-center justify-between text-xs text-ink-muted">
            <span>Set a spend target to unlock pace tracking</span>
            <button
              type="button"
              onClick={() => openBudgetSheet(selectedMonth)}
              className="text-accent font-bold cursor-pointer"
            >
              Configure →
            </button>
          </div>
        )}
      </section>

      {/* 4. Category Caps Summary (Links to MonthlyBudgetSheet) */}
      <section className="rounded-3xl bento-card p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-ink">Category Limits</h2>
            <p className="text-[11px] text-ink-muted">
              Per-month caps for {formatMonthYearLabel(selectedMonth)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => openBudgetSheet(selectedMonth)}
            className="px-3 py-1.5 rounded-xl bg-surface-elevated border border-subtle text-xs font-semibold text-ink hover:opacity-90 cursor-pointer"
          >
            {budgetConfigured ? 'Edit Caps' : 'Set Budget'}
          </button>
        </div>

        <div className="divide-y divide-subtle rounded-2xl bg-surface-elevated/55 border border-subtle px-3.5">
          {expenseCategories.map((cat) => (
            <div key={cat.key} className="py-2.5 flex items-center justify-between text-xs">
              <span className="font-semibold text-ink">{cat.key}</span>
              <span className="font-bold font-mono-nums text-ink">
                {budgetConfigured && cat.monthlyLimit > 0 ? (
                  <Amount value={cat.monthlyLimit} />
                ) : (
                  <span className="text-ink-muted font-medium">No cap</span>
                )}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
