import { useEffect, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { Delete } from 'lucide-react';
import { PIN_LENGTH } from '../../config/appConfig';
import { haptics } from '../../utils/haptics';

interface PinPadProps {
  value: string;
  maxLength?: number;
  disabled?: boolean;
  errorShakeKey?: number;
  onDigit: (digit: string) => void;
  onBackspace: () => void;
  leftAccessory?: ReactNode;
  enableKeyboard?: boolean;
}

const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

export function PinPad({
  value,
  maxLength = PIN_LENGTH,
  disabled = false,
  errorShakeKey = 0,
  onDigit,
  onBackspace,
  leftAccessory,
  enableKeyboard = true,
}: PinPadProps) {
  useEffect(() => {
    if (!enableKeyboard || disabled) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }
      if (/^\d$/.test(e.key)) {
        e.preventDefault();
        haptics.light();
        onDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        haptics.light();
        onBackspace();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [enableKeyboard, disabled, onDigit, onBackspace]);

  const handleDigitClick = (digit: string) => {
    if (disabled || value.length >= maxLength) return;
    haptics.light();
    onDigit(digit);
  };

  const handleBackspaceClick = () => {
    if (disabled || value.length === 0) return;
    haptics.light();
    onBackspace();
  };

  return (
    <div className="flex flex-col items-center w-full select-none">
      {/* Animated PIN dots */}
      <motion.div
        key={errorShakeKey}
        initial={false}
        animate={
          errorShakeKey > 0
            ? { x: [0, -10, 10, -8, 8, -4, 4, 0] }
            : { x: 0 }
        }
        transition={{ duration: 0.36, ease: 'easeOut' }}
        className="flex items-center justify-center gap-4 py-4"
        aria-label={`PIN entered: ${value.length} of ${maxLength} digits`}
      >
        {Array.from({ length: maxLength }).map((_, idx) => {
          const isFilled = idx < value.length;
          return (
            <motion.div
              key={idx}
              initial={false}
              animate={{
                scale: isFilled ? 1.15 : 1,
                opacity: disabled ? 0.45 : 1,
              }}
              transition={{ type: 'spring', stiffness: 500, damping: 28 }}
              className={`h-4 w-4 rounded-full border transition-colors duration-150 ${
                isFilled
                  ? 'bg-accent border-accent'
                  : 'bg-surface-elevated border-subtle'
              }`}
            />
          );
        })}
      </motion.div>

      {/* Circular thumb-friendly numpad */}
      <div className="grid grid-cols-3 gap-x-6 gap-y-4 mt-4 w-full max-w-[276px] place-items-center">
        {DIGITS.map((digit) => (
          <motion.button
            key={digit}
            type="button"
            disabled={disabled}
            whileTap={disabled ? undefined : { scale: 0.92 }}
            transition={{ type: 'spring', stiffness: 520, damping: 30 }}
            onClick={() => handleDigitClick(digit)}
            className="h-[68px] w-[68px] rounded-full bento-card flex items-center justify-center text-2xl font-semibold font-mono-nums text-ink hover:bg-surface-elevated active:bg-surface-elevated disabled:opacity-40 cursor-pointer"
          >
            {digit}
          </motion.button>
        ))}

        {/* Bottom-left slot (Biometric button or spacer) */}
        <div className="h-[68px] w-[68px] flex items-center justify-center">
          {leftAccessory ?? null}
        </div>

        {/* Zero */}
        <motion.button
          type="button"
          disabled={disabled}
          whileTap={disabled ? undefined : { scale: 0.92 }}
          transition={{ type: 'spring', stiffness: 520, damping: 30 }}
          onClick={() => handleDigitClick('0')}
          className="h-[68px] w-[68px] rounded-full bento-card flex items-center justify-center text-2xl font-semibold font-mono-nums text-ink hover:bg-surface-elevated active:bg-surface-elevated disabled:opacity-40 cursor-pointer"
        >
          0
        </motion.button>

        {/* Backspace */}
        <motion.button
          type="button"
          disabled={disabled || value.length === 0}
          whileTap={disabled || value.length === 0 ? undefined : { scale: 0.92 }}
          transition={{ type: 'spring', stiffness: 520, damping: 30 }}
          onClick={handleBackspaceClick}
          aria-label="Delete digit"
          className="h-[68px] w-[68px] rounded-full flex items-center justify-center text-ink-muted hover:text-ink hover:bg-surface-elevated active:bg-surface-elevated disabled:opacity-30 cursor-pointer"
        >
          <Delete className="w-6 h-6" strokeWidth={1.9} />
        </motion.button>
      </div>
    </div>
  );
}
