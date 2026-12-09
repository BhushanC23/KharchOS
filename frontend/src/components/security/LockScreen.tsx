import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, Fingerprint, Lock, ReceiptText } from 'lucide-react';
import { APP_NAME, PIN_LENGTH } from '../../config/appConfig';
import { useApp, useSecurity } from '../../context/contextStore';
import { getLockoutRemainingMs } from '../../services/auth';
import { peekSharedPayload } from '../../services/shareInbox';
import { haptics } from '../../utils/haptics';
import { BrandLogo } from '../common/BrandLogo';
import { PinPad } from './PinPad';

export function LockScreen() {
  const { userName, needsProfileSetup } = useApp();
  const {
    biometricEnabled,
    unlockWithPin,
    unlockWithBiometric,
    resetVault,
  } = useSecurity();

  const [pin, setPin] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [statusTone, setStatusTone] = useState<'muted' | 'danger' | 'warning'>('muted');
  const [errorShakeKey, setErrorShakeKey] = useState(0);
  const [isVerifying, setIsVerifying] = useState(false);
  const [lockoutSeconds, setLockoutSeconds] = useState<number>(() =>
    Math.ceil(getLockoutRemainingMs() / 1000)
  );
  const [resetStage, setResetStage] = useState<0 | 1 | 2>(0);
  const [hasPendingShare, setHasPendingShare] = useState<boolean>(
    () => typeof window !== 'undefined' && window.location.search.includes('shared=1')
  );

  const autoPromptTriggeredRef = useRef(false);

  // Detect queued Web Share Target receipt without bypassing PIN/biometric lock.
  useEffect(() => {
    let mounted = true;
    const checkPendingShare = () => {
      if (typeof window !== 'undefined' && window.location.search.includes('shared=1')) {
        if (mounted) setHasPendingShare(true);
        return;
      }
      void peekSharedPayload().then((payload) => {
        if (mounted) setHasPendingShare(Boolean(payload));
      });
    };
    checkPendingShare();
    window.addEventListener('focus', checkPendingShare);
    return () => {
      mounted = false;
      window.removeEventListener('focus', checkPendingShare);
    };
  }, []);

  // Live 1s countdown while PIN brute-force lockout is active.
  useEffect(() => {
    if (lockoutSeconds <= 0) return;
    const interval = window.setInterval(() => {
      const rem = Math.ceil(getLockoutRemainingMs() / 1000);
      setLockoutSeconds(rem);
      if (rem <= 0) {
        setStatusMsg(null);
        setStatusTone('muted');
      }
    }, 500);
    return () => window.clearInterval(interval);
  }, [lockoutSeconds]);

  const triggerBiometric = useCallback(async () => {
    if (!biometricEnabled || isVerifying) return;
    setIsVerifying(true);
    setStatusMsg('Waiting for fingerprint...');
    setStatusTone('muted');
    try {
      const res = await unlockWithBiometric();
      if (!res.ok) {
        setStatusMsg(res.error ?? 'Use your 4-digit PIN.');
        setStatusTone(res.cancelled ? 'muted' : 'warning');
      }
    } finally {
      setIsVerifying(false);
    }
  }, [biometricEnabled, isVerifying, unlockWithBiometric]);

  // Automatically trigger fingerprint prompt once on mount when enabled.
  useEffect(() => {
    if (!biometricEnabled || autoPromptTriggeredRef.current) return;
    autoPromptTriggeredRef.current = true;
    const timer = window.setTimeout(() => {
      void triggerBiometric();
    }, 200);
    return () => window.clearTimeout(timer);
  }, [biometricEnabled, triggerBiometric]);

  // Verify PIN as soon as 4 digits are entered.
  useEffect(() => {
    if (pin.length !== PIN_LENGTH || lockoutSeconds > 0) return;

    let cancelled = false;
    const runVerify = async () => {
      setIsVerifying(true);
      try {
        const res = await unlockWithPin(pin);
        if (cancelled) return;
        if (!res.ok) {
          setPin('');
          setErrorShakeKey((k) => k + 1);
          setStatusMsg(res.error ?? 'Incorrect PIN');
          setStatusTone('danger');
          if (res.lockedUntilMs) {
            setLockoutSeconds(Math.ceil((res.lockedUntilMs - Date.now()) / 1000));
          }
        }
      } finally {
        if (!cancelled) setIsVerifying(false);
      }
    };

    const timer = window.setTimeout(() => {
      void runVerify();
    }, 90);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [pin, lockoutSeconds, unlockWithPin]);

  const handleDigit = useCallback(
    (digit: string) => {
      if (lockoutSeconds > 0 || isVerifying) return;
      if (statusTone === 'danger') {
        setStatusMsg(null);
      }
      setPin((prev) => (prev.length < PIN_LENGTH ? prev + digit : prev));
    },
    [lockoutSeconds, isVerifying, statusTone]
  );

  const handleBackspace = useCallback(() => {
    if (lockoutSeconds > 0 || isVerifying) return;
    setPin((prev) => prev.slice(0, -1));
  }, [lockoutSeconds, isVerifying]);

  const isLockedOut = lockoutSeconds > 0;

  return (
    <div className="min-h-[100dvh] w-full max-w-[430px] mx-auto bg-canvas text-ink flex flex-col justify-between px-6 py-8 safe-top safe-bottom-dock relative">
      {/* Greeting */}
      <div className="flex flex-col items-center text-center pt-5">
        <motion.div
          initial={{ scale: 0.9, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: 'spring', stiffness: 360, damping: 26 }}
        >
          <BrandLogo size={56} />
        </motion.div>

        <h1 className="mt-5 text-2xl font-bold tracking-tight">
          Unlock {APP_NAME}
        </h1>
        <p className="mt-1 text-sm text-ink-muted flex items-center gap-1.5">
          <Lock className="w-3.5 h-3.5 text-accent" />
          <span>
            {needsProfileSetup
              ? 'Verify to set up your profile'
              : `Hi ${userName}, verify to continue`}
          </span>
        </p>

        {hasPendingShare && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-accent/12 border border-accent/30 px-3 py-1 text-xs font-medium text-accent"
          >
            <ReceiptText className="w-3.5 h-3.5 shrink-0" />
            <span>Receipt received — unlock to review</span>
          </motion.div>
        )}
      </div>

      {/* PIN Pad */}
      <div className="flex-1 flex flex-col items-center justify-center py-4">
        <div className="h-7 flex items-center justify-center text-center px-3">
          {isLockedOut ? (
            <span className="text-xs font-semibold text-danger font-mono-nums">
              Too many attempts. Retry in {lockoutSeconds}s
            </span>
          ) : statusMsg ? (
            <span
              className={`text-xs font-medium ${
                statusTone === 'danger'
                  ? 'text-danger'
                  : statusTone === 'warning'
                    ? 'text-warning'
                    : 'text-ink-muted'
              }`}
            >
              {statusMsg}
            </span>
          ) : (
            <span className="text-xs text-ink-muted">Enter 4-digit PIN</span>
          )}
        </div>

        <PinPad
          value={pin}
          disabled={isLockedOut || isVerifying}
          errorShakeKey={errorShakeKey}
          onDigit={handleDigit}
          onBackspace={handleBackspace}
          enableKeyboard={resetStage === 0}
          leftAccessory={
            biometricEnabled ? (
              <motion.button
                type="button"
                whileTap={{ scale: 0.92 }}
                onClick={() => void triggerBiometric()}
                disabled={isVerifying}
                aria-label="Unlock with fingerprint"
                className="h-[68px] w-[68px] rounded-full bg-accent/15 border border-accent/35 text-accent flex items-center justify-center hover:bg-accent/25 active:bg-accent/25 disabled:opacity-40 cursor-pointer"
              >
                <Fingerprint className="w-7 h-7" strokeWidth={1.8} />
              </motion.button>
            ) : null
          }
        />
      </div>

      {/* Subtle Reset Vault Footer */}
      <div className="flex justify-center pb-1">
        <button
          type="button"
          onClick={() => {
            haptics.light();
            setResetStage(1);
          }}
          className="text-xs font-medium text-ink-muted hover:text-ink underline underline-offset-4 cursor-pointer py-2 px-3"
        >
          Reset Vault
        </button>
      </div>

      {/* Double-Confirmation Reset Dialog */}
      <AnimatePresence>
        {resetStage > 0 && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-4"
          >
            <motion.div
              initial={{ y: 24, opacity: 0, scale: 0.98 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={{ y: 24, opacity: 0, scale: 0.98 }}
              transition={{ type: 'spring', stiffness: 420, damping: 32 }}
              className="w-full max-w-[390px] bento-card rounded-3xl p-6 bg-surface"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-danger/15 text-danger flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold">
                    {resetStage === 1 ? 'Reset Local Vault?' : 'Confirm Permanent Local Reset'}
                  </h2>
                  <p className="text-xs text-ink-muted">
                    {resetStage === 1 ? 'Step 1 of 2' : 'Step 2 of 2 — Final Confirmation'}
                  </p>
                </div>
              </div>

              <p className="mt-4 text-sm text-ink-muted leading-relaxed">
                {resetStage === 1
                  ? 'This clears your local 4-digit PIN, fingerprint registration, saved API connection keys, and local browser cache on this device.'
                  : 'You will be asked to create a new 4-digit PIN and re-enter your Web App URL & API Secret in Settings.'}
              </p>

              <div className="mt-3 p-3 rounded-2xl bg-surface-elevated border border-subtle text-xs text-ink">
                <span className="font-semibold text-accent">Safe Cloud Data:</span>{' '}
                Your Google Sheet transactions and budgets remain 100% untouched.
              </div>

              <div className="grid grid-cols-2 gap-3 mt-5">
                <button
                  type="button"
                  onClick={() => setResetStage(0)}
                  className="py-3 rounded-2xl bg-surface-elevated text-ink text-sm font-semibold hover:opacity-90 cursor-pointer"
                >
                  Cancel
                </button>
                {resetStage === 1 ? (
                  <button
                    type="button"
                    onClick={() => {
                      haptics.light();
                      setResetStage(2);
                    }}
                    className="py-3 rounded-2xl bg-danger text-white text-sm font-semibold hover:opacity-90 cursor-pointer"
                  >
                    Continue
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setResetStage(0);
                      resetVault();
                    }}
                    className="py-3 rounded-2xl bg-danger text-white text-sm font-semibold hover:opacity-90 cursor-pointer"
                  >
                    Yes, Reset Vault
                  </button>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
