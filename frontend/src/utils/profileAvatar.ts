export const AVATAR_EXPORT_SIZE = 256;
export const AVATAR_JPEG_QUALITY = 0.84;
export const MAX_AVATAR_SOURCE_BYTES = 12 * 1024 * 1024; // 12 MB raw upload limit before downscaling

export interface AvatarCropState {
  zoom: number; // 1.0 .. 3.0
  panX: number; // -1.0 .. 1.0 (normalized against max pan shift)
  panY: number; // -1.0 .. 1.0
  rotation: number; // 0 | 90 | 180 | 270
}

export interface LoadedAvatarSource {
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}

export const DEFAULT_AVATAR_CROP: AvatarCropState = {
  zoom: 1,
  panX: 0,
  panY: 0,
  rotation: 0,
};

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function loadHtmlImageFromUrl(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode selected image.'));
    img.src = url;
  });
}

/**
 * Decodes either a picked File/Blob or an existing data URL cleanly,
 * automatically normalizing EXIF orientation where createImageBitmap supports it.
 */
export async function loadAvatarImageSource(
  input: Blob | string
): Promise<LoadedAvatarSource> {
  if (typeof input === 'string') {
    const img = await loadHtmlImageFromUrl(input);
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!width || !height) {
      throw new Error('Invalid profile image dimensions.');
    }
    return {
      source: img,
      width,
      height,
      cleanup: () => {},
    };
  }

  if (input.size <= 0 || input.size > MAX_AVATAR_SOURCE_BYTES) {
    throw new Error('Choose an image smaller than 12 MB.');
  }

  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(input);
    if (!bitmap.width || !bitmap.height) {
      bitmap.close();
      throw new Error('Invalid image file.');
    }
    return {
      source: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      cleanup: () => {
        if (typeof bitmap.close === 'function') {
          bitmap.close();
        }
      },
    };
  }

  const objectUrl = URL.createObjectURL(input);
  try {
    const img = await loadHtmlImageFromUrl(objectUrl);
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!width || !height) {
      throw new Error('Invalid image file.');
    }
    return {
      source: img,
      width,
      height,
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

export function computeAvatarTransform(
  sourceWidth: number,
  sourceHeight: number,
  targetSize: number,
  crop: AvatarCropState
): {
  normRot: number;
  totalScale: number;
  shiftX: number;
  shiftY: number;
  maxShiftX: number;
  maxShiftY: number;
} {
  const normRot = ((Math.round(crop.rotation) % 360) + 360) % 360;
  const quarterTurn = normRot === 90 || normRot === 270;
  const rw = quarterTurn ? sourceHeight : sourceWidth;
  const rh = quarterTurn ? sourceWidth : sourceHeight;

  const coverScale = Math.max(targetSize / rw, targetSize / rh);
  const totalScale = coverScale * clamp(crop.zoom, 1, 3);
  const maxShiftX = Math.max(0, (rw * totalScale - targetSize) / 2);
  const maxShiftY = Math.max(0, (rh * totalScale - targetSize) / 2);
  const shiftX = clamp(crop.panX, -1, 1) * maxShiftX;
  const shiftY = clamp(crop.panY, -1, 1) * maxShiftY;

  return { normRot, totalScale, shiftX, shiftY, maxShiftX, maxShiftY };
}

/**
 * Shared canvas renderer used by both the live interactive preview and the final
 * 256x256 JPEG export so the circular crop matches 1:1 with zero drift.
 */
export function drawAvatarToCanvas(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  targetSize: number,
  crop: AvatarCropState
): void {
  const { normRot, totalScale, shiftX, shiftY } = computeAvatarTransform(
    sourceWidth,
    sourceHeight,
    targetSize,
    crop
  );

  ctx.save();
  ctx.fillStyle = '#08090A';
  ctx.fillRect(0, 0, targetSize, targetSize);
  ctx.translate(targetSize / 2 + shiftX, targetSize / 2 + shiftY);
  ctx.rotate((normRot * Math.PI) / 180);
  ctx.scale(totalScale, totalScale);
  ctx.drawImage(source, -sourceWidth / 2, -sourceHeight / 2, sourceWidth, sourceHeight);
  ctx.restore();
}

export function exportCroppedAvatarDataUrl(
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  crop: AvatarCropState,
  exportSize = AVATAR_EXPORT_SIZE,
  quality = AVATAR_JPEG_QUALITY
): string {
  const canvas = document.createElement('canvas');
  canvas.width = exportSize;
  canvas.height = exportSize;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable.');
  }
  drawAvatarToCanvas(ctx, source, sourceWidth, sourceHeight, exportSize, crop);
  return canvas.toDataURL('image/jpeg', quality);
}
