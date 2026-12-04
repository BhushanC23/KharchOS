# Phase 1 Deployment Guide — Cloud Excel Engine (Google Sheets + Apps Script)

Follow this checklist once to deploy your Google Sheets API backend and verify every endpoint.

---

## 1. Create the Google Sheet & Open Apps Script
1. Go to [Google Sheets](https://sheets.google.com) and create a new spreadsheet (e.g., `Daily Expense Tracker`).
2. In the top menu, click **Extensions → Apps Script**.
3. In the Apps Script editor, select everything in `Code.gs` (including the placeholder `myFunction`) and delete it.
4. Copy the entire contents of `backend/Code.gs` and paste it into `Code.gs`.
5. Press **Ctrl + S** (or **Cmd + S**) to save the project (e.g., name it `ExpenseTrackerBackend`).

---

## 2. Run One-Time Schema Setup (`setupSheets`)
1. In the Apps Script editor toolbar, select **`setupSheets`** from the function dropdown (next to **Run** / **Debug**).
2. Click **Run**.
3. When prompted for permissions:
   - Click **Review permissions** → choose your Google account.
   - If Google shows *"Google hasn't verified this app"*, click **Advanced → Go to ExpenseTrackerBackend (unsafe) → Allow**.
4. Switch back to your Google Sheet and confirm all 4 tabs now exist:
   - `Transactions` (bold frozen header, text-formatted `Date`/`Time`/`Month_Key`, `₹#,##0` formatted `Amount`)
   - `Daily_Bunch` (`IFERROR` + `QUERY` grouped daily totals, newest date first)
   - `Monthly_Summary` (`IFERROR` + `QUERY` grouped by `Month_Key`, `Type`, and `Category`)
   - `Budget_Config` (seeded with the 7 default internship budget rows)

> **Safe to re-run:** Running `setupSheets()` again repairs headers and formulas without wiping existing rows in `Transactions` or `Budget_Config`.

---

## 3. Set the API Secret (`API_SECRET`)
Never hardcode the secret inside `Code.gs`. Choose either method:

### Option A — Auto-Generate via `setApiSecret()` (Recommended)
1. In the Apps Script toolbar dropdown, select **`setApiSecret`** and click **Run**.
2. Open the **Execution Log** at the bottom and copy the generated 64-character token (`API_SECRET`).
3. Save that token securely (you will pass it to `test-api.mjs` and your Phase 2 PWA).

### Option B — Set Manually in Script Properties
1. In the Apps Script left sidebar, click **Project Settings** (gear icon).
2. Scroll to **Script Properties → Add script property**.
3. Set **Property** = `API_SECRET`, **Value** = your own strong random string (at least 16 characters, URL-safe).
4. Click **Save script properties**.

---

## 4. Deploy as a Web App
1. Click **Deploy → New deployment** (top right).
2. Click the gear icon next to **Select type** and choose **Web app**.
3. Fill in the deployment settings:
   - **Description:** `Phase 1 v1.0.0`
   - **Execute as:** `Me` (your Google account)
   - **Who has access:** `Anyone` *(required so your PWA and `node` test suite can call it without browser Google-login cookies; requests are authenticated via `API_SECRET`)*
4. Click **Deploy**.
5. Copy the **Web app URL** (`https://script.google.com/macros/s/.../exec`).

> **Important when updating code later:** Do **not** create a new deployment URL every time. Instead use **Deploy → Manage deployments → Edit (pencil icon) → Version: New version → Deploy** so your `GAS_URL` stays unchanged.

---

## 5. Run Automated Verification (`backend/test-api.mjs`)
Requires Node.js **v18+**.

### Windows PowerShell
```powershell
$env:GAS_URL="https://script.google.com/macros/s/YOUR_DEPLOYMENT_ID/exec"
$env:API_SECRET="YOUR_COPIED_SECRET"
node backend/test-api.mjs
```

### macOS / Linux (bash/zsh)
```bash
GAS_URL="https://script.google.com/macros/s/YOUR_DEPLOYMENT_ID/exec" \
API_SECRET="YOUR_COPIED_SECRET" \
node backend/test-api.mjs
```

Expected output: all **8/8 checks pass** (`Unauthorized`, `ping`, `add_txn` + formula injection safety, duplicate retry, `batch_sync`, `dashboard`, `update_txn`, and `delete_txn` cleanup), leaving your sheet clean.

---

## 6. Quick Endpoint Reference & Troubleshooting

### Endpoints
- **GET** `?token=<API_SECRET>&action=ping`
- **GET** `?token=<API_SECRET>&action=dashboard&month=YYYY-MM` *(optional `month`, defaults to current IST month)*
- **POST** *(header `Content-Type: text/plain;charset=utf-8`, JSON body `{ "token": "...", "action": "...", "payload": { ... } }`)*:
  - `add_txn` — `{ txn_id, amount, type, category, date?, time?, note?, payment_mode? }`
  - `batch_sync` — `{ transactions: [...] }` *(max 50 items)*
  - `update_txn` — `{ txn_id, date?, time?, month_key?, type?, category?, amount?, note?, payment_mode? }`
  - `delete_txn` — `{ txn_id }`
  - `update_budget` — `{ updates: [{ key, monthlyLimit, active? }] }` *(also accepts `{ limits: { Key: number } }`)*

### Common Issues
- **HTML login page instead of JSON:** Make sure **Who has access** is set to **Anyone** (not *Only myself*) and you copied the `/exec` URL (not `/dev`).
- **401 Unauthorized:** Confirm `API_SECRET` is saved in Script Properties and matches the `API_SECRET` env var (no extra spaces or quotes).
- **Code edits not taking effect:** Re-deploy via **Manage deployments → Edit → New version**.
- **CORS errors from a browser PWA:** Always send POST requests with `Content-Type: text/plain;charset=utf-8` (never `application/json`, which triggers an unsupported `OPTIONS` preflight in Apps Script).
