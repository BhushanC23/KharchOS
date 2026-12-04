import type {
  BudgetCategoryConfig,
  BudgetConfig,
  CategoryHealthStatus,
  ComputedCategoryBreakdownItem,
  ComputedDailyChartPoint,
  ComputedDashboardMetrics,
  DailyBunch,
  LocalTransaction,
  MonthlyBudgetConfig,
  MonthlyCategoryKey,
} from '../types/finance';
import {
  getDaysElapsedAndTotalInISTMonth,
  getDaysRemainingInISTMonth,
  getISTDate,
  getISTWeekdayShort,
  getLast7ISTDates,
} from './istDate';

export const MONTHLY_CATEGORY_KEYS: readonly MonthlyCategoryKey[] = [
  'PG & Rent',
  'Mess & Food',
  'Daily & Travel',
  'Essentials & Misc',
] as const;

export function createEmptyMonthlyBudget(monthKey: string): MonthlyBudgetConfig {
  return {
    month_key: monthKey,
    is_configured: false,
    total_amount: 0,
    spend_limit: 0,
    savings_target: 0,
    categories: {
      'PG & Rent': 0,
      'Mess & Food': 0,
      'Daily & Travel': 0,
      'Essentials & Misc': 0,
    },
  };
}

export const DEFAULT_BUDGET_CONFIG: BudgetConfig = {
  budgetConfigured: false,
  totalAmount: 0,
  spendLimit: 0,
  monthlySalary: 0,
  savingsTarget: 0,
  categories: MONTHLY_CATEGORY_KEYS.map((key) => ({
    key,
    monthlyLimit: 0,
    type: 'Expense',
    active: true,
  })),
};

export function monthlyBudgetToBudgetConfig(
  monthlyBudget?: MonthlyBudgetConfig | null,
  fallbackCategories?: BudgetCategoryConfig[]
): BudgetConfig {
  if (!monthlyBudget || !monthlyBudget.is_configured || monthlyBudget.total_amount <= 0) {
    return DEFAULT_BUDGET_CONFIG;
  }

  const totalAmount = roundMoney(monthlyBudget.total_amount);
  const spendLimit = roundMoney(monthlyBudget.spend_limit);
  const savingsTarget = roundMoney(monthlyBudget.savings_target);

  const categories: BudgetCategoryConfig[] = MONTHLY_CATEGORY_KEYS.map((key) => ({
    key,
    monthlyLimit: roundMoney(monthlyBudget.categories?.[key] ?? 0),
    type: 'Expense',
    active: true,
  }));

  if (Array.isArray(fallbackCategories)) {
    for (const cat of fallbackCategories) {
      if (!categories.some((c) => c.key === cat.key) && cat.type === 'Expense' && cat.active) {
        categories.push({ ...cat, monthlyLimit: 0 });
      }
    }
  }

  return {
    budgetConfigured: true,
    totalAmount,
    spendLimit,
    monthlySalary: totalAmount,
    savingsTarget,
    categories,
  };
}

export function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export function getCategoryHealthStatus(percent: number): CategoryHealthStatus {
  if (percent > 90) return 'danger';
  if (percent >= 70) return 'warning';
  return 'safe';
}

export function compareTxnsNewestFirst(
  a: Pick<LocalTransaction, 'date' | 'time' | 'created_at'>,
  b: Pick<LocalTransaction, 'date' | 'time' | 'created_at'>
): number {
  const dateCmp = b.date.localeCompare(a.date);
  if (dateCmp !== 0) return dateCmp;
  const timeCmp = b.time.localeCompare(a.time);
  if (timeCmp !== 0) return timeCmp;
  return b.created_at.localeCompare(a.created_at);
}

