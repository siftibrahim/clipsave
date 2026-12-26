import React, { useMemo, useState } from 'react';
import {
  Activity,
  Clock,
  DollarSign,
  Eye,
  Film,
  HardDrive,
  Radio,
  Server,
  ShieldAlert,
  TrendingUp,
  Tv2,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatBytes } from '../../lib/format';
import type { ServerAuditLog, ServerHealthPayload } from '../../lib/adminApi';
import type {
  AdPlacement,
  AdminOverviewData,
  Channel,
  LiveStream,
  PayoutRequest,
  ReportItem,
  TransactionRecord,
  UserProfile,
  VideoRecord,
} from '../../types/media';
import {
  type AdminSectionKey,
  EmptyState,
  formatDateTime,
  formatInt,
  formatMoney,
  formatUptime,
  KpiCard,
  SectionHeader,
  StatusText,
} from './adminUi';

type TimeRange = 'daily' | 'weekly' | 'monthly' | 'yearly';

const PIE_COLORS = ['#0ea5e9', '#10b981', '#f59e0b', '#f43f5e', '#8b5cf6', '#64748b'];

function bucketKey(ms: number, range: TimeRange): string {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  if (range === 'daily') return `${y}-${m}-${day}`;
  if (range === 'weekly') {
    const start = new Date(d);
    start.setDate(d.getDate() - d.getDay());
    return `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`;
  }
  if (range === 'monthly') return `${y}-${m}`;
  return `${y}`;
}

function buildBuckets(range: TimeRange): { key: string; label: string }[] {
  const now = new Date();
  const list: { key: string; label: string }[] = [];
  if (range === 'daily') {
    for (let i = 13; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      list.push({
        key: bucketKey(d.getTime(), range),
        label: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      });
    }
  } else if (range === 'weekly') {
    for (let i = 7; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(now.getDate() - i * 7);
      const start = new Date(d);
      start.setDate(d.getDate() - d.getDay());
      list.push({
        key: bucketKey(start.getTime(), range),
        label: `Wk ${start.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`,
      });
    }
  } else if (range === 'monthly') {
    for (let i = 11; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      list.push({
        key: bucketKey(d.getTime(), range),
        label: d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' }),
      });
    }
  } else {
    for (let i = 4; i >= 0; i--) {
      const y = now.getFullYear() - i;
      list.push({ key: String(y), label: String(y) });
    }
  }
  return list;
}

