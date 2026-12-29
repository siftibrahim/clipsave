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
  paused?: boolean;
  retrying?: boolean;
  statusNote?: string;
}

const STALL_TIMEOUT_MS = 60_000;

function isBrowserOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

function getRecommendedConcurrency(): number {
  if (typeof navigator === 'undefined') return 3;
  const conn = (navigator as Navigator & {
    connection?: { effectiveType?: string; saveData?: boolean };
  }).connection;
  if (conn?.saveData) return 1;
  const t = conn?.effectiveType || '';
  if (t === 'slow-2g' || t === '2g') return 1;
  if (t === '3g') return 2;
  return 4;
}

function waitForOnline(signal?: AbortSignal): Promise<void> {
  if (!isBrowserOffline()) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('Upload cancelled.'));
      return;
    }
    const onOnline = () => {
      cleanup();
      resolve();
    };
    const onAbort = () => {
      cleanup();
      reject(new Error('Upload cancelled.'));
    };
    const cleanup = () => {
      window.removeEventListener('online', onOnline);
      signal?.removeEventListener('abort', onAbort);
    };
    window.addEventListener('online', onOnline, { once: true });
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(new Error('Upload cancelled.'));
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new Error('Upload cancelled.'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function getFreshIdToken(forceRefresh = false): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in before uploading.');
  return user.getIdToken(forceRefresh);
}

