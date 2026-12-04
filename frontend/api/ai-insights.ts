import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleAiInsightsRequest } from './_lib/geminiService.js';

export default async function handler(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse
): Promise<void> {
  await handleAiInsightsRequest(req, res, process.env);
}
