import { STORAGE_KEYS } from '../config/appConfig';
import {
  buildGeminiGenerateEndpoint,
  buildGeminiRequestBody,
  DEFAULT_GEMINI_MODEL,
  extractJsonFromGeminiEnvelope,
  finalizeAiInsightsOutput,
  finalizeParsedExpenseOutput,
  GEMINI_TIMEOUT_MS,
  normalizeGeminiModel,
  prepareAiInsightsPrompt,
  prepareParseExpensePromptAndParts,
  type ParsedReceiptData,
  type SpendingInsightItem,
  type SpendingInsightsData,
} from '../shared/geminiShared';
import type { CategoryBreakdownItem } from '../types/finance';
import { getApiCredentials } from './api';

export interface ParsedReceiptPayload {
  imageBase64?: string;
  mimeType?: 'image/jpeg' | 'image/png' | 'image/webp';
  rawText?: string;
  currentISTDate: string;
  currentISTTime: string;
}

export type ParsedReceiptResult = ParsedReceiptData;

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

export type SpendingInsightEntry = SpendingInsightItem;
export type AiInsightsResult = SpendingInsightsData;

export type AiApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: number; error: string };

export interface GeminiClientSettings {
  apiKey: string;
  model: string;
}

const AI_TIMEOUT_MS = GEMINI_TIMEOUT_MS;

export function getGeminiSettings(): GeminiClientSettings {
  let apiKey = '';
  let model = '';
  try {
    apiKey = localStorage.getItem(STORAGE_KEYS.USER_AI_KEY) ?? '';
    model = localStorage.getItem(STORAGE_KEYS.USER_AI_MODEL) ?? '';
  } catch {
    // Ignore storage read failures
  }
  return {
    apiKey: apiKey.trim(),
    model: normalizeGeminiModel(model),
  };
}

export function saveGeminiSettings(
  apiKey: string,
  model?: string
): GeminiClientSettings {
  const cleaned: GeminiClientSettings = {
    apiKey: apiKey.trim(),
    model: normalizeGeminiModel(model),
  };
  try {
    if (cleaned.apiKey) {
      localStorage.setItem(STORAGE_KEYS.USER_AI_KEY, cleaned.apiKey);
    } else {
      localStorage.removeItem(STORAGE_KEYS.USER_AI_KEY);
    }
    localStorage.setItem(STORAGE_KEYS.USER_AI_MODEL, cleaned.model);
  } catch {
    // Ignore storage write errors
  }
  return cleaned;
}

export function clearGeminiSettings(): void {
  try {
    localStorage.removeItem(STORAGE_KEYS.USER_AI_KEY);
    localStorage.removeItem(STORAGE_KEYS.USER_AI_MODEL);
  } catch {
    // Ignore storage remove errors
  }
}

async function callDirectGeminiJson(
  apiKey: string,
  model: string,
  parts: Array<Record<string, unknown>>,
  systemInstruction: string | undefined,
  temperature: number
): Promise<AiApiResult<unknown>> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { ok: false, code: 0, error: 'Device is offline. AI features require internet.' };
  }

  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    return { ok: false, code: 400, error: 'Gemini API key is required.' };
  }

  const endpoint = buildGeminiGenerateEndpoint(model);
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), AI_TIMEOUT_MS);

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': cleanKey,
      },
      signal: controller.signal,
      body: buildGeminiRequestBody(parts, systemInstruction, temperature),
    });

    const rawBody = await res.text();
    const extracted = extractJsonFromGeminiEnvelope(rawBody, res.status, res.ok);
    if (!extracted.ok && (extracted.code === 401 || extracted.code === 403)) {
      return {
        ok: false,
        code: extracted.code,
        error: `Gemini API key rejected (${extracted.code}): ${extracted.error}`,
      };
    }
    return extracted;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { ok: false, code: 504, error: 'Gemini AI request timed out.' };
    }
    return {
      ok: false,
      code: 0,
      error: err instanceof Error ? err.message : 'Network error reaching Gemini API.',
    };
  } finally {
    window.clearTimeout(timer);
  }
}

