import { STORAGE_KEYS } from '../config/appConfig';
import type {
  ApiErrorResponse,
  DashboardResponse,
  PingResponse,
  PostActionName,
} from '../types/finance';

export interface ApiCredentials {
  gasUrl: string;
  apiSecret: string;
}

export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: number; error: string };

const PING_TIMEOUT_MS = 10000;
const REQUEST_TIMEOUT_MS = 15000;

export function getApiCredentials(): ApiCredentials {
  let storedUrl = '';
  let storedSecret = '';

  try {
    storedUrl = localStorage.getItem(STORAGE_KEYS.GAS_URL) ?? '';
    storedSecret = localStorage.getItem(STORAGE_KEYS.API_SECRET) ?? '';
  } catch {
    // Fallback to env vars only
  }

  const envUrl = import.meta.env.VITE_GAS_URL ?? '';
  const envSecret = import.meta.env.VITE_API_SECRET ?? '';

  return {
    gasUrl: (storedUrl || envUrl).trim(),
    apiSecret: (storedSecret || envSecret).trim(),
  };
}

export function saveApiCredentials(gasUrl: string, apiSecret: string): ApiCredentials {
  const cleaned: ApiCredentials = {
    gasUrl: gasUrl.trim(),
    apiSecret: apiSecret.trim(),
  };
  localStorage.setItem(STORAGE_KEYS.GAS_URL, cleaned.gasUrl);
  localStorage.setItem(STORAGE_KEYS.API_SECRET, cleaned.apiSecret);
  return cleaned;
}

export function clearApiCredentials(): void {
  localStorage.removeItem(STORAGE_KEYS.GAS_URL);
  localStorage.removeItem(STORAGE_KEYS.API_SECRET);
}

export function validateGasUrl(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed) {
    return 'Apps Script Web App URL is required.';
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return 'URL must start with https:// (or http:// for local testing).';
    }
    return null;
  } catch {
    return 'Please enter a valid Web App URL.';
  }
}

async function fetchWithTimeout(
  input: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timerId = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, {
      ...init,
      signal: controller.signal,
      redirect: 'follow',
    });
  } finally {
    window.clearTimeout(timerId);
  }
}

async function parseGasJson<T extends { ok: boolean }>(
  res: Response
): Promise<ApiResult<T>> {
  const rawText = await res.text();
  if (!rawText) {
    return { ok: false, code: res.status || 500, error: 'Empty response from backend.' };
  }

  const trimmed = rawText.trim();
  if (trimmed.startsWith('<')) {
    return {
      ok: false,
      code: res.status || 403,
      error:
        'Received HTML instead of JSON. Ensure the Apps Script Web App is deployed with "Who has access: Anyone" and use the /exec URL.',
    };
  }

  let parsed: T | ApiErrorResponse;
  try {
    parsed = JSON.parse(trimmed) as T | ApiErrorResponse;
  } catch {
    return {
      ok: false,
      code: 500,
      error: 'Backend returned malformed JSON.',
    };
  }

  if (parsed && parsed.ok === true) {
    return { ok: true, data: parsed as T };
  }

  const errObj = parsed as Partial<ApiErrorResponse>;
  return {
    ok: false,
    code: typeof errObj.code === 'number' ? errObj.code : res.status || 500,
    error: typeof errObj.error === 'string' && errObj.error ? errObj.error : 'Request failed.',
  };
}

function mapNetworkError<T>(err: unknown, timeoutMs: number): ApiResult<T> {
  if (err instanceof DOMException && err.name === 'AbortError') {
    return {
      ok: false,
      code: 408,
      error: `Request timed out after ${Math.round(timeoutMs / 1000)}s.`,
    };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      code: 0,
      error: 'Device is offline.',
    };
  }
  return {
    ok: false,
    code: 0,
    error: err instanceof Error ? err.message : 'Network request failed.',
  };
}

export async function pingBackend(
  customUrl?: string,
  customSecret?: string
): Promise<ApiResult<PingResponse>> {
  const fallback = getApiCredentials();
  const gasUrl = (customUrl ?? fallback.gasUrl).trim();
  const apiSecret = (customSecret ?? fallback.apiSecret).trim();

  const urlError = validateGasUrl(gasUrl);
  if (urlError) {
    return { ok: false, code: 400, error: urlError };
  }
  if (!apiSecret) {
    return { ok: false, code: 400, error: 'API Secret is required.' };
  }

  try {
    const endpoint = new URL(gasUrl);
    endpoint.searchParams.set('action', 'ping');
    endpoint.searchParams.set('token', apiSecret);

    const res = await fetchWithTimeout(
      endpoint.toString(),
      { method: 'GET' },
      PING_TIMEOUT_MS
    );
    return await parseGasJson<PingResponse>(res);
  } catch (err) {
    return mapNetworkError<PingResponse>(err, PING_TIMEOUT_MS);
  }
}

export async function fetchDashboard(month?: string): Promise<ApiResult<DashboardResponse>> {
  const { gasUrl, apiSecret } = getApiCredentials();
  const urlError = validateGasUrl(gasUrl);
  if (urlError) {
    return { ok: false, code: 400, error: urlError };
  }
  if (!apiSecret) {
    return { ok: false, code: 401, error: 'API Secret is not configured.' };
  }

  try {
    const endpoint = new URL(gasUrl);
    endpoint.searchParams.set('action', 'dashboard');
    endpoint.searchParams.set('token', apiSecret);
    if (month) {
      endpoint.searchParams.set('month', month);
    }

    const res = await fetchWithTimeout(
      endpoint.toString(),
      { method: 'GET' },
      REQUEST_TIMEOUT_MS
    );
    return await parseGasJson<DashboardResponse>(res);
  } catch (err) {
    return mapNetworkError<DashboardResponse>(err, REQUEST_TIMEOUT_MS);
  }
}

export async function postAction<TResponse extends { ok: true } = { ok: true }>(
  action: PostActionName,
  payload: unknown,
  customCredentials?: Partial<ApiCredentials>
): Promise<ApiResult<TResponse>> {
  const stored = getApiCredentials();
  const gasUrl = (customCredentials?.gasUrl ?? stored.gasUrl).trim();
  const apiSecret = (customCredentials?.apiSecret ?? stored.apiSecret).trim();

  const urlError = validateGasUrl(gasUrl);
  if (urlError) {
    return { ok: false, code: 400, error: urlError };
  }
  if (!apiSecret) {
    return { ok: false, code: 401, error: 'API Secret is not configured.' };
  }

  try {
    const res = await fetchWithTimeout(
      gasUrl,
      {
        method: 'POST',
        headers: {
          // Required by Google Apps Script to bypass CORS OPTIONS preflight.
          'Content-Type': 'text/plain;charset=utf-8',
        },
        body: JSON.stringify({
          token: apiSecret,
          action,
          payload,
        }),
      },
      REQUEST_TIMEOUT_MS
    );
    return await parseGasJson<TResponse>(res);
  } catch (err) {
    return mapNetworkError<TResponse>(err, REQUEST_TIMEOUT_MS);
  }
}
