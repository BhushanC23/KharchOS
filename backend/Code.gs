/**
 * Personal Mobile-First Finance PWA — Phase 1 Cloud Excel Backend
 * Runtime: Google Apps Script (V8) + Google Sheets
 *
 * Public functions visible in the Apps Script Editor Run menu:
 *  - setupSheets()  : Idempotent schema & formula initializer (safe on re-run)
 *  - setApiSecret() : Generates & stores API_SECRET in Script Properties
 *  - doGet(e)       : Rejects GET calls (405) so secrets never travel in URLs
 *  - doPost(e)      : Authenticated POST router (ping, dashboard, add_txn, batch_sync,
 *                     update_txn, delete_txn, update_budget, set_monthly_budget)
 */

const IST_TIMEZONE = 'Asia/Kolkata';
const API_VERSION = '1.1.0';
const SCRIPT_PROPERTY_SECRET_KEY = 'API_SECRET';

const SHEET_NAMES = Object.freeze({
  TRANSACTIONS: 'Transactions',
  DAILY_BUNCH: 'Daily_Bunch',
  MONTHLY_SUMMARY: 'Monthly_Summary',
  BUDGET_CONFIG: 'Budget_Config',
  MONTHLY_BUDGETS: 'Monthly_Budgets',
});

const TRANSACTION_HEADERS = Object.freeze([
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
]);

const DAILY_BUNCH_HEADERS = Object.freeze([
  'Date',
  'Total Transactions',
  'Total Expense',
  'Total Investment',
]);

const MONTHLY_SUMMARY_HEADERS = Object.freeze([
  'Month_Key',
  'Type',
  'Category',
  'Transactions',
  'Total_Amount',
]);

const BUDGET_HEADERS = Object.freeze([
  'Key',
  'Monthly_Limit',
  'Type',
  'Active',
]);

const MONTHLY_BUDGETS_HEADERS = Object.freeze([
  'Month_Key',
  'Total_Amount',
  'Spend_Limit',
  'Savings_Target',
  'PG_Rent_Limit',
  'Mess_Food_Limit',
  'Daily_Travel_Limit',
  'Essentials_Misc_Limit',
  'Updated_At',
]);

const MONTHLY_BUDGET_EXPENSE_KEYS = Object.freeze([
  'PG & Rent',
  'Mess & Food',
  'Daily & Travel',
  'Essentials & Misc',
]);

const DEFAULT_BUDGET_ROWS = Object.freeze([
  ['Monthly_Salary', 20000, 'Income', true],
  ['Savings_Target', 5000, 'Investment', true],
  ['PG & Rent', 8500, 'Expense', true],
  ['Mess & Food', 4000, 'Expense', true],
  ['Daily & Travel', 1500, 'Expense', true],
  ['Essentials & Misc', 1000, 'Expense', true],
  ['Investments', 5000, 'Investment', true],
]);

const BASE_ALLOWED_CATEGORIES = Object.freeze([
  'PG & Rent',
  'Mess & Food',
  'Daily & Travel',
  'Essentials & Misc',
  'Investments',
]);

const SPECIAL_BUDGET_KEYS = new Set(['Monthly_Salary', 'Savings_Target']);
const ALLOWED_TXN_TYPES = new Set(['Expense', 'Investment']);
const ALLOWED_SPLIT_STATUSES = new Set(['', 'Pending', 'Settled']);

const MAX_AMOUNT = 10000000;
const MAX_NOTE_LENGTH = 200;
const MAX_CATEGORY_LENGTH = 80;
const MAX_PAYMENT_MODE_LENGTH = 50;
const MAX_SPLIT_WITH_LENGTH = 100;
const MAX_BATCH_SIZE = 50;
const LOCK_TIMEOUT_MS = 10000;

const FORMULA_INJECTION_REGEX = /^[=+\-@\t\r]/;
const TXN_ID_REGEX = /^[A-Za-z0-9_][A-Za-z0-9._:-]{0,127}$/;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/;
const MONTH_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * One-time helper to configure API_SECRET in Script Properties without
 * hardcoding any secret in source code.
 *
 * Usage from Apps Script Editor:
 *   1) Select `setApiSecret` in the function dropdown and click Run to
 *      auto-generate a cryptographically random 64-char hex token and print
 *      it once in the Execution Log.
 *   2) Or configure your own custom secret directly in:
 *      Project Settings -> Script Properties -> API_SECRET.
 *
 * @param {string=} customSecret Optional secret (>= 16 chars) when invoked programmatically.
 * @return {string} The configured secret token.
 */
function setApiSecret(customSecret) {
  let token;
  if (typeof customSecret === 'string' && customSecret.trim().length > 0) {
    token = customSecret.trim();
    if (token.length < 16) {
      throw new Error('API_SECRET must be at least 16 characters long.');
    }
  } else {
    // Two UUIDv4 values stripped of hyphens yield 64 URL-safe hex chars (256-bit random).
    token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  }

  PropertiesService.getScriptProperties().setProperty(SCRIPT_PROPERTY_SECRET_KEY, token);
  Logger.log('API_SECRET has been saved to Script Properties.');
  Logger.log('Copy this token now (it will not be stored in Code.gs): ' + token);
  return token;
}

/**
 * Idempotent setup function. Creates missing sheets, applies headers,
 * formats columns, installs QUERY summary formulas, and seeds default
 * Budget_Config rows ONLY when Budget_Config has no data rows.
 * Safe to re-run without wiping existing Transactions or Budget_Config data.
 */
function setupSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    throw new Error('No active spreadsheet found. Bind this script to a Google Sheet.');
  }

  setupTransactionsSheet_(ss);
  setupBudgetConfigSheet_(ss);
  setupMonthlyBudgetsSheet_(ss);
  setupDailyBunchSheet_(ss);
  setupMonthlySummarySheet_(ss);

  SpreadsheetApp.flush();

  const existingSecret = PropertiesService.getScriptProperties().getProperty(SCRIPT_PROPERTY_SECRET_KEY);
  if (!existingSecret) {
    Logger.log('Setup complete. Next step: run setApiSecret() or add API_SECRET in Project Settings -> Script Properties.');
  } else {
    Logger.log('Setup complete. All 5 tabs verified and API_SECRET is already configured.');
  }
}

/**
 * Reject all GET requests with HTTP 405 semantics so API_SECRET never leaks into URL query logs.
 */
function doGet(_e) {
  return jsonResponse_({
    ok: false,
    code: 405,
    error: 'Use POST with JSON body for all authenticated KharchOS actions.',
  });
}

/**
 * Handle POST requests:
 * - Read actions (no ScriptLock): ping, dashboard
 * - Write actions (ScriptLock): add_txn, batch_sync, update_txn, delete_txn, update_budget, set_monthly_budget
 * Accepts `Content-Type: text/plain;charset=utf-8` with JSON body `{ token, action, payload }`.
 */
function doPost(e) {
  let body;
  try {
    const raw = e && e.postData && typeof e.postData.contents === 'string'
      ? e.postData.contents
      : '';
    if (!raw.trim()) {
      return jsonResponse_({ ok: false, code: 400, error: 'Empty request body' });
    }
    body = JSON.parse(raw);
  } catch (_parseErr) {
    return jsonResponse_({ ok: false, code: 400, error: 'Invalid JSON request body' });
  }

  if (!isPlainObject_(body)) {
    return jsonResponse_({ ok: false, code: 400, error: 'Request body must be a JSON object' });
  }

  if (!isAuthorized_(body.token)) {
    return jsonResponse_({ ok: false, code: 401, error: 'Unauthorized' });
  }

  const action = typeof body.action === 'string' ? body.action.trim() : '';
  const payload = body.payload;

  // Read-only actions do not acquire LockService.
  if (action === 'ping') {
    try {
      return handlePing_();
    } catch (err) {
      return jsonResponse_({
        ok: false,
        code: 500,
        error: err && err.message ? err.message : 'Internal server error',
      });
    }
  }

  if (action === 'dashboard') {
    try {
      const requestedMonth =
        isPlainObject_(payload) && payload.month !== undefined ? payload.month : body.month;
      return handleDashboard_(requestedMonth);
    } catch (err) {
      return jsonResponse_({
        ok: false,
        code: 500,
        error: err && err.message ? err.message : 'Internal server error',
      });
    }
  }

  const lock = LockService.getScriptLock();
  let lockAcquired = false;

  try {
    lockAcquired = lock.tryLock(LOCK_TIMEOUT_MS);
    if (!lockAcquired) {
      return jsonResponse_({
        ok: false,
        code: 503,
        error: 'Server busy acquiring write lock. Please retry.',
      });
    }

    let result;
    switch (action) {
      case 'add_txn':
        result = handleAddTxn_(payload);
        break;
      case 'batch_sync':
        result = handleBatchSync_(payload);
        break;
      case 'update_txn':
        result = handleUpdateTxn_(payload);
        break;
      case 'delete_txn':
        result = handleDeleteTxn_(payload);
        break;
      case 'update_budget':
        result = handleUpdateBudget_(payload);
        break;
      case 'set_monthly_budget':
        result = handleSetMonthlyBudget_(payload);
        break;
      default:
        return jsonResponse_({
          ok: false,
          code: 400,
          error:
            'Unknown action. Supported POST actions: ping, dashboard, add_txn, batch_sync, update_txn, delete_txn, update_budget, set_monthly_budget.',
        });
    }

    SpreadsheetApp.flush();
    return jsonResponse_(result);
  } catch (err) {
    return jsonResponse_({
      ok: false,
      code: 500,
      error: err && err.message ? err.message : 'Internal server error',
    });
  } finally {
    if (lockAcquired) {
      lock.releaseLock();
    }
  }
}

