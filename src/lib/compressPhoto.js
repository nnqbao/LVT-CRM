/**
 * Ảnh bằng chứng nhẹ hơn (owner 2026-12-22): phone photos are 3–8 MB. Before the upload the browser shrinks them
 * to at most 2400 px (a photographed page stays readable) and saves WebP; iPhones cannot write WebP, so they get
 * a JPEG of the same size. The photo's GPS position and camera data are dropped with it. Other files, small
 * pictures and anything the browser cannot read are sent as they are.
 */
export const PHOTO_MAX_EDGE = 2400;
const SMALL_ENOUGH = 300 * 1024;
const QUALITY = 0.82;

export function isPhoto(file) {
  return /\.(png|jpe?g|webp)$/i.test(String(file?.name || ''));
}

export function photoSize(width, height, edge = PHOTO_MAX_EDGE) {
  const scale = Math.min(1, edge / Math.max(width, height, 1));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export function photoName(name, type) {
  return `${String(name || 'anh').replace(/\.[^.]+$/, '') || 'anh'}.${type === 'image/webp' ? 'webp' : 'jpg'}`;
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('INVALID_FILE'));
    image.src = url;
  });
}

const encode = (canvas, type) => new Promise((resolve) => canvas.toBlob(resolve, type, QUALITY));

export async function compressPhoto(file) {
  if (!isPhoto(file) || file.size <= SMALL_ENOUGH) return file;
  const url = URL.createObjectURL(file);
  try {
    const image = await loadImage(url);
    const size = photoSize(image.naturalWidth, image.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext('2d');
    if (!context) return file;
    // JPEG has no transparency: a see-through screenshot would turn black.
    context.fillStyle = '#fff';
    context.fillRect(0, 0, size.width, size.height);
    context.drawImage(image, 0, 0, size.width, size.height);
    let blob = await encode(canvas, 'image/webp');
    if (blob?.type !== 'image/webp') blob = await encode(canvas, 'image/jpeg');
    if (!blob?.size || blob.size >= file.size) return file;
    return new File([blob], photoName(file.name, blob.type), { type: blob.type });
  } catch {
    return file;
  } finally {
    URL.revokeObjectURL(url);
  }
}
