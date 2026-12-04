import { FEATURES, STORAGE_KEYS } from '../config/appConfig';
import type {
  BatchSyncResponse,
  BudgetConfig,
  BudgetUpdateEntry,
  LocalTransaction,
  MonthlyBudgetConfig,
  MutationOkResponse,
  PendingMutationItem,
  PendingQueueItem,
  QuickAddPreset,
  SetMonthlyBudgetResponse,
  TransactionRecord,
  UpdateBudgetResponse,
} from '../types/finance';
import {
  compareTxnsNewestFirst,
  createEmptyMonthlyBudget,
  DEFAULT_BUDGET_CONFIG,
  roundMoney,
} from '../utils/financeCalc';
import { postAction, type ApiCredentials } from './api';

const MAX_BATCH_CHUNK = 50;

export const DEFAULT_QUICK_PRESETS: readonly QuickAddPreset[] = [
  {
    id: 'preset-chai',
    label: 'Chai ₹15',
    amount: 15,
    category: 'Mess & Food',
    type: 'Expense',
    note: 'Chai',
    payment_mode: 'UPI',
  },
  {
    id: 'preset-poha',
    label: 'Poha ₹30',
    amount: 30,
    category: 'Mess & Food',
    type: 'Expense',
    note: 'Poha',
    payment_mode: 'UPI',
  },
  {
    id: 'preset-auto',
    label: 'Auto ₹40',
    amount: 40,
    category: 'Daily & Travel',
    type: 'Expense',
    note: 'Auto',
    payment_mode: 'UPI',
  },
  {
    id: 'preset-mess',
    label: 'Mess ₹80',
    amount: 80,
    category: 'Mess & Food',
    type: 'Expense',
    note: 'Mess',
    payment_mode: 'UPI',
  },
  {
    id: 'preset-snacks',
    label: 'Snacks ₹50',
    amount: 50,
    category: 'Mess & Food',
    type: 'Expense',
    note: 'Snacks',
    payment_mode: 'UPI',
  },
] as const;

export interface PersistedFinanceState {
  transactions: LocalTransaction[];
  budget: BudgetConfig;
  monthlyBudgets: Record<string, MonthlyBudgetConfig>;
  sheetUrl: string;
  lastSyncedAt: string | null;
  pendingQueue: PendingQueueItem[];
  pendingMutations: PendingMutationItem[];
  quickPresets: QuickAddPreset[];
}

function readJsonStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJsonStorage(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore restricted/quota errors gracefully
  }
}

export function loadPersistedFinanceState(): PersistedFinanceState {
  const rawTxns = readJsonStorage<LocalTransaction[]>(STORAGE_KEYS.TRANSACTIONS, []);
  const transactions = Array.isArray(rawTxns) ? rawTxns : [];

  const rawBudget = readJsonStorage<BudgetConfig | null>(STORAGE_KEYS.BUDGET_CONFIG, null);
  const budget =
    rawBudget &&
    typeof rawBudget.monthlySalary === 'number' &&
    typeof rawBudget.savingsTarget === 'number' &&
    Array.isArray(rawBudget.categories) &&
    rawBudget.categories.length > 0 &&
    rawBudget.budgetConfigured === true
      ? rawBudget
      : DEFAULT_BUDGET_CONFIG;

  const rawMonthlyBudgets = readJsonStorage<Record<string, MonthlyBudgetConfig>>(
    STORAGE_KEYS.MONTHLY_BUDGETS,
    {}
  );
  const monthlyBudgets =
    rawMonthlyBudgets && typeof rawMonthlyBudgets === 'object' && !Array.isArray(rawMonthlyBudgets)
      ? rawMonthlyBudgets
      : {};

  const rawQueue = readJsonStorage<PendingQueueItem[]>(STORAGE_KEYS.OFFLINE_QUEUE, []);
  const pendingQueue = Array.isArray(rawQueue) ? rawQueue : [];

  const rawMutations = readJsonStorage<PendingMutationItem[]>(STORAGE_KEYS.PENDING_MUTATIONS, []);
  const pendingMutations = Array.isArray(rawMutations) ? rawMutations : [];

  const rawPresets = readJsonStorage<QuickAddPreset[]>(STORAGE_KEYS.QUICK_PRESETS, []);
  const filteredPresets = Array.isArray(rawPresets)
    ? (FEATURES.INVESTMENTS ? rawPresets : rawPresets.filter((p) => p.type !== 'Investment'))
    : [];
  const quickPresets =
    filteredPresets.length > 0 ? filteredPresets : [...DEFAULT_QUICK_PRESETS];

  let sheetUrl = '';
  let lastSyncedAt: string | null = null;
  try {
    sheetUrl = localStorage.getItem(STORAGE_KEYS.SHEET_URL) ?? '';
    lastSyncedAt = localStorage.getItem(STORAGE_KEYS.LAST_SYNCED_AT);
  } catch {
    // Ignore storage read failures
  }

  return {
    transactions,
    budget,
    monthlyBudgets,
    sheetUrl,
    lastSyncedAt,
    pendingQueue,
    pendingMutations,
    quickPresets,
  };
}