/* ============================================================================
 * Setup Helpers
 * ============================================================================ */

function getOrCreateSheet_(ss, name) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  return sheet;
}

function styleHeaderFormatOnly_(sheet, colCount) {
  const range = sheet.getRange(1, 1, 1, colCount);
  range.setFontWeight('bold');
  range.setBackground('#1E293B');
  range.setFontColor('#F8FAFC');
  sheet.setFrozenRows(1);
}

function styleHeaderRow_(sheet, headers) {
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  styleHeaderFormatOnly_(sheet, headers.length);
}

function setupTransactionsSheet_(ss) {
  const sheet = getOrCreateSheet_(ss, SHEET_NAMES.TRANSACTIONS);
  styleHeaderRow_(sheet, TRANSACTION_HEADERS);

  const dataRowCount = Math.max(sheet.getMaxRows() - 1, 1);
  // Plain text columns prevent Google Sheets from coercing ISO dates/times into serial numbers.
  sheet.getRange(2, 1, dataRowCount, 1).setNumberFormat('@');  // Txn_ID
  sheet.getRange(2, 2, dataRowCount, 1).setNumberFormat('@');  // Date (yyyy-mm-dd)
  sheet.getRange(2, 3, dataRowCount, 1).setNumberFormat('@');  // Time (HH:mm:ss)
  sheet.getRange(2, 4, dataRowCount, 1).setNumberFormat('@');  // Month_Key (yyyy-mm)
  sheet.getRange(2, 7, dataRowCount, 1).setNumberFormat('₹#,##0'); // Amount
  sheet.getRange(2, 10, dataRowCount, 1).setNumberFormat('@'); // Created_At
  sheet.getRange(2, 11, dataRowCount, 1).setNumberFormat('₹#,##0'); // Split_Total
  sheet.getRange(2, 13, dataRowCount, 1).setNumberFormat('₹#,##0'); // Split_Owed
  sheet.getRange(2, 14, dataRowCount, 1).setNumberFormat('@'); // Split_Status
}

function setupBudgetConfigSheet_(ss) {
  const sheet = getOrCreateSheet_(ss, SHEET_NAMES.BUDGET_CONFIG);
  styleHeaderRow_(sheet, BUDGET_HEADERS);

  const dataRowCount = Math.max(sheet.getMaxRows() - 1, 1);
  sheet.getRange(2, 1, dataRowCount, 1).setNumberFormat('@');
  sheet.getRange(2, 2, dataRowCount, 1).setNumberFormat('₹#,##0');

  if (sheet.getLastRow() <= 1) {
    const seedRows = DEFAULT_BUDGET_ROWS.map((row) => row.slice());
    sheet.getRange(2, 1, seedRows.length, BUDGET_HEADERS.length).setValues(seedRows);
  }
}

function setupMonthlyBudgetsSheet_(ss) {
  const sheet = getOrCreateSheet_(ss, SHEET_NAMES.MONTHLY_BUDGETS);
  styleHeaderRow_(sheet, MONTHLY_BUDGETS_HEADERS);

  const dataRowCount = Math.max(sheet.getMaxRows() - 1, 1);
  sheet.getRange(2, 1, dataRowCount, 1).setNumberFormat('@'); // Month_Key
  sheet.getRange(2, 2, dataRowCount, 7).setNumberFormat('₹#,##0'); // Numeric limits
  sheet.getRange(2, 9, dataRowCount, 1).setNumberFormat('@'); // Updated_At
  return sheet;
}

function setupDailyBunchSheet_(ss) {
  const sheet = getOrCreateSheet_(ss, SHEET_NAMES.DAILY_BUNCH);
  sheet.getRange(1, 1, sheet.getMaxRows(), DAILY_BUNCH_HEADERS.length).clearContent();
  // Format Row 1 only without writing static values into B1:D1 so A1's array formula can spill cleanly.
  styleHeaderFormatOnly_(sheet, DAILY_BUNCH_HEADERS.length);

  // Columns come from Transactions!A2:J wrapped in TO_TEXT/N so mixed manual edits never break QUERY types.
  const formula =
    '=IFERROR(QUERY({' +
    'ARRAYFORMULA(TO_TEXT(Transactions!B2:B)), ' +
    'ARRAYFORMULA(TO_TEXT(Transactions!A2:A)), ' +
    'ARRAYFORMULA(IF(Transactions!E2:E="Expense", N(Transactions!G2:G), 0)), ' +
    'ARRAYFORMULA(IF(Transactions!E2:E="Investment", N(Transactions!G2:G), 0))' +
    '}, "SELECT Col1, COUNT(Col2), SUM(Col3), SUM(Col4) ' +
    'WHERE Col1 <> \'\' GROUP BY Col1 ORDER BY Col1 DESC ' +
    'LABEL Col1 \'Date\', COUNT(Col2) \'Total Transactions\', SUM(Col3) \'Total Expense\', SUM(Col4) \'Total Investment\'", 0), ' +
    '{"Date", "Total Transactions", "Total Expense", "Total Investment"; "No transactions recorded yet.", "", "", ""})';

  sheet.getRange('A1').setFormula(formula);

  const dataRowCount = Math.max(sheet.getMaxRows() - 1, 1);
  sheet.getRange(2, 1, dataRowCount, 1).setNumberFormat('@');
  sheet.getRange(2, 2, dataRowCount, 1).setNumberFormat('#,##0');
  sheet.getRange(2, 3, dataRowCount, 2).setNumberFormat('₹#,##0');
}

function setupMonthlySummarySheet_(ss) {
  const sheet = getOrCreateSheet_(ss, SHEET_NAMES.MONTHLY_SUMMARY);
  sheet.getRange(1, 1, sheet.getMaxRows(), MONTHLY_SUMMARY_HEADERS.length).clearContent();
  // Format Row 1 only without writing static values into B1:E1 so A1's array formula can spill cleanly.
  styleHeaderFormatOnly_(sheet, MONTHLY_SUMMARY_HEADERS.length);

  const formula =
    '=IFERROR(QUERY({' +
    'ARRAYFORMULA(TO_TEXT(Transactions!D2:D)), ' +
    'ARRAYFORMULA(TO_TEXT(Transactions!E2:E)), ' +
    'ARRAYFORMULA(TO_TEXT(Transactions!F2:F)), ' +
    'ARRAYFORMULA(TO_TEXT(Transactions!A2:A)), ' +
    'ARRAYFORMULA(N(Transactions!G2:G))' +
    '}, "SELECT Col1, Col2, Col3, COUNT(Col4), SUM(Col5) ' +
    'WHERE Col1 <> \'\' GROUP BY Col1, Col2, Col3 ' +
    'ORDER BY Col1 DESC, Col2 ASC, SUM(Col5) DESC ' +
    'LABEL Col1 \'Month_Key\', Col2 \'Type\', Col3 \'Category\', COUNT(Col4) \'Transactions\', SUM(Col5) \'Total_Amount\'", 0), ' +
    '{"Month_Key", "Type", "Category", "Transactions", "Total_Amount"; "No transactions recorded yet.", "", "", "", ""})';

  sheet.getRange('A1').setFormula(formula);

  const dataRowCount = Math.max(sheet.getMaxRows() - 1, 1);
  sheet.getRange(2, 1, dataRowCount, 1).setNumberFormat('@');
  sheet.getRange(2, 4, dataRowCount, 1).setNumberFormat('#,##0');
  sheet.getRange(2, 5, dataRowCount, 1).setNumberFormat('₹#,##0');
}

