# KharchOS — Full Application Progress Report

**App Name:** `KharchOS` (`APP_VERSION = "2.0.0"`)
**Primary User / Currency:** Bhushan (`USER_NAME = "Bhushan"`, `CURRENCY_SYMBOL = "₹"`, `Asia/Kolkata` / IST)
**GitHub Repository:** https://github.com/BhushanC23/KharchOS (`main` branch, base commit `3de4762`)
**Live Vercel App URL:** https://kharchos.vercel.app/
**Current Status:** Phases 1 through 5 implemented and verified end-to-end (live Google Sheets sync, Gemini AI screenshot receipt scanning, voice input, SMS/chat parsing, Insights Coach, and Vercel deployment confirmed operational by user).

---

## 1. High-Level Architecture & Tech Stack

- **Frontend / PWA Shell (`/frontend`):**
  - React `19.3.1`, TypeScript `~7.0.2`, Vite `8.4.0`, Tailwind CSS `4.3.5` (`@tailwindcss/vite`), Framer Motion `14.14.0`, Lucide React `1.87.0`
  - Progressive Web App via `vite-plugin-pwa` `2.0.0` (`strategies: "injectManifest"`, custom Workbox Service Worker in `frontend/src/sw.ts`)
  - Fonts: `Plus Jakarta Sans` (UI/headings) and `JetBrains Mono` (`tabular-nums` financial metrics/dates)
  - Linter: `oxlint` `1.94.0`
- **Cloud Database & Serverless Spreadsheet API (`/backend`):**
  - Google Sheets (`Transactions`, `Daily_Bunch`, `Monthly_Summary`, `Budget_Config` tabs)
  - Google Apps Script V8 Web App (`backend/Code.gs`, `API_VERSION = "1.0.0"`)
  - Zero-dependency Node.js integration test suite (`backend/test-api.mjs`)
- **AI Serverless API (`/frontend/api/` + Vite Middleware):**
  - Shared server-only module: `frontend/api/_lib/geminiService.ts`
  - Vercel Serverless Functions: `frontend/api/parse-receipt.ts`, `frontend/api/ai-insights.ts`
  - Native `fetch` against `https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent` (`GEMINI_MODEL` defaults to `gemini-2.5-flash`), authenticated via `x-goog-api-key` header reading `process.env.GEMINI_API_KEY` on Vercel (or `.env.local` server-side in Vite dev/preview via `loadEnv`).

---

## 2. Phase-by-Phase Completed Work

### Phase 1: Cloud Excel Engine (`/backend`)
- **`backend/Code.gs`**
  - `setupSheets()`: Idempotent schema/formula initializer (safe to re-run without wiping existing `Transactions` or `Budget_Config` rows).
  - **4 Sheet Tabs & Schemas:**
    1. `Transactions` (`A:N`, 14 columns):
       `Txn_ID` | `Date` | `Time` | `Month_Key` | `Type` | `Category` | `Amount` | `Note` | `Payment_Mode` | `Created_At` | `Split_Total` | `Split_With` | `Split_Owed` | `Split_Status`
    2. `Daily_Bunch`: `IFERROR(QUERY(Transactions!A2:J, ...))` grouped daily totals (newest date first).
    3. `Monthly_Summary`: `IFERROR(QUERY(Transactions!A2:J, ...))` grouped by `Month_Key`, `Type`, `Category`.
    4. `Budget_Config`: Key, Monthly_Limit, Type, Active (seeded with `Monthly_Salary: 20000`, `Savings_Target: 5000`, `PG & Rent: 8500`, `Mess & Food: 4000`, `Daily & Travel: 1500`, `Essentials & Misc: 1000`, `Investments: 5000`).
  - `setApiSecret()`: Generates a 64-char random hex token stored in `PropertiesService.getScriptProperties()` (`API_SECRET`). Zero hardcoded secrets in `Code.gs`.
  - **Endpoints:**
    - `doGet(e)`:
      - `action=ping`: returns `serverTimeIST`, `sheetName`, `version`.
      - `action=dashboard&month=YYYY-MM`: returns `budget`, `summary` (`totalSpent`, `totalInvested`, `remainingBalance`, `todaySpent`, `safeToSpendToday`, `daysRemainingInMonth`), `categoryBreakdown`, `last7Days`, `dailyBunches`, `transactions`, `pendingRecoveriesTotal`, and `sheetUrl`.
    - `doPost(e)` *(parsed via `Content-Type: text/plain;charset=utf-8` to avoid Apps Script CORS `OPTIONS` preflight; all writes protected by `LockService.getScriptLock()` with `LOCK_TIMEOUT_MS = 10000` and `finally { lock.releaseLock(); }`)*:
      - `add_txn` (idempotent on `txn_id` — duplicate retries return `{ ok: true, duplicate: true, txn_id }`)
      - `batch_sync` (up to `MAX_BATCH_SIZE = 50` entries, intra-batch and sheet-level duplicate protection)
      - `update_txn` (supports partial edits, date/month recalculation, split updates/settlement/clearing, and `protectFormulaCell_` neutralization of leading `=`, `+`, `-`, `@`, tab, CR characters)
      - `delete_txn` (deletes matching row cleanly; returns `404` if missing)
      - `update_budget` (updates/adds keys in `Budget_Config` and returns recomputed `summaryBudget`)