export function saveTransactions(transactions: LocalTransaction[]): void {
  writeJsonStorage(STORAGE_KEYS.TRANSACTIONS, transactions);
}

export function saveBudgetConfig(budget: BudgetConfig): void {
  writeJsonStorage(STORAGE_KEYS.BUDGET_CONFIG, budget);
}

export function saveMonthlyBudgets(budgets: Record<string, MonthlyBudgetConfig>): void {
  writeJsonStorage(STORAGE_KEYS.MONTHLY_BUDGETS, budgets);
}

export function savePendingQueue(queue: PendingQueueItem[]): void {
  writeJsonStorage(STORAGE_KEYS.OFFLINE_QUEUE, queue);
}

export function savePendingMutations(mutations: PendingMutationItem[]): void {
  writeJsonStorage(STORAGE_KEYS.PENDING_MUTATIONS, mutations);
}

export function saveQuickPresets(presets: QuickAddPreset[]): void {
  writeJsonStorage(STORAGE_KEYS.QUICK_PRESETS, presets);
}

export function saveSheetUrl(url: string): void {
  try {
    localStorage.setItem(STORAGE_KEYS.SHEET_URL, url);
  } catch {
    // Ignore
  }
}

export function saveLastSyncedAt(isoTimestamp: string): void {
  try {
    localStorage.setItem(STORAGE_KEYS.LAST_SYNCED_AT, isoTimestamp);
  } catch {
    // Ignore
  }
}

export function generateTxnId(): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const rand = Math.random().toString(16).slice(2, 10);
  return `txn_${Date.now().toString(36)}_${rand}`;
}

export function toWireTransaction(txn: LocalTransaction): TransactionRecord {
  const wire: TransactionRecord = {
    txn_id: txn.txn_id,
    date: txn.date,
    time: txn.time,
    month_key: txn.month_key,
    type: txn.type,
    category: txn.category,
    amount: txn.amount,
    note: txn.note,
    payment_mode: txn.payment_mode,
    created_at: txn.created_at,
  };

  if (txn.split_total !== undefined) {
    wire.split_total = txn.split_total;
  }
  if (txn.split_with !== undefined) {
    wire.split_with = txn.split_with;
  }
  if (txn.split_owed !== undefined) {
    wire.split_owed = txn.split_owed;
  }
  if (txn.split_status !== undefined) {
    wire.split_status = txn.split_status;
  }

  return wire;
}

