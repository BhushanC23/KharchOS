import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

export type ServerEnvMap = Record<string, string | undefined>;

export const MAX_PARSE_RECEIPT_BODY_BYTES = 2_306_867; // 2.2 MB
export const MAX_AI_INSIGHTS_BODY_BYTES = 32_768; // 32 KB
export const RATE_LIMIT_MAX_REQUESTS = 25;
export const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000; // 10 minutes

export type AuthGuardCheckResult =
  | { ok: true; clientIp: string }
  | { ok: false; code: number; error: string };

const defaultRateLimitStore = new Map<string, number[]>();

export function extractClientIp(req: IncomingMessage): string {
  const xff = req.headers?.['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  if (Array.isArray(xff) && xff[0]?.trim()) {
    return xff[0].split(',')[0].trim();
  }

  const realIp = req.headers?.['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim()) {
    return realIp.trim();
  }

  return req.socket?.remoteAddress || 'unknown';
}

function readHeaderSecret(req: IncomingMessage): string {
  const raw = req.headers?.['x-kharchos-secret'];
  if (typeof raw === 'string') return raw.trim();
  if (Array.isArray(raw) && typeof raw[0] === 'string') return raw[0].trim();
  return '';
}

function constantTimeSha256Equal(a: string, b: string): boolean {
  const digestA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const digestB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

export function verifyApiAuthAndRateLimit(
  req: IncomingMessage,
  env: ServerEnvMap = process.env,
  store: Map<string, number[]> = defaultRateLimitStore,
  nowMs = Date.now()
): AuthGuardCheckResult {
  const expectedSecret = (env.APP_API_SECRET ?? '').trim();
  if (!expectedSecret) {
    return {
      ok: false,
      code: 503,
      error: 'APP_API_SECRET not configured on server',
    };
  }

  const providedSecret = readHeaderSecret(req);
  if (!providedSecret || !constantTimeSha256Equal(providedSecret, expectedSecret)) {
    return {
      ok: false,
      code: 401,
      error: 'Unauthorized',
    };
  }

  const clientIp = extractClientIp(req);
  const cutoff = nowMs - RATE_LIMIT_WINDOW_MS;
  const recent = (store.get(clientIp) ?? []).filter((ts) => ts > cutoff);

  if (recent.length >= RATE_LIMIT_MAX_REQUESTS) {
    store.set(clientIp, recent);
    return {
      ok: false,
      code: 429,
      error: 'Too Many Requests. Please wait a few minutes before retrying AI calls.',
    };
  }

  recent.push(nowMs);
  store.set(clientIp, recent);

  // Prevent unbounded growth across long-lived dev/preview instances.
  if (store.size > 500) {
    for (const [ip, hits] of store.entries()) {
      if (hits.every((ts) => ts <= cutoff)) {
        store.delete(ip);
      }
    }
  }

  return { ok: true, clientIp };
}

function writeGuardErrorJson(res: ServerResponse, code: number, error: string): void {
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify({ ok: false, code, error }));
}

export function guardApiRequest(
  req: IncomingMessage,
  res: ServerResponse,
  env: ServerEnvMap = process.env,
  maxBodyBytes?: number,
  store: Map<string, number[]> = defaultRateLimitStore
): boolean {
  if (req.method !== 'POST') {
    writeGuardErrorJson(res, 405, 'Method Not Allowed. Use POST.');
    return false;
  }

  const authCheck = verifyApiAuthAndRateLimit(req, env, store);
  if (!authCheck.ok) {
    writeGuardErrorJson(res, authCheck.code, authCheck.error);
    return false;
  }

  if (typeof maxBodyBytes === 'number') {
    const rawLen = req.headers?.['content-length'];
    const parsedLen = typeof rawLen === 'string' ? Number(rawLen) : NaN;
    if (Number.isFinite(parsedLen) && parsedLen > maxBodyBytes) {
      writeGuardErrorJson(res, 413, 'Request payload too large.');
      return false;
    }
  }

  return true;
}
