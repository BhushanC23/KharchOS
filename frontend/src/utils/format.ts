import { CURRENCY_SYMBOL, USER_NAME } from '../config/appConfig';

const inrWholeFormatter = new Intl.NumberFormat('en-IN', {
  maximumFractionDigits: 0,
});

const inrDecimalFormatter = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatCurrency(value: number, { showSign = false }: { showSign?: boolean } = {}): string {
  const safeVal = Number.isFinite(value) ? value : 0;
  const absVal = Math.abs(safeVal);
  const isWhole = Math.abs(absVal - Math.round(absVal)) < 0.005;
  const formatted = isWhole
    ? inrWholeFormatter.format(Math.round(absVal))
    : inrDecimalFormatter.format(absVal);

  const prefix = safeVal < 0 ? '-' : showSign && safeVal > 0 ? '+' : '';
  return `${prefix}${CURRENCY_SYMBOL}${formatted}`;
}

export function getCurrentMonthSubtitle(date = new Date()): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function getCurrentISTMonth(date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  return `${year}-${month}`;
}

export function getUserInitial(name = USER_NAME): string {
  const trimmed = name.trim();
  return trimmed.length > 0 ? trimmed.charAt(0).toUpperCase() : 'U';
}