function createSpeedMeter(total: number) {
  let lastBytes = 0;
  let lastTime = Date.now();
  let emaSpeed = 0;
  return (loaded: number): { speedBps: number; etaSec: number } => {
    const now = Date.now();
    const dt = (now - lastTime) / 1000;
    if (dt >= 0.35) {
      const inst = Math.max(0, (loaded - lastBytes) / dt);
      if (inst > 0) {
        emaSpeed = emaSpeed > 0 ? emaSpeed * 0.7 + inst * 0.3 : inst;
      } else {
        emaSpeed = emaSpeed * 0.5;
      }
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

async function fetchJsonWithOfflineRetry(
  url: string,
  init: RequestInit,
  signal?: AbortSignal,
  attempts = 3
): Promise<Response> {
  let lastErr: unknown;
  for (let i = 1; i <= attempts; i += 1) {
    if (signal?.aborted) throw new Error('Upload cancelled.');
    if (isBrowserOffline()) {
      await waitForOnline(signal);
    }
    try {
      const resp = await fetch(url, { ...init, signal });
      if (resp.status >= 502 && resp.status <= 504 && i < attempts) {
        await sleepAbortable(800 * i, signal);
        continue;
      }
      return resp;
    } catch (err) {
      if (signal?.aborted) throw new Error('Upload cancelled.');
      lastErr = err;
      if (i < attempts) {
        await sleepAbortable(900 * i, signal);
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Network unavailable.');
}

async function uploadDirectToR2(
  file: Blob,
  kind: UploadKind,
  filename: string,
  idToken: string,
  onProgress?: (p: UploadProgress) => void,
  signal?: AbortSignal
): Promise<UploadResult> {
  const presignResp = await fetchJsonWithOfflineRetry(
    '/api/storage/r2/presign',
    {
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
    },
    signal
  );
  const presignData = (await presignResp.json().catch(() => ({}))) as {
    fileId?: string;
    uploadUrl?: string;
    mimeType?: string;
    error?: string;
  };
  if (!presignResp.ok || !presignData.fileId || !presignData.uploadUrl || !presignData.mimeType) {
    throw new Error(presignData.error || `Failed to prepare R2 upload (HTTP ${presignResp.status})`);
  }

  let highWaterLoaded = 0;
  let highWaterPct = 0;
  let lastErr: unknown;

  for (let attempt = 1; attempt <= 4; attempt += 1) {
    if (signal?.aborted) throw new Error('Upload cancelled.');
    if (isBrowserOffline()) {
      onProgress?.({
        loaded: highWaterLoaded,
        total: file.size,
        percent: highWaterPct,
        speedBps: 0,
        uploadRoute: 'r2-direct',
        paused: true,
        statusNote: 'Waiting for internet…',
      });
      await waitForOnline(signal);
    }

    try {
      const meter = createSpeedMeter(file.size);
      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('PUT', presignData.uploadUrl!, true);
        xhr.setRequestHeader('Content-Type', presignData.mimeType!);

        let lastActivity = Date.now();
        const stallTimer = window.setInterval(() => {
          if (isBrowserOffline()) {
            window.clearInterval(stallTimer);
            xhr.abort();
            reject(new Error('Offline — waiting to resume.'));
            return;
          }
          if (Date.now() - lastActivity > STALL_TIMEOUT_MS) {
            window.clearInterval(stallTimer);
            xhr.abort();
            reject(new Error('Upload stalled on slow connection.'));
          }
        }, 2500);

        xhr.upload.onprogress = (evt) => {
          lastActivity = Date.now();
          if (!evt.lengthComputable || !onProgress) return;
          highWaterLoaded = Math.max(highWaterLoaded, evt.loaded);
          const pct = Math.min(99, Math.round((highWaterLoaded / Math.max(1, evt.total)) * 100));
          highWaterPct = Math.max(highWaterPct, pct);
          const { speedBps, etaSec } = meter(evt.loaded);
          onProgress({
            loaded: highWaterLoaded,
            total: evt.total,
            percent: highWaterPct,
            speedBps,
            etaSec,
            uploadRoute: 'r2-direct',
            paused: false,
            retrying: false,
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
      // Do not waste time retrying pure HTTP 403/400 CORS rejection while online
      if (!isBrowserOffline() && attempt === 1 && /CORS/i.test(msg)) break;
      if (attempt < 4) {
        onProgress?.({
          loaded: highWaterLoaded,
          total: file.size,
          percent: highWaterPct,
          speedBps: 0,
          uploadRoute: 'r2-direct',
          paused: isBrowserOffline(),
          retrying: true,
          statusNote: isBrowserOffline() ? 'Waiting for internet…' : 'Reconnecting…',
        });
        await waitForOnline(signal);
        await sleepAbortable(Math.min(8000, 1000 * attempt), signal);
      }
    }
  }
  if (lastErr) throw lastErr;

  const freshToken = await getFreshIdToken().catch(() => idToken);
  const completeResp = await fetchJsonWithOfflineRetry(
    '/api/storage/r2/complete',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${freshToken}`,
      },
      body: JSON.stringify({ fileId: presignData.fileId }),
    },
    signal
  );
  const result = (await completeResp.json().catch(() => ({}))) as UploadResult & { error?: string };
  if (!completeResp.ok || !result.fileId || !result.url) {
    throw new Error(result.error || `Failed to finalize R2 upload (HTTP ${completeResp.status})`);
  }
  onProgress?.({ loaded: file.size, total: file.size, percent: 100, speedBps: 0, etaSec: 0, uploadRoute: 'r2-direct' });
  return result;
}

const MULTIPART_THRESHOLD_BYTES = 8 * 1024 * 1024; // Use parallel multipart for files >= 8 MB
const MULTIPART_MAX_RETRIES = 6;

async function uploadMultipartToR2(
  file: Blob,
  kind: UploadKind,
  filename: string,
  idToken: string,
  onProgress?: (p: UploadProgress) => void,
  signal?: AbortSignal
): Promise<UploadResult> {
  const initResp = await fetchJsonWithOfflineRetry(
    '/api/storage/r2/multipart/init',
    {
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
    },
    signal
  );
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
  const committedBytesByPart = new Array<number>(partDescriptors.length).fill(0);
  const inFlightBytesByPart = new Array<number>(partDescriptors.length).fill(0);
  const completedParts: { partNumber: number; etag: string }[] = [];
  const meter = createSpeedMeter(file.size);
  let lastEmitAt = 0;
  let highWaterLoaded = 0;
  let highWaterPct = 0;

  const emitProgress = (opts?: { force?: boolean; paused?: boolean; retrying?: boolean; statusNote?: string }) => {
    if (!onProgress) return;
    const now = Date.now();
    if (!opts?.force && now - lastEmitAt < 180) return;
    lastEmitAt = now;

    let rawLoaded = 0;
    for (let i = 0; i < partDescriptors.length; i += 1) {
      rawLoaded += Math.max(committedBytesByPart[i], inFlightBytesByPart[i]);
    }
    rawLoaded = Math.min(file.size, rawLoaded);
    // Strict monotonic progress bar: NEVER jump backwards from 8% -> 2%!
    highWaterLoaded = Math.max(highWaterLoaded, rawLoaded);
    const rawPct = Math.min(99, Math.round((highWaterLoaded / Math.max(1, file.size)) * 100));
    highWaterPct = Math.max(highWaterPct, rawPct);

    const { speedBps, etaSec } = opts?.paused || opts?.retrying ? { speedBps: 0, etaSec: 0 } : meter(rawLoaded);
    onProgress({
      loaded: highWaterLoaded,
      total: file.size,
      percent: highWaterPct,
      speedBps,
      etaSec,
      uploadRoute: 'r2-parallel',
      paused: opts?.paused,
      retrying: opts?.retrying,
      statusNote: opts?.statusNote,
    });
  };

  const abortOnServer = () => {
    void getFreshIdToken()
      .catch(() => idToken)
      .then((tok) =>
        fetch('/api/storage/r2/multipart/abort', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${tok}`,
          },
          body: JSON.stringify({ fileId }),
        })
      )
      .catch(() => {});
  };

  const uploadSinglePart = async (idx: number): Promise<void> => {
    const desc = partDescriptors[idx];
    const start = (desc.partNumber - 1) * partSize;
    const end = Math.min(file.size, start + partSize);
    const chunkBlob = file.slice(start, end);

    let lastErr: unknown;
    for (let attempt = 1; attempt <= MULTIPART_MAX_RETRIES; attempt += 1) {
      if (signal?.aborted) throw new Error('Upload cancelled.');

      if (isBrowserOffline()) {
        emitProgress({ force: true, paused: true, statusNote: 'Waiting for internet…' });
        await waitForOnline(signal);
      }

      try {
        const etag = await new Promise<string>((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          xhr.open('PUT', desc.uploadUrl, true);
          let lastActivity = Date.now();
          const stallTimer = window.setInterval(() => {
            if (isBrowserOffline()) {
              window.clearInterval(stallTimer);
              xhr.abort();
              reject(new Error(`Part ${desc.partNumber} paused (offline).`));
              return;
            }
            if (Date.now() - lastActivity > STALL_TIMEOUT_MS) {
              window.clearInterval(stallTimer);
              xhr.abort();
              reject(new Error(`Part ${desc.partNumber} stalled.`));
            }
          }, 2500);

          xhr.upload.onprogress = (evt) => {
            lastActivity = Date.now();
            if (!evt.lengthComputable) return;
            inFlightBytesByPart[idx] = Math.min(chunkBlob.size, evt.loaded);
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
              committedBytesByPart[idx] = chunkBlob.size;
              inFlightBytesByPart[idx] = chunkBlob.size;
              emitProgress({ force: true });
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
        // Reset only in-flight tracker internally; emitted progress stays strictly monotonic!
        inFlightBytesByPart[idx] = 0;
        const msg = err instanceof Error ? err.message : '';
        if (!isBrowserOffline() && attempt === 1 && highWaterLoaded === 0 && /CORS/i.test(msg)) {
          break;
        }
        if (attempt < MULTIPART_MAX_RETRIES) {
          emitProgress({
            force: true,
            paused: isBrowserOffline(),
            retrying: true,
            statusNote: isBrowserOffline()
              ? 'Waiting for internet…'
              : `Weak network — retrying (${attempt}/${MULTIPART_MAX_RETRIES})…`,
          });
          await waitForOnline(signal);
          await sleepAbortable(Math.min(10_000, 1000 * attempt), signal);
        }
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error('Multipart chunk upload failed.');
  };

  try {
    let cursor = 0;
    const workerCount = Math.min(getRecommendedConcurrency(), partDescriptors.length);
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

  emitProgress({ force: true });

  const freshToken = await getFreshIdToken().catch(() => idToken);
  const completeResp = await fetchJsonWithOfflineRetry(
    '/api/storage/r2/multipart/complete',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${freshToken}`,
      },
      body: JSON.stringify({
        fileId,
        parts: completedParts.sort((a, b) => a.partNumber - b.partNumber),
      }),
    },
    signal
  );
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
  if (!auth.currentUser) {
    throw new Error('Please sign in before uploading.');
  }

  // Wait calmly if user tapped Upload with no mobile data yet
  if (isBrowserOffline()) {
    onProgress?.({
      loaded: 0,
      total: file.size,
      percent: 0,
      speedBps: 0,
      paused: true,
      statusNote: 'Waiting for internet…',
    });
    await waitForOnline(signal);
  }

  const idToken = await getFreshIdToken();

  // Outer monotonic wrapper so progress NEVER drops backwards across fallback transitions
  let globalHighWaterLoaded = 0;
  let globalHighWaterPct = 0;
  const emitSafe = (p: UploadProgress) => {
    if (!onProgress) return;
    if (p.percent >= 100) {
      globalHighWaterLoaded = p.total;
      globalHighWaterPct = 100;
      onProgress(p);
      return;
    }
    globalHighWaterLoaded = Math.max(globalHighWaterLoaded, p.loaded);
    globalHighWaterPct = Math.max(globalHighWaterPct, p.percent);
    onProgress({
      ...p,
      loaded: globalHighWaterLoaded,
      percent: globalHighWaterPct,
    });
  };

  let fallbackWarning = '';
  if (kind !== 'subtitle' && (await isR2Enabled())) {
    const exceedsSinglePutLimit = file.size > 4.5 * 1024 * 1024 * 1024;
    if (kind === 'video' && file.size >= MULTIPART_THRESHOLD_BYTES) {
      try {
        return await uploadMultipartToR2(file, kind, filename, idToken, emitSafe, signal);
      } catch (err) {
        if (signal?.aborted) throw err;
        const msg = err instanceof Error ? err.message : '';
        if (exceedsSinglePutLimit) {
          throw new Error(
            msg || 'Large video upload (>4.5 GB) requires direct Cloudflare R2 multipart access. Please enable R2 CORS.'
          );
        }
        if (!/CORS|Network|multipart|part|R2|stalled|offline/i.test(msg)) {
          throw err;
        }
        emitSafe({
          loaded: globalHighWaterLoaded,
          total: file.size,
          percent: globalHighWaterPct,
          speedBps: 0,
          uploadRoute: 'r2-direct',
          retrying: true,
          statusNote: 'Switching upload route…',
        });
      }
    }
    if (!exceedsSinglePutLimit) {
      try {
        return await uploadDirectToR2(file, kind, filename, idToken, emitSafe, signal);
      } catch (err) {
        if (signal?.aborted) throw err;
        const msg = err instanceof Error ? err.message : '';
        const isDirectR2NetworkOrCors =
          /CORS|Network|R2 upload failed|stalled|offline/i.test(msg);
        if (!isDirectR2NetworkOrCors) {
          throw err;
        }
        fallbackWarning = 'R2 direct blocked (check CORS) — relaying via server';
        emitSafe({
          loaded: globalHighWaterLoaded,
          total: file.size,
          percent: globalHighWaterPct,
          speedBps: 0,
          uploadRoute: 'server-relay',
          warning: fallbackWarning,
          retrying: true,
          statusNote: 'Switching to server relay…',
        });
      }
    }
  }

  let relayLastErr: unknown;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    if (signal?.aborted) throw new Error('Upload cancelled.');
    if (isBrowserOffline()) {
      emitSafe({
        loaded: globalHighWaterLoaded,
        total: file.size,
        percent: globalHighWaterPct,
        speedBps: 0,
        uploadRoute: 'server-relay',
        paused: true,
        statusNote: 'Waiting for internet…',
        warning: fallbackWarning || undefined,
      });
      await waitForOnline(signal);
    }

    const tok = attempt === 1 ? idToken : await getFreshIdToken().catch(() => idToken);
    try {
      return await new Promise<UploadResult>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        const qs = new URLSearchParams({ kind, name: filename.slice(0, 100) });
        xhr.open('POST', `/api/storage/upload?${qs.toString()}`, true);
        xhr.setRequestHeader('Authorization', `Bearer ${tok}`);
        if (file.type) {
          xhr.setRequestHeader('Content-Type', file.type);
        }

        const meter = createSpeedMeter(file.size);
        let lastActivity = Date.now();
        let uploadBytesSent = false;
        xhr.timeout = 0;
        const stallTimer = window.setInterval(() => {
          if (isBrowserOffline()) {
            window.clearInterval(stallTimer);
            xhr.abort();
            reject(new Error('Paused — waiting for internet.'));
            return;
          }
          // After 100% of bytes reach our server, wait up to 5 minutes for cloud finalization (Render -> R2)
          const limitMs = uploadBytesSent ? 5 * 60_000 : STALL_TIMEOUT_MS * 1.5;
          if (Date.now() - lastActivity > limitMs) {
            window.clearInterval(stallTimer);
            xhr.abort();
            reject(
              new Error(
                uploadBytesSent
                  ? 'Server took too long saving the file to cloud storage. Enable R2 CORS for direct fast uploads.'
                  : 'Upload stalled on server connection. Enable R2 CORS for direct fast uploads.'
              )
            );
          }
        }, 3000);

        xhr.upload.onload = () => {
          uploadBytesSent = true;
          lastActivity = Date.now();
          emitSafe({
            loaded: file.size,
            total: file.size,
            percent: 99,
            speedBps: 0,
            etaSec: 0,
            uploadRoute: 'server-relay',
            warning: fallbackWarning || undefined,
            paused: false,
            retrying: false,
            statusNote: 'Finalizing on server…',
          });
        };

        xhr.upload.onprogress = (evt) => {
          lastActivity = Date.now();
          if (!evt.lengthComputable) return;
          const { speedBps, etaSec } = meter(evt.loaded);
          emitSafe({
            loaded: evt.loaded,
            total: evt.total,
            percent: Math.min(99, Math.round((evt.loaded / evt.total) * 100)),
            speedBps,
            etaSec,
            uploadRoute: 'server-relay',
            warning: fallbackWarning || undefined,
            paused: false,
            retrying: false,
          });
        };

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
              emitSafe({ loaded: file.size, total: file.size, percent: 100, speedBps: 0, etaSec: 0, uploadRoute: 'server-relay' });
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
          const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
          reject(
            new Error(
              isBrowserOffline()
                ? 'Offline — waiting for internet.'
                : `Server relay dropped the upload (${sizeMb} MB). Check Cloudflare R2 CORS or server upload limit.`
            )
          );
        };
        xhr.onabort = () => {
          cleanupAbort();
          if (signal?.aborted) reject(new Error('Upload cancelled.'));
        };
        xhr.send(file);
      });
    } catch (err) {
      if (signal?.aborted) throw err;
      relayLastErr = err;
      if (attempt < 3) {
        emitSafe({
          loaded: globalHighWaterLoaded,
          total: file.size,
          percent: globalHighWaterPct,
          speedBps: 0,
          uploadRoute: 'server-relay',
          retrying: true,
          paused: isBrowserOffline(),
          warning: fallbackWarning || undefined,
          statusNote: isBrowserOffline() ? 'Waiting for internet…' : `Reconnecting (${attempt}/3)…`,
        });
        await waitForOnline(signal);
        await sleepAbortable(1500 * attempt, signal);
      }
    }
  }
  throw relayLastErr instanceof Error ? relayLastErr : new Error('Upload failed. Check your internet connection.');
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
    xhr.send('twingbox-r2-diag-ok');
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
