export const APP_NAME = 'KharchOS';
export const USER_NAME = 'Bhushan';
export const CURRENCY_SYMBOL = '₹';
export const DEFAULT_AUTO_LOCK_MS = 120000; // 2 minutes
export const APP_VERSION = '2.0.0';

export const FEATURES = {
  INVESTMENTS: false,
  SPLITS: false,
} as const;

export const PIN_LENGTH = 4;
export const MAX_PIN_ATTEMPTS = 5;
export const PIN_LOCKOUT_MS = 30000; // 30 seconds

export interface AutoLockOption {
  label: string;
  valueMs: number; // -1 represents "Never"
}

export const AUTO_LOCK_OPTIONS: readonly AutoLockOption[] = [
  { label: 'Immediate', valueMs: 0 },
  { label: '1 min', valueMs: 60000 },
  { label: '2 min', valueMs: 120000 },
  { label: '5 min', valueMs: 300000 },
  { label: 'Never', valueMs: -1 },
] as const;

export const STORAGE_KEYS = {
  THEME: 'kharchos_theme',
  PRIVACY_MODE: 'kharchos_privacy_mode',
  GAS_URL: 'kharchos_gas_url',
  API_SECRET: 'kharchos_api_secret',
  PIN_RECORD: 'kharchos_pin_record',
  PIN_LOCKOUT: 'kharchos_pin_lockout',
  BIOMETRIC_CREDENTIAL: 'kharchos_biometric_credential',
  AUTO_LOCK_MS: 'kharchos_auto_lock_ms',
  HIDDEN_AT: 'kharchos_hidden_at',
  DASHBOARD_CACHE: 'kharchos_dashboard_cache',
  OFFLINE_QUEUE: 'kharchos_offline_queue',
  PENDING_MUTATIONS: 'kharchos_pending_mutations',
  TRANSACTIONS: 'kharchos_transactions',
  BUDGET_CONFIG: 'kharchos_budget_config',
  MONTHLY_BUDGETS: 'kharchos_monthly_budgets',
  SHEET_URL: 'kharchos_sheet_url',
  LAST_SYNCED_AT: 'kharchos_last_synced_at',
  QUICK_PRESETS: 'kharchos_quick_presets',
  AI_INSIGHTS_CACHE: 'kharchos_ai_insights_cache',
  USER_AI_KEY: 'kharchos_gemini_api_key',
  USER_AI_MODEL: 'kharchos_gemini_model',
  PROFILE_AVATAR: 'kharchos_profile_avatar',
  USER_NAME: 'kharchos_user_name',
  USER_SUBTITLE: 'kharchos_user_subtitle',
  IOS_INSTALL_DISMISSED: 'kharchos_ios_install_dismissed',
} as const;
