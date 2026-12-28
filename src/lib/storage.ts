import { auth } from './firebase';
import type { StorageStats, UploadKind, UploadResult } from '../types/media';

export interface UploadProgress {
  loaded: number;
  total: number;
  percent: number;
  speedBps: number;
}

let r2EnabledCache: { value: boolean; checkedAt: number } | null = null;

async function isR2Enabled(): Promise<boolean> {
  const now = Date.now();
  if (r2EnabledCache && now - r2EnabledCache.checkedAt < 60_000) {
    return r2EnabledCache.value;
  }
  try {
    const resp = await fetch('/api/storage/stats');
    if (!resp.ok) return false;
    const stats = (await resp.json()) as StorageStats;
    const enabled = Boolean(stats.r2Configured);
    r2EnabledCache = { value: enabled, checkedAt: now };
    return enabled;
  } catch {
    return false;
  }
}

async function uploadDirectToR2(
  file: Blob,
  kind: UploadKind,
  filename: string,
  idToken: string,
  onProgress?: (p: UploadProgress) => void,
  signal?: AbortSignal
): Promise<UploadResult> {
  const presignResp = await fetch('/api/storage/r2/presign', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      kind,
      filename: filename.slice(0, 120),
      mimeType: file.type || '',
      sizeBytes: file.size,
    }),
  });
  const presignData = (await presignResp.json().catch(() => ({}))) as {
    fileId?: string;
    uploadUrl?: string;
    mimeType?: string;
    error?: string;
  };
  if (!presignResp.ok || !presignData.fileId || !presignData.uploadUrl || !presignData.mimeType) {
    throw new Error(presignData.error || `Failed to prepare R2 upload (HTTP ${presignResp.status})`);
  }

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', presignData.uploadUrl!, true);
    xhr.setRequestHeader('Content-Type', presignData.mimeType!);

    const startedAt = Date.now();
    xhr.upload.onprogress = (evt) => {
      if (!evt.lengthComputable || !onProgress) return;
      const elapsedSec = Math.max(0.1, (Date.now() - startedAt) / 1000);
      onProgress({
        loaded: evt.loaded,
        total: evt.total,
        percent: Math.min(99, Math.round((evt.loaded / evt.total) * 100)),
        speedBps: evt.loaded / elapsedSec,
      });
    };

    if (signal?.aborted) {
      reject(new Error('Upload cancelled.'));
      return;
    }
    const onAbort = () => xhr.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    const cleanupAbort = () => signal?.removeEventListener('abort', onAbort);

    xhr.onload = () => {
      cleanupAbort();
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
      } else {
        reject(new Error(`Cloudflare R2 upload failed (HTTP ${xhr.status}). Check R2 CORS settings.`));
      }
    };
    xhr.onerror = () => {
      cleanupAbort();
      reject(new Error('Network or CORS error uploading directly to Cloudflare R2.'));
    };
    xhr.onabort = () => {
      cleanupAbort();
      reject(new Error('Upload cancelled.'));
    };
    xhr.send(file);
  });

  const completeResp = await fetch('/api/storage/r2/complete', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ fileId: presignData.fileId }),
  });
  const result = (await completeResp.json().catch(() => ({}))) as UploadResult & { error?: string };
  if (!completeResp.ok || !result.fileId || !result.url) {
    throw new Error(result.error || `Failed to finalize R2 upload (HTTP ${completeResp.status})`);
  }
  onProgress?.({ loaded: file.size, total: file.size, percent: 100, speedBps: 0 });
  return result;
}

