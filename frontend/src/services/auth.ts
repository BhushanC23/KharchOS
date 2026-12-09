import {
  APP_NAME,
  DEFAULT_AUTO_LOCK_MS,
  MAX_PIN_ATTEMPTS,
  PIN_LENGTH,
  PIN_LOCKOUT_MS,
  STORAGE_KEYS,
} from '../config/appConfig';

interface StoredPinRecord {
  hash: string;
  salt: string;
  version: number;
}

interface StoredLockoutRecord {
  failedAttempts: number;
  lockedUntilMs: number;
}

interface StoredBiometricRecord {
  credentialId: string;
  createdAt: string;
}

export interface PinVerifyResult {
  ok: boolean;
  lockedUntilMs: number | null;
  remainingAttempts: number;
  error?: string;
}

export interface BiometricResult {
  ok: boolean;
  cancelled?: boolean;
  error?: string;
}

const PIN_PATTERN = new RegExp(`^\\d{${PIN_LENGTH}}$`);

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const padded = base64url.replace(/-/g, '+').replace(/_/g, '/') +
    '==='.slice((base64url.length + 3) % 4);
  const binary = atob(padded);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function constantTimeEqual(a: string, b: string): boolean {
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i++) {
    const ca = i < a.length ? a.charCodeAt(i) : 0;
    const cb = i < b.length ? b.charCodeAt(i) : 0;
    diff |= ca ^ cb;
  }
  return diff === 0;
}

/**
 * Pure-JS SHA-256 fallback used ONLY if crypto.subtle is unavailable
 * (e.g. testing on a phone over non-localhost HTTP during local dev).
 */
function sha256FallbackHex(input: string): string {
  const utf8 = new TextEncoder().encode(input);
  const k = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const bitLen = utf8.length * 8;
  const paddedLen = Math.ceil((utf8.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(utf8);
  padded[utf8.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (hh + S1 + ch + k[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0;
    h[1] = (h[1] + b) >>> 0;
    h[2] = (h[2] + c) >>> 0;
    h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0;
    h[5] = (h[5] + f) >>> 0;
    h[6] = (h[6] + g) >>> 0;
    h[7] = (h[7] + hh) >>> 0;
  }

  return Array.from(h, (v) => v.toString(16).padStart(8, '0')).join('');
}

export async function hashPinWithSalt(pin: string, salt: string): Promise<string> {
  const payload = `${salt}:${pin}`;
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    const encoded = new TextEncoder().encode(payload);
    const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded);
    return bytesToHex(new Uint8Array(digest));
  }
  return sha256FallbackHex(payload);
}

function readPinRecord(): StoredPinRecord | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.PIN_RECORD);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredPinRecord>;
    if (typeof parsed.hash === 'string' && typeof parsed.salt === 'string' && parsed.hash && parsed.salt) {
      return { hash: parsed.hash, salt: parsed.salt, version: parsed.version ?? 1 };
    }
    return null;
  } catch {
    return null;
  }
}

function readLockoutRecord(): StoredLockoutRecord {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.PIN_LOCKOUT);
    if (!raw) return { failedAttempts: 0, lockedUntilMs: 0 };
    const parsed = JSON.parse(raw) as Partial<StoredLockoutRecord>;
    return {
      failedAttempts: typeof parsed.failedAttempts === 'number' ? parsed.failedAttempts : 0,
      lockedUntilMs: typeof parsed.lockedUntilMs === 'number' ? parsed.lockedUntilMs : 0,
    };
  } catch {
    return { failedAttempts: 0, lockedUntilMs: 0 };
  }
}

function writeLockoutRecord(record: StoredLockoutRecord): void {
  localStorage.setItem(STORAGE_KEYS.PIN_LOCKOUT, JSON.stringify(record));
}

export function isVaultConfigured(): boolean {
  return readPinRecord() !== null;
}

export function getLockoutRemainingMs(): number {
  const { lockedUntilMs } = readLockoutRecord();
  const remaining = lockedUntilMs - Date.now();
  return remaining > 0 ? remaining : 0;
}

export function clearPinLockout(): void {
  localStorage.removeItem(STORAGE_KEYS.PIN_LOCKOUT);
}

export async function setupPin(pin: string): Promise<void> {
  if (!PIN_PATTERN.test(pin)) {
    throw new Error(`PIN must be exactly ${PIN_LENGTH} digits.`);
  }
  const saltBytes = new Uint8Array(16);
  crypto.getRandomValues(saltBytes);
  const salt = bytesToHex(saltBytes);
  const hash = await hashPinWithSalt(pin, salt);
  const record: StoredPinRecord = { hash, salt, version: 1 };
  localStorage.setItem(STORAGE_KEYS.PIN_RECORD, JSON.stringify(record));
  clearPinLockout();
}

