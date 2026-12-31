import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  AlignLeft,
  ArrowLeft,
  CalendarClock,
  Captions,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clapperboard,
  Download,
  FolderOpen,
  Globe,
  Hash,
  Image,
  ImagePlus,
  LayoutGrid,
  Layers,
  Link2,
  Loader2,
  Lock,
  MapPin,
  Music2,
  Pencil,
  Sparkles,
  Type,
  Upload,
  UserCircle2,
  Users,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import uploadEmptyState from '../assets/images/upload_empty_state_1798189640460.jpg';
import { VerificationGate } from '../components/VerificationGate';
import { useApp } from '../context/AppContext';
import { useUploadManager } from '../context/UploadContext';
import { VIDEO_CATEGORIES } from '../lib/categories';
import { cleanPublicHandle, formatBytes, formatDuration } from '../lib/format';
import {
  getLocationSuggestions,
  getTagSuggestions,
  rememberLocation,
} from '../lib/searchSuggestions';
import { extractVideoMetaAndFrames } from '../lib/storage';
import { computeFileSha256, computeImageDHash } from '../lib/trustApi';
import {
  VIDEO_FILTER_PRESETS,
  getVideoFilterClass,
  type VideoFilterId,
} from '../lib/videoFilters';
import type { VideoCategory, VideoVisibility } from '../types/media';

interface UploadPageProps {
  defaultShort?: boolean;
  onNavigate: (to: string) => void;
  onUploaded: (videoId: string, isShort?: boolean) => void;
}

type UploadStep = 'select' | 'editor' | 'details';
type EditorTool = 'none' | 'filters' | 'text';

const MAX_TITLE_LEN = 100;
const MAX_DESC_LEN = 3000;