- **`backend/test-api.mjs`:** 9 automated integration checks covering `401` auth rejection, `ping`, `add_txn` + formula injection protection, idempotent `txn_id` retry, `batch_sync`, `dashboard` calculations, `update_txn` (+ `404`), `delete_txn` cleanup, and split creation + settle (`update_txn`).
- **`backend/DEPLOY_GUIDE.md`:** Step-by-step Apps Script setup & deployment guide.

---

### Phase 2: App Shell, Dual-Theme UI, PWA & Local Vault Security (`/frontend`)
- **Dual-Theme Design System (`frontend/src/index.css`, `frontend/index.html`):**
  - Pre-paint inline script prevents theme flash (`localStorage` key `kharchos_theme`, defaults to `dark`).
  - **Obsidian Dark:** `--bg-canvas: #08090A`, `--bg-surface: #141618`, `--bg-surface-elevated: #1C1F22`, `--accent-primary: #2CE584`, `--card-contrast: #FFFFFF`.
  - **Paper Light:** `--bg-canvas: #F5F7F6`, `--bg-surface: #FFFFFF`, `--bg-surface-elevated: #EEF2F0`, `--accent-primary: #12B76A`, `--card-contrast: #0F172A`.
- **Navigation & Shell (`frontend/src/App.tsx`, `TopBar.tsx`, `BottomNav.tsx`):**
  - Mobile-first max-width `430px` shell with Framer Motion spring transitions, sticky `TopBar` (greeting, month subtitle, live sync status pill `Local` / `Syncing...` / `N Pending` / `Offline` / `Sync Err` / `Synced`, Privacy Mode `Eye`/`EyeOff` toggle, Dark/Light theme toggle), and 4-tab `BottomNav` (`Home`, `History`, `Pocket`, `Settings`).
  - PWA icons (`public/icon-192.png`, `public/icon-512.png`, `public/apple-touch-icon.png`, `public/favicon.svg`), standalone manifest (`display: "standalone"`, `orientation: "portrait"`).
- **Local Security Vault (`frontend/src/services/auth.ts`, `SetupVaultScreen.tsx`, `LockScreen.tsx`, `PinPad.tsx`, `SecurityContext.tsx`):**
  - First-run 4-digit PIN creation salted & hashed with SHA-256 (WebCrypto `crypto.subtle` with pure-JS fallback when testing on non-localhost HTTP).
  - Brute-force lockout (`MAX_PIN_ATTEMPTS = 5`, `PIN_LOCKOUT_MS = 30000`) persisted in `localStorage`.
  - Optional platform biometric unlock via WebAuthn (`navigator.credentials.create` / `.get` with `userVerification: "required"`).
  - Auto-lock timer (`DEFAULT_AUTO_LOCK_MS = 120000`, configurable in Settings: `Immediate`, `1 min`, `2 min`, `5 min`, `Never`) triggered on `visibilitychange` / hidden timestamps.
  - Global **Privacy Mode** masking all `₹` amounts via `Amount.tsx` (`₹ ••••`).

---

### Phase 3: IST Data Engine, Optimistic Offline Sync, Quick-Add & Home Dashboard
- **IST Date & Calculation Engine (`frontend/src/utils/istDate.ts`, `frontend/src/utils/financeCalc.ts`):**
  - All date/time formatting & month remaining days strictly computed in `Asia/Kolkata`.
  - Client-side `computeDashboardMetrics(transactions, budget, monthKey)` mirrors `backend/Code.gs` math (`totalSpent`, `totalInvested`, `remainingBalance`, `spendableLeft`, `safeToSpendToday`, `todaySpent`, `categoryBreakdown` with `safe`/`warning`/`danger` statuses, cross-month `last7Days`, `dailyBunches`, `pendingRecoveriesTotal`).
  - Pre-seeded offline-first `DEFAULT_BUDGET_CONFIG` so the app runs locally before cloud setup.
