import React, { useEffect, useMemo, useState } from 'react';
import { BadgeCheck, Clock, Search, SlidersHorizontal, Trash2 } from 'lucide-react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { VideoCard } from '../components/VideoCard';
import { mapChannelDoc, useApp } from '../context/AppContext';
import { db } from '../lib/firebase';
import { formatViews } from '../lib/format';
import type { Channel } from '../types/media';

interface SearchPageProps {
  queryText: string;
  onNavigate: (to: string) => void;
  onSearchSubmit: (q: string) => void;
}

const HISTORY_KEY = 'cs_search_history';

export const SearchPage: React.FC<SearchPageProps> = ({ queryText, onNavigate, onSearchSubmit }) => {
  const { videos, tr, lang, isChannelVerified } = useApp();
  const [channels, setChannels] = useState<Channel[]>([]);
  const [typeFilter, setTypeFilter] = useState<'all' | 'videos' | 'shorts' | 'channels'>('all');
  const [dateFilter, setDateFilter] = useState<'any' | 'day' | 'week' | 'month'>('any');
  const [durationFilter, setDurationFilter] = useState<'any' | 'short' | 'medium' | 'long'>('any');
  const [sortBy, setSortBy] = useState<'relevance' | 'views' | 'latest'>('relevance');
  const [showFilters, setShowFilters] = useState(false);
  const [history, setHistory] = useState<string[]>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
      return Array.isArray(raw) ? raw.map(String).slice(0, 8) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    let active = true;
    const loadChannels = async () => {
      const merged = new Map<string, Channel>();
      const [fsRes, apiRes] = await Promise.all([
        getDocs(query(collection(db, 'channels'), where('verified', '==', true), limit(200))).catch(() => null),
        fetch('/api/public/channels').then((r) => (r.ok ? r.json() : null)).catch(() => null),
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
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const clean = queryText.trim();
    if (!clean) return;
    setHistory((prev) => {
      const next = [clean, ...prev.filter((item) => item.toLowerCase() !== clean.toLowerCase())].slice(0, 8);
      localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
      return next;
    });
  }, [queryText]);

  const q = queryText.trim().replace(/\s+/g, ' ').toLowerCase();
  const isHashtagQuery = q.startsWith('#') && q.length > 1;
  const tagNeedle = isHashtagQuery ? q.slice(1) : q;
  const activeFilterCount =
    (typeFilter !== 'all' ? 1 : 0) +
    (dateFilter !== 'any' ? 1 : 0) +
    (durationFilter !== 'any' ? 1 : 0) +
    (sortBy !== 'relevance' ? 1 : 0);

  const matchedChannels = useMemo(() => {
    if (!q || isHashtagQuery || (typeFilter !== 'all' && typeFilter !== 'channels')) return [];
    const scored = channels
      .map((c) => {
        const name = (c.name || '').trim().replace(/\s+/g, ' ').toLowerCase();
        const handle = (c.handle || '').trim().toLowerCase();
        const desc = (c.description || '').toLowerCase();
        let score = 0;
        if (name === q || handle === q || `@${handle}` === q) score = 100;
        else if (name.startsWith(q) || handle.startsWith(q)) score = 70;
        else if (name.includes(q) || handle.includes(q)) score = 40;
        else if (desc.includes(q)) score = 15;
        return { channel: c, score };
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score || b.channel.subscribersCount - a.channel.subscribersCount);
    return scored.map((item) => item.channel);
  }, [channels, isHashtagQuery, q, typeFilter]);

  const matchedVideos = useMemo(() => {
    if (!q || typeFilter === 'channels') return [];
    const now = Date.now();
    const list = videos.filter((v) => {
      if (typeFilter === 'shorts' && !v.isShort) return false;
      if (typeFilter === 'videos' && v.isShort) return false;
      if (isHashtagQuery) {
        const tagsLower = v.tags.map((t) => t.trim().toLowerCase().replace(/^#/, ''));
        const inTags = tagsLower.some((t) => t === tagNeedle || t.includes(tagNeedle));
        const inText = `${v.title} ${v.description}`.toLowerCase().includes(q);
        if (!inTags && !inText) return false;
      } else {
        const hay = `${v.title} ${v.description} ${v.channelName} ${v.category} ${v.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      if (dateFilter === 'day' && now - v.createdAtMs > 86_400_000) return false;
      if (dateFilter === 'week' && now - v.createdAtMs > 7 * 86_400_000) return false;
      if (dateFilter === 'month' && now - v.createdAtMs > 30 * 86_400_000) return false;

      if (durationFilter === 'short' && v.durationSec >= 240) return false;
      if (durationFilter === 'medium' && (v.durationSec < 240 || v.durationSec > 1200)) return false;
      if (durationFilter === 'long' && v.durationSec <= 1200) return false;
      return true;
    });

    if (sortBy === 'views') return [...list].sort((a, b) => b.views - a.views);
    if (sortBy === 'latest') return [...list].sort((a, b) => b.createdAtMs - a.createdAtMs);
    return list;
  }, [dateFilter, durationFilter, isHashtagQuery, q, sortBy, tagNeedle, typeFilter, videos]);

  const trendingTerms = useMemo(() => {
    const counts = new Map<string, number>();
    videos.forEach((v) => {
      v.tags.forEach((tag) => {
        const clean = tag.trim();
        if (clean) counts.set(clean, (counts.get(clean) || 0) + 1);
      });
    });
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([tag]) => tag);
  }, [videos]);

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-6 py-6 space-y-6">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h1 className="text-xl font-bold flex items-center gap-2">
          <Search className="w-5 h-5 text-rose-600" />
          {queryText ? `${tr('searchTitle')}: "${queryText}"` : tr('searchTitle')}
        </h1>
        <div className="flex items-center gap-2">
          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={() => {
                setTypeFilter('all');
                setDateFilter('any');
                setDurationFilter('any');
                setSortBy('relevance');
              }}
              className="h-9 px-3 rounded-full text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
            >
              {lang === 'bn' ? 'রিসেট' : 'Reset'}
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            className={`inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full text-xs font-semibold cursor-pointer ${
              activeFilterCount > 0
                ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-950'
                : 'bg-neutral-100 dark:bg-neutral-800'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'ফিল্টার' : 'Filters'}</span>
            {activeFilterCount > 0 && (
              <span className="min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center">
                {activeFilterCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {showFilters && (
        <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#141414] p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="text-neutral-500 block mb-1">Type</label>
            <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)} className="w-full h-9 px-2.5 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700">
              <option value="all">All</option>
              <option value="videos">Videos</option>
              <option value="shorts">Shorts</option>
              <option value="channels">Channels</option>
            </select>
          </div>
          <div>
            <label className="text-neutral-500 block mb-1">Upload date</label>
            <select value={dateFilter} onChange={(e) => setDateFilter(e.target.value as typeof dateFilter)} className="w-full h-9 px-2.5 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700">
              <option value="any">Anytime</option>
              <option value="day">Today</option>
              <option value="week">This week</option>
              <option value="month">This month</option>
            </select>
          </div>
          <div>
            <label className="text-neutral-500 block mb-1">Duration</label>
            <select value={durationFilter} onChange={(e) => setDurationFilter(e.target.value as typeof durationFilter)} className="w-full h-9 px-2.5 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700">
              <option value="any">Any</option>
              <option value="short">Under 4 min</option>
              <option value="medium">4 - 20 min</option>
              <option value="long">Over 20 min</option>
            </select>
          </div>
          <div>
            <label className="text-neutral-500 block mb-1">Sort by</label>
            <select value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)} className="w-full h-9 px-2.5 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700">
              <option value="relevance">Relevance</option>
              <option value="views">View count</option>
              <option value="latest">Latest</option>
            </select>
          </div>
        </div>
      )}

      {!q && (
        <div className="space-y-6">
          <p className="text-sm text-neutral-500">{tr('typeToSearch')}</p>
          {history.length > 0 && (
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-neutral-400" />
                  Recent searches
                </h2>
                <button
                  type="button"
                  onClick={() => { localStorage.removeItem(HISTORY_KEY); setHistory([]); }}
                  className="text-xs text-neutral-500 hover:text-rose-600 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Clear
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {history.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => onSearchSubmit(item)}
                    className="h-8 px-3 rounded-lg bg-neutral-100 dark:bg-neutral-800 text-xs font-medium hover:bg-neutral-200 dark:hover:bg-neutral-700 cursor-pointer"
                  >
                    {item}
                  </button>
                ))}
              </div>
            </section>
          )}
          {trendingTerms.length > 0 && (
            <section className="space-y-2.5">
              <h2 className="text-sm font-semibold">{tr('trending')}</h2>
              <div className="flex flex-wrap gap-2">
                {trendingTerms.map((term) => (
                  <button
                    key={term}
                    type="button"
                    onClick={() => onSearchSubmit(`#${term}`)}
                    className="h-8 px-3 rounded-lg bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-400 text-xs font-semibold cursor-pointer"
                  >
                    #{term}
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {q && matchedChannels.length > 0 && (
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
                    {c.verified && <BadgeCheck className="w-4 h-4 text-sky-500 shrink-0" />}
                  </p>
                  <p className="text-xs text-neutral-500 truncate">@{c.handle} · {formatViews(c.subscribersCount, lang).replace(/views|ভিউ/i, tr('subscribers'))}</p>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {q && matchedVideos.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-bold text-neutral-500 uppercase tracking-wider">{tr('videosHeading')}</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {matchedVideos.map((v) => (
              <VideoCard
                key={v.videoId}
                video={v}
                verified={isChannelVerified(v.ownerUid)}
                onOpen={(vid) => onNavigate(vid.isShort ? `/shorts?id=${encodeURIComponent(vid.videoId)}` : `/watch/${encodeURIComponent(vid.videoId)}`)}
                onOpenChannel={(uid) => onNavigate(`/channel/${encodeURIComponent(uid)}`)}
              />
            ))}
          </div>
        </section>
      )}

      {q && matchedChannels.length === 0 && matchedVideos.length === 0 && (
        <div className="py-16 text-center text-sm text-neutral-500">{tr('noSearchResults')}</div>
      )}
    </div>
  );
};