export function computeDashboardMetrics(
  transactions: LocalTransaction[],
  budget: BudgetConfig,
  monthKey: string,
  now = new Date()
): ComputedDashboardMetrics {
  const todayIST = getISTDate(now);
  const last7Dates = getLast7ISTDates(now);

  const last7Map = new Map<string, ComputedDailyChartPoint>();
  for (const date of last7Dates) {
    last7Map.set(date, {
      date,
      dayLabel: getISTWeekdayShort(date).slice(0, 1) || date.slice(8),
      totalExpense: 0,
      totalInvestment: 0,
      isToday: date === todayIST,
    });
  }

  const monthTransactions: LocalTransaction[] = [];
  const categorySpentMap: Record<string, number> = {};
  const bunchMap = new Map<string, DailyBunch>();

  let totalSpent = 0;
  let totalInvested = 0;
  let todaySpent = 0;
  let pendingRecoveriesTotal = 0;

  const safeTransactions = Array.isArray(transactions) ? transactions : [];
  for (const txn of safeTransactions) {
    if (txn.split_status === 'Pending' && (txn.split_owed ?? 0) > 0) {
      pendingRecoveriesTotal = roundMoney(pendingRecoveriesTotal + (txn.split_owed ?? 0));
    }

    // 7-day rolling window crosses month boundaries across all cached rows.
    const dayPoint = last7Map.get(txn.date);
    if (dayPoint) {
      if (txn.type === 'Expense') {
        dayPoint.totalExpense = roundMoney(dayPoint.totalExpense + txn.amount);
      } else if (txn.type === 'Investment') {
        dayPoint.totalInvestment = roundMoney(dayPoint.totalInvestment + txn.amount);
      }
    }

    if (txn.month_key !== monthKey) {
      continue;
    }

    monthTransactions.push(txn);

    if (txn.type === 'Expense') {
      totalSpent = roundMoney(totalSpent + txn.amount);
      categorySpentMap[txn.category] = roundMoney((categorySpentMap[txn.category] ?? 0) + txn.amount);
      if (txn.date === todayIST) {
        todaySpent = roundMoney(todaySpent + txn.amount);
      }
    } else if (txn.type === 'Investment') {
      totalInvested = roundMoney(totalInvested + txn.amount);
    }

    let bunch = bunchMap.get(txn.date);
    if (!bunch) {
      bunch = {
        date: txn.date,
        totalExpense: 0,
        totalInvestment: 0,
        count: 0,
        items: [],
      };
      bunchMap.set(txn.date, bunch);
    }

    bunch.count += 1;
    if (txn.type === 'Expense') {
      bunch.totalExpense = roundMoney(bunch.totalExpense + txn.amount);
    } else if (txn.type === 'Investment') {
      bunch.totalInvestment = roundMoney(bunch.totalInvestment + txn.amount);
    }
    bunch.items.push(txn);
  }

  monthTransactions.sort(compareTxnsNewestFirst);

  const dailyBunches = Array.from(bunchMap.values())
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((bunch) => ({
      ...bunch,
      items: [...bunch.items].sort(compareTxnsNewestFirst),
    }));

  const last7Days = last7Dates.map((d) => last7Map.get(d)!);

  const daysRemainingInMonth = getDaysRemainingInISTMonth(monthKey, now);
  const rawTotal = roundMoney(budget.totalAmount ?? budget.monthlySalary);
  const budgetConfigured =
    budget.budgetConfigured === true
      ? rawTotal > 0
      : budget.budgetConfigured === undefined && rawTotal > 0;
  const effectiveTotal = budgetConfigured ? rawTotal : 0;
  const effectiveSpendLimit = budgetConfigured
    ? roundMoney(budget.spendLimit ?? Math.max(0, effectiveTotal - budget.savingsTarget))
    : 0;

  const remainingBalance = budgetConfigured ? roundMoney(effectiveTotal - totalSpent) : 0;
  const spendableLeft = budgetConfigured ? roundMoney(effectiveSpendLimit - totalSpent) : 0;
  const safeToSpendToday =
    budgetConfigured && daysRemainingInMonth > 0
      ? Math.max(0, Math.floor(spendableLeft / daysRemainingInMonth))
      : 0;

  const categoryBreakdown: ComputedCategoryBreakdownItem[] = [];
  const seen = new Set<string>();

  const budgetCategories = Array.isArray(budget?.categories) ? budget.categories : [];
  for (const cat of budgetCategories) {
    if (cat.type !== 'Expense' || !cat.active) continue;
    seen.add(cat.key);
    const spent = roundMoney(categorySpentMap[cat.key] ?? 0);
    const limit = budgetConfigured ? roundMoney(cat.monthlyLimit) : 0;
    const percent =
      limit > 0 ? Math.round((spent / limit) * 10000) / 100 : 0;

    categoryBreakdown.push({
      category: cat.key,
      spent,
      limit,
      remaining: limit > 0 ? roundMoney(limit - spent) : 0,
      percentage: percent,
      percent,
      overBudget: limit > 0 ? spent > limit : false,
      status: getCategoryHealthStatus(percent),
    });
  }

  for (const [key, rawSpent] of Object.entries(categorySpentMap)) {
    if (seen.has(key)) continue;
    const spent = roundMoney(rawSpent);
    categoryBreakdown.push({
      category: key,
      spent,
      limit: 0,
      remaining: 0,
      percentage: 0,
      percent: 0,
      overBudget: false,
      status: 'safe',
    });
  }

  return {
    month: monthKey,
    todayIST,
    budgetConfigured,
    summary: {
      totalSpent,
      totalInvested,
      remainingBalance,
      todaySpent,
      safeToSpendToday,
      daysRemainingInMonth,
    },
    categoryBreakdown,
    last7Days,
    dailyBunches,
    transactions: monthTransactions,
    pendingRecoveriesTotal,
  };
}

export function buildAggregatedInsightsStats(
  metrics: ComputedDashboardMetrics,
  budget: BudgetConfig,
  now = new Date()
) {
  const { elapsedDays, totalDays } = getDaysElapsedAndTotalInISTMonth(metrics.month, now);
  let weekdaySpend = 0;
  let weekdayDays = 0;
  let weekendSpend = 0;
  let weekendDays = 0;
  let topSpendingDay: { date: string; amount: number } | null = null;

  for (const bunch of metrics.dailyBunches) {
    if (bunch.totalExpense <= 0) continue;
    const [y, m, d] = bunch.date.split('-').map(Number);
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    const isWeekend = dow === 0 || dow === 6;
    if (isWeekend) {
      weekendSpend += bunch.totalExpense;
      weekendDays += 1;
    } else {
      weekdaySpend += bunch.totalExpense;
      weekdayDays += 1;
    }
    if (!topSpendingDay || bunch.totalExpense > topSpendingDay.amount) {
      topSpendingDay = { date: bunch.date, amount: bunch.totalExpense };
    }
  }

  return {
    month: metrics.month,
    monthlySalary: budget.monthlySalary,
    savingsTarget: budget.savingsTarget,
    totalSpent: metrics.summary.totalSpent,
    totalInvested: metrics.summary.totalInvested,
    remainingBalance: metrics.summary.remainingBalance,
    safeToSpendToday: metrics.summary.safeToSpendToday,
    daysElapsed: elapsedDays,
    totalDaysInMonth: totalDays,
    categoryBreakdown: metrics.categoryBreakdown,
    weekdayAvg: weekdayDays > 0 ? Math.round(weekdaySpend / weekdayDays) : 0,
    weekendAvg: weekendDays > 0 ? Math.round(weekendSpend / weekendDays) : 0,
    topSpendingDay,
    pendingRecoveriesTotal: metrics.pendingRecoveriesTotal,
  };
}