export async function uploadMediaFile(
  file: Blob,
  kind: UploadKind,
  filename: string,
  onProgress?: (p: UploadProgress) => void,
  signal?: AbortSignal
): Promise<UploadResult> {
  if (signal?.aborted) {
    throw new Error('Upload cancelled.');
  }
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in before uploading.');
  }
  const idToken = await user.getIdToken();

  // Use direct browser-to-Cloudflare R2 upload when R2 is configured (fastest for large videos!).
  // If browser hits a CORS/network hiccup, automatically fall back to server-side upload (which still stores permanently in R2).
  if (kind !== 'subtitle' && (await isR2Enabled())) {
    try {
      return await uploadDirectToR2(file, kind, filename, idToken, onProgress, signal);
    } catch (err) {
      if (signal?.aborted) throw err;
      const msg = err instanceof Error ? err.message : '';
      const isDirectR2NetworkOrCors =
        /CORS|Network|R2 upload failed/i.test(msg);
      if (!isDirectR2NetworkOrCors) {
        throw err;
      }
      // Reset progress cleanly before streaming through ClipSave server into R2
      onProgress?.({ loaded: 0, total: file.size, percent: 0, speedBps: 0 });
    }
  }

  return new Promise<UploadResult>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const qs = new URLSearchParams({ kind, name: filename.slice(0, 100) });
    xhr.open('POST', `/api/storage/upload?${qs.toString()}`, true);
    xhr.setRequestHeader('Authorization', `Bearer ${idToken}`);
    if (file.type) {
      xhr.setRequestHeader('Content-Type', file.type);
    }

    const startedAt = Date.now();
    xhr.upload.onprogress = (evt) => {
      if (!evt.lengthComputable || !onProgress) return;
      const elapsedSec = Math.max(0.1, (Date.now() - startedAt) / 1000);
      onProgress({
        loaded: evt.loaded,
        total: evt.total,
        percent: Math.min(100, Math.round((evt.loaded / evt.total) * 100)),
        speedBps: evt.loaded / elapsedSec,
      });
    };

    if (signal?.aborted) {
      reject(new Error('Upload cancelled.'));
      return;
    }
    const onAbort = () => xhr.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    const cleanupAbort = () => signal?.removeEventListener('abort', onAbort);

    xhr.onload = () => {
      cleanupAbort();
      try {
        const data = JSON.parse(xhr.responseText || '{}') as UploadResult & { error?: string };
        if (xhr.status >= 200 && xhr.status < 300 && data.fileId && data.url) {
          resolve(data);
        } else {
          reject(new Error(data.error || `Upload failed (HTTP ${xhr.status})`));
        }
      } catch {
        reject(new Error(`Upload failed (HTTP ${xhr.status})`));
      }
    };

    xhr.onerror = () => {
      cleanupAbort();
      reject(new Error('Network error during upload.'));
    };
    xhr.onabort = () => {
      cleanupAbort();
      reject(new Error('Upload cancelled.'));
    };
    xhr.send(file);
  });
}