export function applyBudgetUpdatesLocally(
  currentBudget: BudgetConfig,
  updates: BudgetUpdateEntry[]
): BudgetConfig {
  const updateMap = new Map<string, BudgetUpdateEntry>();
  for (const upd of updates) {
    updateMap.set(upd.key, upd);
  }

  const salaryUpd = updateMap.get('Monthly_Salary');
  const savingsUpd = updateMap.get('Savings_Target');

  const monthlySalary = salaryUpd ? roundMoney(salaryUpd.monthlyLimit) : currentBudget.monthlySalary;
  const savingsTarget = savingsUpd ? roundMoney(savingsUpd.monthlyLimit) : currentBudget.savingsTarget;

  const categories = currentBudget.categories.map((cat) => {
    const upd = updateMap.get(cat.key);
    if (!upd) return cat;
    return {
      ...cat,
      monthlyLimit: roundMoney(upd.monthlyLimit),
      active: typeof upd.active === 'boolean' ? upd.active : cat.active,
    };
  });

  return {
    monthlySalary,
    savingsTarget,
    categories,
  };
}

/**
 * Coalesces an optimistic transaction edit with existing unsynced queues:
 * - If the transaction is still unsynced in `pendingQueue`, updates it directly in place.
 * - Otherwise replaces any prior queued `update_txn` for the same `txn_id`.
 */
export function coalesceUpdateTransaction(
  updatedTxn: TransactionRecord,
  pendingQueue: PendingQueueItem[],
  pendingMutations: PendingMutationItem[],
  queuedAt: string
): {
  nextQueue: PendingQueueItem[];
  nextMutations: PendingMutationItem[];
  updatedInAddQueue: boolean;
  mutationId: string | null;
} {
  const inAddQueue = pendingQueue.some((q) => q.txn.txn_id === updatedTxn.txn_id);
  if (inAddQueue) {
    const nextQueue = pendingQueue.map((q) =>
      q.txn.txn_id === updatedTxn.txn_id ? { ...q, txn: updatedTxn } : q
    );
    return {
      nextQueue,
      nextMutations: pendingMutations,
      updatedInAddQueue: true,
      mutationId: null,
    };
  }

  const mutationId = generateTxnId();
  const existingIdx = pendingMutations.findIndex(
    (m) => m.action === 'update_txn' && m.txn_id === updatedTxn.txn_id
  );

  if (existingIdx !== -1) {
    const existing = pendingMutations[existingIdx];
    const nextMutations = [...pendingMutations];
    nextMutations[existingIdx] = {
      id: existing.id,
      action: 'update_txn',
      txn_id: updatedTxn.txn_id,
      payload: updatedTxn,
      queuedAt,
      attempts: 0,
    };
    return {
      nextQueue: pendingQueue,
      nextMutations,
      updatedInAddQueue: false,
      mutationId: existing.id,
    };
  }

  const nextMutations: PendingMutationItem[] = [
    ...pendingMutations,
    {
      id: mutationId,
      action: 'update_txn',
      txn_id: updatedTxn.txn_id,
      payload: updatedTxn,
      queuedAt,
      attempts: 0,
    },
  ];
  return {
    nextQueue: pendingQueue,
    nextMutations,
    updatedInAddQueue: false,
    mutationId,
  };
}

/**
 * Coalesces an optimistic delete with existing unsynced queues:
 * - If still in `pendingQueue` (never reached server), removes it locally and skips network call.
 * - Otherwise strips any queued `update_txn` for that ID and queues a `delete_txn` mutation.
 */
export function coalesceDeleteTransaction(
  txnId: string,
  pendingQueue: PendingQueueItem[],
  pendingMutations: PendingMutationItem[],
  queuedAt: string
): {
  nextQueue: PendingQueueItem[];
  nextMutations: PendingMutationItem[];
  skipNetworkCall: boolean;
  mutationId: string | null;
} {
  const inAddQueue = pendingQueue.some((q) => q.txn.txn_id === txnId);
  const nextQueue = pendingQueue.filter((q) => q.txn.txn_id !== txnId);
  const withoutEdits = pendingMutations.filter(
    (m) => !(m.action === 'update_txn' && m.txn_id === txnId)
  );

  if (inAddQueue) {
    return {
      nextQueue,
      nextMutations: withoutEdits.filter((m) => !(m.action === 'delete_txn' && m.txn_id === txnId)),
      skipNetworkCall: true,
      mutationId: null,
    };
  }

  const existingDel = withoutEdits.find(
    (m) => m.action === 'delete_txn' && m.txn_id === txnId
  );
  if (existingDel) {
    return {
      nextQueue,
      nextMutations: withoutEdits,
      skipNetworkCall: false,
      mutationId: existingDel.id,
    };
  }

  const mutationId = generateTxnId();
  return {
    nextQueue,
    nextMutations: [
      ...withoutEdits,
      {
        id: mutationId,
        action: 'delete_txn',
        txn_id: txnId,
        queuedAt,
        attempts: 0,
      },
    ],
    skipNetworkCall: false,
    mutationId,
  };
}

