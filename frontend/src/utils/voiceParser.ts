import { FEATURES } from '../config/appConfig';
import type { PaymentMode, TransactionType } from '../types/finance';
import { detectCategoryFromNote } from './categoryDetector';

export interface ParsedVoiceResult {
  amount: number | null;
  type: TransactionType;
  category: string;
  note: string;
  payment_mode: PaymentMode;
  matchedKeyword: string | null;
}

const NUMBER_WORDS: Record<string, number> = {
  zero: 0,
  shunya: 0,
  one: 1,
  ek: 1,
  two: 2,
  three: 3,
  teen: 3,
  four: 4,
  char: 4,
  chaar: 4,
  five: 5,
  paanch: 5,
  panch: 5,
  six: 6,
  chhe: 6,
  che: 6,
  seven: 7,
  saat: 7,
  eight: 8,
  aath: 8,
  nine: 9,
  nau: 9,
  ten: 10,
  das: 10,
  eleven: 11,
  gyarah: 11,
  twelve: 12,
  barah: 12,
  thirteen: 13,
  terah: 13,
  fourteen: 14,
  chaudah: 14,
  fifteen: 15,
  pandrah: 15,
  sixteen: 16,
  solah: 16,
  seventeen: 17,
  satrah: 17,
  eighteen: 18,
  atharah: 18,
  nineteen: 19,
  unnis: 19,
  twenty: 20,
  bees: 20,
  pachis: 25,
  pachees: 25,
  thirty: 30,
  tees: 30,
  forty: 40,
  chalis: 40,
  chaalis: 40,
  fifty: 50,
  pachas: 50,
  pachaas: 50,
  sixty: 60,
  saath: 60,
  seventy: 70,
  sattar: 70,
  eighty: 80,
  assi: 80,
  asee: 80,
  ninety: 90,
  nabbe: 90,
  dedh: 1.5,
  dhai: 2.5,
};

const MULTIPLIER_WORDS: Record<string, number> = {
  hundred: 100,
  sau: 100,
  so: 100,
  thousand: 1000,
  hazaar: 1000,
  hazar: 1000,
};

const FILLER_WORDS = new Set([
  'rupees', 'rupee', 'rupaye', 'rupay', 'rupaiya', 'rs', 'inr', 'paid', 'pay',
  'spent', 'spend', 'kharch', 'kharcha', 'kiye', 'kiya', 'diye', 'diya',
  'liya', 'liye', 'mein', 'me', 'mai', 'ka', 'ke', 'ki', 'ko', 'se', 'pe',
  'par', 'for', 'via', 'by', 'using', 'on', 'in', 'at', 'to', 'a', 'an', 'the',
  'and', 'cash', 'card', 'upi', 'gpay', 'phonepe', 'paytm', 'supermoney',
]);

function isContextualDoNumber(tokens: string[], idx: number): boolean {
  if (tokens[idx] !== 'do') return false;
  const next = tokens[idx + 1] ?? '';
  const prev = tokens[idx - 1] ?? '';
  if (Object.prototype.hasOwnProperty.call(MULTIPLIER_WORDS, next)) return true;
  if (prev === 'twenty' || prev === 'thirty' || prev === 'forty' || prev === 'fifty') return true;
  return false;
}

function extractSpokenNumber(tokens: string[]): {
  amount: number | null;
  consumedIndices: Set<number>;
} {
  const consumed = new Set<number>();

  // 1. Prefer explicit numeric tokens first (e.g. "80", "₹150", "1,200").
  for (let i = 0; i < tokens.length; i++) {
    const cleaned = tokens[i].replace(/[₹,]/g, '');
    if (/^\d+(?:\.\d{1,2})?$/.test(cleaned)) {
      const val = Number(cleaned);
      if (Number.isFinite(val) && val > 0 && val <= 10_000_000) {
        consumed.add(i);
        // Handle "2 sau" / "5 hundred" / "2 thousand" mixed spoken forms.
        const nextTok = tokens[i + 1] ?? '';
        if (Object.prototype.hasOwnProperty.call(MULTIPLIER_WORDS, nextTok)) {
          consumed.add(i + 1);
          return { amount: val * MULTIPLIER_WORDS[nextTok], consumedIndices: consumed };
        }
        return { amount: val, consumedIndices: consumed };
      }
    }
  }

  // 2. Fall back to spoken English / Hinglish number words.
  let bestSpanIndices: number[] = [];
  let bestAmount: number | null = null;

  let i = 0;
  while (i < tokens.length) {
    const tok = tokens[i];
    const isNumWord =
      Object.prototype.hasOwnProperty.call(NUMBER_WORDS, tok) ||
      Object.prototype.hasOwnProperty.call(MULTIPLIER_WORDS, tok) ||
      isContextualDoNumber(tokens, i);

    if (!isNumWord) {
      i += 1;
      continue;
    }

    let current = 0;
    let total = 0;
    const span: number[] = [];

    while (i < tokens.length) {
      const curTok = tokens[i];
      if (curTok === 'do' && isContextualDoNumber(tokens, i)) {
        current += 2;
        span.push(i);
        i += 1;
      } else if (Object.prototype.hasOwnProperty.call(NUMBER_WORDS, curTok)) {
        current += NUMBER_WORDS[curTok];
        span.push(i);
        i += 1;
      } else if (Object.prototype.hasOwnProperty.call(MULTIPLIER_WORDS, curTok)) {
        const mult = MULTIPLIER_WORDS[curTok];
        if (mult >= 1000) {
          total += (current === 0 ? 1 : current) * mult;
          current = 0;
        } else {
          current = (current === 0 ? 1 : current) * mult;
        }
        span.push(i);
        i += 1;
      } else {
        break;
      }
    }

    const combined = total + current;
    if (combined > 0 && combined <= 10_000_000) {
      bestAmount = combined;
      bestSpanIndices = span;
      break;
    }
  }

  for (const idx of bestSpanIndices) {
    consumed.add(idx);
  }
  return { amount: bestAmount, consumedIndices: consumed };
}

