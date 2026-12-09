import { AnimatePresence, motion } from 'framer-motion';
import { Eye, EyeOff, Moon, Sun } from 'lucide-react';
import { USER_NAME } from '../../config/appConfig';
import { useApp, useFinance } from '../../context/contextStore';
import { getCurrentMonthSubtitle, getUserInitial } from '../../utils/format';

export function TopBar() {
  const {
    theme,
    toggleTheme,
    privacyMode,
    togglePrivacyMode,
    isCloudConfigured,
    connectionStatus,
    jumpToCloudSetup,
    profileAvatar,
    openProfileSheet,
  } = useApp();

  const { pendingCount, isSyncing, syncNow, showToast } = useFinance();

  const initial = getUserInitial(USER_NAME);
  const monthSubtitle = getCurrentMonthSubtitle();

  let pillLabel = 'Local';
  let pillDotClass = 'bg-ink-muted/70';
  let pillPulse = false;

  if (isCloudConfigured) {
    if (isSyncing || connectionStatus === 'syncing') {
      pillLabel = 'Syncing...';
      pillDotClass = 'bg-warning';
      pillPulse = true;
    } else if (pendingCount > 0) {
      pillLabel = `${pendingCount} Pending`;
      pillDotClass = 'bg-warning';
    } else if (connectionStatus === 'offline') {
      pillLabel = 'Offline';
      pillDotClass = 'bg-ink-muted';
    } else if (connectionStatus === 'error') {
      pillLabel = 'Sync Err';
      pillDotClass = 'bg-danger';
    } else {
      pillLabel = 'Synced';
      pillDotClass = 'bg-accent';
    }
  }

  const handleSyncPillTap = async () => {
    if (!isCloudConfigured) {
      jumpToCloudSetup();
      return;
    }
    if (isSyncing) return;

    const ok = await syncNow();
    if (ok) {
      showToast({
        title: 'Sheet synced',
        subtitle: 'Up to date with Google Sheets',
        tone: 'success',
      });
    } else {
      showToast({
        title: typeof navigator !== 'undefined' && navigator.onLine === false
          ? 'Still offline'
          : 'Sync delayed',
        subtitle: pendingCount > 0 ? `${pendingCount} entry waiting in queue` : 'Check Cloud connection in Settings',
        tone: 'warning',
      });
    }
  };

  return (
    <header className="sticky top-0 z-30 bg-canvas/85 backdrop-blur-md border-b border-subtle px-4 pb-3 safe-top">
      <div className="flex items-center justify-between gap-2">
        {/* Left: Avatar + Greeting */}
        <div className="flex items-center gap-3 min-w-0">
          <motion.button
            type="button"
            whileTap={{ scale: 0.92 }}
            onClick={openProfileSheet}
            aria-label="Edit profile photo"
            title="Tap to add or edit profile photo"
            className="w-10 h-10 rounded-full bg-surface-elevated border border-subtle overflow-hidden flex items-center justify-center text-sm font-bold text-accent shrink-0 cursor-pointer hover:border-accent/50 transition-colors"
          >
            {profileAvatar ? (
              <img
                src={profileAvatar}
                alt={USER_NAME}
                className="w-full h-full object-cover"
              />
            ) : (
              initial
            )}
          </motion.button>
          <div className="min-w-0">
            <h1 className="text-[15px] font-bold tracking-tight text-ink truncate">
              Hi {USER_NAME}
            </h1>
            <p className="text-[11px] font-medium text-ink-muted font-mono-nums">
              {monthSubtitle}
            </p>
          </div>
        </div>

        {/* Right: Dynamic Sync Pill + Privacy Toggle + Theme Toggle */}
        <div className="flex items-center gap-1.5 shrink-0">
          <motion.button
            type="button"
            whileTap={{ scale: 0.94 }}
            onClick={() => void handleSyncPillTap()}
            title={
              isCloudConfigured
                ? 'Tap to sync pending entries and refresh dashboard'
                : 'Local mode — tap to connect Google Sheet'
            }
            className="h-9 px-2.5 rounded-full bento-card flex items-center gap-1.5 text-[11px] font-semibold text-ink hover:bg-surface-elevated cursor-pointer"
          >
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${pillDotClass} ${
                pillPulse ? 'animate-pulse' : ''
              }`}
            />
            <span>{pillLabel}</span>
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.9 }}
            onClick={togglePrivacyMode}
            aria-label={privacyMode ? 'Show amounts' : 'Hide amounts'}
            title={privacyMode ? 'Privacy Mode On' : 'Privacy Mode Off'}
            className={`w-9 h-9 rounded-full bento-card flex items-center justify-center cursor-pointer transition-colors ${
              privacyMode ? 'text-accent border-accent/40' : 'text-ink-muted hover:text-ink'
            }`}
          >
            {privacyMode ? (
              <EyeOff className="w-4 h-4" strokeWidth={2} />
            ) : (
              <Eye className="w-4 h-4" strokeWidth={2} />
            )}
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.9 }}
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to Paper Light theme' : 'Switch to Obsidian Dark theme'}
            title={theme === 'dark' ? 'Paper Light' : 'Obsidian Dark'}
            className="w-9 h-9 rounded-full bento-card flex items-center justify-center text-ink-muted hover:text-ink cursor-pointer overflow-hidden"
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={theme}
                initial={{ rotate: -45, scale: 0.7, opacity: 0 }}
                animate={{ rotate: 0, scale: 1, opacity: 1 }}
                exit={{ rotate: 45, scale: 0.7, opacity: 0 }}
                transition={{ type: 'spring', stiffness: 420, damping: 26 }}
                className="flex items-center justify-center"
              >
                {theme === 'dark' ? (
                  <Sun className="w-4 h-4 text-warning" strokeWidth={2} />
                ) : (
                  <Moon className="w-4 h-4 text-ink" strokeWidth={2} />
                )}
              </motion.span>
            </AnimatePresence>
          </motion.button>
        </div>
      </div>
    </header>
  );
}
