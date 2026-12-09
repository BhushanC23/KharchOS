import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { STORAGE_KEYS } from '../config/appConfig';
import {
  disableBiometric,
  getSavedAutoLockMs,
  isBiometricEnabled,
  isBiometricSupported,
  isVaultConfigured,
  registerBiometric,
  resetVaultLocalData,
  saveAutoLockMs,
  setupPin,
  verifyBiometric,
  verifyPin,
  type BiometricResult,
  type PinVerifyResult,
} from '../services/auth';
import { haptics } from '../utils/haptics';
import { SecurityContext, useApp } from './contextStore';

export function SecurityProvider({ children }: { children: ReactNode }) {
  const { userName } = useApp();
  const [isConfigured, setIsConfigured] = useState<boolean>(isVaultConfigured);
  const [isLocked, setIsLocked] = useState<boolean>(isVaultConfigured);
  const [biometricSupported, setBiometricSupported] = useState<boolean>(false);
  const [biometricEnabled, setBiometricEnabled] = useState<boolean>(isBiometricEnabled);
  const [autoLockMs, setAutoLockMsState] = useState<number>(getSavedAutoLockMs);

  const hiddenAtRef = useRef<number | null>(null);
  const suppressAutoLockRef = useRef<boolean>(false);

  useEffect(() => {
    let active = true;
    void isBiometricSupported().then((supported) => {
      if (active) {
        setBiometricSupported(supported);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const lockNow = useCallback(() => {
    if (!isVaultConfigured()) return;
    haptics.light();
    setIsLocked(true);
  }, []);

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        if (suppressAutoLockRef.current) return;
        const now = Date.now();
        hiddenAtRef.current = now;
        try {
          sessionStorage.setItem(STORAGE_KEYS.HIDDEN_AT, String(now));
        } catch {
          // Ignore restricted sessionStorage
        }
        return;
      }

      if (document.visibilityState === 'visible') {
        if (suppressAutoLockRef.current) return;
        let hiddenAt = hiddenAtRef.current;
        if (hiddenAt === null) {
          try {
            const raw = sessionStorage.getItem(STORAGE_KEYS.HIDDEN_AT);
            hiddenAt = raw ? Number(raw) : null;
          } catch {
            hiddenAt = null;
          }
        }

        hiddenAtRef.current = null;
        try {
          sessionStorage.removeItem(STORAGE_KEYS.HIDDEN_AT);
        } catch {
          // Ignore
        }

        if (!isConfigured || isLocked || autoLockMs < 0 || hiddenAt === null || !Number.isFinite(hiddenAt)) {
          return;
        }

        const elapsed = Date.now() - hiddenAt;
        if (autoLockMs === 0 || elapsed >= autoLockMs) {
          setIsLocked(true);
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [isConfigured, isLocked, autoLockMs]);

  const completeVaultSetup = useCallback(
    async (pin: string, wantBiometric: boolean): Promise<{ ok: boolean; biometricError?: string }> => {
      await setupPin(pin);
      let biometricError: string | undefined;

      if (wantBiometric) {
        suppressAutoLockRef.current = true;
        try {
          const bioRes = await registerBiometric(userName);
          if (bioRes.ok) {
            setBiometricEnabled(true);
          } else {
            biometricError = bioRes.error;
            setBiometricEnabled(false);
          }
        } finally {
          window.setTimeout(() => {
            suppressAutoLockRef.current = false;
          }, 500);
        }
      }

      setIsConfigured(true);
      setIsLocked(false);
      haptics.success();
      return { ok: true, biometricError };
    },
    [userName]
  );

  const unlockWithPin = useCallback(async (pin: string): Promise<PinVerifyResult> => {
    const res = await verifyPin(pin);
    if (res.ok) {
      haptics.success();
      setIsLocked(false);
    } else {
      haptics.error();
    }
    return res;
  }, []);

  const unlockWithBiometric = useCallback(async (): Promise<BiometricResult> => {
    suppressAutoLockRef.current = true;
    try {
      const res = await verifyBiometric();
      if (res.ok) {
        haptics.success();
        setIsLocked(false);
      } else if (!res.cancelled) {
        haptics.error();
      }
      return res;
    } finally {
      window.setTimeout(() => {
        suppressAutoLockRef.current = false;
      }, 500);
    }
  }, []);

  const enableBiometricUnlock = useCallback(async (): Promise<BiometricResult> => {
    suppressAutoLockRef.current = true;
    try {
      const res = await registerBiometric(userName);
      if (res.ok) {
        setBiometricEnabled(true);
        haptics.success();
      } else if (!res.cancelled) {
        haptics.error();
      }
      return res;
    } finally {
      window.setTimeout(() => {
        suppressAutoLockRef.current = false;
      }, 500);
    }
  }, [userName]);

  const disableBiometricUnlock = useCallback(() => {
    disableBiometric();
    setBiometricEnabled(false);
    haptics.light();
  }, []);

  const changePin = useCallback(async (currentPin: string, newPin: string): Promise<PinVerifyResult> => {
    const check = await verifyPin(currentPin);
    if (!check.ok) {
      haptics.error();
      return check;
    }
    await setupPin(newPin);
    haptics.success();
    return {
      ok: true,
      lockedUntilMs: null,
      remainingAttempts: 5,
    };
  }, []);

  const updateAutoLockMs = useCallback((ms: number) => {
    saveAutoLockMs(ms);
    setAutoLockMsState(ms);
    haptics.light();
  }, []);

  const resetVault = useCallback(() => {
    resetVaultLocalData();
    setIsConfigured(false);
    setIsLocked(false);
    setBiometricEnabled(false);
    setAutoLockMsState(getSavedAutoLockMs());
    hiddenAtRef.current = null;
    window.dispatchEvent(new Event('kharchos:vault-reset'));
    haptics.light();
  }, []);

  return (
    <SecurityContext.Provider
      value={{
        isConfigured,
        isLocked,
        biometricSupported,
        biometricEnabled,
        autoLockMs,
        completeVaultSetup,
        unlockWithPin,
        unlockWithBiometric,
        enableBiometricUnlock,
        disableBiometricUnlock,
        changePin,
        updateAutoLockMs,
        lockNow,
        resetVault,
      }}
    >
      {children}
    </SecurityContext.Provider>
  );
}
