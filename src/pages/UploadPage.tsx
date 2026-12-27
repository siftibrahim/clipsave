import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  AlignLeft,
  ArrowLeft,
  CalendarClock,
  Captions,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clapperboard,
  Download,
  Globe,
  Hash,
  ImagePlus,
  LayoutGrid,
  Layers,
  Link2,
  Loader2,
  Lock,
  MapPin,
  Music2,
  Pencil,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Type,
  Upload,
  UserCircle2,
  Users,
  Volume2,
  VolumeX,
  X,
  XCircle,
} from 'lucide-react';
import { collection, doc, getDocs, increment, limit, query, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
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
import {
  VIDEO_FILTER_PRESETS,
  applyFilterToBlob,
  getVideoFilterClass,
  type VideoFilterId,
} from '../lib/videoFilters';
import type { VideoCategory, VideoMimeType, VideoVisibility } from '../types/media';

interface UploadPageProps {
  defaultShort?: boolean;
  onNavigate: (to: string) => void;
  onUploaded: (videoId: string, isShort?: boolean) => void;
}

type CheckState = 'idle' | 'checking' | 'pass' | 'warn' | 'block';
type UploadStep = 'select' | 'editor' | 'details';
type EditorTool = 'none' | 'filters' | 'text';

const MAX_TITLE_LEN = 100;
const MAX_DESC_LEN = 3000;

export const UploadPage: React.FC<UploadPageProps> = ({ defaultShort = false, onNavigate, onUploaded }) => {
  const { lang, tr, user, isAdmin, phoneVerified, myChannel, openAuthModal, refreshVideos, pushNotification, notify } = useApp();
  const isBn = lang === 'bn';

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const thumbInputRef = useRef<HTMLInputElement | null>(null);
  const subInputRef = useRef<HTMLInputElement | null>(null);
  const editorVideoRef = useRef<HTMLVideoElement | null>(null);

  const previewUrlRef = useRef('');
  const frameUrlsRef = useRef<string[]>([]);
  const customThumbUrlRef = useRef('');

  // Background pre-computed copyright fingerprint (started immediately on file selection)
  const sha256PromiseRef = useRef<Promise<string> | null>(null);
  const frameHashesPromiseRef = useRef<Promise<string[]> | null>(null);
  const publishingLockRef = useRef(false);

  const [step, setStep] = useState<UploadStep>('select');
  const [dragActive, setDragActive] = useState(false);

  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [durationSec, setDurationSec] = useState(0);
  const [videoWidth, setVideoWidth] = useState(9);
  const [videoHeight, setVideoHeight] = useState(16);
  const [capturing, setCapturing] = useState(false);
  const [frameOptions, setFrameOptions] = useState<{ blob: Blob; previewUrl: string }[]>([]);
  const [selectedFrameIdx, setSelectedFrameIdx] = useState(0);
  const [customThumb, setCustomThumb] = useState<{ blob: Blob; previewUrl: string; name: string } | null>(null);
  const [subtitleFile, setSubtitleFile] = useState<File | null>(null);

  // Step 1: Fullscreen YouTube Editor & Filters state
  const [muted, setMuted] = useState(false);
  const [toolRailOpen, setToolRailOpen] = useState(true);
  const [activeTool, setActiveTool] = useState<EditorTool>('filters');
  const [filterPreset, setFilterPreset] = useState<VideoFilterId>('normal');
  const [overlayText, setOverlayText] = useState('');

  // Step 2: YouTube "Add details" expandable rows
  const [showThumbPicker, setShowThumbPicker] = useState(true);
  const [showVisibilitySheet, setShowVisibilitySheet] = useState(false);
  const [showAudienceSheet, setShowAudienceSheet] = useState(false);
  const [showDescField, setShowDescField] = useState(false);
  const [showLocationField, setShowLocationField] = useState(false);
  const [showMoreOptions, setShowMoreOptions] = useState(false);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [location, setLocation] = useState('');
  const [madeForKids, setMadeForKids] = useState(false);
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

  const isPortrait = videoHeight >= videoWidth;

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
    setFrameOptions([]);
    setSelectedFrameIdx(0);
    setCustomThumb(null);
    setSubtitleFile(null);
    setFilterPreset('normal');
    setOverlayText('');
    setSafetyCheck({ state: 'idle', note: '' });
    setCopyrightCheck({ state: 'idle', note: '' });
    setErrorMsg(null);
    setProgressPct(0);
    setLoadedBytes(0);
    setTotalBytes(0);
    setSpeedBps(0);
    setShowThumbPicker(false);
    setStep('select');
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
    setFilterPreset('normal');
    setOverlayText('');
    setActiveTool('filters');
    setToolRailOpen(true);
    setShowThumbPicker(false);
    setStep('editor');

    if (!title) {
      setTitle(file.name.replace(/\.[^.]+$/, '').replace(/[_\-]+/g, ' ').slice(0, MAX_TITLE_LEN));
    }

    // Start SHA-256 hashing immediately in background while user edits/filters!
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
      frameHashesPromiseRef.current = Promise.all(
        meta.frames.slice(0, 4).map((f) => computeImageDHash(f.blob))
      )
        .then((arr) => arr.filter(Boolean))
        .catch(() => []);
    } finally {
      setCapturing(false);
    }
  };

  const publishVideo = async (overrideVisibility?: VideoVisibility) => {
    if (!user || !videoFile || submitting || publishingLockRef.current) return;
    if (!isAdmin && !user.emailVerified) {
      setErrorMsg(tr('verifyEmailBanner'));
      return;
    }
    if (!isAdmin && !phoneVerified) {
      setErrorMsg(tr('creatorVerifyDesc'));
      return;
    }
    const cleanTitle = title.trim() || videoFile.name.replace(/\.[^.]+$/, '').slice(0, MAX_TITLE_LEN);
    if (!cleanTitle) {
      setErrorMsg(isBn ? 'ভিডিওর শিরোনাম লিখুন।' : 'Please enter a video title.');
      return;
    }

    const finalVisibility: VideoVisibility = overrideVisibility || visibility;

    publishingLockRef.current = true;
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

      const baseThumb = customThumb
        ? { blob: customThumb.blob, name: customThumb.name }
        : frameOptions[selectedFrameIdx]
          ? { blob: frameOptions[selectedFrameIdx].blob, name: 'thumb.jpg' }
          : null;

      // Bake chosen filter directly into the thumbnail JPEG so feeds match the edited video!
      const chosenThumbPromise = baseThumb
        ? applyFilterToBlob(baseThumb.blob, filterPreset).then((blob) => ({
            blob,
            name: baseThumb.name,
          }))
        : Promise.resolve(null);

      // Prepare ultra-compact 320px JPEG frames (max 2) for fast safety screening
      const sampleFramesPromise = Promise.all(
        frameOptions.slice(0, 2).map((f) => blobToCompactJpegDataUrl(f.blob, 320))
      ).then((arr) => arr.filter(Boolean));

      // Task 1: Video upload (starts immediately so progress moves right away!)
      const videoUploadTask = uploadMediaFile(videoFile, 'video', videoFile.name, (p) => {
        setProgressPct(p.percent);
        setLoadedBytes(p.loaded);
        setTotalBytes(p.total);
        setSpeedBps(p.speedBps);
      }).then((res) => {
        uploadedVideoId = res.fileId;
        return res;
      });

      // Task 2: Filtered thumbnail upload in parallel
      const thumbUploadTask = chosenThumbPromise.then((thumb) => {
        if (!thumb) return null;
        return uploadMediaFile(thumb.blob, 'thumbnail', thumb.name).then((res) => {
          uploadedThumbId = res.fileId;
          return res;
        });
      });

      // Task 3: Subtitle upload in parallel
      const subUploadTask = subtitleFile
        ? uploadMediaFile(subtitleFile, 'subtitle', subtitleFile.name).then((res) => {
            uploadedSubId = res.fileId;
            return res;
          })
        : Promise.resolve(null);

      // Task 4: Automated Safety scan in parallel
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

      // Task 5: Cross-channel Copyright check in parallel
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

      setStage(tr('savingDetails'));
      const videoId = makeSafeDocId('vid');

      // Save copyright fingerprint + extended metadata (filterPreset, overlayText, location, madeForKids, safety verdict) on our server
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
          filterPreset,
          overlayText: overlayText.trim().slice(0, 100),
          location: location.trim().slice(0, 100),
          madeForKids,
          ageRestricted: Boolean(safetyRes.ageRestricted),
          contentWarning: safetyRes.warningLabel || '',
          safetyVerdict: safetyRes.verdict,
          safetyScore: safetyRes.riskScore,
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

      // IMPORTANT: Write ONLY fields strictly allowlisted in the live deployed firestore.rules so uploads NEVER fail with "Missing or insufficient permissions."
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
        visibility: finalVisibility,
        allowDownload,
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
        visibility: finalVisibility,
        allowDownload,
        views: 0,
        likesCount: 0,
        commentsCount: 0,
        softDeleted: false,
        publishAction: scheduledAt
          ? 'scheduled'
          : finalVisibility === 'public'
            ? 'published'
            : 'uploaded',
      });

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

      if (finalVisibility === 'public' && !scheduledAt) {
        void getDocs(query(collection(db, 'channels', user.uid, 'subscribers'), limit(50)))
          .then((subSnap) => {
            const link = isShort ? `/shorts?id=${videoId}` : `/watch/${videoId}`;
            const notifTitle = `${channelName} uploaded: ${cleanTitle}`.slice(0, 140);
            subSnap.docs.forEach((d) => {
              const subUid = String(d.data().subUid || d.id);
              if (subUid && subUid !== user.uid) {
                void pushNotification(subUid, {
                  type: 'upload',
                  title: notifTitle,
                  link,
                });
              }
            });
          })
          .catch(() => {});
      }

      await refreshVideos();
      notify(
        overrideVisibility === 'private'
          ? isBn
            ? 'ড্রাফট হিসেবে সেভ হয়েছে!'
            : 'Saved as draft!'
          : tr('uploadSuccess'),
        'success'
      );
      onUploaded(videoId, isShort);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      publishingLockRef.current = false;
      setSubmitting(false);
      setStage('');
    }
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    await publishVideo();
  };

  const activeThumbUrl = customThumb?.previewUrl || frameOptions[selectedFrameIdx]?.previewUrl || '';
  const activeFilterClass = getVideoFilterClass(filterPreset);
  const channelAvatar = myChannel?.avatarUrl || user?.photoURL || '';
  const channelNameDisplay = myChannel?.name || user?.displayName || (isBn ? 'আপনার চ্যানেল' : 'Your Channel');
  const channelHandleDisplay = myChannel?.handle ? `@${myChannel.handle}` : '';

  const activeVisibilityMeta =
    visibility === 'public'
      ? { icon: Globe, label: isBn ? 'পাবলিক' : 'Public' }
      : visibility === 'unlisted'
        ? { icon: Link2, label: isBn ? 'আনলিস্টেড' : 'Unlisted' }
        : { icon: Lock, label: isBn ? 'প্রাইভেট' : 'Private' };
  const VisibilityIcon = activeVisibilityMeta.icon;

  const renderCheckIcon = (state: CheckState) => {
    if (state === 'checking') return <Loader2 className="w-4 h-4 animate-spin text-sky-500 shrink-0" />;
    if (state === 'pass') return <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />;
    if (state === 'warn') return <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />;
    if (state === 'block') return <XCircle className="w-4 h-4 text-rose-500 shrink-0" />;
    return <Check className="w-4 h-4 text-neutral-400 shrink-0" />;
  };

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
          if (!f) return;
          if (!['image/jpeg', 'image/png', 'image/webp'].includes(f.type)) {
            notify(isBn ? 'শুধুমাত্র JPG, PNG অথবা WebP ছবি আপলোড করুন।' : 'Please upload a JPG, PNG, or WebP image.', 'error');
            return;
          }
          if (f.size > 8 * 1024 * 1024) {
            notify(isBn ? 'থাম্বনেইল ছবির সাইজ ৮ MB এর কম হতে হবে।' : 'Thumbnail image must be 8 MB or smaller.', 'error');
            return;
          }
          if (customThumbUrlRef.current) URL.revokeObjectURL(customThumbUrlRef.current);
          const url = URL.createObjectURL(f);
          customThumbUrlRef.current = url;
          setCustomThumb({ blob: f, previewUrl: url, name: f.name });
          setShowThumbPicker(true);
          notify(isBn ? 'কাস্টম থাম্বনেইল সিলেক্ট হয়েছে।' : 'Custom thumbnail selected.', 'success');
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
          if (f) {
            setSubtitleFile(f);
            notify(isBn ? `সাবটাইটেল যুক্ত হয়েছে: ${f.name}` : `Subtitle attached: ${f.name}`, 'success');
          }
        }}
      />
    </>
  );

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

  if (!isAdmin && !myChannel) {
    return (
      <div className="max-w-lg mx-auto px-4 pt-12 pb-24">
        <div className="rounded-3xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171717] p-7 text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 flex items-center justify-center">
            <UserCircle2 className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold text-neutral-900 dark:text-white">
            {isBn ? 'ভিডিও আপলোডের আগে চ্যানেল খুলুন' : 'Create an approved channel first'}
          </h1>
          <p className="text-sm text-neutral-600 dark:text-neutral-300 leading-relaxed">
            {isBn
              ? 'আপনি বর্তমানে দর্শক হিসেবে লগইন আছেন। ভিডিও আপলোড করতে জিমেইল ও মোবাইল নাম্বার (OTP) ভেরিফাই করে প্রয়োজনীয় ডকুমেন্ট জমা দিয়ে চ্যানেল অনুমোদন নিন।'
              : 'You are currently signed in as a viewer. To upload videos, verify your Gmail and mobile number via OTP, submit your identity documents, and get your channel approved.'}
          </p>
          <button
            type="button"
            onClick={() => onNavigate(`/channel/${encodeURIComponent(user.uid)}`)}
            className="inline-flex items-center justify-center h-11 px-6 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold cursor-pointer"
          >
            {isBn ? 'চ্যানেল আবেদনের পেজে যান' : 'Go to Channel Verification'}
          </button>
        </div>
      </div>
    );
  }

  // ── STEP 0: SELECT VIDEO FILE ───────────────────────────────────────────
  if (!videoFile || step === 'select') {
    return (
      <div className="max-w-4xl mx-auto px-4 pt-6 sm:pt-12 pb-24">
        {sharedInputs}
        {!isAdmin && (
          <div className="mb-4">
            <VerificationGate />
          </div>
        )}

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
              {isBn ? 'ভিডিও / শর্ট আপলোড করুন' : 'Upload video or Short'}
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
              {isBn ? 'আপলোড করতে ভিডিও ফাইল নির্বাচন করুন' : 'Drag and drop video files to upload'}
            </h2>
            <p className="mt-1.5 text-xs sm:text-sm text-neutral-500 dark:text-neutral-400 max-w-md">
              {isBn
                ? 'প্রথমেই ফিল্টার ও টেক্সট এডিট করে পরে বিস্তারিত যোগ করে আপলোড করতে পারবেন।'
                : 'Add filters & captions in our quick editor, then publish.'}
            </p>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="mt-6 h-10 px-6 rounded-full bg-neutral-900 hover:bg-neutral-800 dark:bg-white dark:hover:bg-neutral-200 text-white dark:text-neutral-900 text-sm font-semibold cursor-pointer transition-colors"
            >
              {isBn ? 'ফাইল নির্বাচন করুন' : 'Select files'}
            </button>

            {errorMsg && <p className="mt-4 text-sm font-medium text-rose-600 max-w-md">{errorMsg}</p>}
          </div>
        </div>
      </div>
    );
  }

  // ── STEP 1: FULLSCREEN YOUTUBE-STYLE VIDEO EDITOR & FILTERS ─────────────
  if (step === 'editor') {
    const activeFilterName = VIDEO_FILTER_PRESETS.find((f) => f.id === filterPreset);
    return (
      <div className="fixed inset-0 z-50 bg-black text-white flex flex-col">
        {sharedInputs}

        {/* Fullscreen Video Preview Area */}
        <div className="relative flex-1 min-h-0 flex items-center justify-center overflow-hidden bg-black">
          <video
            ref={editorVideoRef}
            src={previewUrl}
            autoPlay
            loop
            playsInline
            muted={muted}
            onClick={() => {
              const v = editorVideoRef.current;
              if (!v) return;
              if (v.paused) void v.play().catch(() => {});
              else v.pause();
            }}
            className={`w-full h-full object-contain ${activeFilterClass}`}
          />

          {/* Live Overlay Text */}
          {overlayText.trim() && (
            <div className="pointer-events-none absolute top-20 inset-x-6 flex justify-center z-10">
              <span className="px-3.5 py-1.5 rounded-xl bg-black/55 backdrop-blur-sm text-white text-base sm:text-xl font-bold drop-shadow text-center max-w-[85%]">
                {overlayText}
              </span>
            </div>
          )}

          {/* Top Floating Controls — exact match to YouTube Shorts editor screenshot */}
          <div className="absolute top-3 inset-x-3 z-20 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={resetFileSelection}
              className="w-10 h-10 rounded-full bg-black/50 backdrop-blur-md hover:bg-black/70 flex items-center justify-center cursor-pointer"
              aria-label={isBn ? 'ফিরে যান' : 'Back'}
            >
              <ArrowLeft className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              className="h-10 px-4 rounded-full bg-black/50 backdrop-blur-md hover:bg-black/70 flex items-center gap-2 text-xs font-semibold cursor-pointer"
            >
              <Music2 className="w-4 h-4" />
              <span>
                {muted
                  ? isBn
                    ? 'সাউন্ড বন্ধ'
                    : 'Sound muted'
                  : isBn
                    ? 'আসল সাউন্ড'
                    : 'Original sound'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              className="w-10 h-10 rounded-full bg-black/50 backdrop-blur-md hover:bg-black/70 flex items-center justify-center cursor-pointer"
              aria-label={muted ? 'Unmute' : 'Mute'}
            >
              {muted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
            </button>
          </div>

          {/* Right Vertical Floating Tool Rail — exact match to YouTube screenshot */}
          <div className="absolute right-3 top-1/2 -translate-y-1/2 z-20 flex flex-col items-center gap-1 p-1.5 rounded-full bg-black/50 backdrop-blur-md">
            <button
              type="button"
              onClick={() => setActiveTool((t) => (t === 'text' ? 'none' : 'text'))}
              className={`w-10 h-10 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                activeTool === 'text' ? 'bg-white text-black' : 'hover:bg-white/15 text-white'
              }`}
              title={isBn ? 'টেক্সট যোগ করুন' : 'Add text'}
            >
              <Type className="w-5 h-5" />
            </button>

            {toolRailOpen && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setFilterPreset((prev) => (prev === 'vivid' ? 'dramatic' : 'vivid'));
                    setActiveTool('filters');
                  }}
                  className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-white/15 text-white cursor-pointer"
                  title={isBn ? 'ইফেক্টস' : 'Effects'}
                >
                  <Sparkles className="w-5 h-5" />
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTool((t) => (t === 'filters' ? 'none' : 'filters'))}
                  className={`w-10 h-10 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                    activeTool === 'filters' ? 'bg-white text-black' : 'hover:bg-white/15 text-white'
                  }`}
                  title={isBn ? 'ফিল্টার' : 'Filters'}
                >
                  <Layers className="w-5 h-5" />
                </button>

                <button
                  type="button"
                  onClick={() => subInputRef.current?.click()}
                  className={`w-10 h-10 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                    subtitleFile ? 'bg-emerald-500/80 text-white' : 'hover:bg-white/15 text-white'
                  }`}
                  title={isBn ? 'সাবটাইটেল' : 'Captions'}
                >
                  <Captions className="w-5 h-5" />
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => setToolRailOpen((o) => !o)}
              className="w-10 h-8 rounded-full flex items-center justify-center hover:bg-white/15 text-white/90 cursor-pointer"
              aria-label="Toggle tools"
            >
              {toolRailOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
          </div>

          {/* Active Tool Panel floating at bottom of video */}
          {activeTool === 'filters' && (
            <div className="absolute bottom-3 inset-x-0 z-20 px-3">
              <div className="flex items-center justify-between px-1 mb-1.5">
                <span className="text-[11px] font-semibold text-white/90 drop-shadow">
                  {isBn ? 'ফিল্টার' : 'Filters'}:{' '}
                  <span className="text-white">
                    {activeFilterName ? (isBn ? activeFilterName.labelBn : activeFilterName.labelEn) : 'Normal'}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => setActiveTool('none')}
                  className="text-white/80 hover:text-white cursor-pointer"
                  aria-label="Close filters"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
                {VIDEO_FILTER_PRESETS.map((preset) => {
                  const active = filterPreset === preset.id;
                  const sampleThumb = activeThumbUrl || previewUrl;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setFilterPreset(preset.id)}
                      className="shrink-0 flex flex-col items-center gap-1 cursor-pointer"
                    >
                      <div
                        className={`w-14 h-16 rounded-xl overflow-hidden bg-neutral-900 border-2 transition-all ${
                          active ? 'border-white scale-105' : 'border-transparent opacity-80'
                        }`}
                      >
                        {activeThumbUrl ? (
                          <img
                            src={sampleThumb}
                            alt={preset.labelEn}
                            className={`w-full h-full object-cover ${preset.className}`}
                          />
                        ) : (
                          <div className={`w-full h-full bg-gradient-to-br from-rose-500 via-amber-400 to-sky-500 ${preset.className}`} />
                        )}
                      </div>
                      <span
                        className={`text-[10px] font-semibold drop-shadow ${
                          active ? 'text-white' : 'text-white/75'
                        }`}
                      >
                        {isBn ? preset.labelBn : preset.labelEn}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {activeTool === 'text' && (
            <div className="absolute bottom-3 inset-x-3 z-20 flex items-center gap-2 bg-black/75 backdrop-blur-md p-2 rounded-2xl border border-white/15">
              <input
                type="text"
                maxLength={100}
                value={overlayText}
                onChange={(e) => setOverlayText(e.target.value)}
                placeholder={isBn ? 'ভিডিওর উপর টেক্সট লিখুন…' : 'Type text overlay…'}
                className="flex-1 bg-transparent px-2 text-sm text-white placeholder:text-white/50 outline-none"
              />
              {overlayText && (
                <button
                  type="button"
                  onClick={() => setOverlayText('')}
                  className="w-8 h-8 rounded-full hover:bg-white/15 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setActiveTool('none')}
                className="h-8 px-3 rounded-full bg-white text-black text-xs font-bold cursor-pointer"
              >
                {isBn ? 'ঠিক আছে' : 'Done'}
              </button>
            </div>
          )}
        </div>

        {/* Bottom Action Bar — exact match to YouTube Shorts editor screenshot */}
        <div className="bg-black px-3 sm:px-6 py-3 pb-safe flex items-center gap-2.5 border-t border-white/10">
          <button
            type="button"
            onClick={() => setActiveTool((t) => (t === 'filters' ? 'none' : 'filters'))}
            className="w-11 h-11 rounded-full bg-[#272727] hover:bg-[#383838] text-white flex items-center justify-center cursor-pointer shrink-0"
            aria-label={isBn ? 'ফিল্টার' : 'Filters'}
          >
            <Sparkles className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex-1 h-11 rounded-full bg-[#272727] hover:bg-[#383838] text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
          >
            <Pencil className="w-4 h-4" />
            <span>{isBn ? 'ভিডিও পরিবর্তন' : 'Edit'}</span>
          </button>

          <button
            type="button"
            onClick={() => setStep('details')}
            className="flex-1 h-11 rounded-full bg-white hover:bg-neutral-200 text-black text-sm font-bold flex items-center justify-center cursor-pointer"
          >
            {isBn ? 'পরবর্তী' : 'Next'}
          </button>
        </div>
      </div>
    );
  }

  // ── STEP 2: EXACT YOUTUBE "ADD DETAILS" SCREEN (Screenshots 4 & 2) ──────
  const speedLabel = speedBps > 0 ? `${formatBytes(speedBps)}/s` : '';

  return (
    <div className="max-w-3xl mx-auto pb-32 lg:pb-12">
      {sharedInputs}

      {!isAdmin && (
        <div className="px-3 pt-3">
          <VerificationGate />
        </div>
      )}

      <form
        onSubmit={handlePublish}
        className="sm:mt-4 sm:rounded-2xl sm:border sm:border-neutral-200 sm:dark:border-neutral-800 bg-white dark:bg-[#0F0F0F] overflow-visible sm:overflow-hidden"
      >
        {/* Top Bar — matches Screenshot 4 */}
        <div className="sticky top-14 z-30 flex items-center justify-between gap-3 px-3 sm:px-5 h-13 bg-white/95 dark:bg-[#0F0F0F]/95 backdrop-blur border-b border-neutral-100 dark:border-neutral-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              disabled={submitting}
              onClick={() => setStep('editor')}
              className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer disabled:opacity-40 shrink-0"
              aria-label={isBn ? 'ফিল্টার এডিটরে ফিরুন' : 'Back to editor'}
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h1 className="text-[17px] font-bold truncate">
              {isBn ? 'বিস্তারিত যোগ করুন' : 'Add details'}
            </h1>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={() => setStep('editor')}
            className="text-xs font-semibold text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-white cursor-pointer shrink-0 inline-flex items-center gap-1"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>{isBn ? 'ফিল্টার' : 'Filter'}</span>
          </button>
        </div>

        {/* Exact YouTube Top Row: Compact Thumbnail LEFT (with pencil + duration) + Caption/Title RIGHT */}
        <div className="px-4 py-4 flex items-start gap-3.5 border-b border-neutral-100 dark:border-neutral-800/80">
          <button
            type="button"
            onClick={() => setShowThumbPicker((v) => !v)}
            className={`relative shrink-0 rounded-xl overflow-hidden bg-neutral-900 cursor-pointer group ${
              isPortrait ? 'w-24 h-32' : 'w-32 h-22'
            }`}
            aria-label={isBn ? 'থাম্বনেইল পরিবর্তন করুন' : 'Edit thumbnail'}
          >
            {activeThumbUrl ? (
              <img
                src={activeThumbUrl}
                alt="Video thumbnail"
                className={`w-full h-full object-contain bg-black ${activeFilterClass}`}
              />
            ) : (
              <video
                src={previewUrl}
                muted
                playsInline
                className={`w-full h-full object-contain bg-black ${activeFilterClass}`}
              />
            )}
            <span className="absolute top-1.5 left-1.5 w-7 h-7 rounded-full bg-black/65 backdrop-blur-sm text-white flex items-center justify-center">
              <Pencil className="w-3.5 h-3.5" />
            </span>
            {durationSec > 0 && (
              <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/80 text-white font-mono text-[10px] font-semibold tabular-nums">
                {formatDuration(durationSec)}
              </span>
            )}
          </button>

          <div className="flex-1 min-w-0 flex flex-col justify-between self-stretch">
            <textarea
              rows={3}
              required
              maxLength={MAX_TITLE_LEN}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                isShort
                  ? isBn
                    ? 'আপনার শর্টসের শিরোনাম লিখুন…'
                    : 'Caption your Short'
                  : isBn
                    ? 'ভিডিওর শিরোনাম লিখুন…'
                    : 'Create a title'
              }
              className="w-full bg-transparent text-[15px] leading-snug font-medium text-neutral-900 dark:text-white placeholder:text-neutral-400 outline-none resize-none"
            />
            <div className="flex items-center justify-between text-[11px] text-neutral-400 pt-1">
              <span>{formatBytes(videoFile.size)}</span>
              <span className="font-mono tabular-nums">
                {title.length}/{MAX_TITLE_LEN}
              </span>
            </div>
          </div>
        </div>

        {/* Always-Visible Thumbnail Picker & Custom Upload Strip */}
        {(showThumbPicker || capturing) && (
          <div className="px-4 py-3 bg-neutral-50 dark:bg-[#171717] border-b border-neutral-100 dark:border-neutral-800 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <span className="text-xs font-semibold text-neutral-800 dark:text-neutral-200 block">
                  {isBn ? 'ভিডিও থাম্বনেইল' : 'Video thumbnail'}
                </span>
                <span className="text-[11px] text-neutral-500">
                  {isBn ? 'নিজের ছবি আপলোড করুন অথবা একটি ফ্রেম বেছে নিন (JPG/PNG/WebP, সর্বোচ্চ ৮ MB)' : 'Upload a custom image or pick a frame (JPG/PNG/WebP, max 8 MB)'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => thumbInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer shrink-0"
              >
                <ImagePlus className="w-3.5 h-3.5" />
                <span>{customThumb ? (isBn ? 'থাম্বনেইল পরিবর্তন করুন' : 'Change thumbnail') : (isBn ? 'থাম্বনেইল আপলোড করুন' : 'Upload thumbnail')}</span>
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
                      isPortrait ? 'w-16 h-22' : 'w-26 h-16'
                    }`}
                  >
                    <img
                      src={customThumb.previewUrl}
                      alt="Custom"
                      className={`w-full h-full object-cover ${activeFilterClass}`}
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
                      className={`relative shrink-0 rounded-lg overflow-hidden bg-neutral-900 cursor-pointer ${
                        isPortrait ? 'w-16 h-22' : 'w-26 h-16'
                      } ${selected ? 'ring-2 ring-rose-600 opacity-100' : 'opacity-70'}`}
                    >
                      <img
                        src={f.previewUrl}
                        alt={`Frame ${idx + 1}`}
                        className={`w-full h-full object-cover ${activeFilterClass}`}
                      />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Channel Identity Row — exact Screenshot 4 */}
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-neutral-100 dark:border-neutral-800/80">
          {channelAvatar ? (
            <img
              src={channelAvatar}
              alt={channelNameDisplay}
              className="w-10 h-10 rounded-full object-cover shrink-0 bg-neutral-200 dark:bg-neutral-800"
            />
          ) : (
            <div className="w-10 h-10 rounded-full bg-rose-600 text-white flex items-center justify-center text-sm font-bold shrink-0">
              {channelNameDisplay.charAt(0).toUpperCase()}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold truncate">{channelNameDisplay}</p>
            {channelHandleDisplay && (
              <p className="text-xs text-neutral-500 truncate">{channelHandleDisplay}</p>
            )}
          </div>
        </div>

        {/* Exact YouTube Rows (Screenshots 4 & 2) */}
        <div className="divide-y divide-neutral-100 dark:divide-neutral-800/70">
          {/* 1. Visibility */}
          <div>
            <button
              type="button"
              onClick={() => setShowVisibilitySheet((v) => !v)}
              className="w-full flex items-center gap-4 px-4 py-3.5 text-left active:bg-neutral-100 dark:active:bg-neutral-800/60 cursor-pointer"
            >
              <VisibilityIcon className="w-5 h-5 text-neutral-700 dark:text-neutral-200 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-xs text-neutral-500">{isBn ? 'দৃশ্যমানতা' : 'Visibility'}</p>
                <p className="text-sm font-medium">{activeVisibilityMeta.label}</p>
              </div>
              <ChevronRight
                className={`w-4 h-4 text-neutral-400 transition-transform ${
                  showVisibilitySheet ? 'rotate-90' : ''
                }`}
              />
            </button>
            {showVisibilitySheet && (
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
                        setShowVisibilitySheet(false);
                      }}
                      className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm cursor-pointer ${
                        active
                          ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 font-semibold'
                          : 'bg-neutral-100 dark:bg-neutral-900'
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

          {/* 2. Select Audience */}
          <div>
            <button
              type="button"
              onClick={() => setShowAudienceSheet((v) => !v)}
              className="w-full flex items-center gap-4 px-4 py-3.5 text-left active:bg-neutral-100 dark:active:bg-neutral-800/60 cursor-pointer"
            >
              <Users className="w-5 h-5 text-neutral-700 dark:text-neutral-200 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{isBn ? 'দর্শক নির্বাচন করুন' : 'Select audience'}</p>
                <p className="text-xs text-neutral-500">
                  {madeForKids
                    ? isBn
                      ? 'হ্যাঁ, এটি বাচ্চাদের জন্য তৈরি'
                      : 'Yes, made for kids'
                    : isBn
                      ? 'না, এটি বাচ্চাদের জন্য নয়'
                      : 'No, not made for kids'}
                </p>
              </div>
              <ChevronRight
                className={`w-4 h-4 text-neutral-400 transition-transform ${
                  showAudienceSheet ? 'rotate-90' : ''
                }`}
              />
            </button>
            {showAudienceSheet && (
              <div className="px-4 pb-3.5 pl-13 space-y-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setMadeForKids(false);
                    setShowAudienceSheet(false);
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-medium cursor-pointer ${
                    !madeForKids
                      ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900'
                      : 'bg-neutral-100 dark:bg-neutral-900'
                  }`}
                >
                  <span>{isBn ? 'না, এটি বাচ্চাদের জন্য তৈরি নয়' : "No, it's not made for kids"}</span>
                  {!madeForKids && <Check className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMadeForKids(true);
                    setShowAudienceSheet(false);
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-medium cursor-pointer ${
                    madeForKids
                      ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900'
                      : 'bg-neutral-100 dark:bg-neutral-900'
                  }`}
                >
                  <span>{isBn ? 'হ্যাঁ, এটি বাচ্চাদের জন্য তৈরি' : "Yes, it's made for kids"}</span>
                  {madeForKids && <Check className="w-4 h-4" />}
                </button>
              </div>
            )}
          </div>

          {/* 3. Add description */}
          <div>
            <button
              type="button"
              onClick={() => setShowDescField((v) => !v)}
              className="w-full flex items-center gap-4 px-4 py-3.5 text-left active:bg-neutral-100 dark:active:bg-neutral-800/60 cursor-pointer"
            >
              <AlignLeft className="w-5 h-5 text-neutral-700 dark:text-neutral-200 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{isBn ? 'বিবরণ যোগ করুন' : 'Add description'}</p>
                {description.trim() && (
                  <p className="text-xs text-neutral-500 truncate mt-0.5">{description}</p>
                )}
              </div>
              <ChevronRight
                className={`w-4 h-4 text-neutral-400 transition-transform ${
                  showDescField ? 'rotate-90' : ''
                }`}
              />
            </button>
            {showDescField && (
              <div className="px-4 pb-3.5 pl-13">
                <textarea
                  rows={3}
                  maxLength={MAX_DESC_LEN}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={isBn ? 'দর্শকদের ভিডিও সম্পর্কে লিখুন…' : 'Tell viewers about your video…'}
                  className="w-full p-3 rounded-xl bg-neutral-100 dark:bg-neutral-900 text-sm outline-none resize-y"
                />
              </div>
            )}
          </div>

          {/* 4. Location */}
          <div>
            <button
              type="button"
              onClick={() => setShowLocationField((v) => !v)}
              className="w-full flex items-center gap-4 px-4 py-3.5 text-left active:bg-neutral-100 dark:active:bg-neutral-800/60 cursor-pointer"
            >
              <MapPin className="w-5 h-5 text-neutral-700 dark:text-neutral-200 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{isBn ? 'লোকেশন' : 'Location'}</p>
                {location.trim() && <p className="text-xs text-neutral-500 truncate">{location}</p>}
              </div>
              <ChevronRight
                className={`w-4 h-4 text-neutral-400 transition-transform ${
                  showLocationField ? 'rotate-90' : ''
                }`}
              />
            </button>
            {showLocationField && (
              <div className="px-4 pb-3.5 pl-13">
                <input
                  type="text"
                  maxLength={100}
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder={isBn ? 'যেমন: ঢাকা, বাংলাদেশ' : 'e.g. Dhaka, Bangladesh'}
                  className="w-full h-10 px-3 rounded-xl bg-neutral-100 dark:bg-neutral-900 text-sm outline-none"
                />
              </div>
            )}
          </div>

          {/* 5. Category */}
          <div className="flex items-center gap-4 px-4 py-3.5">
            <LayoutGrid className="w-5 h-5 text-neutral-700 dark:text-neutral-200 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="text-xs text-neutral-500">{isBn ? 'ক্যাটাগরি' : 'Category'}</p>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as VideoCategory)}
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

          {/* Expandable "Show more / Show less" Options (exact Screenshot 2!) */}
          {showMoreOptions && (
            <>
              <div className="flex items-center gap-4 px-4 py-3.5">
                <Hash className="w-5 h-5 text-neutral-700 dark:text-neutral-200 shrink-0" />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-xs text-neutral-500">{isBn ? 'ট্যাগ (কমা দিয়ে আলাদা করুন)' : 'Tags'}</p>
                  <input
                    type="text"
                    value={tagsRaw}
                    onChange={(e) => setTagsRaw(e.target.value)}
                    placeholder={isBn ? 'যেমন: বিনোদন, নাটক, বাংলা' : 'e.g. viral, music, bangla'}
                    className="w-full bg-transparent text-sm outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center gap-4 px-4 py-3.5">
                <CalendarClock className="w-5 h-5 text-neutral-700 dark:text-neutral-200 shrink-0" />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-xs text-neutral-500">{isBn ? 'শিডিউল (ঐচ্ছিক)' : 'Schedule (optional)'}</p>
                  <input
                    type="datetime-local"
                    value={scheduledAt}
                    onChange={(e) => setScheduledAt(e.target.value)}
                    className="w-full bg-transparent text-sm outline-none"
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={() => subInputRef.current?.click()}
                className="w-full flex items-center gap-4 px-4 py-3.5 text-left active:bg-neutral-100 dark:active:bg-neutral-800/60 cursor-pointer"
              >
                <Captions className="w-5 h-5 text-neutral-700 dark:text-neutral-200 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{isBn ? 'সাবটাইটেল (.vtt / .srt)' : 'Subtitles (.vtt / .srt)'}</p>
                  <p className="text-xs text-neutral-500 truncate">
                    {subtitleFile ? subtitleFile.name : isBn ? 'ঐচ্ছিক' : 'Optional'}
                  </p>
                </div>
              </button>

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

              <div className="flex items-center justify-between gap-4 px-4 py-3.5">
                <div className="flex items-center gap-4 min-w-0">
                  <Download className="w-5 h-5 text-neutral-700 dark:text-neutral-200 shrink-0" />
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
                    className={`block w-5 h-5 rounded-full shadow transition-transform ${
                      allowDownload
                        ? 'bg-white dark:bg-neutral-900 translate-x-5.5'
                        : 'bg-white translate-x-0.5'
                    }`}
                  />
                </button>
              </div>
            </>
          )}
        </div>

        {/* Exact Screenshot 2 "Show more / Show less" pill button */}
        <div className="px-4 py-3">
          <button
            type="button"
            onClick={() => setShowMoreOptions((v) => !v)}
            className="w-full h-10 rounded-full bg-neutral-100 hover:bg-neutral-200 dark:bg-[#272727] dark:hover:bg-[#333] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <span>
              {showMoreOptions
                ? isBn
                  ? 'কম দেখুন'
                  : 'Show less'
                : isBn
                  ? 'আরো দেখুন'
                  : 'Show more'}
            </span>
            {showMoreOptions ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>

        {/* Live Upload Progress + Checks + Error */}
        {(submitting || safetyCheck.state !== 'idle' || copyrightCheck.state !== 'idle' || errorMsg) && (
          <div className="px-4 pb-4 space-y-3">
            {submitting && (
              <div className="rounded-xl bg-neutral-100 dark:bg-[#1a1a1a] p-3.5 space-y-2">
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
                  {safetyCheck.state === 'block' || copyrightCheck.state === 'block' ? (
                    <ShieldAlert className="w-4 h-4 text-rose-500 shrink-0" />
                  ) : (
                    <ShieldCheck className="w-4 h-4 text-neutral-500 shrink-0" />
                  )}
                  <span className="font-semibold">{isBn ? 'স্বয়ংক্রিয় যাচাই' : 'Checks'}</span>
                </div>
                <div className="flex items-center gap-2.5 px-3.5 py-2.5">
                  {renderCheckIcon(copyrightCheck.state)}
                  <span className="font-medium shrink-0">{isBn ? 'কপিরাইট' : 'Copyright'}</span>
                  <span className="text-neutral-500 truncate ml-auto">{copyrightCheck.note}</span>
                </div>
                <div className="flex items-center gap-2.5 px-3.5 py-2.5">
                  {renderCheckIcon(safetyCheck.state)}
                  <span className="font-medium shrink-0">{isBn ? 'নিরাপত্তা' : 'Safety'}</span>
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

        {/* Exact Bottom Dual-Pill Action Bar (Screenshots 4 & 2): "Save draft" | "Upload Short/Video" */}
        <div className="fixed bottom-14 left-0 right-0 z-30 md:static px-4 py-3 bg-white/95 dark:bg-[#0F0F0F]/95 backdrop-blur border-t border-neutral-200 dark:border-neutral-800 flex items-center gap-2.5">
          <button
            type="button"
            disabled={submitting}
            onClick={() => void publishVideo('private')}
            className="flex-1 h-11 rounded-full bg-neutral-100 hover:bg-neutral-200 dark:bg-[#272727] dark:hover:bg-[#333] text-neutral-900 dark:text-white disabled:opacity-60 text-sm font-semibold cursor-pointer transition-colors"
          >
            {isBn ? 'ড্রাফট সেভ' : 'Save draft'}
          </button>

          <button
            type="submit"
            disabled={submitting}
            className="flex-1 h-11 rounded-full bg-neutral-900 hover:bg-neutral-800 dark:bg-white dark:hover:bg-neutral-200 text-white dark:text-neutral-900 disabled:opacity-60 text-sm font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>
              {submitting
                ? `${progressPct}%`
                : isShort
                  ? isBn
                    ? 'শর্ট আপলোড করুন'
                    : 'Upload Short'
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