export function coalesceUpdateBudget(
  updates: BudgetUpdateEntry[],
  pendingMutations: PendingMutationItem[],
  queuedAt: string
): {
  nextMutations: PendingMutationItem[];
  mutationId: string;
} {
  const existingIdx = pendingMutations.findIndex((m) => m.action === 'update_budget');
  if (existingIdx !== -1) {
    const existing = pendingMutations[existingIdx];
    if (existing.action === 'update_budget') {
      const mergedMap = new Map<string, BudgetUpdateEntry>();
      for (const prevUpd of existing.updates) {
        mergedMap.set(prevUpd.key, prevUpd);
      }
      for (const nextUpd of updates) {
        mergedMap.set(nextUpd.key, nextUpd);
      }
      const nextMutations = [...pendingMutations];
      nextMutations[existingIdx] = {
        id: existing.id,
        action: 'update_budget',
        updates: Array.from(mergedMap.values()),
        queuedAt,
        attempts: 0,
      };
      return { nextMutations, mutationId: existing.id };
    }
  }

  const mutationId = generateTxnId();
  return {
    nextMutations: [
      ...pendingMutations,
      {
        id: mutationId,
        action: 'update_budget',
        updates,
        queuedAt,
        attempts: 0,
      },
    ],
    mutationId,
  };
}

export function coalesceSetMonthlyBudget(
  monthlyBudget: MonthlyBudgetConfig,
  pendingMutations: PendingMutationItem[],
  queuedAt: string
): {
  nextMutations: PendingMutationItem[];
  mutationId: string;
} {
  const existingIdx = pendingMutations.findIndex(
    (m) => m.action === 'set_monthly_budget' && m.month_key === monthlyBudget.month_key
  );
  if (existingIdx !== -1) {
    const existing = pendingMutations[existingIdx];
    const nextMutations = [...pendingMutations];
    nextMutations[existingIdx] = {
      id: existing.id,
      action: 'set_monthly_budget',
      month_key: monthlyBudget.month_key,
      payload: monthlyBudget,
      queuedAt,
      attempts: 0,
    };
    return { nextMutations, mutationId: existing.id };
  }

  const mutationId = generateTxnId();
  return {
    nextMutations: [
      ...pendingMutations,
      {
        id: mutationId,
        action: 'set_monthly_budget',
        month_key: monthlyBudget.month_key,
        payload: monthlyBudget,
        queuedAt,
        attempts: 0,
      },
    ],
    mutationId,
  };
}

/**
 * Reconciles server dashboard transactions for `serverMonth` with cached
 * multi-month local entries, unsynced adds, and pending edit/delete mutations.
 */
