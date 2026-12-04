import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, type PanInfo } from 'framer-motion';
import {
  Camera,
  Delete,
  MessageSquareText,
  Mic,
  MicOff,
  Sparkles,
  X,
} from 'lucide-react';
import { CURRENCY_SYMBOL } from '../../config/appConfig';
import { useFinance, type QuickAddDraft } from '../../context/contextStore';
import { parseReceiptViaApi } from '../../services/aiClient';
import type { PaymentMode, QuickAddPreset, TransactionType } from '../../types/finance';
import { detectCategoryFromNote } from '../../utils/categoryDetector';
import { getCategoryVisual } from '../../utils/categoryMeta';
import { haptics } from '../../utils/haptics';
import { compressImageToJpegBase64 } from '../../utils/imageCompress';
import { getISTDate, getISTTime } from '../../utils/istDate';
import { parseSmsWithFallback } from '../../utils/smsParser';
import {
  createSpeechRecognizer,
  isSpeechRecognitionSupported,
  parseVoiceTranscript,
  type SpeechRecognitionHandle,
} from '../../utils/voiceParser';
import { SplitBillSection } from './SplitBillSection';

const MAX_AMOUNT = 10_000_000;
const KEYPAD_DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;
const PAYMENT_MODES: readonly PaymentMode[] = ['UPI', 'Cash', 'Card'] as const;

const FALLBACK_EXPENSE_CATEGORIES = [
  'Mess & Food',
  'Daily & Travel',
  'PG & Rent',
  'Essentials & Misc',
] as const;

const FALLBACK_INVESTMENT_CATEGORIES = ['Investments'] as const;

function appendAmountChar(prev: string, char: string): string {
  if (char === '.') {
    if (prev.includes('.')) return prev;
    return prev === '' ? '0.' : `${prev}.`;
  }

  if (prev === '0') {
    return char === '0' ? '0' : char;
  }

  const dotIdx = prev.indexOf('.');
  if (dotIdx !== -1 && prev.length - dotIdx > 2) {
    return prev;
  }

  const candidate = prev + char;
  const num = Number(candidate);
  if (!Number.isFinite(num) || num > MAX_AMOUNT) {
    return prev;
  }
  return candidate;
}

function formatAmountInputDisplay(raw: string): string {
  if (!raw || raw === '0') return '0';
  const [intPart, decPart] = raw.split('.');
  const formattedInt = new Intl.NumberFormat('en-IN').format(Number(intPart || '0'));
  if (decPart !== undefined) {
    return `${formattedInt}.${decPart}`;
  }
  return formattedInt;
}

interface QuickAddSheetInnerProps {
  initialType: TransactionType;
  initialDraft: QuickAddDraft | null;
  onClose: () => void;
}