export const AdminDashboardView: React.FC<{
  lang: 'bn' | 'en';
  overview: AdminOverviewData | null;
  health: ServerHealthPayload | null;
  users: UserProfile[];
  channels: Channel[];
  videos: VideoRecord[];
  liveStreams: LiveStream[];
  reports: ReportItem[];
  payouts: PayoutRequest[];
  ads: AdPlacement[];
  transactions: TransactionRecord[];
  auditLogs: ServerAuditLog[];
  commissionPct: number;
  firestoreConnected: boolean;
  onJump: (section: AdminSectionKey) => void;
}> = ({
  lang,
  overview,
  health,
  users,
  channels,
  videos,
  liveStreams,
  reports,
  payouts,
  ads,
  transactions,
  auditLogs,
  commissionPct,
  firestoreConnected,
  onJump,
}) => {
  const [range, setRange] = useState<TimeRange>('daily');

  const kpis = useMemo(() => {
    const activeUsers = users.filter((u) => !u.suspended && !u.banned).length;
    const verifiedChannelOwners =
      users.length > 0
        ? users.filter((u) => Boolean(u.isChannelOwner)).length
        : overview?.verifiedCreatorsCount || 0;
    const regularUsers =
      users.length > 0
        ? Math.max(0, users.length - verifiedChannelOwners)
        : overview?.regularUsersCount || 0;
    const verifiedChannelsCount = channels.filter((c) => Boolean(c.ownerVerified || c.verified)).length;
    const standardVideos = videos.filter((v) => !v.isShort && !v.softDeleted);
    const shortsCount = videos.filter((v) => v.isShort && !v.softDeleted).length;
    const liveActive = liveStreams.filter((l) => l.status === 'live').length;
    const totalViews = videos.reduce((s, v) => s + (v.views || 0), 0);
    const estWatchHours = videos.reduce(
      (s, v) => s + ((v.views || 0) * (v.durationSec || 0)) / 3600,
      0
    );
    const totalSubscribers = channels.reduce((s, c) => s + (c.subscribersCount || 0), 0);

    const adRevenueFromAds = ads.reduce((s, a) => s + (a.revenueUsd || 0), 0);
    const adRevenueFromTx = transactions
      .filter((t) => t.type === 'ad_revenue')
      .reduce((s, t) => s + (t.amountUsd || 0), 0);
    const totalAdRevenue = adRevenueFromTx > 0 ? adRevenueFromTx : adRevenueFromAds;

    const txCommission = transactions
      .filter((t) => t.type === 'commission')
      .reduce((s, t) => s + (t.amountUsd || 0), 0);
    const totalPlatformRevenue =
      txCommission > 0 ? txCommission : totalAdRevenue * (commissionPct / 100);

    const txCreatorEarnings = transactions
      .filter((t) => t.type === 'creator_earning')
      .reduce((s, t) => s + (t.amountUsd || 0), 0);
    const approvedPayouts = payouts
      .filter((p) => p.status === 'approved')
      .reduce((s, p) => s + (p.amountUsd || 0), 0);
    const totalCreatorEarnings =
      txCreatorEarnings > 0
        ? txCreatorEarnings
        : Math.max(0, totalAdRevenue - totalPlatformRevenue, approvedPayouts);

    const openReports = reports.filter((r) => r.status === 'open').length;
    const pendingPayouts = payouts.filter((p) => p.status === 'pending').length;

    return {
      totalUsers: users.length > 0 ? users.length : overview?.totalUsersCount || 0,
      activeUsers,
      verifiedChannelOwners,
      regularUsers,
      verifiedChannelsCount,
      totalChannels: channels.length,
      uploadedVideos: standardVideos.length,
      shortsCount,
      liveTotal: liveStreams.length,
      liveActive,
      totalViews,
      estWatchHours,
      totalSubscribers,
      totalPlatformRevenue,
      totalCreatorEarnings,
      totalAdRevenue,
      openReports,
      pendingPayouts,
    };
  }, [users, channels, videos, liveStreams, ads, transactions, payouts, reports, commissionPct, overview]);

  const timeSeries = useMemo(() => {
    const buckets = buildBuckets(range);
    const map = new Map(
      buckets.map((b) => [
        b.key,
        { label: b.label, users: 0, videos: 0, views: 0, revenue: 0 },
      ])
    );

    users.forEach((u) => {
      if (!u.createdAtMs) return;
      const b = map.get(bucketKey(u.createdAtMs, range));
      if (b) b.users += 1;
    });
    videos.forEach((v) => {
      const b = map.get(bucketKey(v.createdAtMs, range));
      if (b) {
        b.videos += 1;
        b.views += v.views || 0;
      }
    });
    transactions.forEach((tx) => {
      if (tx.type === 'ad_revenue' || tx.type === 'commission') {
        const b = map.get(bucketKey(tx.createdAtMs, range));
        if (b) b.revenue += Number(tx.amountUsd || 0);
      }
    });
    return Array.from(map.values());
  }, [range, users, videos, transactions]);

  const categoryDistribution = useMemo(() => {
    const counts = new Map<string, number>();
    videos.forEach((v) => {
      if (v.softDeleted) return;
      const c = v.category || 'other';
      counts.set(c, (counts.get(c) || 0) + 1);
    });
    return Array.from(counts.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 6);
  }, [videos]);

  const hasChartData = timeSeries.some(
    (d) => d.users > 0 || d.videos > 0 || d.views > 0 || d.revenue > 0
  );

  return (
    <div className="space-y-6">
      <SectionHeader
        title={lang === 'bn' ? 'সুপার অ্যাডমিন ড্যাশবোর্ড' : 'Executive Overview'}
        description={
          lang === 'bn'
            ? 'রিয়েল-টাইম প্ল্যাটফর্ম মেট্রিক্স, আয় ও সার্ভার অবস্থা।'
            : 'Real-time platform metrics computed directly from live records and server health.'
        }
        actions={
          <div className="inline-flex rounded-lg border border-neutral-200 dark:border-neutral-800 p-0.5 bg-neutral-50 dark:bg-neutral-900">
            {(['daily', 'weekly', 'monthly', 'yearly'] as TimeRange[]).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRange(r)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md capitalize transition-colors ${
                  range === r
                    ? 'bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 border border-neutral-200 dark:border-neutral-700'
                    : 'text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200'
                }`}
              >
                {r}
              </button>
            ))}
          </div>
        }
      />

      {/* Alert strip for actionable queues */}
      {(kpis.openReports > 0 || kpis.pendingPayouts > 0 || (overview?.securityAlertsCount || 0) > 0) && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/20 px-4 py-2.5 text-xs">
          <span className="font-semibold text-amber-800 dark:text-amber-300 inline-flex items-center gap-1.5">
            <ShieldAlert className="w-4 h-4" />
            Action Required
          </span>
          {kpis.openReports > 0 && (
            <button
              type="button"
              onClick={() => onJump('reports')}
              className="text-neutral-800 dark:text-neutral-200 hover:underline font-mono tabular-nums"
            >
              {kpis.openReports} open reports
            </button>
          )}
          {kpis.pendingPayouts > 0 && (
            <button
              type="button"
              onClick={() => onJump('finance')}
              className="text-neutral-800 dark:text-neutral-200 hover:underline font-mono tabular-nums"
            >
              {kpis.pendingPayouts} pending payouts
            </button>
          )}
          {(overview?.securityAlertsCount || 0) > 0 && (
            <button
              type="button"
              onClick={() => onJump('security')}
              className="text-neutral-800 dark:text-neutral-200 hover:underline font-mono tabular-nums"
            >
              {overview?.securityAlertsCount} security alerts
            </button>
          )}
        </div>
      )}

      {/* 15 Required KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <KpiCard
          label={lang === 'bn' ? 'মোট নিবন্ধিত অ্যাকাউন্ট' : 'Registered Users'}
          value={formatInt(kpis.totalUsers)}
          meta={`${kpis.activeUsers} active accounts`}
          icon={<Users className="w-4 h-4" />}
          onClick={() => onJump('users')}
        />
        <KpiCard
          label={lang === 'bn' ? 'সাধারণ ইউজার' : 'Regular Users'}
          value={formatInt(kpis.regularUsers)}
          meta={lang === 'bn' ? 'চ্যানেল ভেরিফাই বাকি' : 'Unverified accounts'}
          icon={<UserCheck className="w-4 h-4" />}
          onClick={() => onJump('users')}
        />
        <KpiCard
          label={lang === 'bn' ? 'ভেরিফাইড চ্যানেল মালিক' : 'Verified Channel Owners'}
          value={formatInt(kpis.verifiedChannelOwners)}
          meta={`${overview?.phoneVerifiedCount ?? overview?.verifiedCreatorsCount ?? 0} phone verified`}
          icon={<Tv2 className="w-4 h-4" />}
          tone={kpis.verifiedChannelOwners > 0 ? 'positive' : 'default'}
          onClick={() => onJump('channels')}
        />
        <KpiCard
          label={lang === 'bn' ? 'মোট চ্যানেল' : 'Total Channels'}
          value={formatInt(kpis.totalChannels)}
          meta={`${kpis.verifiedChannelsCount} verified`}
          icon={<Tv2 className="w-4 h-4" />}
          onClick={() => onJump('channels')}
        />
        <KpiCard
          label="Uploaded Videos"
          value={formatInt(kpis.uploadedVideos)}
          meta="Standard videos"
          icon={<Film className="w-4 h-4" />}
          onClick={() => onJump('videos')}
        />
        <KpiCard
          label="Total Shorts"
          value={formatInt(kpis.shortsCount)}
          meta="Short-form clips"
          icon={<Film className="w-4 h-4" />}
          onClick={() => onJump('shorts')}
        />
        <KpiCard
          label="Live Streams"
          value={formatInt(kpis.liveTotal)}
          meta={`${kpis.liveActive} live now`}
          icon={<Radio className="w-4 h-4" />}
          tone={kpis.liveActive > 0 ? 'positive' : 'default'}
          onClick={() => onJump('live')}
        />
        <KpiCard
          label="Total Views"
          value={formatInt(kpis.totalViews)}
          meta="Across all videos"
          icon={<Eye className="w-4 h-4" />}
        />
        <KpiCard
          label="Watch Hours (est.)"
          value={kpis.estWatchHours.toFixed(1)}
          meta="views × duration"
          icon={<Clock className="w-4 h-4" />}
        />
        <KpiCard
          label="Total Subscribers"
          value={formatInt(kpis.totalSubscribers)}
          meta="Channel totals"
          icon={<TrendingUp className="w-4 h-4" />}
        />
        <KpiCard
          label="Platform Revenue"
          value={formatMoney(kpis.totalPlatformRevenue)}
          meta={`Commission ${commissionPct}%`}
          icon={<DollarSign className="w-4 h-4" />}
          tone="positive"
          onClick={() => onJump('finance')}
        />
        <KpiCard
          label="Creator Earnings"
          value={formatMoney(kpis.totalCreatorEarnings)}
          meta={`${kpis.pendingPayouts} pending payouts`}
          icon={<Wallet className="w-4 h-4" />}
          onClick={() => onJump('finance')}
        />
        <KpiCard
          label="Ad Revenue"
          value={formatMoney(kpis.totalAdRevenue)}
          meta={`${ads.filter((a) => a.enabled).length} active placements`}
          icon={<DollarSign className="w-4 h-4" />}
          onClick={() => onJump('ads')}
        />
        <KpiCard
          label="Storage Usage"
          value={formatBytes(overview?.storage?.totalBytes || 0)}
          meta={`${overview?.storage?.totalFiles || 0} stored files`}
          icon={<HardDrive className="w-4 h-4" />}
          onClick={() => onJump('storage')}
        />
        <KpiCard
          label="Server & Database"
          value={health ? 'Online' : 'Checking'}
          meta={`DB: ${firestoreConnected ? 'Connected' : 'Limited'} · Up ${formatUptime(health?.uptimeSec || overview?.uptimeSec || 0)}`}
          icon={<Server className="w-4 h-4" />}
          tone={firestoreConnected && health ? 'positive' : 'warning'}
          onClick={() => onJump('storage')}
        />
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] p-4">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                Growth & Uploads ({range})
              </h3>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                New users and uploaded videos grouped by creation timestamp
              </p>
            </div>
          </div>
          {hasChartData ? (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={timeSeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} stroke="#737373" />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} stroke="#737373" />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#171717',
                      borderColor: '#262626',
                      borderRadius: '8px',
                      fontSize: '12px',
                      color: '#f5f5f5',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="videos"
                    name="Videos"
                    stroke="#0ea5e9"
                    fill="#0ea5e9"
                    fillOpacity={0.18}
                    strokeWidth={2}
                  />
                  <Area
                    type="monotone"
                    dataKey="users"
                    name="Users"
                    stroke="#10b981"
                    fill="#10b981"
                    fillOpacity={0.14}
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptyState
              title="No timeline records yet"
              description="Uploads, sign-ups, and revenue transactions will populate this chart automatically."
            />
          )}
        </div>

        <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] p-4">
          <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            Content by Category
          </h3>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mb-3">
            Distribution of active videos & Shorts
          </p>
          {categoryDistribution.length > 0 ? (
            <div className="h-64 w-full flex flex-col">
              <div className="flex-1 min-h-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={categoryDistribution}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={48}
                      outerRadius={78}
                      paddingAngle={2}
                    >
                      {categoryDistribution.map((_, idx) => (
                        <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-neutral-600 dark:text-neutral-400 pt-1">
                {categoryDistribution.map((c, idx) => (
                  <span key={c.name} className="inline-flex items-center gap-1.5 capitalize font-mono">
                    <span
                      className="w-2 h-2 rounded-full inline-block"
                      style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }}
                    />
                    {c.name} {c.value}
                  </span>
                ))}
              </div>
            </div>
          ) : (
            <EmptyState title="No videos yet" />
          )}
        </div>
      </div>

      {/* Second row: Views/Revenue BarChart + Recent Audit Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] p-4">
          <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            Views & Revenue ({range})
          </h3>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mb-3">
            Aggregated video views and recorded ledger revenue per period
          </p>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={timeSeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} stroke="#737373" />
                <YAxis tick={{ fontSize: 11 }} stroke="#737373" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#171717',
                    borderColor: '#262626',
                    borderRadius: '8px',
                    fontSize: '12px',
                    color: '#f5f5f5',
                  }}
                />
                <Bar dataKey="views" name="Views" fill="#6366f1" radius={[4, 4, 0, 0]} />
                <Bar dataKey="revenue" name="Revenue ($)" fill="#10b981" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] p-4 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 inline-flex items-center gap-1.5">
              <Activity className="w-4 h-4" />
              Recent Admin Activity
            </h3>
            <button
              type="button"
              onClick={() => onJump('audit')}
              className="text-xs text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100"
            >
              View all
            </button>
          </div>
          {auditLogs.length === 0 ? (
            <EmptyState title="No audit events yet" />
          ) : (
            <div className="divide-y divide-neutral-200 dark:divide-neutral-800 overflow-y-auto max-h-56">
              {auditLogs.slice(0, 8).map((log) => (
                <div key={log.logId} className="py-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-neutral-900 dark:text-neutral-100 truncate">
                      {log.action}
                    </span>
                    <StatusText
                      label={log.status}
                      tone={log.status === 'success' ? 'success' : log.status === 'denied' ? 'warning' : 'danger'}
                    />
                  </div>
                  <div className="text-neutral-500 dark:text-neutral-400 truncate mt-0.5 font-mono">
                    {log.actorLabel} · {log.targetType}:{log.targetId.slice(0, 12)} · {formatDateTime(log.timestamp)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
