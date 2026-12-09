import { Share, Smartphone, X } from 'lucide-react';
import { APP_NAME } from '../../config/appConfig';
import { useApp } from '../../context/contextStore';

export function IosInstallBanner() {
  const {
    isIosBrowser,
    isStandalonePwa,
    iosBannerDismissed,
    iosBrowserKind,
    openIosInstallSheet,
    dismissIosBanner,
  } = useApp();

  if (!isIosBrowser || isStandalonePwa || iosBannerDismissed) {
    return null;
  }

  return (
    <section
      aria-label="Install KharchOS on iPhone"
      className="rounded-3xl bento-card p-3.5 flex items-center justify-between gap-2.5 border border-accent/25"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="w-9 h-9 rounded-2xl bg-accent/15 text-accent flex items-center justify-center shrink-0">
          <Smartphone className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <p className="text-xs font-bold text-ink truncate">
            Add {APP_NAME} to iPhone
          </p>
          <p className="text-[11px] text-ink-muted truncate flex items-center gap-1">
            {iosBrowserKind === 'inapp' ? (
              <span>Open in Safari → Add to Home Screen</span>
            ) : (
              <>
                <span>Tap</span>
                <Share className="w-3 h-3 text-accent inline shrink-0" />
                <span>→ Add to Home Screen</span>
              </>
            )}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={openIosInstallSheet}
          className="px-3 py-1.5 rounded-xl bg-accent text-accent-ink text-xs font-bold cursor-pointer active:scale-95 transition-transform"
        >
          How?
        </button>

        <button
          type="button"
          onClick={dismissIosBanner}
          aria-label="Dismiss iPhone install prompt"
          className="w-7 h-7 rounded-xl bg-surface-elevated border border-subtle flex items-center justify-center text-ink-muted hover:text-ink cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </section>
  );
}
