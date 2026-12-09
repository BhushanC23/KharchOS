import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Camera,
  CheckCircle2,
  Cloud,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Fingerprint,
  KeyRound,
  Loader2,
  Lock,
  Moon,
  Plus,
  RotateCcw,
  Shield,
  Smartphone,
  Sparkles,
  Sun,
  X,
  AlertCircle,
} from 'lucide-react';
import {
  APP_NAME,
  APP_VERSION,
  AUTO_LOCK_OPTIONS,
  CURRENCY_SYMBOL,
  FEATURES,
  PIN_LENGTH,
} from '../config/appConfig';
import { useApp, useFinance, useSecurity } from '../context/contextStore';
import {
  clearGeminiSettings,
  getGeminiSettings,
  saveGeminiSettings,
  testGeminiConnection,
} from '../services/aiClient';
import { DEFAULT_GEMINI_MODEL } from '../shared/geminiShared';
import { getLockoutRemainingMs, verifyPin } from '../services/auth';
import type { TransactionType } from '../types/finance';
import { downloadMonthCsv } from '../utils/csvExport';
import { getUserInitial } from '../utils/format';
import { haptics } from '../utils/haptics';
import { formatMonthYearLabel } from '../utils/istDate';
import { PinPad } from '../components/security/PinPad';

type ChangePinStage = 'current' | 'next' | 'confirm';

