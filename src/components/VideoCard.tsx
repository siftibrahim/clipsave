import React, { useEffect, useRef, useState } from 'react';
import {
  BadgeCheck,
  Bookmark,
  Download,
  Film,
  MessageSquare,
  MoreHorizontal,
  MoreVertical,
  Share2,
  ThumbsUp,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { doc, runTransaction, serverTimestamp } from 'firebase/firestore';
import { useApp } from '../context/AppContext';
import { getCategoryLabel } from '../lib/categories';
import { db } from '../lib/firebase';
import { formatDuration, formatRelativeTime, formatViews } from '../lib/format';
import {
  getVideoYouTubeId,
  getYouTubeMaxResThumbnailUrl,
  getYouTubeThumbnailUrl,
  isYouTubeEmbedVideo,
} from '../lib/youtube';
import type { VideoRecord } from '../types/media';

interface VideoCardProps {
  video: VideoRecord;
  onOpen: (video: VideoRecord) => void;
  onOpenChannel?: (channelUid: string) => void;
  variant?: 'grid' | 'row' | 'short';
  verified?: boolean;
  progressPct?: number;
  autoplayPreview?: boolean;
  previewMuted?: boolean;
  onTogglePreviewMute?: () => void;
  onHoverStart?: (videoId: string) => void;
  onHoverEnd?: (videoId: string) => void;
}

export const VideoCard: React.FC<VideoCardProps> = ({
  video,
  onOpen,
  onOpenChannel,
  variant = 'grid',
  verified = false,
  progressPct = 0,
  autoplayPreview = false,
  previewMuted = true,
  onTogglePreviewMute,
  onHoverStart,
  onHoverEnd,
}) => {
  const {
    lang,
    tr,
    user,
    isSaved,
    toggleSave,
    patchVideoCounts,
    getVideoReaction,
    ensureVideoReactionLoaded,
    setLocalVideoReaction,
    openAuthModal,
    notify,
    resolveChannelMeta,
  } = useApp();
  const [thumbErr, setThumbErr] = useState(false);
  const [ytThumbTier, setYtThumbTier] = useState<'maxres' | 'hq'>('maxres');
  const [videoThumbErr, setVideoThumbErr] = useState(false);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [previewReady, setPreviewReady] = useState(false);
  const [previewPct, setPreviewPct] = useState(0);
  const [detectedDuration, setDetectedDuration] = useState(0);
  const [avatarErr, setAvatarErr] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [likeBusy, setLikeBusy] = useState(false);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    setThumbErr(false);
    setYtThumbTier('maxres');
  }, [video.videoId, video.thumbnailUrl]);

  useEffect(() => {
    if (user && video.videoId) {
      ensureVideoReactionLoaded(video.videoId);
    }
  }, [ensureVideoReactionLoaded, user, video.videoId]);

  const liked = getVideoReaction(video.videoId) === 'like';
  const saved = isSaved(video.videoId);
  const effectiveDuration = video.durationSec > 0 ? video.durationSec : detectedDuration;
  const durationText = effectiveDuration > 0 ? formatDuration(effectiveDuration) : '';
  const isEmbed = isYouTubeEmbedVideo(video);
  const embedYtId = isEmbed ? getVideoYouTubeId(video) : null;
  const effectiveThumbUrl = embedYtId
    ? ytThumbTier === 'maxres'
      ? getYouTubeMaxResThumbnailUrl(embedYtId)
      : getYouTubeThumbnailUrl(embedYtId)
    : video.thumbnailUrl || '';
  const handleThumbError = () => {
    if (embedYtId && ytThumbTier === 'maxres') {
      setYtThumbTier('hq');
      return;
    }
    setThumbErr(true);
  };
  const handleThumbLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    // YouTube returns a 120x90 placeholder image when maxresdefault.jpg is unavailable
    if (embedYtId && ytThumbTier === 'maxres' && e.currentTarget.naturalWidth <= 120) {
      setYtThumbTier('hq');
    }
  };
  const hasImageThumb = Boolean(effectiveThumbUrl && !thumbErr);
  const canUseVideoFrame = Boolean(!isEmbed && video.videoUrl && !videoThumbErr);
  const handleMetaLoaded = (e: React.SyntheticEvent<HTMLVideoElement>) => {
    const d = e.currentTarget.duration;
    if (Number.isFinite(d) && d > 0) {
      setDetectedDuration(Math.max(1, Math.round(d)));
    }
  };
  const viewsText = formatViews(video.views, lang);
  const relTime = formatRelativeTime(video.createdAtMs, lang);
  const metaLineText =
    isEmbed && video.views === 0
      ? getCategoryLabel(video.category, lang)
      : `${viewsText} · ${relTime}`;
  const liveChannel = resolveChannelMeta(video.ownerUid, {
    name: video.channelName,
    handle: video.channelHandle,
    avatarUrl: video.channelAvatar,
  });
  const liveChannelName = liveChannel.name || video.channelName;
  const liveChannelHandle = liveChannel.handle || video.channelHandle || '';
  const liveChannelAvatar = liveChannel.avatarUrl || video.channelAvatar || '';

  useEffect(() => {
    setAvatarErr(false);
  }, [liveChannelAvatar]);

  const initial = (liveChannelName || 'C').trim().charAt(0).toUpperCase();
  const displayHandle = liveChannelHandle ? `@${liveChannelHandle}` : liveChannelName;

  const isPreviewPlaying = autoplayPreview && previewReady && !previewFailed;

  useEffect(() => {
    const el = previewVideoRef.current;
    if (!autoplayPreview) {
      setPreviewReady(false);
      setPreviewFailed(false);
      setPreviewPct(0);
      if (el) {
        el.pause();
      }
      return;
    }
    setPreviewFailed(false);
    if (!el) return;
    // Set DOM properties + attributes explicitly for Android Chrome / iOS Safari autoplay policy
    el.defaultMuted = true;
    el.muted = previewMuted;
    el.playsInline = true;
    if (previewMuted) {
      el.setAttribute('muted', '');
    } else {
      el.removeAttribute('muted');
    }
    el.setAttribute('playsinline', '');
    el.setAttribute('webkit-playsinline', '');
    const playPromise = el.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      void playPromise.catch(() => {
        // If unmuted autoplay blocked by browser policy, retry muted immediately
        el.defaultMuted = true;
        el.muted = true;
        el.setAttribute('muted', '');
        void el.play().catch(() => {});
      });
    }
  }, [autoplayPreview, previewMuted, video.videoUrl]);

  const handleToggleLike = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!user) {
      openAuthModal();
      return;
    }
    if (!user.emailVerified) {
      notify(lang === 'bn' ? 'লাইক করার আগে ইমেইল ভেরিফাই করুন।' : 'Please verify your email to like videos.', 'info');
      return;
    }
    if (likeBusy) return;
    const prevLiked = liked;
    const nextLiked = !prevLiked;
    const nextCount = Math.max(0, video.likesCount + (nextLiked ? 1 : -1));
    // Instant 0ms optimistic feedback persisted across routes
    setLocalVideoReaction(video.videoId, nextLiked ? 'like' : null);
    patchVideoCounts(video.videoId, { likesCount: nextCount });
    setLikeBusy(true);
    const runCardLikeTx = async () => {
      const rRef = doc(db, 'videos', video.videoId, 'likes', user.uid);
      const vRef = doc(db, 'videos', video.videoId);
      return runTransaction(db, async (tx) => {
        const [vSnap, rSnap] = await Promise.all([tx.get(vRef), tx.get(rRef)]);
        if (!vSnap.exists()) throw new Error('Video not found');
        const vData = vSnap.data() as Record<string, unknown>;
        const curLikes = Math.max(0, Math.round(Number(vData.likesCount || 0) || 0));
        const curDislikes = Math.max(0, Math.round(Number(vData.dislikesCount || 0) || 0));
        const prevSrv = rSnap.exists()
          ? (rSnap.data().reaction === 'dislike' ? 'dislike' : 'like')
          : null;

        if (prevSrv === 'like') {
          const likesNext = Math.max(0, curLikes - 1);
          tx.delete(rRef);
          tx.update(vRef, { likesCount: likesNext, updatedAt: serverTimestamp() });
          return { liked: false, likesCount: likesNext, dislikesCount: curDislikes };
        }

        const likesNext = curLikes + 1;
        const dislikesNext = prevSrv === 'dislike' ? Math.max(0, curDislikes - 1) : curDislikes;
        tx.set(rRef, { uid: user.uid, reaction: 'like', likedAt: serverTimestamp() });
        const patch: Record<string, unknown> = { likesCount: likesNext, updatedAt: serverTimestamp() };
        if (prevSrv === 'dislike') patch.dislikesCount = dislikesNext;
        tx.update(vRef, patch);
        return { liked: true, likesCount: likesNext, dislikesCount: dislikesNext };
      });
    };

    try {
      let res: { liked: boolean; likesCount: number; dislikesCount: number };
      try {
        res = await runCardLikeTx();
      } catch (firstErr) {
        const firstCode =
          typeof firstErr === 'object' && firstErr && 'code' in firstErr
            ? String((firstErr as { code?: unknown }).code || '')
            : '';
        if (firstCode === 'permission-denied') {
          await user.getIdToken(true).catch(() => {});
          res = await runCardLikeTx();
        } else {
          throw firstErr;
        }
      }
      setLocalVideoReaction(video.videoId, res.liked ? 'like' : null);
      patchVideoCounts(video.videoId, { likesCount: res.likesCount, dislikesCount: res.dislikesCount });
    } catch (err) {
      console.warn('VideoCard like update failed:', err);
      setLocalVideoReaction(video.videoId, prevLiked ? 'like' : null);
      patchVideoCounts(video.videoId, { likesCount: video.likesCount });
      notify(lang === 'bn' ? 'লাইক আপডেট করা যায়নি।' : 'Could not update like.', 'error');
    } finally {
      setLikeBusy(false);
    }
  };

  const handleShare = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setMenuOpen(false);
    const url = `${window.location.origin}/watch/${encodeURIComponent(video.videoId)}`;
    try {
      await navigator.clipboard.writeText(url);
      notify(tr('copiedLink'), 'success');
    } catch {
      notify(url, 'info');
    }
  };

  const handleDownload = (e: React.MouseEvent) => {
    e.stopPropagation();
    setMenuOpen(false);
    const a = document.createElement('a');
    a.href = `${video.videoUrl}?download=1&filename=${encodeURIComponent(video.title)}`;
    a.download = `${video.title}.mp4`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  if (variant === 'short') {
    return (
      <article className="group w-40 sm:w-44 shrink-0 cursor-pointer" onClick={() => onOpen(video)}>
        <div className="relative aspect-[9/16] rounded-2xl overflow-hidden bg-neutral-200 dark:bg-neutral-800">
          {hasImageThumb ? (
            <img
              src={effectiveThumbUrl}
              alt={video.title}
              loading="lazy"
              referrerPolicy="no-referrer"
              onLoad={handleThumbLoad}
              onError={handleThumbError}
              className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
            />
          ) : canUseVideoFrame ? (
            <video
              src={`${video.videoUrl}#t=0.5`}
              preload="metadata"
              muted
              playsInline
              onLoadedMetadata={handleMetaLoaded}
              onError={() => setVideoThumbErr(true)}
              className="w-full h-full object-cover pointer-events-none"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-rose-600/20 to-neutral-800 text-neutral-400">
              <Film className="w-8 h-8" />
            </div>
          )}
          <div className="absolute inset-x-0 bottom-0 p-2.5 bg-gradient-to-t from-black/80 via-black/30 to-transparent text-white">
            <p className="text-xs font-semibold line-clamp-2 leading-snug">{video.title}</p>
            {(!isEmbed || video.views > 0) && (
              <p className="text-[11px] text-white/80 mt-0.5 tabular-nums">{viewsText}</p>
            )}
          </div>
        </div>
      </article>
    );
  }

  if (variant === 'row') {
    return (
      <article
        onClick={() => onOpen(video)}
        className="group flex gap-2.5 p-1 rounded-xl hover:bg-neutral-100 dark:hover:bg-neutral-800/60 active:bg-neutral-200/70 dark:active:bg-neutral-800 transition-colors cursor-pointer"
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpen(video);
          }}
          className="relative w-40 aspect-video rounded-xl overflow-hidden bg-black shrink-0 cursor-pointer"
        >
          {hasImageThumb ? (
            <img
              src={effectiveThumbUrl}
              alt={video.title}
              loading="lazy"
              referrerPolicy="no-referrer"
              onLoad={handleThumbLoad}
              onError={handleThumbError}
              className={`w-full h-full ${isEmbed ? 'object-cover' : 'object-contain'}`}
            />
          ) : canUseVideoFrame ? (
            <video
              src={`${video.videoUrl}#t=0.5`}
              preload="metadata"
              muted
              playsInline
              onLoadedMetadata={handleMetaLoaded}
              onError={() => setVideoThumbErr(true)}
              className="w-full h-full object-contain pointer-events-none"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center bg-neutral-200 dark:bg-neutral-800 text-neutral-500">
              <Film className="w-6 h-6" />
            </div>
          )}
          {durationText && (
            <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white tabular-nums">
              {durationText}
            </span>
          )}
        </button>

        <div className="min-w-0 flex-1 flex flex-col justify-between py-0.5">
          <div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpen(video);
              }}
              className="text-left text-[13.5px] font-semibold leading-snug text-neutral-950 dark:text-neutral-100 line-clamp-2 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
            >
              {video.title}
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenChannel?.(video.ownerUid);
              }}
              className="mt-1 inline-flex items-center gap-1 text-left text-xs text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200 truncate cursor-pointer"
            >
              <span>{liveChannelName}</span>
              {verified && <BadgeCheck className="w-3.5 h-3.5 text-sky-500 shrink-0" />}
            </button>
            <p className="text-[11.5px] text-neutral-500 dark:text-neutral-400 truncate tabular-nums">
              {metaLineText}
            </p>
          </div>
          <div className="flex items-center gap-1 mt-1">
            {video.allowDownload && !isEmbed && (
              <button
                type="button"
                onClick={handleDownload}
                className="w-7 h-7 rounded-full hover:bg-neutral-200 dark:hover:bg-neutral-700 flex items-center justify-center text-neutral-600 dark:text-neutral-300 cursor-pointer"
                title={tr('download')}
              >
                <Download className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void toggleSave(video);
              }}
              className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                saved ? 'bg-rose-600 text-white' : 'hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-600 dark:text-neutral-300'
              }`}
              title={saved ? tr('saved') : tr('save')}
            >
              <Bookmark className="w-3.5 h-3.5" fill={saved ? 'currentColor' : 'none'} />
            </button>
            <button
              type="button"
              onClick={handleShare}
              className="w-7 h-7 rounded-full hover:bg-neutral-200 dark:hover:bg-neutral-700 flex items-center justify-center text-neutral-600 dark:text-neutral-300 cursor-pointer"
              title={tr('share')}
            >
              <Share2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </article>
    );
  }

  return (
    <article
      data-preview-id={video.videoId}
      data-preview-playable={!isEmbed && video.videoUrl ? '1' : '0'}
      onPointerEnter={(e) => {
        if (e.pointerType === 'mouse') onHoverStart?.(video.videoId);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === 'mouse') onHoverEnd?.(video.videoId);
      }}
      className="group flex flex-col relative"
    >
      {/* Full-bleed edge-to-edge 16:9 media frame on mobile, rounded-xl YouTube Desktop card on md+ */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => onOpen(video)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onOpen(video);
          }
        }}
        className="relative w-full aspect-video rounded-none md:rounded-xl overflow-hidden bg-black cursor-pointer md:transition-[border-radius] md:duration-150 md:group-hover:rounded-lg"
      >
        {/* Subtle blurred ambient backdrop only for non-16:9 native uploads (hidden during active video preview) */}
        {hasImageThumb && !isEmbed && (
          <img
            src={effectiveThumbUrl}
            alt=""
            aria-hidden="true"
            loading="lazy"
            referrerPolicy="no-referrer"
            className={`absolute inset-0 w-full h-full object-cover scale-110 blur-2xl brightness-50 pointer-events-none transition-opacity duration-200 ${
              isPreviewPlaying ? 'opacity-0' : 'opacity-45'
            }`}
          />
        )}

        {hasImageThumb ? (
          <img
            src={effectiveThumbUrl}
            alt={video.title}
            loading="lazy"
            referrerPolicy="no-referrer"
            onLoad={handleThumbLoad}
            onError={handleThumbError}
            className={`relative z-[1] w-full h-full transition-opacity duration-200 ${
              isEmbed ? 'object-cover' : 'object-contain'
            } ${isPreviewPlaying ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}
          />
        ) : canUseVideoFrame && !autoplayPreview ? (
          <video
            src={`${video.videoUrl}#t=0.5`}
            preload="metadata"
            muted
            playsInline
            onLoadedMetadata={handleMetaLoaded}
            onError={() => setVideoThumbErr(true)}
            className="relative z-[1] w-full h-full object-contain pointer-events-none"
          />
        ) : (
          <div className="relative z-[1] w-full h-full flex flex-col items-center justify-center gap-1.5 bg-gradient-to-br from-neutral-800 to-neutral-950 text-neutral-500">
            <Film className="w-8 h-8" />
          </div>
        )}

        {/* Inline YouTube-style autoplay video preview (solid black backdrop so thumbnail never bleeds around portrait videos) */}
        {autoplayPreview && !isEmbed && video.videoUrl && !previewFailed && (
          <video
            ref={previewVideoRef}
            src={video.videoUrl}
            muted={previewMuted}
            autoPlay
            loop
            playsInline
            preload="auto"
            onLoadedData={(e) => {
              handleMetaLoaded(e);
              if (e.currentTarget.readyState >= 2) {
                setPreviewReady(true);
                void e.currentTarget.play().catch(() => {});
              }
            }}
            onCanPlay={(e) => {
              setPreviewReady(true);
              handleMetaLoaded(e);
              if (e.currentTarget.paused) {
                e.currentTarget.muted = true;
                void e.currentTarget.play().catch(() => {});
              }
            }}
            onPlaying={(e) => {
              setPreviewReady(true);
              handleMetaLoaded(e);
            }}
            onTimeUpdate={(e) => {
              const el = e.currentTarget;
              if (Number.isFinite(el.duration) && el.duration > 0) {
                setPreviewPct(Math.min(100, (el.currentTime / el.duration) * 100));
              }
            }}
            onError={() => {
              setPreviewReady(false);
              setPreviewFailed(true);
            }}
            className={`absolute inset-0 z-[2] w-full h-full bg-black object-contain transition-opacity duration-200 ${
              isPreviewPlaying ? 'opacity-100' : 'opacity-0'
            }`}
          />
        )}

        {/* Mute/Unmute toggle shown during inline autoplay */}
        {autoplayPreview && previewReady && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onTogglePreviewMute?.();
            }}
            aria-label={previewMuted ? 'Unmute preview' : 'Mute preview'}
            className="absolute top-2.5 right-2.5 z-10 w-8 h-8 rounded-full bg-black/65 hover:bg-black/85 text-white flex items-center justify-center cursor-pointer backdrop-blur-sm"
          >
            {previewMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
        )}

        {durationText && !previewReady && (
          <span className="absolute bottom-2 right-2 z-10 rounded-md bg-black/80 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-white tabular-nums">
            {durationText}
          </span>
        )}

        {(previewReady ? previewPct : progressPct) > 0 && (
          <div className="absolute inset-x-0 bottom-0 z-10 h-[3px] bg-white/30">
            <div
              className="h-full bg-rose-600 transition-[width] duration-150"
              style={{ width: `${Math.min(100, previewReady ? previewPct : progressPct)}%` }}
            />
          </div>
        )}
      </div>

      {/* Exact YouTube Desktop Card Metadata (md+) */}
      <div className="hidden md:flex items-start gap-3 pt-3">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpenChannel?.(video.ownerUid);
          }}
          className="w-9 h-9 rounded-full overflow-hidden bg-neutral-200 dark:bg-neutral-800 shrink-0 cursor-pointer mt-0.5"
          aria-label={liveChannelName}
        >
          {liveChannelAvatar && !avatarErr ? (
            <img
              src={liveChannelAvatar}
              alt={liveChannelName}
              referrerPolicy="no-referrer"
              onError={() => setAvatarErr(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-rose-600 to-orange-500 text-white text-xs font-bold flex items-center justify-center">
              {initial}
            </div>
          )}
        </button>

        <div className="min-w-0 flex-1 pr-1">
          <button
            type="button"
            onClick={() => onOpen(video)}
            className="text-left w-full text-[15px] font-semibold leading-snug text-neutral-950 dark:text-neutral-100 line-clamp-2 hover:text-neutral-700 dark:hover:text-white cursor-pointer"
          >
            {video.title}
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenChannel?.(video.ownerUid);
            }}
            className="mt-1 flex items-center gap-1 text-[13px] text-neutral-600 dark:text-neutral-400 hover:text-neutral-950 dark:hover:text-white cursor-pointer max-w-full"
          >
            <span className="truncate">{liveChannelName || displayHandle}</span>
            {verified && <BadgeCheck className="w-3.5 h-3.5 text-neutral-500 dark:text-neutral-400 shrink-0" />}
          </button>
          <p className="text-[13px] text-neutral-600 dark:text-neutral-400 truncate tabular-nums">
            {metaLineText}
          </p>
        </div>

        <div className="relative shrink-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setMenuOpen((v) => !v);
            }}
            className="w-8 h-8 -mr-1.5 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-center text-neutral-700 dark:text-neutral-300 cursor-pointer"
            aria-label="More options"
          >
            <MoreVertical className="w-[18px] h-[18px]" />
          </button>

          {menuOpen && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setMenuOpen(false)} />
              <div className="absolute right-0 top-9 z-40 w-44 rounded-xl bg-white dark:bg-[#1a1a1a] border border-neutral-200 dark:border-neutral-800 shadow-xl py-1 text-xs font-medium overflow-hidden">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenuOpen(false);
                    void toggleSave(video);
                  }}
                  className="w-full px-3.5 py-2.5 flex items-center gap-2.5 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-left cursor-pointer"
                >
                  <Bookmark className="w-4 h-4" fill={saved ? 'currentColor' : 'none'} />
                  {saved ? tr('saved') : tr('save')}
                </button>
                <button
                  type="button"
                  onClick={handleShare}
                  className="w-full px-3.5 py-2.5 flex items-center gap-2.5 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-left cursor-pointer"
                >
                  <Share2 className="w-4 h-4" />
                  {tr('share')}
                </button>
                {video.allowDownload && !isEmbed && (
                  <button
                    type="button"
                    onClick={handleDownload}
                    className="w-full px-3.5 py-2.5 flex items-center gap-2.5 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-left cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    {tr('download')}
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Exact YouTube Mobile Feed Metadata & Quick Action Row (< md) */}
      <div className="md:hidden px-3.5 pt-2.5 pb-5 space-y-2">
        <button
          type="button"
          onClick={() => onOpen(video)}
          className="text-left w-full text-[15.5px] font-semibold leading-snug text-neutral-950 dark:text-neutral-100 line-clamp-2 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
        >
          {video.title}
        </button>

        <div className="flex items-center justify-between gap-2">
          {/* Left: Avatar + Handle/Name + views · time */}
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => onOpenChannel?.(video.ownerUid)}
              className="w-9 h-9 rounded-full overflow-hidden bg-neutral-200 dark:bg-neutral-800 shrink-0 cursor-pointer"
              aria-label={liveChannelName}
            >
              {liveChannelAvatar && !avatarErr ? (
                <img
                  src={liveChannelAvatar}
                  alt={liveChannelName}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarErr(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-rose-600 to-orange-500 text-white text-xs font-bold flex items-center justify-center">
                  {initial}
                </div>
              )}
            </button>

            <div className="min-w-0">
              <button
                type="button"
                onClick={() => onOpenChannel?.(video.ownerUid)}
                className="flex items-center gap-1 text-[13px] text-neutral-700 dark:text-neutral-300 hover:text-neutral-950 dark:hover:text-white cursor-pointer max-w-full"
              >
                <span className="truncate font-medium">{displayHandle}</span>
                {verified && <BadgeCheck className="w-3.5 h-3.5 text-sky-500 shrink-0" />}
              </button>
              <p className="text-[12px] text-neutral-500 dark:text-neutral-400 truncate tabular-nums">
                {metaLineText}
              </p>
            </div>
          </div>

          {/* Right: YouTube-style quick actions (Like · Comment · Save · More) */}
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={(e) => void handleToggleLike(e)}
              disabled={likeBusy}
              className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                liked
                  ? 'text-rose-600 bg-rose-50 dark:bg-rose-950/40'
                  : 'text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800'
              }`}
              aria-label="Like"
              title={lang === 'bn' ? 'লাইক' : 'Like'}
            >
              <ThumbsUp className="w-[18px] h-[18px]" fill={liked ? 'currentColor' : 'none'} />
            </button>

            <button
              type="button"
              onClick={() => onOpen(video)}
              className="w-8 h-8 rounded-full flex items-center justify-center text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
              aria-label="Comments"
              title={lang === 'bn' ? 'কমেন্ট' : 'Comments'}
            >
              <MessageSquare className="w-[18px] h-[18px]" />
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void toggleSave(video);
              }}
              className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                saved
                  ? 'text-rose-600 bg-rose-50 dark:bg-rose-950/40'
                  : 'text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800'
              }`}
              aria-label={saved ? tr('saved') : tr('save')}
              title={saved ? tr('saved') : tr('save')}
            >
              <Bookmark className="w-[18px] h-[18px]" fill={saved ? 'currentColor' : 'none'} />
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setMenuOpen((v) => !v);
                }}
                className="w-8 h-8 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-center text-neutral-700 dark:text-neutral-300 cursor-pointer"
                aria-label="More options"
              >
                <MoreHorizontal className="w-[18px] h-[18px]" />
              </button>

              {menuOpen && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setMenuOpen(false)} />
                  <div className="absolute right-0 bottom-9 z-40 w-44 rounded-xl bg-white dark:bg-[#1a1a1a] border border-neutral-200 dark:border-neutral-800 shadow-xl py-1 text-xs font-medium overflow-hidden">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setMenuOpen(false);
                        void toggleSave(video);
                      }}
                      className="w-full px-3.5 py-2.5 flex items-center gap-2.5 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-left cursor-pointer"
                    >
                      <Bookmark className="w-4 h-4" fill={saved ? 'currentColor' : 'none'} />
                      {saved ? tr('saved') : tr('save')}
                    </button>
                    <button
                      type="button"
                      onClick={handleShare}
                      className="w-full px-3.5 py-2.5 flex items-center gap-2.5 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-left cursor-pointer"
                    >
                      <Share2 className="w-4 h-4" />
                      {tr('share')}
                    </button>
                    {video.allowDownload && !isEmbed && (
                      <button
                        type="button"
                        onClick={handleDownload}
                        className="w-full px-3.5 py-2.5 flex items-center gap-2.5 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-left cursor-pointer"
                      >
                        <Download className="w-4 h-4" />
                        {tr('download')}
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </article>
  );
};
