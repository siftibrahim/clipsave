import React, { useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowLeft,
  ArrowUpDown,
  Award,
  BarChart3,
  Clock,
  ExternalLink,
  Eye,
  Film,
  Heart,
  Loader2,
  MessageSquare,
  Play,
  ThumbsUp,
  TrendingUp,
  Users,
} from 'lucide-react';
import {
  computeVideoRanking,
  fetchChannelDailyStats,
  formatWatchDuration,
  formatWatchMinutesLabel,
  type DailyStatPoint,
  type RankedVideoAnalytics,
} from '../../lib/videoAnalytics';
import { formatBytes, formatRelativeTime } from '../../lib/format';
import type { AppLanguage, VideoRecord } from '../../types/media';

interface StudioAnalyticsTabProps {
  ownerUid: string;
  videos: VideoRecord[];
  subscribersCount: number;
  serverWatchHours: number;
  totalBytes: number;
  lang: AppLanguage;
  onNavigate: (to: string) => void;
}

type RangeKey = 7 | 28 | 90;
type MetricMode = 'views' | 'watchMinutes';
type SortKey = 'rank' | 'views' | 'watchSec' | 'avgViewSec' | 'retentionPct' | 'engagementRatePct';

function RankBadge({ rank }: { rank: number }) {
  if (rank === 1) {
    return (
      <span className="inline-flex items-center justify-center min-w-[28px] h-6 px-1.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30 text-xs font-extrabold font-mono tabular-nums">
        #1
      </span>
    );
  }
  if (rank === 2) {
    return (
      <span className="inline-flex items-center justify-center min-w-[28px] h-6 px-1.5 rounded-full bg-slate-400/15 text-slate-600 dark:text-slate-300 border border-slate-400/30 text-xs font-bold font-mono tabular-nums">
        #2
      </span>
    );
  }
  if (rank === 3) {
    return (
      <span className="inline-flex items-center justify-center min-w-[28px] h-6 px-1.5 rounded-full bg-orange-500/15 text-orange-600 dark:text-orange-400 border border-orange-500/30 text-xs font-bold font-mono tabular-nums">
        #3
      </span>
    );
  }
  return (
    <span className="inline-flex items-center justify-center min-w-[28px] h-6 px-1.5 rounded-full bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 text-xs font-semibold font-mono tabular-nums">
      #{rank}
    </span>
  );
}

