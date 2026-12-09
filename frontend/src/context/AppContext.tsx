import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { STORAGE_KEYS, USER_NAME } from '../config/appConfig';
import {
  getApiCredentials,
  pingBackend,
  saveApiCredentials,
  type ApiResult,
} from '../services/api';
import type {
  ConnectionMetadata,
  ConnectionStatus,
  NavTab,
  PingResponse,
  ThemeMode,
} from '../types/finance';
import { haptics } from '../utils/haptics';
import { detectIosInstallEnvironment } from '../utils/pwaInstall';
import { AppContext } from './contextStore';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
  prompt(): Promise<void>;
}

function readInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(STORAGE_KEYS.THEME);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // Ignore storage failures
  }
  return 'dark';
}

function readInitialPrivacy(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEYS.PRIVACY_MODE) === 'true';
  } catch {
    return false;
  }
}

function readInitialProfileAvatar(): string | null {
  try {
    const saved = localStorage.getItem(STORAGE_KEYS.PROFILE_AVATAR);
    return saved && saved.startsWith('data:image/') ? saved : null;
  } catch {
    return null;
  }
}

function readInitialUserName(): string {
  try {
    const saved = localStorage.getItem(STORAGE_KEYS.USER_NAME)?.trim();
    return saved || USER_NAME;
  } catch {
    return USER_NAME;
  }
}

function readInitialUserSubtitle(): string {
  try {
    return localStorage.getItem(STORAGE_KEYS.USER_SUBTITLE)?.trim() ?? '';
  } catch {
    return '';
  }
}

function readInitialIosDismissed(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEYS.IOS_INSTALL_DISMISSED) === 'true';
  } catch {
    return false;
  }
}

function hasSavedProfileName(): boolean {
  try {
    return Boolean(localStorage.getItem(STORAGE_KEYS.USER_NAME)?.trim());
  } catch {
    return false;
  }
}

function applyThemeToDom(theme: ThemeMode): void {
  const root = document.documentElement;
  root.setAttribute('data-theme', theme);
  root.style.colorScheme = theme;
  const meta = document.getElementById('theme-color-meta');
  if (meta) {
    meta.setAttribute('content', theme === 'light' ? '#F5F7F6' : '#08090A');
  }
}

function checkIsStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const mediaMatch = window.matchMedia?.('(display-mode: standalone)')?.matches ?? false;
  const iosStandalone = (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  return mediaMatch || iosStandalone;
}

const INITIAL_META: ConnectionMetadata = {
  sheetName: null,
  serverTimeIST: null,
  version: null,
  lastCheckedAt: null,
  lastError: null,
};

