import React, { useEffect, useRef, useState } from 'react';
import {
  Captions,
  CheckCircle2,
  Clapperboard,
  Film,
  ImagePlus,
  Loader2,
  UploadCloud,
  UserCircle2,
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

export const UploadPage: React.FC<UploadPageProps> = ({ defaultShort = false, onUploaded }) => {
  const { lang, tr, user, isAdmin, phoneVerified, myChannel, openAuthModal, refreshVideos, notify } = useApp();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const thumbInputRef = useRef<HTMLInputElement | null>(null);
  const subInputRef = useRef<HTMLInputElement | null>(null);

  const [dragActive, setDragActive] = useState(false);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [durationSec, setDurationSec] = useState(0);
  const [capturing, setCapturing] = useState(false);
  const [frameOptions, setFrameOptions] = useState<{ blob: Blob; previewUrl: string }[]>([]);
  const [selectedFrameIdx, setSelectedFrameIdx] = useState(0);
  const [customThumb, setCustomThumb] = useState<{ blob: Blob; previewUrl: string; name: string } | null>(null);
  const [subtitleFile, setSubtitleFile] = useState<File | null>(null);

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
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setIsShort(defaultShort);
  }, [defaultShort]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      frameOptions.forEach((f) => URL.revokeObjectURL(f.previewUrl));
      if (customThumb) URL.revokeObjectURL(customThumb.previewUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const acceptVideoFile = async (file: File) => {
    setErrorMsg(null);
    if (!file.type.startsWith('video/')) {
      setErrorMsg(
        lang === 'bn'
          ? 'অনুগ্রহ করে একটি বৈধ ভিডিও ফাইল (MP4, WebM, MOV) নির্বাচন করুন।'
          : 'Please choose a valid video file (MP4, WebM, or MOV).'
      );
      return;
    }
    if (file.size > 250 * 1024 * 1024) {
      setErrorMsg(lang === 'bn' ? 'ভিডিও ফাইল সর্বোচ্চ ২৫০ MB হতে পারে।' : 'Video file must be under 250 MB.');
      return;
    }

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    frameOptions.forEach((f) => URL.revokeObjectURL(f.previewUrl));
    setVideoFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    setCustomThumb(null);
    setFrameOptions([]);
    setSelectedFrameIdx(0);
    if (!title) {
      setTitle(file.name.replace(/\.[^.]+$/, '').replace(/[_\-]+/g, ' ').slice(0, 120));
    }

    setCapturing(true);
    try {
      const meta = await extractVideoMetaAndFrames(file);
      setDurationSec(meta.durationSec);
      setFrameOptions(meta.frames);
      if (meta.height > meta.width && meta.durationSec <= 90) {
        setIsShort(true);
      }
    } finally {
      setCapturing(false);
    }
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !videoFile) return;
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
      setErrorMsg(lang === 'bn' ? 'ভিডিওর শিরোনাম লিখুন।' : 'Please enter a video title.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    setProgressPct(0);
    setLoadedBytes(0);
    setTotalBytes(videoFile.size);

    try {
      const channelName = (myChannel?.name || user.displayName || 'Creator').slice(0, 80);
      const tags = tagsRaw
        .split(',')
        .map((t) => t.trim().slice(0, 30))
        .filter(Boolean)
        .slice(0, 10);

      // Step 1: Automated Safety Algorithm (checks text + sample video frames BEFORE uploading)
      setStage(lang === 'bn' ? 'নিরাপত্তা যাচাই চলছে…' : 'Running safety check…');
      const sampleFrames = frameOptions.slice(0, 3);
      const frameDataUrls = (
        await Promise.all(sampleFrames.map((f) => blobToCompactJpegDataUrl(f.blob, 512)))
      ).filter(Boolean);

      const safetyRes = await runUploadSafetyScan({
        title: cleanTitle,
        description: description.trim(),
        tags,
        category,
        filename: videoFile.name,
        channelName,
        frameDataUrls,
      });

      if (safetyRes.verdict === 'block') {
        setErrorMsg(
          lang === 'bn'
            ? `আপলোড ব্লক করা হয়েছে (নিরাপত্তা নীতি): ${safetyRes.reason || 'অনুপযুক্ত বা ক্ষতিকর ভিডিও শনাক্ত হয়েছে।'}`
            : `Upload blocked by ClipSave safety policy: ${safetyRes.reason || 'Harmful or unsafe content detected.'}`
        );
        return;
      }

      // Step 2: Cross-channel Copyright Fingerprint Check (SHA-256 + visual frame dHash)
      setStage(lang === 'bn' ? 'কপিরাইট যাচাই চলছে…' : 'Checking copyright…');
      const [sha256, frameHashesRaw] = await Promise.all([
        computeFileSha256(videoFile),
        Promise.all(frameOptions.slice(0, 4).map((f) => computeImageDHash(f.blob))),
      ]);
      const frameHashes = frameHashesRaw.filter(Boolean);

      const copyrightRes = await checkUploadCopyright({
        sha256,
        frameHashes,
        durationSec: Math.max(0, Math.round(durationSec || 0)),
        fileSizeBytes: videoFile.size,
        title: cleanTitle,
        channelName,
      });

      if (copyrightRes.blocked && copyrightRes.claim) {
        const origCh = copyrightRes.claim.originalChannelName;
        const origTitle = copyrightRes.claim.originalTitle;
        setErrorMsg(
          lang === 'bn'
            ? `কপিরাইট ক্লেইম! এই ভিডিওটি ইতিমধ্যেই "${origCh}" চ্যানেলে ("${origTitle}") আপলোড করা আছে। অন্য চ্যানেলের ভিডিও পুনরায় আপলোড করা যাবে না।`
            : `Copyright claim! This video already exists on "${origCh}" ("${origTitle}"). Re-uploading another ClipSave channel's video is not allowed.`
        );
        return;
      }

      if (safetyRes.verdict === 'age_restricted') {
        notify(
          lang === 'bn'
            ? `নাটক/সিনেমা প্রসঙ্গে ভিডিওটি অনুমোদিত হয়েছে — দর্শকদের জন্য ১৮+ সতর্কতা যুক্ত থাকবে।`
            : `Approved in creative/drama context with an 18+ viewer advisory.`,
          'info'
        );
      } else if (safetyRes.verdict === 'review') {
        notify(
          lang === 'bn'
            ? 'ভিডিওটি রিভিউয়ের জন্য চিহ্নিত হয়েছে। সুপার এডমিন যাচাই করবেন।'
            : 'Video flagged for admin safety review.',
          'info'
        );
      }

      // Step 3: Upload video, thumbnail, and optional subtitle
      setStage(tr('uploadingVideo'));
      const uploadedVideo = await uploadMediaFile(videoFile, 'video', videoFile.name, (p) => {
        setProgressPct(p.percent);
        setLoadedBytes(p.loaded);
        setTotalBytes(p.total);
      });

      let thumbnailFileId = '';
      let thumbnailUrl = '';
      const chosenThumb = customThumb
        ? { blob: customThumb.blob, name: customThumb.name }
        : frameOptions[selectedFrameIdx]
          ? { blob: frameOptions[selectedFrameIdx].blob, name: 'thumb.jpg' }
          : null;

      if (chosenThumb) {
        setStage(tr('uploadingThumb'));
        const uploadedThumb = await uploadMediaFile(chosenThumb.blob, 'thumbnail', chosenThumb.name);
        thumbnailFileId = uploadedThumb.fileId;
        thumbnailUrl = uploadedThumb.url;
      }

      let subtitleFileId = '';
      let subtitleUrl = '';
      if (subtitleFile) {
        setStage(tr('uploadingSubtitle'));
        const uploadedSub = await uploadMediaFile(subtitleFile, 'subtitle', subtitleFile.name);
        subtitleFileId = uploadedSub.fileId;
        subtitleUrl = uploadedSub.url;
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
        await deleteStoredFile('video', uploadedVideo.fileId).catch(() => {});
        if (thumbnailFileId) await deleteStoredFile('thumbnail', thumbnailFileId).catch(() => {});
        if (subtitleFileId) await deleteStoredFile('subtitle', subtitleFileId).catch(() => {});
        throw fpErr;
      }

      const safeMime: VideoMimeType =
        uploadedVideo.mimeType === 'video/webm' ||
        uploadedVideo.mimeType === 'video/quicktime' ||
        uploadedVideo.mimeType === 'video/ogg'
          ? uploadedVideo.mimeType
          : 'video/mp4';

      await setDoc(doc(db, 'videos', videoId), {
        videoId,
        ownerUid: user.uid,
        channelName,
        channelHandle: (myChannel?.handle || '').slice(0, 40),
        channelAvatar: (myChannel?.avatarUrl || user.photoURL || '').slice(0, 500),
        title: cleanTitle.slice(0, 140),
        description: description.trim().slice(0, 3000),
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

  if (!user) {
    return (
      <div className="max-w-4xl mx-auto px-4 pt-8">
        <div className="rounded-2xl overflow-hidden border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#171717] grid grid-cols-1 md:grid-cols-2 items-stretch">
          <div className="p-8 flex flex-col justify-center space-y-4">
            <h1 className="text-2xl font-bold">{tr('uploadTitle')}</h1>
            <p className="text-sm text-neutral-600 dark:text-neutral-300 leading-relaxed">{tr('uploadAuthHint')}</p>
            <button
              type="button"
              onClick={openAuthModal}
              className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold w-fit cursor-pointer"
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

  return (
    <div className="max-w-5xl mx-auto px-3 sm:px-6 pt-5 space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{tr('uploadTitle')}</h1>
        <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">{tr('uploadSubtitle')}</p>
      </div>

      {!isAdmin && <VerificationGate />}

      {!videoFile ? (
        <div
          onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            const f = e.dataTransfer.files?.[0];
            if (f) void acceptVideoFile(f);
          }}
          className={`rounded-2xl border-2 border-dashed p-10 sm:p-16 text-center transition-colors ${
            dragActive
              ? 'border-rose-500 bg-rose-50 dark:bg-rose-950/20'
              : 'border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#171717]'
          }`}
        >
          <div className="w-16 h-16 rounded-full bg-neutral-200 dark:bg-neutral-800 flex items-center justify-center mx-auto mb-4">
            <UploadCloud className="w-8 h-8 text-rose-600" />
          </div>
          <h2 className="text-lg font-semibold">{tr('dropTitle')}</h2>
          <p className="mt-1 text-xs sm:text-sm text-neutral-500">{tr('dropHint')}</p>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="mt-6 h-11 px-6 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold cursor-pointer"
          >
            {tr('chooseFile')}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="video/mp4,video/webm,video/quicktime,video/ogg"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void acceptVideoFile(f);
            }}
          />
          {errorMsg && <p className="mt-4 text-sm font-medium text-rose-600">{errorMsg}</p>}
        </div>
      ) : (
        <form onSubmit={handlePublish} className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          <div className="lg:col-span-2 space-y-5">
            <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171717] p-5 space-y-4">
              <h2 className="text-base font-bold">{tr('videoDetails')}</h2>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold">{tr('titleLabel')} *</label>
                <input
                  type="text"
                  required
                  maxLength={140}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={tr('titlePlaceholder')}
                  className="w-full h-11 px-3.5 rounded-xl bg-neutral-50 dark:bg-[#0F0F0F] border border-neutral-300 dark:border-neutral-700 focus:border-rose-500 text-sm outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold">{tr('descLabel')}</label>
                <textarea
                  rows={4}
                  maxLength={3000}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={tr('descPlaceholder')}
                  className="w-full p-3.5 rounded-xl bg-neutral-50 dark:bg-[#0F0F0F] border border-neutral-300 dark:border-neutral-700 focus:border-rose-500 text-sm outline-none resize-y"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold">{tr('categoryLabel')}</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as VideoCategory)}
                    className="w-full h-11 px-3 rounded-xl bg-neutral-50 dark:bg-[#0F0F0F] border border-neutral-300 dark:border-neutral-700 text-sm outline-none"
                  >
                    {VIDEO_CATEGORIES.map((c) => (
                      <option key={c.slug} value={c.slug}>
                        {lang === 'bn' ? c.nameBn : c.nameEn}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold">{tr('visibilityLabel')}</label>
                  <select
                    value={visibility}
                    onChange={(e) => setVisibility(e.target.value as VideoVisibility)}
                    className="w-full h-11 px-3 rounded-xl bg-neutral-50 dark:bg-[#0F0F0F] border border-neutral-300 dark:border-neutral-700 text-sm outline-none"
                  >
                    <option value="public">{tr('publicLabel')}</option>
                    <option value="unlisted">{tr('unlistedLabel')}</option>
                    <option value="private">{tr('privateLabel')}</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold">{tr('tagsLabel')}</label>
                  <input
                    type="text"
                    value={tagsRaw}
                    onChange={(e) => setTagsRaw(e.target.value)}
                    placeholder={tr('tagsPlaceholder')}
                    className="w-full h-11 px-3.5 rounded-xl bg-neutral-50 dark:bg-[#0F0F0F] border border-neutral-300 dark:border-neutral-700 text-sm outline-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold">{tr('scheduleLabel')}</label>
                  <input
                    type="datetime-local"
                    value={scheduledAt}
                    onChange={(e) => setScheduledAt(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl bg-neutral-50 dark:bg-[#0F0F0F] border border-neutral-300 dark:border-neutral-700 text-sm outline-none"
                  />
                </div>
              </div>

              {/* Subtitle Upload */}
              <div className="flex items-center justify-between gap-3 pt-1 flex-wrap">
                <button
                  type="button"
                  onClick={() => subInputRef.current?.click()}
                  className="inline-flex items-center gap-2 h-9 px-3.5 rounded-xl bg-neutral-100 dark:bg-neutral-800 text-xs font-semibold cursor-pointer"
                >
                  <Captions className="w-4 h-4 text-rose-600" />
                  <span>{subtitleFile ? subtitleFile.name : tr('subtitleLabel')}</span>
                </button>
                <input
                  ref={subInputRef}
                  type="file"
                  accept=".vtt,.srt,text/vtt,text/plain"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) setSubtitleFile(f);
                  }}
                />
              </div>

              <div className="space-y-2 pt-1">
                <label className="flex items-center gap-2.5 text-sm cursor-pointer">
                  <input type="checkbox" checked={isShort} onChange={(e) => setIsShort(e.target.checked)} className="w-4 h-4 accent-rose-600 rounded" />
                  <Clapperboard className="w-4 h-4 text-rose-600" />
                  <span>{tr('asShortLabel')}</span>
                </label>

                <label className="flex items-center gap-2.5 text-sm cursor-pointer">
                  <input type="checkbox" checked={allowDownload} onChange={(e) => setAllowDownload(e.target.checked)} className="w-4 h-4 accent-rose-600 rounded" />
                  <span>{tr('allowDownloadLabel')}</span>
                </label>
              </div>
            </div>

            {/* Thumbnail Selector */}
            <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171717] p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold">{tr('thumbnailLabel')}</h2>
                <button
                  type="button"
                  onClick={() => thumbInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-neutral-100 dark:bg-neutral-800 text-xs font-semibold cursor-pointer"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  <span>{tr('uploadCustomThumb')}</span>
                </button>
                <input
                  ref={thumbInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (!f || !f.type.startsWith('image/')) return;
                    if (customThumb) URL.revokeObjectURL(customThumb.previewUrl);
                    setCustomThumb({ blob: f, previewUrl: URL.createObjectURL(f), name: f.name });
                  }}
                />
              </div>

              {capturing ? (
                <div className="flex items-center gap-2 text-xs text-neutral-500 py-4">
                  <Loader2 className="w-4 h-4 animate-spin text-rose-600" />
                  <span>{tr('capturingFrames')}</span>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {customThumb && (
                    <button type="button" className="relative aspect-video rounded-lg overflow-hidden ring-2 ring-rose-600 cursor-pointer">
                      <img src={customThumb.previewUrl} alt="Custom thumbnail" className="w-full h-full object-cover" />
                      <CheckCircle2 className="w-4 h-4 text-white bg-rose-600 rounded-full absolute top-1 right-1" />
                    </button>
                  )}
                  {frameOptions.map((f, idx) => {
                    const selected = !customThumb && selectedFrameIdx === idx;
                    return (
                      <button
                        key={f.previewUrl}
                        type="button"
                        onClick={() => { setCustomThumb(null); setSelectedFrameIdx(idx); }}
                        className={`relative aspect-video rounded-lg overflow-hidden cursor-pointer ${
                          selected ? 'ring-2 ring-rose-600' : 'opacity-80 hover:opacity-100'
                        }`}
                      >
                        <img src={f.previewUrl} alt={`Frame ${idx + 1}`} className="w-full h-full object-cover" />
                        {selected && <CheckCircle2 className="w-4 h-4 text-white bg-rose-600 rounded-full absolute top-1 right-1" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          <div className="space-y-4">
            <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171717] overflow-hidden">
              <div className="aspect-video bg-black">
                <video src={previewUrl} controls playsInline className="w-full h-full object-contain" />
              </div>
              <div className="p-4 space-y-2 text-xs text-neutral-500">
                <div className="flex items-center gap-2 font-medium text-neutral-900 dark:text-neutral-100 truncate">
                  <Film className="w-4 h-4 text-rose-600 shrink-0" />
                  <span className="truncate">{videoFile.name}</span>
                </div>
                <p className="font-mono tabular-nums">{formatBytes(videoFile.size)} · {formatDuration(durationSec)}</p>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => fileInputRef.current?.click()}
                  className="text-rose-600 font-semibold hover:underline cursor-pointer disabled:opacity-50"
                >
                  {tr('changeFile')}
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime,video/ogg"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void acceptVideoFile(f);
                  }}
                />
              </div>
            </div>

            {submitting && (
              <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171717] p-4 space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span>{stage}</span>
                  <span className="font-mono tabular-nums">{progressPct}%</span>
                </div>
                <div className="h-2 rounded-full bg-neutral-200 dark:bg-neutral-800 overflow-hidden">
                  <div className="h-full bg-rose-600 transition-all duration-150" style={{ width: `${progressPct}%` }} />
                </div>
                <p className="font-mono text-[11px] text-neutral-500 tabular-nums">
                  {formatBytes(loadedBytes)} / {formatBytes(totalBytes)}
                </p>
              </div>
            )}

            {errorMsg && (
              <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 px-4 py-3 text-xs font-medium">
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || capturing}
              className="w-full h-12 rounded-full bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <UploadCloud className="w-4 h-4" />}
              <span>{submitting ? stage || tr('loading') : tr('publishBtn')}</span>
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
