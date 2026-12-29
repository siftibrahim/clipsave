import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  increment,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { useApp } from './AppContext';
import { syncVideoToDirectory } from '../lib/adminApi';
import { db } from '../lib/firebase';
import { makeSafeDocId } from '../lib/format';
import { fetchChannelSubscribersForNotify } from '../lib/socialApi';
import { deleteStoredFile, uploadMediaFile } from '../lib/storage';
import {
  blobToCompactJpegDataUrl,
  checkUploadCopyright,
  computeFileSha256,
  computeImageDHash,
  registerVideoFingerprint,
  runUploadSafetyScan,
} from '../lib/trustApi';
import { applyFilterToBlob, type VideoFilterId } from '../lib/videoFilters';
import type { VideoCategory, VideoMimeType, VideoVisibility } from '../types/media';

export type UploadCheckState = 'idle' | 'checking' | 'pass' | 'warn' | 'block';

export interface BackgroundUploadJob {
  id: string;
  title: string;
  isShort: boolean;
  visibility: VideoVisibility;
  isDraft: boolean;
  status: 'uploading' | 'paused' | 'processing' | 'done' | 'error' | 'cancelled';
  stage: string;
  progressPct: number;
  loadedBytes: number;
  totalBytes: number;
  speedBps: number;
  etaSec?: number;
  uploadRoute?: 'r2-parallel' | 'r2-direct' | 'server-relay';
  warning?: string;
  statusNote?: string;
  canRetry?: boolean;
  safetyCheck: { state: UploadCheckState; note: string };
  copyrightCheck: { state: UploadCheckState; note: string };
  thumbPreviewUrl: string;
  videoId?: string;
  error?: string;
  startedAt: number;
}

export interface StartBackgroundUploadInput {
  videoFile: File;
  title: string;
  description: string;
  location: string;
  category: VideoCategory;
  tags: string[];
  visibility: VideoVisibility;
  isDraft: boolean;
  isShort: boolean;
  scheduledAt: string;
  allowDownload: boolean;
  madeForKids: boolean;
  durationSec: number;
  filterPreset: VideoFilterId;
  overlayText: string;
  baseThumb: { blob: Blob; name: string } | null;
  safetyFrameBlobs: Blob[];
  copyrightFrameBlobs: Blob[];
  subtitleFile: File | null;
  sha256Promise?: Promise<string> | null;
  frameHashesPromise?: Promise<string[]> | null;
}

interface UploadContextValue {
  jobs: BackgroundUploadJob[];
  activeJobsCount: number;
  startBackgroundUpload: (input: StartBackgroundUploadInput) => string | null;
  retryUpload: (jobId: string) => void;
  cancelUpload: (jobId: string) => void;
  dismissJob: (jobId: string) => void;
}

const UploadContext = createContext<UploadContextValue | null>(null);