/* ============================================================================
 * Auth & Response Helpers
 * ============================================================================ */

function isAuthorized_(providedToken) {
  const expectedSecret = PropertiesService.getScriptProperties().getProperty(SCRIPT_PROPERTY_SECRET_KEY);
  if (!expectedSecret || typeof providedToken !== 'string' || !providedToken) {
    return false;
  }
  return safeCompare_(providedToken, expectedSecret);
}

function safeCompare_(a, b) {
  const lenA = a.length;
  const lenB = b.length;
  const maxLen = Math.max(lenA, lenB);
  let diff = lenA ^ lenB;
  for (let i = 0; i < maxLen; i++) {
    const codeA = i < lenA ? a.charCodeAt(i) : 0;
    const codeB = i < lenB ? b.charCodeAt(i) : 0;
    diff |= codeA ^ codeB;
  }
  return diff === 0;
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function isPlainObject_(val) {
  return val !== null && typeof val === 'object' && !Array.isArray(val);
}

/* ============================================================================
 * Read Handlers (POST action="ping" | "dashboard", no ScriptLock)
 * ============================================================================ */

function handlePing_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const now = new Date();
  return jsonResponse_({
    ok: true,
    serverTimeIST: Utilities.formatDate(now, IST_TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX"),
    sheetName: ss ? ss.getName() : '',
    version: API_VERSION,
  });
}

function handleDashboard_(requestedMonth) {
  const ss = getRequiredSpreadsheet_();
  const txnSheet = getRequiredSheet_(ss, SHEET_NAMES.TRANSACTIONS);
  const budgetSheet = getRequiredSheet_(ss, SHEET_NAMES.BUDGET_CONFIG);
  const monthlyBudgetsSheet = ss.getSheetByName(SHEET_NAMES.MONTHLY_BUDGETS);

  const now = new Date();
  const todayIST = Utilities.formatDate(now, IST_TIMEZONE, 'yyyy-MM-dd');
  const currentMonthIST = todayIST.slice(0, 7);

  let month = currentMonthIST;
  if (typeof requestedMonth === 'string' && requestedMonth.trim().length > 0) {
    const trimmedMonth = requestedMonth.trim();
    if (!MONTH_REGEX.test(trimmedMonth)) {
      return jsonResponse_({
        ok: false,
        code: 400,
        error: 'Invalid month format. Expected YYYY-MM.',
      });
    }
    month = trimmedMonth;
  }

  const budgetData = readBudgetConfig_(budgetSheet);
  const monthBudgetRecord = readMonthlyBudgetForMonth_(monthlyBudgetsSheet, month);
  const budgetConfigured = monthBudgetRecord.is_configured;
  const monthTotalAmount = budgetConfigured ? monthBudgetRecord.total_amount : 0;
  const monthSpendLimit = budgetConfigured ? monthBudgetRecord.spend_limit : 0;
  const monthSavingsTarget = budgetConfigured ? monthBudgetRecord.savings_target : 0;
  const effectiveCategories = buildMonthlyCategoryConfigs_(
    budgetData.categories,
    monthBudgetRecord
  );

  const allTxns = readAllTransactions_(txnSheet);

  // Build 7-day rolling window in IST across month boundaries.
  const last7DateList = buildLast7DatesIST_(todayIST);
  const last7Map = {};
  for (let i = 0; i < last7DateList.length; i++) {
    last7Map[last7DateList[i]] = {
      date: last7DateList[i],
      totalExpense: 0,
      totalInvestment: 0,
    };
  }

  const monthTransactions = [];
  const categorySpentMap = {};
  const bunchMap = {};

  let totalSpent = 0;
  let totalInvested = 0;
  let todaySpent = 0;
  let pendingRecoveriesTotal = 0;

  for (let i = 0; i < allTxns.length; i++) {
    const txn = allTxns[i];

    if (txn.split_status === 'Pending' && txn.split_owed > 0) {
      pendingRecoveriesTotal = roundMoney_(pendingRecoveriesTotal + txn.split_owed);
    }

    // 7-day window applies regardless of selected month (uses all loaded rows).
    if (Object.prototype.hasOwnProperty.call(last7Map, txn.date)) {
      if (txn.type === 'Expense') {
        last7Map[txn.date].totalExpense = roundMoney_(last7Map[txn.date].totalExpense + txn.amount);
      } else if (txn.type === 'Investment') {
        last7Map[txn.date].totalInvestment = roundMoney_(last7Map[txn.date].totalInvestment + txn.amount);
      }
    }

    if (txn.month_key !== month) {
      continue;
    }

    monthTransactions.push(txn);

    if (txn.type === 'Expense') {
      totalSpent = roundMoney_(totalSpent + txn.amount);
      categorySpentMap[txn.category] = roundMoney_((categorySpentMap[txn.category] || 0) + txn.amount);
      if (txn.date === todayIST) {
        todaySpent = roundMoney_(todaySpent + txn.amount);
      }
    } else if (txn.type === 'Investment') {
      totalInvested = roundMoney_(totalInvested + txn.amount);
    }

    if (!Object.prototype.hasOwnProperty.call(bunchMap, txn.date)) {
      bunchMap[txn.date] = {
        date: txn.date,
        totalExpense: 0,
        totalInvestment: 0,
        count: 0,
        items: [],
      };
    }
    const bunch = bunchMap[txn.date];
    bunch.count += 1;
    if (txn.type === 'Expense') {
      bunch.totalExpense = roundMoney_(bunch.totalExpense + txn.amount);
    } else if (txn.type === 'Investment') {
      bunch.totalInvestment = roundMoney_(bunch.totalInvestment + txn.amount);
    }
    bunch.items.push(txn);
  }

  // Sort flat transactions and bunch items newest-first.
  monthTransactions.sort(compareTxnsNewestFirst_);

  const dailyBunches = Object.keys(bunchMap)
    .sort((a, b) => b.localeCompare(a))
    .map((dateKey) => {
      const b = bunchMap[dateKey];
      b.items.sort(compareTxnsNewestFirst_);
      return b;
    });

  const last7Days = last7DateList.map((d) => last7Map[d]);

  const daysRemainingInMonth = computeDaysRemainingInMonth_(month, todayIST);
  const remainingBalance = budgetConfigured ? roundMoney_(monthTotalAmount - totalSpent) : 0;
  const spendableLeft = budgetConfigured ? roundMoney_(monthSpendLimit - totalSpent) : 0;
  const safeToSpendToday =
    budgetConfigured && daysRemainingInMonth > 0
      ? Math.max(0, Math.floor(spendableLeft / daysRemainingInMonth))
      : 0;

  const categoryBreakdown = buildCategoryBreakdown_(effectiveCategories, categorySpentMap);

  return jsonResponse_({
    ok: true,
    month: month,
    budgetConfigured: budgetConfigured,
    monthlyBudget: monthBudgetRecord,
    budget: {
      budgetConfigured: budgetConfigured,
      totalAmount: monthTotalAmount,
      spendLimit: monthSpendLimit,
      monthlySalary: monthTotalAmount,
      savingsTarget: monthSavingsTarget,
      categories: effectiveCategories,
    },
    summary: {
      totalSpent: totalSpent,
      totalInvested: totalInvested,
      remainingBalance: remainingBalance,
      todaySpent: todaySpent,
      safeToSpendToday: safeToSpendToday,
      daysRemainingInMonth: daysRemainingInMonth,
    },
    categoryBreakdown: categoryBreakdown,
    last7Days: last7Days,
    dailyBunches: dailyBunches,
    transactions: monthTransactions,
    pendingRecoveriesTotal: pendingRecoveriesTotal,
    sheetUrl: ss.getUrl(),
  });
}

/* ============================================================================
 * Write Handlers (doPost — caller holds ScriptLock)
 * ============================================================================ */

function handleAddTxn_(payload) {
  if (!isPlainObject_(payload)) {
    return { ok: false, code: 400, error: 'payload must be a JSON object' };
  }

  const ss = getRequiredSpreadsheet_();
  const txnSheet = getRequiredSheet_(ss, SHEET_NAMES.TRANSACTIONS);
  const budgetSheet = getRequiredSheet_(ss, SHEET_NAMES.BUDGET_CONFIG);
  const allowedCategories = getAllowedCategories_(budgetSheet);

  const validation = validateAndBuildNewTxn_(payload, allowedCategories);
  if (!validation.ok) {
    return { ok: false, code: 400, error: validation.error };
  }

  const txn = validation.txn;
  const existingIds = readExistingTxnIds_(txnSheet);
  if (existingIds.has(txn.txn_id)) {
    return { ok: true, duplicate: true, txn_id: txn.txn_id };
  }

  const rowNumber = Math.max(txnSheet.getLastRow() + 1, 2);
  writeTransactionRows_(txnSheet, rowNumber, [txnToRow_(txn)]);

  return {
    ok: true,
    txn_id: txn.txn_id,
    rowNumber: rowNumber,
  };
}

function handleBatchSync_(payload) {
  if (!isPlainObject_(payload) || !Array.isArray(payload.transactions)) {
    return { ok: false, code: 400, error: 'payload.transactions must be an array' };
  }

  if (payload.transactions.length > MAX_BATCH_SIZE) {
    return {
      ok: false,
      code: 400,
      error: 'batch_sync accepts at most ' + MAX_BATCH_SIZE + ' transactions per request',
    };
  }

  if (payload.transactions.length === 0) {
    return {
      ok: true,
      insertedIds: [],
      skippedDuplicateIds: [],
      failed: [],
    };
  }

  const ss = getRequiredSpreadsheet_();
  const txnSheet = getRequiredSheet_(ss, SHEET_NAMES.TRANSACTIONS);
  const budgetSheet = getRequiredSheet_(ss, SHEET_NAMES.BUDGET_CONFIG);
  const allowedCategories = getAllowedCategories_(budgetSheet);
  const existingIds = readExistingTxnIds_(txnSheet);
  const seenInBatch = new Set();

  const insertedIds = [];
  const skippedDuplicateIds = [];
  const failed = [];
  const rowsToInsert = [];

  for (let i = 0; i < payload.transactions.length; i++) {
    const rawItem = payload.transactions[i];
    const validation = validateAndBuildNewTxn_(rawItem, allowedCategories);
    if (!validation.ok) {
      const rawId = isPlainObject_(rawItem) && typeof rawItem.txn_id === 'string'
        ? rawItem.txn_id.trim()
        : null;
      failed.push({
        index: i,
        txn_id: rawId,
        error: validation.error,
      });
      continue;
    }

    const txn = validation.txn;
    if (existingIds.has(txn.txn_id) || seenInBatch.has(txn.txn_id)) {
      skippedDuplicateIds.push(txn.txn_id);
      continue;
    }

    seenInBatch.add(txn.txn_id);
    insertedIds.push(txn.txn_id);
    rowsToInsert.push(txnToRow_(txn));
  }

  if (rowsToInsert.length > 0) {
    const startRow = Math.max(txnSheet.getLastRow() + 1, 2);
    writeTransactionRows_(txnSheet, startRow, rowsToInsert);
  }

  return {
    ok: true,
    insertedIds: insertedIds,
    skippedDuplicateIds: skippedDuplicateIds,
    failed: failed,
  };
}

function handleUpdateTxn_(payload) {
  if (!isPlainObject_(payload)) {
    return { ok: false, code: 400, error: 'payload must be a JSON object' };
  }

  const idCheck = validateTxnId_(payload.txn_id);
  if (!idCheck.ok) {
    return { ok: false, code: 400, error: idCheck.error };
  }
  const txnId = idCheck.value;

  const updatableFields = [
    'date',
    'time',
    'month_key',
    'type',
    'category',
    'amount',
    'note',
    'payment_mode',
    'split_total',
    'split_with',
    'split_status',
  ];
  const hasAnyUpdate = updatableFields.some((field) =>
    Object.prototype.hasOwnProperty.call(payload, field)
  );
  if (!hasAnyUpdate) {
    return { ok: false, code: 400, error: 'No updatable fields provided' };
  }

  const ss = getRequiredSpreadsheet_();
  const txnSheet = getRequiredSheet_(ss, SHEET_NAMES.TRANSACTIONS);
  const budgetSheet = getRequiredSheet_(ss, SHEET_NAMES.BUDGET_CONFIG);
  const allowedCategories = getAllowedCategories_(budgetSheet);

  const lastRow = txnSheet.getLastRow();
  if (lastRow < 2) {
    return { ok: false, code: 404, error: 'Transaction not found', txn_id: txnId };
  }

  const values = txnSheet.getRange(2, 1, lastRow - 1, TRANSACTION_HEADERS.length).getValues();
  let matchIndex = -1;
  for (let i = 0; i < values.length; i++) {
    if (String(values[i][0]).trim() === txnId) {
      matchIndex = i;
      break;
    }
  }

  if (matchIndex === -1) {
    return { ok: false, code: 404, error: 'Transaction not found', txn_id: txnId };
  }

  const existingRow = values[matchIndex];
  const existingTxn = rowToTxn_(existingRow);

  const hasSplitTotal = Object.prototype.hasOwnProperty.call(payload, 'split_total');
  const hasSplitWith = Object.prototype.hasOwnProperty.call(payload, 'split_with');
  const hasSplitStatus = Object.prototype.hasOwnProperty.call(payload, 'split_status');
  const clearingSplit =
    hasSplitTotal && (payload.split_total === null || payload.split_total === '');

  const merged = {
    txn_id: txnId,
    date: Object.prototype.hasOwnProperty.call(payload, 'date') ? payload.date : existingTxn.date,
    time: Object.prototype.hasOwnProperty.call(payload, 'time') ? payload.time : existingTxn.time,
    type: Object.prototype.hasOwnProperty.call(payload, 'type') ? payload.type : existingTxn.type,
    category: Object.prototype.hasOwnProperty.call(payload, 'category') ? payload.category : existingTxn.category,
    amount: Object.prototype.hasOwnProperty.call(payload, 'amount') ? payload.amount : existingTxn.amount,
    // Validate note/payment_mode/split_with only when supplied; existing values are re-protected below.
    note: Object.prototype.hasOwnProperty.call(payload, 'note') ? payload.note : '',
    payment_mode: Object.prototype.hasOwnProperty.call(payload, 'payment_mode') ? payload.payment_mode : '',
    split_total: clearingSplit ? null : (hasSplitTotal ? payload.split_total : existingTxn.split_total),
    split_with: clearingSplit ? '' : (hasSplitWith ? payload.split_with : ''),
    split_status: clearingSplit ? '' : (hasSplitStatus ? payload.split_status : existingTxn.split_status),
  };

  // Validate core fields through the shared validator.
  const validated = validateAndBuildNewTxn_(merged, allowedCategories);
  if (!validated.ok) {
    return { ok: false, code: 400, error: validated.error };
  }

  const updatedTxn = validated.txn;
  // Preserve original Created_At on updates.
  updatedTxn.created_at = existingTxn.created_at || updatedTxn.created_at;

  // Preserve unmodified note/payment_mode/split_with and ensure leading formula triggers remain escaped.
  if (!Object.prototype.hasOwnProperty.call(payload, 'note')) {
    updatedTxn.note = protectFormulaCell_(existingTxn.note);
  }
  if (!Object.prototype.hasOwnProperty.call(payload, 'payment_mode')) {
    updatedTxn.payment_mode = protectFormulaCell_(existingTxn.payment_mode);
  }
  if (!clearingSplit && !hasSplitWith && updatedTxn.split_total !== null) {
    updatedTxn.split_with = protectFormulaCell_(existingTxn.split_with);
  }

  // Handle explicit month_key override vs automatic sync from date.
  if (Object.prototype.hasOwnProperty.call(payload, 'month_key')) {
    if (typeof payload.month_key !== 'string' || !MONTH_REGEX.test(payload.month_key.trim())) {
      return { ok: false, code: 400, error: 'Invalid month_key format. Expected YYYY-MM.' };
    }
    updatedTxn.month_key = payload.month_key.trim();
  } else if (!Object.prototype.hasOwnProperty.call(payload, 'date')) {
    updatedTxn.month_key = existingTxn.month_key || updatedTxn.date.slice(0, 7);
  }

  const targetRowNumber = matchIndex + 2;
  writeTransactionRows_(txnSheet, targetRowNumber, [txnToRow_(updatedTxn)]);

  return { ok: true, txn_id: txnId };
}

function handleDeleteTxn_(payload) {
  if (!isPlainObject_(payload)) {
    return { ok: false, code: 400, error: 'payload must be a JSON object' };
  }

  const idCheck = validateTxnId_(payload.txn_id);
  if (!idCheck.ok) {
    return { ok: false, code: 400, error: idCheck.error };
  }
  const txnId = idCheck.value;

  const ss = getRequiredSpreadsheet_();
  const txnSheet = getRequiredSheet_(ss, SHEET_NAMES.TRANSACTIONS);
  const lastRow = txnSheet.getLastRow();
  if (lastRow < 2) {
    return { ok: false, code: 404, error: 'Transaction not found', txn_id: txnId };
  }

  const idValues = txnSheet.getRange(2, 1, lastRow - 1, 1).getValues();
  let rowNumber = -1;
  for (let i = 0; i < idValues.length; i++) {
    if (String(idValues[i][0]).trim() === txnId) {
      rowNumber = i + 2;
      break;
    }
  }

  if (rowNumber === -1) {
    return { ok: false, code: 404, error: 'Transaction not found', txn_id: txnId };
  }

  // Ensure row 2 always remains in the sheet grid so open-ended A2:J formulas never break.
  if (txnSheet.getMaxRows() <= 2) {
    txnSheet.insertRowAfter(txnSheet.getMaxRows());
  }

  txnSheet.deleteRow(rowNumber);
  return { ok: true, txn_id: txnId };
}

function handleUpdateBudget_(payload) {
  if (!isPlainObject_(payload)) {
    return { ok: false, code: 400, error: 'payload must be a JSON object' };
  }

  const normalizedUpdates = normalizeBudgetUpdates_(payload);
  if (!normalizedUpdates.ok) {
    return { ok: false, code: 400, error: normalizedUpdates.error };
  }

  const ss = getRequiredSpreadsheet_();
  const budgetSheet = getRequiredSheet_(ss, SHEET_NAMES.BUDGET_CONFIG);
  const lastRow = budgetSheet.getLastRow();
  if (lastRow < 2) {
    return { ok: false, code: 404, error: 'Budget_Config has no rows. Run setupSheets() first.' };
  }

  const range = budgetSheet.getRange(2, 1, lastRow - 1, BUDGET_HEADERS.length);
  const rows = range.getValues();

  const rowIndexByKey = {};
  for (let i = 0; i < rows.length; i++) {
    const key = String(rows[i][0] || '').trim();
    if (key) {
      rowIndexByKey[key] = i;
    }
  }

  const missingKeys = [];
  const updates = normalizedUpdates.updates;
  for (let i = 0; i < updates.length; i++) {
    if (!Object.prototype.hasOwnProperty.call(rowIndexByKey, updates[i].key)) {
      missingKeys.push(updates[i].key);
    }
  }

  if (missingKeys.length > 0) {
    return {
      ok: false,
      code: 404,
      error: 'Unknown Budget_Config key(s): ' + missingKeys.join(', '),
    };
  }

  for (let i = 0; i < updates.length; i++) {
    const idx = rowIndexByKey[updates[i].key];
    rows[idx][1] = updates[i].monthlyLimit;
    if (typeof updates[i].active === 'boolean') {
      rows[idx][3] = updates[i].active;
    }
  }

  range.setValues(rows);
  budgetSheet.getRange(2, 2, rows.length, 1).setNumberFormat('₹#,##0');

  const updatedBudget = readBudgetConfig_(budgetSheet);
  return {
    ok: true,
    budget: updatedBudget.allRows,
    summaryBudget: {
      monthlySalary: updatedBudget.monthlySalary,
      savingsTarget: updatedBudget.savingsTarget,
      categories: updatedBudget.categories,
    },
  };
}

function handleSetMonthlyBudget_(payload) {
  if (!isPlainObject_(payload)) {
    return { ok: false, code: 400, error: 'payload must be a JSON object' };
  }

  if (typeof payload.month_key !== 'string' || !MONTH_REGEX.test(payload.month_key.trim())) {
    return { ok: false, code: 400, error: 'Invalid month_key format. Expected YYYY-MM.' };
  }
  const monthKey = payload.month_key.trim();

  if (typeof payload.is_configured !== 'boolean') {
    return { ok: false, code: 400, error: 'is_configured must be a boolean' };
  }

  const ss = getRequiredSpreadsheet_();
  let monthlySheet = ss.getSheetByName(SHEET_NAMES.MONTHLY_BUDGETS);
  if (!monthlySheet) {
    monthlySheet = setupMonthlyBudgetsSheet_(ss);
  }

  const existingRowNumber = findMonthlyBudgetRowNumber_(monthlySheet, monthKey);

  // Reset / clear matching Month_Key row without touching Transactions.
  if (payload.is_configured === false) {
    if (existingRowNumber !== -1) {
      if (monthlySheet.getMaxRows() <= 2) {
        monthlySheet.insertRowAfter(monthlySheet.getMaxRows());
      }
      monthlySheet.deleteRow(existingRowNumber);
    }
    return {
      ok: true,
      month_key: monthKey,
      budgetConfigured: false,
      budget: createEmptyMonthlyBudget_(monthKey),
    };
  }

  const totalCheck = validateBudgetNumber_(payload.total_amount, 'total_amount');
  if (!totalCheck.ok) {
    return { ok: false, code: 400, error: totalCheck.error };
  }
  if (totalCheck.value <= 0) {
    return { ok: false, code: 400, error: 'total_amount must be > 0 when is_configured is true' };
  }

  const spendCheck = validateBudgetNumber_(payload.spend_limit, 'spend_limit');
  if (!spendCheck.ok) {
    return { ok: false, code: 400, error: spendCheck.error };
  }
  if (spendCheck.value > totalCheck.value) {
    return { ok: false, code: 400, error: 'spend_limit cannot exceed total_amount' };
  }

  let savingsTarget = roundMoney_(totalCheck.value - spendCheck.value);
  if (payload.savings_target !== undefined) {
    const savingsCheck = validateBudgetNumber_(payload.savings_target, 'savings_target');
    if (!savingsCheck.ok) {
      return { ok: false, code: 400, error: savingsCheck.error };
    }
    if (savingsCheck.value > totalCheck.value) {
      return { ok: false, code: 400, error: 'savings_target cannot exceed total_amount' };
    }
    savingsTarget = savingsCheck.value;
  }

  const rawCategories = payload.categories;
  if (rawCategories !== undefined && !isPlainObject_(rawCategories)) {
    return { ok: false, code: 400, error: 'categories must be an object when provided' };
  }

  const cleanCategories = {};
  for (let i = 0; i < MONTHLY_BUDGET_EXPENSE_KEYS.length; i++) {
    const catKey = MONTHLY_BUDGET_EXPENSE_KEYS[i];
    const rawCatVal =
      rawCategories && Object.prototype.hasOwnProperty.call(rawCategories, catKey)
        ? rawCategories[catKey]
        : 0;
    const catCheck = validateBudgetNumber_(rawCatVal, 'categories["' + catKey + '"]');
    if (!catCheck.ok) {
      return { ok: false, code: 400, error: catCheck.error };
    }
    cleanCategories[catKey] = catCheck.value;
  }

  const updatedAtIST = Utilities.formatDate(
    new Date(),
    IST_TIMEZONE,
    "yyyy-MM-dd'T'HH:mm:ssXXX"
  );

  const rowValues = [
    monthKey,
    totalCheck.value,
    spendCheck.value,
    savingsTarget,
    cleanCategories['PG & Rent'],
    cleanCategories['Mess & Food'],
    cleanCategories['Daily & Travel'],
    cleanCategories['Essentials & Misc'],
    updatedAtIST,
  ];

  const targetRow =
    existingRowNumber !== -1
      ? existingRowNumber
      : Math.max(monthlySheet.getLastRow() + 1, 2);

  monthlySheet
    .getRange(targetRow, 1, 1, MONTHLY_BUDGETS_HEADERS.length)
    .setValues([rowValues]);
  monthlySheet.getRange(targetRow, 1, 1, 1).setNumberFormat('@');
  monthlySheet.getRange(targetRow, 2, 1, 7).setNumberFormat('₹#,##0');
  monthlySheet.getRange(targetRow, 9, 1, 1).setNumberFormat('@');

  return {
    ok: true,
    month_key: monthKey,
    budgetConfigured: true,
    budget: {
      month_key: monthKey,
      is_configured: true,
      total_amount: totalCheck.value,
      spend_limit: spendCheck.value,
      savings_target: savingsTarget,
      categories: cleanCategories,
      updated_at: updatedAtIST,
    },
  };
}

/* ============================================================================
 * Validation, Sanitization & Sheet I/O Helpers
 * ============================================================================ */

function protectFormulaCell_(text) {
  const str = text === undefined || text === null ? '' : String(text);
  if (str.length > 0 && FORMULA_INJECTION_REGEX.test(str)) {
    return "'" + str;
  }
  return str;
}

function sanitizeString_(value, maxLength, fieldName) {
  if (value === undefined || value === null) {
    return { ok: true, value: '' };
  }
  if (typeof value !== 'string') {
    return { ok: false, error: fieldName + ' must be a string' };
  }

  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    return {
      ok: false,
      error: fieldName + ' exceeds maximum length of ' + maxLength + ' characters',
    };
  }

  return { ok: true, value: protectFormulaCell_(trimmed) };
}

