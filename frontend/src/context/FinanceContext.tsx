import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { FEATURES } from '../config/appConfig';
import { fetchAiInsightsViaApi, parseReceiptViaApi } from '../services/aiClient';
import { fetchDashboard, postAction, type ApiCredentials } from '../services/api';
import { consumeSharedPayload } from '../services/shareInbox';
import {
  applyBudgetUpdatesLocally,
  coalesceDeleteTransaction,
  coalesceSetMonthlyBudget,
  coalesceUpdateBudget,
  coalesceUpdateTransaction,
  DEFAULT_QUICK_PRESETS,
  flushPendingMutations,
  flushPendingQueue,
  generateTxnId,
  loadPersistedFinanceState,
  reconcileServerAndPending,
  saveBudgetConfig,
  saveLastSyncedAt,
  saveMonthlyBudgets,
  savePendingMutations,
  savePendingQueue,
  saveQuickPresets,
  saveSheetUrl,
  saveTransactions,
  toWireTransaction,
} from '../services/syncEngine';
import type {
  AddTxnResponse,
  BudgetConfig,
  BudgetUpdateEntry,
  LocalTransaction,
  MonthlyBudgetConfig,
  MutationOkResponse,
  PendingMutationItem,
  PendingQueueItem,
  QuickAddPreset,
  SetMonthlyBudgetResponse,
  SplitStatus,
  ToastMessage,
  TransactionType,
  UpdateBudgetResponse,
} from '../types/finance';
import {
  computeDashboardMetrics,
  createEmptyMonthlyBudget,
  MONTHLY_CATEGORY_KEYS,
  monthlyBudgetToBudgetConfig,
  roundMoney,
} from '../utils/financeCalc';
import { formatCurrency } from '../utils/format';
import { haptics } from '../utils/haptics';
import { compressImageToJpegBase64 } from '../utils/imageCompress';
import {
  formatMonthYearLabel,
  getISTDate,
  getISTMonthKey,
  getISTTime,
  getISTTimestamp,
} from '../utils/istDate';
import { parseSmsLocally } from '../utils/smsParser';
import {
  FinanceContext,
  useApp,
  useSecurity,
  type AddTransactionInput,
  type QuickAddDraft,
  type SetMonthlyBudgetInput,
  type UpdateTransactionInput,
} from './contextStore';

// Keep non-mock TypeScript reference check satisfied if unused directly here; PocketPage calls fetchAiInsightsViaApi.
void fetchAiInsightsViaApi;

function normalizeSplitFields(
  type: TransactionType,
  personalAmount: number,
  splitTotalRaw?: number | null,
  splitWithRaw?: string,
  splitStatusRaw?: SplitStatus
): {
  split_total: number | null;
  split_with: string;
  split_owed: number;
  split_status: SplitStatus;
} {
  if (
    type !== 'Expense' ||
    splitTotalRaw === null ||
    splitTotalRaw === undefined ||
    !Number.isFinite(splitTotalRaw)
  ) {
    return { split_total: null, split_with: '', split_owed: 0, split_status: '' };
  }

  const cleanSplitTotal = roundMoney(splitTotalRaw);
  if (cleanSplitTotal <= personalAmount) {
    return { split_total: null, split_with: '', split_owed: 0, split_status: '' };
  }

  return {
    split_total: cleanSplitTotal,
    split_with: (splitWithRaw ?? '').trim().slice(0, 100),
    split_owed: roundMoney(cleanSplitTotal - personalAmount),
    split_status: splitStatusRaw === 'Settled' ? 'Settled' : 'Pending',
  };
}

