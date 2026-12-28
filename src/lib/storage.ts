import { auth } from './firebase';
import type { StorageStats, UploadKind, UploadResult } from '../types/media';

export interface UploadProgress {
  loaded: number;
  total: number;
  percent: number;
  speedBps: number;
  etaSec?: number;
  uploadRoute?: 'r2-parallel' | 'r2-direct' | 'server-relay';
  warning?: string;
}

const STALL_TIMEOUT_MS = 25_000;

function createSpeedMeter(total: number) {
  let lastBytes = 0;
  let lastTime = Date.now();
  let emaSpeed = 0;
  return (loaded: number): { speedBps: number; etaSec: number } => {
    const now = Date.now();
    const dt = (now - lastTime) / 1000;
    if (dt >= 0.25) {
      const inst = Math.max(0, (loaded - lastBytes) / dt);
      emaSpeed = emaSpeed > 0 ? emaSpeed * 0.65 + inst * 0.35 : inst;
      lastBytes = loaded;
      lastTime = now;
    }
    const remaining = Math.max(0, total - loaded);
    const etaSec = emaSpeed > 1024 ? Math.ceil(remaining / emaSpeed) : 0;
    return { speedBps: emaSpeed, etaSec };
  };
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

  let lastErr: unknown;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    if (signal?.aborted) throw new Error('Upload cancelled.');
    try {
      const meter = createSpeedMeter(file.size);
      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('PUT', presignData.uploadUrl!, true);
        xhr.setRequestHeader('Content-Type', presignData.mimeType!);

        let lastActivity = Date.now();
        const stallTimer = window.setInterval(() => {
          if (Date.now() - lastActivity > STALL_TIMEOUT_MS) {
            window.clearInterval(stallTimer);
            xhr.abort();
            reject(new Error('Upload stalled (no data sent for 25s).'));
          }
        }, 2000);

        xhr.upload.onprogress = (evt) => {
          lastActivity = Date.now();
          if (!evt.lengthComputable || !onProgress) return;
          const { speedBps, etaSec } = meter(evt.loaded);
          onProgress({
            loaded: evt.loaded,
            total: evt.total,
            percent: Math.min(99, Math.round((evt.loaded / evt.total) * 100)),
            speedBps,
            etaSec,
            uploadRoute: 'r2-direct',
          });
        };

        const onAbort = () => {
          window.clearInterval(stallTimer);
          xhr.abort();
        };
        signal?.addEventListener('abort', onAbort, { once: true });
        const cleanup = () => {
          window.clearInterval(stallTimer);
          signal?.removeEventListener('abort', onAbort);
        };

        xhr.onload = () => {
          cleanup();
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve();
          } else {
            reject(new Error(`Cloudflare R2 upload failed (HTTP ${xhr.status}). Check R2 CORS settings.`));
          }
        };
        xhr.onerror = () => {
          cleanup();
          reject(new Error('Network or CORS error uploading directly to Cloudflare R2.'));
        };
        xhr.onabort = () => {
          cleanup();
          if (signal?.aborted) reject(new Error('Upload cancelled.'));
        };
        xhr.send(file);
      });
      lastErr = null;
      break;
    } catch (err) {
      if (signal?.aborted) throw err;
      lastErr = err;
      const msg = err instanceof Error ? err.message : '';
      // Do not waste time retrying pure CORS rejection — fail over immediately
      if (/CORS/i.test(msg)) break;
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 400));
      }
    }
  }
  if (lastErr) throw lastErr;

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
  onProgress?.({ loaded: file.size, total: file.size, percent: 100, speedBps: 0, etaSec: 0, uploadRoute: 'r2-direct' });
  return result;
}

const MULTIPART_THRESHOLD_BYTES = 8 * 1024 * 1024; // Use parallel multipart for files >= 8 MB
const MULTIPART_CONCURRENCY = 4;
const MULTIPART_MAX_RETRIES = 3;

