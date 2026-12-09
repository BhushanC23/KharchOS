import { AnimatePresence, motion, useDragControls } from 'framer-motion';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Share,
  Smartphone,
  SquarePlus,
  X,
} from 'lucide-react';
import { APP_NAME } from '../../config/appConfig';
import { useApp } from '../../context/contextStore';
import { haptics } from '../../utils/haptics';

export function IosInstallSheet() {
  const {
    iosInstallSheetOpen,
    closeIosInstallSheet,
    iosBrowserKind,
  } = useApp();
  const dragControls = useDragControls();

  const shareStepDetail =
    iosBrowserKind === 'chrome'
      ? 'Tap the Share icon (box with up arrow) in the top address bar on Chrome for iPhone.'
      : iosBrowserKind === 'inapp'
        ? 'First tap the menu / compass button to open this page in Safari, then tap Share below.'
        : 'Tap the Share icon (box with up arrow) in Safari’s bottom toolbar (or top right on iPad).';

  return (
    <AnimatePresence>
      {iosInstallSheetOpen && (
        <motion.div
          key="ios-install-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={closeIosInstallSheet}
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end justify-center"
        >
          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 380, damping: 34 }}
            drag="y"
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.4 }}
            onDragEnd={(_event, info) => {
              if (info.offset.y > 90 || info.velocity.y > 500) {
                haptics.light();
                closeIosInstallSheet();
              }
            }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Install KharchOS on iPhone"
            className="w-full max-w-[430px] max-h-[90dvh] overflow-y-auto rounded-t-[28px] bg-surface border-t border-x border-subtle px-4 pt-2.5 pb-5 safe-bottom-dock shadow-2xl"
          >
            {/* Drag Handle */}
            <div
              onPointerDown={(e) => dragControls.start(e)}
              className="flex justify-center pb-2.5 cursor-grab active:cursor-grabbing touch-none"
            >
              <div className="w-10 h-1 rounded-full bg-ink-muted/35" />
            </div>

            {/* Header */}
            <div className="flex items-center justify-between gap-2 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-accent/15 text-accent flex items-center justify-center shrink-0">
                  <Smartphone className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-ink">
                    Install {APP_NAME} on iPhone
                  </h2>
                  <p className="text-[11px] text-ink-muted">
                    Add to Home Screen in 10 seconds — no App Store needed
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  haptics.light();
                  closeIosInstallSheet();
                }}
                aria-label="Close Install Guide"
                className="w-8 h-8 rounded-full bg-surface-elevated border border-subtle flex items-center justify-center text-ink-muted hover:text-ink cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {iosBrowserKind === 'inapp' && (
              <div className="mb-3 p-3 rounded-2xl bg-warning/12 border border-warning/30 text-xs text-warning flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  You opened {APP_NAME} inside an in-app browser. Open it in{' '}
                  <strong>Safari</strong> first so &ldquo;Add to Home Screen&rdquo; is visible.
                </span>
              </div>
            )}

            {/* 3 Visual Steps */}
            <ol className="space-y-2.5">
              <li className="p-3.5 rounded-2xl bg-surface-elevated border border-subtle flex items-start gap-3">
                <div className="w-8 h-8 rounded-xl bg-accent/15 text-accent flex items-center justify-center shrink-0 mt-0.5">
                  <Share className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-ink">1. Tap the Share button</p>
                  <p className="text-[11px] text-ink-muted mt-0.5">{shareStepDetail}</p>
                </div>
              </li>

              <li className="p-3.5 rounded-2xl bg-surface-elevated border border-subtle flex items-start gap-3">
                <div className="w-8 h-8 rounded-xl bg-accent/15 text-accent flex items-center justify-center shrink-0 mt-0.5">
                  <SquarePlus className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-ink">
                    2. Choose &ldquo;Add to Home Screen&rdquo;
                  </p>
                  <p className="text-[11px] text-ink-muted mt-0.5">
                    Scroll down inside the Share sheet and tap{' '}
                    <span className="text-ink font-semibold">Add to Home Screen</span>.
                  </p>
                </div>
              </li>

              <li className="p-3.5 rounded-2xl bg-surface-elevated border border-subtle flex items-start gap-3">
                <div className="w-8 h-8 rounded-xl bg-accent/15 text-accent flex items-center justify-center shrink-0 mt-0.5">
                  <CheckCircle2 className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-ink">
                    3. Tap &ldquo;Add&rdquo; &amp; open from Home Screen
                  </p>
                  <p className="text-[11px] text-ink-muted mt-0.5">
                    Launches full-screen like a native app with offline sync and Face ID / PIN lock.
                  </p>
                </div>
              </li>
            </ol>

            {/* Quick iOS Tip for Receipt Scanning */}
            <div className="mt-3 p-3 rounded-2xl bg-surface-elevated/70 border border-subtle flex items-start gap-2 text-[11px] text-ink-muted">
              <Camera className="w-3.5 h-3.5 text-accent shrink-0 mt-0.5" />
              <span>
                Tip on iPhone: open {APP_NAME} from your Home Screen and tap{' '}
                <strong className="text-ink">Quick Add → Scan</strong> to scan UPI screenshots directly from Photos.
              </span>
            </div>

            <button
              type="button"
              onClick={() => {
                haptics.light();
                closeIosInstallSheet();
              }}
              className="mt-4 w-full py-3 px-4 rounded-2xl bg-accent text-accent-ink font-bold text-sm active:scale-[0.98] transition-transform cursor-pointer"
            >
              Got It
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
