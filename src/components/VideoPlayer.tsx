import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Captions,
  Check,
  ChevronLeft,
  ChevronRight,
  FastForward,
  Gauge,
  Loader2,
  Maximize2,
  Minimize2,
  PanelBottomClose,
  Pause,
  PictureInPicture2,
  Play,
  RectangleHorizontal,
  RotateCcw,
  RotateCw,
  Settings,
  SlidersHorizontal,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { getActiveChapter, type VideoChapter } from '../lib/chapters';
import { formatDuration } from '../lib/format';
import { attachMediaSession, toggleVideoPiP } from '../lib/mediaSession';
import { getVideoFilterClass } from '../lib/videoFilters';

export interface VideoQualitySource {
  label: string;
  height: number;
  src: string;
  sizeBytes?: number;
}

function formatMbHint(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '';
  const mb = bytes / (1024 * 1024);
  return mb >= 10 ? `${Math.round(mb)} MB` : `${mb.toFixed(1)} MB`;
}

function pickAdaptiveSource(sortedAsc: VideoQualitySource[]): VideoQualitySource | null {
  if (sortedAsc.length === 0) return null;
  if (sortedAsc.length === 1) return sortedAsc[0];

  const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & {
    connection?: { effectiveType?: string; downlink?: number; saveData?: boolean };
  }) : null;
  const conn = nav?.connection;
  const saveData = Boolean(conn?.saveData);
  const eff = String(conn?.effectiveType || '').toLowerCase();
  const downlink = Number(conn?.downlink || 0);
  const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;

  let targetMaxHeight = isMobile ? 480 : 720;
  if (saveData || eff === 'slow-2g' || eff === '2g' || (downlink > 0 && downlink < 0.7)) {
    targetMaxHeight = 240;
  } else if (eff === '3g' || (downlink > 0 && downlink < 1.5)) {
    targetMaxHeight = 360;
  } else if (downlink > 0 && downlink < 3.0) {
    targetMaxHeight = 480;
  } else if (eff === '4g' && !isMobile && (downlink === 0 || downlink >= 6.0)) {
    targetMaxHeight = 1080;
  } else if (eff === '4g') {
    targetMaxHeight = isMobile ? 720 : 720;
  }

  // Pick the highest available rendition <= targetMaxHeight, or the lowest if all are higher
  const candidates = sortedAsc.filter((s) => s.height <= targetMaxHeight);
  return candidates.length > 0 ? candidates[candidates.length - 1] : sortedAsc[0];
}

export type VideoQualityStatus = 'idle' | 'processing' | 'ready' | 'failed' | 'unavailable';

interface VideoPlayerProps {
  src: string;
  sources?: VideoQualitySource[];
  qualityStatus?: VideoQualityStatus;
  onRetryQualities?: () => void;
  poster?: string;
  title: string;
  channelName?: string;
  subtitleUrl?: string;
  startAtSec?: number;
  isTheater?: boolean;
  autoplay?: boolean;
  onToggleAutoplay?: () => void;
  lang?: 'bn' | 'en';
  canReupload?: boolean;
  filterPreset?: string;
  overlayText?: string;
  chapters?: VideoChapter[];
  seekRequest?: { sec: number; nonce: number } | null;
  onReupload?: () => void;
  onToggleTheater?: () => void;
  onMinimize?: (currentSec: number) => void;
  onEnded?: () => void;
  onProgress?: (sec: number) => void;
  onPlaybackState?: (state: { playing: boolean; currentTime: number }) => void;
  onWatchTimeDelta?: (deltaSec: number, durationSec: number) => void;
}

function formatQualityLabel(height: number): string {
  if (!height || !Number.isFinite(height) || height <= 0) return '';
  if (height >= 2000) return '2160p';
  if (height >= 1350) return '1440p';
  if (height >= 1000) return '1080p';
  if (height >= 680) return '720p';
  if (height >= 440) return '480p';
  if (height >= 330) return '360p';
  if (height >= 220) return '240p';
  if (height >= 120) return '144p';
  return `${Math.round(height)}p`;
}

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const SEEK_STEP_KEY = 'twingbox_seek_step';

function loadSavedSeekStep(): 5 | 10 {
  try {
    const raw = localStorage.getItem(SEEK_STEP_KEY);
    if (raw === '5') return 5;
  } catch {
    // ignore
  }
  return 10;
}

