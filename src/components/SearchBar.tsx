import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpLeft,
  BadgeCheck,
  Clock,
  Flame,
  Hash,
  MapPin,
  Play,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { cleanPublicHandle } from '../lib/format';
import {
  clearSearchHistory,
  getAutoFilterSuggestions,
  getLocationSuggestions,
  getSearchHistory,
  getTagSuggestions,
  normalizeText,
  rememberSearchQuery,
  removeSearchHistoryItem,
  scoreChannelMatch,
  scoreVideoMatch,
} from '../lib/searchSuggestions';
import type { Channel } from '../types/media';

interface SearchBarProps {
  value: string;
  onChange: (next: string) => void;
  onSubmitQuery: (q: string) => void;
  onNavigate: (to: string) => void;
  variant?: 'desktop' | 'mobile';
  autoFocus?: boolean;
  onCloseMobile?: () => void;
}

interface FlatSuggestion {
  key: string;
  label: string;
  action: () => void;
}

export const SearchBar: React.FC<SearchBarProps> = ({
  value,
  onChange,
  onSubmitQuery,
  onNavigate,
  variant = 'desktop',
  autoFocus = false,
  onCloseMobile,
}) => {
  const { videos, lang, tr, isChannelVerified, resolveChannelMeta } = useApp();
  const isBn = lang === 'bn';
  const [open, setOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(-1);
  const [history, setHistory] = useState<string[]>(() => getSearchHistory());
  const [publicChannels, setPublicChannels] = useState<Channel[]>([]);
  const [brokenThumbs, setBrokenThumbs] = useState<Record<string, boolean>>({});
  const lastChannelFetchRef = useRef(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const now = Date.now();
    if (now - lastChannelFetchRef.current < 15_000) return;
    lastChannelFetchRef.current = now;
    fetch(`/api/public/channels?t=${now}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { channels?: Record<string, unknown>[] } | null) => {
        if (!data || !Array.isArray(data.channels)) return;
        setPublicChannels(
          data.channels
            .map((raw) => ({
              uid: String(raw.uid || ''),
              name: String(raw.name || 'Channel'),
              handle: String(raw.handle || ''),
              description: String(raw.description || ''),
              category: raw.category ? (String(raw.category) as Channel['category']) : undefined,
              avatarUrl: raw.avatarUrl ? String(raw.avatarUrl) : undefined,
              subscribersCount: Number(raw.subscribersCount || 0),
              videosCount: Number(raw.videosCount || 0),
              verified: Boolean(raw.verified),
            }))
            .filter((c) => c.uid)
        );
      })
      .catch(() => {});
  }, [open]);

  const searchableChannels = useMemo<Channel[]>(() => {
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
        category: (meta.category || c.category || undefined) as Channel['category'],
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
        name: meta.name || 'Channel',
        handle: meta.handle || '',
        description: meta.description || '',
        category: (meta.category || undefined) as Channel['category'],
        avatarUrl: meta.avatarUrl || undefined,
        subscribersCount: 0,
        videosCount: 0,
        verified: isChannelVerified(v.ownerUid),
      });
    });
    return Array.from(merged.values());
  }, [isChannelVerified, publicChannels, resolveChannelMeta, videos]);

  useEffect(() => {
    const onDocMouseDown = (e: MouseEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocMouseDown);
    return () => document.removeEventListener('mousedown', onDocMouseDown);
  }, []);

  // Lock background page scroll on mobile while full-screen YouTube search sheet is open
  useEffect(() => {
    if (variant !== 'mobile' || !open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open, variant]);

  useEffect(() => {
    setActiveIdx(-1);
  }, [value]);

  const q = normalizeText(value);

  const autoFilters = useMemo(
    () => (q ? getAutoFilterSuggestions(q, videos, lang) : []),
    [lang, q, videos]
  );

  const suggestedTags = useMemo(
    () =>
      getTagSuggestions({
        query: q,
        videos,
        lang,
        maxItems: q ? 5 : 8,
      }),
    [lang, q, videos]
  );

  const suggestedLocations = useMemo(
    () => getLocationSuggestions(q, videos, lang, q ? 4 : 5),
    [lang, q, videos]
  );

  const matchedChannels = useMemo(() => {
    if (!q || q.startsWith('#')) return [];
    return searchableChannels
      .map((ch) => ({ ch, score: scoreChannelMatch(ch, q) }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score || b.ch.subscribersCount - a.ch.subscribersCount)
      .slice(0, 4)
      .map((item) => item.ch);
  }, [q, searchableChannels]);

  const matchedVideos = useMemo(() => {
    if (!q) return [];
    return videos
      .map((v) => {
        const meta = resolveChannelMeta(v.ownerUid, {
          name: v.channelName,
          handle: v.channelHandle,
          avatarUrl: v.channelAvatar,
        });
        return {
          v: {
            ...v,
            channelName: meta.name || v.channelName,
            channelHandle: meta.handle || v.channelHandle,
          },
          score: scoreVideoMatch(v, q, { name: meta.name, handle: meta.handle }),
        };
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score || b.v.views - a.v.views)
      .slice(0, 5)
      .map((item) => item.v);
  }, [q, resolveChannelMeta, videos]);

  const filteredHistory = useMemo(() => {
    if (!q) return history.slice(0, 6);
    return history.filter((item) => item.toLowerCase().includes(q)).slice(0, 3);
  }, [history, q]);

  const closeAndReset = () => {
    setOpen(false);
    setActiveIdx(-1);
    onCloseMobile?.();
  };

  const commitSearch = (rawQuery: string) => {
    const clean = rawQuery.trim();
    if (!clean) return;
    setHistory(rememberSearchQuery(clean));
    onChange(clean);
    closeAndReset();
    onSubmitQuery(clean);
  };

  const commitNavigate = (url: string, rememberLabel?: string) => {
    if (rememberLabel) {
      setHistory(rememberSearchQuery(rememberLabel));
    }
    closeAndReset();
    onNavigate(url);
  };

  const flatItems = useMemo<FlatSuggestion[]>(() => {
    const list: FlatSuggestion[] = [];
    if (!q) {
      filteredHistory.forEach((h) => {
        list.push({ key: `hist-${h}`, label: h, action: () => commitSearch(h) });
      });
      suggestedTags.forEach((t) => {
        list.push({
          key: `trend-${t.tag}`,
          label: `#${t.tag}`,
          action: () => commitNavigate(`/search?tag=${encodeURIComponent(t.tag)}`, `#${t.tag}`),
        });
      });
      return list;
    }

    autoFilters.forEach((f) => {
      list.push({ key: `af-${f.id}`, label: f.label, action: () => commitNavigate(f.url, f.label) });
    });
    matchedVideos.forEach((v) => {
      list.push({
        key: `vid-${v.videoId}`,
        label: v.title,
        action: () =>
          commitNavigate(
            v.isShort
              ? `/shorts?id=${encodeURIComponent(v.videoId)}`
              : `/watch/${encodeURIComponent(v.videoId)}`,
            v.title
          ),
      });
    });
    matchedChannels.forEach((c) => {
      list.push({
        key: `ch-${c.uid}`,
        label: c.name,
        action: () => commitNavigate(`/channel/${encodeURIComponent(c.uid)}`, c.name),
      });
    });
    suggestedTags.forEach((t) => {
      list.push({
        key: `tag-${t.tag}`,
        label: `#${t.tag}`,
        action: () => commitNavigate(`/search?tag=${encodeURIComponent(t.tag)}`, `#${t.tag}`),
      });
    });
    suggestedLocations.forEach((loc) => {
      list.push({
        key: `loc-${loc.value}`,
        label: isBn ? loc.labelBn : loc.labelEn,
        action: () =>
          commitNavigate(
            `/search?location=${encodeURIComponent(loc.value)}`,
            isBn ? loc.labelBn : loc.labelEn
          ),
      });
    });
    return list;
  }, [autoFilters, filteredHistory, isBn, matchedChannels, matchedVideos, q, suggestedLocations, suggestedTags]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (activeIdx >= 0 && flatItems[activeIdx]) {
      flatItems[activeIdx].action();
      return;
    }
    const clean = value.trim();
    if (!clean) {
      closeAndReset();
      onNavigate('/search');
      return;
    }
    commitSearch(clean);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      setOpen(false);
      setActiveIdx(-1);
      return;
    }
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      setOpen(true);
      return;
    }
    if (flatItems.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((prev) => (prev + 1) % flatItems.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((prev) => (prev <= 0 ? flatItems.length - 1 : prev - 1));
    }
  };

  const hasContent =
    filteredHistory.length > 0 ||
    autoFilters.length > 0 ||
    matchedVideos.length > 0 ||
    matchedChannels.length > 0 ||
    suggestedTags.length > 0 ||
    suggestedLocations.length > 0;

  let runningIndex = -1;
  const nextIndex = () => {
    runningIndex += 1;
    return runningIndex;
  };

  const dropdown = open && hasContent && (
    <div
      className={
        variant === 'mobile'
          ? 'fixed inset-x-0 top-14 bottom-0 z-50 bg-white dark:bg-[#0F0F0F] overflow-y-auto no-scrollbar pb-24 border-t border-neutral-100 dark:border-neutral-800/80'
          : 'absolute left-0 right-0 top-[calc(100%+6px)] z-50 rounded-2xl bg-white dark:bg-[#1a1a1a] border border-neutral-200 dark:border-neutral-800 shadow-2xl max-h-[74vh] overflow-y-auto no-scrollbar'
      }
    >
      <div className={variant === 'mobile' ? 'w-full max-w-4xl mx-auto' : 'w-full'}>
      {/* EMPTY STATE: Recent searches + Trending Tags + Popular Locations */}
      {!q && (
        <div className="py-2 divide-y divide-neutral-100 dark:divide-neutral-800/80">
          {filteredHistory.length > 0 && (
            <div className="pb-1.5">
              <div className="flex items-center justify-between px-3.5 py-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
                  {isBn ? 'সাম্প্রতিক সার্চ' : 'Recent'}
                </span>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    clearSearchHistory();
                    setHistory([]);
                  }}
                  className="text-[11px] font-medium text-neutral-500 hover:text-rose-600 cursor-pointer"
                >
                  {isBn ? 'সব মুছুন' : 'Clear all'}
                </button>
              </div>
              {filteredHistory.map((item) => {
                const idx = nextIndex();
                return (
                  <div
                    key={`h-${item}`}
                    className={`flex items-center gap-2.5 px-3.5 py-2 text-sm cursor-pointer ${
                      activeIdx === idx
                        ? 'bg-neutral-100 dark:bg-neutral-800'
                        : 'hover:bg-neutral-100/80 dark:hover:bg-neutral-800/60'
                    }`}
                  >
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        commitSearch(item);
                      }}
                      className="flex-1 min-w-0 flex items-center gap-3.5 text-left cursor-pointer py-0.5"
                    >
                      <Clock className="w-4 h-4 text-neutral-500 dark:text-neutral-400 shrink-0" />
                      <span className="truncate font-normal text-neutral-900 dark:text-neutral-100">{item}</span>
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setHistory(removeSearchHistoryItem(item));
                      }}
                      className="p-1.5 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 cursor-pointer shrink-0"
                      aria-label={isBn ? 'মুছুন' : 'Remove'}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onChange(item);
                        inputRef.current?.focus();
                      }}
                      className="p-1.5 text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white cursor-pointer shrink-0"
                      aria-label={isBn ? 'সার্চ বক্সে বসান' : 'Insert query'}
                    >
                      <ArrowUpLeft className="w-4 h-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {suggestedTags.length > 0 && (
            <div className="px-3.5 py-2.5 space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
                <Flame className="w-3.5 h-3.5 text-rose-500" />
                <span>{isBn ? 'জনপ্রিয় ট্যাগ' : 'Trending tags'}</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {suggestedTags.map((t) => {
                  const idx = nextIndex();
                  return (
                    <button
                      key={`tt-${t.tag}`}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        commitNavigate(`/search?tag=${encodeURIComponent(t.tag)}`, `#${t.tag}`);
                      }}
                      className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                        activeIdx === idx
                          ? 'bg-rose-600 text-white'
                          : 'bg-rose-50 dark:bg-rose-950/35 text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-950/60'
                      }`}
                    >
                      <span>#{t.tag}</span>
                      {t.count > 0 && <span className="opacity-70 text-[10px]">{t.count}</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {suggestedLocations.length > 0 && (
            <div className="px-3.5 py-2.5 space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
                <MapPin className="w-3.5 h-3.5 text-emerald-600" />
                <span>{isBn ? 'লোকেশন অনুযায়ী খুঁজুন' : 'Explore by location'}</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {suggestedLocations.map((loc) => (
                  <button
                    key={`pl-${loc.value}`}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      commitNavigate(
                        `/search?location=${encodeURIComponent(loc.value)}`,
                        isBn ? loc.labelBn : loc.labelEn
                      );
                    }}
                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-xs font-medium cursor-pointer transition-colors"
                  >
                    <MapPin className="w-3 h-3 text-neutral-500" />
                    <span>{isBn ? loc.labelBn : loc.labelEn}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TYPING STATE: Auto-filters, Videos, Channels, Tags, Locations */}
      {q && (
        <div className="py-1.5 divide-y divide-neutral-100 dark:divide-neutral-800/80">
          {/* Auto-filter Suggestions */}
          {autoFilters.length > 0 && (
            <div className="pb-1.5">
              <div className="flex items-center gap-1.5 px-3.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
                <SlidersHorizontal className="w-3 h-3 text-rose-500" />
                <span>{isBn ? 'অটো ফিল্টার সাজেশন' : 'Suggested filters'}</span>
              </div>
              {autoFilters.map((f) => {
                const idx = nextIndex();
                const Icon =
                  f.kind === 'location'
                    ? MapPin
                    : f.kind === 'tag'
                      ? Hash
                      : SlidersHorizontal;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      commitNavigate(f.url, f.label);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-sm cursor-pointer ${
                      activeIdx === idx
                        ? 'bg-neutral-100 dark:bg-neutral-800'
                        : 'hover:bg-neutral-100/80 dark:hover:bg-neutral-800/60'
                    }`}
                  >
                    <span className="w-7 h-7 rounded-full bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                      <Icon className="w-3.5 h-3.5" />
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block font-medium truncate">{f.label}</span>
                      <span className="block text-[11px] text-neutral-500">{f.sublabel}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Direct Video Matches */}
          {matchedVideos.length > 0 && (
            <div className="py-1">
              {matchedVideos.map((v) => {
                const idx = nextIndex();
                return (
                  <div
                    key={`mv-${v.videoId}`}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      commitNavigate(
                        v.isShort
                          ? `/shorts?id=${encodeURIComponent(v.videoId)}`
                          : `/watch/${encodeURIComponent(v.videoId)}`,
                        v.title
                      );
                    }}
                    className={`w-full flex items-center gap-2.5 px-3.5 py-2 text-left cursor-pointer ${
                      activeIdx === idx
                        ? 'bg-neutral-100 dark:bg-neutral-800'
                        : 'hover:bg-neutral-100/80 dark:hover:bg-neutral-800/60'
                    }`}
                  >
                    <div className="w-14 h-9 rounded-lg overflow-hidden bg-neutral-100 dark:bg-neutral-800 shrink-0 flex items-center justify-center">
                      {v.thumbnailUrl && !brokenThumbs[v.videoId] ? (
                        <img
                          src={v.thumbnailUrl}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          onError={() =>
                            setBrokenThumbs((prev) =>
                              prev[v.videoId] ? prev : { ...prev, [v.videoId]: true }
                            )
                          }
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Play className="w-3.5 h-3.5 text-neutral-400 fill-neutral-400/70" />
                      )}
                    </div>
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-medium text-neutral-900 dark:text-neutral-100 truncate">
                        {v.title}
                      </span>
                      <span className="block text-xs text-neutral-500 dark:text-neutral-400 truncate">
                        {v.channelName}
                        {v.location ? ` · ${v.location}` : ''}
                      </span>
                    </span>
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onChange(v.title);
                        inputRef.current?.focus();
                      }}
                      className="p-1.5 text-neutral-400 hover:text-neutral-800 dark:hover:text-white cursor-pointer shrink-0"
                      aria-label={isBn ? 'সার্চ বক্সে বসান' : 'Insert query'}
                    >
                      <ArrowUpLeft className="w-4 h-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* Channel Matches */}
          {matchedChannels.length > 0 && (
            <div className="py-1">
              {matchedChannels.map((c) => {
                const idx = nextIndex();
                return (
                  <button
                    key={`mc-${c.uid}`}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      commitNavigate(`/channel/${encodeURIComponent(c.uid)}`, c.name);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3.5 py-2 text-left cursor-pointer ${
                      activeIdx === idx
                        ? 'bg-neutral-100 dark:bg-neutral-800'
                        : 'hover:bg-neutral-100/80 dark:hover:bg-neutral-800/60'
                    }`}
                  >
                    <div className="w-7 h-7 rounded-full overflow-hidden bg-rose-600 text-white text-xs font-bold flex items-center justify-center shrink-0">
                      {c.avatarUrl ? (
                        <img src={c.avatarUrl} alt="" className="w-full h-full object-cover" />
                      ) : (
                        c.name.charAt(0).toUpperCase()
                      )}
                    </div>
                    <span className="flex-1 min-w-0">
                      <span className="flex items-center gap-1 text-sm font-medium truncate">
                        <span className="truncate">{c.name}</span>
                        {isChannelVerified(c.uid) && <BadgeCheck className="w-3.5 h-3.5 text-sky-500 shrink-0" />}
                      </span>
                      {cleanPublicHandle(c.handle, c.uid) && (
                        <span className="block text-[11px] text-neutral-500 truncate">@{cleanPublicHandle(c.handle, c.uid)}</span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Tag Suggestions */}
          {suggestedTags.length > 0 && (
            <div className="px-3.5 py-2 space-y-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500 flex items-center gap-1">
                <Hash className="w-3 h-3 text-rose-500" />
                {isBn ? 'ট্যাগ সাজেশন' : 'Tag suggestions'}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {suggestedTags.map((t) => {
                  const idx = nextIndex();
                  return (
                    <button
                      key={`st-${t.tag}`}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        commitNavigate(`/search?tag=${encodeURIComponent(t.tag)}`, `#${t.tag}`);
                      }}
                      className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-xs font-medium cursor-pointer ${
                        activeIdx === idx
                          ? 'bg-rose-600 text-white'
                          : 'bg-rose-50 dark:bg-rose-950/35 text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-950/60'
                      }`}
                    >
                      <span>#{t.tag}</span>
                      {t.count > 0 && <span className="opacity-70 text-[10px]">{t.count}</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Location Suggestions */}
          {suggestedLocations.length > 0 && (
            <div className="py-1">
              {suggestedLocations.map((loc) => {
                const idx = nextIndex();
                return (
                  <button
                    key={`sl-${loc.value}`}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      commitNavigate(
                        `/search?location=${encodeURIComponent(loc.value)}`,
                        isBn ? loc.labelBn : loc.labelEn
                      );
                    }}
                    className={`w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-sm cursor-pointer ${
                      activeIdx === idx
                        ? 'bg-neutral-100 dark:bg-neutral-800'
                        : 'hover:bg-neutral-100/80 dark:hover:bg-neutral-800/60'
                    }`}
                  >
                    <MapPin className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span className="flex-1 min-w-0 truncate">{isBn ? loc.labelBn : loc.labelEn}</span>
                    {loc.count && loc.count > 0 ? (
                      <span className="text-[11px] text-neutral-500 shrink-0">
                        {isBn ? `${loc.count}টি` : loc.count}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          )}

          {/* Fallback Full Search Action */}
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              commitSearch(value);
            }}
            className="w-full flex items-center gap-3.5 px-4 py-3 text-left text-sm font-medium text-neutral-900 dark:text-neutral-100 hover:bg-neutral-50 dark:hover:bg-neutral-800/50 cursor-pointer"
          >
            <Search className="w-4 h-4 text-neutral-500 shrink-0" />
            <span className="flex-1 truncate">
              {isBn ? `"${value.trim()}" লিখে সব খুঁজুন` : `Search all for "${value.trim()}"`}
            </span>
            <ArrowUpLeft className="w-4 h-4 text-neutral-400 shrink-0" />
          </button>
        </div>
      )}
      </div>
    </div>
  );

  if (variant === 'mobile') {
    return (
      <div ref={containerRef} className="relative flex-1 min-w-0">
        <form onSubmit={handleSubmit} className="flex items-center gap-1.5 w-full">
          <div className="relative flex-1 min-w-0">
            <input
              ref={inputRef}
              type="text"
              autoFocus={autoFocus}
              value={value}
              onFocus={() => setOpen(true)}
              onChange={(e) => {
                onChange(e.target.value);
                setOpen(true);
              }}
              onKeyDown={handleKeyDown}
              placeholder={tr('searchPlaceholder')}
              className="w-full h-9 pl-4 pr-9 rounded-full bg-neutral-100 dark:bg-neutral-800 text-[15px] text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-500 outline-none border border-transparent focus:border-neutral-300 dark:focus:border-neutral-600 transition-colors"
            />
            {value && (
              <button
                type="button"
                onClick={() => {
                  onChange('');
                  inputRef.current?.focus();
                  setOpen(true);
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full hover:bg-neutral-200 dark:hover:bg-neutral-700 flex items-center justify-center text-neutral-500 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
                aria-label={isBn ? 'মুছুন' : 'Clear'}
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <button
            type="submit"
            className="w-9 h-9 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-center shrink-0 text-neutral-800 dark:text-neutral-100 cursor-pointer"
            aria-label={tr('searchBtn')}
          >
            <Search className="w-5 h-5 stroke-[1.9]" />
          </button>
        </form>
        {dropdown}
      </div>
    );
  }

  return (
    <div ref={containerRef} className="relative flex-1 max-w-[600px] w-full">
      <form onSubmit={handleSubmit} className="flex items-center w-full">
        <div className="relative flex-1 min-w-0">
          <input
            ref={inputRef}
            type="text"
            value={value}
            onFocus={() => setOpen(true)}
            onChange={(e) => {
              onChange(e.target.value);
              setOpen(true);
            }}
            onKeyDown={handleKeyDown}
            placeholder={tr('searchPlaceholder')}
            className="w-full h-10 pl-4 pr-9 rounded-l-full bg-white dark:bg-[#121212] border border-neutral-300 dark:border-neutral-700 focus:border-sky-600 dark:focus:border-sky-500 text-sm outline-none transition-colors shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)]"
          />
          {value && (
            <button
              type="button"
              onClick={() => {
                onChange('');
                inputRef.current?.focus();
                setOpen(true);
              }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-800 dark:hover:text-white cursor-pointer"
              aria-label={isBn ? 'মুছুন' : 'Clear'}
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
        <button
          type="submit"
          className="h-10 px-5 rounded-r-full bg-neutral-100 dark:bg-neutral-800 border border-l-0 border-neutral-300 dark:border-neutral-700 hover:bg-neutral-200 dark:hover:bg-neutral-700 flex items-center justify-center cursor-pointer transition-colors"
          aria-label={tr('searchBtn')}
        >
          <Search className="w-4 h-4 text-neutral-700 dark:text-neutral-200" />
        </button>
      </form>
      {dropdown}
    </div>
  );
};