export const UploadPage: React.FC<UploadPageProps> = ({ defaultShort = false, onNavigate }) => {
  const { lang, tr, user, isAdmin, phoneVerified, myChannel, videos, openAuthModal, notify } = useApp();
  const { startBackgroundUpload } = useUploadManager();
  const isBn = lang === 'bn';

  const galleryInputRef = useRef<HTMLInputElement | null>(null);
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

  const [step, setStep] = useState<UploadStep>('select');
  const [dragActive, setDragActive] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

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
  const [locationFocused, setLocationFocused] = useState(false);
  const [tagFocused, setTagFocused] = useState(false);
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

  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const parsedTags = useMemo(
    () =>
      tagsRaw
        .split(',')
        .map((t) => t.trim().replace(/^#/, '').slice(0, 30))
        .filter(Boolean)
        .slice(0, 10),
    [tagsRaw]
  );

  const currentTagQuery = useMemo(() => {
    const parts = tagsRaw.split(',');
    return (parts[parts.length - 1] || '').trim().replace(/^#/, '');
  }, [tagsRaw]);

  const locationSuggestions = useMemo(
    () => getLocationSuggestions(location, videos, lang, 8),
    [lang, location, videos]
  );

  const tagSuggestions = useMemo(
    () =>
      getTagSuggestions({
        query: currentTagQuery,
        category,
        title,
        videos,
        lang,
        exclude: parsedTags,
        maxItems: 10,
      }),
    [category, currentTagQuery, lang, parsedTags, title, videos]
  );

  const quickTagChips = useMemo(
    () =>
      getTagSuggestions({
        category,
        title,
        videos,
        lang,
        maxItems: 12,
      }),
    [category, lang, title, videos]
  );

  const addTag = (rawTag: string) => {
    const clean = rawTag.trim().replace(/^#/, '').slice(0, 30);
    if (!clean) return;
    const parts = tagsRaw
      .split(',')
      .map((t) => t.trim().replace(/^#/, ''))
      .filter(Boolean);
    // Replace partial last fragment if it matches prefix of clean tag
    if (parts.length > 0 && currentTagQuery && clean.toLowerCase().startsWith(currentTagQuery.toLowerCase())) {
      parts.pop();
    }
    if (parts.some((p) => p.toLowerCase() === clean.toLowerCase())) {
      setTagsRaw(parts.join(', '));
      return;
    }
    if (parts.length >= 10) {
      notify(isBn ? 'সর্বোচ্চ ১০টি ট্যাগ দেওয়া যাবে।' : 'Maximum 10 tags allowed.', 'info');
      return;
    }
    parts.push(clean);
    setTagsRaw(parts.join(', ') + ', ');
  };

  const toggleTag = (rawTag: string) => {
    const clean = rawTag.trim().replace(/^#/, '').slice(0, 30);
    if (!clean) return;
    const exists = parsedTags.some((t) => t.toLowerCase() === clean.toLowerCase());
    if (exists) {
      const next = parsedTags.filter((t) => t.toLowerCase() !== clean.toLowerCase());
      setTagsRaw(next.join(', '));
    } else if (parsedTags.length >= 10) {
      notify(isBn ? 'সর্বোচ্চ ১০টি ট্যাগ দেওয়া যাবে।' : 'Maximum 10 tags allowed.', 'info');
    } else {
      setTagsRaw([...parsedTags, clean].join(', '));
    }
  };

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
    setErrorMsg(null);
    setShowThumbPicker(false);
    setStep('select');
  };

  const acceptVideoFile = async (file: File) => {
    setErrorMsg(null);
    const VIDEO_EXT_RE = /\.(mp4|m4v|webm|mov|qt|ogv|ogg|mkv|avi|flv|f4v|wmv|asf|vob|3gp|3g2|ts|mts|m2ts|mpeg|mpg|divx|rm|rmvb|hevc|h265|h264)$/i;
    const isVideo =
      file.type.startsWith('video/') || VIDEO_EXT_RE.test(file.name || '');
    if (!isVideo) {
      setErrorMsg(
        isBn
          ? 'অনুগ্রহ করে একটি বৈধ ভিডিও ফাইল (MP4, MKV, AVI, MOV, WebM, FLV, WMV, 3GP…) নির্বাচন করুন।'
          : 'Please choose a valid video file (MP4, MKV, AVI, MOV, WebM, FLV, WMV, 3GP…).'
      );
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

  const publishVideo = (overrideVisibility?: VideoVisibility) => {
    if (!user || !videoFile) return;
    if (!isAdmin && !user.emailVerified) {
      setErrorMsg(tr('verifyEmailBanner'));
      return;
    }
    const cleanTitle = title.trim() || videoFile.name.replace(/\.[^.]+$/, '').slice(0, MAX_TITLE_LEN);
    if (!cleanTitle) {
      setErrorMsg(isBn ? 'ভিডিওর শিরোনাম লিখুন।' : 'Please enter a video title.');
      return;
    }

    const finalVisibility: VideoVisibility = overrideVisibility || visibility;
    const tags = tagsRaw
      .split(',')
      .map((t) => t.trim().replace(/^#/, '').slice(0, 30))
      .filter(Boolean)
      .slice(0, 10);

    if (location.trim()) {
      rememberLocation(location.trim());
    }

    const baseThumb = customThumb
      ? { blob: customThumb.blob, name: customThumb.name }
      : frameOptions[selectedFrameIdx]
        ? { blob: frameOptions[selectedFrameIdx].blob, name: 'thumb.jpg' }
        : null;

    const jobId = startBackgroundUpload({
      videoFile,
      title: cleanTitle,
      description: description.trim(),
      location: location.trim(),
      category,
      tags,
      visibility: finalVisibility,
      isDraft: overrideVisibility === 'private',
      isShort,
      scheduledAt,
      allowDownload,
      madeForKids,
      durationSec,
      filterPreset,
      overlayText,
      baseThumb,
      safetyFrameBlobs: frameOptions.slice(0, 2).map((f) => f.blob),
      copyrightFrameBlobs: frameOptions.slice(0, 4).map((f) => f.blob),
      subtitleFile,
      sha256Promise: sha256PromiseRef.current,
      frameHashesPromise: frameHashesPromiseRef.current,
    });

    if (jobId) {
      // Handed off safely to background uploader inside Studio — user can browse/watch or minimize freely
      onNavigate('/studio?tab=content');
    }
  };

  const handlePublish = (e: React.FormEvent) => {
    e.preventDefault();
    publishVideo();
  };

  const activeThumbUrl = customThumb?.previewUrl || frameOptions[selectedFrameIdx]?.previewUrl || '';
  const activeFilterClass = getVideoFilterClass(filterPreset);
  const channelAvatar = myChannel?.avatarUrl || user?.photoURL || '';
  const channelNameDisplay = myChannel?.name || user?.displayName || (isBn ? 'আপনার চ্যানেল' : 'Your Channel');
  const safeUploadHandle = cleanPublicHandle(myChannel?.handle, user?.uid);
  const channelHandleDisplay = safeUploadHandle ? `@${safeUploadHandle}` : '';

  const activeVisibilityMeta =
    visibility === 'public'
      ? { icon: Globe, label: isBn ? 'পাবলিক' : 'Public' }
      : visibility === 'unlisted'
        ? { icon: Link2, label: isBn ? 'আনলিস্টেড' : 'Unlisted' }
        : { icon: Lock, label: isBn ? 'প্রাইভেট' : 'Private' };
  const VisibilityIcon = activeVisibilityMeta.icon;

  const sharedInputs = (
    <>
      {/* Pure video/* opens Android/iOS native Gallery & Photos video picker directly */}
      <input
        ref={galleryInputRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void acceptVideoFile(f);
        }}
      />
      {/* Unrestricted picker lets users select rare formats (MKV, AVI, FLV, WMV, TS…) from File Manager */}
      <input
        ref={fileInputRef}
        type="file"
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

  const needsChannelVerifyBanner = Boolean(!isAdmin && (!user.emailVerified || !phoneVerified || !myChannel));

  // ── STEP 0: SELECT VIDEO FILE ───────────────────────────────────────────
  if (!videoFile || step === 'select') {
    return (
      <div className="max-w-4xl mx-auto px-4 pt-6 sm:pt-12 pb-24">
        {sharedInputs}
        {needsChannelVerifyBanner && (
          <div className="mb-4 rounded-2xl border border-sky-200 dark:border-sky-800/70 bg-sky-50/75 dark:bg-sky-950/25 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="text-xs sm:text-[13px] text-sky-900 dark:text-sky-100 leading-relaxed">
              {!user.emailVerified ? (
                <span>
                  {isBn
                    ? 'ভিডিও ও শর্টস আপলোড করতে আপনার জিমেইল/ইমেইল ভেরিফাই করুন।'
                    : 'Please verify your email to publish videos and Shorts.'}
                </span>
              ) : (
                <span>
                  {isBn
                    ? 'আপনি এখনই সাধারণ দর্শক হিসেবে ভিডিও ও শর্টস পাবলিশ করতে পারবেন! চ্যানেলের মালিক হতে চাইলে ইমেইল ও মোবাইল নাম্বার ভেরিফাই করুন।'
                    : 'You can publish regular videos & Shorts right now as a viewer! To become a verified Channel Owner, verify your email and mobile number.'}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => onNavigate(`/channel/${encodeURIComponent(user.uid)}`)}
              className="shrink-0 h-8 px-3.5 rounded-full bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              {isBn ? 'চ্যানেল ও ভেরিফিকেশন' : 'Verify for Channel'}
            </button>
          </div>
        )}

        {!isOnline && (
          <div className="mb-4 flex items-center gap-2.5 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs sm:text-sm text-amber-800 dark:text-amber-200">
            <WifiOff className="w-4 h-4 shrink-0" />
            <span>
              {isBn
                ? 'ইন্টারনেট সংযোগ নেই। আপনি এখনই গ্যালারি থেকে ভিডিও নির্বাচন করতে পারবেন — নেট চালু হলে স্বয়ংক্রিয়ভাবে আপলোড হবে।'
                : 'You are offline. You can still select a video now — uploading will start automatically when internet returns.'}
            </span>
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
            <span className="text-[11px] font-medium text-neutral-500">
              {isBn ? 'সব ফরম্যাট · যেকোনো সাইজ' : 'All formats · Any size'}
            </span>
          </div>

          <div className="px-6 py-14 sm:py-22 flex flex-col items-center justify-center text-center">
            <button
              type="button"
              onClick={() => galleryInputRef.current?.click()}
              className={`w-28 h-28 sm:w-32 sm:h-32 rounded-full flex items-center justify-center transition-transform cursor-pointer ${
                dragActive
                  ? 'bg-rose-100 dark:bg-rose-950/50 scale-105'
                  : 'bg-neutral-100 dark:bg-[#161616] hover:bg-neutral-200/80 dark:hover:bg-neutral-800'
              }`}
              aria-label={isBn ? 'গ্যালারি থেকে ভিডিও নির্বাচন করুন' : 'Select video from gallery'}
            >
              <Upload
                className={`w-11 h-11 sm:w-12 sm:h-12 ${
                  dragActive ? 'text-rose-600' : 'text-neutral-500 dark:text-neutral-400'
                }`}
                strokeWidth={1.6}
              />
            </button>

            <h2 className="mt-6 text-base sm:text-lg font-semibold text-neutral-900 dark:text-white">
              {isBn ? 'গ্যালারি বা ফাইল থেকে ভিডিও নিন' : 'Choose a video from Gallery or Files'}
            </h2>
            <p className="mt-1.5 text-xs sm:text-sm text-neutral-500 dark:text-neutral-400 max-w-md">
              {isBn
                ? 'বড় ভিডিও (২০–২০০+ MB) আপলোড হলে সম্পূর্ণ ভিডিওটি না কেটেই সার্ভার স্বয়ংক্রিয়ভাবে স্পষ্ট কোয়ালিটিতে ছোট সাইজে (প্রায় ১–২০ MB) অপটিমাইজ করবে। নেট স্লো হলে অটো-পজ ও রিজিউম হবে।'
                : 'Large videos (20–200+ MB) are automatically compressed to a crisp compact MP4 (~1–20 MB) on the server with zero cuts and full duration kept.'}
            </p>

            <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-2.5 w-full max-w-sm">
              <button
                type="button"
                onClick={() => galleryInputRef.current?.click()}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 h-11 px-6 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold cursor-pointer transition-colors"
              >
                <Image className="w-4 h-4 shrink-0" />
                <span>{isBn ? 'গ্যালারি থেকে নিন' : 'Select from Gallery'}</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 h-11 px-5 rounded-full bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-900 dark:text-white text-sm font-semibold cursor-pointer transition-colors"
              >
                <FolderOpen className="w-4 h-4 shrink-0" />
                <span>{isBn ? 'ফাইল ম্যানেজার' : 'Browse Files'}</span>
              </button>
            </div>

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
  return (
    <div className="max-w-3xl mx-auto pb-32 lg:pb-12">
      {sharedInputs}

      {!isAdmin && !user.emailVerified && (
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
              onClick={() => setStep('editor')}
              className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer shrink-0"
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
              <div className="px-4 pb-3.5 pl-13 space-y-2.5">
                <div className="relative">
                  <input
                    type="text"
                    maxLength={100}
                    value={location}
                    onFocus={() => setLocationFocused(true)}
                    onBlur={() => window.setTimeout(() => setLocationFocused(false), 150)}
                    onChange={(e) => {
                      setLocation(e.target.value);
                      setLocationFocused(true);
                    }}
                    placeholder={isBn ? 'শহর বা দেশ লিখুন (যেমন: ঢাকা)' : 'Search city or country (e.g. Dhaka)'}
                    className="w-full h-10 pl-3 pr-9 rounded-xl bg-neutral-100 dark:bg-neutral-900 text-sm outline-none focus:ring-2 focus:ring-emerald-500/40"
                  />
                  {location && (
                    <button
                      type="button"
                      onClick={() => setLocation('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700 cursor-pointer"
                      aria-label={isBn ? 'মুছুন' : 'Clear'}
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}

                  {locationFocused && locationSuggestions.length > 0 && (
                    <div className="absolute left-0 right-0 top-[calc(100%+4px)] z-30 rounded-xl bg-white dark:bg-[#1c1c1c] border border-neutral-200 dark:border-neutral-700 shadow-xl max-h-56 overflow-y-auto py-1">
                      {locationSuggestions.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            setLocation(opt.value);
                            setLocationFocused(false);
                          }}
                          className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <MapPin className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            <span className="truncate">{isBn ? opt.labelBn : opt.labelEn}</span>
                          </span>
                          {opt.count && opt.count > 0 ? (
                            <span className="text-[11px] text-neutral-400 shrink-0">
                              {isBn ? `${opt.count}টি ভিডিও` : `${opt.count} videos`}
                            </span>
                          ) : null}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* 1-Tap Popular Location Chips */}
                <div className="flex flex-wrap gap-1.5">
                  {locationSuggestions.slice(0, 6).map((opt) => {
                    const active = location.trim().toLowerCase() === opt.value.toLowerCase();
                    return (
                      <button
                        key={`chip-${opt.value}`}
                        type="button"
                        onClick={() => setLocation(active ? '' : opt.value)}
                        className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                          active
                            ? 'bg-emerald-600 text-white'
                            : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-200 dark:hover:bg-neutral-700'
                        }`}
                      >
                        <MapPin className="w-3 h-3" />
                        <span>{isBn ? opt.labelBn.split(',')[0] : opt.labelEn.split(',')[0]}</span>
                      </button>
                    );
                  })}
                </div>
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
              <div className="px-4 py-3.5 space-y-2.5">
                <div className="flex items-start gap-4">
                  <Hash className="w-5 h-5 text-neutral-700 dark:text-neutral-200 shrink-0 mt-1" />
                  <div className="min-w-0 flex-1 space-y-1.5 relative">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs text-neutral-500">
                        {isBn ? 'ট্যাগ (কমা দিয়ে আলাদা করুন বা নিচ থেকে ট্যাপ করুন)' : 'Tags (comma separated or tap below)'}
                      </p>
                      <span className="text-[11px] font-mono text-neutral-400">{parsedTags.length}/10</span>
                    </div>
                    <input
                      type="text"
                      value={tagsRaw}
                      onFocus={() => setTagFocused(true)}
                      onBlur={() => window.setTimeout(() => setTagFocused(false), 150)}
                      onChange={(e) => {
                        setTagsRaw(e.target.value);
                        setTagFocused(true);
                      }}
                      placeholder={isBn ? 'যেমন: বিনোদন, নাটক, বাংলা' : 'e.g. viral, music, bangla'}
                      className="w-full h-9 px-3 rounded-xl bg-neutral-100 dark:bg-neutral-900 text-sm outline-none focus:ring-2 focus:ring-rose-500/40"
                    />

                    {/* Live Tag Autocomplete while typing */}
                    {tagFocused && currentTagQuery && tagSuggestions.length > 0 && (
                      <div className="absolute left-0 right-0 top-[calc(100%+4px)] z-30 rounded-xl bg-white dark:bg-[#1c1c1c] border border-neutral-200 dark:border-neutral-700 shadow-xl p-2 flex flex-wrap gap-1.5">
                        {tagSuggestions.map((opt) => (
                          <button
                            key={`sug-${opt.tag}`}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              addTag(opt.tag);
                            }}
                            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-950/70 text-xs font-medium cursor-pointer"
                          >
                            <span>#{opt.tag}</span>
                            {opt.count > 0 && <span className="text-[10px] opacity-70">{opt.count}</span>}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Smart Suggested Tag Chips based on Category, Title & Trending */}
                {quickTagChips.length > 0 && (
                  <div className="pl-9 space-y-1.5">
                    <p className="text-[11px] font-medium text-neutral-500">
                      {isBn ? 'সাজেস্টেড ট্যাগ:' : 'Suggested tags:'}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {quickTagChips.map((opt) => {
                        const selected = parsedTags.some((t) => t.toLowerCase() === opt.tag.toLowerCase());
                        return (
                          <button
                            key={`chip-tag-${opt.tag}`}
                            type="button"
                            onClick={() => toggleTag(opt.tag)}
                            className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                              selected
                                ? 'bg-rose-600 text-white'
                                : 'bg-rose-50 dark:bg-rose-950/35 text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-950/60'
                            }`}
                          >
                            <span>#{opt.tag}</span>
                            {selected && <Check className="w-3 h-3" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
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

        {/* Validation Error */}
        {errorMsg && (
          <div className="px-4 pb-4">
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 px-3.5 py-3 text-xs font-medium leading-relaxed">
              {errorMsg}
            </div>
          </div>
        )}

        {/* Exact Bottom Dual-Pill Action Bar (Screenshots 4 & 2): "Save draft" | "Upload Short/Video" */}
        <div className="fixed bottom-14 left-0 right-0 z-30 md:static px-4 py-3 bg-white/95 dark:bg-[#0F0F0F]/95 backdrop-blur border-t border-neutral-200 dark:border-neutral-800 flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => publishVideo('private')}
            className="flex-1 h-11 rounded-full bg-neutral-100 hover:bg-neutral-200 dark:bg-[#272727] dark:hover:bg-[#333] text-neutral-900 dark:text-white text-sm font-semibold cursor-pointer transition-colors"
          >
            {isBn ? 'ড্রাফট সেভ' : 'Save draft'}
          </button>

          <button
            type="submit"
            className="flex-1 h-11 rounded-full bg-neutral-900 hover:bg-neutral-800 dark:bg-white dark:hover:bg-neutral-200 text-white dark:text-neutral-900 text-sm font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            <span>
              {isShort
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
