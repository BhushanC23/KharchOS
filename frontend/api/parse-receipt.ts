import type { IncomingMessage, ServerResponse } from 'node:http';
import { guardApiRequest, MAX_PARSE_RECEIPT_BODY_BYTES } from './_lib/authGuard.js';
import { handleParseReceiptRequest } from './_lib/geminiService.js';

export default async function handler(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse
): Promise<void> {
  if (!guardApiRequest(req, res, process.env, MAX_PARSE_RECEIPT_BODY_BYTES)) {
    return;
  }
  await handleParseReceiptRequest(req, res, process.env, MAX_PARSE_RECEIPT_BODY_BYTES);
}
