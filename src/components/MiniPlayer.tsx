import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  GripHorizontal,
  Maximize2,
  MoveDiagonal2,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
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

const POS_STORAGE_KEY = 'twingbox_mini_player_pos';
const WIDTH_STORAGE_KEY = 'twingbox_mini_player_width';
const SEEK_STEP_KEY = 'twingbox_seek_step';
const MIN_WIDTH = 196;
const DEFAULT_WIDTH_MOBILE = 280;
const DEFAULT_WIDTH_DESKTOP = 328;

function getMaxWidth(): number {
  if (typeof window === 'undefined') return 480;
  return Math.max(MIN_WIDTH, Math.min(540, window.innerWidth - 16));
}

function clampWidth(w: number): number {
  return Math.round(Math.min(getMaxWidth(), Math.max(MIN_WIDTH, w)));
}

function loadSavedWidth(): number {
  const fallback =
    typeof window !== 'undefined' && window.innerWidth < 640
      ? DEFAULT_WIDTH_MOBILE
      : DEFAULT_WIDTH_DESKTOP;
  try {
    const raw = localStorage.getItem(WIDTH_STORAGE_KEY);
    if (!raw) return clampWidth(fallback);
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= MIN_WIDTH) return clampWidth(parsed);
  } catch {
    // ignore storage errors
  }
  return clampWidth(fallback);
}

function loadSavedSeekStep(): 5 | 10 {
  try {
    const raw = localStorage.getItem(SEEK_STEP_KEY);
    if (raw === '5') return 5;
  } catch {
    // ignore
  }
  return 10;
}