export async function testGeminiConnection(
  apiKey: string,
  model?: string
): Promise<AiApiResult<{ model: string }>> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    return { ok: false, code: 400, error: 'Paste your Gemini API key first.' };
  }
  const resolvedModel = normalizeGeminiModel(model || DEFAULT_GEMINI_MODEL);
  const res = await callDirectGeminiJson(
    cleanKey,
    resolvedModel,
    [{ text: 'Return JSON {"status":"ok"}' }],
    'Return ONLY valid JSON: {"status":"ok"}',
    0
  );
  if (!res.ok) {
    return res;
  }
  return { ok: true, data: { model: resolvedModel } };
}

async function postAiEndpoint<T>(url: string, payload: unknown): Promise<AiApiResult<T>> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { ok: false, code: 0, error: 'Device is offline. AI features require internet.' };
  }

  const { apiSecret } = getApiCredentials();
  if (!apiSecret) {
    return {
      ok: false,
      code: 401,
      error: 'Add your Gemini API Key in Settings (or configure Cloud API Secret) to use AI features.',
    };
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), AI_TIMEOUT_MS);

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-kharchos-secret': apiSecret,
      },
      signal: controller.signal,
      body: JSON.stringify(payload),
    });

    const rawText = await res.text();
    if (!rawText || rawText.trim().startsWith('<')) {
      return {
        ok: false,
        code: res.status || 500,
        error: 'AI endpoint returned unexpected HTML. Add Gemini key directly in Settings or check /api routing.',
      };
    }

    const parsed = JSON.parse(rawText) as { ok?: boolean; data?: T; code?: number; error?: string };
    if (parsed.ok === true && parsed.data) {
      return { ok: true, data: parsed.data };
    }

    const code = typeof parsed.code === 'number' ? parsed.code : res.status || 500;
    const rawError = parsed.error || 'AI processing failed.';
    const lowError = rawError.toLowerCase();

    if (code === 401) {
      return {
        ok: false,
        code: 401,
        error: 'Unauthorized (401). Add your Gemini API key directly in Settings → Gemini AI, or match server API secret.',
      };
    }

    if (code === 503 && lowError.includes('secret')) {
      return {
        ok: false,
        code: 503,
        error: 'Server API secret missing (503). Tip: paste your Gemini API key directly in Settings → Gemini AI!',
      };
    }

    if (code === 503 && lowError.includes('gemini')) {
      return {
        ok: false,
        code: 503,
        error: 'Server Gemini AI key missing (503). Paste your Gemini API key in Settings → Gemini AI.',
      };
    }

    return {
      ok: false,
      code,
      error: rawError,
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
  const settings = getGeminiSettings();
  if (settings.apiKey) {
    const prep = prepareParseExpensePromptAndParts(payload);
    if (!prep.ok) {
      return prep;
    }
    const aiRes = await callDirectGeminiJson(
      settings.apiKey,
      settings.model,
      prep.data.parts,
      prep.data.systemInstruction,
      0.1
    );
    if (!aiRes.ok) {
      return aiRes;
    }
    return finalizeParsedExpenseOutput(
      aiRes.data,
      prep.data.fallbackDate,
      prep.data.fallbackTime
    );
  }

  return await postAiEndpoint<ParsedReceiptResult>('/api/parse-receipt', payload);
}

export async function fetchAiInsightsViaApi(
  stats: SpendingStatsPayload
): Promise<AiApiResult<AiInsightsResult>> {
  const settings = getGeminiSettings();
  if (settings.apiKey) {
    const prep = prepareAiInsightsPrompt(stats);
    if (!prep.ok) {
      return prep;
    }
    const aiRes = await callDirectGeminiJson(
      settings.apiKey,
      settings.model,
      prep.data.parts,
      prep.data.systemInstruction,
      0.3
    );
    if (!aiRes.ok) {
      return aiRes;
    }
    return finalizeAiInsightsOutput(
      aiRes.data,
      prep.data.totalSpent,
      prep.data.safeToSpendToday
    );
  }

  return await postAiEndpoint<AiInsightsResult>('/api/ai-insights', stats);
}
