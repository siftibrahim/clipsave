import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BadgeCheck, Clapperboard, Flame, History, Plus, Radio, Sparkles, TrendingUp, Clock, RefreshCw, Users } from 'lucide-react';
import { VideoCard } from '../components/VideoCard';
import { useApp } from '../context/AppContext';
import { VIDEO_CATEGORIES } from '../lib/categories';
import { formatCompactNumber } from '../lib/format';
import { getRecommendedChannels, rankHomeFeedVideos } from '../lib/recommendations';
import { trackViralEvent } from '../lib/viralApi';
import {
  isExternalChannelUid,
  isYouTubeEmbedVideo,
  searchYouTubeApiVideos,
} from '../lib/youtube';
import type { Channel, VideoCategory, VideoRecord } from '../types/media';

interface HomePageProps {
  onNavigate: (to: string) => void;
}

type FeedSort = 'viral' | 'latest' | 'trending' | 'popular';

export const HomePage: React.FC<HomePageProps> = ({ onNavigate }) => {
  const { lang, tr, user, settings, videos, videosLoading, refreshVideos, refreshViralStats, getViralScore, watchHistory, liveStreams, subscriptions, isChannelVerified, resolveChannelMeta, toggleSubscribe } = useApp();
  const [selectedTab, setSelectedTab] = useState<'all' | 'subs' | 'live' | VideoCategory>('all');
  const [sortBy, setSortBy] = useState<FeedSort>('viral');
  const [activePreviewId, setActivePreviewId] = useState<string | null>(null);
  const [previewMuted, setPreviewMuted] = useState(true);
  const [publicChannels, setPublicChannels] = useState<Channel[]>([]);
  const [liveFeedVideos, setLiveFeedVideos] = useState<VideoRecord[]>([]);
  const [liveApiConfigured, setLiveApiConfigured] = useState(false);
  const [liveFeedNextToken, setLiveFeedNextToken] = useState('');
  const [liveFeedLoadingMore, setLiveFeedLoadingMore] = useState(false);
  const hoverPreviewIdRef = useRef<string | null>(null);
  const embedsEnabled = settings.youtubeEmbedsEnabled === true;

  useEffect(() => {
    let active = true;
    fetch(`/api/public/channels?t=${Date.now()}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { channels?: Record<string, unknown>[] } | null) => {
        if (!active || !data || !Array.isArray(data.channels)) return;
        setPublicChannels(
          data.channels
            .map((raw) => ({
              uid: String(raw.uid || ''),
              name: String(raw.name || 'Channel'),
              handle: String(raw.handle || ''),
              description: String(raw.description || ''),
              category: raw.category ? (String(raw.category) as VideoCategory) : undefined,
              avatarUrl: raw.avatarUrl ? String(raw.avatarUrl) : undefined,
              subscribersCount: Number(raw.subscribersCount || 0),
              videosCount: Number(raw.videosCount || 0),
              verified: Boolean(raw.verified),
            }))
            .filter((c) => c.uid)
        );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!embedsEnabled || selectedTab === 'subs' || selectedTab === 'live') {
      setLiveFeedVideos([]);
      setLiveFeedNextToken('');
      return;
    }
    let active = true;
    void searchYouTubeApiVideos({
      category: selectedTab === 'all' ? undefined : selectedTab,
      maxResults: 12,
    }).then((res) => {
      if (!active) return;
      setLiveApiConfigured(Boolean(res.configured && res.enabled));
      if (res.enabled && res.configured && res.videos.length > 0) {
        setLiveFeedVideos(res.videos);
        setLiveFeedNextToken(res.nextPageToken || '');
      } else {
        setLiveFeedVideos([]);
        setLiveFeedNextToken('');
      }
    });
    return () => {
      active = false;
    };
  }, [embedsEnabled, selectedTab]);

  const handleLoadMoreFeed = async () => {
    if (!liveFeedNextToken || liveFeedLoadingMore || !embedsEnabled || selectedTab === 'subs' || selectedTab === 'live') return;
    setLiveFeedLoadingMore(true);
    const res = await searchYouTubeApiVideos({
      category: selectedTab === 'all' ? undefined : selectedTab,
      pageToken: liveFeedNextToken,
      maxResults: 12,
    });
    if (res.videos.length > 0) {
      setLiveFeedVideos((prev) => {
        const seen = new Set(prev.map((x) => x.externalVideoId || x.videoId));
        return [...prev, ...res.videos.filter((x) => !seen.has(x.externalVideoId || x.videoId))];
      });
    }
    setLiveFeedNextToken(res.nextPageToken || '');
    setLiveFeedLoadingMore(false);
  };

  const subbedSet = useMemo(() => new Set(subscriptions.map((s) => s.channelUid)), [subscriptions]);

  const continueWatching = useMemo(() => {
    const byId = new Map(videos.map((v) => [v.videoId, v]));
    return watchHistory
      .filter((h) => h.progressSec > 5 && h.durationSec > 10 && h.progressSec < h.durationSec * 0.95 && byId.has(h.videoId))
      .slice(0, 4)
      .map((h) => ({ video: byId.get(h.videoId)!, pct: Math.round((h.progressSec / h.durationSec) * 100) }));
  }, [videos, watchHistory]);

  const continueWatchingIds = useMemo(
    () => (selectedTab === 'all' ? new Set(continueWatching.map((item) => item.video.videoId)) : new Set<string>()),
    [continueWatching, selectedTab]
  );

  const regularVideos = useMemo(() => {
    const seen = new Set<string>();
    const base = videos.filter((v) => {
      if (v.isShort) return false;
      if (seen.has(v.videoId)) return false;
      if (selectedTab === 'all' && continueWatchingIds.has(v.videoId)) return false;
      if (selectedTab === 'subs' && !subbedSet.has(v.ownerUid)) return false;
      if (selectedTab === 'live') return false;
      if (selectedTab !== 'all' && selectedTab !== 'subs' && v.category !== selectedTab) return false;
      seen.add(v.videoId);
      return true;
    });
    const nativeFirst = (cmp: (a: VideoRecord, b: VideoRecord) => number) =>
      [...base].sort((a, b) => {
        const ae = isYouTubeEmbedVideo(a);
        const be = isYouTubeEmbedVideo(b);
        if (ae !== be) return ae ? 1 : -1;
        return cmp(a, b);
      });
    if (sortBy === 'popular') return nativeFirst((a, b) => b.views - a.views);
    if (sortBy === 'trending') {
      return nativeFirst((a, b) => getViralScore(b) - getViralScore(a));
    }
    if (sortBy === 'viral') {
      return rankHomeFeedVideos({
        videos: base,
        watchHistory,
        subscriptions,
        getViralScore,
        allVideosForContext: videos,
      });
    }
    return nativeFirst((a, b) => b.createdAtMs - a.createdAtMs);
  }, [continueWatchingIds, getViralScore, selectedTab, sortBy, subbedSet, subscriptions, videos, watchHistory]);

  const displayedVideos = useMemo(() => {
    if (!embedsEnabled || selectedTab === 'subs' || selectedTab === 'live') {
      return regularVideos;
    }
    const candidateExtras = liveFeedVideos;
    if (candidateExtras.length === 0) return regularVideos;
    const existingYtIds = new Set<string>();
    for (const v of videos) {
      if (v.externalVideoId) existingYtIds.add(v.externalVideoId);
    }
    for (const v of regularVideos) {
      if (v.externalVideoId) existingYtIds.add(v.externalVideoId);
    }
    const extra = candidateExtras.filter((v) => !v.externalVideoId || !existingYtIds.has(v.externalVideoId));
    return [...regularVideos, ...extra];
  }, [embedsEnabled, liveFeedVideos, regularVideos, selectedTab, videos]);

  const recommendedChannels = useMemo(() => {
    const merged = new Map<string, Channel>();
    publicChannels.forEach((c) => {
      const meta = resolveChannelMeta(c.uid, {
        name: c.name,
        handle: c.handle,
        avatarUrl: c.avatarUrl,
        description: c.description,
        category: c.category,
      });
      merged.set(c.uid, {
        ...c,
        name: meta.name || c.name,
        handle: meta.handle || c.handle,
        avatarUrl: meta.avatarUrl || undefined,
        description: meta.description || c.description,
        category: (meta.category || c.category || undefined) as VideoCategory | undefined,
      });
    });
    videos.forEach((v) => {
      if (!v.ownerUid || merged.has(v.ownerUid)) return;
      const meta = resolveChannelMeta(v.ownerUid, {
        name: v.channelName,
        handle: v.channelHandle,
        avatarUrl: v.channelAvatar,
      });
      merged.set(v.ownerUid, {
        uid: v.ownerUid,
        name: meta.name || v.channelName || 'Channel',
        handle: meta.handle || v.channelHandle || '',
        description: meta.description || '',
        category: (meta.category || undefined) as VideoCategory | undefined,
        avatarUrl: meta.avatarUrl || undefined,
        subscribersCount: 0,
        videosCount: 0,
        verified: isChannelVerified(v.ownerUid),
      });
    });
    const targetCategory =
      selectedTab !== 'all' && selectedTab !== 'subs' && selectedTab !== 'live'
        ? selectedTab
        : undefined;
    return getRecommendedChannels({
      channels: Array.from(merged.values()),
      videos,
      watchHistory,
      subscriptions,
      excludeUid: user?.uid,
      targetCategory,
      maxItems: 8,
    });
  }, [isChannelVerified, publicChannels, resolveChannelMeta, selectedTab, subscriptions, user?.uid, videos, watchHistory]);

  const shortsVideos = useMemo(() => {
    const seen = new Set<string>();
    return videos
      .filter((v) => {
        if (!v.isShort) return false;
        if (seen.has(v.videoId)) return false;
        if (selectedTab === 'subs' && !subbedSet.has(v.ownerUid)) return false;
        if (selectedTab === 'live') return false;
        if (selectedTab !== 'all' && selectedTab !== 'subs' && v.category !== selectedTab) return false;
        seen.add(v.videoId);
        return true;
      })
      .sort((a, b) => {
        const ae = isYouTubeEmbedVideo(a);
        const be = isYouTubeEmbedVideo(b);
        if (ae !== be) return ae ? 1 : -1;
        return getViralScore(b) - getViralScore(a);
      })
      .slice(0, 10);
  }, [getViralScore, selectedTab, subbedSet, videos]);

  useEffect(() => {
    regularVideos.slice(0, 16).forEach((v) => trackViralEvent(v.videoId, 'impression'));
    shortsVideos.slice(0, 10).forEach((v) => trackViralEvent(v.videoId, 'impression'));
  }, [regularVideos, shortsVideos]);

  // YouTube-style inline feed autoplay: always play the single playable card closest to the viewport focus band
  useEffect(() => {
    if (videosLoading || (displayedVideos.length === 0 && continueWatching.length === 0)) {
      setActivePreviewId(null);
      return;
    }

    let debounceTimer: number | null = null;
    const pickBest = () => {
      if (hoverPreviewIdRef.current) return;
      const cards = document.querySelectorAll<HTMLElement>('[data-preview-id][data-preview-playable="1"]');
      if (cards.length === 0) {
        setActivePreviewId(null);
        return;
      }

      const vh = window.innerHeight || 720;
      const isMobile = window.innerWidth < 768;
      // Safe visible vertical zone excluding sticky header/chips and mobile bottom bar
      const topBound = isMobile ? 108 : 84;
      const bottomBound = vh - (isMobile ? 64 : 24);
      const focusY = topBound + (bottomBound - topBound) * 0.38;

      let bestId: string | null = null;
      let bestScore = Number.POSITIVE_INFINITY;

      cards.forEach((card) => {
        const id = card.dataset.previewId;
        if (!id) return;
        const media = card.querySelector<HTMLElement>('[role="button"]') || card;
        const rect = media.getBoundingClientRect();
        if (rect.height <= 0 || rect.width <= 0) return;

        // Measure the visible portion of the video frame inside the safe band
        const visibleTop = Math.max(rect.top, topBound);
        const visibleBottom = Math.min(rect.bottom, bottomBound);
        const visibleHeight = Math.max(0, visibleBottom - visibleTop);
        const visibleRatio = visibleHeight / rect.height;

        if (visibleRatio < 0.35) return;

        const cardCenterY = rect.top + rect.height / 2;
        const distanceToFocus = Math.abs(cardCenterY - focusY);
        const score = distanceToFocus - visibleRatio * 55;
        if (score < bestScore) {
          bestScore = score;
          bestId = id;
        }
      });

      setActivePreviewId(bestId);
    };

    const schedulePick = (delay = 90) => {
      if (debounceTimer) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(pickBest, delay);
    };

    const handleScroll = () => {
      // Scrolling always transfers focus back to whichever card is now in front
      hoverPreviewIdRef.current = null;
      schedulePick(80);
    };

    const observer =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(() => schedulePick(90), {
            threshold: [0, 0.25, 0.5, 0.75, 1],
          })
        : null;

    if (observer) {
      document
        .querySelectorAll<HTMLElement>('[data-preview-id][data-preview-playable="1"]')
        .forEach((card) => observer.observe(card));
    }

    window.addEventListener('scroll', handleScroll, { passive: true, capture: true });
    window.addEventListener('resize', handleScroll, { passive: true });
    window.addEventListener('touchend', handleScroll, { passive: true });
    schedulePick(120);

    return () => {
      if (debounceTimer) window.clearTimeout(debounceTimer);
      observer?.disconnect();
      window.removeEventListener('scroll', handleScroll, { capture: true });
      window.removeEventListener('resize', handleScroll);
      window.removeEventListener('touchend', handleScroll);
    };
  }, [videosLoading, displayedVideos, continueWatching, embedsEnabled, selectedTab, sortBy]);

  const handleHoverStart = useCallback((videoId: string) => {
    hoverPreviewIdRef.current = videoId;
    setActivePreviewId(videoId);
  }, []);

  const handleHoverEnd = useCallback((videoId: string) => {
    if (hoverPreviewIdRef.current === videoId) {
      hoverPreviewIdRef.current = null;
    }
  }, []);

  const activeLive = useMemo(() => liveStreams.filter((s) => s.status === 'live'), [liveStreams]);

  const handleOpenVideo = (video: VideoRecord) => {
    trackViralEvent(video.videoId, 'click');
    onNavigate(
      video.isShort && !video.videoId.startsWith('ytlive_')
        ? `/shorts?id=${encodeURIComponent(video.videoId)}`
        : `/watch/${encodeURIComponent(video.videoId)}`
    );
  };

  const handleOpenChannel = (uid: string, fallbackName?: string) => {
    if (isExternalChannelUid(uid)) {
      onNavigate(fallbackName ? `/search?q=${encodeURIComponent(fallbackName)}` : '/search');
      return;
    }
    onNavigate(`/channel/${encodeURIComponent(uid)}`);
  };

  const activeCategorySet = useMemo(() => {
    const set = new Set<VideoCategory>();
    videos.forEach((v) => {
      if (v.category) set.add(v.category);
    });
    return set;
  }, [videos]);

  const topTabs: { id: 'all' | 'subs' | 'live' | VideoCategory; label: string }[] = [
    { id: 'all', label: tr('navHome') },
    { id: 'subs', label: lang === 'bn' ? 'সাবস' : 'Subs' },
    ...(activeLive.length > 0 || selectedTab === 'live' ? [{ id: 'live' as const, label: tr('navLive') }] : []),
    ...VIDEO_CATEGORIES
      .filter((c) => embedsEnabled || liveApiConfigured || activeCategorySet.has(c.slug) || selectedTab === c.slug)
      .map((c) => ({ id: c.slug, label: lang === 'bn' ? c.nameBn : c.nameEn })),
  ];

  return (
    <div className="w-full">
      {/* Sticky Category Filter Bar (mobile rounded-full pills, desktop YouTube rounded-lg chips) */}
      <div className="sticky top-14 z-20 bg-white/95 dark:bg-[#0F0F0F]/95 backdrop-blur-md">
        <div className="w-full max-w-[1800px] mx-auto px-3 md:px-6 py-2 md:py-3 flex items-center gap-1.5 md:gap-2.5 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => onNavigate('/upload')}
            className="md:hidden shrink-0 w-9 h-9 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-center text-neutral-900 dark:text-neutral-100 cursor-pointer"
            aria-label={tr('upload')}
          >
            <Plus className="w-5 h-5 stroke-[2]" />
          </button>

          {topTabs.map((tab) => {
            const active = selectedTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSelectedTab(tab.id)}
                className={`shrink-0 h-9 md:h-8 px-3.5 md:px-3 rounded-full md:rounded-lg text-[15px] md:text-[13.5px] font-semibold md:font-medium whitespace-nowrap cursor-pointer transition-colors ${
                  active
                    ? 'bg-rose-50 dark:bg-rose-950/40 text-neutral-950 dark:text-white border border-rose-200/80 dark:border-rose-800/50 md:bg-neutral-950 md:dark:bg-white md:text-white md:dark:text-neutral-950 md:border-transparent'
                    : 'text-neutral-900 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 border border-transparent md:bg-neutral-100 md:dark:bg-neutral-800/90 md:hover:bg-neutral-200 md:dark:hover:bg-neutral-700'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Content — 1-col mobile feed, authentic multi-column YouTube Desktop grid on md+ */}
      <div className="w-full max-w-[1800px] mx-auto px-0 md:px-6 py-1 md:py-2 space-y-6 md:space-y-8">
        {/* Compact Sort Row */}
        {(videos.length > 0 || displayedVideos.length > 0) && selectedTab !== 'live' && (
          <div className="flex items-center justify-between gap-2 px-3 md:px-0 overflow-x-auto no-scrollbar">
            <div className="flex items-center gap-1.5 shrink-0">
              {([
                { id: 'viral', label: lang === 'bn' ? 'ভাইরাল' : 'For You', icon: Sparkles },
                { id: 'latest', label: tr('latest'), icon: Clock },
                { id: 'trending', label: tr('trending'), icon: Flame },
                { id: 'popular', label: tr('popular'), icon: TrendingUp },
              ] as const).map((tab) => {
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSortBy(tab.id)}
                    className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-xs font-semibold whitespace-nowrap cursor-pointer transition ${
                      sortBy === tab.id
                        ? 'bg-neutral-950 dark:bg-white text-white dark:text-neutral-950'
                        : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-700'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {tab.label}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => {
                void refreshVideos();
                void refreshViralStats();
              }}
              className="inline-flex items-center gap-1 text-xs font-medium text-neutral-500 hover:text-neutral-900 dark:hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {tr('retry')}
            </button>
          </div>
        )}

        {/* Loading Skeleton */}
        {videosLoading && (
          <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-4 gap-y-4 md:gap-x-4 md:gap-y-8">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="animate-pulse space-y-3">
                <div className="w-full aspect-video rounded-none md:rounded-xl bg-neutral-200 dark:bg-neutral-800" />
                <div className="px-3.5 md:px-0 flex gap-3">
                  <div className="w-9 h-9 rounded-full bg-neutral-200 dark:bg-neutral-800 shrink-0" />
                  <div className="flex-1 space-y-2">
                    <div className="h-4 bg-neutral-200 dark:bg-neutral-800 rounded w-5/6" />
                    <div className="h-3 bg-neutral-200 dark:bg-neutral-800 rounded w-1/2" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Empty catalog state */}
        {!videosLoading && videos.length === 0 && displayedVideos.length === 0 && activeLive.length === 0 && (
          <div className="py-20 px-4 text-center space-y-3">
            <p className="text-sm font-medium text-neutral-500">
              {selectedTab === 'live' ? tr('noLiveStreams') : tr('noVideosYet')}
            </p>
            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => onNavigate('/upload')}
                className="h-9 px-5 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
              >
                {tr('upload')}
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/live')}
                className="h-9 px-5 rounded-full bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-xs font-semibold cursor-pointer"
              >
                {tr('goLive')}
              </button>
            </div>
          </div>
        )}

        {/* Live Now Shelf */}
        {!videosLoading && activeLive.length > 0 && (selectedTab === 'all' || selectedTab === 'live') && (
          <section className="space-y-3">
            <div className="px-3.5 md:px-0 flex items-center justify-between">
              <h2 className="text-base md:text-lg font-bold flex items-center gap-2">
                <Radio className="w-4 h-4 md:w-5 md:h-5 text-rose-600" />
                {tr('liveNow')}
              </h2>
              <button type="button" onClick={() => onNavigate('/live')} className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer">
                {tr('showMore')}
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-4 gap-0 md:gap-4">
              {activeLive.slice(0, 4).map((stream) => (
                <button
                  key={stream.streamId}
                  type="button"
                  onClick={() => onNavigate(`/live/${encodeURIComponent(stream.streamId)}`)}
                  className="text-left group cursor-pointer"
                >
                  <div className="relative aspect-video rounded-none md:rounded-xl overflow-hidden bg-neutral-900">
                    {stream.thumbnailUrl ? (
                      <img src={stream.thumbnailUrl} alt={stream.title} className="w-full h-full object-cover group-hover:scale-[1.03] transition" />
                    ) : (
                      <div className="w-full h-full bg-gradient-to-br from-rose-900 to-neutral-900 flex items-center justify-center">
                        <Radio className="w-8 h-8 text-rose-400" />
                      </div>
                    )}
                    <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white uppercase tracking-wider">
                      <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                      LIVE
                    </span>
                  </div>
                  <div className="px-3.5 md:px-0 pt-2.5 pb-4 md:pb-1">
                    <p className="font-semibold text-[15px] line-clamp-1 group-hover:text-rose-600">{stream.title}</p>
                    <p className="text-xs text-neutral-500 mt-0.5">{stream.channelName}</p>
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Continue Watching Shelf */}
        {!videosLoading && selectedTab === 'all' && continueWatching.length > 0 && (
          <section className="space-y-3">
            <h2 className="px-3.5 md:px-0 text-base md:text-lg font-bold flex items-center gap-2">
              <History className="w-4 h-4 md:w-5 md:h-5 text-rose-600" />
              {tr('continueWatching')}
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-4 gap-0 md:gap-x-4 md:gap-y-8">
              {continueWatching.map(({ video, pct }) => (
                <VideoCard
                  key={`cw-${video.videoId}`}
                  video={video}
                  verified={isChannelVerified(video.ownerUid)}
                  progressPct={pct}
                  autoplayPreview={activePreviewId === video.videoId}
                  previewMuted={previewMuted}
                  onTogglePreviewMute={() => setPreviewMuted((m) => !m)}
                  onHoverStart={handleHoverStart}
                  onHoverEnd={handleHoverEnd}
                  onOpen={handleOpenVideo}
                  onOpenChannel={handleOpenChannel}
                />
              ))}
            </div>
          </section>
        )}

        {/* Main Video Feed — Authentic YouTube Desktop 3-col (md/980px), 4-col (xl/1280px+) */}
        {!videosLoading && displayedVideos.length > 0 && (
          <section className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-4 gap-y-0 md:gap-x-4 md:gap-y-8">
              {displayedVideos.map((video) => (
                <VideoCard
                  key={video.videoId}
                  video={video}
                  verified={!isExternalChannelUid(video.ownerUid) && isChannelVerified(video.ownerUid)}
                  autoplayPreview={activePreviewId === video.videoId}
                  previewMuted={previewMuted}
                  onTogglePreviewMute={() => setPreviewMuted((m) => !m)}
                  onHoverStart={handleHoverStart}
                  onHoverEnd={handleHoverEnd}
                  onOpen={handleOpenVideo}
                  onOpenChannel={(uid) => handleOpenChannel(uid, video.channelName)}
                />
              ))}
            </div>
            {embedsEnabled && liveFeedNextToken && selectedTab !== 'subs' && selectedTab !== 'live' && (
              <div className="flex justify-center pt-1 pb-2">
                <button
                  type="button"
                  disabled={liveFeedLoadingMore}
                  onClick={() => void handleLoadMoreFeed()}
                  className="h-10 px-6 rounded-full bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  {liveFeedLoadingMore
                    ? lang === 'bn'
                      ? 'লোড হচ্ছে...'
                      : 'Loading…'
                    : lang === 'bn'
                      ? 'আরও ভিডিও দেখুন'
                      : 'Load more videos'}
                </button>
              </div>
            )}
          </section>
        )}

        {/* Shorts Shelf */}
        {!videosLoading && shortsVideos.length > 0 && (
          <section className="space-y-3 pt-4 md:pt-6 border-t border-neutral-200 dark:border-neutral-800">
            <div className="px-3.5 md:px-0 flex items-center justify-between">
              <h2 className="text-base md:text-lg font-bold flex items-center gap-2">
                <Clapperboard className="w-4 h-4 md:w-5 md:h-5 text-rose-600" />
                {tr('shortsShelf')}
              </h2>
              <button type="button" onClick={() => onNavigate('/shorts')} className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer">
                {tr('showMore')}
              </button>
            </div>
            <div className="px-3.5 md:px-0 flex gap-3 md:gap-4 overflow-x-auto no-scrollbar pb-2">
              {shortsVideos.map((short) => (
                <VideoCard
                  key={`sh-${short.videoId}`}
                  video={short}
                  verified={isChannelVerified(short.ownerUid)}
                  variant="short"
                  onOpen={handleOpenVideo}
                />
              ))}
            </div>
          </section>
        )}

        {/* Recommended Channels Strip */}
        {!videosLoading && selectedTab !== 'live' && selectedTab !== 'subs' && recommendedChannels.length > 0 && (
          <section className="space-y-3 pt-4 md:pt-6 border-t border-neutral-200 dark:border-neutral-800">
            <div className="px-3.5 md:px-0 flex items-center justify-between">
              <h2 className="text-base md:text-lg font-bold flex items-center gap-2">
                <Users className="w-4 h-4 md:w-5 md:h-5 text-rose-600" />
                {lang === 'bn' ? 'প্রস্তাবিত চ্যানেল' : 'Recommended channels'}
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('/search?type=channels')}
                className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
              >
                {tr('showMore')}
              </button>
            </div>
            <div className="px-3.5 md:px-0 flex gap-3 overflow-x-auto no-scrollbar pb-2">
              {recommendedChannels.map((ch) => (
                <div
                  key={`hrec-${ch.uid}`}
                  className="w-[180px] shrink-0 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#161616] p-3.5 flex flex-col items-center text-center gap-2"
                >
                  <button
                    type="button"
                    onClick={() => handleOpenChannel(ch.uid)}
                    className="w-14 h-14 rounded-full overflow-hidden bg-rose-600 text-white text-lg font-bold flex items-center justify-center cursor-pointer"
                  >
                    {ch.avatarUrl ? (
                      <img src={ch.avatarUrl} alt={ch.name} className="w-full h-full object-cover" />
                    ) : (
                      ch.name.charAt(0).toUpperCase()
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenChannel(ch.uid)}
                    className="w-full min-w-0 cursor-pointer"
                  >
                    <p className="text-sm font-semibold flex items-center justify-center gap-1 truncate hover:underline">
                      <span className="truncate">{ch.name}</span>
                      {isChannelVerified(ch.uid) && <BadgeCheck className="w-3.5 h-3.5 text-sky-500 shrink-0" />}
                    </p>
                    <p className="text-[11px] text-neutral-500 truncate">
                      {ch.subscribersCount > 0 ? `${formatCompactNumber(ch.subscribersCount)} ${tr('subscribers')}` : `@${ch.handle}`}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => void toggleSubscribe({ uid: ch.uid, name: ch.name, avatarUrl: ch.avatarUrl })}
                    className="w-full h-8 rounded-full bg-neutral-950 dark:bg-white text-white dark:text-neutral-950 text-xs font-semibold cursor-pointer hover:opacity-90 transition"
                  >
                    {tr('subscribe')}
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Empty Tab */}
        {!videosLoading && (videos.length > 0 || displayedVideos.length > 0) && displayedVideos.length === 0 && shortsVideos.length === 0 && !(selectedTab === 'live' && activeLive.length > 0) && (
          <div className="py-16 px-4 text-center space-y-3">
            <p className="text-sm text-neutral-500">
              {selectedTab === 'live' ? tr('noLiveStreams') : tr('noCategoryVideos')}
            </p>
            <button
              type="button"
              onClick={() => setSelectedTab('all')}
              className="h-9 px-5 rounded-full bg-neutral-950 dark:bg-white text-white dark:text-neutral-950 text-xs font-semibold cursor-pointer"
            >
              {tr('all')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