function clampPosition(x: number, y: number, width: number, height: number): Pos {
  if (typeof window === 'undefined') return { x, y };
  const minX = 8;
  const maxX = Math.max(minX, window.innerWidth - width - 8);
  const minY = 60;
  const bottomReserve = 68;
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
    if (
      typeof parsed.x === 'number' &&
      typeof parsed.y === 'number' &&
      Number.isFinite(parsed.x) &&
      Number.isFinite(parsed.y)
    ) {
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
  const seekBarRef = useRef<HTMLDivElement | null>(null);
  const [playing, setPlaying] = useState(true);
  const [muted, setMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(startAtSec || 0);
  const [duration, setDuration] = useState(video.durationSec || 0);
  const [bufferedPct, setBufferedPct] = useState(0);
  const [width, setWidth] = useState<number>(() => loadSavedWidth());
  const [pos, setPos] = useState<Pos | null>(() => loadSavedPos());
  const [dragging, setDragging] = useState(false);
  const [resizing, setResizing] = useState(false);
  const [scrubbing, setScrubbing] = useState(false);
  const [seekStep, setSeekStep] = useState<5 | 10>(() => loadSavedSeekStep());
  const [skipBadge, setSkipBadge] = useState<{ side: 'left' | 'right'; label: string } | null>(null);

  const skipTimerRef = useRef<number | null>(null);
  const tapTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<{ time: number; side: 'left' | 'right' } | null>(null);

  // Track active pointers for smooth 2-finger pinch-to-resize
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStateRef = useRef<{
    startDist: number;
    startWidth: number;
    centerX: number;
    centerY: number;
    startHeight: number;
  } | null>(null);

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

  const resizeStateRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startWidth: number;
    startRight: number;
    startTop: number;
    startBottom: number;
  } | null>(null);

  const suppressClickRef = useRef(false);

  const watchMatch = /^\/watch\/([^/]+)/.exec(currentPath);
  const activeWatchId = watchMatch ? decodeURIComponent(watchMatch[1]) : null;
  const hiddenByRoute =
    activeWatchId === video.videoId ||
    currentPath.startsWith('/admin') ||
    currentPath.startsWith('/shorts');

  const persistWidth = useCallback((nextW: number) => {
    try {
      localStorage.setItem(WIDTH_STORAGE_KEY, String(clampWidth(nextW)));
    } catch {
      // ignore
    }
  }, []);

  const persistPos = useCallback((nextPos: Pos) => {
    try {
      sessionStorage.setItem(POS_STORAGE_KEY, JSON.stringify(nextPos));
    } catch {
      // ignore
    }
  }, []);

  const reclamp = useCallback(() => {
    setWidth((prevW) => {
      const clampedW = clampWidth(prevW);
      setPos((prev) => {
        if (!prev) return prev;
        const rect = containerRef.current?.getBoundingClientRect();
        const h = rect?.height || Math.round((clampedW * 9) / 16) + 74;
        const clamped = clampPosition(prev.x, prev.y, clampedW, h);
        return clamped.x === prev.x && clamped.y === prev.y ? prev : clamped;
      });
      return clampedW;
    });
  }, []);

  useEffect(() => {
    if (hiddenByRoute) return;
    reclamp();
    window.addEventListener('resize', reclamp);
    return () => window.removeEventListener('resize', reclamp);
  }, [hiddenByRoute, reclamp]);

  useEffect(() => {
    return () => {
      if (skipTimerRef.current) window.clearTimeout(skipTimerRef.current);
      if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
    };
  }, []);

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

  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;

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

  const seekBy = (delta: number) => {
    const el = videoRef.current;
    if (!el) return;
    const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : duration;
    const next = Math.max(0, Math.min(dur || el.currentTime + Math.max(0, delta), el.currentTime + delta));
    try {
      el.currentTime = next;
    } catch {
      // ignore before metadata
    }
    setCurrentTime(next);
    if (skipTimerRef.current) window.clearTimeout(skipTimerRef.current);
    setSkipBadge({
      side: delta < 0 ? 'left' : 'right',
      label: `${delta < 0 ? '-' : '+'}${Math.abs(delta)}s`,
    });
    skipTimerRef.current = window.setTimeout(() => setSkipBadge(null), 650);
  };

  const cycleSeekStep = () => {
    const next: 5 | 10 = seekStep === 10 ? 5 : 10;
    setSeekStep(next);
    try {
      localStorage.setItem(SEEK_STEP_KEY, String(next));
    } catch {
      // ignore
    }
  };

  const toggleMute = () => {
    const el = videoRef.current;
    if (!el) return;
    el.muted = !el.muted;
    setMuted(el.muted);
  };

  const seekFromClientX = (clientX: number) => {
    const bar = seekBarRef.current;
    const el = videoRef.current;
    if (!bar || !el) return;
    const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : duration;
    if (!dur || dur <= 0) return;
    const rect = bar.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / Math.max(1, rect.width)));
    const target = ratio * dur;
    try {
      el.currentTime = target;
    } catch {
      // ignore
    }
    setCurrentTime(target);
  };

  const handleSeekPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    setScrubbing(true);
    seekFromClientX(e.clientX);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const handleSeekPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!scrubbing) return;
    e.stopPropagation();
    seekFromClientX(e.clientX);
  };

  const handleSeekPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
    setScrubbing(false);
  };

  const handleResizePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    resizeStateRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startWidth: rect.width,
      startRight: rect.right,
      startTop: rect.top,
      startBottom: rect.bottom,
    };
    setResizing(true);
    suppressClickRef.current = true;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const handleResizePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = resizeStateRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    e.stopPropagation();
    e.preventDefault();
    // Handle sits at top-left corner so dragging outward (up/left) enlarges, inward shrinks!
    const dx = st.startClientX - e.clientX;
    const dy = st.startClientY - e.clientY;
    const delta = (dx + dy * 1.15) * 0.85;
    const nextW = clampWidth(st.startWidth + delta);
    const estH = Math.round((nextW * 9) / 16) + 74;
    const nextX = st.startRight - nextW;
    const nextY = st.startBottom - estH;
    setWidth(nextW);
    setPos(clampPosition(nextX, nextY, nextW, estH));
  };

  const handleResizePointerEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = resizeStateRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    e.stopPropagation();
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
    const finalEl = containerRef.current;
    if (finalEl) {
      const r = finalEl.getBoundingClientRect();
      persistWidth(r.width);
      persistPos(clampPosition(r.left, r.top, r.width, r.height));
    }
    resizeStateRef.current = null;
    setResizing(false);
    window.setTimeout(() => {
      suppressClickRef.current = false;
    }, 80);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if ((e.target as HTMLElement).closest('button, [data-seek-bar]')) return;

    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();

    // Two-finger pinch gesture -> resize with fingers!
    if (activePointersRef.current.size === 2) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      pinchStateRef.current = {
        startDist: Math.max(20, dist),
        startWidth: rect.width,
        startHeight: rect.height,
        centerX: rect.left + rect.width / 2,
        centerY: rect.top + rect.height / 2,
      };
      dragStateRef.current = null;
      setDragging(false);
      setResizing(true);
      suppressClickRef.current = true;
      return;
    }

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
      // ignore
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (pinchStateRef.current && activePointersRef.current.size >= 2) {
      e.preventDefault();
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const scale = dist / pinchStateRef.current.startDist;
      const nextW = clampWidth(pinchStateRef.current.startWidth * scale);
      const nextH = Math.round((nextW * 9) / 16) + 74;
      const nextPos = clampPosition(
        pinchStateRef.current.centerX - nextW / 2,
        pinchStateRef.current.centerY - nextH / 2,
        nextW,
        nextH
      );
      setWidth(nextW);
      setPos(nextPos);
      return;
    }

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
    activePointersRef.current.delete(e.pointerId);
    if (pinchStateRef.current && activePointersRef.current.size < 2) {
      const el = containerRef.current;
      if (el) {
        const r = el.getBoundingClientRect();
        persistWidth(r.width);
        persistPos(clampPosition(r.left, r.top, r.width, r.height));
      }
      pinchStateRef.current = null;
      setResizing(false);
    }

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
      persistPos(next);
    }
    dragStateRef.current = null;
    setDragging(false);
  };

  const handleVideoClick = (e: React.MouseEvent<HTMLVideoElement>) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
    const side: 'left' | 'right' = relX < 0.5 ? 'left' : 'right';
    const now = Date.now();
    if (lastTapRef.current && lastTapRef.current.side === side && now - lastTapRef.current.time < 280) {
      if (tapTimerRef.current) {
        window.clearTimeout(tapTimerRef.current);
        tapTimerRef.current = null;
      }
      lastTapRef.current = null;
      seekBy(side === 'left' ? -seekStep : seekStep);
      return;
    }
    lastTapRef.current = { time: now, side };
    if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
    tapTimerRef.current = window.setTimeout(() => {
      togglePlay();
      lastTapRef.current = null;
    }, 240);
  };

  const handleExpandClick = () => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    onExpand(video.videoId, videoRef.current?.currentTime || currentTime);
  };

  const containerStyle: React.CSSProperties = {
    width: `${width}px`,
    ...(pos ? { left: `${pos.x}px`, top: `${pos.y}px`, right: 'auto', bottom: 'auto' } : {}),
  };

  return (
    <div
      ref={containerRef}
      style={containerStyle}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      className={`fixed ${
        pos ? '' : 'bottom-[68px] right-3 sm:right-5'
      } z-40 rounded-2xl overflow-hidden bg-neutral-950 text-white shadow-2xl border select-none touch-none ${
        dragging || resizing
          ? 'border-rose-500/80 shadow-rose-950/40 cursor-grabbing'
          : 'border-white/15 cursor-grab'
      }`}
      aria-label="Resizable mini player"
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
          onTimeUpdate={(e) => {
            if (!scrubbing) setCurrentTime(e.currentTarget.currentTime);
            const el = e.currentTarget;
            if (el.buffered.length > 0 && el.duration > 0) {
              setBufferedPct(Math.min(100, (el.buffered.end(el.buffered.length - 1) / el.duration) * 100));
            }
          }}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          className="w-full h-full object-contain pointer-events-auto"
        />

        {/* Top-left resize handle (drag to grow/shrink smoothly on mobile & desktop!) */}
        <button
          type="button"
          onPointerDown={handleResizePointerDown}
          onPointerMove={handleResizePointerMove}
          onPointerUp={handleResizePointerEnd}
          onPointerCancel={handleResizePointerEnd}
          title="Drag to resize"
          aria-label="Resize mini player"
          className="absolute top-1 left-1 z-20 w-8 h-8 rounded-full bg-black/70 hover:bg-rose-600 text-white/95 flex items-center justify-center cursor-nwse-resize touch-none"
        >
          <MoveDiagonal2 className="w-3.5 h-3.5" />
        </button>

        {/* Subtle drag indicator next to resize handle */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-2 left-10 px-1.5 py-0.5 rounded-full bg-black/50 backdrop-blur-sm flex items-center text-white/75"
        >
          <GripHorizontal className="w-3 h-3" />
        </div>

        {/* Top-right overlay actions */}
        <div className="absolute top-1.5 right-1.5 z-20 flex items-center gap-1">
          <button
            type="button"
            onClick={() => void toggleVideoPiP(videoRef.current)}
            title="Picture-in-Picture"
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

        {/* Double-tap seek feedback badge */}
        {skipBadge && (
          <div
            className={`pointer-events-none absolute top-1/2 -translate-y-1/2 z-20 px-2.5 py-1 rounded-full bg-black/80 text-white text-xs font-bold font-mono shadow-lg ${
              skipBadge.side === 'left' ? 'left-4' : 'right-4'
            }`}
          >
            {skipBadge.label}
          </div>
        )}

        {/* Center play toggle when paused */}
        {!playing && (
          <button
            type="button"
            onClick={() => togglePlay()}
            aria-label="Play"
            className="absolute inset-0 m-auto w-11 h-11 rounded-full bg-black/70 hover:bg-rose-600 flex items-center justify-center cursor-pointer z-10"
          >
            <Play className="w-5 h-5 ml-0.5" fill="currentColor" />
          </button>
        )}
      </div>

      {/* Interactive finger-friendly Seek / Scrub Bar */}
      <div
        ref={seekBarRef}
        data-seek-bar="true"
        onPointerDown={handleSeekPointerDown}
        onPointerMove={handleSeekPointerMove}
        onPointerUp={handleSeekPointerUp}
        onPointerCancel={handleSeekPointerUp}
        className="relative h-5 px-2 bg-[#141416] flex items-center cursor-pointer touch-none"
        role="slider"
        aria-label="Seek video"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration || 0)}
        aria-valuenow={Math.round(currentTime || 0)}
      >
        <div className="relative w-full h-1.5 rounded-full bg-white/25 overflow-hidden">
          <div className="absolute inset-y-0 left-0 bg-white/40" style={{ width: `${bufferedPct}%` }} />
          <div className="absolute inset-y-0 left-0 bg-rose-600" style={{ width: `${progressPct}%` }} />
        </div>
        <div
          className={`pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-rose-500 border-2 border-white shadow transition-transform ${
            scrubbing ? 'scale-125' : ''
          }`}
          style={{ left: `calc(8px + (100% - 16px) * ${progressPct / 100})` }}
        />
      </div>

      {/* Compact YouTube-style Playback & Skip Controls */}
      <div className="px-2 pb-2 pt-0.5 flex items-center justify-between gap-1 bg-[#141416]">
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => seekBy(-seekStep)}
            title={`Back ${seekStep}s`}
            aria-label={`Rewind ${seekStep} seconds`}
            className="h-7 px-1.5 rounded-full hover:bg-white/10 flex items-center gap-0.5 text-[10px] font-bold font-mono cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{seekStep}</span>
          </button>
          <button
            type="button"
            onClick={togglePlay}
            className="w-7 h-7 rounded-full hover:bg-white/10 flex items-center justify-center shrink-0 cursor-pointer"
            aria-label={playing ? 'Pause' : 'Play'}
          >
            {playing ? (
              <Pause className="w-4 h-4" fill="currentColor" />
            ) : (
              <Play className="w-4 h-4 ml-0.5" fill="currentColor" />
            )}
          </button>
          <button
            type="button"
            onClick={() => seekBy(seekStep)}
            title={`Forward ${seekStep}s`}
            aria-label={`Forward ${seekStep} seconds`}
            className="h-7 px-1.5 rounded-full hover:bg-white/10 flex items-center gap-0.5 text-[10px] font-bold font-mono cursor-pointer"
          >
            <span>{seekStep}</span>
            <RotateCw className="w-3.5 h-3.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={handleExpandClick}
          className="flex-1 min-w-0 text-left px-1 cursor-pointer"
        >
          <p className="text-[11px] font-semibold truncate">{video.title}</p>
          <p className="text-[9.5px] font-mono tabular-nums text-neutral-400 truncate">
            {formatDuration(currentTime)} / {formatDuration(duration)}
          </p>
        </button>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={cycleSeekStep}
            title="Switch 5s / 10s skip"
            aria-label="Toggle skip interval"
            className="h-6 px-1.5 rounded-md bg-white/10 hover:bg-white/20 text-[9.5px] font-mono font-bold cursor-pointer"
          >
            {seekStep}s
          </button>
          <button
            type="button"
            onClick={toggleMute}
            className="w-7 h-7 rounded-full hover:bg-white/10 flex items-center justify-center shrink-0 cursor-pointer"
            aria-label={muted ? 'Unmute' : 'Mute'}
          >
            {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>
    </div>
  );
};
