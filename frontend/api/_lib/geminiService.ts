import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  buildGeminiGenerateEndpoint,
  buildGeminiRequestBody,
  extractJsonFromGeminiEnvelope,
  finalizeAiInsightsOutput,
  finalizeParsedExpenseOutput,
  GEMINI_TIMEOUT_MS,
  prepareAiInsightsPrompt,
  prepareParseExpensePromptAndParts,
  type AiServiceResult,
  type ParsedReceiptData,
  type SpendingInsightItem,
  type SpendingInsightsData,
} from '../../src/shared/geminiShared.js';
import {
  MAX_AI_INSIGHTS_BODY_BYTES,
  MAX_PARSE_RECEIPT_BODY_BYTES,
  type ServerEnvMap,
} from './authGuard.js';

export type {
  AiServiceResult as ServiceResult,
  ParsedReceiptData,
  ServerEnvMap,
  SpendingInsightItem,
  SpendingInsightsData,
};

async function callGeminiJson(
  parts: Array<Record<string, unknown>>,
  systemInstruction: string,
  temperature: number,
  env: ServerEnvMap
): Promise<AiServiceResult<unknown>> {
  const apiKey = (env.GEMINI_API_KEY ?? '').trim();
  if (!apiKey) {
    return {
      ok: false,
      code: 503,
      error: 'GEMINI_API_KEY not configured on server',
    };
  }

  const endpoint = buildGeminiGenerateEndpoint(env.GEMINI_MODEL);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      signal: controller.signal,
      body: buildGeminiRequestBody(parts, systemInstruction, temperature),
    });

    const rawBody = await res.text();
    return extractJsonFromGeminiEnvelope(rawBody, res.status, res.ok);
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return {
        ok: false,
        code: 504,
        error: 'Gemini request timed out.',
      };
    }
    return {
      ok: false,
      code: 502,
      error: err instanceof Error ? err.message : 'Failed to reach Gemini API.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function parseExpenseInput(
  input: unknown,
  env: ServerEnvMap = process.env
): Promise<AiServiceResult<ParsedReceiptData>> {
  const prep = prepareParseExpensePromptAndParts(input);
  if (!prep.ok) {
    return prep;
  }

  const aiRes = await callGeminiJson(prep.data.parts, prep.data.systemInstruction, 0.1, env);
  if (!aiRes.ok) {
    return aiRes;
  }

  return finalizeParsedExpenseOutput(aiRes.data, prep.data.fallbackDate, prep.data.fallbackTime);
}

export async function generateSpendingInsights(
  input: unknown,
  env: ServerEnvMap = process.env
): Promise<AiServiceResult<SpendingInsightsData>> {
  const prep = prepareAiInsightsPrompt(input);
  if (!prep.ok) {
    return prep;
  }

  const aiRes = await callGeminiJson(prep.data.parts, prep.data.systemInstruction, 0.3, env);
  if (!aiRes.ok) {
    return aiRes;
  }

  return finalizeAiInsightsOutput(aiRes.data, prep.data.totalSpent, prep.data.safeToSpendToday);
}

function sendJson(res: ServerResponse, statusCode: number, payload: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

async function readJsonRequestBody(
  req: IncomingMessage & { body?: unknown },
  maxBodyBytes: number
): Promise<AiServiceResult<unknown>> {
  const rawContentLen = req.headers?.['content-length'];
  const declaredBytes = typeof rawContentLen === 'string' ? Number(rawContentLen) : NaN;
  if (Number.isFinite(declaredBytes) && declaredBytes > maxBodyBytes) {
    return { ok: false, code: 413, error: 'Request payload too large.' };
  }

  if (req.body !== undefined) {
    if (typeof req.body === 'string') {
      if (Buffer.byteLength(req.body, 'utf8') > maxBodyBytes) {
        return { ok: false, code: 413, error: 'Request payload too large.' };
      }
      try {
        return { ok: true, data: JSON.parse(req.body) as unknown };
      } catch {
        return { ok: false, code: 400, error: 'Invalid JSON request body.' };
      }
    }
    const serialized = JSON.stringify(req.body);
    if (serialized && Buffer.byteLength(serialized, 'utf8') > maxBodyBytes) {
      return { ok: false, code: 413, error: 'Request payload too large.' };
    }
    return { ok: true, data: req.body };
  }

  return await new Promise<AiServiceResult<unknown>>((resolve) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    req.on('data', (chunk: Buffer) => {
      if (settled) return;
      totalBytes += chunk.length;
      if (totalBytes > maxBodyBytes) {
        settled = true;
        resolve({ ok: false, code: 413, error: 'Request payload too large.' });
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      const text = Buffer.concat(chunks).toString('utf8').trim();
      if (!text) {
        resolve({ ok: false, code: 400, error: 'Empty request body.' });
        return;
      }
      try {
        resolve({ ok: true, data: JSON.parse(text) as unknown });
      } catch {
        resolve({ ok: false, code: 400, error: 'Invalid JSON request body.' });
      }
    });

    req.on('error', () => {
      if (settled) return;
      settled = true;
      resolve({ ok: false, code: 400, error: 'Failed to read request body.' });
    });
  });
}

export async function handleParseReceiptRequest(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse,
  env: ServerEnvMap = process.env,
  maxBodyBytes = MAX_PARSE_RECEIPT_BODY_BYTES
): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, code: 405, error: 'Method Not Allowed. Use POST.' });
    return;
  }

  const bodyRes = await readJsonRequestBody(req, maxBodyBytes);
  if (!bodyRes.ok) {
    sendJson(res, bodyRes.code, bodyRes);
    return;
  }

  const result = await parseExpenseInput(bodyRes.data, env);
  sendJson(res, result.ok ? 200 : result.code, result);
}

export async function handleAiInsightsRequest(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse,
  env: ServerEnvMap = process.env,
  maxBodyBytes = MAX_AI_INSIGHTS_BODY_BYTES
): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, code: 405, error: 'Method Not Allowed. Use POST.' });
    return;
  }

  const bodyRes = await readJsonRequestBody(req, maxBodyBytes);
  if (!bodyRes.ok) {
    sendJson(res, bodyRes.code, bodyRes);
    return;
  }

  const result = await generateSpendingInsights(bodyRes.data, env);
  sendJson(res, result.ok ? 200 : result.code, result);
}
