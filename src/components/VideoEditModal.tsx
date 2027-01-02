import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Film,
  Globe,
  ImagePlus,
  Link2,
  Loader2,
  Lock,
  MapPin,
  Save,
  Tag,
  Upload,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { VIDEO_CATEGORIES } from '../lib/categories';
import { compressImageForUpload } from '../lib/imageCompress';
import { deleteStoredFile, uploadMediaFile } from '../lib/storage';
import type { VideoCategory, VideoRecord, VideoVisibility } from '../types/media';

interface VideoEditModalProps {
  video: VideoRecord;
  onClose: () => void;
  onSaved?: (updated: VideoRecord) => void;
}

const MAX_TITLE = 140;
const MAX_DESC = 3000;
const MAX_TAGS = 10;
const MAX_TAG_LEN = 30;
const MAX_LOCATION = 100;
const MAX_THUMB_BYTES = 8 * 1024 * 1024;
const ALLOWED_THUMB_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

function parseTagsInput(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(',')) {
    const clean = part.replace(/^#+/, '').trim().slice(0, MAX_TAG_LEN);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= MAX_TAGS) break;
  }
  return out;
}

export const VideoEditModal: React.FC<VideoEditModalProps> = ({
  video,
  onClose,
  onSaved,
}) => {
  const { updateVideoMetadata, lang, notify } = useApp();
  const isBn = lang === 'bn';

  const [title, setTitle] = useState(video.title || '');
  const [description, setDescription] = useState(video.description || '');
  const [visibility, setVisibility] = useState<VideoVisibility>(video.visibility || 'public');
  const [category, setCategory] = useState<VideoCategory>(video.category || 'entertainment');
  const [tagsText, setTagsText] = useState((video.tags || []).join(', '));
  const [location, setLocation] = useState(video.location || '');
  const [allowDownload, setAllowDownload] = useState(Boolean(video.allowDownload));
  const [madeForKids, setMadeForKids] = useState(Boolean(video.madeForKids));

  const [thumbFile, setThumbFile] = useState<File | null>(null);
  const [thumbPreviewUrl, setThumbPreviewUrl] = useState<string>(video.thumbnailUrl || '');
  const [saving, setSaving] = useState(false);
  const [saveStage, setSaveStage] = useState<'idle' | 'thumbnail' | 'saving'>('idle');
  const [errorMsg, setErrorMsg] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const objectUrlRef = useRef<string | null>(null);

  useEffect(() => {
    setTitle(video.title || '');
    setDescription(video.description || '');
    setVisibility(video.visibility || 'public');
    setCategory(video.category || 'entertainment');
    setTagsText((video.tags || []).join(', '));
    setLocation(video.location || '');
    setAllowDownload(Boolean(video.allowDownload));
    setMadeForKids(Boolean(video.madeForKids));
    setThumbFile(null);
    setThumbPreviewUrl(video.thumbnailUrl || '');
    setErrorMsg('');
  }, [video]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
    };
  }, [onClose, saving]);

  const parsedTags = parseTagsInput(tagsText);

  const handlePickThumbnail = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!ALLOWED_THUMB_TYPES.has(file.type)) {
      setErrorMsg(
        isBn
          ? 'শুধুমাত্র JPG, PNG অথবা WebP ছবি সিলেক্ট করুন।'
          : 'Please select a JPG, PNG, or WebP image.'
      );
      return;
    }
    if (file.size > MAX_THUMB_BYTES) {
      setErrorMsg(
        isBn
          ? 'থাম্বনেইল ছবির সাইজ সর্বোচ্চ ৮ MB হতে পারবে।'
          : 'Thumbnail image must be 8 MB or smaller.'
      );
      return;
    }
    setErrorMsg('');
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
    }
    const preview = URL.createObjectURL(file);
    objectUrlRef.current = preview;
    setThumbFile(file);
    setThumbPreviewUrl(preview);
  };

  const handleRevertThumbnail = () => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
    setThumbFile(null);
    setThumbPreviewUrl(video.thumbnailUrl || '');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const cleanTitle = title.trim().slice(0, MAX_TITLE);
    if (!cleanTitle) {
      setErrorMsg(isBn ? 'ভিডিওর টাইটেল খালি রাখা যাবে না।' : 'Video title cannot be empty.');
      return;
    }
    const cleanDesc = description.trim().slice(0, MAX_DESC);
    const cleanLocation = location.trim().slice(0, MAX_LOCATION);

    setSaving(true);
    setErrorMsg('');
    let uploadedThumb: { fileId: string; url: string } | null = null;
    const oldThumbFileId = video.thumbnailFileId;

    try {
      if (thumbFile) {
        setSaveStage('thumbnail');
        let fileToUpload: Blob = thumbFile;
        try {
          fileToUpload = await compressImageForUpload(thumbFile, {
            maxWidth: 1280,
            maxHeight: 1280,
            quality: 0.86,
          });
        } catch {
          fileToUpload = thumbFile;
        }
        const safeName = thumbFile.name || 'thumbnail.jpg';
        const res = await uploadMediaFile(fileToUpload, 'thumbnail', safeName);
        uploadedThumb = { fileId: res.fileId, url: res.url };
      }

      setSaveStage('saving');
      const patch: Partial<
        Pick<
          VideoRecord,
          | 'title'
          | 'description'
          | 'category'
          | 'tags'
          | 'visibility'
          | 'allowDownload'
          | 'location'
          | 'madeForKids'
          | 'thumbnailUrl'
          | 'thumbnailFileId'
        >
      > = {
        title: cleanTitle,
        description: cleanDesc,
        category,
        tags: parsedTags,
        visibility,
        allowDownload,
        location: cleanLocation,
        madeForKids,
      };

      if (uploadedThumb) {
        patch.thumbnailFileId = uploadedThumb.fileId;
        patch.thumbnailUrl = uploadedThumb.url;
      }

      await updateVideoMetadata(video.videoId, patch, video);

      // Clean up the old thumbnail only after Firestore confirmed the new one saved
      if (uploadedThumb && oldThumbFileId && oldThumbFileId !== uploadedThumb.fileId) {
        void deleteStoredFile('thumbnail', oldThumbFileId).catch(() => {});
      }

      const updated: VideoRecord = {
        ...video,
        ...patch,
        updatedAtMs: Date.now(),
      };
      onSaved?.(updated);
      onClose();
    } catch (err) {
      // Remove orphaned thumbnail if upload succeeded but Firestore save failed
      if (uploadedThumb?.fileId && uploadedThumb.fileId !== oldThumbFileId) {
        void deleteStoredFile('thumbnail', uploadedThumb.fileId).catch(() => {});
      }
      const msg =
        err instanceof Error
          ? err.message
          : isBn
            ? 'ভিডিও আপডেট করা যায়নি। আবার চেষ্টা করুন।'
            : 'Could not update video. Please try again.';
      setErrorMsg(msg);
      notify(msg, 'error');
    } finally {
      setSaving(false);
      setSaveStage('idle');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={isBn ? 'ভিডিও এডিট করুন' : 'Edit video'}
      onClick={() => !saving && onClose()}
    >
      <div
        className="w-full sm:max-w-2xl max-h-[92dvh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#161616] border border-neutral-200 dark:border-neutral-800 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 shrink-0">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-neutral-950 dark:text-white truncate">
              {isBn ? 'ভিডিও এডিট করুন' : 'Edit video details'}
            </h2>
            <p className="text-xs text-neutral-500 truncate mt-0.5">
              {isBn
                ? 'টাইটেল, ডিসক্রিপশন, থাম্বনেইল ও সেটিংস পরিবর্তন করে সেভ করুন'
                : 'Update title, description, thumbnail, and settings'}
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
            className="w-9 h-9 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-center text-neutral-600 dark:text-neutral-300 cursor-pointer disabled:opacity-50 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {errorMsg && (
            <div className="flex items-start gap-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{errorMsg}</span>
            </div>
          )}

          {/* Thumbnail Section */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-200 flex items-center gap-1.5">
              <ImagePlus className="w-3.5 h-3.5 text-rose-600" />
              {isBn ? 'থাম্বনেইল' : 'Thumbnail'}
            </label>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={handlePickThumbnail}
            />
            <div className="flex flex-col sm:flex-row gap-3.5 items-start">
              <button
                type="button"
                disabled={saving}
                onClick={() => fileInputRef.current?.click()}
                className={`relative rounded-xl overflow-hidden bg-neutral-200 dark:bg-neutral-800 border-2 border-dashed border-neutral-300 dark:border-neutral-700 hover:border-rose-500 transition-colors shrink-0 cursor-pointer group disabled:opacity-60 ${
                  video.isShort ? 'w-32 aspect-[9/16]' : 'w-full sm:w-56 aspect-video'
                }`}
              >
                {thumbPreviewUrl ? (
                  <img
                    src={thumbPreviewUrl}
                    alt={title || video.title}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center gap-1 text-neutral-400">
                    <Film className="w-7 h-7" />
                    <span className="text-[11px] font-medium">
                      {isBn ? 'ছবি দিন' : 'Add image'}
                    </span>
                  </div>
                )}
                <span className="absolute inset-0 bg-black/45 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-1 text-white text-xs font-semibold">
                  {saveStage === 'thumbnail' ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    <Upload className="w-5 h-5" />
                  )}
                  <span>
                    {isBn ? 'থাম্বনেইল পরিবর্তন' : 'Change thumbnail'}
                  </span>
                </span>
              </button>

              <div className="space-y-2 text-xs text-neutral-500 dark:text-neutral-400">
                <p className="leading-relaxed">
                  {isBn
                    ? 'ভালো থাম্বনেইল দর্শকদের আকর্ষণ বাড়ায়। JPG, PNG অথবা WebP ছবি ব্যবহার করুন (সর্বোচ্চ ৮ MB)।'
                    : 'Use a clear JPG, PNG, or WebP image (up to 8 MB). Recommended ratio: 16:9 for videos, 9:16 for Shorts.'}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-900 dark:text-white font-semibold cursor-pointer disabled:opacity-50"
                  >
                    <ImagePlus className="w-3.5 h-3.5 text-rose-600" />
                    <span>
                      {thumbFile
                        ? isBn ? 'অন্য ছবি বাছুন' : 'Pick another'
                        : isBn ? 'নতুন থাম্বনেইল আপলোড' : 'Upload new thumbnail'}
                    </span>
                  </button>
                  {thumbFile && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleRevertThumbnail}
                      className="inline-flex items-center gap-1 h-8 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-300 font-semibold cursor-pointer disabled:opacity-50"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>{isBn ? 'আগেরটাই রাখুন' : 'Revert'}</span>
                    </button>
                  )}
                </div>
                {thumbFile && (
                  <p className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                    <Check className="w-3.5 h-3.5" />
                    <span>
                      {isBn
                        ? `নতুন ছবি সিলেক্ট হয়েছে (${thumbFile.name}) — সেভ করলে আপলোড হবে।`
                        : `Selected: ${thumbFile.name} — uploads when you save.`}
                    </span>
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Title */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="edit-video-title" className="font-semibold text-neutral-700 dark:text-neutral-200">
                {isBn ? 'ভিডিও টাইটেল *' : 'Title *'}
              </label>
              <span className={`font-mono ${title.trim().length === 0 || title.length > MAX_TITLE ? 'text-rose-600' : 'text-neutral-400'}`}>
                {title.length}/{MAX_TITLE}
              </span>
            </div>
            <input
              id="edit-video-title"
              type="text"
              required
              maxLength={MAX_TITLE}
              disabled={saving}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={isBn ? 'ভিডিওর টাইটেল লিখুন...' : 'Enter a clear video title...'}
              className="w-full h-11 px-3.5 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-sm text-neutral-950 dark:text-white outline-none focus:ring-2 focus:ring-rose-500 disabled:opacity-60"
            />
          </div>

          {/* Description */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="edit-video-desc" className="font-semibold text-neutral-700 dark:text-neutral-200">
                {isBn ? 'ডিসক্রিপশন' : 'Description'}
              </label>
              <span className="font-mono text-neutral-400">
                {description.length}/{MAX_DESC}
              </span>
            </div>
            <textarea
              id="edit-video-desc"
              rows={4}
              maxLength={MAX_DESC}
              disabled={saving}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={
                isBn
                  ? 'ভিডিও সম্পর্কে বিস্তারিত লিখুন...'
                  : 'Tell viewers what your video is about...'
              }
              className="w-full p-3.5 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-sm text-neutral-950 dark:text-white outline-none focus:ring-2 focus:ring-rose-500 resize-y min-h-[110px] disabled:opacity-60"
            />
          </div>

          {/* Visibility + Category */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="edit-video-vis" className="text-xs font-semibold text-neutral-700 dark:text-neutral-200 flex items-center gap-1.5">
                {visibility === 'public' ? (
                  <Globe className="w-3.5 h-3.5 text-emerald-600" />
                ) : visibility === 'unlisted' ? (
                  <Link2 className="w-3.5 h-3.5 text-amber-500" />
                ) : (
                  <Lock className="w-3.5 h-3.5 text-neutral-500" />
                )}
                {isBn ? 'দৃশ্যমানতা (Visibility)' : 'Visibility'}
              </label>
              <select
                id="edit-video-vis"
                disabled={saving}
                value={visibility}
                onChange={(e) => setVisibility(e.target.value as VideoVisibility)}
                className="w-full h-11 px-3 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-sm text-neutral-950 dark:text-white outline-none focus:ring-2 focus:ring-rose-500 disabled:opacity-60"
              >
                <option value="public">{isBn ? 'পাবলিক (সবাই দেখবে)' : 'Public (everyone can watch)'}</option>
                <option value="unlisted">{isBn ? 'আনলিস্টেড (শুধু লিংকে)' : 'Unlisted (anyone with link)'}</option>
                <option value="private">{isBn ? 'প্রাইভেট (শুধু আপনি)' : 'Private (only you)'}</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="edit-video-cat" className="text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                {isBn ? 'ক্যাটাগরি' : 'Category'}
              </label>
              <select
                id="edit-video-cat"
                disabled={saving}
                value={category}
                onChange={(e) => setCategory(e.target.value as VideoCategory)}
                className="w-full h-11 px-3 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-sm text-neutral-950 dark:text-white outline-none focus:ring-2 focus:ring-rose-500 disabled:opacity-60"
              >
                {VIDEO_CATEGORIES.map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {isBn ? c.nameBn : c.nameEn}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Tags */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="edit-video-tags" className="font-semibold text-neutral-700 dark:text-neutral-200 flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5 text-neutral-500" />
                {isBn ? 'ট্যাগ (কমা দিয়ে আলাদা করুন)' : 'Tags (comma-separated)'}
              </label>
              <span className="font-mono text-neutral-400">
                {parsedTags.length}/{MAX_TAGS}
              </span>
            </div>
            <input
              id="edit-video-tags"
              type="text"
              disabled={saving}
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder={isBn ? 'যেমন: vlog, bangla, music' : 'e.g. vlog, tutorial, music'}
              className="w-full h-10 px-3.5 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-sm text-neutral-950 dark:text-white outline-none focus:ring-2 focus:ring-rose-500 disabled:opacity-60"
            />
            {parsedTags.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {parsedTags.map((t) => (
                  <span
                    key={t}
                    className="px-2 py-0.5 rounded-md bg-neutral-100 dark:bg-neutral-800 text-[11px] font-medium text-neutral-700 dark:text-neutral-300"
                  >
                    #{t}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Location */}
          <div className="space-y-1.5">
            <label htmlFor="edit-video-loc" className="text-xs font-semibold text-neutral-700 dark:text-neutral-200 flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-neutral-500" />
              {isBn ? 'লোকেশন (ঐচ্ছিক)' : 'Location (optional)'}
            </label>
            <input
              id="edit-video-loc"
              type="text"
              maxLength={MAX_LOCATION}
              disabled={saving}
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder={isBn ? 'যেমন: ঢাকা, বাংলাদেশ' : 'e.g. Dhaka, Bangladesh'}
              className="w-full h-10 px-3.5 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-sm text-neutral-950 dark:text-white outline-none focus:ring-2 focus:ring-rose-500 disabled:opacity-60"
            />
          </div>

          {/* Toggles */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <label className="flex items-center justify-between gap-3 rounded-xl border border-neutral-200 dark:border-neutral-800 px-3.5 py-2.5 cursor-pointer">
              <span className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                {isBn ? 'ডাউনলোডের অনুমতি দিন' : 'Allow downloads'}
              </span>
              <input
                type="checkbox"
                disabled={saving}
                checked={allowDownload}
                onChange={(e) => setAllowDownload(e.target.checked)}
                className="w-4 h-4 accent-rose-600 cursor-pointer"
              />
            </label>
            <label className="flex items-center justify-between gap-3 rounded-xl border border-neutral-200 dark:border-neutral-800 px-3.5 py-2.5 cursor-pointer">
              <span className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                {isBn ? 'শিশুদের জন্য তৈরি (Made for kids)' : 'Made for kids'}
              </span>
              <input
                type="checkbox"
                disabled={saving}
                checked={madeForKids}
                onChange={(e) => setMadeForKids(e.target.checked)}
                className="w-4 h-4 accent-rose-600 cursor-pointer"
              />
            </label>
          </div>

          {/* Footer Buttons inside form so Enter submits properly */}
          <div className="sticky bottom-0 -mx-5 -mb-4 mt-2 px-5 py-3.5 bg-white/95 dark:bg-[#161616]/95 backdrop-blur border-t border-neutral-200 dark:border-neutral-800 flex items-center justify-end gap-2.5">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="h-10 px-4 rounded-xl bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-xs sm:text-sm font-semibold text-neutral-800 dark:text-neutral-200 cursor-pointer disabled:opacity-50"
            >
              {isBn ? 'বাতিল' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={saving || !title.trim()}
              className="inline-flex items-center gap-2 h-10 px-5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs sm:text-sm font-semibold cursor-pointer disabled:opacity-60"
            >
              {saving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>
                    {saveStage === 'thumbnail'
                      ? isBn ? 'থাম্বনেইল আপলোড হচ্ছে...' : 'Uploading thumbnail...'
                      : isBn ? 'সেভ হচ্ছে...' : 'Saving...'}
                  </span>
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  <span>{isBn ? 'পরিবর্তন সেভ করুন' : 'Save changes'}</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
