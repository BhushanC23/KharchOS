import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, CheckCircle2, Cloud, X } from 'lucide-react';
import { useFinance } from '../../context/contextStore';

export function Toast() {
  const { toast, dismissToast } = useFinance();

  return (
    <div className="fixed top-3 left-1/2 -translate-x-1/2 w-[calc(100%-24px)] max-w-[406px] z-50 pointer-events-none safe-top">
      <AnimatePresence mode="wait">
        {toast && (
          <motion.div
            key={toast.id}
            initial={{ opacity: 0, y: -16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -12, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 460, damping: 32 }}
            onClick={dismissToast}
            role="status"
            aria-live="polite"
            className="pointer-events-auto bento-card rounded-2xl px-3.5 py-2.5 bg-surface-elevated/95 backdrop-blur-md shadow-lg flex items-center justify-between gap-3 cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              {toast.tone === 'success' && (
                <CheckCircle2 className="w-4 h-4 text-accent shrink-0" />
              )}
              {toast.tone === 'warning' && (
                <AlertCircle className="w-4 h-4 text-warning shrink-0" />
              )}
              {toast.tone === 'error' && (
                <AlertCircle className="w-4 h-4 text-danger shrink-0" />
              )}
              {toast.tone === 'info' && (
                <Cloud className="w-4 h-4 text-accent shrink-0" />
              )}

              <div className="min-w-0">
                <p className="text-xs font-bold text-ink truncate">{toast.title}</p>
                {toast.subtitle && (
                  <p className="text-[11px] text-ink-muted truncate">{toast.subtitle}</p>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                dismissToast();
              }}
              aria-label="Dismiss notification"
              className="w-6 h-6 rounded-full flex items-center justify-center text-ink-muted hover:text-ink shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
