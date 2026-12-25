import React, { useMemo, useState } from 'react';
import { Clapperboard, Flame, History, Plus, Radio, TrendingUp, Clock, RefreshCw } from 'lucide-react';
import welcomeBanner from '../assets/images/studio_welcome_banner_1798189639009.jpg';
import { VideoCard } from '../components/VideoCard';
import { useApp } from '../context/AppContext';
import { VIDEO_CATEGORIES } from '../lib/categories';
import type { VideoCategory, VideoRecord } from '../types/media';

interface HomePageProps {
  onNavigate: (to: string) => void;
}

type FeedSort = 'latest' | 'trending' | 'popular';

export const HomePage: React.FC<HomePageProps> = ({ onNavigate }) => {
  const { lang, tr, videos, videosLoading, refreshVideos, watchHistory, liveStreams, subscriptions } = useApp();
  const [selectedTab, setSelectedTab] = useState<'all' | 'subs' | 'live' | VideoCategory>('all');
  const [sortBy, setSortBy] = useState<FeedSort>('latest');

  const subbedSet = useMemo(() => new Set(subscriptions.map((s) => s.channelUid)), [subscriptions]);

  const regularVideos = useMemo(() => {
    const base = videos.filter((v) => {
      if (v.isShort) return false;
      if (selectedTab === 'all') return true;
      if (selectedTab === 'subs') return subbedSet.has(v.ownerUid);
      if (selectedTab === 'live') return false;
      return v.category === selectedTab;
    });
    if (sortBy === 'popular') return [...base].sort((a, b) => b.views - a.views);
    if (sortBy === 'trending') {
      return [...base].sort(
        (a, b) => (b.views + b.likesCount * 5 + b.commentsCount * 8) - (a.views + a.likesCount * 5 + a.commentsCount * 8)
      );
    }
    return [...base].sort((a, b) => b.createdAtMs - a.createdAtMs);
  }, [selectedTab, sortBy, subbedSet, videos]);

  const shortsVideos = useMemo(
    () =>
      videos
        .filter((v) => {
          if (!v.isShort) return false;
          if (selectedTab === 'all') return true;
          if (selectedTab === 'subs') return subbedSet.has(v.ownerUid);
          if (selectedTab === 'live') return false;
          return v.category === selectedTab;
        })
        .slice(0, 10),
    [selectedTab, subbedSet, videos]
  );

  const activeLive = useMemo(() => liveStreams.filter((s) => s.status === 'live'), [liveStreams]);

  const continueWatching = useMemo(() => {
    const byId = new Map(videos.map((v) => [v.videoId, v]));
    return watchHistory
      .filter((h) => h.progressSec > 5 && h.durationSec > 10 && h.progressSec < h.durationSec * 0.95 && byId.has(h.videoId))
      .slice(0, 4)
      .map((h) => ({ video: byId.get(h.videoId)!, pct: Math.round((h.progressSec / h.durationSec) * 100) }));
  }, [videos, watchHistory]);

  const handleOpenVideo = (video: VideoRecord) => {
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
      {/* Clean Horizontal Pill/Text Filter Strip matching Reference Screenshot */}
      <div className="sticky top-14 z-30 bg-white/95 dark:bg-[#0F0F0F]/95 backdrop-blur-md">
        <div className="px-3 sm:px-6 py-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => onNavigate('/upload')}
            className="shrink-0 w-9 h-9 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-center text-neutral-900 dark:text-neutral-100 cursor-pointer"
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
                className={`shrink-0 h-9 px-3.5 rounded-full text-[15px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  active
                    ? 'bg-rose-50 dark:bg-rose-950/40 text-neutral-950 dark:text-white border border-rose-200/80 dark:border-rose-800/50'
                    : 'text-neutral-900 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 border border-transparent'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Content — Edge-to-Edge on mobile, spacious grid on desktop */}
      <div className="max-w-[1600px] mx-auto px-0 sm:px-6 py-1 sm:py-4 space-y-6 sm:space-y-8">
        {/* Compact Sort Row (shown when feed has videos) */}
        {videos.length > 0 && selectedTab !== 'live' && (
          <div className="hidden sm:flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              {([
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
                    className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-xs font-semibold cursor-pointer transition ${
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
              onClick={() => void refreshVideos()}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-500 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {tr('retry')}
            </button>
          </div>
        )}

        {/* Loading Skeleton */}
        {videosLoading && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-4 gap-y-6">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="animate-pulse space-y-3">
                <div className="w-full aspect-video rounded-none sm:rounded-xl bg-neutral-200 dark:bg-neutral-800" />
                <div className="px-3.5 sm:px-0 flex gap-3">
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

        {/* Clean Dual-CTA Spotlight Card when Catalog is Empty (mirrors reference card cadence) */}
        {!videosLoading && videos.length === 0 && (
          <section className="sm:rounded-2xl overflow-hidden bg-white dark:bg-[#0F0F0F] sm:border sm:border-neutral-200 sm:dark:border-neutral-800 max-w-2xl">
            <div className="relative aspect-video w-full overflow-hidden bg-neutral-950">
              <img src={welcomeBanner} alt="ClipSave Creator Studio" className="w-full h-full object-cover" />
            </div>
            <div className="px-3.5 sm:px-5 py-4 space-y-3">
              <h1 className="text-[19px] sm:text-xl font-bold tracking-tight leading-snug text-neutral-950 dark:text-white">
                {tr('welcomeTitle')}
              </h1>
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-rose-600 text-white text-xs font-extrabold flex items-center justify-center shrink-0">
                  CS
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[13.5px] font-semibold text-neutral-900 dark:text-neutral-100">ClipSave Studio</p>
                  <p className="text-xs text-neutral-500 line-clamp-1">{tr('welcomeSubtitle')}</p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => onNavigate('/live')}
                  className="h-11 rounded-full bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-950 dark:text-white text-sm font-semibold cursor-pointer transition"
                >
                  {tr('goLive')}
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('/upload')}
                  className="h-11 rounded-full bg-neutral-950 dark:bg-white hover:opacity-90 text-white dark:text-neutral-950 text-sm font-semibold cursor-pointer transition"
                >
                  {tr('upload')}
                </button>
              </div>
            </div>
          </section>
        )}

        {/* Live Now Shelf */}
        {!videosLoading && activeLive.length > 0 && (selectedTab === 'all' || selectedTab === 'live') && (
          <section className="space-y-3">
            <div className="px-3.5 sm:px-0 flex items-center justify-between">
              <h2 className="text-base font-bold flex items-center gap-2">
                <Radio className="w-4 h-4 text-rose-600" />
                {tr('liveNow')}
              </h2>
              <button type="button" onClick={() => onNavigate('/live')} className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer">
                {tr('showMore')}
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-0 sm:gap-4">
              {activeLive.slice(0, 4).map((stream) => (
                <button
                  key={stream.streamId}
                  type="button"
                  onClick={() => onNavigate(`/live/${encodeURIComponent(stream.streamId)}`)}
                  className="text-left group cursor-pointer"
                >
                  <div className="relative aspect-video rounded-none sm:rounded-xl overflow-hidden bg-neutral-900">
                    {stream.thumbnailUrl ? (
                      <img src={stream.thumbnailUrl} alt={stream.title} className="w-full h-full object-cover group-hover:scale-[1.03] transition" />
                    ) : (
                      <div className="w-full h-full bg-gradient-to-br from-rose-900 to-neutral-900 flex items-center justify-center">
                        <Radio className="w-8 h-8 text-rose-400" />
                      </div>
                    )}
                    <span className="absolute top-2 left-2 rounded-md bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white uppercase tracking-wider">
                      LIVE
                    </span>
                  </div>
                  <div className="px-3.5 sm:px-0 pt-2.5 pb-4">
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
            <h2 className="px-3.5 sm:px-0 text-base font-bold flex items-center gap-2">
              <History className="w-4 h-4 text-rose-600" />
              {tr('continueWatching')}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-0 sm:gap-4">
              {continueWatching.map(({ video, pct }) => (
                <VideoCard
                  key={`cw-${video.videoId}`}
                  video={video}
                  progressPct={pct}
                  onOpen={handleOpenVideo}
                  onOpenChannel={handleOpenChannel}
                />
              ))}
            </div>
          </section>
        )}

        {/* Main Video Feed */}
        {!videosLoading && videos.length > 0 && regularVideos.length > 0 && (
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-4 gap-y-0 sm:gap-y-7">
            {regularVideos.map((video) => (
              <VideoCard
                key={video.videoId}
                video={video}
                onOpen={handleOpenVideo}
                onOpenChannel={handleOpenChannel}
              />
            ))}
          </section>
        )}

        {/* Shorts Shelf */}
        {!videosLoading && shortsVideos.length > 0 && (
          <section className="space-y-3 pt-2 border-t border-neutral-200 dark:border-neutral-800">
            <div className="px-3.5 sm:px-0 flex items-center justify-between">
              <h2 className="text-base font-bold flex items-center gap-2">
                <Clapperboard className="w-4 h-4 text-rose-600" />
                {tr('shortsShelf')}
              </h2>
              <button type="button" onClick={() => onNavigate('/shorts')} className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer">
                {tr('showMore')}
              </button>
            </div>
            <div className="px-3.5 sm:px-0 flex gap-3 overflow-x-auto no-scrollbar pb-2">
              {shortsVideos.map((short) => (
                <VideoCard
                  key={`sh-${short.videoId}`}
                  video={short}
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
