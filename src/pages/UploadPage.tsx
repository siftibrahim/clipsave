import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  Captions,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Download,
  Film,
  Globe,
  Hash,
  ImagePlus,
  LayoutGrid,
  Link2,
  Loader2,
  Lock,
  Pencil,
  ShieldAlert,
  ShieldCheck,
  TextQuote,
  Upload,
  UserCircle2,
  XCircle,
} from 'lucide-react';
import { doc, increment, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import uploadEmptyState from '../assets/images/upload_empty_state_1798189640460.jpg';
import { VerificationGate } from '../components/VerificationGate';
import { useApp } from '../context/AppContext';
import { VIDEO_CATEGORIES } from '../lib/categories';
import { db } from '../lib/firebase';
import { formatBytes, formatDuration, makeSafeDocId } from '../lib/format';
import { deleteStoredFile, extractVideoMetaAndFrames, uploadMediaFile } from '../lib/storage';
import { syncVideoToDirectory } from '../lib/adminApi';
import {
  blobToCompactJpegDataUrl,
  checkUploadCopyright,
  computeFileSha256,
  computeImageDHash,
  registerVideoFingerprint,
  runUploadSafetyScan,
} from '../lib/trustApi';
import type { VideoCategory, VideoMimeType, VideoVisibility } from '../types/media';

interface UploadPageProps {
  defaultShort?: boolean;
  onNavigate: (to: string) => void;
  onUploaded: (videoId: string, isShort?: boolean) => void;
}

type CheckState = 'idle' | 'checking' | 'pass' | 'warn' | 'block';

const MAX_TITLE_LEN = 100;
const MAX_DESC_LEN = 3000;

export const UploadPage: React.FC<UploadPageProps> = ({ defaultShort = false, onUploaded }) => {
  const { lang, tr, user, isAdmin, phoneVerified, myChannel, openAuthModal, refreshVideos, notify } = useApp();
  const isBn = lang === 'bn';

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const thumbInputRef = useRef<HTMLInputElement | null>(null);
  const subInputRef = useRef<HTMLInputElement | null>(null);

  const previewUrlRef = useRef('');
  const frameUrlsRef = useRef<string[]>([]);
  const customThumbUrlRef = useRef('');

  // Background pre-computed copyright fingerprint (started immediately on file selection)
  const sha256PromiseRef = useRef<Promise<string> | null>(null);
  const frameHashesPromiseRef = useRef<Promise<string[]> | null>(null);

  const [dragActive, setDragActive] = useState(false);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [durationSec, setDurationSec] = useState(0);
  const [videoWidth, setVideoWidth] = useState(16);
  const [videoHeight, setVideoHeight] = useState(9);
  const [capturing, setCapturing] = useState(false);
  const [frameOptions, setFrameOptions] = useState<{ blob: Blob; previewUrl: string }[]>([]);
  const [selectedFrameIdx, setSelectedFrameIdx] = useState(0);
  const [customThumb, setCustomThumb] = useState<{ blob: Blob; previewUrl: string; name: string } | null>(null);
  const [subtitleFile, setSubtitleFile] = useState<File | null>(null);

  // YouTube-style expandable UI state (mobile keeps page crisp & compact)
  const [showThumbPicker, setShowThumbPicker] = useState(false);
  const [showDescField, setShowDescField] = useState(false);
  const [showTagsField, setShowTagsField] = useState(false);
  const [showScheduleField, setShowScheduleField] = useState(false);
  const [showVisibilityMenu, setShowVisibilityMenu] = useState(false);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<VideoCategory>('entertainment');
  const [tagsRaw, setTagsRaw] = useState('');
  const [visibility, setVisibility] = useState<VideoVisibility>('public');
  const [isShort, setIsShort] = useState(defaultShort);
  const [scheduledAt, setScheduledAt] = useState('');
  const [allowDownload, setAllowDownload] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [stage, setStage] = useState('');
  const [progressPct, setProgressPct] = useState(0);
  const [loadedBytes, setLoadedBytes] = useState(0);
  const [totalBytes, setTotalBytes] = useState(0);
  const [speedBps, setSpeedBps] = useState(0);
  const [safetyCheck, setSafetyCheck] = useState<{ state: CheckState; note: string }>({
    state: 'idle',
    note: '',
  });
  const [copyrightCheck, setCopyrightCheck] = useState<{ state: CheckState; note: string }>({
    state: 'idle',
    note: '',
  });
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isPortrait = videoHeight > videoWidth;

  useEffect(() => {
    setIsShort(defaultShort);
  }, [defaultShort]);

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
      frameUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
      if (customThumbUrlRef.current) URL.revokeObjectURL(customThumbUrlRef.current);
    };
  }, []);

  const resetFileSelection = () => {
    if (submitting) return;
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    previewUrlRef.current = '';
    frameUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    frameUrlsRef.current = [];
    if (customThumbUrlRef.current) URL.revokeObjectURL(customThumbUrlRef.current);
    customThumbUrlRef.current = '';

    sha256PromiseRef.current = null;
    frameHashesPromiseRef.current = null;

    setVideoFile(null);
    setPreviewUrl('');
    setDurationSec(0);
    setVideoWidth(16);
    setVideoHeight(9);
    setFrameOptions([]);
    setSelectedFrameIdx(0);
    setCustomThumb(null);
    setSubtitleFile(null);
    setSafetyCheck({ state: 'idle', note: '' });
    setCopyrightCheck({ state: 'idle', note: '' });
    setErrorMsg(null);
    setProgressPct(0);
    setLoadedBytes(0);
    setTotalBytes(0);
    setSpeedBps(0);
    setShowThumbPicker(false);
  };

  const acceptVideoFile = async (file: File) => {
    setErrorMsg(null);
    if (!file.type.startsWith('video/')) {
      setErrorMsg(
        isBn
          ? 'অনুগ্রহ করে একটি বৈধ ভিডিও ফাইল (MP4, WebM, MOV) নির্বাচন করুন।'
          : 'Please choose a valid video file (MP4, WebM, or MOV).'
      );
      return;
    }
    if (file.size > 250 * 1024 * 1024) {
      setErrorMsg(isBn ? 'ভিডিও ফাইল সর্বোচ্চ ২৫০ MB হতে পারে।' : 'Video file must be under 250 MB.');
      return;
    }

    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    frameUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    frameUrlsRef.current = [];
    if (customThumbUrlRef.current) URL.revokeObjectURL(customThumbUrlRef.current);
    customThumbUrlRef.current = '';

    const nextPreview = URL.createObjectURL(file);
    previewUrlRef.current = nextPreview;

    setVideoFile(file);
    setPreviewUrl(nextPreview);
    setCustomThumb(null);
    setFrameOptions([]);
    setSelectedFrameIdx(0);
    setSafetyCheck({ state: 'idle', note: '' });
    setCopyrightCheck({ state: 'idle', note: '' });
    setTotalBytes(file.size);
    setShowThumbPicker(false);

    if (!title) {
      setTitle(file.name.replace(/\.[^.]+$/, '').replace(/[_\-]+/g, ' ').slice(0, MAX_TITLE_LEN));
    }

    // Start SHA-256 hashing immediately in background while user writes title/description!
    sha256PromiseRef.current = computeFileSha256(file).catch(() => '');
    frameHashesPromiseRef.current = null;

    setCapturing(true);
    try {
      const meta = await extractVideoMetaAndFrames(file);
      frameUrlsRef.current = meta.frames.map((f) => f.previewUrl);
      setDurationSec(meta.durationSec);
      if (meta.width > 0 && meta.height > 0) {
        setVideoWidth(meta.width);
        setVideoHeight(meta.height);
        if (meta.height > meta.width && meta.durationSec <= 90) {
          setIsShort(true);
        }
      }
      setFrameOptions(meta.frames);
      // Pre-compute visual frame hashes in background immediately after capture
      frameHashesPromiseRef.current = Promise.all(
        meta.frames.slice(0, 4).map((f) => computeImageDHash(f.blob))
      )
        .then((arr) => arr.filter(Boolean))
        .catch(() => []);
    } finally {
      setCapturing(false);
    }
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !videoFile || submitting) return;
    if (!isAdmin && !user.emailVerified) {
      setErrorMsg(tr('verifyEmailBanner'));
      return;
    }
    if (!isAdmin && !phoneVerified) {
      setErrorMsg(tr('creatorVerifyDesc'));
      return;
    }
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setErrorMsg(isBn ? 'ভিডিওর শিরোনাম লিখুন।' : 'Please enter a video title.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    setProgressPct(0);
    setLoadedBytes(0);
    setTotalBytes(videoFile.size);
    setSpeedBps(0);
    setSafetyCheck({ state: 'checking', note: isBn ? 'যাচাই চলছে…' : 'Scanning…' });
    setCopyrightCheck({ state: 'checking', note: isBn ? 'যাচাই চলছে…' : 'Checking…' });
    setStage(isBn ? 'আপলোড ও যাচাই চলছে…' : 'Uploading & checking…');

    let uploadedVideoId = '';
    let uploadedThumbId = '';
    let uploadedSubId = '';

    const cleanupOrphans = async () => {
      const jobs: Promise<unknown>[] = [];
      if (uploadedVideoId) jobs.push(deleteStoredFile('video', uploadedVideoId).catch(() => {}));
      if (uploadedThumbId) jobs.push(deleteStoredFile('thumbnail', uploadedThumbId).catch(() => {}));
      if (uploadedSubId) jobs.push(deleteStoredFile('subtitle', uploadedSubId).catch(() => {}));
      await Promise.all(jobs);
      uploadedVideoId = '';
      uploadedThumbId = '';
      uploadedSubId = '';
    };

    try {
      const channelName = (myChannel?.name || user.displayName || 'Creator').slice(0, 80);
      const tags = tagsRaw
        .split(',')
        .map((t) => t.trim().slice(0, 30))
        .filter(Boolean)
        .slice(0, 10);

      const chosenThumb = customThumb
        ? { blob: customThumb.blob, name: customThumb.name }
        : frameOptions[selectedFrameIdx]
          ? { blob: frameOptions[selectedFrameIdx].blob, name: 'thumb.jpg' }
          : null;

      // Prepare ultra-compact 320px JPEG frames (max 2) for fast safety screening
      const sampleFramesPromise = Promise.all(
        frameOptions.slice(0, 2).map((f) => blobToCompactJpegDataUrl(f.blob, 320))
      ).then((arr) => arr.filter(Boolean));

      // Task 1: Video upload (starts IMMEDIATELY so progress bar moves from second 0!)
      const videoUploadTask = uploadMediaFile(videoFile, 'video', videoFile.name, (p) => {
        setProgressPct(p.percent);
        setLoadedBytes(p.loaded);
        setTotalBytes(p.total);
        setSpeedBps(p.speedBps);
      }).then((res) => {
        uploadedVideoId = res.fileId;
        return res;
      });

      // Task 2: Thumbnail upload in parallel
      const thumbUploadTask = chosenThumb
        ? uploadMediaFile(chosenThumb.blob, 'thumbnail', chosenThumb.name).then((res) => {
            uploadedThumbId = res.fileId;
            return res;
          })
        : Promise.resolve(null);

      // Task 3: Subtitle upload in parallel
      const subUploadTask = subtitleFile
        ? uploadMediaFile(subtitleFile, 'subtitle', subtitleFile.name).then((res) => {
            uploadedSubId = res.fileId;
            return res;
          })
        : Promise.resolve(null);

      // Task 4: Safety algorithm in parallel (server enforces 6s timeout -> instant rules fallback)
      const safetyTask = sampleFramesPromise
        .then((frameDataUrls) =>
          runUploadSafetyScan({
            title: cleanTitle,
            description: description.trim(),
            tags,
            category,
            filename: videoFile.name,
            channelName,
            frameDataUrls,
          })
        )
        .then((res) => {
          if (res.verdict === 'block') {
            setSafetyCheck({
              state: 'block',
              note: res.reason || (isBn ? 'নীতিমালা লঙ্ঘন' : 'Policy violation'),
            });
          } else if (res.verdict === 'age_restricted') {
            setSafetyCheck({
              state: 'warn',
              note: isBn ? '১৮+ সতর্কতাসহ অনুমোদিত' : 'Approved (18+ advisory)',
            });
          } else if (res.verdict === 'review') {
            setSafetyCheck({
              state: 'warn',
              note: isBn ? 'রিভিউয়ের জন্য চিহ্নিত' : 'Flagged for review',
            });
          } else {
            setSafetyCheck({
              state: 'pass',
              note: isBn ? 'কোনো সমস্যা পাওয়া যায়নি' : 'No issues found',
            });
          }
          return res;
        });

      // Task 5: Copyright check in parallel using pre-computed SHA-256 + visual dHash
      const hashesPromise = Promise.all([
        sha256PromiseRef.current ?? computeFileSha256(videoFile).catch(() => ''),
        frameHashesPromiseRef.current ??
          Promise.all(frameOptions.slice(0, 4).map((f) => computeImageDHash(f.blob)))
            .then((a) => a.filter(Boolean))
            .catch(() => []),
      ]);

      const copyrightTask = hashesPromise
        .then(([sha256, frameHashes]) =>
          checkUploadCopyright({
            sha256,
            frameHashes,
            durationSec: Math.max(0, Math.round(durationSec || 0)),
            fileSizeBytes: videoFile.size,
            title: cleanTitle,
            channelName,
          }).then((res) => ({ res, sha256, frameHashes }))
        )
        .then((out) => {
          if (out.res.blocked && out.res.claim) {
            setCopyrightCheck({
              state: 'block',
              note: isBn
                ? `"${out.res.claim.originalChannelName}" চ্যানেলের কপি`
                : `Matches "${out.res.claim.originalChannelName}"`,
            });
          } else {
            setCopyrightCheck({
              state: 'pass',
              note: isBn ? 'কোনো কপিরাইট ক্লেইম নেই' : 'No copyright claims',
            });
          }
          return out;
        });

      // Await all 5 in parallel (settle safely so we ALWAYS clean up orphaned files if any fail/block)
      const [safetySettled, copyrightSettled, videoSettled, thumbSettled, subSettled] =
        await Promise.allSettled([
          safetyTask,
          copyrightTask,
          videoUploadTask,
          thumbUploadTask,
          subUploadTask,
        ]);

      if (safetySettled.status === 'fulfilled' && safetySettled.value.verdict === 'block') {
        await cleanupOrphans();
        const reason = safetySettled.value.reason;
        setErrorMsg(
          isBn
            ? `আপলোড ব্লক করা হয়েছে (নিরাপত্তা নীতি): ${reason || 'অনুপযুক্ত বা ক্ষতিকর ভিডিও শনাক্ত হয়েছে।'}`
            : `Upload blocked by ClipSave safety policy: ${reason || 'Harmful or unsafe content detected.'}`
        );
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
        setErrorMsg(
          isBn
            ? `কপিরাইট ক্লেইম! এই ভিডিওটি ইতিমধ্যেই "${origCh}" চ্যানেলে ("${origTitle}") আপলোড করা আছে। অন্য চ্যানেলের ভিডিও পুনরায় আপলোড করা যাবে না।`
            : `Copyright claim! This video already exists on "${origCh}" ("${origTitle}"). Re-uploading another ClipSave channel's video is not allowed.`
        );
        return;
      }

      if (safetySettled.status === 'rejected') {
        await cleanupOrphans();
        throw safetySettled.reason;
      }
      if (copyrightSettled.status === 'rejected') {
        await cleanupOrphans();
        throw copyrightSettled.reason;
      }
      if (videoSettled.status === 'rejected') {
        await cleanupOrphans();
        throw videoSettled.reason;
      }

      const safetyRes = safetySettled.value;
      const { sha256, frameHashes } = copyrightSettled.value;
      const uploadedVideo = videoSettled.value;
      const uploadedThumb = thumbSettled.status === 'fulfilled' ? thumbSettled.value : null;
      const uploadedSub = subSettled.status === 'fulfilled' ? subSettled.value : null;

      if (safetyRes.verdict === 'age_restricted') {
        notify(
          isBn
            ? 'নাটক/সিনেমা প্রসঙ্গে ভিডিওটি অনুমোদিত হয়েছে — দর্শকদের জন্য ১৮+ সতর্কতা যুক্ত থাকবে।'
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
      }

      setStage(tr('savingDetails'));
      const videoId = makeSafeDocId('vid');

      // Race-safe final fingerprint registration before saving Firestore doc
      try {
        await registerVideoFingerprint({
          videoId,
          channelName,
          title: cleanTitle,
          sha256,
          frameHashes,
          durationSec: Math.max(0, Math.round(durationSec || 0)),
          fileSizeBytes: uploadedVideo.sizeBytes,
          isShort,
        });
      } catch (fpErr) {
        await cleanupOrphans();
        throw fpErr;
      }

      const safeMime: VideoMimeType =
        uploadedVideo.mimeType === 'video/webm' ||
        uploadedVideo.mimeType === 'video/quicktime' ||
        uploadedVideo.mimeType === 'video/ogg'
          ? uploadedVideo.mimeType
          : 'video/mp4';

      const thumbnailFileId = uploadedThumb?.fileId || '';
      const thumbnailUrl = uploadedThumb?.url || '';
      const subtitleFileId = uploadedSub?.fileId || '';
      const subtitleUrl = uploadedSub?.url || '';

      await setDoc(doc(db, 'videos', videoId), {
        videoId,
        ownerUid: user.uid,
        channelName,
        channelHandle: (myChannel?.handle || '').slice(0, 40),
        channelAvatar: (myChannel?.avatarUrl || user.photoURL || '').slice(0, 500),
        title: cleanTitle.slice(0, 140),
        description: description.trim().slice(0, MAX_DESC_LEN),
        category,
        tags,
        videoFileId: uploadedVideo.fileId,
        videoUrl: uploadedVideo.url,
        thumbnailFileId,
        thumbnailUrl,
        subtitleFileId,
        subtitleUrl,
        isShort,
        scheduledAt: scheduledAt || '',
        durationSec: Math.max(0, Math.round(durationSec || 0)),
        fileSizeBytes: uploadedVideo.sizeBytes,
        mimeType: safeMime,
        visibility,
        allowDownload,
        ageRestricted: Boolean(safetyRes.ageRestricted),
        contentWarning: safetyRes.warningLabel || '',
        safetyVerdict: safetyRes.verdict,
        safetyScore: safetyRes.riskScore,
        views: 0,
        likesCount: 0,
        dislikesCount: 0,
        commentsCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await updateDoc(doc(db, 'channels', user.uid), {
        videosCount: increment(1),
        updatedAt: serverTimestamp(),
      }).catch(() => {});

      void syncVideoToDirectory({
        videoId,
        ownerUid: user.uid,
        channelName,
        channelHandle: (myChannel?.handle || '').slice(0, 40),
        channelAvatar: (myChannel?.avatarUrl || user.photoURL || '').slice(0, 500),
        title: cleanTitle.slice(0, 140),
        description: description.trim().slice(0, 500),
        category,
        tags,
        videoFileId: uploadedVideo.fileId,
        videoUrl: uploadedVideo.url,
        thumbnailUrl,
        isShort,
        scheduledAt: scheduledAt || '',
        durationSec: Math.max(0, Math.round(durationSec || 0)),
        fileSizeBytes: uploadedVideo.sizeBytes,
        mimeType: safeMime,
        visibility,
        allowDownload,
        views: 0,
        likesCount: 0,
        commentsCount: 0,
        softDeleted: false,
        publishAction: scheduledAt ? 'scheduled' : visibility === 'public' ? 'published' : 'uploaded',
      });

      await refreshVideos();
      notify(tr('uploadSuccess'), 'success');
      onUploaded(videoId, isShort);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setSubmitting(false);
      setStage('');
    }
  };

  const activeCategoryObj = VIDEO_CATEGORIES.find((c) => c.slug === category);
  const activeCategoryLabel = activeCategoryObj
    ? isBn
      ? activeCategoryObj.nameBn
      : activeCategoryObj.nameEn
    : category;

  const activeVisibilityMeta =
    visibility === 'public'
      ? {
          icon: Globe,
          label: isBn ? 'পাবলিক' : 'Public',
          sub: isBn ? 'সবাই দেখতে ও খুঁজতে পারবে' : 'Everyone can watch and search',
        }
      : visibility === 'unlisted'
        ? {
            icon: Link2,
            label: isBn ? 'আনলিস্টেড' : 'Unlisted',
            sub: isBn ? 'যাদের লিংক আছে শুধু তারাই দেখবে' : 'Anyone with the link can watch',
          }
        : {
            icon: Lock,
            label: isBn ? 'প্রাইভেট' : 'Private',
            sub: isBn ? 'শুধু আপনি দেখতে পারবেন' : 'Only you can watch',
          };

  const VisibilityIcon = activeVisibilityMeta.icon;
  const activeThumbUrl = customThumb?.previewUrl || frameOptions[selectedFrameIdx]?.previewUrl || '';
  const channelAvatar = myChannel?.avatarUrl || user?.photoURL || '';
  const channelNameDisplay = myChannel?.name || user?.displayName || (isBn ? 'আপনার চ্যানেল' : 'Your Channel');
  const channelHandleDisplay = myChannel?.handle ? `@${myChannel.handle}` : '';

  const renderCheckIcon = (state: CheckState) => {
    if (state === 'checking') return <Loader2 className="w-4 h-4 animate-spin text-sky-600 dark:text-sky-400 shrink-0" />;
    if (state === 'pass') return <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />;
    if (state === 'warn') return <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />;
    if (state === 'block') return <XCircle className="w-4 h-4 text-rose-600 shrink-0" />;
    return <Check className="w-4 h-4 text-neutral-400 shrink-0" />;
  };

  if (!user) {
    return (
      <div className="max-w-4xl mx-auto px-4 pt-8 pb-20">
        <div className="rounded-2xl overflow-hidden border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#171717] grid grid-cols-1 md:grid-cols-2 items-stretch">
          <div className="p-8 flex flex-col justify-center space-y-4">
            <h1 className="text-2xl font-bold">{tr('uploadTitle')}</h1>
            <p className="text-sm text-neutral-600 dark:text-neutral-300 leading-relaxed">{tr('uploadAuthHint')}</p>
            <button
              type="button"
              onClick={openAuthModal}
              className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-full bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 text-sm font-semibold w-fit cursor-pointer"
            >
              <UserCircle2 className="w-4 h-4" />
              <span>{tr('signIn')}</span>
            </button>
          </div>
          <div className="aspect-video md:aspect-auto bg-neutral-200 dark:bg-neutral-800">
            <img src={uploadEmptyState} alt="Video editing suite" className="w-full h-full object-cover" />
          </div>
        </div>
      </div>
    );
  }

  // Hidden shared file inputs (always mounted so ref clicks work in both states)
  const sharedInputs = (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept="video/mp4,video/webm,video/quicktime,video/ogg"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void acceptVideoFile(f);
        }}
      />
      <input
        ref={thumbInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f || !f.type.startsWith('image/')) return;
          if (customThumbUrlRef.current) URL.revokeObjectURL(customThumbUrlRef.current);
          const url = URL.createObjectURL(f);
          customThumbUrlRef.current = url;
          setCustomThumb({ blob: f, previewUrl: url, name: f.name });
        }}
      />
      <input
        ref={subInputRef}
        type="file"
        accept=".vtt,.srt,text/vtt,text/plain"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) setSubtitleFile(f);
        }}
      />
    </>
  );

  // Unselected state — authentic YouTube Studio centered upload screen
  if (!videoFile) {
    return (
      <div className="max-w-4xl mx-auto px-4 pt-6 sm:pt-12 pb-24">
        {sharedInputs}
        {!isAdmin && <div className="mb-4"><VerificationGate /></div>}

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            const f = e.dataTransfer.files?.[0];
            if (f) void acceptVideoFile(f);
          }}
          className={`rounded-3xl border transition-colors bg-white dark:bg-[#1f1f1f] overflow-hidden ${
            dragActive
              ? 'border-rose-500 ring-2 ring-rose-500/20'
              : 'border-neutral-200 dark:border-neutral-800'
          }`}
        >
          <div className="flex items-center justify-between px-5 sm:px-6 h-14 border-b border-neutral-200 dark:border-neutral-800">
            <h1 className="text-base sm:text-lg font-bold tracking-tight">
              {isBn ? 'ভিডিও আপলোড করুন' : 'Upload videos'}
            </h1>
            <span className="text-[11px] font-medium text-neutral-500">MP4 · WebM · MOV</span>
          </div>

          <div className="px-6 py-16 sm:py-24 flex flex-col items-center justify-center text-center">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className={`w-28 h-28 sm:w-32 sm:h-32 rounded-full flex items-center justify-center transition-transform cursor-pointer ${
                dragActive
                  ? 'bg-rose-100 dark:bg-rose-950/50 scale-105'
                  : 'bg-neutral-100 dark:bg-[#161616] hover:bg-neutral-200/80 dark:hover:bg-neutral-800'
              }`}
              aria-label={isBn ? 'ভিডিও ফাইল নির্বাচন করুন' : 'Select video file'}
            >
              <Upload
                className={`w-11 h-11 sm:w-12 sm:h-12 ${
                  dragActive ? 'text-rose-600' : 'text-neutral-500 dark:text-neutral-400'
                }`}
                strokeWidth={1.6}
              />
            </button>

            <h2 className="mt-6 text-base sm:text-lg font-semibold text-neutral-900 dark:text-white">
              {isBn ? 'আপলোড করতে ভিডিও ফাইল টেনে এনে ছাড়ুন' : 'Drag and drop video files to upload'}
            </h2>
            <p className="mt-1.5 text-xs sm:text-sm text-neutral-500 dark:text-neutral-400 max-w-md">
              {isBn
                ? 'প্রকাশ না করা পর্যন্ত আপনার ভিডিও গোপন থাকবে। সর্বোচ্চ সাইজ ২৫০ MB।'
                : 'Your videos stay private until you publish them. Max size 250 MB.'}
            </p>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="mt-6 h-10 px-6 rounded-full bg-neutral-900 hover:bg-neutral-800 dark:bg-white dark:hover:bg-neutral-200 text-white dark:text-neutral-900 text-sm font-semibold cursor-pointer transition-colors"
            >
              {isBn ? 'ফাইল নির্বাচন করুন' : 'Select files'}
            </button>

            {errorMsg && (
              <p className="mt-4 text-sm font-medium text-rose-600 max-w-md">{errorMsg}</p>
            )}
          </div>

          <div className="px-6 py-4 border-t border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-[#181818] text-center text-[11px] text-neutral-500 leading-relaxed">
            {isBn
              ? 'ভিডিও আপলোড করলে ClipSave-এর কপিরাইট ও নিরাপত্তা নীতিমালা স্বয়ংক্রিয়ভাবে যাচাই করা হবে।'
              : 'By uploading, your video is checked automatically against ClipSave copyright & safety guidelines.'}
          </div>
        </div>
      </div>
    );
  }

  const speedLabel = speedBps > 0 ? `${formatBytes(speedBps)}/s` : '';

  return (
    <div className="max-w-6xl mx-auto px-0 sm:px-4 lg:px-6 pb-32 lg:pb-12">
      {sharedInputs}

      {!isAdmin && (
        <div className="px-3 sm:px-0 pt-3">
          <VerificationGate />
        </div>
      )}

      <form onSubmit={handlePublish} className="sm:mt-4 sm:rounded-2xl sm:border sm:border-neutral-200 sm:dark:border-neutral-800 bg-white dark:bg-[#0F0F0F] sm:dark:bg-[#1f1f1f] overflow-visible sm:overflow-hidden">
        {/* Top Bar — matches YouTube Mobile "Add details" & YouTube Studio Header */}
        <div className="sticky top-14 z-30 flex items-center justify-between gap-3 px-3 sm:px-6 h-13 sm:h-15 bg-white/95 dark:bg-[#0F0F0F]/95 sm:dark:bg-[#1f1f1f]/95 backdrop-blur border-b border-neutral-200 dark:border-neutral-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              disabled={submitting}
              onClick={resetFileSelection}
              className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-800 dark:text-neutral-200 cursor-pointer disabled:opacity-40 shrink-0"
              aria-label={isBn ? 'ফিরে যান' : 'Back'}
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h1 className="text-[15px] sm:text-lg font-bold truncate">
              {isBn ? 'বিস্তারিত যোগ করুন' : 'Add details'}
            </h1>
          </div>

          {/* Desktop YouTube Studio Step Indicator */}
          <div className="hidden lg:flex items-center gap-6 text-xs font-semibold">
            <div className="flex items-center gap-2 text-neutral-900 dark:text-white">
              <span className="w-5 h-5 rounded-full bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 flex items-center justify-center text-[11px]">
                1
              </span>
              <span>{isBn ? 'বিবরণ' : 'Details'}</span>
            </div>
            <div className="w-8 h-px bg-neutral-300 dark:bg-neutral-700" />
            <div
              className={`flex items-center gap-2 ${
                submitting || safetyCheck.state !== 'idle'
                  ? 'text-neutral-900 dark:text-white'
                  : 'text-neutral-400'
              }`}
            >
              <span
                className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] ${
                  safetyCheck.state === 'pass' && copyrightCheck.state === 'pass'
                    ? 'bg-emerald-600 text-white'
                    : safetyCheck.state === 'block' || copyrightCheck.state === 'block'
                      ? 'bg-rose-600 text-white'
                      : submitting
                        ? 'bg-sky-600 text-white'
                        : 'border border-neutral-400 text-neutral-500'
                }`}
              >
                {safetyCheck.state === 'pass' && copyrightCheck.state === 'pass' ? (
                  <Check className="w-3 h-3" />
                ) : (
                  '2'
                )}
              </span>
              <span>{isBn ? 'যাচাই' : 'Checks'}</span>
            </div>
            <div className="w-8 h-px bg-neutral-300 dark:bg-neutral-700" />
            <div className="flex items-center gap-2 text-neutral-400">
              <span className="w-5 h-5 rounded-full border border-neutral-400 flex items-center justify-center text-[11px]">
                3
              </span>
              <span>{isBn ? 'দৃশ্যমানতা' : 'Visibility'}</span>
            </div>
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={() => fileInputRef.current?.click()}
            className="text-xs font-semibold text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-white cursor-pointer disabled:opacity-40 shrink-0"
          >
            {isBn ? 'ফাইল পরিবর্তন' : 'Change'}
          </button>
        </div>

        {/* Main Body */}
        <div className="lg:grid lg:grid-cols-12 lg:gap-6 lg:p-6 items-start">
          {/* ── MOBILE PREVIEW BANNER (exact YouTube Mobile top thumbnail + pencil icon) ── */}
          <div className="lg:hidden">
            <div className="relative w-full bg-neutral-950 overflow-hidden flex items-center justify-center max-h-[300px] min-h-[200px]">
              {activeThumbUrl && isPortrait ? (
                <>
                  {/* Blurred portrait backdrop so vertical Shorts never get awkward black bars or cropped faces */}
                  <img
                    src={activeThumbUrl}
                    alt=""
                    aria-hidden="true"
                    className="absolute inset-0 w-full h-full object-cover blur-2xl scale-110 opacity-45"
                  />
                  <video
                    src={previewUrl}
                    poster={activeThumbUrl}
                    controls
                    playsInline
                    className="relative z-10 max-h-[300px] w-auto object-contain"
                  />
                </>
              ) : (
                <video
                  src={previewUrl}
                  poster={activeThumbUrl || undefined}
                  controls
                  playsInline
                  className="w-full max-h-[260px] object-contain bg-black"
                />
              )}

              {/* Floating YouTube Thumbnail Edit Pencil Button */}
              <button
                type="button"
                onClick={() => setShowThumbPicker((v) => !v)}
                className="absolute top-3 left-3 z-20 w-10 h-10 rounded-full bg-black/70 hover:bg-black/85 text-white flex items-center justify-center backdrop-blur-sm cursor-pointer shadow-md"
                aria-label={isBn ? 'থাম্বনেইল পরিবর্তন করুন' : 'Change thumbnail'}
              >
                <Pencil className="w-4 h-4" />
              </button>

              {/* Duration badge bottom-right */}
              {durationSec > 0 && (
                <span className="absolute bottom-2.5 right-2.5 z-20 px-1.5 py-0.5 rounded bg-black/80 text-white font-mono text-[11px] font-semibold tabular-nums pointer-events-none">
                  {formatDuration(durationSec)}
                </span>
              )}
            </div>

            {/* Compact Horizontal Thumbnail Strip (toggled by Pencil button or always visible if user taps) */}
            {(showThumbPicker || capturing) && (
              <div className="px-3.5 py-3 bg-neutral-50 dark:bg-[#171717] border-b border-neutral-200 dark:border-neutral-800 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                    {isBn ? 'থাম্বনেইল নির্বাচন করুন' : 'Choose thumbnail'}
                  </span>
                  <button
                    type="button"
                    onClick={() => thumbInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-600 cursor-pointer"
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                    <span>{isBn ? 'গ্যালারি থেকে' : 'Custom'}</span>
                  </button>
                </div>

                {capturing ? (
                  <div className="flex items-center gap-2 text-xs text-neutral-500 py-2">
                    <Loader2 className="w-4 h-4 animate-spin text-rose-600" />
                    <span>{tr('capturingFrames')}</span>
                  </div>
                ) : (
                  <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
                    {customThumb && (
                      <button
                        type="button"
                        className={`relative shrink-0 rounded-lg overflow-hidden ring-2 ring-neutral-900 dark:ring-white bg-neutral-900 cursor-pointer ${
                          isPortrait ? 'w-16 h-24' : 'w-28 h-16'
                        }`}
                      >
                        <img
                          src={customThumb.previewUrl}
                          alt="Custom"
                          className="w-full h-full object-contain"
                        />
                      </button>
                    )}
                    {frameOptions.map((f, idx) => {
                      const selected = !customThumb && selectedFrameIdx === idx;
                      return (
                        <button
                          key={f.previewUrl}
                          type="button"
                          onClick={() => {
                            setCustomThumb(null);
                            setSelectedFrameIdx(idx);
                          }}
                          className={`relative shrink-0 rounded-lg overflow-hidden bg-neutral-900 cursor-pointer transition-opacity ${
                            isPortrait ? 'w-16 h-24' : 'w-28 h-16'
                          } ${selected ? 'ring-2 ring-rose-600 opacity-100' : 'opacity-70'}`}
                        >
                          <img
                            src={f.previewUrl}
                            alt={`Frame ${idx + 1}`}
                            className="w-full h-full object-contain"
                          />
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Channel Identity Row (exact YouTube Mobile layout) */}
            <div className="flex items-center gap-3 px-4 py-3 border-b border-neutral-100 dark:border-neutral-800/80">
              {channelAvatar ? (
                <img
                  src={channelAvatar}
                  alt={channelNameDisplay}
                  className="w-9 h-9 rounded-full object-cover shrink-0 bg-neutral-200 dark:bg-neutral-800"
                />
              ) : (
                <div className="w-9 h-9 rounded-full bg-rose-600 text-white flex items-center justify-center text-sm font-bold shrink-0">
                  {channelNameDisplay.charAt(0).toUpperCase()}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold truncate">{channelNameDisplay}</p>
                <p className="text-[11px] text-neutral-500 truncate">
                  {channelHandleDisplay ? `${channelHandleDisplay} · ` : ''}
                  {formatBytes(videoFile.size)}
                  {durationSec > 0 ? ` · ${formatDuration(durationSec)}` : ''}
                </p>
              </div>
            </div>
          </div>

          {/* ── LEFT COLUMN (Form Fields — shared clean style, YouTube Studio on desktop) ── */}
          <div className="lg:col-span-7 space-y-0 lg:space-y-5">
            {/* Title — YouTube outlined floating-label box */}
            <div className="px-4 py-3.5 lg:p-0 border-b border-neutral-100 dark:border-neutral-800/80 lg:border-0">
              <div className="relative rounded-xl border border-neutral-300 dark:border-neutral-700 focus-within:border-neutral-900 dark:focus-within:border-white transition-colors px-3.5 pt-2.5 pb-2 bg-transparent">
                <div className="flex items-center justify-between gap-2 mb-0.5">
                  <label className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                    {isBn ? 'শিরোনাম (আবশ্যক)' : 'Title (required)'}
                  </label>
                  <span className="font-mono text-[11px] text-neutral-400 tabular-nums">
                    {title.length}/{MAX_TITLE_LEN}
                  </span>
                </div>
                <input
                  type="text"
                  required
                  maxLength={MAX_TITLE_LEN}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={isBn ? 'ভিডিওর একটি আকর্ষণীয় শিরোনাম লিখুন…' : 'Create a title (type @ to mention)'}
                  className="w-full bg-transparent text-[15px] font-medium text-neutral-900 dark:text-white placeholder:text-neutral-400 outline-none"
                />
              </div>
            </div>

            {/* Description — desktop always open, mobile expandable row like YouTube Mobile */}
            <div className="lg:block hidden">
              <div className="rounded-xl border border-neutral-300 dark:border-neutral-700 focus-within:border-neutral-900 dark:focus-within:border-white transition-colors px-3.5 pt-2.5 pb-2 bg-transparent">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                    {isBn ? 'বিবরণ' : 'Description'}
                  </label>
                  <span className="font-mono text-[11px] text-neutral-400 tabular-nums">
                    {description.length}/{MAX_DESC_LEN}
                  </span>
                </div>
                <textarea
                  rows={4}
                  maxLength={MAX_DESC_LEN}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={isBn ? 'দর্শকদের আপনার ভিডিও সম্পর্কে জানান…' : 'Tell viewers about your video'}
                  className="w-full bg-transparent text-sm text-neutral-900 dark:text-white placeholder:text-neutral-400 outline-none resize-y leading-relaxed"
                />
              </div>
            </div>

            {/* Desktop Thumbnail Picker (smart portrait/landscape so faces are NEVER cropped!) */}
            <div className="hidden lg:block space-y-2.5">
              <div>
                <h2 className="text-sm font-semibold">{isBn ? 'থাম্বনেইল' : 'Thumbnail'}</h2>
                <p className="text-xs text-neutral-500 mt-0.5">
                  {isBn
                    ? 'আপনার ভিডিওর জন্য একটি আকর্ষণীয় ছবি নির্বাচন করুন বা আপলোড করুন।'
                    : 'Select or upload a picture that shows what is in your video.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => thumbInputRef.current?.click()}
                  className={`rounded-lg border border-dashed border-neutral-300 dark:border-neutral-700 hover:border-neutral-500 flex flex-col items-center justify-center gap-1 text-neutral-600 dark:text-neutral-300 text-xs font-medium cursor-pointer transition-colors ${
                    isPortrait ? 'w-24 h-36' : 'w-36 h-20'
                  }`}
                >
                  <ImagePlus className="w-5 h-5" />
                  <span className="text-[11px]">{isBn ? 'আপলোড' : 'Upload file'}</span>
                </button>

                {customThumb && (
                  <button
                    type="button"
                    className={`relative rounded-lg overflow-hidden ring-2 ring-neutral-900 dark:ring-white bg-neutral-950 cursor-pointer ${
                      isPortrait ? 'w-24 h-36' : 'w-36 h-20'
                    }`}
                  >
                    <img src={customThumb.previewUrl} alt="Custom thumbnail" className="w-full h-full object-contain" />
                    <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-neutral-900 text-white flex items-center justify-center">
                      <Check className="w-3 h-3" />
                    </span>
                  </button>
                )}

                {capturing ? (
                  <div className="flex items-center gap-2 text-xs text-neutral-500 px-3">
                    <Loader2 className="w-4 h-4 animate-spin text-rose-600" />
                    <span>{tr('capturingFrames')}</span>
                  </div>
                ) : (
                  frameOptions.map((f, idx) => {
                    const selected = !customThumb && selectedFrameIdx === idx;
                    return (
                      <button
                        key={f.previewUrl}
                        type="button"
                        onClick={() => {
                          setCustomThumb(null);
                          setSelectedFrameIdx(idx);
                        }}
                        className={`relative rounded-lg overflow-hidden bg-neutral-950 cursor-pointer transition-opacity ${
                          isPortrait ? 'w-24 h-36' : 'w-36 h-20'
                        } ${selected ? 'ring-2 ring-neutral-900 dark:ring-white opacity-100' : 'opacity-70 hover:opacity-100'}`}
                      >
                        <img src={f.previewUrl} alt={`Frame ${idx + 1}`} className="w-full h-full object-contain" />
                        {selected && (
                          <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-rose-600 text-white flex items-center justify-center">
                            <Check className="w-3 h-3" />
                          </span>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* ── MOBILE HAIRLINE ROWS (exact YouTube Mobile App list) ── */}
            <div className="lg:hidden divide-y divide-neutral-100 dark:divide-neutral-800/80 border-b border-neutral-100 dark:border-neutral-800/80">
              {/* Add Description Row */}
              <div>
                <button
                  type="button"
                  onClick={() => setShowDescField((v) => !v)}
                  className="w-full flex items-center gap-4 px-4 py-3.5 text-left active:bg-neutral-100 dark:active:bg-neutral-800/60 cursor-pointer"
                >
                  <TextQuote className="w-5 h-5 text-neutral-600 dark:text-neutral-300 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{isBn ? 'বিবরণ যোগ করুন' : 'Add description'}</p>
                    {description.trim() && (
                      <p className="text-xs text-neutral-500 truncate mt-0.5">{description}</p>
                    )}
                  </div>
                  {showDescField ? (
                    <ChevronUp className="w-4 h-4 text-neutral-400 shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-neutral-400 shrink-0" />
                  )}
                </button>
                {showDescField && (
                  <div className="px-4 pb-3.5 pl-13">
                    <textarea
                      rows={3}
                      maxLength={MAX_DESC_LEN}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder={isBn ? 'ভিডিও সম্পর্কে লিখুন…' : 'Describe your video…'}
                      className="w-full p-3 rounded-xl bg-neutral-100 dark:bg-neutral-900 text-sm outline-none resize-y"
                    />
                  </div>
                )}
              </div>

              {/* Visibility Row */}
              <div>
                <button
                  type="button"
                  onClick={() => setShowVisibilityMenu((v) => !v)}
                  className="w-full flex items-center gap-4 px-4 py-3.5 text-left active:bg-neutral-100 dark:active:bg-neutral-800/60 cursor-pointer"
                >
                  <VisibilityIcon className="w-5 h-5 text-neutral-600 dark:text-neutral-300 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-neutral-500">{isBn ? 'দৃশ্যমানতা' : 'Visibility'}</p>
                    <p className="text-sm font-medium">{activeVisibilityMeta.label}</p>
                  </div>
                  {showVisibilityMenu ? (
                    <ChevronUp className="w-4 h-4 text-neutral-400 shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-neutral-400 shrink-0" />
                  )}
                </button>
                {showVisibilityMenu && (
                  <div className="px-4 pb-3.5 pl-13 space-y-1.5">
                    {(['public', 'unlisted', 'private'] as VideoVisibility[]).map((v) => {
                      const active = visibility === v;
                      const Icon = v === 'public' ? Globe : v === 'unlisted' ? Link2 : Lock;
                      const label =
                        v === 'public'
                          ? isBn
                            ? 'পাবলিক (সবাই দেখতে পারবে)'
                            : 'Public'
                          : v === 'unlisted'
                            ? isBn
                              ? 'আনলিস্টেড (লিংকসহ সবাই)'
                              : 'Unlisted'
                            : isBn
                              ? 'প্রাইভেট (শুধু আপনি)'
                              : 'Private';
                      return (
                        <button
                          key={v}
                          type="button"
                          onClick={() => {
                            setVisibility(v);
                            setShowVisibilityMenu(false);
                          }}
                          className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm cursor-pointer ${
                            active
                              ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 font-semibold'
                              : 'bg-neutral-100 dark:bg-neutral-900 text-neutral-700 dark:text-neutral-200'
                          }`}
                        >
                          <span className="flex items-center gap-2.5">
                            <Icon className="w-4 h-4" />
                            {label}
                          </span>
                          {active && <Check className="w-4 h-4" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Category Row */}
              <div className="flex items-center gap-4 px-4 py-3.5">
                <LayoutGrid className="w-5 h-5 text-neutral-600 dark:text-neutral-300 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-neutral-500">{isBn ? 'ক্যাটাগরি' : 'Category'}</p>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as VideoCategory)}
                    aria-label={activeCategoryLabel}
                    className="w-full bg-transparent text-sm font-medium outline-none cursor-pointer -ml-1 py-0.5 dark:bg-[#0F0F0F]"
                  >
                    {VIDEO_CATEGORIES.map((c) => (
                      <option key={c.slug} value={c.slug}>
                        {isBn ? c.nameBn : c.nameEn}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Tags Row */}
              <div>
                <button
                  type="button"
                  onClick={() => setShowTagsField((v) => !v)}
                  className="w-full flex items-center gap-4 px-4 py-3.5 text-left active:bg-neutral-100 dark:active:bg-neutral-800/60 cursor-pointer"
                >
                  <Hash className="w-5 h-5 text-neutral-600 dark:text-neutral-300 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{isBn ? 'ট্যাগ' : 'Tags'}</p>
                    <p className="text-xs text-neutral-500 truncate">
                      {tagsRaw.trim() || (isBn ? 'কমা দিয়ে আলাদা করুন' : 'Comma separated keywords')}
                    </p>
                  </div>
                  {showTagsField ? (
                    <ChevronUp className="w-4 h-4 text-neutral-400 shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-neutral-400 shrink-0" />
                  )}
                </button>
                {showTagsField && (
                  <div className="px-4 pb-3.5 pl-13">
                    <input
                      type="text"
                      value={tagsRaw}
                      onChange={(e) => setTagsRaw(e.target.value)}
                      placeholder={tr('tagsPlaceholder')}
                      className="w-full h-10 px-3 rounded-xl bg-neutral-100 dark:bg-neutral-900 text-sm outline-none"
                    />
                  </div>
                )}
              </div>

              {/* Schedule Row */}
              <div>
                <button
                  type="button"
                  onClick={() => setShowScheduleField((v) => !v)}
                  className="w-full flex items-center gap-4 px-4 py-3.5 text-left active:bg-neutral-100 dark:active:bg-neutral-800/60 cursor-pointer"
                >
                  <CalendarClock className="w-5 h-5 text-neutral-600 dark:text-neutral-300 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{isBn ? 'শিডিউল (ঐচ্ছিক)' : 'Schedule (optional)'}</p>
                    <p className="text-xs text-neutral-500 truncate">
                      {scheduledAt || (isBn ? 'এখনই প্রকাশ করুন' : 'Publish immediately')}
                    </p>
                  </div>
                </button>
                {showScheduleField && (
                  <div className="px-4 pb-3.5 pl-13">
                    <input
                      type="datetime-local"
                      value={scheduledAt}
                      onChange={(e) => setScheduledAt(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl bg-neutral-100 dark:bg-neutral-900 text-sm outline-none"
                    />
                  </div>
                )}
              </div>

              {/* Subtitle Row */}
              <button
                type="button"
                onClick={() => subInputRef.current?.click()}
                className="w-full flex items-center gap-4 px-4 py-3.5 text-left active:bg-neutral-100 dark:active:bg-neutral-800/60 cursor-pointer"
              >
                <Captions className="w-5 h-5 text-neutral-600 dark:text-neutral-300 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{isBn ? 'সাবটাইটেল (.vtt / .srt)' : 'Subtitles (.vtt / .srt)'}</p>
                  <p className="text-xs text-neutral-500 truncate">
                    {subtitleFile ? subtitleFile.name : isBn ? 'ঐচ্ছিক' : 'Optional'}
                  </p>
                </div>
              </button>

              {/* Shorts Toggle Row */}
              <div className="flex items-center justify-between gap-4 px-4 py-3.5">
                <div className="flex items-center gap-4 min-w-0">
                  <Clapperboard className="w-5 h-5 text-rose-600 shrink-0" />
                  <p className="text-sm font-medium">{isBn ? 'শর্টস ভিডিও হিসেবে প্রকাশ' : 'Publish as Short'}</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={isShort}
                  onClick={() => setIsShort((v) => !v)}
                  className={`relative w-11 h-6 rounded-full transition-colors cursor-pointer shrink-0 ${
                    isShort ? 'bg-rose-600' : 'bg-neutral-300 dark:bg-neutral-700'
                  }`}
                >
                  <span
                    className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                      isShort ? 'translate-x-5.5' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>

              {/* Allow Download Toggle Row */}
              <div className="flex items-center justify-between gap-4 px-4 py-3.5">
                <div className="flex items-center gap-4 min-w-0">
                  <Download className="w-5 h-5 text-neutral-600 dark:text-neutral-300 shrink-0" />
                  <p className="text-sm font-medium">{isBn ? 'দর্শকদের ডাউনলোড অনুমোদন' : 'Allow downloads'}</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={allowDownload}
                  onClick={() => setAllowDownload((v) => !v)}
                  className={`relative w-11 h-6 rounded-full transition-colors cursor-pointer shrink-0 ${
                    allowDownload ? 'bg-neutral-900 dark:bg-white' : 'bg-neutral-300 dark:bg-neutral-700'
                  }`}
                >
                  <span
                    className={`block w-5 h-5 rounded-full transition-transform shadow ${
                      allowDownload
                        ? 'bg-white dark:bg-neutral-900 translate-x-5.5'
                        : 'bg-white translate-x-0.5'
                    }`}
                  />
                </button>
              </div>
            </div>

            {/* ── DESKTOP EXTRA SETTINGS (Visibility cards, Category, Tags, Subtitles, Toggles) ── */}
            <div className="hidden lg:block space-y-5 pt-1">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                    {isBn ? 'ক্যাটাগরি' : 'Category'}
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as VideoCategory)}
                    className="w-full h-11 px-3 rounded-xl bg-transparent border border-neutral-300 dark:border-neutral-700 text-sm outline-none dark:bg-[#1f1f1f]"
                  >
                    {VIDEO_CATEGORIES.map((c) => (
                      <option key={c.slug} value={c.slug}>
                        {isBn ? c.nameBn : c.nameEn}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                    {isBn ? 'ট্যাগ (কমা দিয়ে আলাদা করুন)' : 'Tags (comma separated)'}
                  </label>
                  <input
                    type="text"
                    value={tagsRaw}
                    onChange={(e) => setTagsRaw(e.target.value)}
                    placeholder={tr('tagsPlaceholder')}
                    className="w-full h-11 px-3.5 rounded-xl bg-transparent border border-neutral-300 dark:border-neutral-700 text-sm outline-none"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  {isBn ? 'দৃশ্যমানতা' : 'Visibility'}
                </label>
                <div className="grid grid-cols-3 gap-2.5">
                  {(['public', 'unlisted', 'private'] as VideoVisibility[]).map((v) => {
                    const active = visibility === v;
                    const Icon = v === 'public' ? Globe : v === 'unlisted' ? Link2 : Lock;
                    const titleTxt =
                      v === 'public'
                        ? isBn
                          ? 'পাবলিক'
                          : 'Public'
                        : v === 'unlisted'
                          ? isBn
                            ? 'আনলিস্টেড'
                            : 'Unlisted'
                          : isBn
                            ? 'প্রাইভেট'
                            : 'Private';
                    const subTxt =
                      v === 'public'
                        ? isBn
                          ? 'সবাই দেখবে'
                          : 'Everyone'
                        : v === 'unlisted'
                          ? isBn
                            ? 'লিংকসহ সবাই'
                            : 'With link'
                          : isBn
                            ? 'শুধু আপনি'
                            : 'Only you';
                    return (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setVisibility(v)}
                        className={`flex items-start gap-2.5 p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                          active
                            ? 'border-neutral-900 dark:border-white bg-neutral-100 dark:bg-neutral-800/80'
                            : 'border-neutral-200 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-800/40'
                        }`}
                      >
                        <Icon className="w-4 h-4 mt-0.5 shrink-0" />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold">{titleTxt}</p>
                          <p className="text-[11px] text-neutral-500">{subTxt}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                    {isBn ? 'শিডিউল (ঐচ্ছিক)' : 'Schedule (optional)'}
                  </label>
                  <input
                    type="datetime-local"
                    value={scheduledAt}
                    onChange={(e) => setScheduledAt(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl bg-transparent border border-neutral-300 dark:border-neutral-700 text-sm outline-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                    {isBn ? 'সাবটাইটেল' : 'Subtitles'}
                  </label>
                  <button
                    type="button"
                    onClick={() => subInputRef.current?.click()}
                    className="w-full h-11 px-3.5 rounded-xl border border-neutral-300 dark:border-neutral-700 flex items-center gap-2 text-xs font-medium hover:bg-neutral-50 dark:hover:bg-neutral-800/50 cursor-pointer truncate"
                  >
                    <Captions className="w-4 h-4 text-rose-600 shrink-0" />
                    <span className="truncate">
                      {subtitleFile ? subtitleFile.name : isBn ? 'সাবটাইটেল (.vtt / .srt) যোগ করুন' : 'Upload .vtt / .srt'}
                    </span>
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-8 pt-1">
                <label className="flex items-center gap-2.5 text-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isShort}
                    onChange={(e) => setIsShort(e.target.checked)}
                    className="w-4 h-4 accent-rose-600 rounded"
                  />
                  <Clapperboard className="w-4 h-4 text-rose-600" />
                  <span>{tr('asShortLabel')}</span>
                </label>
                <label className="flex items-center gap-2.5 text-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowDownload}
                    onChange={(e) => setAllowDownload(e.target.checked)}
                    className="w-4 h-4 accent-neutral-900 dark:accent-white rounded"
                  />
                  <span>{tr('allowDownloadLabel')}</span>
                </label>
              </div>
            </div>

            {/* Mobile Inline Live Status & Error (visible directly under rows) */}
            {(submitting || safetyCheck.state !== 'idle' || copyrightCheck.state !== 'idle' || errorMsg) && (
              <div className="lg:hidden px-4 py-4 space-y-3">
                {submitting && (
                  <div className="rounded-xl bg-neutral-100 dark:bg-[#171717] p-3.5 space-y-2">
                    <div className="flex items-center justify-between text-xs font-semibold">
                      <span className="truncate">{stage}</span>
                      <span className="font-mono tabular-nums">{progressPct}%</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-neutral-200 dark:bg-neutral-800 overflow-hidden">
                      <div
                        className="h-full bg-rose-600 transition-all duration-150"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between font-mono text-[11px] text-neutral-500 tabular-nums">
                      <span>
                        {formatBytes(loadedBytes)} / {formatBytes(totalBytes)}
                      </span>
                      {speedLabel && <span>{speedLabel}</span>}
                    </div>
                  </div>
                )}

                {(safetyCheck.state !== 'idle' || copyrightCheck.state !== 'idle') && (
                  <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 divide-y divide-neutral-200 dark:divide-neutral-800 text-xs">
                    <div className="flex items-center gap-2.5 px-3.5 py-2.5">
                      {renderCheckIcon(copyrightCheck.state)}
                      <span className="font-semibold shrink-0">{isBn ? 'কপিরাইট' : 'Copyright'}</span>
                      <span className="text-neutral-500 truncate ml-auto">{copyrightCheck.note}</span>
                    </div>
                    <div className="flex items-center gap-2.5 px-3.5 py-2.5">
                      {renderCheckIcon(safetyCheck.state)}
                      <span className="font-semibold shrink-0">{isBn ? 'নিরাপত্তা' : 'Safety'}</span>
                      <span className="text-neutral-500 truncate ml-auto">{safetyCheck.note}</span>
                    </div>
                  </div>
                )}

                {errorMsg && (
                  <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 px-3.5 py-3 text-xs font-medium leading-relaxed">
                    {errorMsg}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* ── RIGHT COLUMN (Desktop Sticky YouTube Studio Preview + Live Checks) ── */}
          <div className="hidden lg:block lg:col-span-5 lg:sticky lg:top-20 space-y-4">
            <div className="rounded-2xl overflow-hidden bg-neutral-100 dark:bg-[#171717] border border-neutral-200 dark:border-neutral-800">
              <div className="relative bg-black flex items-center justify-center max-h-[340px] min-h-[210px] overflow-hidden">
                {activeThumbUrl && isPortrait && (
                  <img
                    src={activeThumbUrl}
                    alt=""
                    aria-hidden="true"
                    className="absolute inset-0 w-full h-full object-cover blur-2xl scale-110 opacity-40"
                  />
                )}
                <video
                  src={previewUrl}
                  poster={activeThumbUrl || undefined}
                  controls
                  playsInline
                  className="relative z-10 max-h-[340px] w-full object-contain"
                />
              </div>

              <div className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[11px] text-neutral-500">{isBn ? 'ফাইলের নাম' : 'Filename'}</p>
                    <p className="text-xs font-medium truncate flex items-center gap-1.5 mt-0.5">
                      <Film className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                      <span className="truncate">{videoFile.name}</span>
                    </p>
                  </div>
                  <span className="font-mono text-[11px] text-neutral-500 tabular-nums shrink-0">
                    {formatDuration(durationSec)}
                  </span>
                </div>
                <p className="font-mono text-[11px] text-neutral-500 tabular-nums">
                  {formatBytes(videoFile.size)}
                </p>
              </div>
            </div>

            {/* YouTube Studio Checks Card */}
            <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-[#171717] overflow-hidden">
              <div className="px-4 py-3 border-b border-neutral-200 dark:border-neutral-800 flex items-center gap-2">
                {safetyCheck.state === 'block' || copyrightCheck.state === 'block' ? (
                  <ShieldAlert className="w-4 h-4 text-rose-600" />
                ) : (
                  <ShieldCheck className="w-4 h-4 text-neutral-600 dark:text-neutral-300" />
                )}
                <span className="text-xs font-bold">{isBn ? 'স্বয়ংক্রিয় যাচাই' : 'Checks'}</span>
              </div>
              <div className="divide-y divide-neutral-200 dark:divide-neutral-800 text-xs">
                <div className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {renderCheckIcon(copyrightCheck.state)}
                    <span className="font-medium">{isBn ? 'কপিরাইট যাচাই' : 'Copyright'}</span>
                  </div>
                  <span className="text-[11px] text-neutral-500 truncate max-w-[180px]">
                    {copyrightCheck.note || (isBn ? 'প্রকাশের সময় যাচাই হবে' : 'Checked on upload')}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {renderCheckIcon(safetyCheck.state)}
                    <span className="font-medium">{isBn ? 'নিরাপত্তা নীতি' : 'Safety'}</span>
                  </div>
                  <span className="text-[11px] text-neutral-500 truncate max-w-[180px]">
                    {safetyCheck.note || (isBn ? 'প্রকাশের সময় যাচাই হবে' : 'Checked on upload')}
                  </span>
                </div>
              </div>
            </div>

            {/* Live Progress Bar */}
            {submitting && (
              <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171717] p-4 space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span className="truncate">{stage}</span>
                  <span className="font-mono tabular-nums">{progressPct}%</span>
                </div>
                <div className="h-2 rounded-full bg-neutral-200 dark:bg-neutral-800 overflow-hidden">
                  <div
                    className="h-full bg-rose-600 transition-all duration-150"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <div className="flex items-center justify-between font-mono text-[11px] text-neutral-500 tabular-nums">
                  <span>
                    {formatBytes(loadedBytes)} / {formatBytes(totalBytes)}
                  </span>
                  {speedLabel && <span>{speedLabel}</span>}
                </div>
              </div>
            )}

            {errorMsg && (
              <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 px-4 py-3 text-xs font-medium leading-relaxed">
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-11 rounded-full bg-neutral-900 hover:bg-neutral-800 dark:bg-white dark:hover:bg-neutral-200 text-white dark:text-neutral-900 disabled:opacity-60 text-sm font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
              <span>
                {submitting
                  ? `${progressPct}% · ${stage || tr('loading')}`
                  : isBn
                    ? 'আপলোড করুন'
                    : 'Publish'}
              </span>
            </button>
          </div>
        </div>

        {/* ── MOBILE STICKY BOTTOM ACTION BAR (sits cleanly right above mobile BottomNav h-14) ── */}
        <div className="lg:hidden fixed bottom-14 left-0 right-0 z-30 px-4 py-3 bg-white/95 dark:bg-[#0F0F0F]/95 backdrop-blur border-t border-neutral-200 dark:border-neutral-800">
          <button
            type="submit"
            disabled={submitting}
            className="w-full h-11 rounded-full bg-neutral-900 hover:bg-neutral-800 dark:bg-white dark:hover:bg-neutral-200 text-white dark:text-neutral-900 disabled:opacity-60 text-sm font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
            <span>
              {submitting
                ? `${progressPct}% · ${isBn ? 'আপলোড হচ্ছে…' : 'Uploading…'}`
                : isBn
                  ? 'ভিডিও আপলোড করুন'
                  : 'Upload video'}
            </span>
          </button>
        </div>
      </form>
    </div>
  );
};