function QuickAddSheetInner({ initialType, initialDraft, onClose }: QuickAddSheetInnerProps) {
  const {
    budget,
    quickPresets,
    addTransaction,
    quickAddScanning,
    showToast,
  } = useFinance();

  const expenseCategories = useMemo(() => {
    const active = budget.categories
      .filter((c) => c.type === 'Expense' && c.active)
      .map((c) => c.key);
    if (active.length === 0) return [...FALLBACK_EXPENSE_CATEGORIES];
    // Prefer Mess & Food first for rapid daily logging if present.
    return active.sort((a, b) => {
      if (a === 'Mess & Food') return -1;
      if (b === 'Mess & Food') return 1;
      return 0;
    });
  }, [budget.categories]);

  const investmentCategories = useMemo(() => {
    const active = budget.categories
      .filter((c) => c.type === 'Investment' && c.active && c.key !== 'Savings_Target')
      .map((c) => c.key);
    return active.length > 0 ? active : [...FALLBACK_INVESTMENT_CATEGORIES];
  }, [budget.categories]);

  const resolvePoolCategory = useCallback(
    (targetType: TransactionType, candidate?: string): string => {
      const pool = targetType === 'Investment' ? investmentCategories : expenseCategories;
      if (candidate && pool.includes(candidate)) {
        return candidate;
      }
      return pool[0] ?? (targetType === 'Investment' ? 'Investments' : 'Mess & Food');
    },
    [expenseCategories, investmentCategories]
  );

  const startType: TransactionType = initialDraft?.type ?? initialType;

  const [txnType, setTxnType] = useState<TransactionType>(startType);
  const [category, setCategory] = useState<string>(() =>
    resolvePoolCategory(startType, initialDraft?.category)
  );
  const [amountStr, setAmountStr] = useState<string>(() =>
    typeof initialDraft?.amount === 'number' && initialDraft.amount > 0
      ? String(initialDraft.amount)
      : '0'
  );
  const [amountBounceKey, setAmountBounceKey] = useState<number>(0);
  const [note, setNote] = useState<string>(() => (initialDraft?.note ?? '').slice(0, 200));
  const [paymentMode, setPaymentMode] = useState<PaymentMode>(
    () => initialDraft?.payment_mode ?? 'UPI'
  );
  const [manualOverride, setManualOverride] = useState<boolean>(() => Boolean(initialDraft));
  const [autoDetectedKw, setAutoDetectedKw] = useState<string | null>(null);

  // Phase 5 AI & Smart Input state
  const [overrideDate, setOverrideDate] = useState<string | undefined>(() => initialDraft?.date);
  const [overrideTime, setOverrideTime] = useState<string | undefined>(() => initialDraft?.time);
  const [draftSourceLabel, setDraftSourceLabel] = useState<string | null>(
    () => initialDraft?.sourceLabel ?? null
  );
  const [localScanning, setLocalScanning] = useState<boolean>(false);

  // Voice capture state
  const [isListening, setIsListening] = useState<boolean>(false);
  const [voiceTranscript, setVoiceTranscript] = useState<string>('');
  const speechRef = useRef<SpeechRecognitionHandle | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Inline SMS paste state
  const [showSmsBox, setShowSmsBox] = useState<boolean>(false);
  const [smsText, setSmsText] = useState<string>('');

  // Collapsible Split Bill state
  const [splitEnabled, setSplitEnabled] = useState<boolean>(false);
  const [splitTotalStr, setSplitTotalStr] = useState<string>('');
  const [splitWith, setSplitWith] = useState<string>('');

  const isBusyScanning = quickAddScanning || localScanning;

  const visibleCategories =
    txnType === 'Investment' ? investmentCategories : expenseCategories;

  const parsedAmount = Number(amountStr);
  const canSave =
    !isBusyScanning && Number.isFinite(parsedAmount) && parsedAmount > 0 && parsedAmount <= MAX_AMOUNT;

  // Abort active speech recognition if user closes sheet.
  useEffect(() => {
    return () => {
      speechRef.current?.abort();
      speechRef.current = null;
    };
  }, []);

  const handleTypeSwitch = (nextType: TransactionType) => {
    if (nextType === txnType) return;
    haptics.light();
    setTxnType(nextType);
    if (nextType === 'Investment') {
      setSplitEnabled(false);
    }
    setManualOverride(false);
    setAutoDetectedKw(null);
    setCategory(
      nextType === 'Investment'
        ? (investmentCategories[0] ?? 'Investments')
        : (expenseCategories[0] ?? 'Mess & Food')
    );
  };

  const handleCategorySelect = (cat: string) => {
    haptics.light();
    setCategory(cat);
    setManualOverride(true);
    setAutoDetectedKw(null);
  };

  const handleNoteChange = (nextNote: string) => {
    setNote(nextNote);
    if (manualOverride) return;

    const detected = detectCategoryFromNote(nextNote);
    if (!detected) {
      setAutoDetectedKw(null);
      return;
    }

    const targetPool =
      detected.type === 'Investment' ? investmentCategories : expenseCategories;
    if (targetPool.includes(detected.category)) {
      setTxnType(detected.type);
      setCategory(detected.category);
      setAutoDetectedKw(detected.matchedKeyword);
    }
  };

  const handlePresetTap = (preset: QuickAddPreset) => {
    haptics.light();
    setTxnType(preset.type);
    setCategory(preset.category);
    if (preset.type === 'Investment') {
      setSplitEnabled(false);
    }
    setAmountStr(String(preset.amount));
    setAmountBounceKey((k) => k + 1);
    setNote(preset.note);
    setPaymentMode(preset.payment_mode);
    setOverrideDate(undefined);
    setOverrideTime(undefined);
    setDraftSourceLabel(null);
    setManualOverride(true);
    setAutoDetectedKw(null);
  };

  const handleScanButtonClick = () => {
    haptics.light();
    fileInputRef.current?.click();
  };

  const handleFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setShowSmsBox(false);
    setLocalScanning(true);
    try {
      const compressed = await compressImageToJpegBase64(file, 1024, 0.78);
      const apiRes = await parseReceiptViaApi({
        imageBase64: compressed.base64,
        mimeType: compressed.mimeType,
        currentISTDate: getISTDate(),
        currentISTTime: getISTTime(),
      });

      if (!apiRes.ok) {
        haptics.error();
        showToast({
          title: 'Receipt scan failed',
          subtitle: apiRes.error,
          tone: 'error',
        });
        return;
      }

      haptics.success();
      const nextType = apiRes.data.type;
      setTxnType(nextType);
      setCategory(resolvePoolCategory(nextType, apiRes.data.category));
      if (nextType === 'Investment') {
        setSplitEnabled(false);
      }
      if (apiRes.data.amount > 0) {
        setAmountStr(String(apiRes.data.amount));
        setAmountBounceKey((k) => k + 1);
      }
      setNote(apiRes.data.note.slice(0, 200));
      setPaymentMode(apiRes.data.payment_mode);
      setOverrideDate(apiRes.data.date);
      setOverrideTime(apiRes.data.time);
      setManualOverride(true);
      setAutoDetectedKw(null);
      setDraftSourceLabel('AI Filled');
      showToast({
        title: 'Receipt scanned cleanly',
        subtitle: apiRes.data.merchant ? `Detected ${apiRes.data.merchant}` : 'Verify and tap Save',
        tone: 'success',
      });
    } catch (err) {
      haptics.error();
      showToast({
        title: 'Could not read image',
        subtitle: err instanceof Error ? err.message : 'Unsupported image format.',
        tone: 'error',
      });
    } finally {
      setLocalScanning(false);
    }
  };

  const handleVoiceToggle = () => {
    if (isListening) {
      haptics.light();
      speechRef.current?.stop();
      return;
    }

    if (!isSpeechRecognitionSupported()) {
      showToast({
        title: 'Voice input unavailable',
        subtitle: 'Browser lacks Web Speech API. Type or use Paste SMS.',
        tone: 'info',
      });
      return;
    }

    setShowSmsBox(false);
    setVoiceTranscript('');
    const handle = createSpeechRecognizer({
      onTranscript: (text, isFinal) => {
        setVoiceTranscript(text);
        const parsed = parseVoiceTranscript(text);
        if (parsed.amount && parsed.amount > 0) {
          setAmountStr(String(parsed.amount));
          setAmountBounceKey((k) => k + 1);
        }
        setTxnType(parsed.type);
        setCategory(resolvePoolCategory(parsed.type, parsed.category));
        if (parsed.type === 'Investment') {
          setSplitEnabled(false);
        }
        if (parsed.note) {
          setNote(parsed.note);
        }
        setPaymentMode(parsed.payment_mode);
        setManualOverride(true);
        setAutoDetectedKw(parsed.matchedKeyword);
        setDraftSourceLabel('Voice');
        if (isFinal) {
          haptics.success();
        }
      },
      onError: (msg) => {
        setIsListening(false);
        if (msg) {
          showToast({
            title: 'Voice capture notice',
            subtitle: msg,
            tone: 'info',
          });
        }
      },
      onEnd: () => {
        setIsListening(false);
        speechRef.current = null;
      },
    });

    if (!handle) return;
    speechRef.current = handle;
    haptics.light();
    try {
      handle.start();
      setIsListening(true);
    } catch {
      setIsListening(false);
      speechRef.current = null;
    }
  };

  const handleParseSmsSubmit = async () => {
    const trimmed = smsText.trim();
    if (!trimmed) {
      showToast({
        title: 'Paste an SMS or UPI alert',
        subtitle: 'Input box is empty.',
        tone: 'info',
      });
      return;
    }

    haptics.light();
    setLocalScanning(true);
    try {
      const res = await parseSmsWithFallback(trimmed, getISTDate(), getISTTime());
      if (!res.ok) {
        haptics.error();
        showToast({
          title: 'Could not extract SMS details',
          subtitle: res.error,
          tone: 'error',
        });
        return;
      }

      haptics.success();
      const nextType = res.data.type;
      setTxnType(nextType);
      setCategory(resolvePoolCategory(nextType, res.data.category));
      if (nextType === 'Investment') {
        setSplitEnabled(false);
      }
      if (res.data.amount && res.data.amount > 0) {
        setAmountStr(String(res.data.amount));
        setAmountBounceKey((k) => k + 1);
      }
      setNote(res.data.note.slice(0, 200));
      setPaymentMode(res.data.payment_mode);
      setOverrideDate(res.data.date ?? undefined);
      setOverrideTime(res.data.time ?? undefined);
      setManualOverride(true);
      setAutoDetectedKw(null);
      setDraftSourceLabel(res.data.source === 'ai-sms' ? 'AI Filled' : 'Auto-Parsed');
      setShowSmsBox(false);
      setSmsText('');
      showToast({
        title: 'SMS details filled',
        subtitle: res.data.source === 'ai-sms' ? 'Parsed via AI fallback' : 'Parsed locally',
        tone: 'success',
      });
    } finally {
      setLocalScanning(false);
    }
  };

  const handleKeypadChar = useCallback((char: string) => {
    haptics.light();
    setAmountStr((prev) => {
      const next = appendAmountChar(prev, char);
      return next;
    });
    setAmountBounceKey((k) => k + 1);
  }, []);

  const handleBackspace = useCallback(() => {
    haptics.light();
    setAmountStr((prev) => (prev.length <= 1 ? '0' : prev.slice(0, -1)));
    setAmountBounceKey((k) => k + 1);
  }, []);

  const handleSave = useCallback(() => {
    if (!canSave) return;

    let nextSplitTotal: number | null = null;
    if (txnType === 'Expense' && splitEnabled && splitTotalStr.trim() !== '') {
      const parsedSplit = Number(splitTotalStr);
      if (!Number.isFinite(parsedSplit) || parsedSplit <= parsedAmount || parsedSplit > MAX_AMOUNT) {
        haptics.error();
        showToast({
          title: 'Check split Total Paid',
          subtitle: 'Total Paid must be greater than your personal share.',
          tone: 'error',
        });
        return;
      }
      nextSplitTotal = parsedSplit;
    }

    addTransaction({
      amount: parsedAmount,
      type: txnType,
      category,
      note,
      payment_mode: paymentMode,
      date: overrideDate,
      time: overrideTime,
      split_total: nextSplitTotal,
      split_with: nextSplitTotal ? splitWith : '',
      split_status: nextSplitTotal ? 'Pending' : '',
    });
  }, [
    canSave,
    addTransaction,
    parsedAmount,
    txnType,
    category,
    note,
    paymentMode,
    overrideDate,
    overrideTime,
    splitEnabled,
    splitTotalStr,
    splitWith,
    showToast,
  ]);

  // Support desktop keyboard entry when not focused on text input.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }
      if (/^\d$/.test(e.key) || e.key === '.') {
        e.preventDefault();
        handleKeypadChar(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      } else if (e.key === 'Enter' && canSave) {
        e.preventDefault();
        handleSave();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, handleKeypadChar, handleBackspace, canSave, handleSave]);

  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleFilePicked}
        className="hidden"
      />

      {/* Drag handle */}
      <div className="flex justify-center pb-2 cursor-grab active:cursor-grabbing">
        <div className="w-10 h-1 rounded-full bg-ink-muted/35" />
      </div>

        {/* Top row: Expense vs Investment toggle + Close */}
        <div className="flex items-center justify-between gap-2">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-surface-elevated border border-subtle flex-1 max-w-[240px]">
            {(['Expense', 'Investment'] as const).map((typeOption) => {
              const active = txnType === typeOption;
              return (
                <button
                  key={typeOption}
                  type="button"
                  onClick={() => handleTypeSwitch(typeOption)}
                  className={`py-1.5 px-3 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                    active
                      ? 'bg-accent text-accent-ink'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {typeOption}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => {
              haptics.light();
              onClose();
            }}
            aria-label="Close Quick Add"
            className="w-8 h-8 rounded-full bg-surface-elevated border border-subtle flex items-center justify-center text-ink-muted hover:text-ink cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Smart Auto-Fill Strip */}
        <div className="mt-2.5 flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              disabled={isBusyScanning}
              onClick={handleScanButtonClick}
              className="px-2.5 py-1.5 rounded-full bg-surface-elevated border border-subtle text-[11px] font-semibold text-ink hover:border-accent/50 flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5 text-accent" />
              <span>Scan</span>
            </button>

            <button
              type="button"
              disabled={isBusyScanning}
              onClick={handleVoiceToggle}
              className={`px-2.5 py-1.5 rounded-full border text-[11px] font-semibold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer transition-colors ${
                isListening
                  ? 'bg-danger/15 border-danger/50 text-danger animate-pulse'
                  : 'bg-surface-elevated border-subtle text-ink hover:border-accent/50'
              }`}
            >
              {isListening ? (
                <MicOff className="w-3.5 h-3.5" />
              ) : (
                <Mic className="w-3.5 h-3.5 text-accent" />
              )}
              <span>{isListening ? 'Listening...' : 'Voice'}</span>
            </button>

            <button
              type="button"
              disabled={isBusyScanning}
              onClick={() => {
                haptics.light();
                setShowSmsBox((prev) => !prev);
              }}
              className={`px-2.5 py-1.5 rounded-full border text-[11px] font-semibold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer ${
                showSmsBox
                  ? 'bg-accent/15 border-accent/50 text-accent'
                  : 'bg-surface-elevated border-subtle text-ink hover:border-accent/50'
              }`}
            >
              <MessageSquareText className="w-3.5 h-3.5 text-accent" />
              <span>Paste SMS</span>
            </button>
          </div>

          {draftSourceLabel && !isBusyScanning && (
            <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-accent/15 border border-accent/30 text-accent text-[10px] font-bold">
              <Sparkles className="w-2.5 h-2.5" />
              <span>{draftSourceLabel}</span>
            </span>
          )}
        </div>

        {/* Live AI Scanning Shimmer Banner */}
        {isBusyScanning && (
          <div className="mt-2 rounded-2xl bg-accent/10 border border-accent/30 px-3 py-2 flex items-center justify-between gap-2 animate-pulse">
            <div className="flex items-center gap-2 text-xs font-semibold text-accent">
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>AI Scanning receipt details...</span>
            </div>
            <div className="w-14 h-2 rounded-full bg-accent/30" />
          </div>
        )}

        {/* Live Voice Transcript Banner */}
        {isListening && (
          <div className="mt-2 rounded-2xl bg-surface-elevated border border-accent/30 px-3 py-2 text-[11px] text-ink">
            <span className="font-bold text-accent mr-1.5">Say e.g. &quot;80 poha&quot;:</span>
            <span className="text-ink-muted">
              {voiceTranscript || 'Speak clearly in English or Hinglish...'}
            </span>
          </div>
        )}

        {/* Inline SMS / UPI Paste Drawer */}
        {showSmsBox && (
          <div className="mt-2 rounded-2xl bg-surface-elevated border border-subtle p-2.5 space-y-2">
            <textarea
              rows={2}
              value={smsText}
              onChange={(e) => setSmsText(e.target.value)}
              placeholder="Paste bank debit SMS or UPI confirmation message..."
              className="w-full rounded-xl bg-canvas border border-subtle p-2 text-xs text-ink placeholder:text-ink-muted/65 focus:outline-none focus:border-accent resize-none"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowSmsBox(false)}
                className="px-3 py-1 rounded-xl text-[11px] font-semibold text-ink-muted hover:text-ink cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isBusyScanning}
                onClick={() => void handleParseSmsSubmit()}
                className="px-3 py-1.5 rounded-xl bg-accent text-accent-ink text-[11px] font-bold disabled:opacity-50 cursor-pointer"
              >
                Extract Details
              </button>
            </div>
          </div>
        )}

        {/* Hero Amount Display */}
        <div className="py-2.5 flex flex-col items-center justify-center">
          <motion.div
            key={amountBounceKey}
            initial={{ scale: 0.96 }}
            animate={{ scale: 1 }}
            transition={{ type: 'spring', stiffness: 520, damping: 24 }}
            className="flex items-baseline gap-1 font-mono-nums"
          >
            <span className="text-2xl font-bold text-ink-muted">{CURRENCY_SYMBOL}</span>
            <span
              className={`text-[40px] leading-none font-extrabold tracking-tight ${
                canSave ? 'text-ink' : 'text-ink-muted/60'
              }`}
            >
              {formatAmountInputDisplay(amountStr)}
            </span>
          </motion.div>

          {overrideDate && (
            <button
              type="button"
              onClick={() => {
                setOverrideDate(undefined);
                setOverrideTime(undefined);
              }}
              className="mt-1 px-2.5 py-0.5 rounded-full bg-surface-elevated border border-subtle text-[10px] font-mono-nums text-ink-muted hover:text-ink cursor-pointer"
              title="Tap to reset to today's IST time"
            >
              Dated {overrideDate} {overrideTime ? `• ${overrideTime.slice(0, 5)}` : ''} ×
            </button>
          )}
        </div>

        {/* 1-Tap Frequent Preset Chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-2 no-scrollbar">
          {quickPresets.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => handlePresetTap(preset)}
              className="shrink-0 px-3 py-1.5 rounded-full bg-surface-elevated border border-subtle text-[11px] font-semibold text-ink hover:border-accent/50 active:scale-95 transition-transform cursor-pointer"
            >
              {preset.label}
            </button>
          ))}
        </div>

        {/* Category Selector Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-2.5 no-scrollbar">
          {visibleCategories.map((cat) => {
            const { Icon, shortLabel } = getCategoryVisual(cat);
            const active = category === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => handleCategorySelect(cat)}
                className={`shrink-0 px-3 py-1.5 rounded-2xl text-xs font-semibold flex items-center gap-1.5 border transition-colors cursor-pointer ${
                  active
                    ? 'bg-accent text-accent-ink border-accent'
                    : 'bg-surface-elevated text-ink-muted border-subtle hover:text-ink'
                }`}
              >
                <Icon className="w-3.5 h-3.5" strokeWidth={2} />
                <span>{shortLabel}</span>
              </button>
            );
          })}
        </div>

        {/* Note Input + 1-Tap Payment Mode Pills */}
        <div className="flex items-center gap-2 pb-2.5">
          <div className="relative flex-1 min-w-0">
            <input
              type="text"
              value={note}
              onChange={(e) => handleNoteChange(e.target.value)}
              maxLength={200}
              placeholder="Note (e.g. Poha, Auto, Blinkit...)"
              className="w-full h-10 pl-3 pr-16 rounded-2xl bg-surface-elevated border border-subtle text-xs text-ink placeholder:text-ink-muted/65 focus:outline-none focus:border-accent"
            />
            {autoDetectedKw && !manualOverride && (
              <span
                title={`Auto-detected from "${autoDetectedKw}"`}
                className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-accent/15 text-accent text-[10px] font-bold"
              >
                <Sparkles className="w-2.5 h-2.5" />
                Auto
              </span>
            )}
          </div>

          <div className="flex items-center p-1 rounded-2xl bg-surface-elevated border border-subtle shrink-0">
            {PAYMENT_MODES.map((mode) => {
              const active = paymentMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => {
                    haptics.light();
                    setPaymentMode(mode);
                  }}
                  className={`px-2 py-1 rounded-xl text-[11px] font-bold transition-colors cursor-pointer ${
                    active
                      ? 'bg-contrast text-contrast-ink'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {mode}
                </button>
              );
            })}
          </div>
        </div>

        {/* Collapsible Bill-Splitting Option (Expense only) */}
        {txnType === 'Expense' && (
          <div className="pb-2.5">
            <SplitBillSection
              enabled={splitEnabled}
              onToggle={(nextEnabled) => {
                setSplitEnabled(nextEnabled);
                if (nextEnabled && !splitTotalStr && parsedAmount > 0) {
                  setSplitTotalStr(String(parsedAmount));
                }
              }}
              totalPaidStr={splitTotalStr}
              onTotalPaidChange={setSplitTotalStr}
              myShareAmount={parsedAmount > 0 ? parsedAmount : 0}
              onMyShareChange={(share) => {
                setAmountStr(share > 0 ? String(share) : '0');
                setAmountBounceKey((k) => k + 1);
              }}
              splitWith={splitWith}
              onSplitWithChange={setSplitWith}
            />
          </div>
        )}

        {/* Custom Tactile 3x4 Numeric Keypad */}
        <div className="grid grid-cols-3 gap-2">
          {KEYPAD_DIGITS.map((digit) => (
            <motion.button
              key={digit}
              type="button"
              whileTap={{ scale: 0.94 }}
              transition={{ type: 'spring', stiffness: 520, damping: 30 }}
              onClick={() => handleKeypadChar(digit)}
              className="h-12 rounded-2xl bg-surface-elevated border border-subtle text-xl font-bold font-mono-nums text-ink hover:opacity-90 cursor-pointer"
            >
              {digit}
            </motion.button>
          ))}

          <motion.button
            type="button"
            whileTap={{ scale: 0.94 }}
            transition={{ type: 'spring', stiffness: 520, damping: 30 }}
            onClick={() => handleKeypadChar('.')}
            aria-label="Decimal point"
            className="h-12 rounded-2xl bg-surface-elevated border border-subtle text-xl font-bold font-mono-nums text-ink hover:opacity-90 cursor-pointer"
          >
            .
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.94 }}
            transition={{ type: 'spring', stiffness: 520, damping: 30 }}
            onClick={() => handleKeypadChar('0')}
            className="h-12 rounded-2xl bg-surface-elevated border border-subtle text-xl font-bold font-mono-nums text-ink hover:opacity-90 cursor-pointer"
          >
            0
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.94 }}
            transition={{ type: 'spring', stiffness: 520, damping: 30 }}
            onClick={handleBackspace}
            aria-label="Backspace"
            className="h-12 rounded-2xl bg-surface-elevated border border-subtle flex items-center justify-center text-ink-muted hover:text-ink cursor-pointer"
          >
            <Delete className="w-5 h-5" strokeWidth={2} />
          </motion.button>
        </div>

        {/* Primary Save CTA */}
        <motion.button
          type="button"
          disabled={!canSave}
          whileTap={canSave ? { scale: 0.98 } : undefined}
          onClick={handleSave}
          className="mt-3 w-full py-3.5 px-4 rounded-2xl bg-accent text-accent-ink font-extrabold text-sm flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer transition-opacity"
        >
          <span>
            Save {CURRENCY_SYMBOL}
            {canSave ? formatAmountInputDisplay(amountStr) : '0'} • {category}
          </span>
        </motion.button>
    </>
  );
}

