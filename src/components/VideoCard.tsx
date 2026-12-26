import React, { useState } from 'react';
import { BadgeCheck, Bookmark, Download, Film, MoreHorizontal, Share2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatDuration, formatRelativeTime, formatViews } from '../lib/format';
import type { VideoRecord } from '../types/media';

interface VideoCardProps {
  video: VideoRecord;
  onOpen: (video: VideoRecord) => void;
  onOpenChannel?: (channelUid: string) => void;
  variant?: 'grid' | 'row' | 'short';
  verified?: boolean;
  progressPct?: number;
}

export const VideoCard: React.FC<VideoCardProps> = ({
  video,
  onOpen,
  onOpenChannel,
  variant = 'grid',
  verified = false,
  progressPct = 0,
}) => {
  const { lang, tr, isSaved, toggleSave, notify } = useApp();
  const [thumbErr, setThumbErr] = useState(false);
  const [videoThumbErr, setVideoThumbErr] = useState(false);
  const [detectedDuration, setDetectedDuration] = useState(0);
  const [avatarErr, setAvatarErr] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const saved = isSaved(video.videoId);
  const effectiveDuration = video.durationSec > 0 ? video.durationSec : detectedDuration;
  const durationText = effectiveDuration > 0 ? formatDuration(effectiveDuration) : '';
  const hasImageThumb = Boolean(video.thumbnailUrl && !thumbErr);
  const canUseVideoFrame = Boolean(video.videoUrl && !videoThumbErr);
  const handleMetaLoaded = (e: React.SyntheticEvent<HTMLVideoElement>) => {
    const d = e.currentTarget.duration;
    if (Number.isFinite(d) && d > 0) {
      setDetectedDuration(Math.max(1, Math.round(d)));
    }
  };
  const viewsText = formatViews(video.views, lang);
  const relTime = formatRelativeTime(video.createdAtMs, lang);
  const initial = (video.channelName || 'C').trim().charAt(0).toUpperCase();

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
              src={video.thumbnailUrl}
              alt={video.title}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setThumbErr(true)}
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
            <p className="text-[11px] text-white/80 mt-0.5 tabular-nums">{viewsText}</p>
          </div>
        </div>
      </article>
    );
  }

  if (variant === 'row') {
    return (
      <article className="group flex gap-2.5 p-1 rounded-xl hover:bg-neutral-100 dark:hover:bg-neutral-800/60 transition-colors">
        <button
          type="button"
          onClick={() => onOpen(video)}
          className="relative w-40 aspect-video rounded-xl overflow-hidden bg-neutral-200 dark:bg-neutral-800 shrink-0 cursor-pointer"
        >
          {hasImageThumb ? (
            <img
              src={video.thumbnailUrl}
              alt={video.title}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setThumbErr(true)}
              className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-150"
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
              onClick={() => onOpen(video)}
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
              <span>{video.channelName}</span>
              {verified && <BadgeCheck className="w-3.5 h-3.5 text-sky-500 shrink-0" />}
            </button>
            <p className="text-[11.5px] text-neutral-500 dark:text-neutral-400 truncate tabular-nums">
              {viewsText} · {relTime}
            </p>
          </div>
          <div className="flex items-center gap-1 mt-1">
            {video.allowDownload && (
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
    <article className="group flex flex-col relative">
      {/* Full-bleed edge-to-edge 16:9 thumbnail on mobile, rounded on sm+ */}
      <button
        type="button"
        onClick={() => onOpen(video)}
        className="relative w-full aspect-video rounded-none sm:rounded-xl overflow-hidden bg-neutral-200 dark:bg-neutral-800 cursor-pointer"
      >
        {hasImageThumb ? (
          <img
            src={video.thumbnailUrl}
            alt={video.title}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setThumbErr(true)}
            className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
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
          <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 bg-gradient-to-br from-neutral-200 to-neutral-300 dark:from-neutral-800 dark:to-neutral-900 text-neutral-500">
            <Film className="w-8 h-8" />
          </div>
        )}
        {durationText && (
          <span className="absolute bottom-2 right-2 rounded-md bg-black/80 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-white tabular-nums">
            {durationText}
          </span>
        )}
        {progressPct > 0 && (
          <div className="absolute inset-x-0 bottom-0 h-1 bg-white/30">
            <div className="h-full bg-rose-600" style={{ width: `${Math.min(100, progressPct)}%` }} />
          </div>
        )}
      </button>

      {/* Crisp Editorial Metadata Block matching Reference Screenshot */}
      <div className="px-3.5 sm:px-0 pt-3 pb-5 sm:pb-1 space-y-2.5">
        <div className="flex items-start gap-3">
          <button
            type="button"
            onClick={() => onOpenChannel?.(video.ownerUid)}
            className="w-9 h-9 rounded-full overflow-hidden bg-neutral-200 dark:bg-neutral-800 shrink-0 cursor-pointer mt-0.5"
            aria-label={video.channelName}
          >
            {video.channelAvatar && !avatarErr ? (
              <img
                src={video.channelAvatar}
                alt={video.channelName}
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

          <div className="min-w-0 flex-1">
            <button
              type="button"
              onClick={() => onOpen(video)}
              className="text-left text-[16px] sm:text-[15px] font-semibold leading-snug text-neutral-950 dark:text-neutral-100 line-clamp-2 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
            >
              {video.title}
            </button>
            <div className="mt-1 flex items-center gap-1.5 text-[13px] sm:text-[12.5px] text-neutral-600 dark:text-neutral-400 flex-wrap">
              <button
                type="button"
                onClick={() => onOpenChannel?.(video.ownerUid)}
                className="inline-flex items-center gap-1 hover:text-neutral-950 dark:hover:text-white cursor-pointer"
              >
                <span className="truncate max-w-[160px]">{video.channelName}</span>
                {verified && <BadgeCheck className="w-3.5 h-3.5 text-sky-500 shrink-0" />}
              </button>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{viewsText}</span>
              <span aria-hidden="true">·</span>
              <span>{relTime}</span>
            </div>
          </div>

          {/* Single clean More Options (...) button */}
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setMenuOpen((v) => !v);
              }}
              className="w-8 h-8 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-center text-neutral-700 dark:text-neutral-300 cursor-pointer"
              aria-label="More options"
            >
              <MoreHorizontal className="w-5 h-5" />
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
                  {video.allowDownload && (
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
    </article>
  );
};