function validateTxnId_(rawId) {
  if (typeof rawId !== 'string') {
    return { ok: false, error: 'txn_id is required and must be a string' };
  }
  const trimmed = rawId.trim();
  if (!TXN_ID_REGEX.test(trimmed)) {
    return {
      ok: false,
      error: 'txn_id must be 1-128 safe characters (alphanumeric start; may include . _ : -)',
    };
  }
  return { ok: true, value: trimmed };
}

function validateDate_(rawDate, defaultDateIST) {
  if (rawDate === undefined || rawDate === null || rawDate === '') {
    return { ok: true, value: defaultDateIST };
  }
  if (typeof rawDate !== 'string') {
    return { ok: false, error: 'date must be a YYYY-MM-DD string' };
  }
  const trimmed = rawDate.trim();
  if (!DATE_REGEX.test(trimmed)) {
    return { ok: false, error: 'Invalid date format. Expected YYYY-MM-DD.' };
  }
  const parts = trimmed.split('-').map(Number);
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  if (
    dt.getUTCFullYear() !== parts[0] ||
    dt.getUTCMonth() !== parts[1] - 1 ||
    dt.getUTCDate() !== parts[2]
  ) {
    return { ok: false, error: 'Invalid calendar date: ' + trimmed };
  }
  return { ok: true, value: trimmed };
}

