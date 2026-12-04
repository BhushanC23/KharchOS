import { FEATURES } from '../config/appConfig';
import type { PaymentMode, TransactionType } from '../types/finance';
import { parseReceiptViaApi } from '../services/aiClient';
import { detectCategoryFromNote } from './categoryDetector';

export interface ParsedSmsResult {
  amount: number | null;
  type: TransactionType;
  direction: 'debit' | 'credit';
  category: string;
  note: string;
  date: string | null;
  time: string | null;
  payment_mode: PaymentMode;
  merchant: string;
  confidence: number;
  source: 'local-sms' | 'ai-sms';
}

const CREDIT_CUE_REGEX =
  /\b(?:credited|received\s+from|money\s+received|payment\s+received|refunded|refund|cashback|salary\s+credited)\b/i;
const DEBIT_CUE_REGEX =
  /\b(?:debited|paid|sent|spent|withdrawn|payment\s+successful|purchased)\b/i;

function detectDirectionFromSms(text: string): 'debit' | 'credit' {
  const hasCredit = CREDIT_CUE_REGEX.test(text);
  const hasDebit = DEBIT_CUE_REGEX.test(text);
  if (hasCredit && !hasDebit) {
    return 'credit';
  }
  if (hasCredit && /\b(?:credited\s+(?:to|with)|refund|cashback|money\s+received)\b/i.test(text)) {
    return 'credit';
  }
  return 'debit';
}

const MONTHS_SHORT_MAP: Record<string, string> = {
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  aug: '08',
  sep: '09',
  oct: '10',
  nov: '11',
  dec: '12',
};

function normalizeTwoDigitYear(yy: string): string {
  const num = Number(yy);
  return num >= 70 ? `19${yy}` : `20${yy}`;
}

