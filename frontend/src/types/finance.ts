export type ThemeMode = 'dark' | 'light';

export type NavTab = 'home' | 'history' | 'pocket' | 'settings';

export type ConnectionStatus =
  | 'unconfigured'
  | 'online'
  | 'syncing'
  | 'offline'
  | 'error';

export type TransactionType = 'Expense' | 'Investment';

export type SyncStatus = 'synced' | 'pending' | 'failed';

export type PaymentMode = 'UPI' | 'Cash' | 'Card';

export type SplitStatus = '' | 'Pending' | 'Settled';

export interface TransactionRecord {
  txn_id: string;
  date: string;
  time: string;
  month_key: string;
  type: TransactionType;
  category: string;
  amount: number;
  note: string;
  payment_mode: string;
  created_at: string;
  split_total?: number | null;
  split_with?: string;
  split_owed?: number;
  split_status?: SplitStatus;
}

export interface LocalTransaction extends TransactionRecord {
  syncStatus?: SyncStatus;
}

export type MonthlyCategoryKey =
  | 'PG & Rent'
  | 'Mess & Food'
  | 'Daily & Travel'
  | 'Essentials & Misc';

export interface MonthlyBudgetConfig {
  month_key: string;
  is_configured: boolean;
  total_amount: number;
  spend_limit: number;
  savings_target: number;
  categories: Record<MonthlyCategoryKey, number>;
  updated_at?: string;
}

export interface BudgetCategoryConfig {
  key: string;
  monthlyLimit: number;
  type: 'Income' | 'Expense' | 'Investment' | string;
  active: boolean;
}

export interface BudgetConfig {
  budgetConfigured?: boolean;
  totalAmount?: number;
  spendLimit?: number;
  monthlySalary: number;
  savingsTarget: number;
  categories: BudgetCategoryConfig[];
}

export interface BudgetUpdateEntry {
  key: string;
  monthlyLimit: number;
  active?: boolean;
}

export type CategoryHealthStatus = 'safe' | 'warning' | 'danger';

export interface CategoryBreakdownItem {
  category: string;
  spent: number;
  limit: number;
  remaining: number;
  percentage: number;
  overBudget: boolean;
  percent?: number;
  status?: CategoryHealthStatus;
}

export interface ComputedCategoryBreakdownItem {
  category: string;
  spent: number;
  limit: number;
  remaining: number;
  percentage: number;
  percent: number;
  overBudget: boolean;
  status: CategoryHealthStatus;
}

export interface DailyChartPoint {
  date: string;
  totalExpense: number;
  totalInvestment: number;
  dayLabel?: string;
  isToday?: boolean;
}

export interface ComputedDailyChartPoint {
  date: string;
  dayLabel: string;
  totalExpense: number;
  totalInvestment: number;
  isToday: boolean;
}

export interface DailyBunch {
  date: string;
  totalExpense: number;
  totalInvestment: number;
  count: number;
  items: LocalTransaction[];
}

export interface DashboardSummary {
  totalSpent: number;
  totalInvested: number;
  remainingBalance: number;
  todaySpent: number;
  safeToSpendToday: number;
  daysRemainingInMonth: number;
}

export interface ComputedDashboardMetrics {
  month: string;
  todayIST: string;
  budgetConfigured: boolean;
  summary: DashboardSummary;
  categoryBreakdown: ComputedCategoryBreakdownItem[];
  last7Days: ComputedDailyChartPoint[];
  dailyBunches: DailyBunch[];
  transactions: LocalTransaction[];
  pendingRecoveriesTotal: number;
}

export interface DashboardResponse {
  ok: true;
  month: string;
  budgetConfigured?: boolean;
  monthlyBudget?: MonthlyBudgetConfig;
  budget: BudgetConfig;
  summary: DashboardSummary;
  categoryBreakdown: CategoryBreakdownItem[];
  last7Days: DailyChartPoint[];
  dailyBunches: DailyBunch[];
  transactions: TransactionRecord[];
  pendingRecoveriesTotal?: number;
  sheetUrl: string;
}

export interface SetMonthlyBudgetResponse {
  ok: true;
  month_key: string;
  budgetConfigured: boolean;
  budget: MonthlyBudgetConfig;
}

export interface AddTxnResponse {
  ok: true;
  txn_id: string;
  rowNumber?: number;
  duplicate?: boolean;
}

export interface BatchSyncResponse {
  ok: true;
  insertedIds: string[];
  skippedDuplicateIds: string[];
  failed: Array<{ index: number; txn_id: string | null; error: string }>;
}

export interface MutationOkResponse {
  ok: true;
  txn_id: string;
}

export interface UpdateBudgetResponse {
  ok: true;
  budget: BudgetCategoryConfig[];
  summaryBudget: BudgetConfig;
}

export interface PendingQueueItem {
  txn: TransactionRecord;
  action: 'add_txn';
  queuedAt: string;
  attempts: number;
  lastError?: string;
}

export type PendingMutationItem =
  | {
      id: string;
      action: 'update_txn';
      txn_id: string;
      payload: TransactionRecord;
      queuedAt: string;
      attempts: number;
      lastError?: string;
    }
  | {
      id: string;
      action: 'delete_txn';
      txn_id: string;
      queuedAt: string;
      attempts: number;
      lastError?: string;
    }
  | {
      id: string;
      action: 'update_budget';
      updates: BudgetUpdateEntry[];
      queuedAt: string;
      attempts: number;
      lastError?: string;
    }
  | {
      id: string;
      action: 'set_monthly_budget';
      month_key: string;
      payload: MonthlyBudgetConfig;
      queuedAt: string;
      attempts: number;
      lastError?: string;
    };

export interface QuickAddPreset {
  id: string;
  label: string;
  amount: number;
  category: string;
  type: TransactionType;
  note: string;
  payment_mode: PaymentMode;
}

export interface PingResponse {
  ok: true;
  serverTimeIST: string;
  sheetName: string;
  version: string;
}

export interface ApiErrorResponse {
  ok: false;
  code: number;
  error: string;
}

export type PostActionName =
  | 'ping'
  | 'dashboard'
  | 'add_txn'
  | 'batch_sync'
  | 'update_txn'
  | 'delete_txn'
  | 'update_budget'
  | 'set_monthly_budget';

export interface ConnectionMetadata {
  sheetName: string | null;
  serverTimeIST: string | null;
  version: string | null;
  lastCheckedAt: string | null;
  lastError: string | null;
}

export interface ToastMessage {
  id: string;
  title: string;
  subtitle?: string;
  tone: 'success' | 'info' | 'warning' | 'error';
}