function validateTime_(rawTime, defaultTimeIST) {
  if (rawTime === undefined || rawTime === null || rawTime === '') {
    return { ok: true, value: defaultTimeIST };
  }
  if (typeof rawTime !== 'string') {
    return { ok: false, error: 'time must be a HH:MM:SS string' };
  }
  const trimmed = rawTime.trim();
  if (!TIME_REGEX.test(trimmed)) {
    return { ok: false, error: 'Invalid time format. Expected HH:MM:SS.' };
  }
  return { ok: true, value: trimmed };
}

function validateAndBuildNewTxn_(raw, allowedCategories) {
  if (!isPlainObject_(raw)) {
    return { ok: false, error: 'Transaction payload must be an object' };
  }

  const idCheck = validateTxnId_(raw.txn_id);
  if (!idCheck.ok) {
    return { ok: false, error: idCheck.error };
  }

  if (typeof raw.amount !== 'number' || !Number.isFinite(raw.amount)) {
    return { ok: false, error: 'amount must be a finite number' };
  }
  if (raw.amount <= 0 || raw.amount > MAX_AMOUNT) {
    return {
      ok: false,
      error: 'amount must be > 0 and <= ' + MAX_AMOUNT,
    };
  }
  const amount = roundMoney_(raw.amount);

  if (typeof raw.type !== 'string' || !ALLOWED_TXN_TYPES.has(raw.type.trim())) {
    return { ok: false, error: 'type must be strictly "Expense" or "Investment"' };
  }
  const type = raw.type.trim();

  if (typeof raw.category !== 'string' || !raw.category.trim()) {
    return { ok: false, error: 'category is required and must be a non-empty string' };
  }
  const catTrimmed = raw.category.trim();
  if (catTrimmed.length > MAX_CATEGORY_LENGTH) {
    return { ok: false, error: 'category exceeds maximum length of ' + MAX_CATEGORY_LENGTH };
  }
  if (!allowedCategories.has(catTrimmed)) {
    return {
      ok: false,
      error: 'Invalid category "' + catTrimmed + '". Must be a default or active Budget_Config category.',
    };
  }
  const catSanitized = sanitizeString_(catTrimmed, MAX_CATEGORY_LENGTH, 'category');
  if (!catSanitized.ok) {
    return { ok: false, error: catSanitized.error };
  }

  const now = new Date();
  const defaultDateIST = Utilities.formatDate(now, IST_TIMEZONE, 'yyyy-MM-dd');
  const defaultTimeIST = Utilities.formatDate(now, IST_TIMEZONE, 'HH:mm:ss');
  const createdAtIST = Utilities.formatDate(now, IST_TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX");

  const dateCheck = validateDate_(raw.date, defaultDateIST);
  if (!dateCheck.ok) {
    return { ok: false, error: dateCheck.error };
  }

  const timeCheck = validateTime_(raw.time, defaultTimeIST);
  if (!timeCheck.ok) {
    return { ok: false, error: timeCheck.error };
  }

  const noteCheck = sanitizeString_(raw.note, MAX_NOTE_LENGTH, 'note');
  if (!noteCheck.ok) {
    return { ok: false, error: noteCheck.error };
  }

  const paymentCheck = sanitizeString_(raw.payment_mode, MAX_PAYMENT_MODE_LENGTH, 'payment_mode');
  if (!paymentCheck.ok) {
    return { ok: false, error: paymentCheck.error };
  }

  // Validate optional bill-split fields (K:N).
  const hasSplitTotal =
    raw.split_total !== undefined && raw.split_total !== null && raw.split_total !== '';
  let splitTotal = null;
  let splitWith = '';
  let splitOwed = 0;
  let splitStatus = '';

  let rawSplitStatus = '';
  if (raw.split_status !== undefined && raw.split_status !== null) {
    if (typeof raw.split_status !== 'string') {
      return { ok: false, error: 'split_status must be a string' };
    }
    rawSplitStatus = raw.split_status.trim();
    if (!ALLOWED_SPLIT_STATUSES.has(rawSplitStatus)) {
      return { ok: false, error: 'split_status must be "", "Pending", or "Settled"' };
    }
  }

  if (hasSplitTotal) {
    if (typeof raw.split_total !== 'number' || !Number.isFinite(raw.split_total)) {
      return { ok: false, error: 'split_total must be a finite number' };
    }
    if (raw.split_total < amount || raw.split_total > MAX_AMOUNT) {
      return {
        ok: false,
        error: 'split_total must be >= amount and <= ' + MAX_AMOUNT,
      };
    }
    splitTotal = roundMoney_(raw.split_total);
    splitOwed = roundMoney_(splitTotal - amount);

    const splitWithCheck = sanitizeString_(raw.split_with, MAX_SPLIT_WITH_LENGTH, 'split_with');
    if (!splitWithCheck.ok) {
      return { ok: false, error: splitWithCheck.error };
    }
    splitWith = splitWithCheck.value;
    splitStatus = rawSplitStatus || (splitOwed > 0 ? 'Pending' : 'Settled');
  } else if (rawSplitStatus !== '') {
    return { ok: false, error: 'split_total is required when split_status is set' };
  }

  return {
    ok: true,
    txn: {
      txn_id: idCheck.value,
      date: dateCheck.value,
      time: timeCheck.value,
      month_key: dateCheck.value.slice(0, 7),
      type: type,
      category: catSanitized.value,
      amount: amount,
      note: noteCheck.value,
      payment_mode: paymentCheck.value,
      created_at: createdAtIST,
      split_total: splitTotal,
      split_with: splitWith,
      split_owed: splitOwed,
      split_status: splitStatus,
    },
  };
}

function normalizeBudgetUpdates_(payload) {
  const updates = [];

  if (Array.isArray(payload.updates)) {
    for (let i = 0; i < payload.updates.length; i++) {
      const item = payload.updates[i];
      if (!isPlainObject_(item) || typeof item.key !== 'string' || !item.key.trim()) {
        return { ok: false, error: 'Each item in payload.updates must include a non-empty string key' };
      }
      const rawLimit = Object.prototype.hasOwnProperty.call(item, 'monthly_limit')
        ? item.monthly_limit
        : item.monthlyLimit;
      if (typeof rawLimit !== 'number' || !Number.isFinite(rawLimit) || rawLimit < 0 || rawLimit > MAX_AMOUNT) {
        return {
          ok: false,
          error: 'monthlyLimit for "' + item.key.trim() + '" must be a finite number between 0 and ' + MAX_AMOUNT,
        };
      }
      if (Object.prototype.hasOwnProperty.call(item, 'active') && typeof item.active !== 'boolean') {
        return { ok: false, error: 'active for "' + item.key.trim() + '" must be a boolean' };
      }
      updates.push({
        key: item.key.trim(),
        monthlyLimit: roundMoney_(rawLimit),
        active: typeof item.active === 'boolean' ? item.active : undefined,
      });
    }
  } else if (isPlainObject_(payload.limits)) {
    const keys = Object.keys(payload.limits);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i].trim();
      const rawLimit = payload.limits[keys[i]];
      if (!key) {
        return { ok: false, error: 'Budget key cannot be empty' };
      }
      if (typeof rawLimit !== 'number' || !Number.isFinite(rawLimit) || rawLimit < 0 || rawLimit > MAX_AMOUNT) {
        return {
          ok: false,
          error: 'Limit for "' + key + '" must be a finite number between 0 and ' + MAX_AMOUNT,
        };
      }
      updates.push({
        key: key,
        monthlyLimit: roundMoney_(rawLimit),
        active: undefined,
      });
    }
  } else {
    return {
      ok: false,
      error: 'payload must contain either updates array ([{ key, monthlyLimit }]) or limits object',
    };
  }

  if (updates.length === 0) {
    return { ok: false, error: 'No budget updates provided' };
  }

  return { ok: true, updates: updates };
}

function getRequiredSpreadsheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    throw new Error('No active spreadsheet bound to script.');
  }
  return ss;
}

function getRequiredSheet_(ss, name) {
  const sheet = ss.getSheetByName(name);
  if (!sheet) {
    throw new Error('Sheet "' + name + '" not found. Run setupSheets() first.');
  }
  return sheet;
}

function readExistingTxnIds_(txnSheet) {
  const lastRow = txnSheet.getLastRow();
  const ids = new Set();
  if (lastRow < 2) {
    return ids;
  }
  const values = txnSheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (let i = 0; i < values.length; i++) {
    const id = String(values[i][0] || '').trim();
    if (id) {
      ids.add(id);
    }
  }
  return ids;
}

function writeTransactionRows_(txnSheet, startRow, rows) {
  const range = txnSheet.getRange(startRow, 1, rows.length, TRANSACTION_HEADERS.length);
  range.setValues(rows);

  // Enforce column formats on written rows so dynamic sheet growth preserves formatting.
  txnSheet.getRange(startRow, 1, rows.length, 4).setNumberFormat('@');
  txnSheet.getRange(startRow, 7, rows.length, 1).setNumberFormat('₹#,##0');
  txnSheet.getRange(startRow, 10, rows.length, 1).setNumberFormat('@');
  txnSheet.getRange(startRow, 11, rows.length, 1).setNumberFormat('₹#,##0');
  txnSheet.getRange(startRow, 13, rows.length, 1).setNumberFormat('₹#,##0');
  txnSheet.getRange(startRow, 14, rows.length, 1).setNumberFormat('@');
}

