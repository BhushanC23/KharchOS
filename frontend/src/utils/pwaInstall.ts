export type IosBrowserKind = 'safari' | 'chrome' | 'inapp' | 'other';

export interface IosInstallEnvironment {
  isIos: boolean;
  browserKind: IosBrowserKind;
}

const IN_APP_WEBVIEW_REGEX = /FBAN|FBAV|Instagram|WhatsApp|Line\/|MicroMessenger|Snapchat|Twitter|LinkedInApp/i;

/**
 * Detects iOS / iPadOS browsers where Apple WebKit suppresses `beforeinstallprompt`
 * and classifies whether the user is in Safari, Chrome/Edge/Firefox on iOS, or an in-app WebView.
 */
export function detectIosInstallEnvironment(
  userAgent?: string,
  maxTouchPoints?: number,
  platform?: string
): IosInstallEnvironment {
  const ua =
    userAgent !== undefined
      ? userAgent
      : typeof navigator !== 'undefined'
        ? navigator.userAgent || ''
        : '';

  const touchPoints =
    maxTouchPoints !== undefined
      ? maxTouchPoints
      : typeof navigator !== 'undefined'
        ? navigator.maxTouchPoints || 0
        : 0;

  const navPlatform =
    platform !== undefined
      ? platform
      : typeof navigator !== 'undefined'
        ? navigator.platform || ''
        : '';

  const isLegacyIos = /iPhone|iPad|iPod/i.test(ua) && !/Windows Phone/i.test(ua);
  const isIpadDesktopMode = navPlatform === 'MacIntel' && touchPoints > 1;
  const isIos = isLegacyIos || isIpadDesktopMode;

  if (!isIos) {
    return { isIos: false, browserKind: 'other' };
  }

  if (IN_APP_WEBVIEW_REGEX.test(ua)) {
    return { isIos: true, browserKind: 'inapp' };
  }

  if (/CriOS\/|FxiOS\/|EdgiOS\//i.test(ua)) {
    return { isIos: true, browserKind: 'chrome' };
  }

  if (/Safari/i.test(ua)) {
    return { isIos: true, browserKind: 'safari' };
  }

  return { isIos: true, browserKind: 'other' };
}