function capitalizeWords(text: string): string {
  if (!text) return '';
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function parseVoiceTranscript(transcript: string): ParsedVoiceResult {
  const cleaned = transcript
    .replace(/[₹]/g, ' ')
    .replace(/[^\w\s.,'-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) {
    return {
      amount: null,
      type: 'Expense',
      category: 'Mess & Food',
      note: '',
      payment_mode: 'UPI',
      matchedKeyword: null,
    };
  }

  const rawTokens = cleaned.split(' ');
  const lowerTokens = rawTokens.map((t) => t.toLowerCase().replace(/^[.,']+|[.,']+$/g, ''));

  const { amount, consumedIndices } = extractSpokenNumber(lowerTokens);

  let paymentMode: PaymentMode = 'UPI';
  if (lowerTokens.includes('cash')) {
    paymentMode = 'Cash';
  } else if (lowerTokens.includes('card') || lowerTokens.includes('credit') || lowerTokens.includes('debit')) {
    paymentMode = 'Card';
  }

  const noteTokens: string[] = [];
  for (let i = 0; i < rawTokens.length; i++) {
    if (consumedIndices.has(i)) continue;
    const low = lowerTokens[i];
    if (!low || FILLER_WORDS.has(low)) continue;
    noteTokens.push(rawTokens[i].replace(/^[.,']+|[.,']+$/g, ''));
  }

  const note = capitalizeWords(noteTokens.join(' ').trim()).slice(0, 200);
  const detected = detectCategoryFromNote(note || cleaned);

  const hasInvestCue = lowerTokens.some((t) =>
    t === 'sip' || t === 'invest' || t === 'invested' || t === 'investment' || t === 'mutual'
  );

  let type: TransactionType = detected?.type ?? (hasInvestCue ? 'Investment' : 'Expense');
  let category =
    detected?.category ?? (type === 'Investment' ? 'Investments' : 'Essentials & Misc');

  if (!FEATURES.INVESTMENTS) {
    type = 'Expense';
    if (category === 'Investments') {
      category = 'Essentials & Misc';
    }
  }

  return {
    amount,
    type,
    category,
    note: note || category,
    payment_mode: paymentMode,
    matchedKeyword: detected?.matchedKeyword ?? null,
  };
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  readonly results: {
    readonly length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  readonly error: string;
}

export interface SpeechRecognitionHandle {
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechCtor = new () => {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

function getSpeechRecognitionCtor(): SpeechCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechCtor;
    webkitSpeechRecognition?: SpeechCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export function isSpeechRecognitionSupported(): boolean {
  return getSpeechRecognitionCtor() !== null;
}

export function createSpeechRecognizer(callbacks: {
  onTranscript: (text: string, isFinal: boolean) => void;
  onError: (message: string) => void;
  onEnd: () => void;
}): SpeechRecognitionHandle | null {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) return null;

  const recognition = new Ctor();
  recognition.lang = 'en-IN';
  recognition.interimResults = true;
  recognition.continuous = false;
  recognition.maxAlternatives = 1;

  recognition.onresult = (event) => {
    let transcript = '';
    let isFinal = false;
    for (let i = 0; i < event.results.length; i++) {
      const result = event.results[i];
      if (result[0]) {
        transcript += `${result[0].transcript} `;
      }
      if (result.isFinal) {
        isFinal = true;
      }
    }
    callbacks.onTranscript(transcript.trim(), isFinal);
  };

  recognition.onerror = (event) => {
    if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
      callbacks.onError('Microphone permission denied.');
    } else if (event.error === 'no-speech') {
      callbacks.onError('No speech detected. Tap mic and try again.');
    } else if (event.error === 'aborted') {
      callbacks.onError('');
    } else {
      callbacks.onError('Voice capture failed. Please type or try again.');
    }
  };

  recognition.onend = () => {
    callbacks.onEnd();
  };

  return {
    start: () => recognition.start(),
    stop: () => recognition.stop(),
    abort: () => recognition.abort(),
  };
}