function extractDateFromSms(text: string): string | null {
  const iso = /\b(20\d{2})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/.exec(text);
  if (iso) return iso[0];

  const dmyNum = /\b(0?[1-9]|[12]\d|3[01])[-/](0?[1-9]|1[0-2])[-/](20\d{2}|\d{2})\b/.exec(text);
  if (dmyNum) {
    const day = dmyNum[1].padStart(2, '0');
    const mon = dmyNum[2].padStart(2, '0');
    const yr = dmyNum[3].length === 2 ? normalizeTwoDigitYear(dmyNum[3]) : dmyNum[3];
    return `${yr}-${mon}-${day}`;
  }

  const dmyAlpha = /\b(0?[1-9]|[12]\d|3[01])[-\s]?(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[-\s]?(20\d{2}|\d{2})\b/i.exec(text);
  if (dmyAlpha) {
    const day = dmyAlpha[1].padStart(2, '0');
    const mon = MONTHS_SHORT_MAP[dmyAlpha[2].toLowerCase()];
    const yr = dmyAlpha[3].length === 2 ? normalizeTwoDigitYear(dmyAlpha[3]) : dmyAlpha[3];
    if (mon) return `${yr}-${mon}-${day}`;
  }

  return null;
}

function extractTimeFromSms(text: string): string | null {
  const m = /\b([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?\s*(am|pm)?\b/i.exec(text);
  if (!m) return null;
  let hh = Number(m[1]);
  const mm = m[2];
  const ss = m[3] ?? '00';
  const ampm = m[4]?.toLowerCase();
  if (ampm === 'pm' && hh < 12) hh += 12;
  if (ampm === 'am' && hh === 12) hh = 0;
  return `${String(hh).padStart(2, '0')}:${mm}:${ss}`;
}

function cleanMerchantName(raw: string): string {
  let cleaned = raw
    .replace(/\b(?:on|via|using|through|ref|utr|avl|bal|balance|from|dated|if not|not you|upi)\b.*$/i, '')
    .trim();

  // Turn VPA like "swiggy@icici" or "annapurna.mess@okaxis" into readable name.
  if (cleaned.includes('@')) {
    cleaned = cleaned.split('@')[0].replace(/[._-]+/g, ' ').trim();
  }

  cleaned = cleaned.replace(/[.,;:/\-*]+$/g, '').replace(/\s+/g, ' ').trim();
  if (!cleaned || /^\d+$/.test(cleaned)) return '';

  return cleaned
    .split(' ')
    .map((w) => (w.length > 0 ? w.charAt(0).toUpperCase() + w.slice(1) : ''))
    .join(' ')
    .slice(0, 60);
}

export function parseSmsLocally(rawText: string): ParsedSmsResult {
  const normalized = rawText.replace(/\s+/g, ' ').trim();
  if (!normalized) {
    return {
      amount: null,
      type: 'Expense',
      direction: 'debit',
      category: 'Essentials & Misc',
      note: '',
      date: null,
      time: null,
      payment_mode: 'UPI',
      merchant: '',
      confidence: 0,
      source: 'local-sms',
    };
  }

  const direction = detectDirectionFromSms(normalized);

  let amount: number | null = null;
  const amtMatch =
    /(?:Rs\.?|INR|₹)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i.exec(normalized) ??
    /(?:debited|credited|received|refund(?:ed)?|paid|sent|spent)\s+(?:by|of|for|rs\.?|inr|₹)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i.exec(normalized);

  if (amtMatch) {
    const val = Number(amtMatch[1].replace(/,/g, ''));
    if (Number.isFinite(val) && val > 0 && val <= 10_000_000) {
      amount = Math.round(val * 100) / 100;
    }
  }

  const lower = normalized.toLowerCase();
  let paymentMode: PaymentMode = 'UPI';
  if (
    (lower.includes('credit card') || lower.includes('debit card') || /\bcard\b/.test(lower)) &&
    !lower.includes('upi') &&
    !lower.includes('vpa')
  ) {
    paymentMode = 'Card';
  } else if (lower.includes('cash')) {
    paymentMode = 'Cash';
  }

  let merchant = '';
  const merchantMatch =
    /(?:to\s+VPA|transfer\s+to|paid\s+to|sent\s+to|received\s+from|\bto\b|\bat\b|\btowards\b|Info:\s*)\s*([A-Za-z0-9@._&\-\s]{2,55})/i.exec(
      normalized
    );
  if (merchantMatch) {
    merchant = cleanMerchantName(merchantMatch[1]);
  }

  const date = extractDateFromSms(normalized);
  const time = extractTimeFromSms(normalized);
  const detected = detectCategoryFromNote(`${merchant} ${normalized}`);

  let type: TransactionType = detected?.type ?? 'Expense';
  let category =
    detected?.category ?? (type === 'Investment' ? 'Investments' : 'Essentials & Misc');

  if (!FEATURES.INVESTMENTS) {
    type = 'Expense';
    if (category === 'Investments') {
      category = 'Essentials & Misc';
    }
  }

  const note = merchant ? `${merchant} (${paymentMode})` : category;

  let confidence = 0.1;
  if (amount !== null && merchant && detected) {
    confidence = 0.9;
  } else if (amount !== null && merchant) {
    confidence = 0.75;
  } else if (amount !== null) {
    confidence = 0.45;
  }

  return {
    amount,
    type,
    direction,
    category,
    note,
    date,
    time,
    payment_mode: paymentMode,
    merchant,
    confidence,
    source: 'local-sms',
  };
}

export async function parseSmsWithFallback(
  rawText: string,
  currentISTDate: string,
  currentISTTime: string
): Promise<{ ok: true; data: ParsedSmsResult } | { ok: false; error: string }> {
  const local = parseSmsLocally(rawText);
  if (local.confidence >= 0.7 && local.amount !== null) {
    return { ok: true, data: local };
  }

  const isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
  if (!isOnline) {
    if (local.amount !== null) {
      return { ok: true, data: local };
    }
    return { ok: false, error: 'Could not extract amount offline. Check pasted SMS text.' };
  }

  const aiRes = await parseReceiptViaApi({
    rawText,
    currentISTDate,
    currentISTTime,
  });

  if (aiRes.ok) {
    const type: TransactionType = !FEATURES.INVESTMENTS ? 'Expense' : aiRes.data.type;
    const category =
      !FEATURES.INVESTMENTS && aiRes.data.category === 'Investments'
        ? 'Essentials & Misc'
        : aiRes.data.category;
    return {
      ok: true,
      data: {
        amount: aiRes.data.amount,
        type,
        direction: aiRes.data.direction ?? local.direction,
        category,
        note: aiRes.data.note,
        date: aiRes.data.date,
        time: aiRes.data.time,
        payment_mode: aiRes.data.payment_mode,
        merchant: aiRes.data.merchant,
        confidence: aiRes.data.confidence,
        source: 'ai-sms',
      },
    };
  }

  if (local.amount !== null) {
    return { ok: true, data: local };
  }
  return { ok: false, error: aiRes.error };
}