export function AppProvider({ children }: { children: ReactNode }) {
  const initialCreds = getApiCredentials();

  const [activeTab, setActiveTabState] = useState<NavTab>('home');
  const [historyCategoryFilter, setHistoryCategoryFilter] = useState<string | null>(null);
  const [theme, setThemeState] = useState<ThemeMode>(readInitialTheme);
  const [privacyMode, setPrivacyModeState] = useState<boolean>(readInitialPrivacy);

  const [gasUrl, setGasUrl] = useState<string>(initialCreds.gasUrl);
  const [apiSecret, setApiSecret] = useState<string>(initialCreds.apiSecret);
  const isCloudConfigured = Boolean(gasUrl && apiSecret);

  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>(() => {
    if (!initialCreds.gasUrl || !initialCreds.apiSecret) return 'unconfigured';
    return typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'syncing';
  });
  const [connectionMeta, setConnectionMeta] = useState<ConnectionMetadata>(INITIAL_META);
  const [highlightCloudCard, setHighlightCloudCard] = useState(false);

  const [isStandalonePwa, setIsStandalonePwa] = useState<boolean>(checkIsStandalone);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [iosEnv] = useState(() => detectIosInstallEnvironment());
  const [iosInstallSheetOpen, setIosInstallSheetOpen] = useState(false);
  const [iosBannerDismissed, setIosBannerDismissed] = useState<boolean>(readInitialIosDismissed);
  const [profileAvatar, setProfileAvatar] = useState<string | null>(readInitialProfileAvatar);
  const [userName, setUserName] = useState<string>(readInitialUserName);
  const [userSubtitle, setUserSubtitle] = useState<string>(readInitialUserSubtitle);
  const [needsProfileSetup, setNeedsProfileSetup] = useState<boolean>(() => !hasSavedProfileName());
  const [profileSheetOpen, setProfileSheetOpen] = useState(false);
  const startupPingDoneRef = useRef(false);

  const setActiveTab = useCallback((tab: NavTab) => {
    haptics.light();
    setActiveTabState(tab);
  }, []);

  const jumpToHistoryWithCategory = useCallback((category: string | null) => {
    haptics.light();
    setHistoryCategoryFilter(category);
    setActiveTabState('history');
  }, []);

  const setTheme = useCallback((mode: ThemeMode) => {
    setThemeState(mode);
    applyThemeToDom(mode);
    try {
      localStorage.setItem(STORAGE_KEYS.THEME, mode);
    } catch {
      // Ignore storage failures
    }
  }, []);

  const toggleTheme = useCallback(() => {
    haptics.light();
    setTheme(theme === 'dark' ? 'light' : 'dark');
  }, [theme, setTheme]);

  const setPrivacyMode = useCallback((enabled: boolean) => {
    setPrivacyModeState(enabled);
    try {
      localStorage.setItem(STORAGE_KEYS.PRIVACY_MODE, String(enabled));
    } catch {
      // Ignore storage failures
    }
  }, []);

  const togglePrivacyMode = useCallback(() => {
    haptics.light();
    setPrivacyMode(!privacyMode);
  }, [privacyMode, setPrivacyMode]);

  const applyPingResult = useCallback((res: ApiResult<PingResponse>): void => {
    if (res.ok) {
      setConnectionStatus('online');
      setConnectionMeta({
        sheetName: res.data.sheetName,
        serverTimeIST: res.data.serverTimeIST,
        version: res.data.version,
        lastCheckedAt: new Date().toISOString(),
        lastError: null,
      });
    } else {
      setConnectionStatus(res.code === 0 && navigator.onLine === false ? 'offline' : 'error');
      setConnectionMeta((prev) => ({
        ...prev,
        lastCheckedAt: new Date().toISOString(),
        lastError: res.error,
      }));
    }
  }, []);

  const runPingWithCreds = useCallback(
    async (url: string, secret: string): Promise<ApiResult<PingResponse>> => {
      if (!url || !secret) {
        setConnectionStatus('unconfigured');
        setConnectionMeta(INITIAL_META);
        return { ok: false, code: 400, error: 'Web App URL and API Secret are required.' };
      }

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setConnectionStatus('offline');
        setConnectionMeta((prev) => ({
          ...prev,
          lastError: 'Device is offline.',
        }));
        return { ok: false, code: 0, error: 'Device is offline.' };
      }

      setConnectionStatus('syncing');
      const res = await pingBackend(url, secret);
      applyPingResult(res);
      return res;
    },
    [applyPingResult]
  );

  const refreshConnectionStatus = useCallback(async () => {
    const creds = getApiCredentials();
    setGasUrl(creds.gasUrl);
    setApiSecret(creds.apiSecret);
    await runPingWithCreds(creds.gasUrl, creds.apiSecret);
  }, [runPingWithCreds]);

  const testAndSaveConnection = useCallback(
    async (url: string, secret: string): Promise<ApiResult<PingResponse>> => {
      const saved = saveApiCredentials(url, secret);
      setGasUrl(saved.gasUrl);
      setApiSecret(saved.apiSecret);
      return await runPingWithCreds(saved.gasUrl, saved.apiSecret);
    },
    [runPingWithCreds]
  );

  const jumpToCloudSetup = useCallback(() => {
    haptics.light();
    setActiveTabState('settings');
    setHighlightCloudCard(true);
  }, []);

  const clearCloudHighlight = useCallback(() => {
    setHighlightCloudCard(false);
  }, []);

  const reportSyncActivity = useCallback((status: ConnectionStatus, error?: string | null) => {
    setConnectionStatus(status);
    if (status === 'online') {
      setConnectionMeta((prev) => ({
        ...prev,
        lastCheckedAt: new Date().toISOString(),
        lastError: null,
      }));
    } else if (error !== undefined) {
      setConnectionMeta((prev) => ({
        ...prev,
        lastCheckedAt: new Date().toISOString(),
        lastError: error,
      }));
    }
  }, []);

  const openProfileSheet = useCallback(() => {
    haptics.light();
    setProfileSheetOpen(true);
  }, []);

  const closeProfileSheet = useCallback(() => {
    setProfileSheetOpen(false);
  }, []);

  const saveProfileAvatar = useCallback((dataUrl: string) => {
    setProfileAvatar(dataUrl);
    try {
      localStorage.setItem(STORAGE_KEYS.PROFILE_AVATAR, dataUrl);
    } catch {
      // Ignore storage quota errors cleanly
    }
  }, []);

  const removeProfileAvatar = useCallback(() => {
    setProfileAvatar(null);
    try {
      localStorage.removeItem(STORAGE_KEYS.PROFILE_AVATAR);
    } catch {
      // Ignore storage failures
    }
  }, []);

  const updateUserProfile = useCallback((updates: { name: string; subtitle?: string }) => {
    const cleanName = updates.name.trim().slice(0, 32) || USER_NAME;
    const cleanSub = (updates.subtitle ?? '').trim().slice(0, 40);
    setUserName(cleanName);
    setUserSubtitle(cleanSub);
    setNeedsProfileSetup(false);
    try {
      localStorage.setItem(STORAGE_KEYS.USER_NAME, cleanName);
      if (cleanSub) {
        localStorage.setItem(STORAGE_KEYS.USER_SUBTITLE, cleanSub);
      } else {
        localStorage.removeItem(STORAGE_KEYS.USER_SUBTITLE);
      }
    } catch {
      // Ignore storage write errors cleanly
    }
  }, []);

  const openIosInstallSheet = useCallback(() => {
    haptics.light();
    setIosInstallSheetOpen(true);
  }, []);

  const closeIosInstallSheet = useCallback(() => {
    setIosInstallSheetOpen(false);
  }, []);

  const dismissIosBanner = useCallback(() => {
    haptics.light();
    setIosBannerDismissed(true);
    try {
      localStorage.setItem(STORAGE_KEYS.IOS_INSTALL_DISMISSED, 'true');
    } catch {
      // Ignore storage write errors
    }
  }, []);

  const promptInstallPwa = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    if (!deferredPrompt) return 'unavailable';
    haptics.light();
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      setDeferredPrompt(null);
      setIsStandalonePwa(true);
    }
    return choice.outcome;
  }, [deferredPrompt]);

  useEffect(() => {
    applyThemeToDom(theme);
  }, [theme]);

  useEffect(() => {
    if (startupPingDoneRef.current) return;
    startupPingDoneRef.current = true;
    if (!initialCreds.gasUrl || !initialCreds.apiSecret) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

    let cancelled = false;
    void pingBackend(initialCreds.gasUrl, initialCreds.apiSecret).then((res) => {
      if (!cancelled) {
        applyPingResult(res);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [initialCreds.gasUrl, initialCreds.apiSecret, applyPingResult]);

  useEffect(() => {
    const handleOnline = () => {
      const creds = getApiCredentials();
      if (creds.gasUrl && creds.apiSecret) {
        void runPingWithCreds(creds.gasUrl, creds.apiSecret);
      }
    };
    const handleOffline = () => {
      const creds = getApiCredentials();
      if (creds.gasUrl && creds.apiSecret) {
        setConnectionStatus('offline');
        setConnectionMeta((prev) => ({ ...prev, lastError: 'Device is offline.' }));
      }
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [runPingWithCreds]);

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setDeferredPrompt(null);
      setIsStandalonePwa(true);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  useEffect(() => {
    const handleVaultReset = () => {
      const creds = getApiCredentials();
      setGasUrl(creds.gasUrl);
      setApiSecret(creds.apiSecret);
      setConnectionStatus(creds.gasUrl && creds.apiSecret ? 'syncing' : 'unconfigured');
      setConnectionMeta(INITIAL_META);
      setHistoryCategoryFilter(null);
      setActiveTabState('home');
      setProfileAvatar(null);
      setUserName(USER_NAME);
      setUserSubtitle('');
      setNeedsProfileSetup(true);
      setProfileSheetOpen(false);
      setIosBannerDismissed(false);
      setIosInstallSheetOpen(false);
    };
    window.addEventListener('kharchos:vault-reset', handleVaultReset);
    return () => {
      window.removeEventListener('kharchos:vault-reset', handleVaultReset);
    };
  }, []);

  return (
    <AppContext.Provider
      value={{
        activeTab,
        setActiveTab,
        historyCategoryFilter,
        setHistoryCategoryFilter,
        jumpToHistoryWithCategory,
        theme,
        setTheme,
        toggleTheme,
        privacyMode,
        setPrivacyMode,
        togglePrivacyMode,
        gasUrl,
        apiSecret,
        isCloudConfigured,
        connectionStatus,
        connectionMeta,
        highlightCloudCard,
        jumpToCloudSetup,
        clearCloudHighlight,
        testAndSaveConnection,
        refreshConnectionStatus,
        reportSyncActivity,
        isStandalonePwa,
        canInstallPwa: deferredPrompt !== null,
        promptInstallPwa,
        isIosBrowser: iosEnv.isIos && !isStandalonePwa,
        iosBrowserKind: iosEnv.browserKind,
        iosInstallSheetOpen,
        iosBannerDismissed,
        openIosInstallSheet,
        closeIosInstallSheet,
        dismissIosBanner,
        profileAvatar,
        userName,
        userSubtitle,
        needsProfileSetup,
        profileSheetOpen,
        openProfileSheet,
        closeProfileSheet,
        saveProfileAvatar,
        removeProfileAvatar,
        updateUserProfile,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}