function txnToRow_(txn) {
  return [
    txn.txn_id,
    txn.date,
    txn.time,
    txn.month_key,
    txn.type,
    txn.category,
    txn.amount,
    txn.note,
    txn.payment_mode,
    txn.created_at,
    txn.split_total !== null && txn.split_total !== undefined ? txn.split_total : '',
    txn.split_with || '',
    txn.split_owed || 0,
    txn.split_status || '',
  ];
}

function rowToTxn_(row) {
  const date = formatCellDate_(row[1]);
  const time = formatCellTime_(row[2]);
  const monthKey = formatCellMonthKey_(row[3], date);
  const amountNum = Number(row[6]);

  const rawSplitTotal = row[10];
  const splitTotalNum = Number(rawSplitTotal);
  const hasSplit =
    rawSplitTotal !== '' &&
    rawSplitTotal !== null &&
    rawSplitTotal !== undefined &&
    Number.isFinite(splitTotalNum) &&
    splitTotalNum > 0;

  const rawSplitOwed = Number(row[12]);
  const rawSplitStatus = String(row[13] || '').trim();
  const splitStatus =
    rawSplitStatus === 'Pending' || rawSplitStatus === 'Settled' ? rawSplitStatus : '';

  return {
    txn_id: String(row[0] || '').trim(),
    date: date,
    time: time,
    month_key: monthKey,
    type: String(row[4] || '').trim(),
    category: String(row[5] || '').trim(),
    amount: Number.isFinite(amountNum) ? roundMoney_(amountNum) : 0,
    note: row[7] === null || row[7] === undefined ? '' : String(row[7]),
    payment_mode: row[8] === null || row[8] === undefined ? '' : String(row[8]),
    created_at: formatCellTimestamp_(row[9]),
    split_total: hasSplit ? roundMoney_(splitTotalNum) : null,
    split_with: row[11] === null || row[11] === undefined ? '' : String(row[11]),
    split_owed: hasSplit && Number.isFinite(rawSplitOwed) ? roundMoney_(rawSplitOwed) : 0,
    split_status: hasSplit ? splitStatus : '',
  };
}

function readAllTransactions_(txnSheet) {
  const lastRow = txnSheet.getLastRow();
  if (lastRow < 2) {
    return [];
  }
  const values = txnSheet.getRange(2, 1, lastRow - 1, TRANSACTION_HEADERS.length).getValues();
  const list = [];
  for (let i = 0; i < values.length; i++) {
    const id = String(values[i][0] || '').trim();
    if (!id) {
      continue;
    }
    list.push(rowToTxn_(values[i]));
  }
  return list;
}

function readBudgetConfig_(budgetSheet) {
  const lastRow = budgetSheet.getLastRow();
  let monthlySalary = 0;
  let savingsTarget = 0;
  const categories = [];
  const allRows = [];

  if (lastRow < 2) {
    return { monthlySalary, savingsTarget, categories, allRows };
  }

  const values = budgetSheet.getRange(2, 1, lastRow - 1, BUDGET_HEADERS.length).getValues();
  for (let i = 0; i < values.length; i++) {
    const key = String(values[i][0] || '').trim();
    if (!key) {
      continue;
    }
    const rawLimit = Number(values[i][1]);
    const monthlyLimit = Number.isFinite(rawLimit) ? roundMoney_(rawLimit) : 0;
    const type = String(values[i][2] || '').trim();
    const active = parseBooleanCell_(values[i][3]);

    const item = {
      key: key,
      monthlyLimit: monthlyLimit,
      type: type,
      active: active,
    };
    allRows.push(item);

    if (key === 'Monthly_Salary') {
      monthlySalary = active ? monthlyLimit : 0;
    } else if (key === 'Savings_Target') {
      savingsTarget = active ? monthlyLimit : 0;
    } else {
      categories.push(item);
    }
  }

  return { monthlySalary, savingsTarget, categories, allRows };
}

function getAllowedCategories_(budgetSheet) {
  const allowed = new Set(BASE_ALLOWED_CATEGORIES);
  const budgetData = readBudgetConfig_(budgetSheet);
  for (let i = 0; i < budgetData.categories.length; i++) {
    const cat = budgetData.categories[i];
    if (cat.active && !SPECIAL_BUDGET_KEYS.has(cat.key) && ALLOWED_TXN_TYPES.has(cat.type)) {
      allowed.add(cat.key);
    }
  }
  return allowed;
}