export const StudioAnalyticsTab: React.FC<StudioAnalyticsTabProps> = ({
  ownerUid,
  videos,
  subscribersCount,
  serverWatchHours,
  totalBytes,
  lang,
  onNavigate,
}) => {
  const [rangeDays, setRangeDays] = useState<RangeKey>(28);
  const [metric, setMetric] = useState<MetricMode>('views');
  const [sortKey, setSortKey] = useState<SortKey>('rank');
  const [sortAsc, setSortAsc] = useState(false);
  const [selectedVideoId, setSelectedVideoId] = useState<string | null>(null);
  const [dailySeries, setDailySeries] = useState<DailyStatPoint[]>([]);
  const [dailyByVideo, setDailyByVideo] = useState<Record<string, DailyStatPoint[]>>({});
  const [loadingChart, setLoadingChart] = useState(false);

  const rankedVideos = useMemo(() => computeVideoRanking(videos), [videos]);

  useEffect(() => {
    if (!ownerUid || videos.length === 0) {
      setDailySeries([]);
      setDailyByVideo({});
      return;
    }
    let alive = true;
    setLoadingChart(true);
    void fetchChannelDailyStats(videos, ownerUid, rangeDays, lang)
      .then((res) => {
        if (!alive) return;
        setDailySeries(res.series);
        setDailyByVideo(res.byVideo);
      })
      .finally(() => {
        if (alive) setLoadingChart(false);
      });
    return () => {
      alive = false;
    };
  }, [ownerUid, videos, rangeDays, lang]);

  const totals = useMemo(() => {
    const totalViews = rankedVideos.reduce((acc, v) => acc + v.views, 0);
    const firestoreWatchSec = rankedVideos.reduce((acc, v) => acc + v.watchSec, 0);
    const totalWatchSec = Math.max(firestoreWatchSec, Math.round(serverWatchHours * 3600));
    const totalLikes = rankedVideos.reduce((acc, v) => acc + v.likesCount, 0);
    const totalComments = rankedVideos.reduce((acc, v) => acc + v.commentsCount, 0);
    const avgViewSec = totalViews > 0 ? firestoreWatchSec / totalViews : 0;
    const engagementRate = totalViews > 0 ? ((totalLikes + totalComments) / totalViews) * 100 : 0;
    const periodViews = dailySeries.reduce((acc, p) => acc + p.views, 0);
    const periodWatchSec = dailySeries.reduce((acc, p) => acc + p.watchSeconds, 0);
    return {
      totalViews,
      totalWatchSec,
      firestoreWatchSec,
      totalLikes,
      totalComments,
      avgViewSec,
      engagementRate,
      periodViews,
      periodWatchSec,
      topVideo: rankedVideos[0] || null,
    };
  }, [rankedVideos, dailySeries, serverWatchHours]);

  const sortedVideos = useMemo(() => {
    const list = [...rankedVideos];
    list.sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      if (sortKey === 'rank') {
        return sortAsc ? bv - av : av - bv;
      }
      return sortAsc ? av - bv : bv - av;
    });
    return list;
  }, [rankedVideos, sortKey, sortAsc]);

  const selectedVideo: RankedVideoAnalytics | null = useMemo(
    () => (selectedVideoId ? rankedVideos.find((v) => v.videoId === selectedVideoId) || null : null),
    [selectedVideoId, rankedVideos]
  );

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc((prev) => !prev);
    } else {
      setSortKey(key);
      setSortAsc(false);
    }
  };

  const chartData = selectedVideo ? dailyByVideo[selectedVideo.videoId] || [] : dailySeries;
  const chartBarData = useMemo(
    () =>
      rankedVideos.slice(0, 8).map((v) => ({
        name: v.title.length > 16 ? `${v.title.slice(0, 16)}…` : v.title,
        fullTitle: v.title,
        views: v.views,
        watchMinutes: Number(v.watchMinutes.toFixed(1)),
      })),
    [rankedVideos]
  );

  const metricLabel =
    metric === 'views'
      ? lang === 'bn'
        ? 'ভিউ'
        : 'Views'
      : lang === 'bn'
        ? 'ওয়াচ মিনিট'
        : 'Watch minutes';

  // --- Per-Video Deep Analytics View ---
  if (selectedVideo) {
    const vDaily = dailyByVideo[selectedVideo.videoId] || [];
    const periodViews = vDaily.reduce((acc, p) => acc + p.views, 0);
    const periodWatchSec = vDaily.reduce((acc, p) => acc + p.watchSeconds, 0);

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setSelectedVideoId(null)}
            className="inline-flex items-center gap-2 h-9 px-3.5 rounded-full border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] hover:bg-neutral-50 dark:hover:bg-neutral-800 text-xs sm:text-sm font-semibold cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{lang === 'bn' ? 'সব ভিডিও অ্যানালিটিক্সে ফিরুন' : 'Back to Channel Analytics'}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              onNavigate(
                selectedVideo.isShort
                  ? `/shorts?id=${encodeURIComponent(selectedVideo.videoId)}`
                  : `/watch/${encodeURIComponent(selectedVideo.videoId)}`
              )
            }
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-xs sm:text-sm font-semibold cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'ভিডিও দেখুন' : 'Watch video'}</span>
            <ExternalLink className="w-3.5 h-3.5 opacity-80" />
          </button>
        </div>

        {/* Selected Video Header */}
        <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] p-4 sm:p-5 flex flex-col sm:flex-row gap-4">
          <div className="w-full sm:w-44 aspect-video rounded-xl overflow-hidden bg-neutral-100 dark:bg-neutral-800 shrink-0">
            {selectedVideo.thumbnailUrl ? (
              <img
                src={selectedVideo.thumbnailUrl}
                alt={selectedVideo.title}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-neutral-400">
                <Film className="w-6 h-6" />
              </div>
            )}
          </div>
          <div className="flex-1 min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <RankBadge rank={selectedVideo.rank} />
              <span className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                {lang === 'bn'
                  ? `চ্যানেলের ${rankedVideos.length}টি ভিডিওর মধ্যে #${selectedVideo.rank}`
                  : `Ranked #${selectedVideo.rank} of ${rankedVideos.length} uploads`}
              </span>
              {selectedVideo.isShort && (
                <span className="px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-600 dark:text-rose-400 text-[11px] font-bold">
                  Short
                </span>
              )}
            </div>
            <h2 className="text-base sm:text-lg font-bold text-neutral-950 dark:text-white leading-snug">
              {selectedVideo.title}
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              {formatRelativeTime(selectedVideo.createdAtMs, lang)}
              {selectedVideo.durationSec > 0
                ? ` · ${lang === 'bn' ? 'দৈর্ঘ্য' : 'Length'}: ${formatWatchDuration(selectedVideo.durationSec, lang)}`
                : ''}
              {` · ${lang === 'bn' ? 'র‍্যাংকিং স্কোর' : 'Ranking score'}: ${selectedVideo.performanceScore.toFixed(1)}`}
            </p>
          </div>
        </div>

        {/* Per-Video KPIs */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] p-4 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-neutral-500">
              <span>{lang === 'bn' ? 'মোট ভিউ' : 'Total views'}</span>
              <Eye className="w-4 h-4 text-rose-600" />
            </div>
            <p className="text-2xl font-bold font-mono tabular-nums">
              {selectedVideo.views.toLocaleString()}
            </p>
            <p className="text-[11px] text-neutral-500">
              {lang === 'bn' ? `গত ${rangeDays} দিনে: ${periodViews.toLocaleString()}` : `Last ${rangeDays}d: ${periodViews.toLocaleString()}`}
            </p>
          </div>

          <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] p-4 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-neutral-500">
              <span>{lang === 'bn' ? 'মোট ওয়াচ টাইম' : 'Watch time'}</span>
              <Clock className="w-4 h-4 text-rose-600" />
            </div>
            <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums">
              {formatWatchMinutesLabel(selectedVideo.watchSec, lang)}
            </p>
            <p className="text-[11px] text-neutral-500">
              {lang === 'bn'
                ? `গত ${rangeDays} দিনে: ${formatWatchDuration(periodWatchSec, lang)}`
                : `Last ${rangeDays}d: ${formatWatchDuration(periodWatchSec, lang)}`}
            </p>
          </div>

          <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] p-4 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-neutral-500">
              <span>{lang === 'bn' ? 'গড় দেখার সময়' : 'Avg. view duration'}</span>
              <TrendingUp className="w-4 h-4 text-rose-600" />
            </div>
            <p className="text-2xl font-bold font-mono tabular-nums">
              {formatWatchDuration(selectedVideo.avgViewSec, lang)}
            </p>
            <div className="space-y-1">
              <div className="w-full h-1.5 rounded-full bg-neutral-100 dark:bg-neutral-800 overflow-hidden">
                <div
                  className="h-full rounded-full bg-rose-600"
                  style={{ width: `${Math.min(100, Math.round(selectedVideo.retentionPct))}%` }}
                />
              </div>
              <p className="text-[11px] text-neutral-500">
                {lang === 'bn'
                  ? `রিটেনশন: ${selectedVideo.retentionPct.toFixed(1)}%`
                  : `Retention: ${selectedVideo.retentionPct.toFixed(1)}%`}
              </p>
            </div>
          </div>

          <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] p-4 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-neutral-500">
              <span>{lang === 'bn' ? 'এনগেজমেন্ট' : 'Engagement'}</span>
              <ThumbsUp className="w-4 h-4 text-rose-600" />
            </div>
            <p className="text-2xl font-bold font-mono tabular-nums">
              {selectedVideo.engagementRatePct.toFixed(1)}%
            </p>
            <p className="text-[11px] text-neutral-500">
              {selectedVideo.likesCount.toLocaleString()} {lang === 'bn' ? 'লাইক' : 'likes'} ·{' '}
              {selectedVideo.commentsCount.toLocaleString()} {lang === 'bn' ? 'কমেন্ট' : 'comments'}
            </p>
          </div>
        </div>

        {/* Per-Video Daily Chart */}
        <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setMetric('views')}
                className={`h-8 px-3 rounded-full text-xs font-semibold cursor-pointer ${
                  metric === 'views'
                    ? 'bg-rose-600 text-white'
                    : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300'
                }`}
              >
                {lang === 'bn' ? 'দৈনিক ভিউ' : 'Daily Views'}
              </button>
              <button
                type="button"
                onClick={() => setMetric('watchMinutes')}
                className={`h-8 px-3 rounded-full text-xs font-semibold cursor-pointer ${
                  metric === 'watchMinutes'
                    ? 'bg-rose-600 text-white'
                    : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300'
                }`}
              >
                {lang === 'bn' ? 'দৈনিক ওয়াচ মিনিট' : 'Watch Minutes'}
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              {([7, 28, 90] as RangeKey[]).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setRangeDays(d)}
                  className={`h-8 px-3 rounded-full text-xs font-semibold cursor-pointer ${
                    rangeDays === d
                      ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900'
                      : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300'
                  }`}
                >
                  {lang === 'bn' ? `${d} দিন` : `${d}D`}
                </button>
              ))}
            </div>
          </div>

          <div className="h-64 w-full">
            {loadingChart ? (
              <div className="h-full flex items-center justify-center text-neutral-400">
                <Loader2 className="w-5 h-5 animate-spin" />
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <defs>
                    <linearGradient id="twingVideoArea" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#E11D48" stopOpacity={0.32} />
                      <stop offset="95%" stopColor="#E11D48" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.18} />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} allowDecimals={metric === 'watchMinutes'} />
                  <Tooltip
                    contentStyle={{
                      borderRadius: 12,
                      border: '1px solid rgba(120,120,120,0.2)',
                      fontSize: 12,
                    }}
                    formatter={(val: unknown) => [String(val ?? 0), metricLabel]}
                  />
                  <Area
                    type="monotone"
                    dataKey={metric}
                    stroke="#E11D48"
                    strokeWidth={2.5}
                    fill="url(#twingVideoArea)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>
    );
  }

  // --- Channel-Wide YouTube Studio Analytics Overview ---
  return (
    <div className="space-y-6">
      {/* Header Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold flex items-center gap-2 text-neutral-950 dark:text-white">
            <BarChart3 className="w-5 h-5 text-rose-600" />
            {lang === 'bn' ? 'চ্যানেল অ্যানালিটিক্স ও র‍্যাংকিং' : 'Channel Analytics & Ranking'}
          </h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            {lang === 'bn'
              ? 'কোন ভিডিও কত মিনিট দেখা হয়েছে, গড় দেখার সময় এবং র‍্যাংকিং — সরাসরি ডাটাবেজ থেকে।'
              : 'Live watch minutes, retention, and video ranking computed directly from Firestore.'}
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          {([7, 28, 90] as RangeKey[]).map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setRangeDays(d)}
              className={`h-8 px-3.5 rounded-full text-xs font-semibold cursor-pointer transition ${
                rangeDays === d
                  ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900'
                  : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-700'
              }`}
            >
              {lang === 'bn' ? `গত ${d} দিন` : `Last ${d} days`}
            </button>
          ))}
        </div>
      </div>

      {/* Top KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-neutral-500">
            <span>{lang === 'bn' ? 'মোট ভিউ' : 'Total Views'}</span>
            <Eye className="w-4 h-4 text-rose-600" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums">
            {totals.totalViews.toLocaleString()}
          </p>
          <p className="text-[11px] text-neutral-500">
            {lang === 'bn'
              ? `গত ${rangeDays} দিনে: ${totals.periodViews.toLocaleString()}`
              : `Last ${rangeDays}d: ${totals.periodViews.toLocaleString()}`}
          </p>
        </div>

        <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-neutral-500">
            <span>{lang === 'bn' ? 'মোট ওয়াচ টাইম' : 'Watch Time'}</span>
            <Clock className="w-4 h-4 text-rose-600" />
          </div>
          <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums leading-tight">
            {formatWatchMinutesLabel(totals.totalWatchSec, lang)}
          </p>
          <p className="text-[11px] text-neutral-500">
            {lang === 'bn'
              ? `গত ${rangeDays} দিনে: ${formatWatchDuration(totals.periodWatchSec, lang)}`
              : `Last ${rangeDays}d: ${formatWatchDuration(totals.periodWatchSec, lang)}`}
          </p>
        </div>

        <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-neutral-500">
            <span>{lang === 'bn' ? 'সাবস্ক্রাইবার' : 'Subscribers'}</span>
            <Users className="w-4 h-4 text-rose-600" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums">
            {subscribersCount.toLocaleString()}
          </p>
          <p className="text-[11px] text-neutral-500">
            {lang === 'bn'
              ? `গড় দেখা: ${formatWatchDuration(totals.avgViewSec, lang)}`
              : `Avg. duration: ${formatWatchDuration(totals.avgViewSec, lang)}`}
          </p>
        </div>

        <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-neutral-500">
            <span>{lang === 'bn' ? 'এনগেজমেন্ট' : 'Engagement'}</span>
            <Heart className="w-4 h-4 text-rose-600" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums">
            {totals.engagementRate.toFixed(1)}%
          </p>
          <p className="text-[11px] text-neutral-500">
            {totals.totalLikes.toLocaleString()} {lang === 'bn' ? 'লাইক' : 'likes'} ·{' '}
            {totals.totalComments.toLocaleString()} {lang === 'bn' ? 'কমেন্ট' : 'comments'}
          </p>
        </div>
      </div>

      {/* Main Trend Chart */}
      <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-neutral-950 dark:text-white">
            {metric === 'views'
              ? lang === 'bn'
                ? `গত ${rangeDays} দিনের ভিউ ট্রেন্ড`
                : `Views over last ${rangeDays} days`
              : lang === 'bn'
                ? `গত ${rangeDays} দিনের ওয়াচ মিনিট`
                : `Watch minutes over last ${rangeDays} days`}
          </h3>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setMetric('views')}
              className={`h-8 px-3 rounded-full text-xs font-semibold cursor-pointer ${
                metric === 'views'
                  ? 'bg-rose-600 text-white'
                  : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300'
              }`}
            >
              {lang === 'bn' ? 'ভিউ' : 'Views'}
            </button>
            <button
              type="button"
              onClick={() => setMetric('watchMinutes')}
              className={`h-8 px-3 rounded-full text-xs font-semibold cursor-pointer ${
                metric === 'watchMinutes'
                  ? 'bg-rose-600 text-white'
                  : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300'
              }`}
            >
              {lang === 'bn' ? 'ওয়াচ মিনিট' : 'Watch Minutes'}
            </button>
          </div>
        </div>

        <div className="h-64 w-full">
          {loadingChart ? (
            <div className="h-full flex items-center justify-center text-neutral-400">
              <Loader2 className="w-5 h-5 animate-spin" />
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="twingChannelArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#E11D48" stopOpacity={0.32} />
                    <stop offset="95%" stopColor="#E11D48" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.18} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} allowDecimals={metric === 'watchMinutes'} />
                <Tooltip
                  contentStyle={{
                    borderRadius: 12,
                    border: '1px solid rgba(120,120,120,0.2)',
                    fontSize: 12,
                  }}
                  formatter={(val: unknown) => [String(val ?? 0), metricLabel]}
                />
                <Area
                  type="monotone"
                  dataKey={metric}
                  stroke="#E11D48"
                  strokeWidth={2.5}
                  fill="url(#twingChannelArea)"
                />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* Top Ranked Highlight + Comparison Bar Chart */}
      {totals.topVideo && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="rounded-2xl border border-amber-500/30 bg-gradient-to-br from-amber-500/10 via-white to-white dark:from-amber-500/10 dark:via-[#141414] dark:to-[#141414] p-4 sm:p-5 space-y-3">
            <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400">
              <Award className="w-5 h-5" />
              <span className="text-xs font-bold uppercase tracking-wider">
                {lang === 'bn' ? '#১ র‍্যাংকিং ভিডিও' : '#1 Ranked Video'}
              </span>
            </div>
            <div className="aspect-video w-full rounded-xl overflow-hidden bg-neutral-100 dark:bg-neutral-800">
              {totals.topVideo.thumbnailUrl ? (
                <img
                  src={totals.topVideo.thumbnailUrl}
                  alt={totals.topVideo.title}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-neutral-400">
                  <Film className="w-6 h-6" />
                </div>
              )}
            </div>
            <p className="text-sm font-bold line-clamp-2 text-neutral-950 dark:text-white">
              {totals.topVideo.title}
            </p>
            <div className="flex items-center justify-between text-xs text-neutral-600 dark:text-neutral-400">
              <span>{totals.topVideo.views.toLocaleString()} {lang === 'bn' ? 'ভিউ' : 'views'}</span>
              <span>{formatWatchMinutesLabel(totals.topVideo.watchSec, lang)}</span>
            </div>
            <button
              type="button"
              onClick={() => setSelectedVideoId(totals.topVideo!.videoId)}
              className="w-full h-9 rounded-full bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 text-xs font-semibold cursor-pointer"
            >
              {lang === 'bn' ? 'বিস্তারিত অ্যানালিটিক্স দেখুন' : 'View video analytics'}
            </button>
          </div>

          <div className="lg:col-span-2 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] p-4 sm:p-5 space-y-3">
            <h3 className="text-sm font-bold text-neutral-950 dark:text-white">
              {lang === 'bn' ? 'শীর্ষ ভিডিও তুলনা' : 'Top videos comparison'}
            </h3>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartBarData} margin={{ top: 8, right: 12, left: -12, bottom: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.18} />
                  <XAxis dataKey="name" tick={{ fontSize: 10 }} interval={0} angle={-15} textAnchor="end" height={45} />
                  <YAxis tick={{ fontSize: 11 }} allowDecimals={metric === 'watchMinutes'} />
                  <Tooltip
                    contentStyle={{
                      borderRadius: 12,
                      border: '1px solid rgba(120,120,120,0.2)',
                      fontSize: 12,
                    }}
                    formatter={(val: unknown) => [String(val ?? 0), metricLabel]}
                    labelFormatter={(_label, payload) => {
                      const item = payload?.[0]?.payload as { fullTitle?: string } | undefined;
                      return item?.fullTitle || '';
                    }}
                  />
                  <Bar dataKey={metric} fill="#E11D48" radius={[8, 8, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* Full Video Ranking & Watch-Time Table */}
      <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-neutral-950 dark:text-white">
            {lang === 'bn' ? 'সব ভিডিওর র‍্যাংকিং ও ওয়াচ টাইম' : 'All Videos Ranking & Watch Time'}
          </h3>
          <span className="text-[11px] text-neutral-500">
            {lang === 'bn' ? 'বিস্তারিত দেখতে যেকোনো ভিডিওতে ট্যাপ করুন' : 'Tap any video for deep analytics'}
          </span>
        </div>

        {rankedVideos.length === 0 ? (
          <div className="py-12 text-center text-sm text-neutral-500">
            {lang === 'bn' ? 'এখনো কোনো ভিডিও আপলোড করা হয়নি।' : 'No videos uploaded yet.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm min-w-[760px]">
              <thead className="border-b border-neutral-200 dark:border-neutral-800 text-[11px] uppercase text-neutral-500 bg-neutral-50/60 dark:bg-neutral-900/50">
                <tr>
                  <th className="p-3">
                    <button type="button" onClick={() => toggleSort('rank')} className="inline-flex items-center gap-1 cursor-pointer hover:text-neutral-900 dark:hover:text-white">
                      {lang === 'bn' ? 'র‍্যাংক' : 'Rank'}
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="p-3">{lang === 'bn' ? 'ভিডিও' : 'Video'}</th>
                  <th className="p-3">
                    <button type="button" onClick={() => toggleSort('views')} className="inline-flex items-center gap-1 cursor-pointer hover:text-neutral-900 dark:hover:text-white">
                      {lang === 'bn' ? 'ভিউ' : 'Views'}
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="p-3">
                    <button type="button" onClick={() => toggleSort('watchSec')} className="inline-flex items-center gap-1 cursor-pointer hover:text-neutral-900 dark:hover:text-white">
                      {lang === 'bn' ? 'মোট ওয়াচ মিনিট' : 'Watch Time'}
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="p-3">
                    <button type="button" onClick={() => toggleSort('avgViewSec')} className="inline-flex items-center gap-1 cursor-pointer hover:text-neutral-900 dark:hover:text-white">
                      {lang === 'bn' ? 'গড় সময়' : 'Avg. Duration'}
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="p-3">
                    <button type="button" onClick={() => toggleSort('retentionPct')} className="inline-flex items-center gap-1 cursor-pointer hover:text-neutral-900 dark:hover:text-white">
                      {lang === 'bn' ? 'রিটেনশন' : 'Retention'}
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="p-3 text-right">
                    <button type="button" onClick={() => toggleSort('engagementRatePct')} className="inline-flex items-center gap-1 cursor-pointer hover:text-neutral-900 dark:hover:text-white">
                      {lang === 'bn' ? 'লাইক / কমেন্ট' : 'Engagement'}
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {sortedVideos.map((v) => (
                  <tr
                    key={v.videoId}
                    onClick={() => setSelectedVideoId(v.videoId)}
                    className="hover:bg-neutral-50 dark:hover:bg-neutral-800/40 cursor-pointer transition-colors"
                  >
                    <td className="p-3 align-middle">
                      <RankBadge rank={v.rank} />
                    </td>
                    <td className="p-3 align-middle">
                      <div className="flex items-center gap-3 max-w-[290px]">
                        <div className="w-16 aspect-video rounded-lg overflow-hidden bg-neutral-100 dark:bg-neutral-800 shrink-0">
                          {v.thumbnailUrl ? (
                            <img src={v.thumbnailUrl} alt={v.title} className="w-full h-full object-cover" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-neutral-400">
                              <Film className="w-4 h-4" />
                            </div>
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="font-semibold text-neutral-950 dark:text-white truncate">{v.title}</p>
                          <p className="text-[11px] text-neutral-500">
                            {v.isShort ? 'Short · ' : ''}
                            {formatRelativeTime(v.createdAtMs, lang)}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="p-3 align-middle font-mono tabular-nums font-semibold">
                      {v.views.toLocaleString()}
                    </td>
                    <td className="p-3 align-middle font-mono tabular-nums">
                      {formatWatchMinutesLabel(v.watchSec, lang)}
                    </td>
                    <td className="p-3 align-middle font-mono tabular-nums text-neutral-600 dark:text-neutral-300">
                      {formatWatchDuration(v.avgViewSec, lang)}
                    </td>
                    <td className="p-3 align-middle">
                      <div className="w-24 space-y-1">
                        <div className="w-full h-1.5 rounded-full bg-neutral-100 dark:bg-neutral-800 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-rose-600"
                            style={{ width: `${Math.min(100, Math.round(v.retentionPct))}%` }}
                          />
                        </div>
                        <span className="text-[11px] font-mono text-neutral-500 tabular-nums">
                          {v.retentionPct.toFixed(0)}%
                        </span>
                      </div>
                    </td>
                    <td className="p-3 align-middle text-right">
                      <div className="inline-flex items-center gap-2 font-mono text-xs tabular-nums text-neutral-600 dark:text-neutral-300">
                        <span className="inline-flex items-center gap-0.5">
                          <Heart className="w-3.5 h-3.5 text-rose-500" />
                          {v.likesCount.toLocaleString()}
                        </span>
                        <span className="inline-flex items-center gap-0.5">
                          <MessageSquare className="w-3.5 h-3.5 text-neutral-400" />
                          {v.commentsCount.toLocaleString()}
                        </span>
                        <span className="text-[11px] text-neutral-400">({v.engagementRatePct.toFixed(1)}%)</span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <p className="text-xs text-neutral-500">
        {lang === 'bn' ? (
          <>
            চ্যানেলের ব্যবহৃত স্টোরেজ: <strong>{formatBytes(totalBytes)}</strong> · সব ভিউ, ওয়াচ মিনিট এবং র‍্যাংকিং সরাসরি লাইভ Firestore ডাটাবেজ থেকে গণনা করা হয়।
          </>
        ) : (
          <>
            Storage used by your channel: <strong>{formatBytes(totalBytes)}</strong> · Every view, watch minute, and ranking score is calculated directly from live Firestore data.
          </>
        )}
      </p>
    </div>
  );
};
