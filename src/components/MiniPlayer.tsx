import React, { useEffect, useRef, useState } from 'react';
import { Maximize2, Pause, Play, Volume2, VolumeX, X } from 'lucide-react';
import { formatDuration } from '../lib/format';
import type { VideoRecord } from '../types/media';

interface MiniPlayerProps {
  video: VideoRecord;
  startAtSec: number;
  currentPath: string;
  onExpand: (videoId: string, sec: number) => void;
  onClose: () => void;
}

export const MiniPlayer: React.FC<MiniPlayerProps> = ({
  video,
  startAtSec,
  currentPath,
  onExpand,
  onClose,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [playing, setPlaying] = useState(true);
  const [muted, setMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(startAtSec || 0);
  const [duration, setDuration] = useState(video.durationSec || 0);

  // Auto-dismiss if user returns to the same watch page or enters Admin/Shorts
  const watchMatch = /^\/watch\/([^/]+)/.exec(currentPath);
  const activeWatchId = watchMatch ? decodeURIComponent(watchMatch[1]) : null;
  const hiddenByRoute =
    activeWatchId === video.videoId ||
    currentPath.startsWith('/admin') ||
    currentPath.startsWith('/shorts');

  useEffect(() => {
    const el = videoRef.current;
    if (!el || hiddenByRoute) return;
    if (startAtSec > 0 && Math.abs(el.currentTime - startAtSec) > 1.5) {
      try {
        el.currentTime = startAtSec;
      } catch {
        // ignore seek before metadata
      }
    }
    void el.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
  }, [video.videoId, startAtSec, hiddenByRoute]);

  if (hiddenByRoute) return null;

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  const togglePlay = () => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      void el.play().then(() => setPlaying(true)).catch(() => {});
    } else {
      el.pause();
      setPlaying(false);
    }
  };

  const toggleMute = () => {
    const el = videoRef.current;
    if (!el) return;
    el.muted = !el.muted;
    setMuted(el.muted);
  };

  return (
    <div
      className="fixed bottom-16 md:bottom-5 right-3 sm:right-5 z-40 w-[260px] sm:w-[320px] rounded-2xl overflow-hidden bg-neutral-950 text-white shadow-2xl border border-white/10"
      aria-label="Mini player"
    >
      <div className="relative aspect-video bg-black group">
        <video
          ref={videoRef}
          src={video.videoUrl}
          poster={video.thumbnailUrl || undefined}
          playsInline
          autoPlay
          muted={muted}
          onClick={togglePlay}
          onLoadedMetadata={(e) => {
            const el = e.currentTarget;
            if (startAtSec > 0 && Math.abs(el.currentTime - startAtSec) > 1.5) {
              try {
                el.currentTime = startAtSec;
              } catch {
                // ignore
              }
            }
            if (Number.isFinite(el.duration) && el.duration > 0) setDuration(el.duration);
          }}
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          className="w-full h-full object-contain cursor-pointer"
        />

        {/* Top overlay actions */}
        <div className="absolute top-1.5 right-1.5 flex items-center gap-1">
          <button
            type="button"
            onClick={() => onExpand(video.videoId, videoRef.current?.currentTime || currentTime)}
            title="Expand player"
            aria-label="Expand player"
            className="w-7 h-7 rounded-full bg-black/65 hover:bg-black/85 flex items-center justify-center cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Close mini player"
            aria-label="Close mini player"
            className="w-7 h-7 rounded-full bg-black/65 hover:bg-rose-600 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Center play toggle when paused */}
        {!playing && (
          <button
            type="button"
            onClick={togglePlay}
            aria-label="Play"
            className="absolute inset-0 m-auto w-11 h-11 rounded-full bg-black/70 hover:bg-rose-600 flex items-center justify-center cursor-pointer"
          >
            <Play className="w-5 h-5 ml-0.5" fill="currentColor" />
          </button>
        )}

        {/* Thin progress bar */}
        <div className="absolute inset-x-0 bottom-0 h-1 bg-white/25">
          <div className="h-full bg-rose-600 transition-[width] duration-150" style={{ width: `${progressPct}%` }} />
        </div>
      </div>

      {/* Compact info & controls footer */}
      <div className="px-2.5 py-2 flex items-center gap-2 bg-[#141416]">
        <button
          type="button"
          onClick={togglePlay}
          className="w-7 h-7 rounded-full hover:bg-white/10 flex items-center justify-center shrink-0 cursor-pointer"
          aria-label={playing ? 'Pause' : 'Play'}
        >
          {playing ? <Pause className="w-4 h-4" fill="currentColor" /> : <Play className="w-4 h-4 ml-0.5" fill="currentColor" />}
        </button>
        <button
          type="button"
          onClick={toggleMute}
          className="w-7 h-7 rounded-full hover:bg-white/10 flex items-center justify-center shrink-0 cursor-pointer"
          aria-label={muted ? 'Unmute' : 'Mute'}
        >
          {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
        </button>
        <button
          type="button"
          onClick={() => onExpand(video.videoId, videoRef.current?.currentTime || currentTime)}
          className="flex-1 min-w-0 text-left cursor-pointer"
        >
          <p className="text-xs font-semibold truncate">{video.title}</p>
          <p className="text-[10px] text-neutral-400 truncate">
            {video.channelName} · {formatDuration(currentTime)}
          </p>
        </button>
      </div>
    </div>
  );
};
