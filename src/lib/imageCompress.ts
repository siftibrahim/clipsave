/**
 * Client-side image compression before upload so channel banners and avatars
 * stay sharp while loading near-instantly on slow mobile networks.
 */
export async function compressImageForUpload(
  file: File,
  options: { maxWidth: number; maxHeight: number; quality?: number }
): Promise<File> {
  if (!file.type.startsWith('image/') || file.type === 'image/gif' || file.type === 'image/svg+xml') {
    return file;
  }

  // Skip tiny already-optimized images
  if (file.size <= 120 * 1024) {
    return file;
  }

  try {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Failed to decode image'));
        el.src = objectUrl;
      });

      const srcW = img.naturalWidth || img.width;
      const srcH = img.naturalHeight || img.height;
      if (!srcW || !srcH) return file;

      const scale = Math.min(1, options.maxWidth / srcW, options.maxHeight / srcH);
      const dstW = Math.max(1, Math.round(srcW * scale));
      const dstH = Math.max(1, Math.round(srcH * scale));

      const canvas = document.createElement('canvas');
      canvas.width = dstW;
      canvas.height = dstH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return file;

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, dstW, dstH);

      const q = options.quality ?? 0.8;
      // Prefer WebP for best size/quality ratio; fallback to JPEG
      const webpBlob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/webp', q)
      );
      const blob =
        webpBlob && webpBlob.type === 'image/webp' && webpBlob.size < file.size
          ? webpBlob
          : await new Promise<Blob | null>((resolve) =>
              canvas.toBlob(resolve, 'image/jpeg', q)
            );

      if (!blob || blob.size >= file.size) {
        return file;
      }

      const ext = blob.type === 'image/webp' ? 'webp' : 'jpg';
      const baseName = file.name.replace(/\.[^/.]+$/, '') || 'image';
      return new File([blob], `${baseName}.${ext}`, {
        type: blob.type,
        lastModified: Date.now(),
      });
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    return file;
  }
}
