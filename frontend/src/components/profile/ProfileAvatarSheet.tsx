import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { AnimatePresence, motion, useDragControls } from 'framer-motion';
import {
  Camera,
  Check,
  ImagePlus,
  Loader2,
  RotateCw,
  Trash2,
  Undo2,
  User,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { USER_NAME } from '../../config/appConfig';
import { useApp, useFinance } from '../../context/contextStore';
import { getUserInitial } from '../../utils/format';
import { haptics } from '../../utils/haptics';
import {
  AVATAR_EXPORT_SIZE,
  clamp,
  computeAvatarTransform,
  DEFAULT_AVATAR_CROP,
  drawAvatarToCanvas,
  exportCroppedAvatarDataUrl,
  loadAvatarImageSource,
  type AvatarCropState,
  type LoadedAvatarSource,
} from '../../utils/profileAvatar';

const PREVIEW_DISPLAY_PX = 168;

interface SheetBodyProps {
  existingAvatar: string | null;
  initialName: string;
  initialSubtitle: string;
  onSaveAvatar: (dataUrl: string) => void;
  onUpdateProfile: (updates: { name: string; subtitle?: string }) => void;
  onRemoveAvatar: () => void;
  onClose: () => void;
}

function ProfileAvatarSheetInner({
  existingAvatar,
  initialName,
  initialSubtitle,
  onSaveAvatar,
  onUpdateProfile,
  onRemoveAvatar,
  onClose,
}: SheetBodyProps) {
  const { showToast } = useFinance();
  const dragControls = useDragControls();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const loadedSourceRef = useRef<LoadedAvatarSource | null>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startPanX: number;
    startPanY: number;
  } | null>(null);

  const [nameInput, setNameInput] = useState(initialName);
  const [subtitleInput, setSubtitleInput] = useState(initialSubtitle);
  const [hasImage, setHasImage] = useState(Boolean(existingAvatar));
  const [photoDirty, setPhotoDirty] = useState(false);
  const [sourceRevision, setSourceRevision] = useState(0);
  const [crop, setCrop] = useState<AvatarCropState>(DEFAULT_AVATAR_CROP);
  const [isLoading, setIsLoading] = useState(Boolean(existingAvatar));
  const [isSaving, setIsSaving] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const liveInitial = getUserInitial(nameInput.trim() || initialName || USER_NAME);

  const replaceLoadedSource = async (input: Blob | string) => {
    setIsLoading(true);
    setErrorMsg(null);
    setConfirmRemove(false);
    try {
      const decoded = await loadAvatarImageSource(input);
      loadedSourceRef.current?.cleanup();
      loadedSourceRef.current = decoded;
      setCrop(DEFAULT_AVATAR_CROP);
      setHasImage(true);
      setPhotoDirty(true);
      setSourceRevision((r) => r + 1);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load selected photo.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    if (existingAvatar) {
      void loadAvatarImageSource(existingAvatar)
        .then((decoded) => {
          if (cancelled) {
            decoded.cleanup();
            return;
          }
          loadedSourceRef.current?.cleanup();
          loadedSourceRef.current = decoded;
          setHasImage(true);
          setPhotoDirty(false);
          setSourceRevision((r) => r + 1);
          setIsLoading(false);
        })
        .catch(() => {
          if (!cancelled) {
            setHasImage(false);
            setIsLoading(false);
          }
        });
    }

    return () => {
      cancelled = true;
      loadedSourceRef.current?.cleanup();
      loadedSourceRef.current = null;
    };
  }, [existingAvatar]);

  // Repaint shared 256x256 canvas preview whenever image or crop state changes.
  useEffect(() => {
    const loaded = loadedSourceRef.current;
    const canvas = canvasRef.current;
    if (!loaded || !canvas || !hasImage) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    drawAvatarToCanvas(ctx, loaded.source, loaded.width, loaded.height, AVATAR_EXPORT_SIZE, crop);
  }, [hasImage, sourceRevision, crop]);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    haptics.light();
    void replaceLoadedSource(file);
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!loadedSourceRef.current || isLoading) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startPanX: crop.panX,
      startPanY: crop.panY,
    };
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const drag = dragStateRef.current;
    const loaded = loadedSourceRef.current;
    if (!drag || drag.pointerId !== e.pointerId || !loaded) return;
    e.stopPropagation();

    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    const { maxShiftX, maxShiftY } = computeAvatarTransform(
      loaded.width,
      loaded.height,
      AVATAR_EXPORT_SIZE,
      crop
    );
    const scaleToCanvas = AVATAR_EXPORT_SIZE / PREVIEW_DISPLAY_PX;

    setPhotoDirty(true);
    setCrop((prev) => ({
      ...prev,
      panX:
        maxShiftX > 0.5
          ? clamp(drag.startPanX + (dx * scaleToCanvas) / maxShiftX, -1, 1)
          : 0,
      panY:
        maxShiftY > 0.5
          ? clamp(drag.startPanY + (dy * scaleToCanvas) / maxShiftY, -1, 1)
          : 0,
    }));
  };

  const handlePointerUpOrCancel = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragStateRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const handleRotate = () => {
    haptics.light();
    setPhotoDirty(true);
    setCrop((prev) => ({
      ...prev,
      panX: 0,
      panY: 0,
      rotation: (prev.rotation + 90) % 360,
    }));
  };

  const handleResetCrop = () => {
    haptics.light();
    setPhotoDirty(true);
    setCrop(DEFAULT_AVATAR_CROP);
  };

  const handleSave = (e?: FormEvent) => {
    e?.preventDefault();
    if (isSaving) return;
    const trimmedName = nameInput.trim();
    if (!trimmedName) {
      haptics.error();
      setErrorMsg('Display name is required.');
      return;
    }

    setIsSaving(true);
    setErrorMsg(null);
    try {
      onUpdateProfile({
        name: trimmedName,
        subtitle: subtitleInput.trim(),
      });

      let savedPhoto = false;
      const loaded = loadedSourceRef.current;
      if (hasImage && loaded && (photoDirty || !existingAvatar)) {
        const dataUrl = exportCroppedAvatarDataUrl(
          loaded.source,
          loaded.width,
          loaded.height,
          crop
        );
        onSaveAvatar(dataUrl);
        savedPhoto = true;
      }

      haptics.success();
      showToast({
        title: savedPhoto ? 'Profile & photo updated' : 'Profile updated',
        subtitle: trimmedName,
        tone: 'success',
      });
      onClose();
    } catch (err) {
      haptics.error();
      setErrorMsg(err instanceof Error ? err.message : 'Could not save profile.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleRemoveTap = () => {
    if (!confirmRemove) {
      haptics.light();
      setConfirmRemove(true);
      return;
    }
    onRemoveAvatar();
    haptics.success();
    showToast({
      title: 'Profile photo removed',
      subtitle: 'Reverted avatar to initial letter',
      tone: 'info',
    });
    onClose();
  };

  return (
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
          onClose();
        }
      }}
      onClick={(e) => e.stopPropagation()}
      role="dialog"
      aria-modal="true"
      aria-label="Edit Profile"
      className="w-full max-w-[430px] max-h-[92dvh] overflow-y-auto rounded-t-[28px] bg-surface border-t border-x border-subtle px-4 pt-2.5 pb-5 safe-bottom-dock shadow-2xl"
    >
      {/* Drag Handle */}
      <div
        onPointerDown={(e) => dragControls.start(e)}
        className="flex justify-center pb-2.5 cursor-grab active:cursor-grabbing touch-none"
      >
        <div className="w-10 h-1 rounded-full bg-ink-muted/35" />
      </div>

      {/* Header */}
      <div className="flex items-center justify-between gap-2 pb-2">
        <div>
          <h2 className="text-sm font-bold text-ink">Edit Profile</h2>
          <p className="text-[11px] text-ink-muted">
            Update display name, tagline &amp; avatar photo
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            haptics.light();
            onClose();
          }}
          aria-label="Close Edit Profile"
          className="w-8 h-8 rounded-full bg-surface-elevated border border-subtle flex items-center justify-center text-ink-muted hover:text-ink cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileChange}
        className="hidden"
      />

      <form onSubmit={handleSave} className="space-y-3">
        {/* Circular Interactive Crop Preview */}
        <div className="flex flex-col items-center py-2">
          <div className="relative w-[168px] h-[168px] rounded-full border-2 border-accent/60 bg-surface-elevated overflow-hidden flex items-center justify-center shadow-lg">
            {hasImage ? (
              <canvas
                ref={canvasRef}
                width={AVATAR_EXPORT_SIZE}
                height={AVATAR_EXPORT_SIZE}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUpOrCancel}
                onPointerCancel={handlePointerUpOrCancel}
                className="w-full h-full touch-none cursor-grab active:cursor-grabbing select-none"
              />
            ) : (
              <button
                type="button"
                onClick={() => {
                  haptics.light();
                  fileInputRef.current?.click();
                }}
                className="w-full h-full flex flex-col items-center justify-center gap-1.5 text-ink-muted hover:text-ink cursor-pointer"
              >
                <span className="w-14 h-14 rounded-full bg-accent/15 text-accent text-2xl font-extrabold flex items-center justify-center">
                  {liveInitial}
                </span>
                <span className="text-xs font-semibold flex items-center gap-1 text-accent">
                  <Camera className="w-3.5 h-3.5" />
                  <span>Add photo</span>
                </span>
              </button>
            )}

            {isLoading && (
              <div className="absolute inset-0 bg-black/55 flex items-center justify-center">
                <Loader2 className="w-6 h-6 text-accent animate-spin" />
              </div>
            )}
          </div>
        </div>

        {/* Crop & Transform Controls (only shown when an image is loaded) */}
        {hasImage && (
          <div className="space-y-2">
            <div className="rounded-2xl bg-surface-elevated border border-subtle px-3.5 py-2 flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  haptics.light();
                  setPhotoDirty(true);
                  setCrop((prev) => ({
                    ...prev,
                    zoom: clamp(Math.round((prev.zoom - 0.15) * 100) / 100, 1, 3),
                  }));
                }}
                aria-label="Zoom out"
                className="w-7 h-7 rounded-lg flex items-center justify-center text-ink-muted hover:text-ink cursor-pointer shrink-0"
              >
                <ZoomOut className="w-4 h-4" />
              </button>

              <input
                type="range"
                min="1"
                max="3"
                step="0.02"
                value={crop.zoom}
                aria-label="Zoom profile photo"
                onChange={(e) => {
                  const nextZoom = clamp(Number(e.target.value) || 1, 1, 3);
                  setPhotoDirty(true);
                  setCrop((prev) => ({ ...prev, zoom: nextZoom }));
                }}
                className="flex-1 accent-[var(--accent-primary)] cursor-pointer"
              />

              <button
                type="button"
                onClick={() => {
                  haptics.light();
                  setPhotoDirty(true);
                  setCrop((prev) => ({
                    ...prev,
                    zoom: clamp(Math.round((prev.zoom + 0.15) * 100) / 100, 1, 3),
                  }));
                }}
                aria-label="Zoom in"
                className="w-7 h-7 rounded-lg flex items-center justify-center text-ink-muted hover:text-ink cursor-pointer shrink-0"
              >
                <ZoomIn className="w-4 h-4" />
              </button>

              <span className="text-[11px] font-mono-nums font-semibold text-ink-muted w-9 text-right shrink-0">
                {crop.zoom.toFixed(1)}×
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  haptics.light();
                  fileInputRef.current?.click();
                }}
                className="py-2 px-2 rounded-2xl bg-surface-elevated border border-subtle text-xs font-semibold text-ink flex items-center justify-center gap-1.5 hover:opacity-90 cursor-pointer"
              >
                <ImagePlus className="w-3.5 h-3.5 text-accent" />
                <span>Replace</span>
              </button>

              <button
                type="button"
                onClick={handleRotate}
                className="py-2 px-2 rounded-2xl bg-surface-elevated border border-subtle text-xs font-semibold text-ink flex items-center justify-center gap-1.5 hover:opacity-90 cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5 text-accent" />
                <span>Rotate</span>
              </button>

              <button
                type="button"
                onClick={handleResetCrop}
                className="py-2 px-2 rounded-2xl bg-surface-elevated border border-subtle text-xs font-semibold text-ink flex items-center justify-center gap-1.5 hover:opacity-90 cursor-pointer"
              >
                <Undo2 className="w-3.5 h-3.5 text-ink-muted" />
                <span>Reset</span>
              </button>
            </div>
          </div>
        )}

        {/* Name & Account Tagline Fields */}
        <div className="space-y-2.5 pt-1">
          <div>
            <label
              htmlFor="profile-name-input"
              className="block text-xs font-semibold text-ink-muted mb-1"
            >
              Display Name
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="profile-name-input"
                type="text"
                maxLength={32}
                value={nameInput}
                onChange={(e) => {
                  setErrorMsg(null);
                  setNameInput(e.target.value);
                }}
                placeholder="Your name (shown in greeting)"
                className="w-full h-11 pl-10 pr-3.5 rounded-2xl bg-surface-elevated border border-subtle text-sm font-semibold text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="profile-subtitle-input"
              className="block text-xs font-semibold text-ink-muted mb-1"
            >
              Account Tagline / Note (Optional)
            </label>
            <input
              id="profile-subtitle-input"
              type="text"
              maxLength={40}
              value={subtitleInput}
              onChange={(e) => setSubtitleInput(e.target.value)}
              placeholder="e.g. Personal Monthly Budget"
              className="w-full h-10 px-3.5 rounded-2xl bg-surface-elevated border border-subtle text-xs text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent"
            />
          </div>
        </div>

        {errorMsg && (
          <p className="text-xs font-medium text-danger text-center">{errorMsg}</p>
        )}

        {/* Save / Choose / Remove Actions */}
        <div className="pt-1 space-y-2">
          <button
            type="submit"
            disabled={isLoading || isSaving}
            className="w-full py-3 px-4 rounded-2xl bg-accent text-accent-ink font-bold text-sm flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform disabled:opacity-50 cursor-pointer"
          >
            {isSaving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Saving Profile...</span>
              </>
            ) : (
              <>
                <Check className="w-4 h-4" strokeWidth={2.5} />
                <span>Save Profile</span>
              </>
            )}
          </button>

          {!hasImage && (
            <button
              type="button"
              onClick={() => {
                haptics.light();
                fileInputRef.current?.click();
              }}
              className="w-full py-2.5 px-4 rounded-2xl bg-surface-elevated border border-subtle text-xs font-semibold text-ink flex items-center justify-center gap-1.5 hover:opacity-90 cursor-pointer"
            >
              <ImagePlus className="w-3.5 h-3.5 text-accent" />
              <span>Upload Profile Photo</span>
            </button>
          )}

          {existingAvatar && (
            <button
              type="button"
              onClick={handleRemoveTap}
              className={`w-full py-2.5 px-4 rounded-2xl text-xs font-bold flex items-center justify-center gap-1.5 border transition-colors cursor-pointer ${
                confirmRemove
                  ? 'bg-danger text-white border-danger'
                  : 'bg-surface-elevated border-subtle text-ink-muted hover:text-danger'
              }`}
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{confirmRemove ? 'Confirm Remove Photo?' : 'Remove Profile Photo'}</span>
            </button>
          )}
        </div>
      </form>
    </motion.div>
  );
}

export function ProfileAvatarSheet() {
  const {
    profileSheetOpen,
    closeProfileSheet,
    profileAvatar,
    userName,
    userSubtitle,
    saveProfileAvatar,
    updateUserProfile,
    removeProfileAvatar,
  } = useApp();

  return (
    <AnimatePresence>
      {profileSheetOpen && (
        <motion.div
          key="profile-avatar-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={closeProfileSheet}
          className="fixed inset-0 z-40 bg-black/70 backdrop-blur-xs flex items-end justify-center"
        >
          <ProfileAvatarSheetInner
            key={`${profileAvatar ? 'img' : 'none'}:${userName}:${userSubtitle}`}
            existingAvatar={profileAvatar}
            initialName={userName}
            initialSubtitle={userSubtitle}
            onSaveAvatar={saveProfileAvatar}
            onUpdateProfile={updateUserProfile}
            onRemoveAvatar={removeProfileAvatar}
            onClose={closeProfileSheet}
          />
        </motion.div>
      )}
    </AnimatePresence>
  );
}
