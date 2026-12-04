import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, Fingerprint, ShieldCheck } from 'lucide-react';
import { APP_NAME, PIN_LENGTH } from '../../config/appConfig';
import { useSecurity } from '../../context/contextStore';
import { haptics } from '../../utils/haptics';
import { BrandLogo } from '../common/BrandLogo';
import { PinPad } from './PinPad';

type SetupStep = 'enter' | 'confirm' | 'biometric';

export function SetupVaultScreen() {
  const { biometricSupported, completeVaultSetup } = useSecurity();

  const [step, setStep] = useState<SetupStep>('enter');
  const [firstPin, setFirstPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorShakeKey, setErrorShakeKey] = useState(0);
  const [isSaving, setIsSaving] = useState(false);

  const finalizeSetup = useCallback(
    async (pinToSave: string, enableBio: boolean) => {
      setIsSaving(true);
      setErrorMsg(null);
      try {
        const res = await completeVaultSetup(pinToSave, enableBio);
        if (enableBio && res.biometricError) {
          // Vault is already saved; if user cancelled biometrics, surface notice only if staying.
          setErrorMsg(res.biometricError);
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to initialize vault.');
      } finally {
        setIsSaving(false);
      }
    },
    [completeVaultSetup]
  );

  // Auto-advance from Step 1 -> Step 2 when 4 digits entered.
  useEffect(() => {
    if (step === 'enter' && firstPin.length === PIN_LENGTH) {
      const timer = window.setTimeout(() => {
        setErrorMsg(null);
        setStep('confirm');
      }, 140);
      return () => window.clearTimeout(timer);
    }
  }, [step, firstPin]);

  // Auto-validate Step 2 -> Step 3 (or finish if no biometrics).
  useEffect(() => {
    if (step !== 'confirm' || confirmPin.length !== PIN_LENGTH) return;

    const timer = window.setTimeout(() => {
      if (confirmPin !== firstPin) {
        haptics.error();
        setErrorMsg('PINs do not match. Try again.');
        setErrorShakeKey((k) => k + 1);
        setConfirmPin('');
        return;
      }

      if (biometricSupported) {
        haptics.success();
        setErrorMsg(null);
        setStep('biometric');
      } else {
        void finalizeSetup(firstPin, false);
      }
    }, 140);

    return () => window.clearTimeout(timer);
  }, [step, confirmPin, firstPin, biometricSupported, finalizeSetup]);

  const handleDigit = useCallback(
    (digit: string) => {
      setErrorMsg(null);
      if (step === 'enter') {
        setFirstPin((prev) => (prev.length < PIN_LENGTH ? prev + digit : prev));
      } else if (step === 'confirm') {
        setConfirmPin((prev) => (prev.length < PIN_LENGTH ? prev + digit : prev));
      }
    },
    [step]
  );

  const handleBackspace = useCallback(() => {
    setErrorMsg(null);
    if (step === 'enter') {
      setFirstPin((prev) => prev.slice(0, -1));
    } else if (step === 'confirm') {
      setConfirmPin((prev) => prev.slice(0, -1));
    }
  }, [step]);

  return (
    <div className="min-h-[100dvh] w-full max-w-[430px] mx-auto bg-canvas text-ink flex flex-col justify-between px-6 py-8 safe-top safe-bottom-dock">
      {/* Header */}
      <div className="flex flex-col items-center text-center pt-4">
        <BrandLogo size={56} />
        <div className="mt-4 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-surface border border-subtle text-xs font-medium text-ink-muted">
          <ShieldCheck className="w-3.5 h-3.5 text-accent" />
          <span>Local Security Setup</span>
        </div>

        <h1 className="mt-4 text-2xl font-bold tracking-tight">
          {step === 'enter' && `Secure ${APP_NAME}`}
          {step === 'confirm' && 'Confirm Your PIN'}
          {step === 'biometric' && 'Enable Fingerprint Unlock'}
        </h1>

        <p className="mt-1.5 text-sm text-ink-muted max-w-[280px]">
          {step === 'enter' &&
            'Create a 4-digit PIN. It is salted and SHA-256 hashed locally on this device.'}
          {step === 'confirm' && 'Re-enter your 4-digit PIN to lock in your vault.'}
          {step === 'biometric' &&
            'Use your phone fingerprint or device biometrics for instant 1-tap unlock.'}
        </p>

        {/* Step indicator */}
        <div className="flex items-center gap-2 mt-5">
          {(['enter', 'confirm', ...(biometricSupported ? ['biometric'] : [])] as SetupStep[]).map(
            (s) => (
              <span
                key={s}
                className={`h-1.5 rounded-full transition-all duration-200 ${
                  s === step ? 'w-6 bg-accent' : 'w-2 bg-surface-elevated'
                }`}
              />
            )
          )}
        </div>
      </div>

      {/* Interactive body */}
      <div className="flex-1 flex flex-col items-center justify-center py-4">
        <AnimatePresence mode="wait">
          {step !== 'biometric' ? (
            <motion.div
              key={step}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.18 }}
              className="w-full flex flex-col items-center"
            >
              <div className="h-6 flex items-center justify-center mb-1">
                {errorMsg ? (
                  <span className="text-xs font-medium text-danger">{errorMsg}</span>
                ) : (
                  <span className="text-xs text-ink-muted">
                    {step === 'enter' ? 'Step 1 of 2' : 'Step 2 of 2'}
                  </span>
                )}
              </div>

              <PinPad
                value={step === 'enter' ? firstPin : confirmPin}
                disabled={isSaving}
                errorShakeKey={errorShakeKey}
                onDigit={handleDigit}
                onBackspace={handleBackspace}
                leftAccessory={
                  step === 'confirm' ? (
                    <button
                      type="button"
                      onClick={() => {
                        haptics.light();
                        setConfirmPin('');
                        setFirstPin('');
                        setErrorMsg(null);
                        setStep('enter');
                      }}
                      aria-label="Go back to Step 1"
                      className="h-[68px] w-[68px] rounded-full flex items-center justify-center text-ink-muted hover:text-ink hover:bg-surface-elevated cursor-pointer"
                    >
                      <ArrowLeft className="w-5 h-5" />
                    </button>
                  ) : null
                }
              />
            </motion.div>
          ) : (
            <motion.div
              key="biometric"
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.2 }}
              className="w-full bento-card rounded-3xl p-6 flex flex-col items-center text-center"
            >
              <div className="w-16 h-16 rounded-2xl bg-accent/15 flex items-center justify-center text-accent mb-4">
                <Fingerprint className="w-9 h-9" strokeWidth={1.8} />
              </div>

              <p className="text-sm text-ink-muted leading-relaxed">
                Your PIN remains your guaranteed fallback whenever biometrics are cancelled or unavailable.
              </p>

              {errorMsg && (
                <p className="mt-3 text-xs font-medium text-warning">{errorMsg}</p>
              )}

              <button
                type="button"
                disabled={isSaving}
                onClick={() => void finalizeSetup(firstPin, true)}
                className="mt-6 w-full py-3.5 px-4 rounded-2xl bg-accent text-accent-ink font-semibold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-60 cursor-pointer"
              >
                <Fingerprint className="w-4 h-4" />
                <span>{isSaving ? 'Verifying Sensor...' : 'Enable Fingerprint Unlock'}</span>
              </button>

              <button
                type="button"
                disabled={isSaving}
                onClick={() => void finalizeSetup(firstPin, false)}
                className="mt-3 w-full py-3 px-4 rounded-2xl text-sm font-medium text-ink-muted hover:text-ink hover:bg-surface-elevated transition-colors cursor-pointer"
              >
                Skip for now
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <p className="text-center text-[11px] text-ink-muted/80">
        Zero raw PINs stored. All cloud data syncs only with your Google Sheet.
      </p>
    </div>
  );
}