export function QuickAddSheet() {
  const { quickAddOpen, quickAddInitialType, quickAddDraft, closeQuickAdd } = useFinance();

  const initialDraftKey = quickAddDraft
    ? `draft:${quickAddDraft.amount ?? ''}:${quickAddDraft.note ?? ''}:${quickAddDraft.date ?? ''}:${quickAddDraft.time ?? ''}`
    : 'fresh';

  const handleDragEnd = (_event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (info.offset.y > 90 || info.velocity.y > 500) {
      haptics.light();
      closeQuickAdd();
    }
  };

  return (
    <AnimatePresence>
      {quickAddOpen && (
        <motion.div
          key="quick-add-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={closeQuickAdd}
          className="fixed inset-0 z-40 bg-black/70 backdrop-blur-xs flex items-end justify-center"
        >
          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 380, damping: 34 }}
            drag="y"
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.4 }}
            onDragEnd={handleDragEnd}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Quick Add Transaction"
            className="w-full max-w-[430px] max-h-[92dvh] overflow-y-auto rounded-t-[28px] bg-surface border-t border-x border-subtle px-4 pt-2.5 pb-4 safe-bottom-dock shadow-2xl"
          >
            <QuickAddSheetInner
              key={initialDraftKey}
              initialType={quickAddInitialType}
              initialDraft={quickAddDraft}
              onClose={closeQuickAdd}
            />
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