export async function deleteStoredFile(
  kind: UploadKind,
  fileId: string,
  superAdminToken?: string
): Promise<void> {
  if (!fileId) return;
  let token = superAdminToken || '';
  if (!token) {
    const user = auth.currentUser;
    if (!user) return;
    token = await user.getIdToken();
  }
  const resp = await fetch(`/api/storage/${encodeURIComponent(kind)}/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!resp.ok && resp.status !== 404) {
    const data = (await resp.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || `Failed to delete stored file (HTTP ${resp.status})`);
  }
}

export async function fetchStorageStats(): Promise<StorageStats> {
  const resp = await fetch('/api/storage/stats');
  if (!resp.ok) throw new Error('Unable to load storage stats.');
  return (await resp.json()) as StorageStats;
}

export async function fetchAdminOverview(superAdminToken?: string): Promise<Record<string, unknown>> {
  let token = superAdminToken || '';
  if (!token && auth.currentUser) {
    token = await auth.currentUser.getIdToken();
  }
  const resp = await fetch('/api/admin/overview', {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!resp.ok) {
    const data = (await resp.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || `Unable to load admin overview (HTTP ${resp.status})`);
  }
  return (await resp.json()) as Record<string, unknown>;
}

export interface StoredFileSummary {
  fileId: string;
  kind: UploadKind;
  ext: string;
  mimeType: string;
  sizeBytes: number;
  originalName: string;
  ownerUid: string;
  createdAt: string;
  url: string;
}

export async function fetchAdminFiles(superAdminToken?: string): Promise<StoredFileSummary[]> {
  let token = superAdminToken || '';
  if (!token && auth.currentUser) {
    token = await auth.currentUser.getIdToken();
  }
  const resp = await fetch('/api/admin/files', {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!resp.ok) {
    const data = (await resp.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || `Unable to load stored files (HTTP ${resp.status})`);
  }
  const data = (await resp.json()) as { files?: StoredFileSummary[] };
  return Array.isArray(data.files) ? data.files : [];
}

export interface CapturedVideoMeta {
  durationSec: number;
  width: number;
  height: number;
  frames: { blob: Blob; previewUrl: string }[];
}

export async function extractVideoMetaAndFrames(file: File): Promise<CapturedVideoMeta> {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;
    video.crossOrigin = 'anonymous';
    video.src = objectUrl;

    let finished = false;
    let bestDuration = 0;
    let bestWidth = 0;
    let bestHeight = 0;
    const frames: { blob: Blob; previewUrl: string }[] = [];

    const finish = () => {
      if (finished) return;
      finished = true;
      window.clearTimeout(failSafeTimer);
      video.pause();
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(objectUrl);
      resolve({ durationSec: bestDuration, width: bestWidth, height: bestHeight, frames });
    };

    const failSafeTimer = window.setTimeout(() => {
      finish();
    }, 9_000);

    video.onerror = () => {
      finish();
    };

    video.onloadedmetadata = () => {
      if (Number.isFinite(video.duration) && video.duration > 0) {
        bestDuration = Math.max(1, Math.round(video.duration));
      }
      bestWidth = video.videoWidth || 1280;
      bestHeight = video.videoHeight || 720;
    };

    const captureCurrentFrame = async (width: number, height: number): Promise<boolean> => {
      try {
        const canvas = document.createElement('canvas');
        const targetW = Math.min(720, width || 720);
        const targetH = Math.max(180, Math.round((targetW * (height || 540)) / (width || 720)));
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) return false;
        ctx.drawImage(video, 0, 0, targetW, targetH);
        const blob = await new Promise<Blob | null>((resBlob) =>
          canvas.toBlob((b) => resBlob(b), 'image/jpeg', 0.82)
        );
        if (blob && blob.size > 512) {
          frames.push({ blob, previewUrl: URL.createObjectURL(blob) });
          return true;
        }
      } catch {
        // Skip frame on browser seek failure
      }
      return false;
    };

    video.onloadeddata = async () => {
      if (finished) return;
      if (Number.isFinite(video.duration) && video.duration > 0) {
        bestDuration = Math.max(1, Math.round(video.duration));
      }
      bestWidth = video.videoWidth || bestWidth || 1280;
      bestHeight = video.videoHeight || bestHeight || 720;

      // Capture an initial decoded frame immediately so mobile always has at least 1 thumbnail.
      await captureCurrentFrame(bestWidth, bestHeight);

      const captureRatios = bestDuration >= 6 ? [0.2, 0.5, 0.8] : [];
      for (const ratio of captureRatios) {
        if (finished) break;
        const seekTime = Math.min(Math.max(0.2, bestDuration * ratio), Math.max(0.2, bestDuration - 0.2));
        await new Promise<void>((resSeek) => {
          const doneSeek = () => {
            video.removeEventListener('seeked', doneSeek);
            window.clearTimeout(t);
            resSeek();
          };
          const t = window.setTimeout(doneSeek, 1_500);
          video.addEventListener('seeked', doneSeek);
          try {
            video.currentTime = seekTime;
          } catch {
            doneSeek();
          }
        });
        await captureCurrentFrame(bestWidth, bestHeight);
      }

      finish();
    };

    video.load();
  });
}
