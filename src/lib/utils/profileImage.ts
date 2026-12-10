const IMAGE_EXTENSION_REGEX = /\.(jpe?g|png|webp|gif|heic|heif|bmp|avif)$/i;

/**
 * Validates that a selected file is an image (from Gallery or Camera) and not
 * an unrelated file type such as PDF, video, or executable.
 */
export function isAllowedProfileImageFile(file: { name?: string; type?: string }): boolean {
  const mime = (file.type || '').trim().toLowerCase();
  if (mime) {
    return mime.startsWith('image/');
  }
  const name = (file.name || '').trim();
  return IMAGE_EXTENSION_REGEX.test(name);
}

/**
 * Returns true on Android/iOS mobile devices where `<input type="file" capture="user">`
 * opens the native device Camera directly. Desktop browsers ignore `capture` and
 * should use `getUserMedia` live webcam capture instead.
 */
export function isMobileCameraInputPreferred(
  userAgent = '',
  maxTouchPoints = 0
): boolean {
  const ua = userAgent.toLowerCase();
  if (/android|iphone|ipad|ipod|mobile/.test(ua)) {
    return true;
  }
  // iPadOS Safari may report Macintosh with touch points
  if (ua.includes('macintosh') && maxTouchPoints > 1) {
    return true;
  }
  return false;
}

/**
 * Normalizes a gallery or camera File to a compressed JPEG data URI sized cleanly
 * for avatar display and server-side magic-byte inspection.
 */
export async function prepareProfileImageDataUri(
  file: File,
  maxDimension = 900,
  quality = 0.88
): Promise<string> {
  if (!isAllowedProfileImageFile(file)) {
    throw new Error('Please choose a valid photo from your Gallery or Camera.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read the selected image file.'));
      el.src = objectUrl;
    });

    const srcWidth = img.naturalWidth || img.width;
    const srcHeight = img.naturalHeight || img.height;
    if (!srcWidth || !srcHeight) {
      throw new Error('Selected image appears empty or invalid.');
    }

    const scale = Math.min(1, maxDimension / Math.max(srcWidth, srcHeight));
    const targetWidth = Math.max(120, Math.round(srcWidth * scale));
    const targetHeight = Math.max(120, Math.round(srcHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Unable to prepare image preview.');
    }

    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
    return canvas.toDataURL('image/jpeg', quality);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
