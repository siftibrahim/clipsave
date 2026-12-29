import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BadgeCheck,
  Clock,
  Hash,
  MapPin,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { VideoCard } from '../components/VideoCard';
import { mapChannelDoc, useApp } from '../context/AppContext';
import { VIDEO_CATEGORIES, getCategoryLabel } from '../lib/categories';
import { db } from '../lib/firebase';
import { formatViews } from '../lib/format';
import { getRecommendedChannels } from '../lib/recommendations';
import {
  buildSearchUrl,
  clearSearchHistory,
  getAutoFilterSuggestions,
  getLocationSuggestions,
  getSearchHistory,
  getTagSuggestions,
  locationMatchesFilter,
  normalizeText,
  rememberSearchQuery,
  removeSearchHistoryItem,
  scoreChannelMatch,
  scoreVideoMatch,
} from '../lib/searchSuggestions';
import {
  isExternalChannelUid,
  isYouTubeEmbedVideo,
  searchYouTubeApiVideos,
} from '../lib/youtube';
import { getStarterPackVideoRecords } from '../lib/youtubeStarterPack';
import type { Channel, VideoCategory, VideoRecord } from '../types/media';

interface SearchPageProps {
  queryText: string;
  initialType?: string;
  initialCategory?: string;
  initialLocation?: string;
  initialTag?: string;
  initialDate?: string;
  initialDuration?: string;
  initialSort?: string;
  onNavigate: (to: string) => void;
  onSearchSubmit: (q: string) => void;
}

type TypeFilter = 'all' | 'videos' | 'shorts' | 'channels';
type DateFilter = 'any' | 'day' | 'week' | 'month';
type DurationFilter = 'any' | 'short' | 'medium' | 'long';
type SortFilter = 'relevance' | 'views' | 'latest';

const VALID_TYPES = new Set<TypeFilter>(['all', 'videos', 'shorts', 'channels']);
const VALID_DATES = new Set<DateFilter>(['any', 'day', 'week', 'month']);
const VALID_DURS = new Set<DurationFilter>(['any', 'short', 'medium', 'long']);
const VALID_SORTS = new Set<SortFilter>(['relevance', 'views', 'latest']);
const VALID_CATS = new Set<string>(VIDEO_CATEGORIES.map((c) => c.slug));

function parseType(val?: string): TypeFilter {
  return VALID_TYPES.has(val as TypeFilter) ? (val as TypeFilter) : 'all';
}
function parseCat(val?: string): 'all' | VideoCategory {
  return val && VALID_CATS.has(val) ? (val as VideoCategory) : 'all';
}
function parseDate(val?: string): DateFilter {
  return VALID_DATES.has(val as DateFilter) ? (val as DateFilter) : 'any';
}
function parseDur(val?: string): DurationFilter {
  return VALID_DURS.has(val as DurationFilter) ? (val as DurationFilter) : 'any';
}
function parseSort(val?: string): SortFilter {
  return VALID_SORTS.has(val as SortFilter) ? (val as SortFilter) : 'relevance';
}