- **Optimistic Sync Engine (`frontend/src/services/syncEngine.ts`, `frontend/src/context/FinanceContext.tsx`):**
  - Immediate UI state + `localStorage` persistence (`<50ms` response) on every mutation.
  - Persisted queues `pendingQueue` (`kharchos_offline_queue`) and `pendingMutations` (`kharchos_pending_mutations`).
  - Auto-sync triggers on unlock, `online` event, `visibilitychange`, manual TopBar tap, or month switch.
- **Home Dashboard (`frontend/src/pages/HomePage.tsx`):**
  - **Electric Mint Hero Card:** Remaining balance, spent vs. salary pill, invested pill, 1-tap `Quick Add Expense` and `Invest` actions.
  - **Today & Weekly Bento Row:** High-contrast `Today` spend card (`Safe: ₹X/day` pill) + interactive 7-bar `Weekly Activity` chart.
  - **Category Health Strip:** Animated progress bars (`safe` / `warning` / `danger`); tapping any category jumps straight to `HistoryPage` filtered to that category.
  - **Today's Bunch:** Live daily list of transactions with quick edit tap.
- **Quick-Add Sheet (`frontend/src/components/transactions/QuickAddSheet.tsx`, `utils/categoryDetector.ts`):**
  - Draggable bottom sheet with Expense/Investment switch, custom tactile 3×4 numeric keypad + keyboard shortcuts, frequent 1-tap preset chips, payment mode selector (`UPI`, `Cash`, `Card`), and automatic keyword-based category detection as user types notes (supports food, travel, rent, utilities, essentials, investments).

---

### Phase 4: Daily Bunch History, Mutations Coalescing, Pocket & Budget Controls
- **Full Mutation Sync & Coalescing (`syncEngine.ts`, `FinanceContext.tsx`):**
  - Multi-month cache & selector (`selectedMonth` / `loadMonth(monthKey)`).
  - Smart queue coalescing:
    - Editing an unsynced item updates it inside `pendingQueue` instead of adding a redundant `update_txn`.
    - Deleting an unsynced item removes it directly from `pendingQueue` with zero network call.
    - Sequential `update_txn` / `delete_txn` / `update_budget` deduplication + strict single-flight flush order (`batch_sync` -> sequential `pendingMutations` -> `fetchDashboard`).
- **History Ledger (`frontend/src/pages/HistoryPage.tsx`):**
  - Month switcher, summary strip (`Expenses`, `Invested`, `Total Txns`), full-text search (note/category/payment mode/amount), filter pills, and collapsible **Daily Bunches** (Today/Yesterday auto-expanded).
- **Transaction Editing (`frontend/src/components/transactions/EditTransactionSheet.tsx`):**
  - Edit amount, type, category, note, payment mode, IST date/time, or 2-step delete confirmation.
- **Investment Pocket & Budget Controls (`frontend/src/pages/PocketPage.tsx`):**
  - Investment hero card vs `savingsTarget`, **Monthly Insights** interactive SVG donut chart + **Spending Pace / Burn-Rate** indicator (`Ahead of pace` vs `Slightly fast — trim ₹X/day`), **Budget & Salary Controls** editor syncing with Google Sheet `Budget_Config`, and **Recent Investments** list.
- **Settings & CSV Export (`frontend/src/pages/SettingsPage.tsx`, `utils/csvExport.ts`):**
  - Cloud Excel Connection tester & saver, WebAuthn Biometric toggle, Auto-Lock selector, 3-step Change PIN modal, Obsidian Dark / Paper Light theme switch, `Open Live Sheet` shortcut, **Offline CSV Export** (RFC-4180 + formula-trigger sanitization on `Note` and `Split_With`), Quick-Add Preset Chip creator/reset, and PWA install trigger.

---

### Phase 5: AI Automation Pack, Web Share Target & Bill-Splitting
- **Server-Only Gemini AI Layer (`frontend/api/_lib/geminiService.ts`, `parse-receipt.ts`, `ai-insights.ts`, `vite.config.ts`, `vercel.json`):**
  - `/api/parse-receipt` (POST): Parses compressed base64 receipt images (`image/jpeg`, `image/png`, `image/webp` up to 1.5 MiB) and/or raw SMS/UPI text (`max 1500 chars`) into structured `{ amount, type, category, note, date, time, payment_mode, confidence, merchant }`.
  - `/api/ai-insights` (POST): Takes **only privacy-safe aggregated numeric stats** (`buildAggregatedInsightsStats` — zero personal notes, split names, or credentials) and returns `{ headline, healthScore, projectedMonthEndSpend, insights[3] }`.
  - Dual runtime: works on Vercel Serverless Functions (`vercel.json` excludes `/api/` from SPA fallback: `"/((?!api/).*)"`) AND on `localhost` (`npm run dev` / `npm run preview`) via Vite `localApiMiddleware`.
  - Missing `GEMINI_API_KEY` returns clean HTTP `503`. Zero AI secrets exist in `frontend/dist/`.