export async function verifyPin(pin: string): Promise<PinVerifyResult> {
  const record = readPinRecord();
  if (!record) {
    return {
      ok: false,
      lockedUntilMs: null,
      remainingAttempts: 0,
      error: 'Vault is not configured.',
    };
  }

  const now = Date.now();
  const lockout = readLockoutRecord();
  if (lockout.lockedUntilMs > now) {
    return {
      ok: false,
      lockedUntilMs: lockout.lockedUntilMs,
      remainingAttempts: 0,
      error: 'Too many incorrect attempts. Please wait.',
    };
  }

  // Clear expired lockout counter cleanly so user gets a fresh 5-attempt window.
  const baseFailures = lockout.lockedUntilMs > 0 ? 0 : lockout.failedAttempts;

  if (!PIN_PATTERN.test(pin)) {
    return {
      ok: false,
      lockedUntilMs: null,
      remainingAttempts: Math.max(0, MAX_PIN_ATTEMPTS - baseFailures),
      error: `Enter a ${PIN_LENGTH}-digit PIN.`,
    };
  }

  const candidateHash = await hashPinWithSalt(pin, record.salt);
  if (constantTimeEqual(candidateHash, record.hash)) {
    clearPinLockout();
    return {
      ok: true,
      lockedUntilMs: null,
      remainingAttempts: MAX_PIN_ATTEMPTS,
    };
  }

  const nextFailures = baseFailures + 1;
  if (nextFailures >= MAX_PIN_ATTEMPTS) {
    const lockedUntilMs = now + PIN_LOCKOUT_MS;
    writeLockoutRecord({ failedAttempts: nextFailures, lockedUntilMs });
    return {
      ok: false,
      lockedUntilMs,
      remainingAttempts: 0,
      error: 'Too many wrong attempts. Locked for 30 seconds.',
    };
  }

  writeLockoutRecord({ failedAttempts: nextFailures, lockedUntilMs: 0 });
  const remainingAttempts = MAX_PIN_ATTEMPTS - nextFailures;
  return {
    ok: false,
    lockedUntilMs: null,
    remainingAttempts,
    error: `Incorrect PIN (${remainingAttempts} ${remainingAttempts === 1 ? 'try' : 'tries'} left)`,
  };
}