export function reconcileServerAndPending(
  serverTransactions: TransactionRecord[],
  pendingQueue: PendingQueueItem[],
  serverMonth: string,
  existingLocalTransactions: LocalTransaction[],
  pendingMutations: PendingMutationItem[] = []
): {
  mergedTransactions: LocalTransaction[];
  remainingQueue: PendingQueueItem[];
} {
  const byId = new Map<string, LocalTransaction>();
  const serverIds = new Set<string>();

  // Preserve locally cached entries from other months so multi-month views stay intact.
  for (const localTxn of existingLocalTransactions) {
    if (localTxn.month_key !== serverMonth) {
      byId.set(localTxn.txn_id, localTxn);
    }
  }

  // Authoritative server entries for serverMonth.
  for (const srvTxn of serverTransactions) {
    serverIds.add(srvTxn.txn_id);
    byId.set(srvTxn.txn_id, {
      ...srvTxn,
      syncStatus: 'synced',
    });
  }

  // Reconcile pending adds: drop entries already present on server; keep unsynced entries intact.
  const remainingQueue: PendingQueueItem[] = [];
  for (const item of pendingQueue) {
    if (serverIds.has(item.txn.txn_id)) {
      continue;
    }
    remainingQueue.push(item);
    byId.set(item.txn.txn_id, {
      ...item.txn,
      syncStatus: 'pending',
    });
  }

  // Apply any still-pending edit/delete mutations on top so UI never reverts to stale server rows.
  for (const mutation of pendingMutations) {
    if (mutation.action === 'update_txn') {
      byId.set(mutation.txn_id, {
        ...mutation.payload,
        syncStatus: 'pending',
      });
    } else if (mutation.action === 'delete_txn') {
      byId.delete(mutation.txn_id);
    }
  }

  const mergedTransactions = Array.from(byId.values()).sort(compareTxnsNewestFirst);
  return { mergedTransactions, remainingQueue };
}

export interface FlushQueueResult {
  ok: boolean;
  syncedIds: string[];
  failedIds: string[];
  remainingQueue: PendingQueueItem[];
  error?: string;
}

export async function flushPendingQueue(
  queue: PendingQueueItem[],
  customCredentials?: Partial<ApiCredentials>
): Promise<FlushQueueResult> {
  if (queue.length === 0) {
    return {
      ok: true,
      syncedIds: [],
      failedIds: [],
      remainingQueue: [],
    };
  }

  // Deduplicate queued transactions by txn_id preserving order.
  const deduped: PendingQueueItem[] = [];
  const seen = new Set<string>();
  for (const item of queue) {
    if (seen.has(item.txn.txn_id)) continue;
    seen.add(item.txn.txn_id);
    deduped.push(item);
  }

  const syncedIds: string[] = [];
  const failedIds: string[] = [];

  for (let offset = 0; offset < deduped.length; offset += MAX_BATCH_CHUNK) {
    const chunk = deduped.slice(offset, offset + MAX_BATCH_CHUNK);
    const res = await postAction<BatchSyncResponse>(
      'batch_sync',
      { transactions: chunk.map((entry) => entry.txn) },
      customCredentials
    );

    if (!res.ok) {
      const untouchedTail = deduped.slice(offset).map((entry) => ({
        ...entry,
        attempts: entry.attempts + 1,
        lastError: res.error,
      }));
      return {
        ok: false,
        syncedIds,
        failedIds,
        remainingQueue: untouchedTail,
        error: res.error,
      };
    }

    const settled = new Set<string>([
      ...(res.data.insertedIds ?? []),
      ...(res.data.skippedDuplicateIds ?? []),
    ]);
    for (const id of settled) {
      syncedIds.push(id);
    }

    const permanentFailed = new Set<string>();
    for (const failEntry of res.data.failed ?? []) {
      if (failEntry.txn_id) {
        permanentFailed.add(failEntry.txn_id);
        failedIds.push(failEntry.txn_id);
      }
    }

    const leftoverInChunk = chunk.filter(
      (entry) => !settled.has(entry.txn.txn_id) && !permanentFailed.has(entry.txn.txn_id)
    );
    if (leftoverInChunk.length > 0) {
      return {
        ok: false,
        syncedIds,
        failedIds,
        remainingQueue: [...leftoverInChunk, ...deduped.slice(offset + MAX_BATCH_CHUNK)],
        error: 'Some transactions were not acknowledged by the server.',
      };
    }
  }

  return {
    ok: true,
    syncedIds,
    failedIds,
    remainingQueue: [],
  };
}

export interface FlushMutationsResult {
  ok: boolean;
  settledTxnIds: string[];
  failedTxnIds: string[];
  remainingMutations: PendingMutationItem[];
  latestBudget?: BudgetConfig;
  latestMonthlyBudgets?: Record<string, MonthlyBudgetConfig>;
  error?: string;
}