- **Android Web Share Target (`frontend/src/sw.ts`, `services/shareInbox.ts`, `LockScreen.tsx`, `FinanceContext.tsx`):**
  - `manifest.webmanifest` declares `share_target` (`action: "/share-target"`, `POST`, `multipart/form-data`, accepts text/URL + `receipt` images).
  - Service worker intercepts `POST /share-target`, stores payload in IndexedDB (`kharchos_share_inbox`), and issues `303` redirect to `/?shared=1`.
  - Respects vault security: if locked, `LockScreen` shows `"Receipt received — unlock to review"` without bypassing PIN/biometrics; upon unlock, `FinanceContext` consumes IndexedDB, strips `?shared=1`, compresses the image on-device via Canvas (`imageCompress.ts`: max 1024px long edge, JPEG `0.78`), calls `/api/parse-receipt`, and hydrates `QuickAddSheet`.
- **Smart Input Modes in `QuickAddSheet.tsx`:**
  - **Scan:** Image picker -> client Canvas compression -> Gemini Vision `/api/parse-receipt` auto-fill.
  - **Voice (`utils/voiceParser.ts`):** Web Speech API (`lang = "en-IN"`) + deterministic English/Hinglish parser (handles e.g. `"80 poha"`, `"pachis rupaye chai cash"`, `"paanch sau ka petrol"`, `"dedh sau auto"`, `"5000 sip mutual fund"`).
  - **Paste SMS (`utils/smsParser.ts`):** Fast offline bank/UPI SMS regex extractor (`Rs./INR/₹`, merchant/VPA cleanup, payment mode, date/time) with automatic online AI fallback when local confidence `< 0.7`.
- **Bill-Splitting & Friend Recovery Tracking:**
  - Reusable `SplitBillSection.tsx` inside both `QuickAddSheet` and `EditTransactionSheet` (`Total Paid`, `My Share`, `50%` / `1/3` / `1/4` quick split buttons, `Friend / Group Name`, `Pending` / `Settled` status toggle).
  - `Amount` strictly tracks the user's own share so monthly spending/budget calculations remain accurate.
  - `TransactionRow.tsx` displays amber `Split • ₹X owed` or mint `Settled ✓` badges.
  - `PocketPage.tsx` includes the **"To Recover"** card listing all pending splits with a 1-tap **"Mark Settled ✓"** action (`settleSplitTransaction`) and total recovery counter (`pendingRecoveriesTotal`).
- **AI Coach Card (`PocketPage.tsx`):**
  - On-demand **"Analyze Month"** CTA + manual refresh button backed by 24h `localStorage` caching (`kharchos_ai_insights_cache`) keyed per `${selectedMonth}:${txnCount}:${totalSpent}:${totalInvested}`, displaying `headline`, `healthScore / 100`, `projectedMonthEndSpend`, and 3 tone-coded insights (`positive` / `warning` / `tip`).

---

## 3. Repository & Configuration Map