function validateBudgetNumber_(raw, fieldName) {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0 || raw > MAX_AMOUNT) {
    return {
      ok: false,
      error: fieldName + ' must be a finite number between 0 and ' + MAX_AMOUNT,
    };
  }
  return { ok: true, value: roundMoney_(raw) };
}

function createEmptyMonthlyBudget_(monthKey) {
  const categories = {};
  for (let i = 0; i < MONTHLY_BUDGET_EXPENSE_KEYS.length; i++) {
    categories[MONTHLY_BUDGET_EXPENSE_KEYS[i]] = 0;
  }
  return {
    month_key: monthKey,
    is_configured: false,
    total_amount: 0,
    spend_limit: 0,
    savings_target: 0,
    categories: categories,
    updated_at: '',
  };
}

function findMonthlyBudgetRowNumber_(monthlySheet, monthKey) {
  const lastRow = monthlySheet.getLastRow();
  if (lastRow < 2) {
    return -1;
  }
  const values = monthlySheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (let i = 0; i < values.length; i++) {
    const rowMonth = formatCellMonthKey_(values[i][0], '');
    if (rowMonth === monthKey) {
      return i + 2;
    }
  }
  return -1;
}

function readMonthlyBudgetForMonth_(monthlySheet, monthKey) {
  if (!monthlySheet) {
    return createEmptyMonthlyBudget_(monthKey);
  }
  const lastRow = monthlySheet.getLastRow();
  if (lastRow < 2) {
    return createEmptyMonthlyBudget_(monthKey);
  }
  const rows = monthlySheet
    .getRange(2, 1, lastRow - 1, MONTHLY_BUDGETS_HEADERS.length)
    .getValues();
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const rowMonth = formatCellMonthKey_(row[0], '');
    if (rowMonth !== monthKey) {
      continue;
    }
    const totalNum = Number(row[1]);
    if (!Number.isFinite(totalNum) || totalNum <= 0) {
      return createEmptyMonthlyBudget_(monthKey);
    }
    const totalAmount = roundMoney_(totalNum);
    const rawSpend = Number(row[2]);
    const spendLimit =
      Number.isFinite(rawSpend) && rawSpend >= 0
        ? Math.min(totalAmount, roundMoney_(rawSpend))
        : 0;
    const rawSavings = Number(row[3]);
    const savingsTarget =
      Number.isFinite(rawSavings) && rawSavings >= 0
        ? roundMoney_(rawSavings)
        : roundMoney_(Math.max(0, totalAmount - spendLimit));

    const toNonNeg = (val) => {
      const n = Number(val);
      return Number.isFinite(n) && n >= 0 ? roundMoney_(n) : 0;
    };

    return {
      month_key: monthKey,
      is_configured: true,
      total_amount: totalAmount,
      spend_limit: spendLimit,
      savings_target: savingsTarget,
      categories: {
        'PG & Rent': toNonNeg(row[4]),
        'Mess & Food': toNonNeg(row[5]),
        'Daily & Travel': toNonNeg(row[6]),
        'Essentials & Misc': toNonNeg(row[7]),
      },
      updated_at: formatCellTimestamp_(row[8]),
    };
  }
  return createEmptyMonthlyBudget_(monthKey);
}

function buildMonthlyCategoryConfigs_(baseBudgetCategories, monthBudgetRecord) {
  const configuredCats = monthBudgetRecord.is_configured ? monthBudgetRecord.categories : {};
  const result = [];
  const seen = new Set();

  for (let i = 0; i < MONTHLY_BUDGET_EXPENSE_KEYS.length; i++) {
    const key = MONTHLY_BUDGET_EXPENSE_KEYS[i];
    seen.add(key);
    result.push({
      key: key,
      monthlyLimit:
        monthBudgetRecord.is_configured && Object.prototype.hasOwnProperty.call(configuredCats, key)
          ? roundMoney_(configuredCats[key] || 0)
          : 0,
      type: 'Expense',
      active: true,
    });
  }

  for (let i = 0; i < baseBudgetCategories.length; i++) {
    const cat = baseBudgetCategories[i];
    if (seen.has(cat.key)) {
      continue;
    }
    result.push({
      key: cat.key,
      monthlyLimit: 0,
      type: cat.type,
      active: cat.active,
    });
  }

  return result;
}

function buildCategoryBreakdown_(budgetCategories, spentMap) {
  const result = [];
  const seen = new Set();

  for (let i = 0; i < budgetCategories.length; i++) {
    const cat = budgetCategories[i];
    if (cat.type !== 'Expense' || !cat.active) {
      continue;
    }
    seen.add(cat.key);
    const spent = roundMoney_(spentMap[cat.key] || 0);
    const limit = roundMoney_(cat.monthlyLimit);
    result.push({
      category: cat.key,
      spent: spent,
      limit: limit,
      remaining: roundMoney_(limit - spent),
      percentage: limit > 0 ? Math.round((spent / limit) * 10000) / 100 : (spent > 0 ? 100 : 0),
      overBudget: limit > 0 ? spent > limit : spent > 0,
    });
  }

  // Include any legacy/inactive expense categories that have spending this month.
  const spentKeys = Object.keys(spentMap);
  for (let i = 0; i < spentKeys.length; i++) {
    const key = spentKeys[i];
    if (seen.has(key)) {
      continue;
    }
    const spent = roundMoney_(spentMap[key]);
    result.push({
      category: key,
      spent: spent,
      limit: 0,
      remaining: roundMoney_(-spent),
      percentage: spent > 0 ? 100 : 0,
      overBudget: spent > 0,
    });
  }

  return result;
}

function buildLast7DatesIST_(todayIST) {
  const parts = todayIST.split('-').map(Number);
  const baseUtcMs = Date.UTC(parts[0], parts[1] - 1, parts[2]);
  const dates = [];
  for (let offset = 6; offset >= 0; offset--) {
    const dt = new Date(baseUtcMs - offset * 86400000);
    dates.push(dt.toISOString().slice(0, 10));
  }
  return dates;
}

function computeDaysRemainingInMonth_(month, todayIST) {
  const parts = month.split('-').map(Number);
  const year = parts[0];
  const monthNum = parts[1];
  const daysInMonth = new Date(Date.UTC(year, monthNum, 0)).getUTCDate();
  const currentMonthIST = todayIST.slice(0, 7);

  if (month === currentMonthIST) {
    const todayDay = parseInt(todayIST.slice(8, 10), 10);
    return Math.max(1, daysInMonth - todayDay + 1);
  }
  if (month < currentMonthIST) {
    return 0;
  }
  return daysInMonth;
}

function compareTxnsNewestFirst_(a, b) {
  const dateCmp = b.date.localeCompare(a.date);
  if (dateCmp !== 0) {
    return dateCmp;
  }
  const timeCmp = b.time.localeCompare(a.time);
  if (timeCmp !== 0) {
    return timeCmp;
  }
  return b.created_at.localeCompare(a.created_at);
}

function formatCellDate_(val) {
  if (val instanceof Date) {
    return Utilities.formatDate(val, IST_TIMEZONE, 'yyyy-MM-dd');
  }
  return String(val || '').trim();
}

function formatCellTime_(val) {
  if (val instanceof Date) {
    return Utilities.formatDate(val, IST_TIMEZONE, 'HH:mm:ss');
  }
  return String(val || '').trim();
}

function formatCellMonthKey_(val, fallbackDateStr) {
  if (val instanceof Date) {
    return Utilities.formatDate(val, IST_TIMEZONE, 'yyyy-MM');
  }
  const str = String(val || '').trim();
  if (MONTH_REGEX.test(str)) {
    return str;
  }
  return fallbackDateStr && fallbackDateStr.length >= 7 ? fallbackDateStr.slice(0, 7) : '';
}

function formatCellTimestamp_(val) {
  if (val instanceof Date) {
    return Utilities.formatDate(val, IST_TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX");
  }
  return String(val || '').trim();
}

function parseBooleanCell_(val) {
  if (typeof val === 'boolean') {
    return val;
  }
  return String(val || '').trim().toUpperCase() === 'TRUE';
}

function roundMoney_(num) {
  return Math.round(num * 100) / 100;
}
