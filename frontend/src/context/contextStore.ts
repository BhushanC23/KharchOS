import { createContext, useContext } from 'react';
import type { ApiResult } from '../services/api';
import type { BiometricResult, PinVerifyResult } from '../services/auth';
import type {
  BudgetConfig,
  BudgetUpdateEntry,
  ComputedDashboardMetrics,
  ConnectionMetadata,
  ConnectionStatus,
  LocalTransaction,
  MonthlyBudgetConfig,
  MonthlyCategoryKey,
  NavTab,
  PaymentMode,
  PendingMutationItem,
  PendingQueueItem,
  PingResponse,
  QuickAddPreset,
  SplitStatus,
  ThemeMode,
  ToastMessage,
  TransactionType,
} from '../types/finance';
import type { ApiCredentials } from '../services/api';
import type { IosBrowserKind } from '../utils/pwaInstall';

export interface AppContextValue {
  activeTab: NavTab;
  setActiveTab: (tab: NavTab) => void;
  historyCategoryFilter: string | null;
  setHistoryCategoryFilter: (category: string | null) => void;
  jumpToHistoryWithCategory: (category: string | null) => void;
  theme: ThemeMode;
  setTheme: (mode: ThemeMode) => void;
  toggleTheme: () => void;
  privacyMode: boolean;
  setPrivacyMode: (enabled: boolean) => void;
  togglePrivacyMode: () => void;
  gasUrl: string;
  apiSecret: string;
  isCloudConfigured: boolean;
  connectionStatus: ConnectionStatus;
  connectionMeta: ConnectionMetadata;
  highlightCloudCard: boolean;
  jumpToCloudSetup: () => void;
  clearCloudHighlight: () => void;
  testAndSaveConnection: (url: string, secret: string) => Promise<ApiResult<PingResponse>>;
  refreshConnectionStatus: () => Promise<void>;
  reportSyncActivity: (status: ConnectionStatus, error?: string | null) => void;
  isStandalonePwa: boolean;
  canInstallPwa: boolean;
  promptInstallPwa: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
  isIosBrowser: boolean;
  iosBrowserKind: IosBrowserKind;
  iosInstallSheetOpen: boolean;
  iosBannerDismissed: boolean;
  openIosInstallSheet: () => void;
  closeIosInstallSheet: () => void;
  dismissIosBanner: () => void;
  profileAvatar: string | null;
  userName: string;
  userSubtitle: string;
  needsProfileSetup: boolean;
  profileSheetOpen: boolean;
  openProfileSheet: () => void;
  closeProfileSheet: () => void;
  saveProfileAvatar: (dataUrl: string) => void;
  removeProfileAvatar: () => void;
  updateUserProfile: (updates: { name: string; subtitle?: string }) => void;
}

export interface SecurityContextValue {
  isConfigured: boolean;
  isLocked: boolean;
  biometricSupported: boolean;
  biometricEnabled: boolean;
  autoLockMs: number;
  completeVaultSetup: (
    pin: string,
    wantBiometric: boolean
  ) => Promise<{ ok: boolean; biometricError?: string }>;
  unlockWithPin: (pin: string) => Promise<PinVerifyResult>;
  unlockWithBiometric: () => Promise<BiometricResult>;
  enableBiometricUnlock: () => Promise<BiometricResult>;
  disableBiometricUnlock: () => void;
  changePin: (currentPin: string, newPin: string) => Promise<PinVerifyResult>;
  updateAutoLockMs: (ms: number) => void;
  lockNow: () => void;
  resetVault: () => void;
}

export interface QuickAddDraft {
  amount?: number;
  type?: TransactionType;
  direction?: 'debit' | 'credit';
  category?: string;
  note?: string;
  date?: string;
  time?: string;
  payment_mode?: PaymentMode;
  confidence?: number;
  sourceLabel?: string;
}

export interface SetMonthlyBudgetInput {
  total_amount: number;
  spend_limit: number;
  savings_target: number;
  categories?: Partial<Record<MonthlyCategoryKey, number>>;
}

export interface AddTransactionInput {
  amount: number;
  type: TransactionType;
  category: string;
  note: string;
  payment_mode: PaymentMode;
  date?: string;
  time?: string;
  split_total?: number | null;
  split_with?: string;
  split_status?: SplitStatus;
}

export interface UpdateTransactionInput {
  txn_id: string;
  type: TransactionType;
  amount: number;
  category: string;
  note: string;
  payment_mode: PaymentMode;
  date: string;
  time: string;
  split_total?: number | null;
  split_with?: string;
  split_status?: SplitStatus;
}

export interface FinanceContextValue {
  currentMonth: string;
  selectedMonth: string;
  loadMonth: (monthKey: string) => Promise<void>;
  transactions: LocalTransaction[];
  budget: BudgetConfig;
  selectedBudget: BudgetConfig;
  monthlyBudgets: Record<string, MonthlyBudgetConfig>;
  budgetSheetOpen: boolean;
  budgetSheetMonth: string;
  openBudgetSheet: (monthKey?: string) => void;
  closeBudgetSheet: () => void;
  setMonthlyBudget: (monthKey: string, input: SetMonthlyBudgetInput) => void;
  resetMonthlyBudget: (monthKey: string) => void;
  sheetUrl: string;
  lastSyncedAt: string | null;
  pendingQueue: PendingQueueItem[];
  pendingMutations: PendingMutationItem[];
  pendingCount: number;
  isSyncing: boolean;
  quickPresets: QuickAddPreset[];
  metrics: ComputedDashboardMetrics;
  selectedMetrics: ComputedDashboardMetrics;
  quickAddOpen: boolean;
  quickAddInitialType: TransactionType;
  quickAddDraft: QuickAddDraft | null;
  quickAddScanning: boolean;
  clearQuickAddDraft: () => void;
  openQuickAdd: (initialType?: TransactionType) => void;
  closeQuickAdd: () => void;
  editingTransaction: LocalTransaction | null;
  openEditTransaction: (txn: LocalTransaction) => void;
  closeEditTransaction: () => void;
  toast: ToastMessage | null;
  showToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: () => void;
  addTransaction: (input: AddTransactionInput) => LocalTransaction;
  updateTransaction: (input: UpdateTransactionInput) => void;
  settleSplitTransaction: (txnId: string) => void;
  deleteTransaction: (txnId: string) => void;
  updateBudget: (updates: BudgetUpdateEntry[]) => void;
  syncNow: (overrideCreds?: Partial<ApiCredentials>) => Promise<boolean>;
  updateQuickPresets: (presets: QuickAddPreset[]) => void;
  addQuickPreset: (preset: Omit<QuickAddPreset, 'id'>) => void;
  deleteQuickPreset: (id: string) => void;
  resetQuickPresets: () => void;
}

export const AppContext = createContext<AppContextValue | null>(null);
export const SecurityContext = createContext<SecurityContextValue | null>(null);
export const FinanceContext = createContext<FinanceContextValue | null>(null);

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used inside AppProvider');
  }
  return ctx;
}

export function useSecurity(): SecurityContextValue {
  const ctx = useContext(SecurityContext);
  if (!ctx) {
    throw new Error('useSecurity must be used inside SecurityProvider');
  }
  return ctx;
}

export function useFinance(): FinanceContextValue {
  const ctx = useContext(FinanceContext);
  if (!ctx) {
    throw new Error('useFinance must be used inside FinanceProvider');
  }
  return ctx;
}