export const VideoPlayer: React.FC<VideoPlayerProps> = ({
  src,
  sources,
  qualityStatus = 'idle',
  onRetryQualities,
  poster,
  title,
  channelName,
  subtitleUrl,
  startAtSec = 0,
  isTheater = false,
  autoplay,
  onToggleAutoplay,
  lang = 'bn',
  canReupload = false,
  filterPreset,
  overlayText,
  chapters = [],
  seekRequest,
  onReupload,
  onToggleTheater,
  onMinimize,
  onEnded,
  onProgress,
  onPlaybackState,
  onWatchTimeDelta,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const seekBarRef = useRef<HTMLDivElement | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const skipTimerRef = useRef<number | null>(null);
  const tapTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<{ time: number; side: 'left' | 'right' } | null>(null);
  const lastReportedRef = useRef<number>(0);
  const appliedStartRef = useRef<string>('');
  const lastTickTimeRef = useRef<number | null>(null);
  const pendingWatchDeltaRef = useRef<number>(0);
  const durationRef = useRef<number>(0);
  const onWatchTimeDeltaRef = useRef(onWatchTimeDelta);
  onWatchTimeDeltaRef.current = onWatchTimeDelta;

  const flushWatchDelta = useCallback(() => {
    const fn = onWatchTimeDeltaRef.current;
    if (!fn) return;
    const delta = pendingWatchDeltaRef.current;
    if (delta >= 0.5) {
      pendingWatchDeltaRef.current = 0;
      fn(Math.min(15, delta), durationRef.current);
    }
  }, []);

  useEffect(() => {
    return () => {
      const fn = onWatchTimeDeltaRef.current;
      const delta = pendingWatchDeltaRef.current;
      if (fn && delta >= 0.5) {
        pendingWatchDeltaRef.current = 0;
        fn(Math.min(15, delta), durationRef.current);
      }
    };
  }, [src]);

  const autoRetryTimerRef = useRef<number | null>(null);
  const autoRetryCountRef = useRef<number>(0);
  const stallTimerRef = useRef<number | null>(null);
  const pendingResumeTimeRef = useRef<number | null>(null);
  const pendingShouldPlayRef = useRef<boolean>(true);
  const lastVolumeRef = useRef<number>(1);
  const settingsBtnRef = useRef<HTMLButtonElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [mediaError, setMediaError] = useState<'missing' | 'decode' | 'network' | null>(null);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedPct, setBufferedPct] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [showControls, setShowControls] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [captionsOn, setCaptionsOn] = useState(Boolean(subtitleUrl));
  const [scrubbing, setScrubbing] = useState(false);
  const [seekStep, setSeekStep] = useState<5 | 10>(() => loadSavedSeekStep());
  const [skipBadge, setSkipBadge] = useState<{ side: 'left' | 'right'; label: string } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsView, setSettingsView] = useState<'main' | 'speed' | 'quality' | 'skip'>('main');
  const [popoverPos, setPopoverPos] = useState<{ right: number; bottom: number } | null>(null);
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );
  const [activeSrc, setActiveSrc] = useState(src);
  const [selectedQuality, setSelectedQuality] = useState<string>('auto');
  const [autoQualityLabel, setAutoQualityLabel] = useState<string>('');
  const [detectedHeight, setDetectedHeight] = useState<number>(0);
  const [qualityToast, setQualityToast] = useState<string | null>(null);
  const qualityToastTimerRef = useRef<number | null>(null);

  const realSources = [...(sources || [])]
    .filter((s) => s.src && s.height > 0)
    .sort((a, b) => a.height - b.height);
  const hasMultipleRealSources = realSources.length >= 2;
  const detectedQualityLabel = autoQualityLabel || formatQualityLabel(detectedHeight);

  const showQualityToast = useCallback((label: string) => {
    if (qualityToastTimerRef.current) window.clearTimeout(qualityToastTimerRef.current);
    setQualityToast(label);
    qualityToastTimerRef.current = window.setTimeout(() => {
      setQualityToast(null);
    }, 1800);
  }, []);

  useEffect(() => {
    const onResize = () => setIsMobileViewport(window.innerWidth < 640);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const closeSettings = useCallback(() => {
    setSettingsOpen(false);
    setSettingsView('main');
  }, []);

  const toggleSettings = useCallback(() => {
    setSettingsOpen((prev) => {
      if (prev) {
        setSettingsView('main');
        return false;
      }
      setSettingsView('main');
      const rect = settingsBtnRef.current?.getBoundingClientRect();
      if (rect && typeof window !== 'undefined') {
        const right = Math.max(12, window.innerWidth - rect.right);
        const bottom = Math.max(16, window.innerHeight - rect.top + 10);
        setPopoverPos({ right, bottom });
      }
      return true;
    });
  }, []);

  useEffect(() => {
    if (!settingsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeSettings();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [closeSettings, settingsOpen]);

  // Sync activeSrc when the video's primary src prop changes
  useEffect(() => {
    setActiveSrc(src);
    setSelectedQuality('auto');
    setAutoQualityLabel('');
    setDetectedHeight(0);
    closeSettings();
    autoRetryCountRef.current = 0;
    pendingResumeTimeRef.current = null;
    pendingShouldPlayRef.current = true;
    if (autoRetryTimerRef.current) {
      window.clearTimeout(autoRetryTimerRef.current);
      autoRetryTimerRef.current = null;
    }
    if (stallTimerRef.current) {
      window.clearTimeout(stallTimerRef.current);
      stallTimerRef.current = null;
    }
  }, [closeSettings, src]);

  const switchSourceSmoothly = useCallback((nextSrc: string) => {
    if (!nextSrc || nextSrc === activeSrc) return;
    const v = videoRef.current;
    if (v && Number.isFinite(v.currentTime) && v.currentTime > 0) {
      pendingResumeTimeRef.current = v.currentTime;
      pendingShouldPlayRef.current = !v.paused;
    }
    setBuffering(true);
    setActiveSrc(nextSrc);
  }, [activeSrc]);

  const applyAdaptiveAutoQuality = useCallback(() => {
    if (selectedQuality !== 'auto' || realSources.length < 2) return;
    const picked = pickAdaptiveSource(realSources);
    if (!picked) return;
    setAutoQualityLabel(picked.label);
    if (picked.src !== activeSrc) {
      switchSourceSmoothly(picked.src);
    }
  }, [activeSrc, realSources, selectedQuality, switchSourceSmoothly]);

  // Apply adaptive Auto quality whenever real renditions arrive or network speed changes
  const realSourcesKey = realSources.map((s) => `${s.height}:${s.src}`).join('|');
  useEffect(() => {
    if (selectedQuality !== 'auto' || realSources.length < 2) return;
    applyAdaptiveAutoQuality();

    const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & {
      connection?: { addEventListener?: (t: string, cb: () => void) => void; removeEventListener?: (t: string, cb: () => void) => void };
    }) : null;
    const conn = nav?.connection;
    if (!conn?.addEventListener) return;
    const onConnChange = () => applyAdaptiveAutoQuality();
    conn.addEventListener('change', onConnChange);
    return () => {
      conn.removeEventListener?.('change', onConnChange);
    };
  }, [applyAdaptiveAutoQuality, realSources.length, realSourcesKey, selectedQuality]);

  const handleSelectQuality = (nextLabel: string, nextSrc: string) => {
    setSelectedQuality(nextLabel);
    closeSettings();
    if (nextLabel === 'auto' && realSources.length >= 2) {
      const picked = pickAdaptiveSource(realSources);
      if (picked) {
        setAutoQualityLabel(picked.label);
        showQualityToast(`${lang === 'bn' ? 'অটো' : 'Auto'} (${picked.label})`);
        switchSourceSmoothly(picked.src);
        return;
      }
    }
    setAutoQualityLabel('');
    if (nextLabel === 'auto') {
      showQualityToast(lang === 'bn' ? 'অটো' : 'Auto');
    } else {
      showQualityToast(nextLabel);
    }
    switchSourceSmoothly(nextSrc);
  };

  useEffect(() => {
    setMediaError(null);
    setPlaying(false);
    setBuffering(false);
    if (pendingResumeTimeRef.current === null) {
      setCurrentTime(0);
      setDuration(0);
      setBufferedPct(0);
      lastTickTimeRef.current = null;
      pendingWatchDeltaRef.current = 0;
      durationRef.current = 0;
    }

    // Immediately attempt playback when opening or switching videos (like YouTube)
    const v = videoRef.current;
    if (!v || !activeSrc) return;
    v.load();
    if (!pendingShouldPlayRef.current) return;
    const playPromise = v.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        // Fallback: muted autoplay if mobile browser blocks unmuted autoplay on navigation
        if (!v.isConnected) return;
        v.muted = true;
        setMuted(true);
        void v.play().catch(() => {});
      });
    }
  }, [activeSrc]);

  useEffect(() => {
    if (!seekRequest || !videoRef.current) return;
    const target = Math.max(0, Math.min(durationRef.current || seekRequest.sec, seekRequest.sec));
    videoRef.current.currentTime = target;
    setCurrentTime(target);
    void videoRef.current.play().catch(() => {});
    setShowControls(true);
  }, [seekRequest]);

  const diagnoseMediaFailure = useCallback(async (videoEl: HTMLVideoElement | null) => {
    // Graceful fallback: if a manually or automatically chosen quality rendition fails,
    // immediately revert to the primary video source instead of showing a fatal error.
    if (src && activeSrc && activeSrc !== src) {
      if (videoEl && Number.isFinite(videoEl.currentTime) && videoEl.currentTime > 0) {
        pendingResumeTimeRef.current = videoEl.currentTime;
        pendingShouldPlayRef.current = true;
      }
      setSelectedQuality('auto');
      setAutoQualityLabel('');
      setBuffering(true);
      setActiveSrc(src);
      showQualityToast(lang === 'bn' ? 'মূল কোয়ালিটিতে ফিরে গেছে' : 'Switched to original quality');
      return;
    }

    setPlaying(false);
    setBuffering(false);
    if (!activeSrc) {
      setMediaError('missing');
      return;
    }
    if (activeSrc.startsWith('/api/media/')) {
      try {
        const res = await fetch(activeSrc, { method: 'HEAD' });
        if (res.status === 404 || res.status === 410) {
          setMediaError('missing');
          return;
        }
      } catch {
        // Auto-retry once on transient network hiccup before showing error UI
        if (autoRetryCountRef.current < 1 && videoEl) {
          autoRetryCountRef.current += 1;
          pendingResumeTimeRef.current = videoEl.currentTime || 0;
          setBuffering(true);
          autoRetryTimerRef.current = window.setTimeout(() => {
            if (!videoRef.current) return;
            videoRef.current.load();
            void videoRef.current.play().catch(() => {});
          }, 1200);
          return;
        }
        setMediaError('network');
        return;
      }
    }
    const errCode = videoEl?.error?.code;
    if (errCode === MediaError.MEDIA_ERR_NETWORK) {
      if (autoRetryCountRef.current < 1 && videoEl) {
        autoRetryCountRef.current += 1;
        pendingResumeTimeRef.current = videoEl.currentTime || 0;
        setBuffering(true);
        autoRetryTimerRef.current = window.setTimeout(() => {
          if (!videoRef.current) return;
          videoRef.current.load();
          void videoRef.current.play().catch(() => {});
        }, 1200);
        return;
      }
      setMediaError('network');
    } else if (errCode === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED) {
      setMediaError('missing');
    } else {
      setMediaError('decode');
    }
  }, [activeSrc, lang, showQualityToast, src]);

  const bumpControls = useCallback(() => {
    setShowControls(true);
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(() => {
      if (videoRef.current && !videoRef.current.paused) {
        setShowControls(false);
      }
    }, 2800);
  }, []);

  useEffect(() => {
    setCaptionsOn(Boolean(subtitleUrl));
  }, [subtitleUrl]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v || !v.textTracks || v.textTracks.length === 0) return;
    for (let i = 0; i < v.textTracks.length; i += 1) {
      v.textTracks[i].mode = captionsOn ? 'showing' : 'hidden';
    }
  }, [captionsOn, subtitleUrl]);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => {
      document.removeEventListener('fullscreenchange', onFs);
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
      if (skipTimerRef.current) window.clearTimeout(skipTimerRef.current);
      if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
      if (autoRetryTimerRef.current) window.clearTimeout(autoRetryTimerRef.current);
      if (stallTimerRef.current) window.clearTimeout(stallTimerRef.current);
      if (qualityToastTimerRef.current) window.clearTimeout(qualityToastTimerRef.current);
    };
  }, []);

  // Auto-diagnose if a video stalls at 0:00 indefinitely (e.g. missing/unreachable media file on live server)
  useEffect(() => {
    if (stallTimerRef.current) {
      window.clearTimeout(stallTimerRef.current);
      stallTimerRef.current = null;
    }
    if (buffering && !mediaError && activeSrc) {
      stallTimerRef.current = window.setTimeout(() => {
        const v = videoRef.current;
        if (v && v.readyState < 2 && v.currentTime === 0) {
          void diagnoseMediaFailure(v);
        }
      }, 18000);
    }
    return () => {
      if (stallTimerRef.current) {
        window.clearTimeout(stallTimerRef.current);
        stallTimerRef.current = null;
      }
    };
  }, [activeSrc, buffering, diagnoseMediaFailure, mediaError]);

  useEffect(() => {
    return attachMediaSession(videoRef.current, {
      title,
      artist: channelName,
      artworkUrl: poster,
    });
  }, [src, title, channelName, poster]);

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v || mediaError) return;
    if (v.paused) {
      void v.play().catch(() => {
        if (v.error || v.networkState === HTMLMediaElement.NETWORK_NO_SOURCE) {
          void diagnoseMediaFailure(v);
        }
      });
    } else {
      v.pause();
    }
    bumpControls();
  }, [bumpControls, diagnoseMediaFailure, mediaError]);

  const seekBy = useCallback(
    (delta: number) => {
      const v = videoRef.current;
      if (!v) return;
      const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : durationRef.current;
      const next = Math.max(0, Math.min(dur || v.currentTime + Math.max(0, delta), v.currentTime + delta));
      try {
        v.currentTime = next;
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
      bumpControls();
    },
    [bumpControls]
  );

  const updateSeekStep = useCallback((next: 5 | 10) => {
    setSeekStep(next);
    try {
      localStorage.setItem(SEEK_STEP_KEY, String(next));
    } catch {
      // ignore
    }
    bumpControls();
  }, [bumpControls]);

  const applyVolume = useCallback((rawVal: number) => {
    const val = Math.min(1, Math.max(0, Number.isFinite(rawVal) ? rawVal : 1));
    setVolume(val);
    if (val > 0) lastVolumeRef.current = val;
    const v = videoRef.current;
    if (v) {
      try {
        v.volume = val;
      } catch {
        // iOS Safari keeps volume hardware-controlled
      }
      v.muted = val === 0;
    }
    setMuted(val === 0);
    bumpControls();
  }, [bumpControls]);

  const toggleMute = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.muted || volume === 0) {
      const restore = lastVolumeRef.current > 0 ? lastVolumeRef.current : 1;
      v.muted = false;
      try {
        v.volume = restore;
      } catch {
        // ignore read-only volume
      }
      setVolume(restore);
      setMuted(false);
    } else {
      lastVolumeRef.current = volume > 0 ? volume : 1;
      v.muted = true;
      setMuted(true);
    }
    bumpControls();
  }, [bumpControls, volume]);

  const toggleFullscreen = useCallback(async () => {
    const el = containerRef.current;
    if (!el) return;
    try {
      if (!document.fullscreenElement) await el.requestFullscreen();
      else await document.exitFullscreen();
    } catch {
      // ignore unsupported
    }
  }, []);

  const togglePiP = useCallback(async () => {
    await toggleVideoPiP(videoRef.current);
  }, []);

  const cycleSpeed = () => {
    const idx = SPEEDS.indexOf(speed);
    const next = SPEEDS[(idx + 1) % SPEEDS.length];
    setSpeed(next);
    if (videoRef.current) videoRef.current.playbackRate = next;
    bumpControls();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const k = e.key.toLowerCase();
      if (e.code === 'Space' || k === 'k') {
        e.preventDefault();
        togglePlay();
      } else if (k === 'm') {
        toggleMute();
      } else if (k === 'f') {
        void toggleFullscreen();
      } else if (k === 't' && onToggleTheater) {
        onToggleTheater();
      } else if (k === 'c' && subtitleUrl) {
        setCaptionsOn((prev) => !prev);
      } else if (e.key === 'ArrowRight' || k === 'l') {
        seekBy(seekStep);
      } else if (e.key === 'ArrowLeft' || k === 'j') {
        seekBy(-seekStep);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onToggleTheater, seekBy, seekStep, subtitleUrl, toggleFullscreen, toggleMute, togglePlay]);

  const seekFromClientX = (clientX: number) => {
    const bar = seekBarRef.current;
    const v = videoRef.current;
    if (!bar || !v) return;
    const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : durationRef.current;
    if (!dur || dur <= 0) return;
    const rect = bar.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / Math.max(1, rect.width)));
    const target = ratio * dur;
    try {
      v.currentTime = target;
    } catch {
      // ignore
    }
    setCurrentTime(target);
    bumpControls();
  };

  const handleVideoSurfaceClick = (e: React.MouseEvent<HTMLVideoElement>) => {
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
    }, 230);
  };

  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;
  const activeChapter = getActiveChapter(chapters, currentTime);
  const displayVolumePct = Math.round((muted ? 0 : volume) * 100);
  const speedDisplayLabel = speed === 1 ? (lang === 'bn' ? 'স্বাভাবিক' : 'Normal') : `${speed}x`;
  const qualityDisplayLabel =
    selectedQuality === 'auto'
      ? detectedQualityLabel
        ? `${lang === 'bn' ? 'অটো' : 'Auto'} (${detectedQualityLabel})`
        : lang === 'bn'
          ? 'অটো'
          : 'Auto'
      : selectedQuality;

  const renderSettingsContent = (isSheet: boolean) => {
    const rowCls = `w-full px-3.5 ${isSheet ? 'py-3 text-[14px]' : 'py-2.5 text-[12.5px]'} rounded-lg hover:bg-white/10 active:bg-white/15 flex items-center justify-between gap-3 transition-colors cursor-pointer`;

    if (settingsView === 'speed') {
      return (
        <div>
          <button
            type="button"
            onClick={() => setSettingsView('main')}
            className="w-full px-3 py-2.5 mb-1 border-b border-white/10 flex items-center gap-2 text-white font-semibold text-[13px] hover:bg-white/10 rounded-t-lg cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4 shrink-0" />
            <span>{lang === 'bn' ? 'প্লেব্যাক স্পিড' : 'Playback speed'}</span>
          </button>
          <div className="space-y-0.5 py-1">
            {SPEEDS.map((sp) => (
              <button
                key={sp}
                type="button"
                onClick={() => {
                  setSpeed(sp);
                  if (videoRef.current) videoRef.current.playbackRate = sp;
                  closeSettings();
                }}
                className={rowCls}
              >
                <span className="flex items-center gap-2.5">
                  <span className="w-4 flex items-center justify-center">
                    {speed === sp && <Check className="w-4 h-4 text-rose-500" />}
                  </span>
                  <span className={speed === sp ? 'font-semibold text-white' : 'text-white/85'}>
                    {sp === 1 ? (lang === 'bn' ? 'স্বাভাবিক (1x)' : 'Normal') : `${sp}x`}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </div>
      );
    }

    if (settingsView === 'quality') {
      return (
        <div>
          <button
            type="button"
            onClick={() => setSettingsView('main')}
            className="w-full px-3 py-2.5 mb-1 border-b border-white/10 flex items-center gap-2 text-white font-semibold text-[13px] hover:bg-white/10 rounded-t-lg cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4 shrink-0" />
            <span>{lang === 'bn' ? 'ভিডিও কোয়ালিটি' : 'Video quality'}</span>
          </button>
          <div className="space-y-0.5 py-1">
            <button
              type="button"
              onClick={() => handleSelectQuality('auto', src)}
              className={rowCls}
            >
              <span className="flex items-center gap-2.5">
                <span className="w-4 flex items-center justify-center">
                  {selectedQuality === 'auto' && <Check className="w-4 h-4 text-rose-500" />}
                </span>
                <span className={selectedQuality === 'auto' ? 'font-semibold text-white' : 'text-white/85'}>
                  {lang === 'bn' ? 'অটো' : 'Auto'}
                  {detectedQualityLabel ? ` (${detectedQualityLabel})` : ''}
                </span>
              </span>
              <span className="text-[10.5px] text-white/50">
                {lang === 'bn' ? 'নেট স্পিড অনুযায়ী' : 'Recommended'}
              </span>
            </button>

            {realSources.length > 0 ? (
              [...realSources].reverse().map((item) => {
                const sizeHint = formatMbHint(item.sizeBytes);
                const isHd = item.height >= 680;
                return (
                  <button
                    key={`${item.label}-${item.src}`}
                    type="button"
                    onClick={() => handleSelectQuality(item.label, item.src)}
                    className={rowCls}
                  >
                    <span className="flex items-center gap-2.5">
                      <span className="w-4 flex items-center justify-center">
                        {selectedQuality === item.label && <Check className="w-4 h-4 text-rose-500" />}
                      </span>
                      <span className={selectedQuality === item.label ? 'font-semibold text-white' : 'text-white/85'}>
                        {item.label}
                      </span>
                      {isHd && (
                        <span className="rounded bg-rose-500/20 px-1 py-0.2 text-[9px] font-bold text-rose-300 leading-tight">
                          HD
                        </span>
                      )}
                    </span>
                    {sizeHint && (
                      <span className="text-[11px] text-white/50 tabular-nums">{sizeHint}</span>
                    )}
                  </button>
                );
              })
            ) : detectedQualityLabel && qualityStatus !== 'processing' ? (
              <div className="px-3.5 py-2 flex items-center justify-between text-[12px] text-white/80">
                <span className="flex items-center gap-2.5">
                  <span className="w-4 flex items-center justify-center">
                    <Check className="w-3.5 h-3.5 text-white/50" />
                  </span>
                  <span>
                    {detectedQualityLabel} ({lang === 'bn' ? 'মূল' : 'Original'})
                  </span>
                </span>
              </div>
            ) : null}

            {qualityStatus === 'processing' && (
              <div className="px-3.5 py-2 flex items-center gap-2 text-[11.5px] text-amber-300/90">
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                <span>
                  {lang === 'bn'
                    ? 'আরও কোয়ালিটি (২৪০p–১০৮০p) তৈরি হচ্ছে, কিছুক্ষণের মধ্যেই দেখাবে...'
                    : 'Preparing more qualities (240p–1080p)...'}
                </span>
              </div>
            )}

            {qualityStatus === 'failed' && onRetryQualities && (
              <div className="px-3.5 py-2 flex items-center justify-between gap-2 text-[11.5px] text-white/70">
                <span>
                  {lang === 'bn' ? 'কোয়ালিটি তৈরি হতে সমস্যা হয়েছে' : 'Could not prepare qualities'}
                </span>
                <button
                  type="button"
                  onClick={onRetryQualities}
                  className="px-2.5 py-1 rounded-full bg-white/15 hover:bg-white/25 text-white text-[11px] font-semibold cursor-pointer shrink-0"
                >
                  {lang === 'bn' ? 'আবার চেষ্টা' : 'Retry'}
                </button>
              </div>
            )}

            {!hasMultipleRealSources && qualityStatus !== 'processing' && qualityStatus !== 'failed' && (
              <p className="px-3.5 py-1.5 text-[11px] text-white/50 leading-relaxed">
                {qualityStatus === 'ready' && realSources.length <= 1
                  ? lang === 'bn'
                    ? 'এই ভিডিওটির মূল রেজুলেশনই সবচেয়ে উপযোগী কোয়ালিটিতে চলছে।'
                    : 'This video is already streaming at its best available resolution.'
                  : lang === 'bn'
                    ? 'এই ভিডিওটি মূল রেজুলেশনে স্ট্রিম হচ্ছে। অটো-কোয়ালিটি তৈরি হলে এখানে ২৪০p–১০৮০p দেখাবে।'
                    : 'This video streams at its original resolution. Adaptive qualities (240p–1080p) appear automatically once ready.'}
              </p>
            )}
          </div>
        </div>
      );
    }

    if (settingsView === 'skip') {
      return (
        <div>
          <button
            type="button"
            onClick={() => setSettingsView('main')}
            className="w-full px-3 py-2.5 mb-1 border-b border-white/10 flex items-center gap-2 text-white font-semibold text-[13px] hover:bg-white/10 rounded-t-lg cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4 shrink-0" />
            <span>{lang === 'bn' ? 'ডাবল ট্যাপ স্কিপ' : 'Double-tap skip'}</span>
          </button>
          <div className="space-y-0.5 py-1">
            {([5, 10] as const).map((stepVal) => (
              <button
                key={stepVal}
                type="button"
                onClick={() => {
                  updateSeekStep(stepVal);
                  closeSettings();
                }}
                className={rowCls}
              >
                <span className="flex items-center gap-2.5">
                  <span className="w-4 flex items-center justify-center">
                    {seekStep === stepVal && <Check className="w-4 h-4 text-rose-500" />}
                  </span>
                  <span className={seekStep === stepVal ? 'font-semibold text-white' : 'text-white/85'}>
                    {lang === 'bn' ? `${stepVal} সেকেন্ড` : `${stepVal} seconds`}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </div>
      );
    }

    return (
      <div className="space-y-0.5">
        {isSheet && (
          <div className="flex items-center justify-between px-3.5 pb-2 mb-1 border-b border-white/10">
            <span className="text-[14px] font-bold text-white">
              {lang === 'bn' ? 'প্লেয়ার সেটিংস' : 'Player settings'}
            </span>
            <button
              type="button"
              onClick={closeSettings}
              className="w-8 h-8 rounded-full hover:bg-white/10 flex items-center justify-center text-white/80 cursor-pointer"
              aria-label="Close settings"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Volume control slider inside Settings (always accessible on mobile & desktop) */}
        <div className={`px-3.5 ${isSheet ? 'py-3' : 'py-2'} border-b border-white/10 mb-1`}>
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className={`inline-flex items-center gap-2.5 font-medium text-white ${isSheet ? 'text-[14px]' : 'text-[12.5px]'}`}>
              {muted || volume === 0 ? (
                <VolumeX className="w-4 h-4 text-white/80 shrink-0" />
              ) : (
                <Volume2 className="w-4 h-4 text-white/80 shrink-0" />
              )}
              {lang === 'bn' ? 'সাউন্ড ভলিউম' : 'Volume'}
            </span>
            <span className="font-mono text-[11px] font-semibold text-white/75 tabular-nums">
              {displayVolumePct}%
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={toggleMute}
              className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white shrink-0 cursor-pointer"
              aria-label={muted ? 'Unmute' : 'Mute'}
            >
              {muted || volume === 0 ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              onChange={(e) => applyVolume(Number(e.target.value))}
              className="w-full h-1.5 accent-rose-500 cursor-pointer"
              aria-label={lang === 'bn' ? 'সাউন্ড ভলিউম' : 'Volume'}
            />
          </div>
        </div>

        {onToggleAutoplay && (
          <button
            type="button"
            onClick={() => onToggleAutoplay()}
            className={rowCls}
          >
            <span className="inline-flex items-center gap-2.5 text-white/95">
              <Play className="w-4 h-4 text-white/75 shrink-0" />
              <span>{lang === 'bn' ? 'অটো প্লে' : 'Autoplay'}</span>
            </span>
            <span
              className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                autoplay ? 'bg-rose-600' : 'bg-white/25'
              }`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                  autoplay ? 'translate-x-4.5' : 'translate-x-1'
                }`}
              />
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setSettingsView('quality')}
          className={rowCls}
        >
          <span className="inline-flex items-center gap-2.5 text-white/95">
            <SlidersHorizontal className="w-4 h-4 text-white/75 shrink-0" />
            <span>{lang === 'bn' ? 'কোয়ালিটি' : 'Quality'}</span>
          </span>
          <span className="inline-flex items-center gap-1 text-white/70 text-[12px]">
            <span>{qualityDisplayLabel}</span>
            <ChevronRight className="w-4 h-4 shrink-0" />
          </span>
        </button>

        <button
          type="button"
          onClick={() => setSettingsView('speed')}
          className={rowCls}
        >
          <span className="inline-flex items-center gap-2.5 text-white/95">
            <Gauge className="w-4 h-4 text-white/75 shrink-0" />
            <span>{lang === 'bn' ? 'প্লেব্যাক স্পিড' : 'Playback speed'}</span>
          </span>
          <span className="inline-flex items-center gap-1 text-white/70 text-[12px]">
            <span>{speedDisplayLabel}</span>
            <ChevronRight className="w-4 h-4 shrink-0" />
          </span>
        </button>

        <button
          type="button"
          onClick={() => setSettingsView('skip')}
          className={rowCls}
        >
          <span className="inline-flex items-center gap-2.5 text-white/95">
            <FastForward className="w-4 h-4 text-white/75 shrink-0" />
            <span>{lang === 'bn' ? 'ডাবল ট্যাপ স্কিপ' : 'Double-tap skip'}</span>
          </span>
          <span className="inline-flex items-center gap-1 text-white/70 text-[12px]">
            <span>{seekStep}s</span>
            <ChevronRight className="w-4 h-4 shrink-0" />
          </span>
        </button>

        {isSheet && (
          <button
            type="button"
            onClick={() => {
              closeSettings();
              void togglePiP();
            }}
            className={rowCls}
          >
            <span className="inline-flex items-center gap-2.5 text-white/95">
              <PictureInPicture2 className="w-4 h-4 text-white/75 shrink-0" />
              <span>{lang === 'bn' ? 'পিকচার ইন পিকচার (PiP)' : 'Picture-in-Picture'}</span>
            </span>
          </button>
        )}
      </div>
    );
  };

  return (
    <div
      ref={containerRef}
      onMouseMove={bumpControls}
      onTouchStart={bumpControls}
      className={`relative w-full bg-black overflow-hidden group select-none ${
        isTheater ? 'aspect-[21/9] max-h-[75vh] rounded-none' : 'aspect-video'
      }`}
    >
      <video
        ref={videoRef}
        src={activeSrc}
        poster={poster || undefined}
        autoPlay
        playsInline
        crossOrigin={subtitleUrl ? 'anonymous' : undefined}
        preload="auto"
        onClick={handleVideoSurfaceClick}
        onPlay={() => {
          setPlaying(true);
          setMediaError(null);
          lastTickTimeRef.current = videoRef.current?.currentTime ?? 0;
          onPlaybackState?.({ playing: true, currentTime: videoRef.current?.currentTime ?? 0 });
          bumpControls();
        }}
        onPause={() => {
          setPlaying(false);
          setShowControls(true);
          lastTickTimeRef.current = null;
          onPlaybackState?.({ playing: false, currentTime: videoRef.current?.currentTime ?? 0 });
          flushWatchDelta();
        }}
        onSeeking={() => {
          lastTickTimeRef.current = null;
        }}
        onVolumeChange={(e) => {
          const v = e.currentTarget;
          setMuted(v.muted);
          if (Number.isFinite(v.volume)) {
            setVolume(v.volume);
            if (v.volume > 0) lastVolumeRef.current = v.volume;
          }
        }}
        onWaiting={() => {
          setBuffering(true);
          lastTickTimeRef.current = null;
          // Auto mode stall protection: step down one rendition if slow internet stalls playback
          if (selectedQuality === 'auto' && realSources.length >= 2) {
            if (stallTimerRef.current) window.clearTimeout(stallTimerRef.current);
            stallTimerRef.current = window.setTimeout(() => {
              const idx = realSources.findIndex((s) => s.src === activeSrc);
              if (idx > 0) {
                const lower = realSources[idx - 1];
                setAutoQualityLabel(lower.label);
                switchSourceSmoothly(lower.src);
              }
            }, 3500);
          }
        }}
        onPlaying={() => {
          setBuffering(false);
          if (stallTimerRef.current) {
            window.clearTimeout(stallTimerRef.current);
            stallTimerRef.current = null;
          }
        }}
        onCanPlay={(e) => {
          setBuffering(false);
          setMediaError(null);
          autoRetryCountRef.current = 0;
          if (stallTimerRef.current) {
            window.clearTimeout(stallTimerRef.current);
            stallTimerRef.current = null;
          }
          if (e.currentTarget.videoHeight > 0) {
            setDetectedHeight(e.currentTarget.videoHeight);
          }
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) {
            setDuration(d);
            durationRef.current = d;
          }
        }}
        onDurationChange={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) {
            setDuration(d);
            durationRef.current = d;
          }
        }}
        onError={(e) => {
          void diagnoseMediaFailure(e.currentTarget);
        }}
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          const dur = Number.isFinite(v.duration) ? v.duration : 0;
          setDuration(dur);
          durationRef.current = dur;
          if (v.videoHeight > 0) {
            setDetectedHeight(v.videoHeight);
          }
          setMediaError(null);
          v.playbackRate = speed;
          if (pendingResumeTimeRef.current !== null && pendingResumeTimeRef.current > 0) {
            const target = Math.min(dur > 0 ? dur : pendingResumeTimeRef.current, pendingResumeTimeRef.current);
            v.currentTime = target;
            setCurrentTime(target);
            pendingResumeTimeRef.current = null;
          } else if (startAtSec > 5 && dur > startAtSec + 5 && appliedStartRef.current !== src) {
            appliedStartRef.current = src;
            v.currentTime = startAtSec;
          }
          if (v.textTracks && v.textTracks.length > 0) {
            v.textTracks[0].mode = captionsOn ? 'showing' : 'hidden';
          }
        }}
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          if (!scrubbing) setCurrentTime(v.currentTime);
          if (Number.isFinite(v.duration) && v.duration > 0) {
            durationRef.current = v.duration;
          }
          if (v.buffered.length > 0 && v.duration > 0) {
            setBufferedPct(Math.min(100, (v.buffered.end(v.buffered.length - 1) / v.duration) * 100));
          }
          if (!v.paused && !v.seeking && !v.ended) {
            if (lastTickTimeRef.current !== null) {
              const dt = v.currentTime - lastTickTimeRef.current;
              if (dt > 0 && dt <= 2.5 * Math.max(1, v.playbackRate)) {
                pendingWatchDeltaRef.current += dt;
                if (pendingWatchDeltaRef.current >= 3) {
                  flushWatchDelta();
                }
              }
            }
            lastTickTimeRef.current = v.currentTime;
          } else {
            lastTickTimeRef.current = null;
          }
          onPlaybackState?.({ playing: !v.paused && !v.ended, currentTime: v.currentTime });
          if (onProgress && Math.abs(v.currentTime - lastReportedRef.current) >= 10) {
            lastReportedRef.current = v.currentTime;
            onProgress(v.currentTime);
          }
        }}
        onEnded={() => {
          setPlaying(false);
          setShowControls(true);
          lastTickTimeRef.current = null;
          onPlaybackState?.({ playing: false, currentTime: 0 });
          flushWatchDelta();
          onEnded?.();
        }}
        className={`w-full h-full object-contain cursor-pointer ${getVideoFilterClass(filterPreset)}`}
        aria-label={title}
      >
        {subtitleUrl && (
          <track kind="subtitles" src={subtitleUrl} srcLang="en" label="Captions" default={captionsOn} />
        )}
      </video>

      {overlayText && !mediaError && (
        <div className="pointer-events-none absolute top-4 inset-x-4 flex justify-center z-10">
          <span className="px-3 py-1 rounded-lg bg-black/55 backdrop-blur-sm text-white text-sm sm:text-base font-bold drop-shadow text-center max-w-[85%]">
            {overlayText}
          </span>
        </div>
      )}

      {/* Brief quality change feedback badge */}
      {qualityToast && !mediaError && (
        <div className="pointer-events-none absolute top-3 right-3 z-20 px-2.5 py-1 rounded-full bg-black/75 backdrop-blur-sm text-white text-[11px] font-semibold shadow-lg">
          {lang === 'bn' ? `কোয়ালিটি: ${qualityToast}` : `Quality: ${qualityToast}`}
        </div>
      )}

      {/* Double-tap seek feedback indicator */}
      {skipBadge && !mediaError && (
        <div
          className={`pointer-events-none absolute top-1/2 -translate-y-1/2 z-20 px-4 py-2 rounded-full bg-black/75 backdrop-blur-sm text-white text-sm font-bold font-mono shadow-xl ${
            skipBadge.side === 'left' ? 'left-6' : 'right-6'
          }`}
        >
          {skipBadge.label}
        </div>
      )}

      {mediaError && (
        <div className="absolute inset-0 z-20 bg-neutral-950/95 text-white flex flex-col items-center justify-center p-5 text-center gap-3">
          <AlertCircle className="w-10 h-10 text-rose-500" />
          <p className="text-sm sm:text-base font-semibold max-w-md leading-snug">
            {mediaError === 'missing'
              ? lang === 'bn'
                ? 'ভিডিও ফাইলটি বর্তমানে সার্ভারে নেই'
                : 'Video file is missing from the server'
              : mediaError === 'network'
                ? lang === 'bn'
                  ? 'ইন্টারনেট সমস্যার কারণে ভিডিও লোড হয়নি'
                  : 'Could not load video due to a network issue'
                : lang === 'bn'
                  ? 'এই ভিডিও ফরম্যাটটি ব্রাউজারে প্লে করা যায়নি'
                  : 'This video format could not be played'}
          </p>
          <p className="text-xs text-neutral-300 max-w-md leading-relaxed">
            {mediaError === 'missing'
              ? canReupload
                ? lang === 'bn'
                  ? 'স্টোরেজে ভিডিও ফাইলটি খুঁজে পাওয়া যায়নি। রিট্রাই দিন অথবা আবার আপলোড করুন।'
                  : 'The video file could not be found in storage. Tap Retry or re-upload this video.'
                : lang === 'bn'
                  ? 'ভিডিওটির মূল ফাইল এখন পাওয়া যাচ্ছে না। নির্মাতা পুনরায় আপলোড করলে প্লে হবে।'
                  : 'The original video file is currently unavailable.'
              : lang === 'bn'
                ? 'আবার চেষ্টা করতে নিচের বাটনে চাপ দিন।'
                : 'Tap retry to load the video again.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {mediaError === 'missing' && canReupload && onReupload && (
              <button
                type="button"
                onClick={onReupload}
                className="h-9 px-4 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                {lang === 'bn' ? 'আবার আপলোড করুন' : 'Re-upload Video'}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setMediaError(null);
                if (videoRef.current) {
                  videoRef.current.load();
                  void videoRef.current.play().catch(() => {});
                }
              }}
              className="h-9 px-4 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {lang === 'bn' ? 'আবার চেষ্টা করুন' : 'Retry'}
            </button>
          </div>
        </div>
      )}

      {buffering && !mediaError && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <Loader2 className="w-11 h-11 text-white animate-spin drop-shadow" />
        </div>
      )}

      {!playing && !buffering && !mediaError && (
        <button
          type="button"
          onClick={togglePlay}
          className="absolute inset-0 m-auto w-16 h-16 rounded-full bg-black/65 hover:bg-rose-600 text-white flex items-center justify-center backdrop-blur-sm transition-colors cursor-pointer"
          aria-label="Play"
        >
          <Play className="w-7 h-7 ml-1" fill="currentColor" />
        </button>
      )}

      <div
        className={`absolute inset-x-0 bottom-0 pt-10 pb-2 px-3 bg-gradient-to-t from-black/85 via-black/45 to-transparent transition-opacity duration-200 ${
          showControls || !playing || scrubbing ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        {/* Finger-friendly Seek / Scrub Bar (identical on mobile & desktop) */}
        <div
          ref={seekBarRef}
          onPointerDown={(e) => {
            e.stopPropagation();
            setScrubbing(true);
            seekFromClientX(e.clientX);
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // ignore
            }
          }}
          onPointerMove={(e) => {
            if (!scrubbing) return;
            e.stopPropagation();
            seekFromClientX(e.clientX);
          }}
          onPointerUp={(e) => {
            e.stopPropagation();
            try {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                e.currentTarget.releasePointerCapture(e.pointerId);
              }
            } catch {
              // ignore
            }
            setScrubbing(false);
          }}
          onPointerCancel={() => setScrubbing(false)}
          className="relative h-7 flex items-center cursor-pointer touch-none"
          role="slider"
          aria-label="Seek"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration || 0)}
          aria-valuenow={Math.round(currentTime || 0)}
        >
          <div className="relative w-full h-1.5 rounded-full bg-white/30 overflow-hidden">
            <div className="absolute inset-y-0 left-0 bg-white/45" style={{ width: `${bufferedPct}%` }} />
            <div className="absolute inset-y-0 left-0 bg-rose-600" style={{ width: `${progressPct}%` }} />
            {duration > 0 && chapters.length >= 2 && chapters.map((ch) => {
              if (ch.timeSec <= 0 || ch.timeSec >= duration) return null;
              const leftPct = (ch.timeSec / duration) * 100;
              return (
                <div
                  key={ch.timeSec}
                  className="absolute inset-y-0 w-[2px] bg-black/80 z-10 pointer-events-none"
                  style={{ left: `${leftPct}%` }}
                />
              );
            })}
          </div>
          <div
            className={`pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-rose-500 border-2 border-white shadow transition-transform ${
              scrubbing ? 'scale-125' : ''
            }`}
            style={{ left: `${progressPct}%` }}
          />
          {scrubbing && (
            <span
              className="pointer-events-none absolute -top-6 -translate-x-1/2 px-2 py-0.5 rounded bg-black/85 text-white font-mono text-[10px] font-bold tabular-nums"
              style={{ left: `${Math.min(92, Math.max(8, progressPct))}%` }}
            >
              {formatDuration(currentTime)}
            </span>
          )}
        </div>

        {/* Clean YouTube-style control bar: spacious on mobile, full controls on desktop */}
        <div className="flex items-center justify-between gap-1 text-white">
          <div className="flex items-center gap-1 min-w-0">
            <button
              type="button"
              onClick={togglePlay}
              className="w-8 h-8 rounded-full hover:bg-white/15 flex items-center justify-center shrink-0 cursor-pointer"
              aria-label={playing ? 'Pause' : 'Play'}
            >
              {playing ? <Pause className="w-4 h-4" fill="currentColor" /> : <Play className="w-4 h-4 ml-0.5" fill="currentColor" />}
            </button>
            <button
              type="button"
              onClick={() => seekBy(-seekStep)}
              className="hidden sm:flex h-8 px-1.5 rounded-full hover:bg-white/15 items-center gap-0.5 text-[10.5px] font-mono font-bold shrink-0 cursor-pointer"
              aria-label={`Rewind ${seekStep} seconds`}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{seekStep}</span>
            </button>
            <button
              type="button"
              onClick={() => seekBy(seekStep)}
              className="hidden sm:flex h-8 px-1.5 rounded-full hover:bg-white/15 items-center gap-0.5 text-[10.5px] font-mono font-bold shrink-0 cursor-pointer"
              aria-label={`Forward ${seekStep} seconds`}
            >
              <span>{seekStep}</span>
              <RotateCw className="w-3.5 h-3.5" />
            </button>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={toggleMute}
                className="w-8 h-8 rounded-full hover:bg-white/15 flex items-center justify-center shrink-0 cursor-pointer"
                aria-label={muted ? 'Unmute' : 'Mute'}
              >
                {muted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={muted ? 0 : volume}
                onChange={(e) => applyVolume(Number(e.target.value))}
                onPointerDown={(e) => e.stopPropagation()}
                className="w-16 sm:w-20 h-1.5 accent-rose-500 cursor-pointer touch-none"
                aria-label="Volume"
              />
            </div>
            <span className="font-mono text-[11px] sm:text-xs tabular-nums text-white/90 pl-1 whitespace-nowrap">
              {formatDuration(currentTime)}/{formatDuration(duration)}
            </span>
            {activeChapter && (
              <span className="hidden md:inline-block max-w-[180px] truncate text-[11px] font-medium text-white/90 pl-2 border-l border-white/25">
                {activeChapter.label}
              </span>
            )}
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            {subtitleUrl && (
              <button
                type="button"
                onClick={() => setCaptionsOn((prev) => !prev)}
                className={`w-8 h-8 rounded-full flex items-center justify-center cursor-pointer ${
                  captionsOn ? 'bg-white/25 text-rose-400' : 'hover:bg-white/15 text-white/80'
                }`}
                title="Captions (C)"
                aria-label="Captions"
              >
                <Captions className="w-4 h-4" />
              </button>
            )}
            {hasMultipleRealSources && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  const rect = settingsBtnRef.current?.getBoundingClientRect();
                  if (rect && typeof window !== 'undefined') {
                    const right = Math.max(12, window.innerWidth - rect.right);
                    const bottom = Math.max(16, window.innerHeight - rect.top + 10);
                    setPopoverPos({ right, bottom });
                  }
                  setSettingsView('quality');
                  setSettingsOpen(true);
                }}
                className="hidden sm:inline-flex items-center h-7 px-2 rounded-lg hover:bg-white/15 font-mono text-[10.5px] font-bold text-white/95 tabular-nums cursor-pointer"
                title={lang === 'bn' ? 'ভিডিও কোয়ালিটি' : 'Video quality'}
                aria-label="Video quality"
              >
                {selectedQuality === 'auto' ? (detectedQualityLabel || 'AUTO') : selectedQuality}
              </button>
            )}
            <button
              ref={settingsBtnRef}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleSettings();
              }}
              className={`w-8 h-8 rounded-full flex items-center justify-center cursor-pointer transition-transform ${
                settingsOpen ? 'bg-white/25 text-white rotate-45' : 'hover:bg-white/15 text-white/90'
              }`}
              title={lang === 'bn' ? 'সেটিংস' : 'Settings'}
              aria-label="Player settings"
            >
              <Settings className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={cycleSpeed}
              className="hidden sm:inline-flex items-center h-7 px-1.5 rounded-lg hover:bg-white/15 font-mono text-[11px] font-semibold tabular-nums cursor-pointer"
              title="Playback speed"
            >
              {speed}x
            </button>
            {onToggleTheater && (
              <button
                type="button"
                onClick={onToggleTheater}
                className={`hidden md:flex w-8 h-8 rounded-full items-center justify-center cursor-pointer ${
                  isTheater ? 'bg-white/25' : 'hover:bg-white/15'
                }`}
                title="Theater mode (T)"
                aria-label="Theater mode"
              >
                <RectangleHorizontal className="w-4 h-4" />
              </button>
            )}
            {onMinimize && (
              <button
                type="button"
                onClick={() => onMinimize(videoRef.current?.currentTime || currentTime)}
                className="w-8 h-8 rounded-full hover:bg-white/15 flex items-center justify-center cursor-pointer"
                title={lang === 'bn' ? 'মিনি প্লেয়ার' : 'Mini player'}
                aria-label="Mini player"
              >
                <PanelBottomClose className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => void togglePiP()}
              className="hidden sm:flex w-8 h-8 rounded-full hover:bg-white/15 items-center justify-center cursor-pointer"
              title="Picture in Picture"
              aria-label="Picture in Picture"
            >
              <PictureInPicture2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              className="w-8 h-8 rounded-full hover:bg-white/15 flex items-center justify-center cursor-pointer"
              title="Fullscreen (F)"
              aria-label="Fullscreen"
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>

      {/* Portal-rendered YouTube-style Settings Menu (mounts inside fullscreen container when active so it is never hidden behind fullscreen video!) */}
      {settingsOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          isMobileViewport ? (
            <div className="fixed inset-0 z-[90] flex flex-col justify-end">
              <div
                className="absolute inset-0 bg-black/60 backdrop-blur-[1px]"
                onClick={closeSettings}
              />
              <div
                onClick={(e) => e.stopPropagation()}
                className="relative w-full max-h-[80vh] overflow-y-auto rounded-t-2xl bg-[#1a1a1a] border-t border-white/15 shadow-2xl px-2 pt-2.5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-white"
              >
                <div className="w-10 h-1 rounded-full bg-white/30 mx-auto mb-2.5" />
                {renderSettingsContent(true)}
              </div>
            </div>
          ) : (
            <div className="fixed inset-0 z-[90]" onClick={closeSettings}>
              <div
                onClick={(e) => e.stopPropagation()}
                style={{
                  right: popoverPos?.right ?? 16,
                  bottom: popoverPos?.bottom ?? 56,
                }}
                className="fixed w-72 max-h-[min(420px,calc(100vh-32px))] overflow-y-auto rounded-xl bg-[#181818]/95 border border-white/15 backdrop-blur-md shadow-2xl p-1.5 text-white"
              >
                {renderSettingsContent(false)}
              </div>
            </div>
          ),
          isFullscreen && containerRef.current && document.fullscreenElement === containerRef.current
            ? containerRef.current
            : document.body
        )}
    </div>
  );
};
