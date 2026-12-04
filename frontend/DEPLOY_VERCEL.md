# Deploying KharchOS Frontend to Vercel (PWA + Biometrics)

Deploy the React + Vite PWA to Vercel in under 2 minutes with zero hardcoded secrets.

---

## 1. Push & Import on Vercel
1. Push your repository to GitHub (make sure `frontend/` and `frontend/vercel.json` are committed).
2. Open [Vercel](https://vercel.com) → **Add New → Project** → import your repository.
3. Set **Root Directory** to **`frontend`**.
4. Confirm build settings (auto-detected from Vite):
   - **Framework Preset:** `Vite`
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
5. *(Optional)* Environment Variables:
   - You do **not** need to add `VITE_GAS_URL` or `VITE_API_SECRET` on Vercel—entering them inside **Settings → Cloud Excel Connection** stores them locally per device.
   - If you prefer pre-filling them for your private deployment, optionally add `VITE_GAS_URL` and `VITE_API_SECRET`.
6. Click **Deploy**.

`frontend/vercel.json` automatically configures SPA fallback rewrites and `no-cache` headers for `sw.js` and `manifest.webmanifest` so PWA updates propagate cleanly.

---

## 2. Install on Android Chrome & Enable Biometrics
1. Open your live **`https://...vercel.app`** URL in **Android Chrome**.
2. Create your local **4-digit PIN** on first launch.
3. When prompted (or later in **Settings → Security & Vault**), tap **Enable Fingerprint Unlock** to register WebAuthn platform biometrics over HTTPS.
4. Install as a full-screen standalone app:
   - Tap **Install App** in **Settings**, or open Chrome menu (`⋮`) → **Add to Home screen / Install app**.
5. Link your Phase 1 Google Apps Script backend:
   - Open **Settings → Cloud Excel Connection**.
   - Paste your Apps Script Web App `/exec` URL and `API_SECRET`.
   - Tap **Save & Test Connection** — any transactions logged offline immediately sync to your Google Sheet.
