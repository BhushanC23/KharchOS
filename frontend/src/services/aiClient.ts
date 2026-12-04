import type { CategoryBreakdownItem } from '../types/finance';

export interface ParsedReceiptPayload {
  imageBase64?: string;
  mimeType?: 'image/jpeg' | 'image/png' | 'image/webp';
  rawText?: string;
  currentISTDate: string;
  currentISTTime: string;
}

export interface ParsedReceiptResult {
  amount: number;
  type: 'Expense' | 'Investment';
  category: string;
  note: string;
  date: string;
  time: string;
  payment_mode: 'UPI' | 'Cash' | 'Card';
  confidence: number;
  merchant: string;
}

export interface SpendingStatsPayload {
  month: string;
  monthlySalary: number;
  savingsTarget: number;
  totalSpent: number;
  totalInvested: number;
  remainingBalance: number;
  safeToSpendToday: number;
  daysElapsed: number;
  totalDaysInMonth: number;
  categoryBreakdown: CategoryBreakdownItem[];
  weekdayAvg: number;
  weekendAvg: number;
  topSpendingDay: { date: string; amount: number } | null;
  pendingRecoveriesTotal: number;
}

export interface SpendingInsightEntry {
  title: string;
  detail: string;
  tone: 'positive' | 'warning' | 'tip';
}

export interface AiInsightsResult {
  headline: string;
  healthScore: number;
  projectedMonthEndSpend: number;
  insights: SpendingInsightEntry[];
}

export type AiApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: number; error: string };

const AI_TIMEOUT_MS = 22_000;

async function postAiEndpoint<T>(url: string, payload: unknown): Promise<AiApiResult<T>> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { ok: false, code: 0, error: 'Device is offline. AI features require internet.' };
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), AI_TIMEOUT_MS);

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify(payload),
    });

    const rawText = await res.text();
    if (!rawText || rawText.trim().startsWith('<')) {
      return {
        ok: false,
        code: res.status || 500,
        error: 'AI endpoint returned unexpected HTML. Check dev/Vercel /api routing.',
      };
    }

    const parsed = JSON.parse(rawText) as { ok?: boolean; data?: T; code?: number; error?: string };
    if (parsed.ok === true && parsed.data) {
      return { ok: true, data: parsed.data };
    }

    return {
      ok: false,
      code: typeof parsed.code === 'number' ? parsed.code : res.status || 500,
      error: parsed.error || 'AI processing failed.',
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { ok: false, code: 504, error: 'AI request timed out.' };
    }
    return {
      ok: false,
      code: 0,
      error: err instanceof Error ? err.message : 'Network error contacting AI endpoint.',
    };
  } finally {
    window.clearTimeout(timer);
  }
}

export async function parseReceiptViaApi(
  payload: ParsedReceiptPayload
): Promise<AiApiResult<ParsedReceiptResult>> {
  return await postAiEndpoint<ParsedReceiptResult>('/api/parse-receipt', payload);
}

export async function fetchAiInsightsViaApi(
  stats: SpendingStatsPayload
): Promise<AiApiResult<AiInsightsResult>> {
  return await postAiEndpoint<AiInsightsResult>('/api/ai-insights', stats);
}
