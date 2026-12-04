import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleParseReceiptRequest } from './_lib/geminiService.js';

export default async function handler(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse
): Promise<void> {
  await handleParseReceiptRequest(req, res, process.env);
}