export const SearchPage: React.FC<SearchPageProps> = ({
  queryText,
  initialType,
  initialCategory,
  initialLocation,
  initialTag,
  initialDate,
  initialDuration,
  initialSort,
  onNavigate,
  onSearchSubmit,
}) => {
  const { videos, settings, watchHistory, subscriptions, user, tr, lang, isChannelVerified, resolveChannelMeta } = useApp();
  const isBn = lang === 'bn';

  const [liveApiVideos, setLiveApiVideos] = useState<VideoRecord[]>([]);
  const [liveApiNextToken, setLiveApiNextToken] = useState<string>('');
  const [liveApiLoading, setLiveApiLoading] = useState(false);
  const [liveApiLoadingMore, setLiveApiLoadingMore] = useState(false);

  const [channels, setChannels] = useState<Channel[]>([]);
  const [typeFilter, setTypeFilter] = useState<TypeFilter>(() => parseType(initialType));
  const [categoryFilter, setCategoryFilter] = useState<'all' | VideoCategory>(() => parseCat(initialCategory));
  const [locationFilter, setLocationFilter] = useState<string>(() => (initialLocation || '').trim());
  const [tagFilter, setTagFilter] = useState<string>(() => (initialTag || '').trim().replace(/^#/, ''));
  const [dateFilter, setDateFilter] = useState<DateFilter>(() => parseDate(initialDate));
  const [durationFilter, setDurationFilter] = useState<DurationFilter>(() => parseDur(initialDuration));
  const [sortBy, setSortBy] = useState<SortFilter>(() => parseSort(initialSort));
  const [showFilters, setShowFilters] = useState(false);

  const [locFocused, setLocFocused] = useState(false);
  const [tagFocused, setTagFocused] = useState(false);
  const locBoxRef = useRef<HTMLDivElement | null>(null);
  const tagBoxRef = useRef<HTMLDivElement | null>(null);

  const [history, setHistory] = useState<string[]>(() => getSearchHistory());

  // Sync local filter state when URL params change (e.g. clicking suggestion in header or watch page tag)
  useEffect(() => {
    setTypeFilter(parseType(initialType));
  }, [initialType]);

  useEffect(() => {
    setCategoryFilter(parseCat(initialCategory));
  }, [initialCategory]);

  useEffect(() => {
    setLocationFilter((initialLocation || '').trim());
  }, [initialLocation]);

  useEffect(() => {
    setTagFilter((initialTag || '').trim().replace(/^#/, ''));
  }, [initialTag]);

  useEffect(() => {
    setDateFilter(parseDate(initialDate));
  }, [initialDate]);

  useEffect(() => {
    setDurationFilter(parseDur(initialDuration));
  }, [initialDuration]);

  useEffect(() => {
    setSortBy(parseSort(initialSort));
  }, [initialSort]);

  // Keep URL softly synced when user adjusts filters
  useEffect(() => {
    const nextUrl = buildSearchUrl({
      q: queryText,
      type: typeFilter,
      cat: categoryFilter,
      location: locationFilter,
      tag: tagFilter,
      date: dateFilter,
      dur: durationFilter,
      sort: sortBy,
    });
    const current = window.location.pathname + window.location.search;
    if (current !== nextUrl) {
      window.history.replaceState({}, '', nextUrl);
    }
  }, [categoryFilter, dateFilter, durationFilter, locationFilter, queryText, sortBy, tagFilter, typeFilter]);

  useEffect(() => {
    const onDocDown = (e: MouseEvent) => {
      if (!locBoxRef.current?.contains(e.target as Node)) setLocFocused(false);
      if (!tagBoxRef.current?.contains(e.target as Node)) setTagFocused(false);
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, []);

  useEffect(() => {
    let active = true;
    const loadChannels = async () => {
      const merged = new Map<string, Channel>();

      const [fsRes, apiRes] = await Promise.all([
        getDocs(query(collection(db, 'channels'), where('verified', '==', true), limit(200))).catch(() => null),
        fetch(`/api/public/channels?t=${Date.now()}`, { cache: 'no-store' })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
      ]);

      if (fsRes) {
        fsRes.docs.forEach((d) => {
          const ch = mapChannelDoc(d.id, d.data() as Record<string, unknown>);
          if (ch.verified && !ch.suspended) merged.set(ch.uid, ch);
        });
      }

      if (apiRes && Array.isArray(apiRes.channels)) {
        apiRes.channels.forEach((raw: Record<string, unknown>) => {
          const uid = String(raw.uid || '');
          if (!uid || merged.has(uid)) return;
          merged.set(uid, {
            uid,
            name: String(raw.name || 'Channel'),
            handle: String(raw.handle || ''),
            description: String(raw.description || ''),
            category: raw.category ? (String(raw.category) as VideoCategory) : undefined,
            avatarUrl: raw.avatarUrl ? String(raw.avatarUrl) : undefined,
            bannerUrl: raw.bannerUrl ? String(raw.bannerUrl) : undefined,
            subscribersCount: Number(raw.subscribersCount || 0),
            videosCount: Number(raw.videosCount || 0),
            verified: Boolean(raw.verified),
            ownerVerified: Boolean(raw.ownerVerified || raw.verified),
            accountType: 'channel_owner',
            source: 'server_directory',
          });
        });
      }

      if (active) setChannels(Array.from(merged.values()));
    };
    void loadChannels();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const clean = queryText.trim();
    if (!clean) return;
    setHistory(rememberSearchQuery(clean));
  }, [queryText]);

  const q = normalizeText(queryText);
  const cleanTagFilter = normalizeText(tagFilter).replace(/^#/, '');
  const cleanLocFilter = locationFilter.trim();
  const hasAnyFilterOrQuery = Boolean(
    q ||
      cleanTagFilter ||
      cleanLocFilter ||
      typeFilter !== 'all' ||
      categoryFilter !== 'all' ||
      dateFilter !== 'any' ||
      durationFilter !== 'any' ||
      sortBy !== 'relevance'
  );

  const activeFilterCount =
    (typeFilter !== 'all' ? 1 : 0) +
    (categoryFilter !== 'all' ? 1 : 0) +
    (cleanLocFilter ? 1 : 0) +
    (cleanTagFilter ? 1 : 0) +
    (dateFilter !== 'any' ? 1 : 0) +
    (durationFilter !== 'any' ? 1 : 0) +
    (sortBy !== 'relevance' ? 1 : 0);

  const resetAllFilters = () => {
    setTypeFilter('all');
    setCategoryFilter('all');
    setLocationFilter('');
    setTagFilter('');
    setDateFilter('any');
    setDurationFilter('any');
    setSortBy('relevance');
  };

  const liveChannels = useMemo<Channel[]>(() => {
    const merged = new Map<string, Channel>();
    channels.forEach((c) => {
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
    return Array.from(merged.values());
  }, [channels, isChannelVerified, resolveChannelMeta, videos]);

  const recommendedChannels = useMemo(
    () =>
      getRecommendedChannels({
        channels: liveChannels,
        videos,
        watchHistory,
        subscriptions,
        excludeUid: user?.uid,
        targetCategory: categoryFilter !== 'all' ? categoryFilter : undefined,
        maxItems: 6,
      }),
    [categoryFilter, liveChannels, subscriptions, user?.uid, videos, watchHistory]
  );

  const matchedChannels = useMemo(() => {
    if (q.startsWith('#') || (typeFilter !== 'all' && typeFilter !== 'channels')) return [];
    if (cleanTagFilter || cleanLocFilter) return [];
    if (!q && typeFilter !== 'channels' && categoryFilter === 'all') return [];

    if (!q) {
      return liveChannels
        .filter((ch) => (categoryFilter === 'all' ? true : ch.category === categoryFilter))
        .sort((a, b) => b.subscribersCount - a.subscribersCount);
    }

    return liveChannels
      .filter((ch) => (categoryFilter === 'all' ? true : ch.category === categoryFilter))
      .map((channel) => ({ channel, score: scoreChannelMatch(channel, q) }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score || b.channel.subscribersCount - a.channel.subscribersCount)
      .map((item) => item.channel);
  }, [categoryFilter, cleanLocFilter, cleanTagFilter, liveChannels, q, typeFilter]);

  const matchedVideos = useMemo(() => {
    if (!hasAnyFilterOrQuery || typeFilter === 'channels') return [];
    const now = Date.now();
    const scored = videos
      .map((v) => {
        if (typeFilter === 'shorts' && !v.isShort) return null;
        if (typeFilter === 'videos' && v.isShort) return null;
        if (categoryFilter !== 'all' && v.category !== categoryFilter) return null;
        if (cleanLocFilter && !locationMatchesFilter(v.location, cleanLocFilter)) return null;

        if (cleanTagFilter) {
          const hasTag = v.tags.some((t) => {
            const clean = normalizeText(t).replace(/^#/, '');
            return clean === cleanTagFilter || clean.includes(cleanTagFilter);
          });
          const inText = normalizeText(`${v.title} ${v.description}`).includes(cleanTagFilter);
          if (!hasTag && !inText) return null;
        }

        const meta = resolveChannelMeta(v.ownerUid, {
          name: v.channelName,
          handle: v.channelHandle,
          avatarUrl: v.channelAvatar,
        });
        const relevance = q ? scoreVideoMatch(v, q, { name: meta.name, handle: meta.handle }) : 1;
        if (q && relevance <= 0) return null;

        if (dateFilter === 'day' && now - v.createdAtMs > 86_400_000) return null;
        if (dateFilter === 'week' && now - v.createdAtMs > 7 * 86_400_000) return null;
        if (dateFilter === 'month' && now - v.createdAtMs > 30 * 86_400_000) return null;

        if (durationFilter === 'short' && v.durationSec >= 240) return null;
        if (durationFilter === 'medium' && (v.durationSec < 240 || v.durationSec > 1200)) return null;
        if (durationFilter === 'long' && v.durationSec <= 1200) return null;
        return { v, relevance };
      })
      .filter((x): x is { v: (typeof videos)[number]; relevance: number } => x !== null);

    const byNativeFirst = (cmp: (a: typeof scored[number], b: typeof scored[number]) => number) =>
      scored
        .sort((a, b) => {
          const ae = isYouTubeEmbedVideo(a.v);
          const be = isYouTubeEmbedVideo(b.v);
          if (ae !== be) return ae ? 1 : -1;
          return cmp(a, b);
        })
        .map((x) => x.v);
    if (sortBy === 'views') return byNativeFirst((a, b) => b.v.views - a.v.views);
    if (sortBy === 'latest') return byNativeFirst((a, b) => b.v.createdAtMs - a.v.createdAtMs);
    if (q) return byNativeFirst((a, b) => b.relevance - a.relevance || b.v.views - a.v.views);
    return byNativeFirst((a, b) => b.v.createdAtMs - a.v.createdAtMs);
  }, [
    categoryFilter,
    cleanLocFilter,
    cleanTagFilter,
    dateFilter,
    durationFilter,
    hasAnyFilterOrQuery,
    q,
    resolveChannelMeta,
    sortBy,
    typeFilter,
    videos,
  ]);

  const embedsEnabled = settings.youtubeEmbedsEnabled !== false;

  // Fetch unlimited live embed videos from server proxy when switch is ON
  useEffect(() => {
    if (!embedsEnabled || !hasAnyFilterOrQuery || typeFilter === 'channels' || cleanLocFilter) {
      setLiveApiVideos([]);
      setLiveApiNextToken('');
      setLiveApiLoading(false);
      return;
    }
    let active = true;
    const effectiveQ = queryText.trim() || (cleanTagFilter ? cleanTagFilter : '');
    const timer = window.setTimeout(async () => {
      setLiveApiLoading(true);
      const res = await searchYouTubeApiVideos({
        q: effectiveQ || undefined,
        category: categoryFilter !== 'all' ? categoryFilter : undefined,
        order: sortBy === 'views' ? 'viewCount' : sortBy === 'latest' ? 'date' : 'relevance',
        videoDuration: durationFilter,
        isShort: typeFilter === 'shorts',
        maxResults: 12,
      });
      if (!active) return;
      if (res.enabled && res.configured && res.videos.length > 0) {
        setLiveApiVideos(res.videos);
        setLiveApiNextToken(res.nextPageToken || '');
      } else {
        setLiveApiVideos([]);
        setLiveApiNextToken('');
      }
      setLiveApiLoading(false);
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [
    categoryFilter,
    cleanLocFilter,
    cleanTagFilter,
    durationFilter,
    embedsEnabled,
    hasAnyFilterOrQuery,
    queryText,
    sortBy,
    typeFilter,
  ]);

  const handleLoadMoreLiveVideos = async () => {
    if (!liveApiNextToken || liveApiLoadingMore || !embedsEnabled) return;
    setLiveApiLoadingMore(true);
    const effectiveQ = queryText.trim() || (cleanTagFilter ? cleanTagFilter : '');
    const res = await searchYouTubeApiVideos({
      q: effectiveQ || undefined,
      category: categoryFilter !== 'all' ? categoryFilter : undefined,
      order: sortBy === 'views' ? 'viewCount' : sortBy === 'latest' ? 'date' : 'relevance',
      videoDuration: durationFilter,
      isShort: typeFilter === 'shorts',
      pageToken: liveApiNextToken,
      maxResults: 12,
    });
    if (res.videos.length > 0) {
      setLiveApiVideos((prev) => {
        const seen = new Set(prev.map((x) => x.externalVideoId || x.videoId));
        return [...prev, ...res.videos.filter((x) => !seen.has(x.externalVideoId || x.videoId))];
      });
    }
    setLiveApiNextToken(res.nextPageToken || '');
    setLiveApiLoadingMore(false);
  };

  const combinedVideos = useMemo(() => {
    if (!embedsEnabled) return matchedVideos;
    const effectiveQ = queryText.trim() || (cleanTagFilter ? cleanTagFilter : '');
    const starterExtras =
      liveApiVideos.length === 0 &&
      hasAnyFilterOrQuery &&
      typeFilter !== 'channels' &&
      typeFilter !== 'shorts' &&
      !cleanLocFilter &&
      dateFilter === 'any' &&
      durationFilter === 'any'
        ? getStarterPackVideoRecords(categoryFilter, effectiveQ)
        : [];
    const candidateExtras = liveApiVideos.length > 0 ? liveApiVideos : starterExtras;
    if (candidateExtras.length === 0) return matchedVideos;
    const existingYtIds = new Set<string>();
    for (const v of videos) {
      if (v.externalVideoId) existingYtIds.add(v.externalVideoId);
    }
    for (const v of matchedVideos) {
      if (v.externalVideoId) existingYtIds.add(v.externalVideoId);
    }
    const extra = candidateExtras.filter((v) => !v.externalVideoId || !existingYtIds.has(v.externalVideoId));
    return [...matchedVideos, ...extra];
  }, [
    categoryFilter,
    cleanLocFilter,
    cleanTagFilter,
    dateFilter,
    durationFilter,
    embedsEnabled,
    hasAnyFilterOrQuery,
    liveApiVideos,
    matchedVideos,
    queryText,
    typeFilter,
    videos,
  ]);

  const locationDropdownOptions = useMemo(
    () => getLocationSuggestions(locationFilter, videos, lang, 7),
    [lang, locationFilter, videos]
  );

  const tagDropdownOptions = useMemo(
    () =>
      getTagSuggestions({
        query: tagFilter,
        category: categoryFilter !== 'all' ? categoryFilter : undefined,
        videos,
        lang,
        maxItems: 10,
      }),
    [categoryFilter, lang, tagFilter, videos]
  );

  const trendingTerms = useMemo(
    () => getTagSuggestions({ videos, lang, maxItems: 10 }),
    [lang, videos]
  );

  const popularLocations = useMemo(
    () => getLocationSuggestions('', videos, lang, 8),
    [lang, videos]
  );

  const autoFilterHints = useMemo(
    () => (q ? getAutoFilterSuggestions(q, videos, lang) : []),
    [lang, q, videos]
  );

  // Suggested related tags dynamically extracted from matched videos
  const suggestedRelatedTags = useMemo(() => {
    const counts = new Map<string, number>();
    const sourceList = matchedVideos.length > 0 ? matchedVideos : videos;
    sourceList.forEach((v) => {
      v.tags.forEach((tag) => {
        const clean = tag.trim().replace(/^#/, '');
        if (!clean || clean.toLowerCase() === cleanTagFilter) return;
        counts.set(clean, (counts.get(clean) || 0) + 1);
      });
    });
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([tag]) => tag);
  }, [cleanTagFilter, matchedVideos, videos]);

  const headingTitle = useMemo(() => {
    if (queryText) return `${tr('searchTitle')}: "${queryText}"`;
    if (cleanTagFilter) return `#${cleanTagFilter}`;
    if (cleanLocFilter) return cleanLocFilter;
    if (categoryFilter !== 'all') return getCategoryLabel(categoryFilter, lang);
    return tr('searchTitle');
  }, [categoryFilter, cleanLocFilter, cleanTagFilter, lang, queryText, tr]);

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-6 py-5 sm:py-6 space-y-5">
      {/* Header Row */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h1 className="text-lg sm:text-xl font-bold flex items-center gap-2 min-w-0">
          {cleanLocFilter && !queryText ? (
            <MapPin className="w-5 h-5 text-emerald-600 shrink-0" />
          ) : cleanTagFilter && !queryText ? (
            <Hash className="w-5 h-5 text-rose-600 shrink-0" />
          ) : (
            <Search className="w-5 h-5 text-rose-600 shrink-0" />
          )}
          <span className="truncate">{headingTitle}</span>
        </h1>
        <div className="flex items-center gap-2">
          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="h-9 px-3 rounded-full text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
            >
              {isBn ? 'রিসেট' : 'Reset'}
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            className={`inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full text-xs font-semibold cursor-pointer ${
              activeFilterCount > 0 || showFilters
                ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-950'
                : 'bg-neutral-100 dark:bg-neutral-800'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>{isBn ? 'ফিল্টার' : 'Filters'}</span>
            {activeFilterCount > 0 && (
              <span className="min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center">
                {activeFilterCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Quick Filter Chips Strip (Type + Active Tag/Location/Category + Smart Suggestions) */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
        {(
          [
            { id: 'all', label: isBn ? 'সব' : 'All' },
            { id: 'videos', label: isBn ? 'ভিডিও' : 'Videos' },
            { id: 'shorts', label: isBn ? 'শর্টস' : 'Shorts' },
            { id: 'channels', label: isBn ? 'চ্যানেল' : 'Channels' },
          ] as const
        ).map((item) => {
          const active = typeFilter === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTypeFilter(item.id)}
              className={`shrink-0 h-8 px-3.5 rounded-full text-xs font-semibold cursor-pointer transition-colors ${
                active
                  ? 'bg-neutral-950 dark:bg-white text-white dark:text-neutral-950'
                  : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-200 dark:hover:bg-neutral-700'
              }`}
            >
              {item.label}
            </button>
          );
        })}

        {categoryFilter !== 'all' && (
          <button
            type="button"
            onClick={() => setCategoryFilter('all')}
            className="shrink-0 inline-flex items-center gap-1 h-8 px-3 rounded-full bg-rose-600 text-white text-xs font-semibold cursor-pointer"
          >
            <span>{getCategoryLabel(categoryFilter, lang)}</span>
            <X className="w-3 h-3" />
          </button>
        )}

        {cleanTagFilter && (
          <button
            type="button"
            onClick={() => setTagFilter('')}
            className="shrink-0 inline-flex items-center gap-1 h-8 px-3 rounded-full bg-rose-600 text-white text-xs font-semibold cursor-pointer"
          >
            <span>#{cleanTagFilter}</span>
            <X className="w-3 h-3" />
          </button>
        )}

        {cleanLocFilter && (
          <button
            type="button"
            onClick={() => setLocationFilter('')}
            className="shrink-0 inline-flex items-center gap-1 h-8 px-3 rounded-full bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
          >
            <MapPin className="w-3 h-3" />
            <span>{cleanLocFilter}</span>
            <X className="w-3 h-3" />
          </button>
        )}

        {suggestedRelatedTags.slice(0, 4).map((tag) => (
          <button
            key={`rel-tag-${tag}`}
            type="button"
            onClick={() => setTagFilter(tag)}
            className="shrink-0 h-8 px-3 rounded-full bg-rose-50 dark:bg-rose-950/35 text-rose-600 dark:text-rose-400 text-xs font-medium hover:bg-rose-100 dark:hover:bg-rose-950/60 cursor-pointer"
          >
            #{tag}
          </button>
        ))}
      </div>

      {/* Auto-Filter Suggestions detected from the current query */}
      {autoFilterHints.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-neutral-500 font-medium">
            {isBn ? 'প্রস্তাবিত ফিল্টার:' : 'Suggested:'}
          </span>
          {autoFilterHints.map((hint) => (
            <button
              key={hint.id}
              type="button"
              onClick={() => onNavigate(hint.url)}
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900 hover:border-rose-500 text-xs font-medium cursor-pointer transition-colors"
            >
              {hint.kind === 'location' ? (
                <MapPin className="w-3 h-3 text-emerald-600" />
              ) : hint.kind === 'tag' ? (
                <Hash className="w-3 h-3 text-rose-500" />
              ) : (
                <SlidersHorizontal className="w-3 h-3 text-rose-500" />
              )}
              <span>{hint.label}</span>
            </button>
          ))}
        </div>
      )}

      {/* Expandable Full Filters Panel (with Location & Tag Suggestion Inputs) */}
      {showFilters && (
        <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#141414] p-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="text-neutral-500 block mb-1">{isBn ? 'টাইপ' : 'Type'}</label>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as TypeFilter)}
              className="w-full h-9 px-2.5 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700"
            >
              <option value="all">{isBn ? 'সব' : 'All'}</option>
              <option value="videos">{isBn ? 'ভিডিও' : 'Videos'}</option>
              <option value="shorts">{isBn ? 'শর্টস' : 'Shorts'}</option>
              <option value="channels">{isBn ? 'চ্যানেল' : 'Channels'}</option>
            </select>
          </div>

          <div>
            <label className="text-neutral-500 block mb-1">{isBn ? 'ক্যাটাগরি' : 'Category'}</label>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as 'all' | VideoCategory)}
              className="w-full h-9 px-2.5 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700"
            >
              <option value="all">{isBn ? 'সব ক্যাটাগরি' : 'All categories'}</option>
              {VIDEO_CATEGORIES.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {isBn ? c.nameBn : c.nameEn}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-neutral-500 block mb-1">{isBn ? 'আপলোড সময়' : 'Upload date'}</label>
            <select
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value as DateFilter)}
              className="w-full h-9 px-2.5 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700"
            >
              <option value="any">{isBn ? 'যেকোনো সময়' : 'Anytime'}</option>
              <option value="day">{isBn ? 'আজ' : 'Today'}</option>
              <option value="week">{isBn ? 'এই সপ্তাহ' : 'This week'}</option>
              <option value="month">{isBn ? 'এই মাস' : 'This month'}</option>
            </select>
          </div>

          <div>
            <label className="text-neutral-500 block mb-1">{isBn ? 'দৈর্ঘ্য' : 'Duration'}</label>
            <select
              value={durationFilter}
              onChange={(e) => setDurationFilter(e.target.value as DurationFilter)}
              className="w-full h-9 px-2.5 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700"
            >
              <option value="any">{isBn ? 'যেকোনো' : 'Any'}</option>
              <option value="short">{isBn ? '৪ মিনিটের কম' : 'Under 4 min'}</option>
              <option value="medium">{isBn ? '৪ - ২০ মিনিট' : '4 - 20 min'}</option>
              <option value="long">{isBn ? '২০ মিনিটের বেশি' : 'Over 20 min'}</option>
            </select>
          </div>

          <div>
            <label className="text-neutral-500 block mb-1">{isBn ? 'সর্ট করুন' : 'Sort by'}</label>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortFilter)}
              className="w-full h-9 px-2.5 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700"
            >
              <option value="relevance">{isBn ? 'প্রাসঙ্গিকতা' : 'Relevance'}</option>
              <option value="views">{isBn ? 'সর্বোচ্চ ভিউ' : 'View count'}</option>
              <option value="latest">{isBn ? 'সর্বশেষ' : 'Latest'}</option>
            </select>
          </div>

          {/* Location Filter with Suggestions */}
          <div ref={locBoxRef} className="relative">
            <label className="text-neutral-500 block mb-1">{isBn ? 'লোকেশন' : 'Location'}</label>
            <div className="relative">
              <MapPin className="w-3.5 h-3.5 text-emerald-600 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={locationFilter}
                onFocus={() => setLocFocused(true)}
                onChange={(e) => {
                  setLocationFilter(e.target.value);
                  setLocFocused(true);
                }}
                placeholder={isBn ? 'যেমন: ঢাকা' : 'e.g. Dhaka'}
                className="w-full h-9 pl-8 pr-7 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 outline-none focus:border-emerald-500"
              />
              {locationFilter && (
                <button
                  type="button"
                  onClick={() => setLocationFilter('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            {locFocused && locationDropdownOptions.length > 0 && (
              <div className="absolute left-0 right-0 top-[calc(100%+4px)] z-30 rounded-xl bg-white dark:bg-[#1b1b1b] border border-neutral-200 dark:border-neutral-700 shadow-xl max-h-52 overflow-y-auto py-1">
                {locationDropdownOptions.map((loc) => (
                  <button
                    key={loc.value}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setLocationFilter(loc.value);
                      setLocFocused(false);
                    }}
                    className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                  >
                    <span className="truncate">{isBn ? loc.labelBn : loc.labelEn}</span>
                    {loc.count && loc.count > 0 ? (
                      <span className="text-[10px] text-neutral-400 shrink-0">{loc.count}</span>
                    ) : null}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Tag Filter with Suggestions */}
          <div ref={tagBoxRef} className="relative col-span-2 sm:col-span-1 lg:col-span-2">
            <label className="text-neutral-500 block mb-1">{isBn ? 'ট্যাগ' : 'Tag'}</label>
            <div className="relative">
              <Hash className="w-3.5 h-3.5 text-rose-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={tagFilter}
                onFocus={() => setTagFocused(true)}
                onChange={(e) => {
                  setTagFilter(e.target.value.replace(/^#/, ''));
                  setTagFocused(true);
                }}
                placeholder={isBn ? 'যেমন: বাংলা_গান, viral' : 'e.g. viral, music'}
                className="w-full h-9 pl-8 pr-7 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 outline-none focus:border-rose-500"
              />
              {tagFilter && (
                <button
                  type="button"
                  onClick={() => setTagFilter('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            {tagFocused && tagDropdownOptions.length > 0 && (
              <div className="absolute left-0 right-0 top-[calc(100%+4px)] z-30 rounded-xl bg-white dark:bg-[#1b1b1b] border border-neutral-200 dark:border-neutral-700 shadow-xl max-h-52 overflow-y-auto p-2 flex flex-wrap gap-1.5">
                {tagDropdownOptions.map((opt) => (
                  <button
                    key={opt.tag}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setTagFilter(opt.tag);
                      setTagFocused(false);
                    }}
                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-950/70 text-xs font-medium cursor-pointer"
                  >
                    <span>#{opt.tag}</span>
                    {opt.count > 0 && <span className="text-[10px] opacity-70">{opt.count}</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Discovery / Suggestions when no query and no active filter */}
      {!hasAnyFilterOrQuery && (
        <div className="space-y-6">
          <p className="text-sm text-neutral-500">{tr('typeToSearch')}</p>

          {history.length > 0 && (
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-neutral-400" />
                  {isBn ? 'সাম্প্রতিক সার্চ' : 'Recent searches'}
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    clearSearchHistory();
                    setHistory([]);
                  }}
                  className="text-xs text-neutral-500 hover:text-rose-600 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {isBn ? 'মুছুন' : 'Clear'}
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {history.map((item) => (
                  <div
                    key={item}
                    className="inline-flex items-center h-8 rounded-lg bg-neutral-100 dark:bg-neutral-800 text-xs font-medium"
                  >
                    <button
                      type="button"
                      onClick={() => onSearchSubmit(item)}
                      className="h-full pl-3 pr-1.5 hover:text-rose-600 cursor-pointer"
                    >
                      {item}
                    </button>
                    <button
                      type="button"
                      onClick={() => setHistory(removeSearchHistoryItem(item))}
                      className="h-full pr-2 pl-0.5 text-neutral-400 hover:text-neutral-700 dark:hover:text-white cursor-pointer"
                      aria-label={isBn ? 'মুছুন' : 'Remove'}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {trendingTerms.length > 0 && (
            <section className="space-y-2.5">
              <h2 className="text-sm font-semibold flex items-center gap-1.5">
                <Hash className="w-4 h-4 text-rose-500" />
                {isBn ? 'ট্রেন্ডিং ট্যাগ' : tr('trending')}
              </h2>
              <div className="flex flex-wrap gap-2">
                {trendingTerms.map((term) => (
                  <button
                    key={term.tag}
                    type="button"
                    onClick={() => setTagFilter(term.tag)}
                    className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-950/55 text-xs font-semibold cursor-pointer"
                  >
                    <span>#{term.tag}</span>
                    {term.count > 0 && <span className="text-[10px] opacity-70">{term.count}</span>}
                  </button>
                ))}
              </div>
            </section>
          )}

          {popularLocations.length > 0 && (
            <section className="space-y-2.5">
              <h2 className="text-sm font-semibold flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-emerald-600" />
                {isBn ? 'জনপ্রিয় লোকেশন' : 'Popular locations'}
              </h2>
              <div className="flex flex-wrap gap-2">
                {popularLocations.map((loc) => (
                  <button
                    key={loc.value}
                    type="button"
                    onClick={() => setLocationFilter(loc.value)}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-xs font-medium cursor-pointer"
                  >
                    <MapPin className="w-3.5 h-3.5 text-emerald-600" />
                    <span>{isBn ? loc.labelBn : loc.labelEn}</span>
                    {loc.count && loc.count > 0 ? (
                      <span className="text-[10px] text-neutral-500">{loc.count}</span>
                    ) : null}
                  </button>
                ))}
              </div>
            </section>
          )}

          <section className="space-y-2.5">
            <h2 className="text-sm font-semibold">{isBn ? 'ক্যাটাগরি অনুযায়ী ব্রাউজ করুন' : 'Browse by category'}</h2>
            <div className="flex flex-wrap gap-2">
              {VIDEO_CATEGORIES.map((cat) => (
                <button
                  key={cat.slug}
                  type="button"
                  onClick={() => setCategoryFilter(cat.slug)}
                  className="h-8 px-3.5 rounded-full border border-neutral-200 dark:border-neutral-800 hover:border-rose-500 text-xs font-medium cursor-pointer"
                >
                  {isBn ? cat.nameBn : cat.nameEn}
                </button>
              ))}
            </div>
          </section>

          {recommendedChannels.length > 0 && (
            <section className="space-y-2.5">
              <h2 className="text-sm font-semibold">{isBn ? 'আপনার জন্য প্রস্তাবিত চ্যানেল' : 'Recommended channels'}</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {recommendedChannels.map((c) => (
                  <button
                    key={`rec-${c.uid}`}
                    type="button"
                    onClick={() => onNavigate(`/channel/${encodeURIComponent(c.uid)}`)}
                    className="flex items-center gap-3 p-3 rounded-2xl border border-neutral-200 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-900 text-left cursor-pointer"
                  >
                    <div className="w-11 h-11 rounded-full overflow-hidden bg-rose-600 text-white font-bold flex items-center justify-center shrink-0">
                      {c.avatarUrl ? <img src={c.avatarUrl} alt={c.name} className="w-full h-full object-cover" /> : c.name.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="font-semibold text-sm flex items-center gap-1 truncate">
                        {c.name}
                        {isChannelVerified(c.uid) && <BadgeCheck className="w-4 h-4 text-sky-500 shrink-0" />}
                      </p>
                      <p className="text-xs text-neutral-500 truncate">@{c.handle}</p>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* Matched Channels */}
      {matchedChannels.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-bold text-neutral-500 uppercase tracking-wider">{tr('channelsHeading')}</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {matchedChannels.map((c) => (
              <button
                key={c.uid}
                type="button"
                onClick={() => onNavigate(`/channel/${encodeURIComponent(c.uid)}`)}
                className="flex items-center gap-3 p-3 rounded-2xl border border-neutral-200 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-900 text-left cursor-pointer"
              >
                <div className="w-12 h-12 rounded-full overflow-hidden bg-rose-600 text-white font-bold flex items-center justify-center shrink-0">
                  {c.avatarUrl ? <img src={c.avatarUrl} alt={c.name} className="w-full h-full object-cover" /> : c.name.charAt(0).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <p className="font-semibold text-sm flex items-center gap-1 truncate">
                    {c.name}
                    {isChannelVerified(c.uid) && <BadgeCheck className="w-4 h-4 text-sky-500 shrink-0" />}
                  </p>
                  <p className="text-xs text-neutral-500 truncate">
                    @{c.handle} · {formatViews(c.subscribersCount, lang).replace(/views|ভিউ/i, tr('subscribers'))}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Matched Videos (TwingBox native uploads strictly first, followed by live API embeds) */}
      {hasAnyFilterOrQuery && combinedVideos.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-sm font-bold text-neutral-500 uppercase tracking-wider">
            {tr('videosHeading')} ({combinedVideos.length}{liveApiNextToken ? '+' : ''})
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {combinedVideos.map((v) => (
              <VideoCard
                key={v.videoId}
                video={v}
                verified={!isExternalChannelUid(v.ownerUid) && isChannelVerified(v.ownerUid)}
                onOpen={(vid) =>
                  onNavigate(
                    vid.isShort && !vid.videoId.startsWith('ytlive_')
                      ? `/shorts?id=${encodeURIComponent(vid.videoId)}`
                      : `/watch/${encodeURIComponent(vid.videoId)}`
                  )
                }
                onOpenChannel={(uid) =>
                  isExternalChannelUid(uid)
                    ? onNavigate(`/search?q=${encodeURIComponent(v.channelName)}`)
                    : onNavigate(`/channel/${encodeURIComponent(uid)}`)
                }
              />
            ))}
          </div>
          {liveApiNextToken && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                disabled={liveApiLoadingMore}
                onClick={() => void handleLoadMoreLiveVideos()}
                className="h-10 px-6 rounded-full bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {liveApiLoadingMore
                  ? isBn
                    ? 'লোড হচ্ছে...'
                    : 'Loading…'
                  : isBn
                    ? 'আরও ভিডিও দেখুন'
                    : 'Load more videos'}
              </button>
            </div>
          )}
        </section>
      )}

      {hasAnyFilterOrQuery && liveApiLoading && combinedVideos.length === 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="animate-pulse space-y-2.5">
              <div className="w-full aspect-video rounded-xl bg-neutral-200 dark:bg-neutral-800" />
              <div className="h-4 bg-neutral-200 dark:bg-neutral-800 rounded w-5/6" />
              <div className="h-3 bg-neutral-200 dark:bg-neutral-800 rounded w-1/2" />
            </div>
          ))}
        </div>
      )}

      {hasAnyFilterOrQuery && !liveApiLoading && matchedChannels.length === 0 && combinedVideos.length === 0 && (
        <div className="py-16 text-center space-y-3">
          <p className="text-sm text-neutral-500">{tr('noSearchResults')}</p>
          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="h-9 px-4 rounded-full bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-xs font-semibold cursor-pointer"
            >
              {isBn ? 'ফিল্টার রিসেট করুন' : 'Clear filters'}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