```text
Daily Expense Tracking/
├── .gitignore                        # Ignores node_modules, dist, dev-dist, .env*, *.local, *.pem
├── PROJECT_PROGRESS.md               # This full progress report
├── backend/
│   ├── Code.gs                       # Google Apps Script V8 backend (v1.0.0 + K:N splits)
│   ├── DEPLOY_GUIDE.md               # Apps Script setup & deployment steps
│   └── test-api.mjs                  # 9-check Node v18+ backend test suite
└── frontend/
    ├── .env.example                  # Template (safe placeholders only)
    ├── .gitignore                    # Frontend git ignore rules
    ├── .oxlintrc.json                # Oxlint config
    ├── DEPLOY_VERCEL.md              # Vercel deployment & Android PWA checklist
    ├── vercel.json                   # /api/* exclusion rewrite + no-cache SW headers
    ├── vite.config.ts                # Vite + Tailwind + InjectManifest PWA + localApiMiddleware
    ├── api/
    │   ├── _lib/geminiService.ts     # Shared server-only Gemini REST client & validators
    │   ├── parse-receipt.ts          # POST /api/parse-receipt handler
    │   └── ai-insights.ts            # POST /api/ai-insights handler
    └── src/
        ├── sw.ts                     # Workbox precache + /share-target IndexedDB handler
        ├── config/appConfig.ts       # Constants & localStorage key registry
        ├── types/finance.ts          # Domain, API, queue, and split types
        ├── context/
        │   ├── contextStore.ts       # Typed React context interfaces & hooks
        │   ├── AppContext.tsx        # Theme, privacy mode, cloud credentials, PWA install
        │   ├── SecurityContext.tsx   # PIN, WebAuthn biometrics, auto-lock state
        │   └── FinanceContext.tsx    # Optimistic ledger, sync orchestration, share inbox
        ├── services/
        │   ├── api.ts                # Apps Script text/plain CORS-safe HTTP client
        │   ├── auth.ts               # Salted SHA-256 PIN vault, lockout, WebAuthn, reset
        │   ├── syncEngine.ts         # Persistence, queue coalescing & flush logic
        │   ├── shareInbox.ts         # IndexedDB bridge between SW and UI
        │   └── aiClient.ts           # Frontend client for /api/parse-receipt & /api/ai-insights
        ├── utils/
        │   ├── istDate.ts            # Asia/Kolkata date/time/month helpers
        │   ├── financeCalc.ts        # Metrics, category health, split & AI stats aggregator
        │   ├── categoryDetector.ts   # Keyword/phrase classifier
        │   ├── categoryMeta.ts       # Category icons & short labels
        │   ├── imageCompress.ts      # Canvas resize (1024px) + JPEG (0.78) compressor
        │   ├── voiceParser.ts        # en-IN Web Speech wrapper + Hinglish/English parser
        │   ├── smsParser.ts          # Offline bank/UPI SMS parser + AI fallback
        │   ├── csvExport.ts          # RFC-4180 CSV exporter with formula neutralization
        │   ├── format.ts             # INR formatting helpers
        │   └── haptics.ts            # Mobile vibration feedback helpers
        ├── components/               # LockScreen, SetupVaultScreen, PinPad, TopBar, BottomNav,
        │                             # QuickAddSheet, EditTransactionSheet, SplitBillSection,
        │                             # TransactionRow, Amount, AnimatedAmount, BrandLogo, Toast
        └── pages/                    # HomePage, HistoryPage, PocketPage, SettingsPage
```

---

## 4. Security Architecture Summary

1. **Zero Exposed AI Keys:** `GEMINI_API_KEY` is stored strictly server-side (Vercel Environment Variables in production; optional git-ignored `.env.local` for localhost dev). Never prefixed with `VITE_`; verified absent from compiled `dist/` artifacts.
2. **Header Auth & CORS-Safe Backend Calls:** Gemini calls send `x-goog-api-key` header (not URL query params); Google Apps Script writes use `Content-Type: text/plain;charset=utf-8` with `API_SECRET` validated against `PropertiesService`.
3. **Spreadsheet Formula Injection Protection:** Both Apps Script (`Code.gs` -> `protectFormulaCell_`) and CSV export (`csvExport.ts` -> `sanitizeCsvCell`) neutralize leading `=`, `+`, `-`, `@`, `\t`, `\r` across notes, payment modes, and `Split_With`.
4. **Local Vault Gate:** Salted SHA-256 4-digit PIN, 5-attempt lockout, optional WebAuthn biometrics, auto-lock on backgrounding, and privacy amount masking. Incoming Web Share payloads wait safely in IndexedDB until unlock.

---

## 5. Verification & Live Operational Status

- **Automated Checks Passing (Pre-Push Build & Suite Verification):**
  - `npx tsc --noEmit` (`0` errors)
  - `npm run lint` (`oxlint`: `0` warnings, `0` errors across 46 files)
  - `npm run build` (Client + `dist/sw.js` `injectManifest` ES build precaching 17 entries, `598.24 KiB`)
  - `run_phase5_tests.mjs` (voice, SMS, split metrics, CSV, Gemini validation/mocking, secret scan of `dist/`, live Vite middleware routes)
  - `verify_gas_backend.mjs` + `backend/test-api.mjs` (`9/9` checks against GAS V8 mock)
- **Live End-to-End Confirmation (User Verified on Vercel Deployment):**
  - Cloud Excel Google Sheet sync/retrieval working properly
  - Vercel Environment Variable setup for `GEMINI_API_KEY` working properly
  - AI screenshot scanning, AI voice input, and SMS/chat text parsing all verified working live
- **Git / GitHub & Deployment Status:**
  - **Repository:** https://github.com/BhushanC23/KharchOS (`main`, commit `3de4762`, zero secrets tracked; `.env.local` remains strictly local & git-ignored). Note: this `PROJECT_PROGRESS.md` file in the workspace root is untracked locally unless committed if desired.
  - **Live App:** https://kharchos.vercel.app/