export function FinanceProvider({ children }: { children: ReactNode }) {
  const { isCloudConfigured, reportSyncActivity } = useApp();
  const { isConfigured: isVaultConfigured, isLocked } = useSecurity();

  const initialPersisted = useMemo(() => loadPersistedFinanceState(), []);

  const [currentMonth, setCurrentMonth] = useState<string>(() => getISTMonthKey());
  const [selectedMonth, setSelectedMonth] = useState<string>(() => getISTMonthKey());
  const [transactions, setTransactions] = useState<LocalTransaction[]>(initialPersisted.transactions);
  const [legacyBudget, setLegacyBudget] = useState<BudgetConfig>(initialPersisted.budget);
  const [monthlyBudgets, setMonthlyBudgets] = useState<Record<string, MonthlyBudgetConfig>>(
    initialPersisted.monthlyBudgets
  );
  const [budgetSheetOpen, setBudgetSheetOpen] = useState(false);
  const [budgetSheetMonth, setBudgetSheetMonth] = useState<string>(() => getISTMonthKey());
  const [sheetUrl, setSheetUrl] = useState<string>(initialPersisted.sheetUrl);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(initialPersisted.lastSyncedAt);
  const [pendingQueue, setPendingQueue] = useState<PendingQueueItem[]>(initialPersisted.pendingQueue);
  const [pendingMutations, setPendingMutations] = useState<PendingMutationItem[]>(
    initialPersisted.pendingMutations
  );
  const [quickPresets, setQuickPresets] = useState<QuickAddPreset[]>(initialPersisted.quickPresets);
  const [isSyncing, setIsSyncing] = useState(false);

  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickAddInitialType, setQuickAddInitialType] = useState<TransactionType>('Expense');
  const [quickAddDraft, setQuickAddDraft] = useState<QuickAddDraft | null>(null);
  const [quickAddScanning, setQuickAddScanning] = useState(false);
  const [editingTransaction, setEditingTransaction] = useState<LocalTransaction | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const transactionsRef = useRef(transactions);
  const pendingQueueRef = useRef(pendingQueue);
  const pendingMutationsRef = useRef(pendingMutations);
  const budgetRef = useRef(legacyBudget);
  const monthlyBudgetsRef = useRef(monthlyBudgets);
  const selectedMonthRef = useRef(selectedMonth);
  const syncInFlightRef = useRef<Promise<boolean> | null>(null);
  const queuedFollowUpSyncRef = useRef(false);
  const toastTimerRef = useRef<number | null>(null);
  const initialUnlockSyncDoneRef = useRef(false);
  const processingShareRef = useRef(false);

  useEffect(() => {
    transactionsRef.current = transactions;
  }, [transactions]);

  useEffect(() => {
    pendingQueueRef.current = pendingQueue;
  }, [pendingQueue]);

  useEffect(() => {
    pendingMutationsRef.current = pendingMutations;
  }, [pendingMutations]);

  useEffect(() => {
    budgetRef.current = legacyBudget;
  }, [legacyBudget]);

  useEffect(() => {
    monthlyBudgetsRef.current = monthlyBudgets;
  }, [monthlyBudgets]);

  useEffect(() => {
    selectedMonthRef.current = selectedMonth;
  }, [selectedMonth]);

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToast(null);
  }, []);

  const showToast = useCallback(
    (msg: Omit<ToastMessage, 'id'>) => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      const next: ToastMessage = {
        ...msg,
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      };
      setToast(next);
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null);
        toastTimerRef.current = null;
      }, 2800);
    },
    []
  );

  const clearQuickAddDraft = useCallback(() => {
    setQuickAddDraft(null);
  }, []);

  const openBudgetSheet = useCallback(
    (monthKey?: string) => {
      haptics.light();
      setBudgetSheetMonth(monthKey ?? selectedMonthRef.current);
      setBudgetSheetOpen(true);
    },
    []
  );

  const closeBudgetSheet = useCallback(() => {
    setBudgetSheetOpen(false);
  }, []);

  const openQuickAdd = useCallback((initialType: TransactionType = 'Expense') => {
    haptics.light();
    setEditingTransaction(null);
    setQuickAddDraft(null);
    setQuickAddScanning(false);
    setQuickAddInitialType(FEATURES.INVESTMENTS ? initialType : 'Expense');
    setQuickAddOpen(true);
  }, []);

  const closeQuickAdd = useCallback(() => {
    setQuickAddOpen(false);
    setQuickAddScanning(false);
    setQuickAddDraft(null);
  }, []);

  const openEditTransaction = useCallback((txn: LocalTransaction) => {
    haptics.light();
    setQuickAddOpen(false);
    setEditingTransaction(txn);
  }, []);

  const closeEditTransaction = useCallback(() => {
    setEditingTransaction(null);
  }, []);

  const updateQuickPresets = useCallback((presets: QuickAddPreset[]) => {
    setQuickPresets(presets);
    saveQuickPresets(presets);
  }, []);

  const addQuickPreset = useCallback(
    (preset: Omit<QuickAddPreset, 'id'>) => {
      haptics.success();
      const newPreset: QuickAddPreset = {
        ...preset,
        id: `preset-${generateTxnId().slice(0, 8)}`,
      };
      const next = [...quickPresets, newPreset];
      setQuickPresets(next);
      saveQuickPresets(next);
      showToast({
        title: `Added preset "${newPreset.label}"`,
        tone: 'success',
      });
    },
    [quickPresets, showToast]
  );

  const deleteQuickPreset = useCallback(
    (id: string) => {
      haptics.light();
      const next = quickPresets.filter((p) => p.id !== id);
      setQuickPresets(next);
      saveQuickPresets(next);
    },
    [quickPresets]
  );

  const resetQuickPresets = useCallback(() => {
    haptics.light();
    const defaults = [...DEFAULT_QUICK_PRESETS];
    setQuickPresets(defaults);
    saveQuickPresets(defaults);
    showToast({
      title: 'Quick presets restored',
      tone: 'info',
    });
  }, [showToast]);

  const syncNow = useCallback(
    async (overrideCreds?: Partial<ApiCredentials>): Promise<boolean> => {
      const activeCloud = Boolean(
        overrideCreds?.gasUrl && overrideCreds?.apiSecret ? true : isCloudConfigured
      );
      if (!activeCloud) {
        reportSyncActivity('unconfigured');
        return false;
      }

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        reportSyncActivity('offline', 'Device is offline.');
        return false;
      }

      if (syncInFlightRef.current) {
        queuedFollowUpSyncRef.current = true;
        return await syncInFlightRef.current;
      }

      initialUnlockSyncDoneRef.current = true;

      const runPass = async (): Promise<boolean> => {
        setCurrentMonth(getISTMonthKey());
        const targetMonth = selectedMonthRef.current || getISTMonthKey();

        // 1. Flush pending adds via batch_sync.
        const currentQueue = pendingQueueRef.current;
        if (currentQueue.length > 0) {
          const flushRes = await flushPendingQueue(currentQueue, overrideCreds);

          if (flushRes.syncedIds.length > 0 || flushRes.failedIds.length > 0) {
            const syncedSet = new Set(flushRes.syncedIds);
            const failedSet = new Set(flushRes.failedIds);
            const updatedTxns = transactionsRef.current.map((t) => {
              if (syncedSet.has(t.txn_id)) return { ...t, syncStatus: 'synced' as const };
              if (failedSet.has(t.txn_id)) return { ...t, syncStatus: 'failed' as const };
              return t;
            });
            transactionsRef.current = updatedTxns;
            setTransactions(updatedTxns);
            saveTransactions(updatedTxns);
          }

          pendingQueueRef.current = flushRes.remainingQueue;
          setPendingQueue(flushRes.remainingQueue);
          savePendingQueue(flushRes.remainingQueue);

          if (!flushRes.ok) {
            reportSyncActivity(
              typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'error',
              flushRes.error ?? 'Failed to sync pending adds.'
            );
            return false;
          }
        }

        // 2. Sequentially flush pending edit / delete / budget mutations.
        const currentMutations = pendingMutationsRef.current;
        if (currentMutations.length > 0) {
          const mutRes = await flushPendingMutations(currentMutations, overrideCreds);

          if (mutRes.settledTxnIds.length > 0 || mutRes.failedTxnIds.length > 0) {
            const settledSet = new Set(mutRes.settledTxnIds);
            const failedSet = new Set(mutRes.failedTxnIds);
            const updatedTxns = transactionsRef.current.map((t) => {
              if (settledSet.has(t.txn_id)) return { ...t, syncStatus: 'synced' as const };
              if (failedSet.has(t.txn_id)) return { ...t, syncStatus: 'failed' as const };
              return t;
            });
            transactionsRef.current = updatedTxns;
            setTransactions(updatedTxns);
            saveTransactions(updatedTxns);
          }

          if (mutRes.latestBudget) {
            budgetRef.current = mutRes.latestBudget;
            setLegacyBudget(mutRes.latestBudget);
            saveBudgetConfig(mutRes.latestBudget);
          }

          if (mutRes.latestMonthlyBudgets && Object.keys(mutRes.latestMonthlyBudgets).length > 0) {
            const nextMonthly = {
              ...monthlyBudgetsRef.current,
              ...mutRes.latestMonthlyBudgets,
            };
            monthlyBudgetsRef.current = nextMonthly;
            setMonthlyBudgets(nextMonthly);
            saveMonthlyBudgets(nextMonthly);
          }

          pendingMutationsRef.current = mutRes.remainingMutations;
          setPendingMutations(mutRes.remainingMutations);
          savePendingMutations(mutRes.remainingMutations);

          if (!mutRes.ok) {
            reportSyncActivity(
              typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'error',
              mutRes.error ?? 'Failed to sync pending edits.'
            );
            return false;
          }
        }

        // 3. Fetch fresh dashboard state for selectedMonth and reconcile cleanly.
        const dashRes = await fetchDashboard(targetMonth);
        if (!dashRes.ok) {
          reportSyncActivity(
            typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'error',
            dashRes.error
          );
          return false;
        }

        const { mergedTransactions, remainingQueue } = reconcileServerAndPending(
          dashRes.data.transactions,
          pendingQueueRef.current,
          dashRes.data.month,
          transactionsRef.current,
          pendingMutationsRef.current
        );

        transactionsRef.current = mergedTransactions;
        setTransactions(mergedTransactions);
        saveTransactions(mergedTransactions);

        pendingQueueRef.current = remainingQueue;
        setPendingQueue(remainingQueue);
        savePendingQueue(remainingQueue);

        if (!pendingMutationsRef.current.some((m) => m.action === 'update_budget')) {
          budgetRef.current = dashRes.data.budget;
          setLegacyBudget(dashRes.data.budget);
          saveBudgetConfig(dashRes.data.budget);
        }

        const srvMonth = dashRes.data.month;
        if (
          !pendingMutationsRef.current.some(
            (m) => m.action === 'set_monthly_budget' && m.month_key === srvMonth
          )
        ) {
          const serverMonthly: MonthlyBudgetConfig =
            dashRes.data.monthlyBudget ??
            (dashRes.data.budgetConfigured && (dashRes.data.budget.totalAmount ?? dashRes.data.budget.monthlySalary) > 0
              ? {
                  month_key: srvMonth,
                  is_configured: true,
                  total_amount: roundMoney(
                    dashRes.data.budget.totalAmount ?? dashRes.data.budget.monthlySalary
                  ),
                  spend_limit: roundMoney(
                    dashRes.data.budget.spendLimit ??
                      Math.max(
                        0,
                        (dashRes.data.budget.totalAmount ?? dashRes.data.budget.monthlySalary) -
                          dashRes.data.budget.savingsTarget
                      )
                  ),
                  savings_target: roundMoney(dashRes.data.budget.savingsTarget),
                  categories: (() => {
                    const serverCats = Array.isArray(dashRes.data.budget?.categories)
                      ? dashRes.data.budget.categories
                      : [];
                    return {
                      'PG & Rent':
                        serverCats.find((c) => c.key === 'PG & Rent')?.monthlyLimit ?? 0,
                      'Mess & Food':
                        serverCats.find((c) => c.key === 'Mess & Food')?.monthlyLimit ?? 0,
                      'Daily & Travel':
                        serverCats.find((c) => c.key === 'Daily & Travel')?.monthlyLimit ?? 0,
                      'Essentials & Misc':
                        serverCats.find((c) => c.key === 'Essentials & Misc')?.monthlyLimit ?? 0,
                    };
                  })(),
                }
              : createEmptyMonthlyBudget(srvMonth));

          const nextMonthly = {
            ...monthlyBudgetsRef.current,
            [srvMonth]: serverMonthly,
          };
          monthlyBudgetsRef.current = nextMonthly;
          setMonthlyBudgets(nextMonthly);
          saveMonthlyBudgets(nextMonthly);
        }

        if (dashRes.data.sheetUrl) {
          setSheetUrl(dashRes.data.sheetUrl);
          saveSheetUrl(dashRes.data.sheetUrl);
        }

        const syncedTs = getISTTimestamp();
        setLastSyncedAt(syncedTs);
        saveLastSyncedAt(syncedTs);

        reportSyncActivity('online', null);
        return true;
      };

      const task = (async (): Promise<boolean> => {
        setIsSyncing(true);
        reportSyncActivity('syncing');
        let ok = false;
        try {
          do {
            queuedFollowUpSyncRef.current = false;
            ok = await runPass();
          } while (queuedFollowUpSyncRef.current && ok);
          return ok;
        } finally {
          setIsSyncing(false);
          syncInFlightRef.current = null;
        }
      })();

      syncInFlightRef.current = task;
      return await task;
    },
    [isCloudConfigured, reportSyncActivity]
  );

  const loadMonth = useCallback(
    async (monthKey: string): Promise<void> => {
      selectedMonthRef.current = monthKey;
      setSelectedMonth(monthKey);
      if (isCloudConfigured && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
        await syncNow();
      }
    },
    [isCloudConfigured, syncNow]
  );

  const addTransaction = useCallback(
    (input: AddTransactionInput): LocalTransaction => {
      const now = new Date();
      const date = input.date ?? getISTDate(now);
      const time = input.time ?? getISTTime(now);
      const monthKey = date.slice(0, 7);
      const txnId = generateTxnId();
      const createdAt = getISTTimestamp(now);
      const cleanAmount = roundMoney(input.amount);
      const cleanNote = input.note.trim().slice(0, 200);
      const resolvedType: TransactionType = FEATURES.INVESTMENTS ? input.type : 'Expense';
      const resolvedCategory =
        !FEATURES.INVESTMENTS && input.category === 'Investments'
          ? 'Essentials & Misc'
          : input.category;
      const splitFields = FEATURES.SPLITS
        ? normalizeSplitFields(
            resolvedType,
            cleanAmount,
            input.split_total,
            input.split_with,
            input.split_status
          )
        : { split_total: null, split_with: '', split_owed: 0, split_status: '' as SplitStatus };

      const newTxn: LocalTransaction = {
        txn_id: txnId,
        date,
        time,
        month_key: monthKey,
        type: resolvedType,
        category: resolvedCategory,
        amount: cleanAmount,
        note: cleanNote,
        payment_mode: input.payment_mode,
        created_at: createdAt,
        ...splitFields,
        syncStatus: isCloudConfigured ? 'pending' : 'synced',
      };

      const nextTransactions = [newTxn, ...transactionsRef.current];
      transactionsRef.current = nextTransactions;
      setTransactions(nextTransactions);
      saveTransactions(nextTransactions);

      const wireTxn = toWireTransaction(newTxn);
      if (isCloudConfigured) {
        const queueItem: PendingQueueItem = {
          txn: wireTxn,
          action: 'add_txn',
          queuedAt: createdAt,
          attempts: 0,
        };
        const nextQueue = [...pendingQueueRef.current, queueItem];
        pendingQueueRef.current = nextQueue;
        setPendingQueue(nextQueue);
        savePendingQueue(nextQueue);
      }

      haptics.success();
      setQuickAddOpen(false);
      setQuickAddScanning(false);
      setQuickAddDraft(null);

      const isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
      const splitNotice =
        splitFields.split_owed > 0
          ? ` (Split: ${formatCurrency(splitFields.split_owed)} owed)`
          : '';
      showToast({
        title: `Saved ${formatCurrency(cleanAmount)} • ${input.category}`,
        subtitle: !isCloudConfigured
          ? `Saved locally${splitNotice}`
          : isOnline
            ? `Syncing to Sheet${splitNotice}`
            : `Queued offline${splitNotice}`,
        tone: 'success',
      });

      if (isCloudConfigured && isOnline && !syncInFlightRef.current) {
        void postAction<AddTxnResponse>('add_txn', wireTxn).then((res) => {
          if (res.ok) {
            // Pull latest edited snapshot from pendingQueue in case user edited right after tapping save.
            const queuedNow = pendingQueueRef.current.find((q) => q.txn.txn_id === txnId);
            if (queuedNow && JSON.stringify(queuedNow.txn) !== JSON.stringify(wireTxn)) {
              // User edited locally while add_txn was in-flight; push an update_txn next sync.
              const coalesced = coalesceUpdateTransaction(
                queuedNow.txn,
                pendingQueueRef.current.filter((q) => q.txn.txn_id !== txnId),
                pendingMutationsRef.current,
                getISTTimestamp()
              );
              pendingQueueRef.current = coalesced.nextQueue;
              setPendingQueue(coalesced.nextQueue);
              savePendingQueue(coalesced.nextQueue);
              pendingMutationsRef.current = coalesced.nextMutations;
              setPendingMutations(coalesced.nextMutations);
              savePendingMutations(coalesced.nextMutations);
              return;
            }

            const nextQueue = pendingQueueRef.current.filter((q) => q.txn.txn_id !== txnId);
            pendingQueueRef.current = nextQueue;
            setPendingQueue(nextQueue);
            savePendingQueue(nextQueue);

            const updatedTxns = transactionsRef.current.map((t) =>
              t.txn_id === txnId ? { ...t, syncStatus: 'synced' as const } : t
            );
            transactionsRef.current = updatedTxns;
            setTransactions(updatedTxns);
            saveTransactions(updatedTxns);

            const syncedTs = getISTTimestamp();
            setLastSyncedAt(syncedTs);
            saveLastSyncedAt(syncedTs);
            reportSyncActivity('online', null);
          } else {
            const updatedQueue = pendingQueueRef.current.map((q) =>
              q.txn.txn_id === txnId
                ? { ...q, attempts: q.attempts + 1, lastError: res.error }
                : q
            );
            pendingQueueRef.current = updatedQueue;
            setPendingQueue(updatedQueue);
            savePendingQueue(updatedQueue);
            reportSyncActivity(
              typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'error',
              res.error
            );
          }
        });
      }

      return newTxn;
    },
    [isCloudConfigured, reportSyncActivity, showToast]
  );

  const persistTransactionUpdate = useCallback(
    (updatedLocal: LocalTransaction, toastTitle: string): void => {
      const nextTransactions = transactionsRef.current.map((t) =>
        t.txn_id === updatedLocal.txn_id ? updatedLocal : t
      );
      transactionsRef.current = nextTransactions;
      setTransactions(nextTransactions);
      saveTransactions(nextTransactions);

      haptics.success();

      const isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
      showToast({
        title: toastTitle,
        subtitle: !isCloudConfigured
          ? 'Updated locally'
          : isOnline
            ? 'Updated • Syncing to Sheet'
            : 'Updated • Queued offline',
        tone: 'success',
      });

      if (!isCloudConfigured) return;

      const wireUpdated = toWireTransaction(updatedLocal);
      const coalesced = coalesceUpdateTransaction(
        wireUpdated,
        pendingQueueRef.current,
        pendingMutationsRef.current,
        getISTTimestamp()
      );
      pendingQueueRef.current = coalesced.nextQueue;
      setPendingQueue(coalesced.nextQueue);
      savePendingQueue(coalesced.nextQueue);

      pendingMutationsRef.current = coalesced.nextMutations;
      setPendingMutations(coalesced.nextMutations);
      savePendingMutations(coalesced.nextMutations);

      if (!coalesced.updatedInAddQueue && coalesced.mutationId && isOnline && !syncInFlightRef.current) {
        const mutId = coalesced.mutationId;
        void postAction<MutationOkResponse>('update_txn', wireUpdated).then((res) => {
          if (res.ok) {
            const nextMut = pendingMutationsRef.current.filter((m) => m.id !== mutId);
            pendingMutationsRef.current = nextMut;
            setPendingMutations(nextMut);
            savePendingMutations(nextMut);

            const syncedTxns = transactionsRef.current.map((t) =>
              t.txn_id === updatedLocal.txn_id ? { ...t, syncStatus: 'synced' as const } : t
            );
            transactionsRef.current = syncedTxns;
            setTransactions(syncedTxns);
            saveTransactions(syncedTxns);

            const syncedTs = getISTTimestamp();
            setLastSyncedAt(syncedTs);
            saveLastSyncedAt(syncedTs);
            reportSyncActivity('online', null);
          } else {
            reportSyncActivity(
              typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'error',
              res.error
            );
          }
        });
      }
    },
    [isCloudConfigured, reportSyncActivity, showToast]
  );

  const updateTransaction = useCallback(
    (input: UpdateTransactionInput): void => {
      const existing = transactionsRef.current.find((t) => t.txn_id === input.txn_id);
      if (!existing) return;

      const normalizedTime = /^\d{2}:\d{2}$/.test(input.time)
        ? `${input.time}:00`
        : input.time;
      const monthKey = input.date.slice(0, 7);
      const cleanAmount = roundMoney(input.amount);
      const resolvedType: TransactionType = FEATURES.INVESTMENTS ? input.type : 'Expense';
      const resolvedCategory =
        !FEATURES.INVESTMENTS && input.category === 'Investments'
          ? 'Essentials & Misc'
          : input.category;

      const requestedSplitTotal =
        input.split_total !== undefined ? input.split_total : existing.split_total;
      const requestedSplitWith =
        input.split_with !== undefined ? input.split_with : existing.split_with;
      const requestedSplitStatus =
        input.split_status !== undefined ? input.split_status : existing.split_status;

      const splitFields = FEATURES.SPLITS
        ? normalizeSplitFields(
            resolvedType,
            cleanAmount,
            requestedSplitTotal,
            requestedSplitWith,
            requestedSplitStatus
          )
        : {
            split_total: existing.split_total ?? null,
            split_with: existing.split_with ?? '',
            split_owed: existing.split_owed ?? 0,
            split_status: (existing.split_status ?? '') as SplitStatus,
          };

      const updatedLocal: LocalTransaction = {
        ...existing,
        type: resolvedType,
        amount: cleanAmount,
        category: resolvedCategory,
        note: input.note.trim().slice(0, 200),
        payment_mode: input.payment_mode,
        date: input.date,
        time: normalizedTime,
        month_key: monthKey,
        ...splitFields,
        syncStatus: isCloudConfigured ? 'pending' : 'synced',
      };

      setEditingTransaction(null);
      persistTransactionUpdate(
        updatedLocal,
        `Updated ${formatCurrency(updatedLocal.amount)} • ${updatedLocal.category}`
      );
    },
    [isCloudConfigured, persistTransactionUpdate]
  );

  const settleSplitTransaction = useCallback(
    (txnId: string): void => {
      const existing = transactionsRef.current.find((t) => t.txn_id === txnId);
      if (!existing || !existing.split_total || existing.split_total <= existing.amount) return;
      if (existing.split_status === 'Settled') return;

      const owed =
        typeof existing.split_owed === 'number' && existing.split_owed > 0
          ? existing.split_owed
          : roundMoney(existing.split_total - existing.amount);

      const updatedLocal: LocalTransaction = {
        ...existing,
        split_owed: owed,
        split_status: 'Settled',
        syncStatus: isCloudConfigured ? 'pending' : 'synced',
      };

      const friendLabel = existing.split_with ? ` from ${existing.split_with}` : '';
      persistTransactionUpdate(
        updatedLocal,
        `Settled ${formatCurrency(owed)}${friendLabel} ✓`
      );
    },
    [isCloudConfigured, persistTransactionUpdate]
  );

  const deleteTransaction = useCallback(
    (txnId: string): void => {
      const nextTransactions = transactionsRef.current.filter((t) => t.txn_id !== txnId);
      transactionsRef.current = nextTransactions;
      setTransactions(nextTransactions);
      saveTransactions(nextTransactions);

      haptics.success();
      setEditingTransaction(null);

      const isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
      showToast({
        title: 'Deleted transaction',
        subtitle: !isCloudConfigured
          ? 'Removed locally'
          : isOnline
            ? 'Syncing deletion to Sheet'
            : 'Queued offline',
        tone: 'info',
      });

      if (!isCloudConfigured) return;

      const coalesced = coalesceDeleteTransaction(
        txnId,
        pendingQueueRef.current,
        pendingMutationsRef.current,
        getISTTimestamp()
      );
      pendingQueueRef.current = coalesced.nextQueue;
      setPendingQueue(coalesced.nextQueue);
      savePendingQueue(coalesced.nextQueue);

      pendingMutationsRef.current = coalesced.nextMutations;
      setPendingMutations(coalesced.nextMutations);
      savePendingMutations(coalesced.nextMutations);

      if (!coalesced.skipNetworkCall && coalesced.mutationId && isOnline && !syncInFlightRef.current) {
        const mutId = coalesced.mutationId;
        void postAction<MutationOkResponse>('delete_txn', { txn_id: txnId }).then((res) => {
          if (res.ok || res.code === 404) {
            const nextMut = pendingMutationsRef.current.filter((m) => m.id !== mutId);
            pendingMutationsRef.current = nextMut;
            setPendingMutations(nextMut);
            savePendingMutations(nextMut);

            const syncedTs = getISTTimestamp();
            setLastSyncedAt(syncedTs);
            saveLastSyncedAt(syncedTs);
            reportSyncActivity('online', null);
          } else {
            reportSyncActivity(
              typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'error',
              res.error
            );
          }
        });
      }
    },
    [isCloudConfigured, reportSyncActivity, showToast]
  );

  const updateBudget = useCallback(
    (updates: BudgetUpdateEntry[]): void => {
      if (updates.length === 0) return;

      const nextBudget = applyBudgetUpdatesLocally(budgetRef.current, updates);
      budgetRef.current = nextBudget;
      setLegacyBudget(nextBudget);
      saveBudgetConfig(nextBudget);

      haptics.success();
      const isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
      showToast({
        title: 'Budget limits saved',
        subtitle: !isCloudConfigured
          ? 'Saved locally'
          : isOnline
            ? 'Syncing to Google Sheet'
            : 'Queued offline',
        tone: 'success',
      });

      if (!isCloudConfigured) return;

      const coalesced = coalesceUpdateBudget(
        updates,
        pendingMutationsRef.current,
        getISTTimestamp()
      );
      pendingMutationsRef.current = coalesced.nextMutations;
      setPendingMutations(coalesced.nextMutations);
      savePendingMutations(coalesced.nextMutations);

      if (isOnline && !syncInFlightRef.current) {
        const mutId = coalesced.mutationId;
        void postAction<UpdateBudgetResponse>('update_budget', { updates }).then((res) => {
          if (res.ok) {
            const nextMut = pendingMutationsRef.current.filter((m) => m.id !== mutId);
            pendingMutationsRef.current = nextMut;
            setPendingMutations(nextMut);
            savePendingMutations(nextMut);

            budgetRef.current = res.data.summaryBudget;
            setLegacyBudget(res.data.summaryBudget);
            saveBudgetConfig(res.data.summaryBudget);

            const syncedTs = getISTTimestamp();
            setLastSyncedAt(syncedTs);
            saveLastSyncedAt(syncedTs);
            reportSyncActivity('online', null);
          } else {
            reportSyncActivity(
              typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'error',
              res.error
            );
          }
        });
      }
    },
    [isCloudConfigured, reportSyncActivity, showToast]
  );

  const persistMonthlyBudgetMutation = useCallback(
    (record: MonthlyBudgetConfig, toastTitle: string): void => {
      const nextBudgets = {
        ...monthlyBudgetsRef.current,
        [record.month_key]: record,
      };
      monthlyBudgetsRef.current = nextBudgets;
      setMonthlyBudgets(nextBudgets);
      saveMonthlyBudgets(nextBudgets);

      haptics.success();
      setBudgetSheetOpen(false);

      const isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
      showToast({
        title: toastTitle,
        subtitle: !isCloudConfigured
          ? 'Saved locally'
          : isOnline
            ? 'Syncing to Google Sheet'
            : 'Queued offline',
        tone: 'success',
      });

      if (!isCloudConfigured) return;

      const coalesced = coalesceSetMonthlyBudget(
        record,
        pendingMutationsRef.current,
        getISTTimestamp()
      );
      pendingMutationsRef.current = coalesced.nextMutations;
      setPendingMutations(coalesced.nextMutations);
      savePendingMutations(coalesced.nextMutations);

      if (isOnline && !syncInFlightRef.current) {
        const mutId = coalesced.mutationId;
        const bodyPayload = record.is_configured
          ? {
              month_key: record.month_key,
              is_configured: true,
              total_amount: record.total_amount,
              spend_limit: record.spend_limit,
              savings_target: record.savings_target,
              categories: record.categories,
            }
          : {
              month_key: record.month_key,
              is_configured: false,
            };

        void postAction<SetMonthlyBudgetResponse>('set_monthly_budget', bodyPayload).then((res) => {
          if (res.ok) {
            const nextMut = pendingMutationsRef.current.filter((m) => m.id !== mutId);
            pendingMutationsRef.current = nextMut;
            setPendingMutations(nextMut);
            savePendingMutations(nextMut);

            const syncedRecord = res.data.budgetConfigured
              ? res.data.budget
              : createEmptyMonthlyBudget(res.data.month_key);
            const updatedMap = {
              ...monthlyBudgetsRef.current,
              [res.data.month_key]: syncedRecord,
            };
            monthlyBudgetsRef.current = updatedMap;
            setMonthlyBudgets(updatedMap);
            saveMonthlyBudgets(updatedMap);

            const syncedTs = getISTTimestamp();
            setLastSyncedAt(syncedTs);
            saveLastSyncedAt(syncedTs);
            reportSyncActivity('online', null);
          } else {
            reportSyncActivity(
              typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'error',
              res.error
            );
          }
        });
      }
    },
    [isCloudConfigured, reportSyncActivity, showToast]
  );

  const setMonthlyBudget = useCallback(
    (monthKey: string, input: SetMonthlyBudgetInput): void => {
      const totalAmount = roundMoney(input.total_amount);
      const spendLimit = roundMoney(Math.min(totalAmount, Math.max(0, input.spend_limit)));
      const savingsTarget = roundMoney(
        Math.max(0, Math.min(totalAmount, input.savings_target))
      );

      const cleanCats = {
        'PG & Rent': 0,
        'Mess & Food': 0,
        'Daily & Travel': 0,
        'Essentials & Misc': 0,
      };
      for (const catKey of MONTHLY_CATEGORY_KEYS) {
        const rawVal = input.categories?.[catKey];
        cleanCats[catKey] =
          typeof rawVal === 'number' && Number.isFinite(rawVal) && rawVal >= 0
            ? roundMoney(rawVal)
            : 0;
      }

      const record: MonthlyBudgetConfig = {
        month_key: monthKey,
        is_configured: totalAmount > 0,
        total_amount: totalAmount,
        spend_limit: spendLimit,
        savings_target: savingsTarget,
        categories: cleanCats,
        updated_at: getISTTimestamp(),
      };

      persistMonthlyBudgetMutation(record, `Saved budget for ${formatMonthYearLabel(monthKey)}`);
    },
    [persistMonthlyBudgetMutation]
  );

  const resetMonthlyBudget = useCallback(
    (monthKey: string): void => {
      const empty = createEmptyMonthlyBudget(monthKey);
      persistMonthlyBudgetMutation(empty, `Reset budget for ${formatMonthYearLabel(monthKey)}`);
    },
    [persistMonthlyBudgetMutation]
  );

  const processPendingShareInbox = useCallback(async () => {
    if (!isVaultConfigured || isLocked || processingShareRef.current) return;
    processingShareRef.current = true;
    try {
      const shared = await consumeSharedPayload();

      if (typeof window !== 'undefined' && window.location.search.includes('shared=1')) {
        const cleanUrl = new URL(window.location.href);
        cleanUrl.searchParams.delete('shared');
        window.history.replaceState({}, '', `${cleanUrl.pathname}${cleanUrl.search}${cleanUrl.hash}`);
      }

      if (!shared) return;

      const combinedText = [shared.title, shared.text, shared.url]
        .map((part) => (part ?? '').trim())
        .filter(Boolean)
        .join('\n');

      setEditingTransaction(null);
      setQuickAddDraft(null);
      setQuickAddInitialType('Expense');
      setQuickAddScanning(true);
      setQuickAddOpen(true);

      const now = new Date();
      const currentISTDate = getISTDate(now);
      const currentISTTime = getISTTime(now);

      let imageBase64: string | undefined;
      let mimeType: 'image/jpeg' | undefined;
      if (shared.fileBlob) {
        const compressed = await compressImageToJpegBase64(shared.fileBlob, 1024, 0.78);
        imageBase64 = compressed.base64;
        mimeType = compressed.mimeType;
      }

      if (imageBase64 || combinedText) {
        const apiRes = await parseReceiptViaApi({
          imageBase64,
          mimeType,
          rawText: combinedText || undefined,
          currentISTDate,
          currentISTTime,
        });

        if (apiRes.ok) {
          haptics.success();
          const parsedType: TransactionType = FEATURES.INVESTMENTS ? apiRes.data.type : 'Expense';
          const parsedCategory =
            !FEATURES.INVESTMENTS && apiRes.data.category === 'Investments'
              ? 'Essentials & Misc'
              : apiRes.data.category;
          setQuickAddInitialType(parsedType);
          setQuickAddDraft({
            amount: apiRes.data.amount > 0 ? apiRes.data.amount : undefined,
            type: parsedType,
            direction: apiRes.data.direction,
            category: parsedCategory,
            note: apiRes.data.note,
            date: apiRes.data.date,
            time: apiRes.data.time,
            payment_mode: apiRes.data.payment_mode,
            confidence: apiRes.data.confidence,
            sourceLabel: 'AI Filled',
          });
          showToast({
            title: 'Receipt scanned cleanly',
            subtitle: 'Review details and tap Save',
            tone: 'success',
          });
          return;
        }

        if (combinedText) {
          const localParsed = parseSmsLocally(combinedText);
          if (localParsed.amount !== null && localParsed.amount > 0) {
            haptics.light();
            setQuickAddInitialType(localParsed.type);
            setQuickAddDraft({
              amount: localParsed.amount,
              type: localParsed.type,
              direction: localParsed.direction,
              category: localParsed.category,
              note: localParsed.note,
              date: localParsed.date ?? currentISTDate,
              time: localParsed.time ?? currentISTTime,
              payment_mode: localParsed.payment_mode,
              confidence: localParsed.confidence,
              sourceLabel: 'Auto-Parsed',
            });
            showToast({
              title: 'Parsed shared text locally',
              subtitle: apiRes.error,
              tone: 'info',
            });
            return;
          }
        }

        setQuickAddDraft({
          note: combinedText.slice(0, 120) || 'Shared receipt',
          date: currentISTDate,
          time: currentISTTime,
        });
        showToast({
          title: 'Could not auto-scan receipt',
          subtitle: apiRes.error,
          tone: 'error',
        });
      }
    } catch (err) {
      showToast({
        title: 'Shared item ready',
        subtitle: err instanceof Error ? err.message : 'Enter amount manually to save.',
        tone: 'error',
      });
    } finally {
      setQuickAddScanning(false);
      processingShareRef.current = false;
    }
  }, [isVaultConfigured, isLocked, showToast]);

  useEffect(() => {
    if (!isVaultConfigured || isLocked) {
      initialUnlockSyncDoneRef.current = false;
      return;
    }
    const shareTimer = window.setTimeout(() => {
      void processPendingShareInbox();
    }, 0);
    if (!isCloudConfigured || initialUnlockSyncDoneRef.current) {
      return () => window.clearTimeout(shareTimer);
    }
    initialUnlockSyncDoneRef.current = true;
    void syncNow();
    return () => window.clearTimeout(shareTimer);
  }, [isVaultConfigured, isLocked, isCloudConfigured, syncNow, processPendingShareInbox]);

  useEffect(() => {
    const handleFocusShareCheck = () => {
      if (isVaultConfigured && !isLocked) {
        void processPendingShareInbox();
      }
    };
    window.addEventListener('focus', handleFocusShareCheck);
    return () => window.removeEventListener('focus', handleFocusShareCheck);
  }, [isVaultConfigured, isLocked, processPendingShareInbox]);

  useEffect(() => {
    const handleOnline = () => {
      if (isVaultConfigured && !isLocked && isCloudConfigured) {
        void syncNow();
      }
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [isVaultConfigured, isLocked, isCloudConfigured, syncNow]);

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      setCurrentMonth(getISTMonthKey());
      if (isVaultConfigured && !isLocked && isCloudConfigured) {
        void syncNow();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [isVaultConfigured, isLocked, isCloudConfigured, syncNow]);

  useEffect(() => {
    const handleVaultReset = () => {
      const clean = loadPersistedFinanceState();
      const istMonth = getISTMonthKey();
      transactionsRef.current = clean.transactions;
      pendingQueueRef.current = clean.pendingQueue;
      pendingMutationsRef.current = clean.pendingMutations;
      budgetRef.current = clean.budget;
      monthlyBudgetsRef.current = clean.monthlyBudgets;
      selectedMonthRef.current = istMonth;
      setCurrentMonth(istMonth);
      setSelectedMonth(istMonth);
      setTransactions(clean.transactions);
      setLegacyBudget(clean.budget);
      setMonthlyBudgets(clean.monthlyBudgets);
      setBudgetSheetOpen(false);
      setBudgetSheetMonth(istMonth);
      setSheetUrl(clean.sheetUrl);
      setLastSyncedAt(clean.lastSyncedAt);
      setPendingQueue(clean.pendingQueue);
      setPendingMutations(clean.pendingMutations);
      setQuickPresets(clean.quickPresets);
      setQuickAddOpen(false);
      setQuickAddScanning(false);
      setQuickAddDraft(null);
      setEditingTransaction(null);
      dismissToast();
    };
    window.addEventListener('kharchos:vault-reset', handleVaultReset);
    return () => window.removeEventListener('kharchos:vault-reset', handleVaultReset);
  }, [dismissToast]);

  const budget = useMemo(
    () => monthlyBudgetToBudgetConfig(monthlyBudgets[currentMonth]),
    [monthlyBudgets, currentMonth]
  );

  const selectedBudget = useMemo(
    () => monthlyBudgetToBudgetConfig(monthlyBudgets[selectedMonth]),
    [monthlyBudgets, selectedMonth]
  );

  const metrics = useMemo(
    () => computeDashboardMetrics(transactions, budget, currentMonth),
    [transactions, budget, currentMonth]
  );

  const selectedMetrics = useMemo(
    () => computeDashboardMetrics(transactions, selectedBudget, selectedMonth),
    [transactions, selectedBudget, selectedMonth]
  );

  return (
    <FinanceContext.Provider
      value={{
        currentMonth,
        selectedMonth,
        loadMonth,
        transactions,
        budget,
        selectedBudget,
        monthlyBudgets,
        budgetSheetOpen,
        budgetSheetMonth,
        openBudgetSheet,
        closeBudgetSheet,
        setMonthlyBudget,
        resetMonthlyBudget,
        sheetUrl,
        lastSyncedAt,
        pendingQueue,
        pendingMutations,
        pendingCount: pendingQueue.length + pendingMutations.length,
        isSyncing,
        quickPresets,
        metrics,
        selectedMetrics,
        quickAddOpen,
        quickAddInitialType,
        quickAddDraft,
        quickAddScanning,
        clearQuickAddDraft,
        openQuickAdd,
        closeQuickAdd,
        editingTransaction,
        openEditTransaction,
        closeEditTransaction,
        toast,
        showToast,
        dismissToast,
        addTransaction,
        updateTransaction,
        settleSplitTransaction,
        deleteTransaction,
        updateBudget,
        syncNow,
        updateQuickPresets,
        addQuickPreset,
        deleteQuickPreset,
        resetQuickPresets,
      }}
    >
      {children}
    </FinanceContext.Provider>
  );
}
