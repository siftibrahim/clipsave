import { auth } from './firebase';
import type { StorageStats, UploadKind, UploadResult } from '../types/media';

export interface UploadProgress {
  loaded: number;
  total: number;
  percent: number;
  speedBps: number;
}

export async function uploadMediaFile(
  file: Blob,
  kind: UploadKind,
  filename: string,
  onProgress?: (p: UploadProgress) => void
): Promise<UploadResult> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in before uploading.');
  }
  const idToken = await user.getIdToken();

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

    xhr.onload = () => {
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

    xhr.onerror = () => reject(new Error('Network error during upload.'));
    xhr.onabort = () => reject(new Error('Upload cancelled.'));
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
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    video.src = objectUrl;

    const cleanup = () => {
      video.src = '';
      URL.revokeObjectURL(objectUrl);
    };

    const failSafeTimer = window.setTimeout(() => {
      cleanup();
      resolve({ durationSec: 0, width: 0, height: 0, frames: [] });
    }, 10_000);

    video.onerror = () => {
      window.clearTimeout(failSafeTimer);
      cleanup();
      resolve({ durationSec: 0, width: 0, height: 0, frames: [] });
    };

    video.onloadedmetadata = async () => {
      const durationSec = Number.isFinite(video.duration) ? Math.max(0, Math.round(video.duration)) : 0;
      const width = video.videoWidth || 1280;
      const height = video.videoHeight || 720;
      const frames: { blob: Blob; previewUrl: string }[] = [];

      const captureRatios = durationSec >= 6 ? [0.15, 0.45, 0.78] : [0.25];
      const canvas = document.createElement('canvas');
      const targetW = Math.min(960, width || 960);
      const targetH = Math.max(180, Math.round((targetW * (height || 540)) / (width || 960)));
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');

      if (ctx) {
        for (const ratio of captureRatios) {
          try {
            const seekTime = Math.min(Math.max(0.1, durationSec * ratio), Math.max(0.1, durationSec - 0.1));
            await new Promise<void>((resSeek) => {
              const onSeeked = () => {
                video.removeEventListener('seeked', onSeeked);
                resSeek();
              };
              video.addEventListener('seeked', onSeeked);
              video.currentTime = durationSec > 0 ? seekTime : 0;
              window.setTimeout(() => {
                video.removeEventListener('seeked', onSeeked);
                resSeek();
              }, 2000);
            });
            ctx.drawImage(video, 0, 0, targetW, targetH);
            const blob = await new Promise<Blob | null>((resBlob) =>
              canvas.toBlob((b) => resBlob(b), 'image/jpeg', 0.85)
            );
            if (blob) {
              frames.push({ blob, previewUrl: URL.createObjectURL(blob) });
            }
          } catch {
            // Skip frame on browser seek failure
          }
        }
      }

      window.clearTimeout(failSafeTimer);
      cleanup();
      resolve({ durationSec, width, height, frames });
    };
  });
}