export const UploadProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { lang, tr, user, myChannel, refreshVideos, pushNotification, notify } = useApp();
  const isBn = lang === 'bn';

  const [jobs, setJobs] = useState<BackgroundUploadJob[]>([]);
  const controllersRef = useRef<Map<string, AbortController>>(new Map());
  const thumbUrlsRef = useRef<Map<string, string>>(new Map());
  const jobInputsRef = useRef<Map<string, StartBackgroundUploadInput>>(new Map());

  const activeJobsCount = useMemo(
    () =>
      jobs.filter((j) => j.status === 'uploading' || j.status === 'paused' || j.status === 'processing')
        .length,
    [jobs]
  );

  // Warn only if user tries to close/reload the browser tab while an upload is active.
  // In-app SPA navigation NEVER stops or interrupts active uploads!
  useEffect(() => {
    if (activeJobsCount === 0) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);

    // Best-effort Wake Lock so mobile screen doesn't sleep mid-upload, re-acquired on return from Home button/app switch.
    // Uploads are intentionally NEVER aborted on visibilitychange, pagehide, or blur.
    let disposed = false;
    let wakeLockSentinel: { release?: () => Promise<void> } | null = null;
    const navWithWakeLock = navigator as Navigator & {
      wakeLock?: { request?: (type: 'screen') => Promise<{ release?: () => Promise<void> }> };
    };
    const requestWakeLock = () => {
      if (disposed || document.visibilityState !== 'visible' || !navWithWakeLock.wakeLock?.request) return;
      void navWithWakeLock.wakeLock
        .request('screen')
        .then((sentinel) => {
          if (disposed) {
            if (sentinel?.release) void sentinel.release().catch(() => {});
            return;
          }
          wakeLockSentinel = sentinel;
        })
        .catch(() => {});
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        requestWakeLock();
      }
    };
    requestWakeLock();
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      disposed = true;
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (wakeLockSentinel?.release) {
        void wakeLockSentinel.release().catch(() => {});
      }
    };
  }, [activeJobsCount]);

  const sendSystemUploadNotification = useCallback((title: string, body: string) => {
    try {
      if (typeof window === 'undefined' || !('Notification' in window)) return;
      if (Notification.permission !== 'granted') return;
      if (!document.hidden) return;
      new Notification(title, {
        body,
        icon: '/pwa-192x192.png',
        badge: '/pwa-192x192.png',
      });
    } catch {
      // ignore unsupported Notification constructor contexts
    }
  }, []);

  useEffect(() => {
    const urlMap = thumbUrlsRef.current;
    return () => {
      urlMap.forEach((url) => URL.revokeObjectURL(url));
      urlMap.clear();
    };
  }, []);

  const patchJob = useCallback((jobId: string, updater: (job: BackgroundUploadJob) => BackgroundUploadJob) => {
    setJobs((prev) => prev.map((j) => (j.id === jobId ? updater(j) : j)));
  }, []);

  const dismissJob = useCallback((jobId: string) => {
    const url = thumbUrlsRef.current.get(jobId);
    if (url) {
      URL.revokeObjectURL(url);
      thumbUrlsRef.current.delete(jobId);
    }
    controllersRef.current.delete(jobId);
    jobInputsRef.current.delete(jobId);
    setJobs((prev) => prev.filter((j) => j.id !== jobId));
  }, []);

  const cancelUpload = useCallback(
    (jobId: string) => {
      const ctrl = controllersRef.current.get(jobId);
      if (ctrl && !ctrl.signal.aborted) {
        ctrl.abort();
      }
      jobInputsRef.current.delete(jobId);
      patchJob(jobId, (j) => ({
        ...j,
        status: 'cancelled',
        canRetry: false,
        statusNote: undefined,
        stage: isBn ? 'আপলোড বাতিল করা হয়েছে' : 'Upload cancelled',
        speedBps: 0,
      }));
    },
    [isBn, patchJob]
  );

  const startBackgroundUpload = useCallback(
    (input: StartBackgroundUploadInput): string | null => {
      if (!user) return null;

      const jobId = `upl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const controller = new AbortController();
      controllersRef.current.set(jobId, controller);
      jobInputsRef.current.set(jobId, input);

      let thumbPreviewUrl = '';
      if (input.baseThumb) {
        try {
          thumbPreviewUrl = URL.createObjectURL(input.baseThumb.blob);
          thumbUrlsRef.current.set(jobId, thumbPreviewUrl);
        } catch {
          thumbPreviewUrl = '';
        }
        // Generate a durable inline JPEG preview so blob invalidation/retries never show a broken image icon
        void blobToCompactJpegDataUrl(input.baseThumb.blob, 240)
          .then((dataUrl) => {
            if (!dataUrl) return;
            patchJob(jobId, (j) => (j.thumbPreviewUrl === dataUrl ? j : { ...j, thumbPreviewUrl: dataUrl }));
          })
          .catch(() => {});
      }

      const initialJob: BackgroundUploadJob = {
        id: jobId,
        title: input.title,
        isShort: input.isShort,
        visibility: input.visibility,
        isDraft: input.isDraft,
        status: 'uploading',
        stage: isBn ? 'আপলোড ও যাচাই চলছে…' : 'Uploading & checking…',
        progressPct: 0,
        loadedBytes: 0,
        totalBytes: input.videoFile.size,
        speedBps: 0,
        safetyCheck: { state: 'checking', note: isBn ? 'যাচাই চলছে…' : 'Scanning…' },
        copyrightCheck: { state: 'checking', note: isBn ? 'যাচাই চলছে…' : 'Checking…' },
        thumbPreviewUrl,
        startedAt: Date.now(),
      };

      setJobs((prev) => [initialJob, ...prev.slice(0, 4)]);
      notify(
        isBn
          ? 'স্টুডিওতে আপলোড শুরু হয়েছে — অন্য পেজে গেলেও বা ভিডিও দেখলেও বন্ধ হবে না!'
          : 'Uploading in Studio — keeps running while you browse or watch!',
        'info'
      );

      // Snapshot user/channel details at start so background execution stays consistent
      const ownerUid = user.uid;
      const channelName = (myChannel?.name || user.displayName || 'Creator').slice(0, 80);
      const channelHandle = (myChannel?.handle || '').slice(0, 40);
      const channelAvatar = (myChannel?.avatarUrl || user.photoURL || '').slice(0, 500);

      void (async () => {
        let uploadedVideoId = '';
        let uploadedThumbId = '';
        let uploadedSubId = '';

        const cleanupOrphans = async () => {
          const cleanJobs: Promise<unknown>[] = [];
          if (uploadedVideoId) cleanJobs.push(deleteStoredFile('video', uploadedVideoId).catch(() => {}));
          if (uploadedThumbId) cleanJobs.push(deleteStoredFile('thumbnail', uploadedThumbId).catch(() => {}));
          if (uploadedSubId) cleanJobs.push(deleteStoredFile('subtitle', uploadedSubId).catch(() => {}));
          await Promise.all(cleanJobs);
          uploadedVideoId = '';
          uploadedThumbId = '';
          uploadedSubId = '';
        };

        try {
          // Bake chosen filter directly into thumbnail JPEG so feeds match edited video
          const chosenThumbPromise = input.baseThumb
            ? applyFilterToBlob(input.baseThumb.blob, input.filterPreset).then((blob) => ({
                blob,
                name: input.baseThumb!.name,
              }))
            : Promise.resolve(null);

          // Ultra-compact 320px JPEG frames for fast safety screening
          const sampleFramesPromise = Promise.all(
            input.safetyFrameBlobs.slice(0, 2).map((b) => blobToCompactJpegDataUrl(b, 320))
          ).then((arr) => arr.filter(Boolean));

          // Task 1: Video upload (respects AbortController)
          const videoUploadTask = uploadMediaFile(
            input.videoFile,
            'video',
            input.videoFile.name,
            (p) => {
              patchJob(jobId, (j) => {
                if (j.status === 'cancelled' || j.status === 'done') return j;
                const nextPct = p.percent >= 100 ? 100 : Math.max(j.progressPct, p.percent);
                const nextLoaded = p.percent >= 100 ? p.total : Math.max(j.loadedBytes, p.loaded);
                const isPaused = Boolean(p.paused);
                const note = isPaused
                  ? isBn
                    ? 'ইন্টারনেট নেই — নেট ফিরলে নিজে থেকেই চালু হবে'
                    : 'Waiting for internet — auto-resuming…'
                  : p.retrying
                    ? isBn
                      ? 'নেট দুর্বল — আবার সংযোগ হচ্ছে…'
                      : p.statusNote || 'Reconnecting…'
                    : undefined;
                return {
                  ...j,
                  status: isPaused ? 'paused' : 'uploading',
                  progressPct: nextPct,
                  loadedBytes: nextLoaded,
                  totalBytes: Math.max(j.totalBytes, p.total),
                  speedBps: p.speedBps,
                  etaSec: p.etaSec,
                  uploadRoute: p.uploadRoute || j.uploadRoute,
                  warning: p.warning ?? j.warning,
                  statusNote: note,
                };
              });
            },
            controller.signal
          ).then((res) => {
            uploadedVideoId = res.fileId;
            return res;
          });

          // Task 2: Filtered thumbnail upload in parallel
          const thumbUploadTask = chosenThumbPromise.then((thumb) => {
            if (!thumb) return null;
            return uploadMediaFile(thumb.blob, 'thumbnail', thumb.name, undefined, controller.signal).then((res) => {
              uploadedThumbId = res.fileId;
              return res;
            });
          });

          // Task 3: Subtitle upload in parallel
          const subUploadTask = input.subtitleFile
            ? uploadMediaFile(
                input.subtitleFile,
                'subtitle',
                input.subtitleFile.name,
                undefined,
                controller.signal
              ).then((res) => {
                uploadedSubId = res.fileId;
                return res;
              })
            : Promise.resolve(null);

          // Task 4: Safety scan in parallel
          const safetyTask = sampleFramesPromise
            .then((frameDataUrls) =>
              runUploadSafetyScan({
                title: input.title,
                description: input.description,
                tags: input.tags,
                category: input.category,
                filename: input.videoFile.name,
                channelName,
                frameDataUrls,
              })
            )
            .then((res) => {
              if (res.verdict === 'block') {
                patchJob(jobId, (j) => ({
                  ...j,
                  safetyCheck: {
                    state: 'block',
                    note: res.reason || (isBn ? 'নীতিমালা লঙ্ঘন' : 'Policy violation'),
                  },
                }));
              } else if (res.verdict === 'age_restricted') {
                patchJob(jobId, (j) => ({
                  ...j,
                  safetyCheck: {
                    state: 'warn',
                    note: isBn ? '১৮+ সতর্কতাসহ অনুমোদিত' : 'Approved (18+ advisory)',
                  },
                }));
              } else if (res.verdict === 'review') {
                patchJob(jobId, (j) => ({
                  ...j,
                  safetyCheck: {
                    state: 'warn',
                    note: isBn ? 'রিভিউয়ের জন্য চিহ্নিত' : 'Flagged for review',
                  },
                }));
              } else {
                patchJob(jobId, (j) => ({
                  ...j,
                  safetyCheck: {
                    state: 'pass',
                    note: isBn ? 'কোনো সমস্যা পাওয়া যায়নি' : 'No issues found',
                  },
                }));
              }
              return res;
            });

          // Task 5: Copyright check in parallel
          const hashesPromise = Promise.all([
            input.sha256Promise ?? computeFileSha256(input.videoFile).catch(() => ''),
            input.frameHashesPromise ??
              Promise.all(input.copyrightFrameBlobs.slice(0, 4).map((b) => computeImageDHash(b)))
                .then((a) => a.filter(Boolean))
                .catch(() => []),
          ]);

          const copyrightTask = hashesPromise
            .then(([sha256, frameHashes]) =>
              checkUploadCopyright({
                sha256,
                frameHashes,
                durationSec: Math.max(0, Math.round(input.durationSec || 0)),
                fileSizeBytes: input.videoFile.size,
                title: input.title,
                channelName,
              }).then((res) => ({ res, sha256, frameHashes }))
            )
            .then((out) => {
              if (out.res.blocked && out.res.claim) {
                patchJob(jobId, (j) => ({
                  ...j,
                  copyrightCheck: {
                    state: 'block',
                    note: isBn
                      ? `"${out.res.claim!.originalChannelName}" চ্যানেলের কপি`
                      : `Matches "${out.res.claim!.originalChannelName}"`,
                  },
                }));
              } else {
                patchJob(jobId, (j) => ({
                  ...j,
                  copyrightCheck: {
                    state: 'pass',
                    note: isBn ? 'কোনো কপিরাইট ক্লেইম নেই' : 'No copyright claims',
                  },
                }));
              }
              return out;
            });

          const [safetySettled, copyrightSettled, videoSettled, thumbSettled, subSettled] =
            await Promise.allSettled([
              safetyTask,
              copyrightTask,
              videoUploadTask,
              thumbUploadTask,
              subUploadTask,
            ]);

          if (controller.signal.aborted) {
            await cleanupOrphans();
            return;
          }

          if (safetySettled.status === 'fulfilled' && safetySettled.value.verdict === 'block') {
            await cleanupOrphans();
            const reason = safetySettled.value.reason;
            const msg = isBn
              ? `আপলোড ব্লক করা হয়েছে (নিরাপত্তা নীতি): ${reason || 'অনুপযুক্ত বা ক্ষতিকর ভিডিও শনাক্ত হয়েছে।'}`
              : `Upload blocked by TWING BOX safety policy: ${reason || 'Harmful or unsafe content detected.'}`;
            patchJob(jobId, (j) => ({ ...j, status: 'error', error: msg, stage: '', speedBps: 0 }));
            notify(msg, 'error');
            return;
          }

          if (
            copyrightSettled.status === 'fulfilled' &&
            copyrightSettled.value.res.blocked &&
            copyrightSettled.value.res.claim
          ) {
            await cleanupOrphans();
            const origCh = copyrightSettled.value.res.claim.originalChannelName;
            const origTitle = copyrightSettled.value.res.claim.originalTitle;
            const msg = isBn
              ? `কপিরাইট ক্লেইম! এই ভিডিওটি ইতিমধ্যেই "${origCh}" চ্যানেলে ("${origTitle}") আপলোড করা আছে।`
              : `Copyright claim! This video already exists on "${origCh}" ("${origTitle}").`;
            patchJob(jobId, (j) => ({ ...j, status: 'error', error: msg, stage: '', speedBps: 0 }));
            notify(msg, 'error');
            return;
          }

          if (videoSettled.status === 'rejected') {
            await cleanupOrphans();
            throw videoSettled.reason;
          }

          // Never abort a finished video upload on slow/offline safety or copyright check glitches.
          // Real server 'block' verdicts are already handled strictly above.
          const safetyRes =
            safetySettled.status === 'fulfilled'
              ? safetySettled.value
              : { verdict: 'review' as const, riskScore: 0, ageRestricted: false, warningLabel: '', reason: '' };
          if (safetySettled.status === 'rejected') {
            patchJob(jobId, (j) => ({
              ...j,
              safetyCheck: {
                state: 'warn',
                note: isBn ? 'নেট স্লো — পরে রিভিউ হবে' : 'Slow network — queued for review',
              },
            }));
          }

          const { sha256, frameHashes } =
            copyrightSettled.status === 'fulfilled'
              ? copyrightSettled.value
              : { sha256: '', frameHashes: [] as string[] };
          if (copyrightSettled.status === 'rejected') {
            patchJob(jobId, (j) => ({
              ...j,
              copyrightCheck: {
                state: 'warn',
                note: isBn ? 'নেট স্লো — পরে যাচাই হবে' : 'Slow network — queued for check',
              },
            }));
          }

          const uploadedVideo = videoSettled.value;
          const uploadedThumb = thumbSettled.status === 'fulfilled' ? thumbSettled.value : null;
          const uploadedSub = subSettled.status === 'fulfilled' ? subSettled.value : null;

          patchJob(jobId, (j) => ({
            ...j,
            status: 'processing',
            progressPct: 100,
            speedBps: 0,
            statusNote: undefined,
            stage: tr('savingDetails'),
          }));

          const videoId = makeSafeDocId('vid');

          try {
            await registerVideoFingerprint({
              videoId,
              channelName,
              title: input.title,
              sha256,
              frameHashes,
              durationSec: Math.max(0, Math.round(input.durationSec || 0)),
              fileSizeBytes: uploadedVideo.sizeBytes,
              isShort: input.isShort,
              filterPreset: input.filterPreset,
              overlayText: input.overlayText.trim().slice(0, 100),
              location: input.location.trim().slice(0, 100),
              madeForKids: input.madeForKids,
              ageRestricted: Boolean(safetyRes.ageRestricted),
              contentWarning: safetyRes.warningLabel || '',
              safetyVerdict: safetyRes.verdict,
              safetyScore: safetyRes.riskScore,
            });
          } catch (fpErr) {
            const fpMsg = fpErr instanceof Error ? fpErr.message : '';
            // Only abort on explicit copyright/policy rejection, not transient slow network error
            if (/copyright|duplicate|already exists|blocked|policy/i.test(fpMsg)) {
              await cleanupOrphans();
              throw fpErr;
            }
          }

          const rawMime = String(uploadedVideo.mimeType || '').toLowerCase().split(';')[0].trim();
          const safeMime: VideoMimeType =
            /^video\/[a-z0-9.+-]+$/.test(rawMime) || rawMime === 'application/octet-stream'
              ? rawMime
              : 'video/mp4';

          const thumbnailFileId = uploadedThumb?.fileId || '';
          const thumbnailUrl = uploadedThumb?.url || '';
          const subtitleFileId = uploadedSub?.fileId || '';
          const subtitleUrl = uploadedSub?.url || '';

          await setDoc(doc(db, 'videos', videoId), {
            videoId,
            ownerUid,
            channelName,
            channelHandle,
            channelAvatar,
            title: input.title.slice(0, 140),
            description: input.description.trim().slice(0, 3000),
            category: input.category,
            tags: input.tags,
            videoFileId: uploadedVideo.fileId,
            videoUrl: uploadedVideo.url,
            thumbnailFileId,
            thumbnailUrl,
            subtitleFileId,
            subtitleUrl,
            isShort: input.isShort,
            scheduledAt: input.scheduledAt || '',
            filterPreset: input.filterPreset || 'normal',
            location: input.location.trim().slice(0, 100),
            madeForKids: Boolean(input.madeForKids),
            overlayText: input.overlayText.trim().slice(0, 100),
            durationSec: Math.max(0, Math.round(input.durationSec || 0)),
            fileSizeBytes: uploadedVideo.sizeBytes,
            mimeType: safeMime,
            visibility: input.visibility,
            allowDownload: input.allowDownload,
            views: 0,
            likesCount: 0,
            dislikesCount: 0,
            commentsCount: 0,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

          await updateDoc(doc(db, 'channels', ownerUid), {
            videosCount: increment(1),
            updatedAt: serverTimestamp(),
          }).catch(() => {});

          void syncVideoToDirectory({
            videoId,
            ownerUid,
            channelName,
            channelHandle,
            channelAvatar,
            title: input.title.slice(0, 140),
            description: input.description.trim().slice(0, 500),
            category: input.category,
            tags: input.tags,
            videoFileId: uploadedVideo.fileId,
            videoUrl: uploadedVideo.url,
            thumbnailUrl,
            isShort: input.isShort,
            scheduledAt: input.scheduledAt || '',
            durationSec: Math.max(0, Math.round(input.durationSec || 0)),
            fileSizeBytes: uploadedVideo.sizeBytes,
            mimeType: safeMime,
            visibility: input.visibility,
            allowDownload: input.allowDownload,
            views: 0,
            likesCount: 0,
            commentsCount: 0,
            softDeleted: false,
            publishAction: input.scheduledAt
              ? 'scheduled'
              : input.visibility === 'public'
                ? 'published'
                : 'uploaded',
          });

          if (input.visibility === 'public' && !input.scheduledAt) {
            void (async () => {
              try {
                const [subSnap, serverSubs] = await Promise.all([
                  getDocs(query(collection(db, 'channels', ownerUid, 'subscribers'), limit(200))).catch(() => null),
                  fetchChannelSubscribersForNotify(ownerUid),
                ]);
                const recipientSet = new Set<string>();
                const mutedSet = new Set<string>();
                serverSubs.forEach((s) => {
                  if (s.notifyMode === 'none') mutedSet.add(s.uid);
                  else if (s.uid && s.uid !== ownerUid) recipientSet.add(s.uid);
                });
                subSnap?.docs.forEach((d) => {
                  const subUid = String(d.data().subUid || d.id);
                  if (subUid && subUid !== ownerUid && !mutedSet.has(subUid)) {
                    recipientSet.add(subUid);
                  }
                });
                const link = input.isShort ? `/shorts?id=${videoId}` : `/watch/${videoId}`;
                const kindLabel = input.isShort ? 'uploaded a Short' : 'uploaded';
                const notifTitle = `${channelName} ${kindLabel}: ${input.title}`.slice(0, 140);
                const targets = Array.from(recipientSet).slice(0, 200);
                await Promise.allSettled(
                  targets.map((subUid) =>
                    pushNotification(subUid, {
                      type: 'upload',
                      title: notifTitle,
                      link,
                    })
                  )
                );
              } catch (err) {
                console.warn('Upload notification fan-out failed:', err);
              }
            })();
          }

          await refreshVideos();

          jobInputsRef.current.delete(jobId);
          patchJob(jobId, (j) => ({
            ...j,
            status: 'done',
            progressPct: 100,
            speedBps: 0,
            canRetry: false,
            statusNote: undefined,
            videoId,
            stage: input.isDraft
              ? isBn
                ? 'ড্রাফট হিসেবে সেভ হয়েছে!'
                : 'Saved as draft!'
              : tr('uploadSuccess'),
          }));

          if (safetyRes.verdict === 'age_restricted') {
            notify(
              isBn
                ? 'নাটক/সিনেমা প্রসঙ্গে ভিডিওটি অনুমোদিত হয়েছে — ১৮+ সতর্কতা যুক্ত থাকবে।'
                : 'Approved in creative/drama context with an 18+ viewer advisory.',
              'info'
            );
          } else if (safetyRes.verdict === 'review') {
            notify(
              isBn
                ? 'ভিডিওটি রিভিউয়ের জন্য চিহ্নিত হয়েছে। সুপার এডমিন যাচাই করবেন।'
                : 'Video flagged for admin safety review.',
              'info'
            );
          } else {
            notify(
              input.isDraft
                ? isBn
                  ? 'ড্রাফট হিসেবে সেভ হয়েছে!'
                  : 'Saved as draft!'
                : tr('uploadSuccess'),
              'success'
            );
          }
          sendSystemUploadNotification(
            input.isDraft
              ? isBn ? 'ড্রাফট সেভ হয়েছে' : 'Draft saved'
              : isBn ? 'ভিডিও আপলোড সম্পন্ন!' : 'Upload complete!',
            input.title
          );
        } catch (err) {
          if (controller.signal.aborted) {
            await cleanupOrphans();
            return;
          }
          const rawMsg = err instanceof Error ? err.message : '';
          const offlineNow = typeof navigator !== 'undefined' && navigator.onLine === false;
          const msg = offlineNow
            ? isBn
              ? 'আপনার ইন্টারনেট সংযোগ বিচ্ছিন্ন — নেট এলে আবার চেষ্টা করুন।'
              : 'Your internet connection is offline — tap Retry when back online.'
            : /Failed to fetch/i.test(rawMsg)
              ? isBn
                ? 'সার্ভারের সাথে সংযোগ বিচ্ছিন্ন হয়েছে (সার্ভার রিস্টার্ট বা CORS সমস্যা) — একটু পরে আবার চেষ্টা করুন।'
                : 'Could not reach upload server (server restarting or CORS blocked) — tap Retry.'
              : /R2 CORS|CORS/i.test(rawMsg)
                ? isBn
                  ? 'সার্ভার রিলে/R2 CORS সমস্যার কারণে আপলোড আটকে গেছে — অ্যাডমিন প্যানেল থেকে R2 CORS সেট করুন।'
                  : rawMsg
                : rawMsg || (isBn ? 'আপলোড ব্যর্থ হয়েছে।' : 'Upload failed.');
          patchJob(jobId, (j) => ({
            ...j,
            status: 'error',
            speedBps: 0,
            canRetry: jobInputsRef.current.has(jobId),
            statusNote: undefined,
            error: msg,
            stage: '',
          }));
          notify(msg, 'error');
          sendSystemUploadNotification(
            isBn ? 'আপলোড ব্যর্থ হয়েছে' : 'Upload failed',
            `${input.title} — ${msg}`.slice(0, 140)
          );
        } finally {
          controllersRef.current.delete(jobId);
        }
      })();

      return jobId;
    },
    [isBn, myChannel, notify, patchJob, pushNotification, refreshVideos, sendSystemUploadNotification, tr, user]
  );

  const retryUpload = useCallback(
    (jobId: string) => {
      const savedInput = jobInputsRef.current.get(jobId);
      if (!savedInput) return;
      dismissJob(jobId);
      startBackgroundUpload(savedInput);
    },
    [dismissJob, startBackgroundUpload]
  );

  return (
    <UploadContext.Provider
      value={{ jobs, activeJobsCount, startBackgroundUpload, retryUpload, cancelUpload, dismissJob }}
    >
      {children}
    </UploadContext.Provider>
  );
};

export function useUploadManager(): UploadContextValue {
  const ctx = useContext(UploadContext);
  if (!ctx) {
    throw new Error('useUploadManager must be used within UploadProvider');
  }
  return ctx;
}