export function SettingsPage() {
  const {
    theme,
    setTheme,
    privacyMode,
    setPrivacyMode,
    gasUrl,
    apiSecret,
    connectionStatus,
    connectionMeta,
    highlightCloudCard,
    clearCloudHighlight,
    testAndSaveConnection,
    isStandalonePwa,
    canInstallPwa,
    promptInstallPwa,
    isIosBrowser,
    openIosInstallSheet,
    profileAvatar,
    userName,
    userSubtitle,
    openProfileSheet,
  } = useApp();

  const {
    biometricSupported,
    biometricEnabled,
    autoLockMs,
    enableBiometricUnlock,
    disableBiometricUnlock,
    changePin,
    updateAutoLockMs,
    lockNow,
  } = useSecurity();

  const {
    syncNow,
    sheetUrl,
    selectedMonth,
    selectedMetrics,
    budget,
    quickPresets,
    addQuickPreset,
    deleteQuickPreset,
    resetQuickPresets,
    showToast,
  } = useFinance();

  // Quick-Add Preset form state
  const [presetFormOpen, setPresetFormOpen] = useState(false);
  const [presetLabel, setPresetLabel] = useState('');
  const [presetAmount, setPresetAmount] = useState('');
  const [presetType, setPresetType] = useState<TransactionType>('Expense');
  const [presetCategory, setPresetCategory] = useState('Mess & Food');
  const [presetError, setPresetError] = useState<string | null>(null);

  const presetCategories = useMemo(() => {
    const active = budget.categories
      .filter((c) => c.type === presetType && c.active && c.key !== 'Savings_Target')
      .map((c) => c.key);
    if (active.length > 0) return active;
    return presetType === 'Investment'
      ? ['Investments']
      : ['Mess & Food', 'Daily & Travel', 'PG & Rent', 'Essentials & Misc'];
  }, [budget.categories, presetType]);

  // Cloud Connection form state
  const [urlInput, setUrlInput] = useState(gasUrl);
  const [secretInput, setSecretInput] = useState(apiSecret);
  const [showSecret, setShowSecret] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [cloudFeedback, setCloudFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Direct Gemini AI key form state (on-device BYOK)
  const initialGemini = useMemo(() => getGeminiSettings(), []);
  const [savedGeminiKey, setSavedGeminiKey] = useState(initialGemini.apiKey);
  const [geminiKeyInput, setGeminiKeyInput] = useState(initialGemini.apiKey);
  const [geminiModelInput, setGeminiModelInput] = useState(
    initialGemini.model || DEFAULT_GEMINI_MODEL
  );
  const [showGeminiKey, setShowGeminiKey] = useState(false);
  const [isTestingGemini, setIsTestingGemini] = useState(false);
  const [geminiFeedback, setGeminiFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const cloudCardRef = useRef<HTMLElement | null>(null);

  // Security UI state
  const [bioMessage, setBioMessage] = useState<string | null>(null);
  const [isTogglingBio, setIsTogglingBio] = useState(false);
  const [pinChangedNotice, setPinChangedNotice] = useState<string | null>(null);

  // Change PIN modal state
  const [changePinOpen, setChangePinOpen] = useState(false);
  const [pinStage, setPinStage] = useState<ChangePinStage>('current');
  const [currentPin, setCurrentPin] = useState('');
  const [nextPin, setNextPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinShakeKey, setPinShakeKey] = useState(0);
  const [isUpdatingPin, setIsUpdatingPin] = useState(false);

  // Scroll and highlight Cloud Card when jumped from TopBar Sync Pill.
  useEffect(() => {
    if (!highlightCloudCard) return;
    cloudCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const timer = window.setTimeout(() => {
      clearCloudHighlight();
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [highlightCloudCard, clearCloudHighlight]);

  const handleSaveAndTest = async (e: FormEvent) => {
    e.preventDefault();
    haptics.light();
    setIsTesting(true);
    setCloudFeedback(null);

    try {
      const res = await testAndSaveConnection(urlInput, secretInput);
      if (res.ok) {
        haptics.success();
        setCloudFeedback({
          type: 'success',
          message: `Connected to "${res.data.sheetName}" (v${res.data.version})`,
        });
        // Flush any queued offline entries & pull latest Sheet dashboard immediately.
        void syncNow({
          gasUrl: urlInput.trim(),
          apiSecret: secretInput.trim(),
        });
      } else {
        haptics.error();
        setCloudFeedback({
          type: 'error',
          message:
            res.code === 401
              ? '401 Unauthorized — enter API_SECRET from Apps Script Script Properties (not the Web App deployment ID).'
              : res.error,
        });
      }
    } finally {
      setIsTesting(false);
    }
  };

  const handleSaveAndTestGemini = async (e: FormEvent) => {
    e.preventDefault();
    haptics.light();
    setGeminiFeedback(null);

    const trimmedKey = geminiKeyInput.trim();
    if (!trimmedKey) {
      haptics.error();
      setGeminiFeedback({
        type: 'error',
        message: 'Paste your Gemini API key first (or tap Clear to use server env).',
      });
      return;
    }

    setIsTestingGemini(true);
    try {
      const res = await testGeminiConnection(trimmedKey, geminiModelInput);
      if (res.ok) {
        const saved = saveGeminiSettings(trimmedKey, res.data.model);
        setSavedGeminiKey(saved.apiKey);
        setGeminiKeyInput(saved.apiKey);
        setGeminiModelInput(saved.model);
        haptics.success();
        setGeminiFeedback({
          type: 'success',
          message: `Connected! Model "${saved.model}" saved on this device.`,
        });
        showToast({
          title: 'Gemini AI connected',
          subtitle: `Using ${saved.model} on device`,
          tone: 'success',
        });
      } else {
        haptics.error();
        setGeminiFeedback({
          type: 'error',
          message: res.error,
        });
      }
    } finally {
      setIsTestingGemini(false);
    }
  };

  const handleClearGemini = () => {
    haptics.light();
    clearGeminiSettings();
    setSavedGeminiKey('');
    setGeminiKeyInput('');
    setGeminiModelInput(DEFAULT_GEMINI_MODEL);
    setGeminiFeedback(null);
    showToast({
      title: 'Device Gemini key cleared',
      subtitle: 'Reverted to server /api config',
      tone: 'info',
    });
  };

  const handleBiometricToggle = async () => {
    if (!biometricSupported || isTogglingBio) return;
    setBioMessage(null);
    if (biometricEnabled) {
      disableBiometricUnlock();
      setBioMessage('Fingerprint unlock disabled.');
      return;
    }

    setIsTogglingBio(true);
    try {
      const res = await enableBiometricUnlock();
      if (res.ok) {
        setBioMessage('Fingerprint unlock enabled.');
      } else {
        setBioMessage(res.error ?? 'Could not enable fingerprint unlock.');
      }
    } finally {
      setIsTogglingBio(false);
    }
  };

  const openChangePinModal = () => {
    haptics.light();
    setPinStage('current');
    setCurrentPin('');
    setNextPin('');
    setConfirmPin('');
    setPinError(null);
    setPinChangedNotice(null);
    setChangePinOpen(true);
  };

  const handleModalDigit = useCallback(
    (d: string) => {
      if (isUpdatingPin) return;
      setPinError(null);
      if (pinStage === 'current') {
        setCurrentPin((p) => (p.length < PIN_LENGTH ? p + d : p));
      } else if (pinStage === 'next') {
        setNextPin((p) => (p.length < PIN_LENGTH ? p + d : p));
      } else {
        setConfirmPin((p) => (p.length < PIN_LENGTH ? p + d : p));
      }
    },
    [isUpdatingPin, pinStage]
  );

  const handleModalBackspace = useCallback(() => {
    if (isUpdatingPin) return;
    setPinError(null);
    if (pinStage === 'current') {
      setCurrentPin((p) => p.slice(0, -1));
    } else if (pinStage === 'next') {
      setNextPin((p) => p.slice(0, -1));
    } else {
      setConfirmPin((p) => p.slice(0, -1));
    }
  }, [isUpdatingPin, pinStage]);

  // Step 1: verify current PIN.
  useEffect(() => {
    if (!changePinOpen || pinStage !== 'current' || currentPin.length !== PIN_LENGTH) return;
    let cancelled = false;
    const check = async () => {
      const lockRem = getLockoutRemainingMs();
      if (lockRem > 0) {
        setPinError(`Locked for ${Math.ceil(lockRem / 1000)}s due to wrong attempts.`);
        setPinShakeKey((k) => k + 1);
        setCurrentPin('');
        return;
      }
      setIsUpdatingPin(true);
      try {
        const res = await verifyPin(currentPin);
        if (cancelled) return;
        if (res.ok) {
          haptics.light();
          setPinError(null);
          setPinStage('next');
        } else {
          haptics.error();
          setPinShakeKey((k) => k + 1);
          setPinError(res.error ?? 'Incorrect current PIN.');
          setCurrentPin('');
        }
      } finally {
        if (!cancelled) setIsUpdatingPin(false);
      }
    };
    const timer = window.setTimeout(() => void check(), 100);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [changePinOpen, pinStage, currentPin]);

  // Step 2: capture new PIN -> advance to confirm.
  useEffect(() => {
    if (!changePinOpen || pinStage !== 'next' || nextPin.length !== PIN_LENGTH) return;
    const timer = window.setTimeout(() => {
      setPinError(null);
      setPinStage('confirm');
    }, 120);
    return () => window.clearTimeout(timer);
  }, [changePinOpen, pinStage, nextPin]);

  // Step 3: confirm new PIN and save.
  useEffect(() => {
    if (!changePinOpen || pinStage !== 'confirm' || confirmPin.length !== PIN_LENGTH) return;
    let cancelled = false;
    const applyChange = async () => {
      if (confirmPin !== nextPin) {
        haptics.error();
        setPinShakeKey((k) => k + 1);
        setPinError('New PINs do not match. Re-enter confirmation.');
        setConfirmPin('');
        return;
      }
      setIsUpdatingPin(true);
      try {
        const res = await changePin(currentPin, nextPin);
        if (cancelled) return;
        if (res.ok) {
          setChangePinOpen(false);
          setPinChangedNotice('4-digit PIN updated.');
        } else {
          setPinShakeKey((k) => k + 1);
          setPinError(res.error ?? 'Could not update PIN.');
        }
      } finally {
        if (!cancelled) setIsUpdatingPin(false);
      }
    };
    const timer = window.setTimeout(() => void applyChange(), 120);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [changePinOpen, pinStage, confirmPin, nextPin, currentPin, changePin]);

  const handleExportCsv = () => {
    haptics.success();
    downloadMonthCsv(selectedMetrics.transactions, selectedMonth);
    showToast({
      title: `Exported KharchOS_${selectedMonth}.csv`,
      subtitle: `${selectedMetrics.transactions.length} transactions`,
      tone: 'success',
    });
  };

  const handleAddPresetSubmit = (e: FormEvent) => {
    e.preventDefault();
    setPresetError(null);
    const trimmedLabel = presetLabel.trim();
    const numAmount = Number(presetAmount);
    if (!trimmedLabel) {
      haptics.error();
      setPresetError('Enter a short chip label (e.g. "Coffee ₹40").');
      return;
    }
    if (!Number.isFinite(numAmount) || numAmount <= 0 || numAmount > 10_000_000) {
      haptics.error();
      setPresetError('Amount must be > 0 and <= 1,00,00,000.');
      return;
    }
    addQuickPreset({
      label: trimmedLabel.includes(CURRENCY_SYMBOL)
        ? trimmedLabel
        : `${trimmedLabel} ${CURRENCY_SYMBOL}${numAmount}`,
      amount: Math.round(numAmount * 100) / 100,
      type: presetType,
      category: presetCategory,
      note: trimmedLabel.replace(/₹\s*\d+(\.\d+)?/g, '').trim() || presetCategory,
      payment_mode: 'UPI',
    });
    setPresetLabel('');
    setPresetAmount('');
    setPresetFormOpen(false);
  };

  const activePinValue =
    pinStage === 'current' ? currentPin : pinStage === 'next' ? nextPin : confirmPin;
  const userInitial = getUserInitial(userName);

  return (
    <div className="space-y-4">
      {/* 0. Account Profile Card */}
      <section className="rounded-3xl bento-card p-5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={openProfileSheet}
            aria-label="Edit profile"
            className="relative w-14 h-14 rounded-full bg-surface-elevated border border-subtle overflow-hidden flex items-center justify-center text-lg font-extrabold text-accent shrink-0 cursor-pointer hover:border-accent/60 transition-colors"
          >
            {profileAvatar ? (
              <img
                src={profileAvatar}
                alt={userName}
                className="w-full h-full object-cover"
              />
            ) : (
              userInitial
            )}
            <span className="absolute bottom-0 right-0 w-5 h-5 rounded-full bg-accent text-accent-ink flex items-center justify-center shadow-xs">
              <Camera className="w-2.5 h-2.5" strokeWidth={2.5} />
            </span>
          </button>

          <div className="min-w-0">
            <h2 className="text-sm font-bold text-ink truncate">{userName}</h2>
            <p className="text-[11px] text-ink-muted truncate">
              {userSubtitle || (profileAvatar ? 'Custom profile photo active' : 'Tap to edit name & photo')}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={openProfileSheet}
          className="px-3.5 py-2 rounded-2xl bg-accent/15 border border-accent/30 text-accent text-xs font-bold flex items-center gap-1.5 shrink-0 hover:bg-accent/20 cursor-pointer"
        >
          <Camera className="w-3.5 h-3.5" />
          <span>Edit Profile</span>
        </button>
      </section>

      {/* 1. Cloud Excel Connection Card */}
      <section
        ref={cloudCardRef}
        className={`rounded-3xl bento-card p-5 transition-all duration-300 ${
          highlightCloudCard ? 'ring-2 ring-accent' : ''
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-accent/15 text-accent flex items-center justify-center shrink-0">
              <Cloud className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-ink">Cloud Excel Connection</h2>
              <p className="text-[11px] text-ink-muted">
                Google Apps Script Web App backend
              </p>
            </div>
          </div>

          {connectionStatus === 'online' && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-accent/15 text-accent text-[11px] font-semibold shrink-0">
              <CheckCircle2 className="w-3 h-3" />
              Verified
            </span>
          )}
        </div>

        <form onSubmit={(e) => void handleSaveAndTest(e)} className="mt-4 space-y-3">
          <div>
            <label
              htmlFor="gas-url-input"
              className="block text-xs font-semibold text-ink-muted mb-1.5"
            >
              Apps Script Web App URL
            </label>
            <input
              id="gas-url-input"
              type="url"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://script.google.com/macros/s/.../exec"
              autoComplete="off"
              spellCheck={false}
              className="w-full h-11 px-3.5 rounded-2xl bg-surface-elevated border border-subtle text-xs font-mono-nums text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent"
            />
          </div>

          <div>
            <label
              htmlFor="api-secret-input"
              className="block text-xs font-semibold text-ink-muted mb-1.5"
            >
              API Secret
            </label>
            <div className="relative">
              <input
                id="api-secret-input"
                type={showSecret ? 'text' : 'password'}
                value={secretInput}
                onChange={(e) => setSecretInput(e.target.value)}
                placeholder="Paste your Script Property API_SECRET"
                autoComplete="off"
                spellCheck={false}
                className="w-full h-11 pl-3.5 pr-11 rounded-2xl bg-surface-elevated border border-subtle text-xs font-mono-nums text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent"
              />
              <button
                type="button"
                onClick={() => {
                  haptics.light();
                  setShowSecret((s) => !s);
                }}
                aria-label={showSecret ? 'Hide API Secret' : 'Show API Secret'}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-xl flex items-center justify-center text-ink-muted hover:text-ink cursor-pointer"
              >
                {showSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={isTesting}
            className="w-full py-3 px-4 rounded-2xl bg-accent text-accent-ink font-bold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-60 cursor-pointer"
          >
            {isTesting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Testing Connection...</span>
              </>
            ) : (
              <span>Save &amp; Test Connection</span>
            )}
          </button>
        </form>

        {/* Live connection feedback */}
        {cloudFeedback?.type === 'error' && (
          <div className="mt-3 p-3 rounded-2xl bg-danger/12 border border-danger/25 text-xs text-danger flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{cloudFeedback.message}</span>
          </div>
        )}

        {connectionStatus === 'online' && connectionMeta.sheetName && (
          <div className="mt-3 p-3.5 rounded-2xl bg-accent/10 border border-accent/25 text-xs space-y-1">
            <div className="flex items-center gap-1.5 font-semibold text-accent">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Connected: {connectionMeta.sheetName}</span>
            </div>
            {connectionMeta.serverTimeIST && (
              <p className="text-[11px] text-ink-muted font-mono-nums">
                IST Server Time: {connectionMeta.serverTimeIST}
                {connectionMeta.version ? ` · v${connectionMeta.version}` : ''}
              </p>
            )}
          </div>
        )}

        {!cloudFeedback && connectionStatus === 'error' && connectionMeta.lastError && (
          <div className="mt-3 p-3 rounded-2xl bg-danger/12 border border-danger/25 text-xs text-danger flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{connectionMeta.lastError}</span>
          </div>
        )}
      </section>

      {/* 1.5 Direct Gemini AI Connection Card */}
      <section className="rounded-3xl bento-card p-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-accent/15 text-accent flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-ink">Gemini AI Key</h2>
              <p className="text-[11px] text-ink-muted">
                Direct scan, SMS parse &amp; insights (zero server setup)
              </p>
            </div>
          </div>

          {savedGeminiKey ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-accent/15 text-accent text-[11px] font-semibold shrink-0">
              <CheckCircle2 className="w-3 h-3" />
              On Device
            </span>
          ) : (
            <span className="px-2.5 py-1 rounded-full bg-surface-elevated border border-subtle text-[11px] font-semibold text-ink-muted shrink-0">
              Server Fallback
            </span>
          )}
        </div>

        <form onSubmit={(e) => void handleSaveAndTestGemini(e)} className="mt-4 space-y-3">
          <div>
            <label
              htmlFor="gemini-api-key-input"
              className="block text-xs font-semibold text-ink-muted mb-1.5"
            >
              Gemini API Key
            </label>
            <div className="relative">
              <input
                id="gemini-api-key-input"
                type={showGeminiKey ? 'text' : 'password'}
                value={geminiKeyInput}
                onChange={(e) => setGeminiKeyInput(e.target.value)}
                placeholder="Paste your Google AI Studio / Gemini key"
                autoComplete="off"
                spellCheck={false}
                className="w-full h-11 pl-3.5 pr-11 rounded-2xl bg-surface-elevated border border-subtle text-xs font-mono-nums text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent"
              />
              <button
                type="button"
                onClick={() => {
                  haptics.light();
                  setShowGeminiKey((s) => !s);
                }}
                aria-label={showGeminiKey ? 'Hide Gemini Key' : 'Show Gemini Key'}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-xl flex items-center justify-center text-ink-muted hover:text-ink cursor-pointer"
              >
                {showGeminiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="gemini-model-input"
              className="block text-xs font-semibold text-ink-muted mb-1.5"
            >
              Gemini Model
            </label>
            <input
              id="gemini-model-input"
              type="text"
              list="gemini-model-options"
              value={geminiModelInput}
              onChange={(e) => setGeminiModelInput(e.target.value)}
              placeholder={DEFAULT_GEMINI_MODEL}
              autoComplete="off"
              spellCheck={false}
              className="w-full h-11 px-3.5 rounded-2xl bg-surface-elevated border border-subtle text-xs font-mono-nums text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent"
            />
            <datalist id="gemini-model-options">
              <option value="gemini-3.5-flash-lite" />
              <option value="gemini-2.5-flash-lite" />
              <option value="gemini-3-flash-preview" />
            </datalist>
            <p className="mt-1 text-[11px] text-ink-muted">
              Stored locally on this device only. Recommended: <span className="font-mono-nums text-ink">{DEFAULT_GEMINI_MODEL}</span>
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={isTestingGemini}
              className="flex-1 py-3 px-4 rounded-2xl bg-accent text-accent-ink font-bold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-60 cursor-pointer"
            >
              {isTestingGemini ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Testing Gemini...</span>
                </>
              ) : (
                <span>Save &amp; Test Gemini Key</span>
              )}
            </button>

            {savedGeminiKey && (
              <button
                type="button"
                onClick={handleClearGemini}
                className="py-3 px-3.5 rounded-2xl bg-surface-elevated border border-subtle text-xs font-semibold text-ink-muted hover:text-ink cursor-pointer shrink-0"
              >
                Clear
              </button>
            )}
          </div>
        </form>

        {geminiFeedback?.type === 'error' && (
          <div className="mt-3 p-3 rounded-2xl bg-danger/12 border border-danger/25 text-xs text-danger flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{geminiFeedback.message}</span>
          </div>
        )}

        {geminiFeedback?.type === 'success' && (
          <div className="mt-3 p-3 rounded-2xl bg-accent/10 border border-accent/25 text-xs text-accent flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{geminiFeedback.message}</span>
          </div>
        )}
      </section>

      {/* 2. Security Section */}
      <section className="rounded-3xl bento-card p-5 space-y-4">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-2xl bg-surface-elevated border border-subtle text-accent flex items-center justify-center shrink-0">
            <Shield className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-ink">Security &amp; Vault</h2>
            <p className="text-[11px] text-ink-muted">
              Biometrics, PIN protection &amp; auto-lock
            </p>
          </div>
        </div>

        {/* Fingerprint Unlock Toggle */}
        <div className="flex items-center justify-between gap-3 py-1">
          <div className="flex items-center gap-3 min-w-0">
            <Fingerprint className="w-5 h-5 text-ink-muted shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-ink">Fingerprint Unlock</p>
              <p className="text-[11px] text-ink-muted truncate">
                {biometricSupported
                  ? 'Hardware WebAuthn verification'
                  : 'No platform sensor detected here'}
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={biometricEnabled}
            disabled={!biometricSupported || isTogglingBio}
            onClick={() => void handleBiometricToggle()}
            className={`w-12 h-7 rounded-full p-1 transition-colors flex items-center shrink-0 cursor-pointer disabled:opacity-40 ${
              biometricEnabled ? 'bg-accent justify-end' : 'bg-surface-elevated border border-subtle justify-start'
            }`}
          >
            <motion.span
              layout
              transition={{ type: 'spring', stiffness: 500, damping: 32 }}
              className={`w-5 h-5 rounded-full ${
                biometricEnabled ? 'bg-accent-ink' : 'bg-ink-muted'
              }`}
            />
          </button>
        </div>

        {bioMessage && (
          <p className="text-xs text-ink-muted bg-surface-elevated rounded-xl px-3 py-2">
            {bioMessage}
          </p>
        )}

        {/* Auto-Lock Timer Selector */}
        <div className="pt-1 border-t border-subtle">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-ink">Auto-Lock After Hidden</span>
            <span className="text-[11px] text-ink-muted">On tab/app switch</span>
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            {AUTO_LOCK_OPTIONS.map((opt) => {
              const selected = autoLockMs === opt.valueMs;
              return (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => updateAutoLockMs(opt.valueMs)}
                  className={`py-2 px-1 rounded-xl text-[11px] font-semibold transition-colors cursor-pointer ${
                    selected
                      ? 'bg-accent text-accent-ink'
                      : 'bg-surface-elevated text-ink-muted hover:text-ink border border-subtle'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Change PIN + Lock Now */}
        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            onClick={openChangePinModal}
            className="py-2.5 px-3 rounded-2xl bg-surface-elevated border border-subtle text-xs font-semibold text-ink flex items-center justify-center gap-1.5 hover:opacity-90 cursor-pointer"
          >
            <KeyRound className="w-3.5 h-3.5 text-accent" />
            <span>Change PIN</span>
          </button>

          <button
            type="button"
            onClick={lockNow}
            className="py-2.5 px-3 rounded-2xl bg-surface-elevated border border-subtle text-xs font-semibold text-ink flex items-center justify-center gap-1.5 hover:opacity-90 cursor-pointer"
          >
            <Lock className="w-3.5 h-3.5 text-warning" />
            <span>Lock Now</span>
          </button>
        </div>

        {pinChangedNotice && (
          <p className="text-xs font-medium text-accent">{pinChangedNotice}</p>
        )}
      </section>

      {/* 3. Appearance Section */}
      <section className="rounded-3xl bento-card p-5 space-y-4">
        <h2 className="text-sm font-bold text-ink">Appearance</h2>

        <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-surface-elevated border border-subtle">
          <button
            type="button"
            onClick={() => {
              haptics.light();
              setTheme('dark');
            }}
            className={`py-2.5 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
              theme === 'dark'
                ? 'bg-accent text-accent-ink'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            <Moon className="w-3.5 h-3.5" />
            <span>Obsidian Dark</span>
          </button>

          <button
            type="button"
            onClick={() => {
              haptics.light();
              setTheme('light');
            }}
            className={`py-2.5 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
              theme === 'light'
                ? 'bg-accent text-accent-ink'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            <Sun className="w-3.5 h-3.5" />
            <span>Paper Light</span>
          </button>
        </div>

        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-ink">Privacy Mode Default</p>
            <p className="text-[11px] text-ink-muted">
              Mask ₹ currency values across the app
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={privacyMode}
            onClick={() => {
              haptics.light();
              setPrivacyMode(!privacyMode);
            }}
            className={`w-12 h-7 rounded-full p-1 transition-colors flex items-center shrink-0 cursor-pointer ${
              privacyMode ? 'bg-accent justify-end' : 'bg-surface-elevated border border-subtle justify-start'
            }`}
          >
            <motion.span
              layout
              transition={{ type: 'spring', stiffness: 500, damping: 32 }}
              className={`w-5 h-5 rounded-full ${
                privacyMode ? 'bg-accent-ink' : 'bg-ink-muted'
              }`}
            />
          </button>
        </div>
      </section>

      {/* 3.5 Live Cloud Sheet & Offline CSV Export */}
      <section className="rounded-3xl bento-card p-5 space-y-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-2xl bg-surface-elevated border border-subtle text-accent flex items-center justify-center shrink-0">
            <FileSpreadsheet className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-ink">Data &amp; Export</h2>
            <p className="text-[11px] text-ink-muted">
              Open live Google Sheet or download CSV offline
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          {sheetUrl ? (
            <a
              href={sheetUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => haptics.light()}
              className="py-2.5 px-3 rounded-2xl bg-accent/15 border border-accent/30 text-accent text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-accent/20"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Open Live Sheet</span>
            </a>
          ) : (
            <button
              type="button"
              disabled
              className="py-2.5 px-3 rounded-2xl bg-surface-elevated border border-subtle text-xs font-semibold text-ink-muted opacity-50 flex items-center justify-center gap-1.5"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Open Live Sheet</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleExportCsv}
            className="py-2.5 px-3 rounded-2xl bg-surface-elevated border border-subtle text-xs font-bold text-ink flex items-center justify-center gap-1.5 hover:opacity-90 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-accent" />
            <span>Export {formatMonthYearLabel(selectedMonth)} CSV</span>
          </button>
        </div>
      </section>

      {/* 3.75 Quick-Add Chips Manager */}
      <section className="rounded-3xl bento-card p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-ink">Quick-Add Chips</h2>
            <p className="text-[11px] text-ink-muted">
              1-tap presets shown in Quick-Add sheet
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={resetQuickPresets}
              title="Reset default chips"
              className="w-8 h-8 rounded-xl bg-surface-elevated border border-subtle flex items-center justify-center text-ink-muted hover:text-ink cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => {
                haptics.light();
                setPresetFormOpen((o) => !o);
                setPresetError(null);
              }}
              className="px-2.5 py-1.5 rounded-xl bg-accent text-accent-ink text-xs font-bold flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={2.5} />
              <span>Add Chip</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {quickPresets.map((preset) => (
            <span
              key={preset.id}
              className="inline-flex items-center gap-1.5 pl-3 pr-1.5 py-1 rounded-full bg-surface-elevated border border-subtle text-xs font-semibold text-ink"
            >
              <span>{preset.label}</span>
              <button
                type="button"
                onClick={() => deleteQuickPreset(preset.id)}
                aria-label={`Remove ${preset.label}`}
                className="w-5 h-5 rounded-full hover:bg-danger/15 hover:text-danger flex items-center justify-center text-ink-muted cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
          {quickPresets.length === 0 && (
            <p className="text-xs text-ink-muted">No quick chips configured.</p>
          )}
        </div>

        {presetFormOpen && (
          <form
            onSubmit={handleAddPresetSubmit}
            className="pt-3 border-t border-subtle space-y-2.5"
          >
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={presetLabel}
                onChange={(e) => setPresetLabel(e.target.value)}
                maxLength={32}
                placeholder="Label (e.g. Coffee)"
                className="h-9 px-3 rounded-xl bg-surface-elevated border border-subtle text-xs text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent"
              />
              <input
                type="number"
                min="1"
                max="10000000"
                step="0.01"
                inputMode="decimal"
                value={presetAmount}
                onChange={(e) => setPresetAmount(e.target.value)}
                placeholder="Amount (₹)"
                className="h-9 px-3 rounded-xl bg-surface-elevated border border-subtle text-xs font-mono-nums text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent"
              />
            </div>

            <div className={FEATURES.INVESTMENTS ? 'grid grid-cols-2 gap-2' : 'space-y-2'}>
              {FEATURES.INVESTMENTS && (
                <select
                  value={presetType}
                  onChange={(e) => {
                    const nextType = e.target.value as TransactionType;
                    setPresetType(nextType);
                    setPresetCategory(
                      nextType === 'Investment' ? 'Investments' : 'Mess & Food'
                    );
                  }}
                  aria-label="Preset type"
                  className="h-9 px-3 rounded-xl bg-surface-elevated border border-subtle text-xs font-semibold text-ink focus:outline-none focus:border-accent"
                >
                  <option value="Expense">Expense</option>
                  <option value="Investment">Investment</option>
                </select>
              )}

              <select
                value={presetCategory}
                onChange={(e) => setPresetCategory(e.target.value)}
                aria-label="Preset category"
                className="w-full h-9 px-3 rounded-xl bg-surface-elevated border border-subtle text-xs font-semibold text-ink focus:outline-none focus:border-accent"
              >
                {presetCategories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            {presetError && (
              <p className="text-xs font-medium text-danger">{presetError}</p>
            )}

            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-accent text-accent-ink text-xs font-bold cursor-pointer"
            >
              Save Chip
            </button>
          </form>
        )}
      </section>

      {/* 4. Quick Info & PWA Install Footer */}
      <footer className="rounded-3xl bento-card p-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-2xl bg-surface-elevated border border-subtle flex items-center justify-center text-ink-muted shrink-0">
            <Smartphone className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold text-ink">
              {APP_NAME} v{APP_VERSION}
            </p>
            <p className="text-[11px] text-ink-muted truncate">
              {isStandalonePwa
                ? 'Installed as Standalone PWA'
                : canInstallPwa
                  ? 'Ready to install on device'
                  : isIosBrowser
                    ? 'Add to iPhone Home Screen'
                    : 'Running in browser mode'}
            </p>
          </div>
        </div>

        {!isStandalonePwa && canInstallPwa && (
          <button
            type="button"
            onClick={() => void promptInstallPwa()}
            className="px-3.5 py-2 rounded-2xl bg-accent text-accent-ink text-xs font-bold flex items-center gap-1.5 shrink-0 active:scale-95 transition-transform cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Install App</span>
          </button>
        )}

        {!isStandalonePwa && !canInstallPwa && isIosBrowser && (
          <button
            type="button"
            onClick={openIosInstallSheet}
            className="px-3.5 py-2 rounded-2xl bg-accent text-accent-ink text-xs font-bold flex items-center gap-1.5 shrink-0 active:scale-95 transition-transform cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Install on iPhone</span>
          </button>
        )}
      </footer>

      {/* Change 4-Digit PIN Modal */}
      <AnimatePresence>
        {changePinOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-4"
          >
            <motion.div
              initial={{ y: 24, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 24, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 420, damping: 32 }}
              className="w-full max-w-[390px] bento-card rounded-3xl p-5 bg-surface"
            >
              <div className="flex items-center justify-between mb-2">
                <div>
                  <h3 className="text-base font-bold text-ink">
                    {pinStage === 'current' && 'Enter Current PIN'}
                    {pinStage === 'next' && 'Enter New 4-Digit PIN'}
                    {pinStage === 'confirm' && 'Confirm New PIN'}
                  </h3>
                  <p className="text-xs text-ink-muted">
                    {pinStage === 'current' && 'Step 1 of 3 — verify existing PIN'}
                    {pinStage === 'next' && 'Step 2 of 3 — choose new PIN'}
                    {pinStage === 'confirm' && 'Step 3 of 3 — re-enter new PIN'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setChangePinOpen(false)}
                  aria-label="Close Change PIN dialog"
                  className="w-8 h-8 rounded-full bg-surface-elevated flex items-center justify-center text-ink-muted hover:text-ink cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="h-5 text-center">
                {pinError && (
                  <span className="text-xs font-medium text-danger">{pinError}</span>
                )}
              </div>

              <PinPad
                value={activePinValue}
                disabled={isUpdatingPin}
                errorShakeKey={pinShakeKey}
                onDigit={handleModalDigit}
                onBackspace={handleModalBackspace}
              />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
