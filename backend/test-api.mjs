#!/usr/bin/env node
/**
 * Phase 1 Cloud Excel Backend — Automated Verification Suite
 * Zero external dependencies; requires Node.js v18+ (native fetch).
 *
 * Usage:
 *   GAS_URL="https://script.google.com/macros/s/.../exec" API_SECRET="..." node backend/test-api.mjs
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const GAS_URL = (process.env.GAS_URL || '').trim();
const API_SECRET = (process.env.API_SECRET || '').trim();

if (!GAS_URL || !API_SECRET) {
  console.error(
    'ERROR: Both GAS_URL and API_SECRET environment variables are required.\n' +
    'Example (PowerShell):\n' +
    '  $env:GAS_URL="https://script.google.com/macros/s/.../exec"\n' +
    '  $env:API_SECRET="your-secret"\n' +
    '  node backend/test-api.mjs'
  );
  process.exit(1);
}

if (!/^https?:\/\//i.test(GAS_URL)) {
  console.error('ERROR: GAS_URL must start with http:// or https://');
  process.exit(1);
}

function getISTParts(date = new Date()) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = Object.fromEntries(
    formatter.formatToParts(date).map((p) => [p.type, p.value])
  );
  const hour = parts.hour === '24' ? '00' : parts.hour;
  const dateStr = `${parts.year}-${parts.month}-${parts.day}`;
  const timeStr = `${hour}:${parts.minute}:${parts.second}`;
  return {
    date: dateStr,
    time: timeStr,
    month: dateStr.slice(0, 7),
  };
}

async function apiGet(params) {
  const url = new URL(GAS_URL);
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v);
  }
  const res = await fetch(url.toString(), {
    method: 'GET',
    redirect: 'follow',
  });
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(`GET ${params.action} returned non-JSON (HTTP ${res.status}): ${text.slice(0, 300)}`);
  }
}

async function apiPost(body) {
  const res = await fetch(GAS_URL, {
    method: 'POST',
    headers: {
      // GAS requires text/plain;charset=utf-8 to avoid CORS preflight failures.
      'Content-Type': 'text/plain;charset=utf-8',
    },
    body: JSON.stringify(body),
    redirect: 'follow',
  });
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(`POST ${body.action} returned non-JSON (HTTP ${res.status}): ${text.slice(0, 300)}`);
  }
}

const createdTestIds = new Set();
const runTag = crypto.randomUUID().slice(0, 8);
const istNow = getISTParts();

const txnExp1 = {
  txn_id: `test-${runTag}-exp1`,
  date: istNow.date,
  time: istNow.time,
  type: 'Expense',
  category: 'Mess & Food',
  amount: 125,
  note: '=SUM(1,2)',
  payment_mode: 'UPI',
};

const txnExp2 = {
  txn_id: `test-${runTag}-exp2`,
  date: istNow.date,
  time: istNow.time,
  type: 'Expense',
  category: 'Daily & Travel',
  amount: 75,
  note: '+100-50 metro test',
  payment_mode: 'Cash',
};

const txnInv1 = {
  txn_id: `test-${runTag}-inv1`,
  date: istNow.date,
  time: istNow.time,
  type: 'Investment',
  category: 'Investments',
  amount: 500,
  note: 'Test SIP batch item',
  payment_mode: 'NetBanking',
};

let baselineSummary = null;
let baselineBudgetConfigured = false;
let baselineMonthlyBudget = null;
let baselinePendingRecoveries = 0;
let passedCount = 0;
const totalChecks = 10;

async function runCheck(index, name, fn) {
  const started = Date.now();
  try {
    await fn();
    passedCount += 1;
    console.log(`[PASS] ${index}/${totalChecks} ${name} (${Date.now() - started}ms)`);
  } catch (err) {
    console.error(`[FAIL] ${index}/${totalChecks} ${name} (${Date.now() - started}ms)`);
    console.error(`       ${err && err.stack ? err.stack : err}`);
    throw err;
  }
}

async function cleanupResidualTestRows() {
  if (createdTestIds.size > 0) {
    for (const id of [...createdTestIds]) {
      try {
        const res = await apiPost({
          token: API_SECRET,
          action: 'delete_txn',
          payload: { txn_id: id },
        });
        if (res.ok || res.code === 404) {
          createdTestIds.delete(id);
        }
      } catch (err) {
        console.error(`Cleanup warning for ${id}: ${err.message}`);
      }
    }
  }

  if (baselineMonthlyBudget !== null) {
    try {
      await apiPost({
        token: API_SECRET,
        action: 'set_monthly_budget',
        payload: baselineBudgetConfigured
          ? {
              month_key: istNow.month,
              is_configured: true,
              total_amount: baselineMonthlyBudget.total_amount,
              spend_limit: baselineMonthlyBudget.spend_limit,
              savings_target: baselineMonthlyBudget.savings_target,
              categories: baselineMonthlyBudget.categories,
            }
          : {
              month_key: istNow.month,
              is_configured: false,
            },
      });
    } catch (err) {
      console.error(`Budget cleanup warning for ${istNow.month}: ${err.message}`);
    }
  }
}

async function main() {
  console.log(`Running Phase 5.1 API tests against ${GAS_URL} (IST month ${istNow.month})...\n`);

  try {
    // 1. GET query rejection (405) + unauthorized POST check (401)
    await runCheck(1, 'GET rejection (405) + Unauthorized POST check (401)', async () => {
      const getRes = await apiGet({ token: 'invalid-wrong-token', action: 'ping' });
      assert.equal(getRes.ok, false);
      assert.equal(getRes.code, 405);

      const getValidTokenRes = await apiGet({ token: API_SECRET, action: 'ping' });
      assert.equal(getValidTokenRes.ok, false);
      assert.equal(getValidTokenRes.code, 405);

      const postRes = await apiPost({
        token: 'invalid-wrong-token',
        action: 'add_txn',
        payload: txnExp1,
      });
      assert.equal(postRes.ok, false);
      assert.equal(postRes.code, 401);
      assert.equal(postRes.error, 'Unauthorized');
    });

    // 2. POST ping check (+ capture baseline dashboard so tests work even on non-empty sheets)
    await runCheck(2, 'POST ping endpoint check', async () => {
      const pingRes = await apiPost({ token: API_SECRET, action: 'ping', payload: {} });
      assert.equal(pingRes.ok, true);
      assert.equal(pingRes.version, '1.1.0');
      assert.ok(typeof pingRes.serverTimeIST === 'string' && pingRes.serverTimeIST.includes('+05:30'));
      assert.ok(typeof pingRes.sheetName === 'string' && pingRes.sheetName.length > 0);

      const baseDash = await apiPost({
        token: API_SECRET,
        action: 'dashboard',
        payload: { month: istNow.month },
      });
      assert.equal(baseDash.ok, true);
      baselineSummary = baseDash.summary;
      baselineBudgetConfigured = Boolean(baseDash.budgetConfigured);
      baselineMonthlyBudget = baseDash.monthlyBudget ?? null;
      baselinePendingRecoveries = Number(baseDash.pendingRecoveriesTotal ?? 0);
    });

    // 3. add_txn (Expense) + formula injection payload check
    await runCheck(3, 'add_txn (Expense) + formula injection payload', async () => {
      const res = await apiPost({
        token: API_SECRET,
        action: 'add_txn',
        payload: txnExp1,
      });
      assert.equal(res.ok, true);
      assert.equal(res.txn_id, txnExp1.txn_id);
      assert.equal(typeof res.rowNumber, 'number');
      assert.ok(res.rowNumber >= 2);
      createdTestIds.add(txnExp1.txn_id);
    });

    // 4. Duplicate txn_id retry check
    await runCheck(4, 'Duplicate txn_id idempotency check', async () => {
      const res = await apiPost({
        token: API_SECRET,
        action: 'add_txn',
        payload: txnExp1,
      });
      assert.equal(res.ok, true);
      assert.equal(res.duplicate, true);
      assert.equal(res.txn_id, txnExp1.txn_id);
    });

    // 5. batch_sync (1 Expense + 1 Investment + 1 duplicate)
    await runCheck(5, 'batch_sync (1 Expense + 1 Investment + 1 duplicate)', async () => {
      const res = await apiPost({
        token: API_SECRET,
        action: 'batch_sync',
        payload: {
          transactions: [txnExp2, txnInv1, txnExp1],
        },
      });
      assert.equal(res.ok, true);
      assert.deepEqual(res.insertedIds, [txnExp2.txn_id, txnInv1.txn_id]);
      assert.deepEqual(res.skippedDuplicateIds, [txnExp1.txn_id]);
      assert.deepEqual(res.failed, []);
      createdTestIds.add(txnExp2.txn_id);
      createdTestIds.add(txnInv1.txn_id);
    });

    // 6. dashboard check (separate Expense vs Investment, dailyBunches grouping, formula safety)
    await runCheck(6, 'POST dashboard calculations, dailyBunches & formula safety', async () => {
      const dash = await apiPost({
        token: API_SECRET,
        action: 'dashboard',
        payload: { month: istNow.month },
      });
      assert.equal(dash.ok, true);
      assert.equal(dash.month, istNow.month);
      assert.equal(typeof dash.budgetConfigured, 'boolean');
      assert.ok(dash.budget && typeof dash.budget.monthlySalary === 'number');
      assert.ok(typeof dash.sheetUrl === 'string' && dash.sheetUrl.length > 0);
      assert.ok(Array.isArray(dash.last7Days) && dash.last7Days.length === 7);
      assert.equal(dash.last7Days[6].date, istNow.date);

      // Verify Expense (125 + 75 = 200) and Investment (500) deltas separated cleanly.
      const spentDelta = Math.round((dash.summary.totalSpent - baselineSummary.totalSpent) * 100) / 100;
      const investedDelta = Math.round((dash.summary.totalInvested - baselineSummary.totalInvested) * 100) / 100;
      assert.equal(spentDelta, 200);
      assert.equal(investedDelta, 500);

      // Verify variable budget summary formulas (0 when unconfigured).
      if (dash.budgetConfigured) {
        const expectedRemaining = Math.round((dash.budget.totalAmount - dash.summary.totalSpent) * 100) / 100;
        assert.equal(dash.summary.remainingBalance, expectedRemaining);
        const spendableLeft = dash.budget.spendLimit - dash.summary.totalSpent;
        const expectedSafeToSpend = dash.summary.daysRemainingInMonth > 0
          ? Math.max(0, Math.floor(spendableLeft / dash.summary.daysRemainingInMonth))
          : 0;
        assert.equal(dash.summary.safeToSpendToday, expectedSafeToSpend);
      } else {
        assert.equal(dash.budget.totalAmount, 0);
        assert.equal(dash.summary.remainingBalance, 0);
        assert.equal(dash.summary.safeToSpendToday, 0);
      }

      // Verify no duplicates inserted across checks 3, 4, 5.
      const matchingExp1 = dash.transactions.filter((t) => t.txn_id === txnExp1.txn_id);
      const matchingExp2 = dash.transactions.filter((t) => t.txn_id === txnExp2.txn_id);
      const matchingInv1 = dash.transactions.filter((t) => t.txn_id === txnInv1.txn_id);
      assert.equal(matchingExp1.length, 1);
      assert.equal(matchingExp2.length, 1);
      assert.equal(matchingInv1.length, 1);

      // Verify formula injection did NOT evaluate `=SUM(1,2)` into `3`.
      assert.notEqual(String(matchingExp1[0].note).trim(), '3');
      assert.ok(
        matchingExp1[0].note === "'=SUM(1,2)" || matchingExp1[0].note === '=SUM(1,2)',
        `Unexpected note value: ${matchingExp1[0].note}`
      );

      // Verify dailyBunches groups by Date (newest first) with today's bunch present.
      assert.ok(Array.isArray(dash.dailyBunches) && dash.dailyBunches.length >= 1);
      for (let i = 1; i < dash.dailyBunches.length; i++) {
        assert.ok(dash.dailyBunches[i - 1].date >= dash.dailyBunches[i].date);
      }
      const todayBunch = dash.dailyBunches.find((b) => b.date === istNow.date);
      assert.ok(todayBunch, 'Expected today bunch in dailyBunches');
      assert.ok(todayBunch.totalExpense >= 200);
      assert.ok(todayBunch.totalInvestment >= 500);
      assert.ok(todayBunch.items.some((item) => item.txn_id === txnExp1.txn_id));
      assert.ok(todayBunch.items.some((item) => item.txn_id === txnInv1.txn_id));
    });

    // 7. update_txn check
    await runCheck(7, 'update_txn check (+ 404 on unknown txn_id)', async () => {
      const updateRes = await apiPost({
        token: API_SECRET,
        action: 'update_txn',
        payload: {
          txn_id: txnExp1.txn_id,
          amount: 150,
          category: 'Essentials & Misc',
          note: 'Updated test note',
          payment_mode: 'Card',
        },
      });
      assert.equal(updateRes.ok, true);
      assert.equal(updateRes.txn_id, txnExp1.txn_id);

      const dash = await apiPost({
        token: API_SECRET,
        action: 'dashboard',
        payload: { month: istNow.month },
      });
      assert.equal(dash.ok, true);
      const updated = dash.transactions.find((t) => t.txn_id === txnExp1.txn_id);
      assert.ok(updated);
      assert.equal(updated.amount, 150);
      assert.equal(updated.category, 'Essentials & Misc');
      assert.equal(updated.note, 'Updated test note');
      assert.equal(updated.payment_mode, 'Card');

      const notFoundRes = await apiPost({
        token: API_SECRET,
        action: 'update_txn',
        payload: {
          txn_id: `missing-${runTag}`,
          amount: 10,
        },
      });
      assert.equal(notFoundRes.ok, false);
      assert.equal(notFoundRes.code, 404);
    });

    // 8. delete_txn cleanup check
    await runCheck(8, 'delete_txn cleanup check (removes all test rows)', async () => {
      for (const id of [txnExp1.txn_id, txnExp2.txn_id, txnInv1.txn_id]) {
        const delRes = await apiPost({
          token: API_SECRET,
          action: 'delete_txn',
          payload: { txn_id: id },
        });
        assert.equal(delRes.ok, true);
        assert.equal(delRes.txn_id, id);
        createdTestIds.delete(id);
      }

      // Deleting an already-deleted row must return 404.
      const delMissing = await apiPost({
        token: API_SECRET,
        action: 'delete_txn',
        payload: { txn_id: txnExp1.txn_id },
      });
      assert.equal(delMissing.ok, false);
      assert.equal(delMissing.code, 404);

      const dashAfter = await apiPost({
        token: API_SECRET,
        action: 'dashboard',
        payload: { month: istNow.month },
      });
      assert.equal(dashAfter.ok, true);
      for (const id of [txnExp1.txn_id, txnExp2.txn_id, txnInv1.txn_id]) {
        assert.equal(
          dashAfter.transactions.some((t) => t.txn_id === id),
          false,
          `Test transaction ${id} should have been deleted`
        );
      }
    });

    // 9. Split transaction creation + settle via update_txn + cleanup
    await runCheck(9, 'split transaction creation & settle via update_txn', async () => {
      const splitTxn = {
        txn_id: `test-${runTag}-split1`,
        date: istNow.date,
        time: istNow.time,
        type: 'Expense',
        category: 'Mess & Food',
        amount: 100,
        note: 'Group dinner split',
        payment_mode: 'UPI',
        split_total: 400,
        split_with: '=Vaishnavi',
        split_status: 'Pending',
      };

      const addRes = await apiPost({
        token: API_SECRET,
        action: 'add_txn',
        payload: splitTxn,
      });
      assert.equal(addRes.ok, true);
      createdTestIds.add(splitTxn.txn_id);

      const dashPending = await apiPost({
        token: API_SECRET,
        action: 'dashboard',
        payload: { month: istNow.month },
      });
      assert.equal(dashPending.ok, true);
      const foundSplit = dashPending.transactions.find((t) => t.txn_id === splitTxn.txn_id);
      assert.ok(foundSplit, 'Expected split transaction in dashboard');
      assert.equal(foundSplit.amount, 100);
      assert.equal(foundSplit.split_total, 400);
      assert.equal(foundSplit.split_owed, 300);
      assert.equal(foundSplit.split_status, 'Pending');
      assert.ok(
        foundSplit.split_with === "'=Vaishnavi" || foundSplit.split_with === '=Vaishnavi',
        `Unexpected split_with value: ${foundSplit.split_with}`
      );
      const pendingDelta = Math.round(
        (dashPending.pendingRecoveriesTotal - baselinePendingRecoveries) * 100
      ) / 100;
      assert.equal(pendingDelta, 300);

      // Settle the split via update_txn.
      const settleRes = await apiPost({
        token: API_SECRET,
        action: 'update_txn',
        payload: {
          txn_id: splitTxn.txn_id,
          split_status: 'Settled',
        },
      });
      assert.equal(settleRes.ok, true);

      const dashSettled = await apiPost({
        token: API_SECRET,
        action: 'dashboard',
        payload: { month: istNow.month },
      });
      assert.equal(dashSettled.ok, true);
      const settledRow = dashSettled.transactions.find((t) => t.txn_id === splitTxn.txn_id);
      assert.ok(settledRow);
      assert.equal(settledRow.split_status, 'Settled');
      assert.equal(settledRow.split_owed, 300);
      const settledDelta = Math.round(
        (dashSettled.pendingRecoveriesTotal - baselinePendingRecoveries) * 100
      ) / 100;
      assert.equal(settledDelta, 0);

      // Clean up the split test row.
      const delSplit = await apiPost({
        token: API_SECRET,
        action: 'delete_txn',
        payload: { txn_id: splitTxn.txn_id },
      });
      assert.equal(delSplit.ok, true);
      createdTestIds.delete(splitTxn.txn_id);
    });

    // 10. set_monthly_budget (upsert -> dashboard budgetConfigured: true -> reset -> false)
    await runCheck(10, 'set_monthly_budget upsert & reset lifecycle', async () => {
      const setRes = await apiPost({
        token: API_SECRET,
        action: 'set_monthly_budget',
        payload: {
          month_key: istNow.month,
          is_configured: true,
          total_amount: 16000,
          spend_limit: 12000,
          savings_target: 4000,
          categories: {
            'PG & Rent': 7000,
            'Mess & Food': 3000,
            'Daily & Travel': 1200,
            'Essentials & Misc': 800,
          },
        },
      });
      assert.equal(setRes.ok, true);
      assert.equal(setRes.month_key, istNow.month);
      assert.equal(setRes.budgetConfigured, true);

      const dashConfigured = await apiPost({
        token: API_SECRET,
        action: 'dashboard',
        payload: { month: istNow.month },
      });
      assert.equal(dashConfigured.ok, true);
      assert.equal(dashConfigured.budgetConfigured, true);
      assert.equal(dashConfigured.budget.totalAmount, 16000);
      assert.equal(dashConfigured.budget.spendLimit, 12000);
      assert.equal(dashConfigured.budget.savingsTarget, 4000);
      assert.equal(
        dashConfigured.summary.remainingBalance,
        Math.round((16000 - dashConfigured.summary.totalSpent) * 100) / 100
      );

      // Reset month budget back to unconfigured (0 default).
      const resetRes = await apiPost({
        token: API_SECRET,
        action: 'set_monthly_budget',
        payload: {
          month_key: istNow.month,
          is_configured: false,
        },
      });
      assert.equal(resetRes.ok, true);
      assert.equal(resetRes.budgetConfigured, false);

      const dashReset = await apiPost({
        token: API_SECRET,
        action: 'dashboard',
        payload: { month: istNow.month },
      });
      assert.equal(dashReset.ok, true);
      assert.equal(dashReset.budgetConfigured, false);
      assert.equal(dashReset.budget.totalAmount, 0);
      assert.equal(dashReset.summary.remainingBalance, 0);
      assert.equal(dashReset.summary.safeToSpendToday, 0);
    });

    console.log(`\nALL CHECKS PASSED (${passedCount}/${totalChecks})`);
  } finally {
    await cleanupResidualTestRows();
  }
}

main().catch(() => {
  console.error(`\nTEST SUITE FAILED (${passedCount}/${totalChecks} checks passed)`);
  process.exit(1);
});
