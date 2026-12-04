/**
 * Safe vibration wrapper for tactile mobile feedback.
 * No-ops silently on browsers/devices without navigator.vibrate support.
 */
function safeVibrate(pattern: number | number[]): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // Ignore restricted/unsupported vibration contexts
  }
}

export const haptics = {
  light(): void {
    safeVibrate(10);
  },
  success(): void {
    safeVibrate([12, 40, 18]);
  },
  error(): void {
    safeVibrate([35, 30, 35]);
  },
};