export async function flushPendingMutations(
  mutations: PendingMutationItem[],
  customCredentials?: Partial<ApiCredentials>
): Promise<FlushMutationsResult> {
  if (mutations.length === 0) {
    return {
      ok: true,
      settledTxnIds: [],
      failedTxnIds: [],
      remainingMutations: [],
    };
  }

  const settledTxnIds: string[] = [];
  const failedTxnIds: string[] = [];
  let latestBudget: BudgetConfig | undefined;
  const latestMonthlyBudgets: Record<string, MonthlyBudgetConfig> = {};

  for (let i = 0; i < mutations.length; i++) {
    const item = mutations[i];

    if (item.action === 'update_txn') {
      const res = await postAction<MutationOkResponse>(
        'update_txn',
        item.payload,
        customCredentials
      );
      if (res.ok) {
        settledTxnIds.push(item.txn_id);
        continue;
      }
      if (res.code === 400 || res.code === 404) {
        failedTxnIds.push(item.txn_id);
        continue;
      }
      const tail = mutations.slice(i).map((m, idx) =>
        idx === 0 ? { ...m, attempts: m.attempts + 1, lastError: res.error } : m
      );
      return {
        ok: false,
        settledTxnIds,
        failedTxnIds,
        remainingMutations: tail,
        latestBudget,
        latestMonthlyBudgets,
        error: res.error,
      };
    }

    if (item.action === 'delete_txn') {
      const res = await postAction<MutationOkResponse>(
        'delete_txn',
        { txn_id: item.txn_id },
        customCredentials
      );
      // Treat 404 as settled since the row is already absent in the Sheet.
      if (res.ok || res.code === 404) {
        continue;
      }
      if (res.code === 400) {
        continue;
      }
      const tail = mutations.slice(i).map((m, idx) =>
        idx === 0 ? { ...m, attempts: m.attempts + 1, lastError: res.error } : m
      );
      return {
        ok: false,
        settledTxnIds,
        failedTxnIds,
        remainingMutations: tail,
        latestBudget,
        latestMonthlyBudgets,
        error: res.error,
      };
    }

    if (item.action === 'update_budget') {
      const res = await postAction<UpdateBudgetResponse>(
        'update_budget',
        { updates: item.updates },
        customCredentials
      );
      if (res.ok) {
        latestBudget = res.data.summaryBudget;
        continue;
      }
      if (res.code === 400 || res.code === 404) {
        continue;
      }
      const tail = mutations.slice(i).map((m, idx) =>
        idx === 0 ? { ...m, attempts: m.attempts + 1, lastError: res.error } : m
      );
      return {
        ok: false,
        settledTxnIds,
        failedTxnIds,
        remainingMutations: tail,
        latestBudget,
        latestMonthlyBudgets,
        error: res.error,
      };
    }

    if (item.action === 'set_monthly_budget') {
      const p = item.payload;
      const res = await postAction<SetMonthlyBudgetResponse>(
        'set_monthly_budget',
        p.is_configured
          ? {
              month_key: p.month_key,
              is_configured: true,
              total_amount: p.total_amount,
              spend_limit: p.spend_limit,
              savings_target: p.savings_target,
              categories: p.categories,
            }
          : {
              month_key: p.month_key,
              is_configured: false,
            },
        customCredentials
      );
      if (res.ok) {
        latestMonthlyBudgets[res.data.month_key] = res.data.budgetConfigured
          ? res.data.budget
          : createEmptyMonthlyBudget(res.data.month_key);
        continue;
      }
      if (res.code === 400 || res.code === 404) {
        continue;
      }
      const tail = mutations.slice(i).map((m, idx) =>
        idx === 0 ? { ...m, attempts: m.attempts + 1, lastError: res.error } : m
      );
      return {
        ok: false,
        settledTxnIds,
        failedTxnIds,
        remainingMutations: tail,
        latestBudget,
        latestMonthlyBudgets,
        error: res.error,
      };
    }
  }

  return {
    ok: true,
    settledTxnIds,
    failedTxnIds,
    remainingMutations: [],
    latestBudget,
    latestMonthlyBudgets,
  };
}
