import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { ArrowRight, Camera, Loader2, Trash2, User } from 'lucide-react';
import { getUserInitial } from '../../utils/format';
import { haptics } from '../../utils/haptics';
import {
  DEFAULT_AVATAR_CROP,
  exportCroppedAvatarDataUrl,
  loadAvatarImageSource,
} from '../../utils/profileAvatar';

export interface ProfileStepResult {
  name: string;
  subtitle: string;
  avatarDataUrl: string | null;
}

interface ProfileStepCardProps {
  initialName?: string;
  initialSubtitle?: string;
  initialAvatar?: string | null;
  submitLabel?: string;
  onComplete: (result: ProfileStepResult) => void;
}

export function ProfileStepCard({
  initialName = '',
  initialSubtitle = '',
  initialAvatar = null,
  submitLabel = 'Continue',
  onComplete,
}: ProfileStepCardProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [name, setName] = useState(initialName);
  const [subtitle, setSubtitle] = useState(initialSubtitle);
  const [avatarDataUrl, setAvatarDataUrl] = useState<string | null>(initialAvatar);
  const [isProcessingPhoto, setIsProcessingPhoto] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const liveInitial = getUserInitial(name.trim() || 'U');

  const handlePhotoPick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    haptics.light();
    setIsProcessingPhoto(true);
    setErrorMsg(null);
    try {
      const decoded = await loadAvatarImageSource(file);
      try {
        const compressed = exportCroppedAvatarDataUrl(
          decoded.source,
          decoded.width,
          decoded.height,
          DEFAULT_AVATAR_CROP
        );
        setAvatarDataUrl(compressed);
        haptics.success();
      } finally {
        decoded.cleanup();
      }
    } catch (err) {
      haptics.error();
      setErrorMsg(err instanceof Error ? err.message : 'Unable to process selected photo.');
    } finally {
      setIsProcessingPhoto(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) {
      haptics.error();
      setErrorMsg('Please enter your name to personalize your account.');
      return;
    }
    haptics.success();
    onComplete({
      name: cleanName.slice(0, 32),
      subtitle: subtitle.trim().slice(0, 40),
      avatarDataUrl,
    });
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="w-full bento-card rounded-3xl p-5 space-y-4 text-left"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={(e) => void handlePhotoPick(e)}
        className="hidden"
      />

      {/* Centered Avatar Picker */}
      <div className="flex flex-col items-center gap-2">
        <button
          type="button"
          onClick={() => {
            haptics.light();
            fileInputRef.current?.click();
          }}
          aria-label="Choose profile photo"
          className="relative w-20 h-20 rounded-full bg-surface-elevated border-2 border-accent/50 overflow-hidden flex items-center justify-center text-2xl font-extrabold text-accent cursor-pointer hover:border-accent transition-colors"
        >
          {avatarDataUrl ? (
            <img
              src={avatarDataUrl}
              alt={name.trim() || 'Profile'}
              className="w-full h-full object-cover"
            />
          ) : (
            liveInitial
          )}

          <span className="absolute bottom-0 right-0 w-6 h-6 rounded-full bg-accent text-accent-ink flex items-center justify-center shadow-xs">
            {isProcessingPhoto ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <Camera className="w-3 h-3" strokeWidth={2.5} />
            )}
          </span>
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              haptics.light();
              fileInputRef.current?.click();
            }}
            className="text-xs font-semibold text-accent hover:underline cursor-pointer"
          >
            {avatarDataUrl ? 'Change photo' : 'Add profile photo (optional)'}
          </button>

          {avatarDataUrl && (
            <button
              type="button"
              onClick={() => {
                haptics.light();
                setAvatarDataUrl(null);
              }}
              aria-label="Remove chosen photo"
              className="text-ink-muted hover:text-danger cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Name Field */}
      <div>
        <label
          htmlFor="onboarding-name-input"
          className="block text-xs font-semibold text-ink-muted mb-1"
        >
          Your Name <span className="text-accent">*</span>
        </label>
        <div className="relative">
          <User className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            id="onboarding-name-input"
            type="text"
            maxLength={32}
            value={name}
            onChange={(e) => {
              setErrorMsg(null);
              setName(e.target.value);
            }}
            placeholder="e.g. Rohan Sharma"
            autoComplete="name"
            className="w-full h-11 pl-10 pr-3.5 rounded-2xl bg-surface-elevated border border-subtle text-sm font-semibold text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent"
          />
        </div>
      </div>

      {/* Optional Tagline */}
      <div>
        <label
          htmlFor="onboarding-subtitle-input"
          className="block text-xs font-semibold text-ink-muted mb-1"
        >
          Account Tagline (Optional)
        </label>
        <input
          id="onboarding-subtitle-input"
          type="text"
          maxLength={40}
          value={subtitle}
          onChange={(e) => setSubtitle(e.target.value)}
          placeholder="e.g. Monthly Personal Budget"
          className="w-full h-10 px-3.5 rounded-2xl bg-surface-elevated border border-subtle text-xs text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent"
        />
      </div>

      {errorMsg && (
        <p className="text-xs font-medium text-danger text-center">{errorMsg}</p>
      )}

      <button
        type="submit"
        disabled={isProcessingPhoto}
        className="w-full py-3.5 px-4 rounded-2xl bg-accent text-accent-ink font-bold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-60 cursor-pointer"
      >
        <span>{submitLabel}</span>
        <ArrowRight className="w-4 h-4" strokeWidth={2.5} />
      </button>
    </form>
  );
}
