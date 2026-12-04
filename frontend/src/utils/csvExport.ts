import type { TransactionRecord } from '../types/finance';

const FORMULA_TRIGGER_REGEX = /^[\s]*[=+\-@\t\r]/;

const CSV_HEADERS = [
  'Txn_ID',
  'Date',
  'Time',
  'Month_Key',
  'Type',
  'Category',
  'Amount',
  'Note',
  'Payment_Mode',
  'Created_At',
  'Split_Total',
  'Split_With',
  'Split_Owed',
  'Split_Status',
] as const;

export function sanitizeCsvCell(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined) {
    return '';
  }
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? String(raw) : '0';
  }
  let text = String(raw);
  // Neutralize spreadsheet formula triggers before RFC-4180 CSV quoting.
  if (text.length > 0 && FORMULA_TRIGGER_REGEX.test(text)) {
    text = "'" + text;
  }
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function buildTransactionsCsv(transactions: TransactionRecord[]): string {
  const lines: string[] = [CSV_HEADERS.join(',')];

  for (const txn of transactions) {
    const row = [
      sanitizeCsvCell(txn.txn_id),
      sanitizeCsvCell(txn.date),
      sanitizeCsvCell(txn.time),
      sanitizeCsvCell(txn.month_key),
      sanitizeCsvCell(txn.type),
      sanitizeCsvCell(txn.category),
      sanitizeCsvCell(txn.amount),
      sanitizeCsvCell(txn.note),
      sanitizeCsvCell(txn.payment_mode),
      sanitizeCsvCell(txn.created_at),
      sanitizeCsvCell(txn.split_total ?? ''),
      sanitizeCsvCell(txn.split_with ?? ''),
      sanitizeCsvCell(txn.split_owed ?? 0),
      sanitizeCsvCell(txn.split_status ?? ''),
    ];
    lines.push(row.join(','));
  }

  return `${lines.join('\r\n')}\r\n`;
}

export function downloadMonthCsv(transactions: TransactionRecord[], monthKey: string): void {
  const csvContent = buildTransactionsCsv(transactions);
  // Prepend UTF-8 BOM so Excel/Google Sheets open ₹/Unicode notes cleanly.
  const blob = new Blob(['\uFEFF', csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `KharchOS_${monthKey}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
