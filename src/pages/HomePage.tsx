import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Clapperboard, Flame, History, Plus, Radio, Sparkles, TrendingUp, Clock, RefreshCw } from 'lucide-react';
import { VideoCard } from '../components/VideoCard';
import { useApp } from '../context/AppContext';
import { VIDEO_CATEGORIES } from '../lib/categories';
import { trackViralEvent } from '../lib/viralApi';
import type { VideoCategory, VideoRecord } from '../types/media';

interface HomePageProps {
  onNavigate: (to: string) => void;
}

type FeedSort = 'viral' | 'latest' | 'trending' | 'popular';

export const HomePage: React.FC<HomePageProps> = ({ onNavigate }) => {
  const { lang, tr, videos, videosLoading, refreshVideos, refreshViralStats, getViralScore, watchHistory, liveStreams, subscriptions, isChannelVerified } = useApp();
  const [selectedTab, setSelectedTab] = useState<'all' | 'subs' | 'live' | VideoCategory>('all');
  const [sortBy, setSortBy] = useState<FeedSort>('viral');
  const [activePreviewId, setActivePreviewId] = useState<string | null>(null);
  const [previewMuted, setPreviewMuted] = useState(true);
  const hoverPreviewIdRef = useRef<string | null>(null);
  const ratiosRef = useRef<Map<string, number>>(new Map());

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
    if (sortBy === 'popular') return [...base].sort((a, b) => b.views - a.views);
    if (sortBy === 'viral' || sortBy === 'trending') {
      return [...base].sort((a, b) => getViralScore(b) - getViralScore(a));
    }
    return [...base].sort((a, b) => b.createdAtMs - a.createdAtMs);
  }, [continueWatchingIds, getViralScore, selectedTab, sortBy, subbedSet, videos]);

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
      .sort((a, b) => getViralScore(b) - getViralScore(a))
      .slice(0, 10);
  }, [getViralScore, selectedTab, subbedSet, videos]);

  useEffect(() => {
    regularVideos.slice(0, 16).forEach((v) => trackViralEvent(v.videoId, 'impression'));
    shortsVideos.slice(0, 10).forEach((v) => trackViralEvent(v.videoId, 'impression'));
  }, [regularVideos, shortsVideos]);

  // YouTube-style inline feed autoplay: pick the single most visible card in viewport
  useEffect(() => {
    if (videosLoading || regularVideos.length === 0 || typeof IntersectionObserver === 'undefined') {
      return;
    }
    const ratios = ratiosRef.current;
    ratios.clear();

    let debounceTimer: number | null = null;
    const pickBest = () => {
      if (hoverPreviewIdRef.current) return;
      let bestId: string | null = null;
      let bestRatio = 0.52;
      ratios.forEach((ratio, id) => {
        if (ratio > bestRatio) {
          bestRatio = ratio;
          bestId = id;
        }
      });
      setActivePreviewId(bestId);
    };

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          const id = (entry.target as HTMLElement).dataset.previewId;
          if (!id) return;
          ratios.set(id, entry.intersectionRatio);
        });
        if (debounceTimer) window.clearTimeout(debounceTimer);
        debounceTimer = window.setTimeout(pickBest, 260);
      },
      { threshold: [0, 0.25, 0.5, 0.75, 1], rootMargin: '-72px 0px -64px 0px' }
    );

    const cards = document.querySelectorAll<HTMLElement>('[data-preview-id]');
    cards.forEach((card) => observer.observe(card));

    return () => {
      if (debounceTimer) window.clearTimeout(debounceTimer);
      observer.disconnect();
    };
  }, [videosLoading, regularVideos, selectedTab, sortBy]);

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
    onNavigate(video.isShort ? `/shorts?id=${encodeURIComponent(video.videoId)}` : `/watch/${encodeURIComponent(video.videoId)}`);
  };

  const handleOpenChannel = (uid: string) => {
    onNavigate(`/channel/${encodeURIComponent(uid)}`);
  };

  const topTabs: { id: 'all' | 'subs' | 'live' | VideoCategory; label: string }[] = [
    { id: 'all', label: tr('navHome') },
    { id: 'subs', label: lang === 'bn' ? 'সাবস' : 'Subs' },
    { id: 'live', label: tr('navLive') },
    ...VIDEO_CATEGORIES.map((c) => ({ id: c.slug, label: lang === 'bn' ? c.nameBn : c.nameEn })),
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
        {videos.length > 0 && selectedTab !== 'live' && (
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
        {!videosLoading && videos.length === 0 && activeLive.length === 0 && (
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
                  onOpen={handleOpenVideo}
                  onOpenChannel={handleOpenChannel}
                />
              ))}
            </div>
          </section>
        )}

        {/* Main Video Feed — Authentic YouTube Desktop 3-col (md/980px), 4-col (xl/1280px+) */}
        {!videosLoading && videos.length > 0 && regularVideos.length > 0 && (
          <section className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-4 gap-y-0 md:gap-x-4 md:gap-y-8">
            {regularVideos.map((video) => (
              <VideoCard
                key={video.videoId}
                video={video}
                verified={isChannelVerified(video.ownerUid)}
                autoplayPreview={activePreviewId === video.videoId}
                previewMuted={previewMuted}
                onTogglePreviewMute={() => setPreviewMuted((m) => !m)}
                onHoverStart={handleHoverStart}
                onHoverEnd={handleHoverEnd}
                onOpen={handleOpenVideo}
                onOpenChannel={handleOpenChannel}
              />
            ))}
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

        {/* Empty Tab */}
        {!videosLoading && videos.length > 0 && regularVideos.length === 0 && shortsVideos.length === 0 && !(selectedTab === 'live' && activeLive.length > 0) && (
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
