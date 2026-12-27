import React, { useCallback, useEffect, useRef, useState } from 'react';
import { GripHorizontal, Maximize2, Pause, PictureInPicture2, Play, Volume2, VolumeX, X } from 'lucide-react';
import { formatDuration } from '../lib/format';
import { attachMediaSession, toggleVideoPiP } from '../lib/mediaSession';
import type { VideoRecord } from '../types/media';

interface MiniPlayerProps {
  video: VideoRecord;
  startAtSec: number;
  currentPath: string;
  onExpand: (videoId: string, sec: number) => void;
  onClose: () => void;
}

interface Pos {
  x: number;
  y: number;
}

const POS_STORAGE_KEY = 'cs_mini_player_pos';

function clampPosition(x: number, y: number, width: number, height: number): Pos {
  if (typeof window === 'undefined') return { x, y };
  const isMobile = window.innerWidth < 768;
  const minX = 8;
  const maxX = Math.max(minX, window.innerWidth - width - 8);
  const minY = 60;
  const bottomReserve = isMobile ? 70 : 12;
  const maxY = Math.max(minY, window.innerHeight - height - bottomReserve);
  return {
    x: Math.min(maxX, Math.max(minX, x)),
    y: Math.min(maxY, Math.max(minY, y)),
  };
}

function loadSavedPos(): Pos | null {
  try {
    const raw = sessionStorage.getItem(POS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Pos>;
    if (typeof parsed.x === 'number' && typeof parsed.y === 'number' && Number.isFinite(parsed.x) && Number.isFinite(parsed.y)) {
      return { x: parsed.x, y: parsed.y };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export const MiniPlayer: React.FC<MiniPlayerProps> = ({
  video,
  startAtSec,
  currentPath,
  onExpand,
  onClose,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [playing, setPlaying] = useState(true);
  const [muted, setMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(startAtSec || 0);
  const [duration, setDuration] = useState(video.durationSec || 0);
  const [pos, setPos] = useState<Pos | null>(() => loadSavedPos());
  const [dragging, setDragging] = useState(false);

  const dragStateRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
    width: number;
    height: number;
    moved: boolean;
  } | null>(null);
  const suppressClickRef = useRef(false);

  // Auto-dismiss if user returns to the same watch page or enters Admin/Shorts
  const watchMatch = /^\/watch\/([^/]+)/.exec(currentPath);
  const activeWatchId = watchMatch ? decodeURIComponent(watchMatch[1]) : null;
  const hiddenByRoute =
    activeWatchId === video.videoId ||
    currentPath.startsWith('/admin') ||
    currentPath.startsWith('/shorts');

  // Re-clamp position when window resizes / rotates or first mounts with saved pos
  const reclamp = useCallback(() => {
    setPos((prev) => {
      if (!prev) return prev;
      const rect = containerRef.current?.getBoundingClientRect();
      const width = rect?.width || (window.innerWidth < 640 ? 252 : 312);
      const height = rect?.height || Math.round((width * 9) / 16) + 52;
      const clamped = clampPosition(prev.x, prev.y, width, height);
      return clamped.x === prev.x && clamped.y === prev.y ? prev : clamped;
    });
  }, []);

  useEffect(() => {
    if (hiddenByRoute) return;
    reclamp();
    window.addEventListener('resize', reclamp);
    return () => window.removeEventListener('resize', reclamp);
  }, [hiddenByRoute, reclamp]);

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

  useEffect(() => {
    if (hiddenByRoute) return;
    return attachMediaSession(videoRef.current, {
      title: video.title,
      artist: video.channelName,
      artworkUrl: video.thumbnailUrl,
    });
  }, [hiddenByRoute, video.videoId, video.title, video.channelName, video.thumbnailUrl]);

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

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Only drag on primary button/touch, ignore clicks on buttons inside the player
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if ((e.target as HTMLElement).closest('button')) return;
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    dragStateRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startX: rect.left,
      startY: rect.top,
      width: rect.width,
      height: rect.height,
      moved: false,
    };
    suppressClickRef.current = false;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore pointer capture issues on older browsers
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    const dx = e.clientX - st.startClientX;
    const dy = e.clientY - st.startClientY;
    if (!st.moved && Math.hypot(dx, dy) > 6) {
      st.moved = true;
      suppressClickRef.current = true;
      setDragging(true);
    }
    if (!st.moved) return;
    e.preventDefault();
    const next = clampPosition(st.startX + dx, st.startY + dy, st.width, st.height);
    setPos(next);
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
    if (st.moved) {
      const next = clampPosition(
        st.startX + (e.clientX - st.startClientX),
        st.startY + (e.clientY - st.startClientY),
        st.width,
        st.height
      );
      setPos(next);
      try {
        sessionStorage.setItem(POS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
    }
    dragStateRef.current = null;
    setDragging(false);
  };

  const handleVideoClick = () => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    togglePlay();
  };

  const handleExpandClick = () => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    onExpand(video.videoId, videoRef.current?.currentTime || currentTime);
  };

  const positionStyle: React.CSSProperties | undefined = pos
    ? { left: `${pos.x}px`, top: `${pos.y}px`, right: 'auto', bottom: 'auto' }
    : undefined;

  return (
    <div
      ref={containerRef}
      style={positionStyle}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      className={`fixed ${
        pos ? '' : 'bottom-16 md:bottom-5 right-3 sm:right-5'
      } z-40 w-[252px] sm:w-[312px] rounded-2xl overflow-hidden bg-neutral-950 text-white shadow-2xl border select-none touch-none ${
        dragging ? 'border-rose-500/70 shadow-rose-950/40 scale-[1.02] cursor-grabbing' : 'border-white/15 cursor-grab'
      } transition-transform duration-100`}
      aria-label="Draggable mini player"
    >
      <div className="relative aspect-video bg-black group">
        <video
          ref={videoRef}
          src={video.videoUrl}
          poster={video.thumbnailUrl || undefined}
          playsInline
          autoPlay
          muted={muted}
          draggable={false}
          onClick={handleVideoClick}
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
          className="w-full h-full object-contain pointer-events-auto"
        />

        {/* Subtle drag handle indicator */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-full bg-black/55 backdrop-blur-sm flex items-center gap-1 text-white/80"
        >
          <GripHorizontal className="w-3.5 h-3.5" />
        </div>

        {/* Top overlay actions */}
        <div className="absolute top-1.5 right-1.5 flex items-center gap-1">
          <button
            type="button"
            onClick={() => void toggleVideoPiP(videoRef.current)}
            title="Picture-in-Picture (float outside app)"
            aria-label="Picture-in-Picture"
            className="w-7 h-7 rounded-full bg-black/65 hover:bg-black/85 flex items-center justify-center cursor-pointer"
          >
            <PictureInPicture2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleExpandClick}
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
            onClick={handleVideoClick}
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

      {/* Compact info & controls footer (also draggable!) */}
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
          onClick={handleExpandClick}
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