async function uploadMultipartToR2(
  file: Blob,
  kind: UploadKind,
  filename: string,
  idToken: string,
  onProgress?: (p: UploadProgress) => void,
  signal?: AbortSignal
): Promise<UploadResult> {
  const initResp = await fetch('/api/storage/r2/multipart/init', {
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
  const initData = (await initResp.json().catch(() => ({}))) as {
    fileId?: string;
    partSize?: number;
    parts?: { partNumber: number; uploadUrl: string }[];
    error?: string;
  };
  if (
    !initResp.ok ||
    !initData.fileId ||
    !initData.partSize ||
    !Array.isArray(initData.parts) ||
    initData.parts.length === 0
  ) {
    throw new Error(initData.error || `Failed to initialize multipart upload (HTTP ${initResp.status})`);
  }

  const fileId = initData.fileId;
  const partSize = initData.partSize;
  const partDescriptors = initData.parts;
  const loadedByPart = new Array<number>(partDescriptors.length).fill(0);
  const completedParts: { partNumber: number; etag: string }[] = [];
  const meter = createSpeedMeter(file.size);
  let lastEmitAt = 0;

  const emitProgress = (force = false) => {
    if (!onProgress) return;
    const now = Date.now();
    if (!force && now - lastEmitAt < 140) return;
    lastEmitAt = now;
    const loaded = loadedByPart.reduce((sum, n) => sum + n, 0);
    const { speedBps, etaSec } = meter(loaded);
    onProgress({
      loaded,
      total: file.size,
      percent: Math.min(99, Math.round((loaded / Math.max(1, file.size)) * 100)),
      speedBps,
      etaSec,
      uploadRoute: 'r2-parallel',
    });
  };

  const abortOnServer = () => {
    void fetch('/api/storage/r2/multipart/abort', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ fileId }),
    }).catch(() => {});
  };

  const uploadSinglePart = async (idx: number): Promise<void> => {
    const desc = partDescriptors[idx];
    const start = (desc.partNumber - 1) * partSize;
    const end = Math.min(file.size, start + partSize);
    const chunkBlob = file.slice(start, end);

    let lastErr: unknown;
    for (let attempt = 1; attempt <= MULTIPART_MAX_RETRIES; attempt += 1) {
      if (signal?.aborted) throw new Error('Upload cancelled.');
      try {
        const etag = await new Promise<string>((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          xhr.open('PUT', desc.uploadUrl, true);
          let lastActivity = Date.now();
          const stallTimer = window.setInterval(() => {
            if (Date.now() - lastActivity > STALL_TIMEOUT_MS) {
              window.clearInterval(stallTimer);
              xhr.abort();
              reject(new Error(`Part ${desc.partNumber} stalled.`));
            }
          }, 2000);

          xhr.upload.onprogress = (evt) => {
            lastActivity = Date.now();
            if (!evt.lengthComputable) return;
            loadedByPart[idx] = Math.min(chunkBlob.size, evt.loaded);
            emitProgress();
          };

          const onAbort = () => {
            window.clearInterval(stallTimer);
            xhr.abort();
          };
          signal?.addEventListener('abort', onAbort, { once: true });
          const cleanup = () => {
            window.clearInterval(stallTimer);
            signal?.removeEventListener('abort', onAbort);
          };

          xhr.onload = () => {
            cleanup();
            if (xhr.status >= 200 && xhr.status < 300) {
              loadedByPart[idx] = chunkBlob.size;
              emitProgress();
              const headerEtag = xhr.getResponseHeader('ETag') || xhr.getResponseHeader('etag') || '';
              resolve(headerEtag.replace(/"/g, '').trim());
            } else {
              reject(new Error(`Part ${desc.partNumber} failed (HTTP ${xhr.status}).`));
            }
          };
          xhr.onerror = () => {
            cleanup();
            reject(new Error(`Network or CORS error uploading part ${desc.partNumber} to Cloudflare R2.`));
          };
          xhr.onabort = () => {
            cleanup();
            if (signal?.aborted) reject(new Error('Upload cancelled.'));
          };
          xhr.send(chunkBlob);
        });
        completedParts.push({ partNumber: desc.partNumber, etag });
        return;
      } catch (err) {
        if (signal?.aborted) throw err;
        lastErr = err;
        loadedByPart[idx] = 0;
        const msg = err instanceof Error ? err.message : '';
        if (/CORS/i.test(msg)) break;
        if (attempt < MULTIPART_MAX_RETRIES) {
          await new Promise((r) => setTimeout(r, 400 * attempt));
        }
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error('Multipart chunk upload failed.');
  };

  try {
    let cursor = 0;
    const workerCount = Math.min(MULTIPART_CONCURRENCY, partDescriptors.length);
    const workers = Array.from({ length: workerCount }, async () => {
      while (true) {
        const myIdx = cursor;
        cursor += 1;
        if (myIdx >= partDescriptors.length) break;
        await uploadSinglePart(myIdx);
      }
    });
    await Promise.all(workers);
  } catch (err) {
    abortOnServer();
    throw err;
  }

  emitProgress(true);

  const completeResp = await fetch('/api/storage/r2/multipart/complete', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      fileId,
      parts: completedParts.sort((a, b) => a.partNumber - b.partNumber),
    }),
  });
  const result = (await completeResp.json().catch(() => ({}))) as UploadResult & { error?: string };
  if (!completeResp.ok || !result.fileId || !result.url) {
    abortOnServer();
    throw new Error(result.error || `Failed to finalize multipart R2 upload (HTTP ${completeResp.status})`);
  }
  onProgress?.({ loaded: file.size, total: file.size, percent: 100, speedBps: 0, etaSec: 0, uploadRoute: 'r2-parallel' });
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

  // Fast path: Direct browser-to-Cloudflare R2 upload!
  // For files >= 8 MB, upload 4 chunks in parallel via R2 Multipart (3x–5x faster on mobile!).
  // Automatically falls back to single PUT, then server-side R2 streaming upload if CORS/network blocks.
  let fallbackWarning = '';
  if (kind !== 'subtitle' && (await isR2Enabled())) {
    const exceedsSinglePutLimit = file.size > 4.5 * 1024 * 1024 * 1024;
    if (kind === 'video' && file.size >= MULTIPART_THRESHOLD_BYTES) {
      try {
        return await uploadMultipartToR2(file, kind, filename, idToken, onProgress, signal);
      } catch (err) {
        if (signal?.aborted) throw err;
        const msg = err instanceof Error ? err.message : '';
        if (exceedsSinglePutLimit) {
          throw new Error(
            msg || 'Large video upload (>4.5 GB) requires direct Cloudflare R2 multipart access. Please enable R2 CORS.'
          );
        }
        if (!/CORS|Network|multipart|part|R2|stalled/i.test(msg)) {
          throw err;
        }
        onProgress?.({ loaded: 0, total: file.size, percent: 0, speedBps: 0, uploadRoute: 'r2-direct' });
      }
    }
    if (!exceedsSinglePutLimit) {
      try {
        return await uploadDirectToR2(file, kind, filename, idToken, onProgress, signal);
      } catch (err) {
        if (signal?.aborted) throw err;
        const msg = err instanceof Error ? err.message : '';
        const isDirectR2NetworkOrCors =
          /CORS|Network|R2 upload failed|stalled/i.test(msg);
        if (!isDirectR2NetworkOrCors) {
          throw err;
        }
        fallbackWarning = 'R2 direct blocked (check CORS) — relaying via server';
        // Reset progress cleanly before streaming through ClipSave server into R2
        onProgress?.({
          loaded: 0,
          total: file.size,
          percent: 0,
          speedBps: 0,
          uploadRoute: 'server-relay',
          warning: fallbackWarning,
        });
      }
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

    const meter = createSpeedMeter(file.size);
    let lastActivity = Date.now();
    const stallTimer = window.setInterval(() => {
      if (Date.now() - lastActivity > STALL_TIMEOUT_MS * 1.4) {
        window.clearInterval(stallTimer);
        xhr.abort();
        reject(new Error('Upload stalled on server relay. Check internet or enable Cloudflare R2 CORS.'));
      }
    }, 2500);

    xhr.upload.onprogress = (evt) => {
      lastActivity = Date.now();
      if (!evt.lengthComputable || !onProgress) return;
      const { speedBps, etaSec } = meter(evt.loaded);
      onProgress({
        loaded: evt.loaded,
        total: evt.total,
        percent: Math.min(99, Math.round((evt.loaded / evt.total) * 100)),
        speedBps,
        etaSec,
        uploadRoute: 'server-relay',
        warning: fallbackWarning || undefined,
      });
    };

    if (signal?.aborted) {
      window.clearInterval(stallTimer);
      reject(new Error('Upload cancelled.'));
      return;
    }
    const onAbort = () => {
      window.clearInterval(stallTimer);
      xhr.abort();
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    const cleanupAbort = () => {
      window.clearInterval(stallTimer);
      signal?.removeEventListener('abort', onAbort);
    };

    xhr.onload = () => {
      cleanupAbort();
      try {
        const data = JSON.parse(xhr.responseText || '{}') as UploadResult & { error?: string };
        if (xhr.status >= 200 && xhr.status < 300 && data.fileId && data.url) {
          onProgress?.({ loaded: file.size, total: file.size, percent: 100, speedBps: 0, etaSec: 0, uploadRoute: 'server-relay' });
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
      if (signal?.aborted) reject(new Error('Upload cancelled.'));
    };
    xhr.send(file);
  });
}

export async function runR2CorsDiagnostic(superAdminToken?: string): Promise<{
  ok: boolean;
  r2Configured: boolean;
  latencyMs?: number;
  etagExposed?: boolean;
  message: string;
}> {
  let token = superAdminToken || '';
  if (!token && auth.currentUser) {
    token = await auth.currentUser.getIdToken();
  }
  const initResp = await fetch('/api/storage/r2/diag-presign', {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  const initData = (await initResp.json().catch(() => ({}))) as {
    r2Configured?: boolean;
    uploadUrl?: string;
    key?: string;
    error?: string;
  };
  if (!initResp.ok) {
    return {
      ok: false,
      r2Configured: Boolean(initData.r2Configured),
      message: initData.error || `Diagnostic init failed (HTTP ${initResp.status})`,
    };
  }
  if (!initData.uploadUrl) {
    return { ok: false, r2Configured: false, message: 'Cloudflare R2 is not configured on this server.' };
  }

  const startedAt = Date.now();
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', initData.uploadUrl!, true);
    xhr.setRequestHeader('Content-Type', 'text/plain');
    xhr.timeout = 12_000;
    xhr.onload = () => {
      const latencyMs = Date.now() - startedAt;
      if (xhr.status >= 200 && xhr.status < 300) {
        const etag = xhr.getResponseHeader('ETag') || xhr.getResponseHeader('etag');
        resolve({
          ok: true,
          r2Configured: true,
          latencyMs,
          etagExposed: Boolean(etag),
          message: `Direct browser-to-R2 upload OK (${latencyMs}ms)${etag ? ' · ETag exposed' : ' · Add ExposeHeaders:["ETag"] for peak multipart speed'}`,
        });
      } else {
        resolve({
          ok: false,
          r2Configured: true,
          latencyMs,
          message: `Cloudflare R2 rejected test PUT (HTTP ${xhr.status}). Check R2 bucket CORS policy & API token write permissions.`,
        });
      }
    };
    xhr.onerror = () => {
      resolve({
        ok: false,
        r2Configured: true,
        message: 'CORS blocked direct upload to Cloudflare R2! Copy the CORS JSON below and paste it into Cloudflare R2 → Bucket → Settings → CORS Policy.',
      });
    };
    xhr.ontimeout = () => {
      resolve({
        ok: false,
        r2Configured: true,
        message: 'Timed out contacting Cloudflare R2 endpoint.',
      });
    };
    xhr.send('clipsave-r2-diag-ok');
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