export async function isBiometricSupported(): Promise<boolean> {
  try {
    if (
      typeof window === 'undefined' ||
      !window.isSecureContext ||
      typeof window.PublicKeyCredential === 'undefined' ||
      typeof window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !== 'function'
    ) {
      return false;
    }
    return await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

function readBiometricRecord(): StoredBiometricRecord | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.BIOMETRIC_CREDENTIAL);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredBiometricRecord>;
    if (typeof parsed.credentialId === 'string' && parsed.credentialId.length > 0) {
      return {
        credentialId: parsed.credentialId,
        createdAt: parsed.createdAt ?? '',
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function isBiometricEnabled(): boolean {
  return readBiometricRecord() !== null;
}

export function disableBiometric(): void {
  localStorage.removeItem(STORAGE_KEYS.BIOMETRIC_CREDENTIAL);
}

function mapWebAuthnError(err: unknown): { cancelled: boolean; error: string } {
  const name = err instanceof DOMException || err instanceof Error ? err.name : '';
  if (name === 'NotAllowedError' || name === 'AbortError') {
    return {
      cancelled: true,
      error: 'Biometric prompt was cancelled. Use your 4-digit PIN instead.',
    };
  }
  if (name === 'SecurityError') {
    return {
      cancelled: false,
      error: 'Biometrics require HTTPS or localhost. Enter your 4-digit PIN.',
    };
  }
  if (name === 'NotSupportedError' || name === 'InvalidStateError') {
    return {
      cancelled: false,
      error: 'Platform biometrics unavailable on this device. Use your 4-digit PIN.',
    };
  }
  return {
    cancelled: false,
    error: 'Biometric verification failed. Use your 4-digit PIN.',
  };
}

export async function registerBiometric(userName: string): Promise<BiometricResult> {
  if (typeof window === 'undefined' || !window.isSecureContext) {
    return {
      ok: false,
      error: 'Fingerprint registration requires HTTPS or localhost.',
    };
  }

  const supported = await isBiometricSupported();
  if (!supported || typeof navigator.credentials?.create !== 'function') {
    return {
      ok: false,
      error: 'No platform biometric sensor detected on this device.',
    };
  }

  try {
    const challenge = new Uint8Array(new ArrayBuffer(32));
    crypto.getRandomValues(challenge);
    const userId = new Uint8Array(new ArrayBuffer(16));
    crypto.getRandomValues(userId);

    const credential = await navigator.credentials.create({
      publicKey: {
        challenge,
        rp: {
          name: APP_NAME,
        },
        user: {
          id: userId,
          name: userName.trim().toLowerCase().replace(/\s+/g, '-') || 'kharchos-user',
          displayName: userName.trim() || 'KharchOS User',
        },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },  // ES256
          { type: 'public-key', alg: -257 }, // RS256
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'required',
          residentKey: 'preferred',
        },
        timeout: 60000,
        attestation: 'none',
      },
    });

    if (!(credential instanceof PublicKeyCredential) || !credential.rawId) {
      return {
        ok: false,
        error: 'Could not capture biometric credential.',
      };
    }

    const credentialId = bytesToBase64Url(new Uint8Array(credential.rawId));
    const record: StoredBiometricRecord = {
      credentialId,
      createdAt: new Date().toISOString(),
    };
    localStorage.setItem(STORAGE_KEYS.BIOMETRIC_CREDENTIAL, JSON.stringify(record));
    return { ok: true };
  } catch (err) {
    const mapped = mapWebAuthnError(err);
    return { ok: false, cancelled: mapped.cancelled, error: mapped.error };
  }
}

export async function verifyBiometric(): Promise<BiometricResult> {
  const stored = readBiometricRecord();
  if (!stored) {
    return { ok: false, error: 'Biometric unlock is not enabled.' };
  }

  if (typeof window === 'undefined' || !window.isSecureContext || typeof navigator.credentials?.get !== 'function') {
    return {
      ok: false,
      error: 'Biometrics unavailable in this context. Use your 4-digit PIN.',
    };
  }

  try {
    const challenge = new Uint8Array(new ArrayBuffer(32));
    crypto.getRandomValues(challenge);
    const rawIdBytes = base64UrlToBytes(stored.credentialId);

    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge,
        allowCredentials: [
          {
            id: rawIdBytes,
            type: 'public-key',
            transports: ['internal'],
          },
        ],
        userVerification: 'required',
        timeout: 60000,
      },
    });

    if (!(assertion instanceof PublicKeyCredential) || !assertion.response) {
      return { ok: false, error: 'Invalid biometric response. Enter your PIN.' };
    }

    return { ok: true };
  } catch (err) {
    const mapped = mapWebAuthnError(err);
    return { ok: false, cancelled: mapped.cancelled, error: mapped.error };
  }
}

export function getSavedAutoLockMs(): number {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.AUTO_LOCK_MS);
    if (raw === null) return DEFAULT_AUTO_LOCK_MS;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : DEFAULT_AUTO_LOCK_MS;
  } catch {
    return DEFAULT_AUTO_LOCK_MS;
  }
}

export function saveAutoLockMs(ms: number): void {
  localStorage.setItem(STORAGE_KEYS.AUTO_LOCK_MS, String(ms));
}

export function resetVaultLocalData(): void {
  const keysToClear = [
    STORAGE_KEYS.PIN_RECORD,
    STORAGE_KEYS.PIN_LOCKOUT,
    STORAGE_KEYS.BIOMETRIC_CREDENTIAL,
    STORAGE_KEYS.AUTO_LOCK_MS,
    STORAGE_KEYS.DASHBOARD_CACHE,
    STORAGE_KEYS.OFFLINE_QUEUE,
    STORAGE_KEYS.PENDING_MUTATIONS,
    STORAGE_KEYS.TRANSACTIONS,
    STORAGE_KEYS.BUDGET_CONFIG,
    STORAGE_KEYS.MONTHLY_BUDGETS,
    STORAGE_KEYS.SHEET_URL,
    STORAGE_KEYS.LAST_SYNCED_AT,
    STORAGE_KEYS.QUICK_PRESETS,
    STORAGE_KEYS.AI_INSIGHTS_CACHE,
    STORAGE_KEYS.USER_AI_KEY,
    STORAGE_KEYS.USER_AI_MODEL,
    STORAGE_KEYS.PROFILE_AVATAR,
    STORAGE_KEYS.USER_NAME,
    STORAGE_KEYS.USER_SUBTITLE,
    STORAGE_KEYS.IOS_INSTALL_DISMISSED,
    STORAGE_KEYS.GAS_URL,
    STORAGE_KEYS.API_SECRET,
  ];
  for (const key of keysToClear) {
    localStorage.removeItem(key);
  }
  try {
    sessionStorage.removeItem(STORAGE_KEYS.HIDDEN_AT);
  } catch {
    // Ignore restricted sessionStorage
  }
}
