import type { IncomingMessage, ServerResponse } from 'node:http';
import { guardApiRequest, MAX_AI_INSIGHTS_BODY_BYTES } from './_lib/authGuard.js';
import { handleAiInsightsRequest } from './_lib/geminiService.js';

export default async function handler(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse
): Promise<void> {
  if (!guardApiRequest(req, res, process.env, MAX_AI_INSIGHTS_BODY_BYTES)) {
    return;
  }
  await handleAiInsightsRequest(req, res, process.env, MAX_AI_INSIGHTS_BODY_BYTES);
}
