import { useEffect, useRef, useState } from 'react';
import { CURRENCY_SYMBOL } from '../../config/appConfig';
import { useApp } from '../../context/contextStore';
import { formatCurrency } from '../../utils/format';

interface AnimatedAmountProps {
  value: number;
  className?: string;
  showSign?: boolean;
  durationMs?: number;
}

export function AnimatedAmount({
  value,
  className = '',
  showSign = false,
  durationMs = 380,
}: AnimatedAmountProps) {
  const { privacyMode } = useApp();
  const [displayValue, setDisplayValue] = useState<number>(value);
  const currentRef = useRef<number>(value);

  useEffect(() => {
    const startVal = currentRef.current;
    const targetVal = Number.isFinite(value) ? value : 0;
    if (Math.abs(targetVal - startVal) < 0.01) {
      currentRef.current = targetVal;
      return;
    }

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

    let rafId = 0;
    const startedAt = performance.now();
    const effectiveDuration = prefersReducedMotion ? 0 : durationMs;

    const tick = (now: number) => {
      const elapsed = now - startedAt;
      const t = effectiveDuration <= 0 ? 1 : Math.min(1, elapsed / effectiveDuration);
      // Cubic ease-out for crisp Doherty-threshold responsiveness.
      const eased = 1 - Math.pow(1 - t, 3);
      const next = startVal + (targetVal - startVal) * eased;
      currentRef.current = next;
      setDisplayValue(next);

      if (t < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        currentRef.current = targetVal;
        setDisplayValue(targetVal);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [value, durationMs]);

  if (privacyMode) {
    return (
      <span
        className={`font-mono-nums inline-flex items-center select-none ${className}`}
        aria-label="Hidden amount"
      >
        <span className="tracking-wider opacity-90">{CURRENCY_SYMBOL} ••••</span>
      </span>
    );
  }

  return (
    <span className={`font-mono-nums ${className}`}>
      {formatCurrency(displayValue, { showSign })}
    </span>
  );
}
