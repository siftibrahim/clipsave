import React, { useEffect, useState } from 'react';
import {
  BadgeCheck,
  Ban,
  CheckCircle,
  DollarSign,
  Flag,
  HardDrive,
  LogOut,
  MessageSquareLock,
  Server,
  Settings,
  ShieldCheck,
  Smartphone,
  Trash2,
  Users,
  Video,
} from 'lucide-react';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { mapChannelDoc, mapVideoDoc, tsToMs, useApp } from '../context/AppContext';
import { db } from '../lib/firebase';
import { formatBytes, formatRelativeTime } from '../lib/format';
import {
  deleteStoredFile,
  fetchAdminFiles,
  fetchAdminOverview,
  fetchStorageStats,
  type StoredFileSummary,
} from '../lib/storage';
import type {
  AdminOverviewData,
  Channel,
  PayoutRequest,
  ReportItem,
  StorageStats,
  VideoRecord,
} from '../types/media';

interface AdminPageProps {
  onNavigate: (to: string) => void;
}

export const AdminPage: React.FC<AdminPageProps> = ({ onNavigate }) => {
  const {
    isAdmin,
    isFirebaseAdmin,
    superAdminSession,
    signOutSuperAdmin,
    signInGoogle,
    openAuthModal,
    settings,
    updateSettings,
    deleteVideoRecord,
    notify,
    tr,
    lang,
  } = useApp();
  const [tab, setTab] = useState<'overview' | 'files' | 'videos' | 'channels' | 'reports' | 'payouts' | 'settings'>('overview');
  const [storage, setStorage] = useState<StorageStats | null>(null);
  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  const [storedFiles, setStoredFiles] = useState<StoredFileSummary[]>([]);
  const [allVideos, setAllVideos] = useState<VideoRecord[]>([]);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [reports, setReports] = useState<ReportItem[]>([]);
  const [payouts, setPayouts] = useState<PayoutRequest[]>([]);

  const [siteName, setSiteName] = useState(settings.siteName);
  const [commission, setCommission] = useState(String(settings.platformCommissionPct ?? 15));
  const [maintenance, setMaintenance] = useState(settings.maintenanceMode);

  useEffect(() => {
    setSiteName(settings.siteName);
    setCommission(String(settings.platformCommissionPct ?? 15));
    setMaintenance(settings.maintenanceMode);
  }, [settings]);

  useEffect(() => {
    if (!isAdmin) return;
    fetchStorageStats().then(setStorage).catch(() => {});
    fetchAdminOverview(superAdminSession?.token)
      .then((d) => setOverview(d as unknown as AdminOverviewData))
      .catch(() => {});
    fetchAdminFiles(superAdminSession?.token)
      .then(setStoredFiles)
      .catch(() => {});

    if (!isFirebaseAdmin) return;
    getDocs(query(collection(db, 'videos'), limit(100)))
      .then((s) =>
        setAllVideos(
          s.docs
            .map((d) => mapVideoDoc(d.id, d.data() as Record<string, unknown>))
            .sort((a, b) => b.createdAtMs - a.createdAtMs)
        )
      )
      .catch(() => {});
    getDocs(query(collection(db, 'channels'), limit(100)))
      .then((s) => setChannels(s.docs.map((d) => mapChannelDoc(d.id, d.data() as Record<string, unknown>))))
      .catch(() => {});
    getDocs(query(collection(db, 'reports'), limit(100)))
      .then((s) =>
        setReports(
          s.docs
            .map((d) => {
              const x = d.data() as Record<string, unknown>;
              return {
                reportId: String(x.reportId || d.id),
                reporterUid: String(x.reporterUid || ''),
                targetType: String(x.targetType || 'video') as ReportItem['targetType'],
                targetId: String(x.targetId || ''),
                targetTitle: x.targetTitle ? String(x.targetTitle) : undefined,
                reason: String(x.reason || ''),
                details: x.details ? String(x.details) : undefined,
                status: String(x.status || 'open') as ReportItem['status'],
                createdAtMs: tsToMs(x.createdAt),
              };
            })
            .sort((a, b) => b.createdAtMs - a.createdAtMs)
        )
      )
      .catch(() => {});
    getDocs(query(collection(db, 'payoutRequests'), limit(100)))
      .then((s) =>
        setPayouts(
          s.docs
            .map((d) => {
              const x = d.data() as Record<string, unknown>;
              return {
                requestId: String(x.requestId || d.id),
                ownerUid: String(x.ownerUid || ''),
                channelName: String(x.channelName || ''),
                amountUsd: Number(x.amountUsd || 0),
                method: String(x.method || ''),
                accountNote: x.accountNote ? String(x.accountNote) : undefined,
                status: String(x.status || 'pending') as PayoutRequest['status'],
                createdAtMs: tsToMs(x.createdAt),
                updatedAtMs: tsToMs(x.updatedAt),
              };
            })
            .sort((a, b) => b.createdAtMs - a.createdAtMs)
        )
      )
      .catch(() => {});
  }, [isAdmin, isFirebaseAdmin, superAdminSession?.token]);

  if (!isAdmin) {
    return (
      <div className="py-24 text-center space-y-4 px-4">
        <ShieldCheck className="w-12 h-12 text-neutral-400 mx-auto" />
        <p className="text-sm text-neutral-500">{tr('adminDenied')}</p>
        <button
          type="button"
          onClick={openAuthModal}
          className="h-10 px-6 rounded-full bg-rose-600 text-white text-sm font-semibold cursor-pointer"
        >
          {tr('signIn')}
        </button>
      </div>
    );
  }

  const totalViews = allVideos.reduce((acc, v) => acc + v.views, 0);
  const displayStorage = overview?.storage || storage;

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-6 py-6 space-y-6">
      {/* Dedicated Super Admin Command Center Header (distinct internal interface) */}
      <div className="rounded-3xl bg-neutral-950 text-white p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4 border border-neutral-800">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-rose-400">
            <ShieldCheck className="w-4 h-4" />
            <span>{tr('superAdminTitle')}</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight">{tr('adminTitle')}</h1>
          <div className="flex flex-wrap items-center gap-3 text-xs text-neutral-400">
            {superAdminSession && (
              <span className="inline-flex items-center gap-1.5 font-mono">
                <Smartphone className="w-3.5 h-3.5 text-emerald-400" />
                {superAdminSession.maskedPhone}
              </span>
            )}
            <span className="inline-flex items-center gap-1.5">
              <MessageSquareLock className="w-3.5 h-3.5 text-sky-400" />
              BulkSMSBD:{' '}
              {overview?.bulksmsConfigured ?? displayStorage?.bulksmsConfigured
                ? lang === 'bn'
                  ? 'সংযুক্ত'
                  : 'Connected'
                : lang === 'bn'
                  ? 'কনফিগার করা হয়নি'
                  : 'Not configured'}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {superAdminSession && (
            <button
              type="button"
              onClick={async () => {
                await signOutSuperAdmin();
                onNavigate('/');
              }}
              className="h-9 px-4 rounded-full bg-white/10 hover:bg-white/20 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              {tr('superAdminLogout')}
            </button>
          )}
        </div>
      </div>

      {/* Prompt to connect verified Admin Google session if logged in via Phone OTP alone */}
      {superAdminSession && !isFirebaseAdmin && (
        <div className="rounded-2xl border border-amber-300/70 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/30 p-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-amber-900 dark:text-amber-200 max-w-2xl leading-relaxed">
            {lang === 'bn'
              ? 'আপনি মোবাইল ওটিপি দিয়ে সুপার অ্যাডমিন কমান্ড সেন্টারে প্রবেশ করেছেন। স্টোরেজ, ভেরিফায়েড ক্রিয়েটর সংখ্যা ও এসএমএস গেটওয়ে স্ট্যাটাস এখনই দেখতে পারবেন। লাইভ ডাটাবেস মডারেশন (চ্যানেল ভেরিফাই, রিপোর্ট, পেআউট ও সেটিংস) চালু করতে অ্যাডমিন Google অ্যাকাউন্টটি যুক্ত করুন।'
              : 'Your Phone OTP Super Admin session is active for server overview and storage controls. Connect your verified admin Google account to moderate Firestore collections (channels, videos, reports, payouts, settings).'}
          </p>
          <button
            type="button"
            onClick={() => void signInGoogle()}
            className="h-9 px-4 rounded-full bg-amber-600 text-white text-xs font-semibold shrink-0 cursor-pointer"
          >
            {tr('signInGoogle')}
          </button>
        </div>
      )}

      <div className="flex gap-2 border-b border-neutral-200 dark:border-neutral-800 pb-2 overflow-x-auto no-scrollbar">
        {([
          { id: 'overview', label: 'Overview', icon: HardDrive },
          { id: 'files', label: `Files (${storedFiles.length})`, icon: Server },
          { id: 'videos', label: `Videos (${allVideos.length})`, icon: Video },
          { id: 'channels', label: `Channels (${channels.length})`, icon: Users },
          { id: 'reports', label: `Reports (${reports.filter((r) => r.status === 'open').length})`, icon: Flag },
          { id: 'payouts', label: `Payouts (${payouts.filter((p) => p.status === 'pending').length})`, icon: DollarSign },
          { id: 'settings', label: 'Settings', icon: Settings },
        ] as const).map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-1.5 h-9 px-4 rounded-full text-xs sm:text-sm font-semibold whitespace-nowrap cursor-pointer ${
                tab === item.id
                  ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900'
                  : 'bg-neutral-100 dark:bg-neutral-800'
              }`}
            >
              <Icon className="w-4 h-4" />
              {item.label}
            </button>
          );
        })}
      </div>

      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 p-4 bg-white dark:bg-[#141414]">
              <p className="text-xs text-neutral-500">{tr('totalVideos')}</p>
              <p className="text-2xl font-bold font-mono mt-1">
                {isFirebaseAdmin ? allVideos.length : displayStorage?.videoCount || 0}
              </p>
            </div>
            <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 p-4 bg-white dark:bg-[#141414]">
              <p className="text-xs text-neutral-500">{tr('totalChannels')}</p>
              <p className="text-2xl font-bold font-mono mt-1">{channels.length}</p>
            </div>
            <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 p-4 bg-white dark:bg-[#141414]">
              <p className="text-xs text-neutral-500">
                {lang === 'bn' ? 'ফোন ভেরিফায়েড ক্রিয়েটর' : 'Phone-verified creators'}
              </p>
              <p className="text-2xl font-bold font-mono mt-1">{overview?.verifiedCreatorsCount ?? 0}</p>
            </div>
            <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 p-4 bg-white dark:bg-[#141414]">
              <p className="text-xs text-neutral-500">{tr('totalViews')}</p>
              <p className="text-2xl font-bold font-mono mt-1">{totalViews.toLocaleString()}</p>
            </div>
            <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 p-4 bg-white dark:bg-[#141414]">
              <p className="text-xs text-neutral-500">{tr('totalStorage')}</p>
              <p className="text-2xl font-bold font-mono mt-1">{formatBytes(displayStorage?.totalBytes || 0)}</p>
            </div>
          </div>

          <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 p-5 bg-white dark:bg-[#141414] space-y-3">
            <h2 className="font-bold text-sm flex items-center gap-2">
              <Server className="w-4 h-4 text-rose-600" /> Infrastructure & Scale Readiness
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-neutral-50 dark:bg-neutral-900">
                <p className="text-neutral-500">SMS OTP (BulkSMSBD)</p>
                <p className="font-semibold mt-1">
                  {overview?.bulksmsConfigured ?? displayStorage?.bulksmsConfigured
                    ? 'Configured & Active'
                    : 'Set BULKSMSBD_* in Secrets'}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-neutral-50 dark:bg-neutral-900">
                <p className="text-neutral-500">Object Storage</p>
                <p className="font-semibold mt-1">
                  {displayStorage?.r2Configured ? 'Cloudflare R2 configured' : 'Self-hosted Local Disk'}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-neutral-50 dark:bg-neutral-900">
                <p className="text-neutral-500">RTMP Live Ingest</p>
                <p className="font-semibold mt-1">
                  {displayStorage?.rtmpConfigured ? 'Configured' : 'Browser Preview + Firestore Chat'}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-neutral-50 dark:bg-neutral-900">
                <p className="text-neutral-500">Ad Network (AdSense)</p>
                <p className="font-semibold mt-1">
                  {displayStorage?.adsenseConfigured ? 'Configured' : 'Not configured (.env.example)'}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'files' && (
        <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 overflow-x-auto bg-white dark:bg-[#141414]">
          <table className="w-full text-sm text-left min-w-[640px]">
            <thead className="border-b border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500 uppercase">
              <tr>
                <th className="p-3.5">File</th>
                <th className="p-3.5">Type</th>
                <th className="p-3.5">Size</th>
                <th className="p-3.5">Uploaded</th>
                <th className="p-3.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
              {storedFiles.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-6 text-center text-xs text-neutral-500">
                    {lang === 'bn' ? 'স্টোরেজে এখনো কোনো ফাইল নেই।' : 'No files stored yet.'}
                  </td>
                </tr>
              ) : (
                storedFiles.map((f) => (
                  <tr key={f.fileId}>
                    <td className="p-3.5 max-w-xs truncate font-medium">{f.originalName || f.fileId}</td>
                    <td className="p-3.5 text-xs uppercase text-neutral-500">{f.kind}</td>
                    <td className="p-3.5 font-mono text-xs">{formatBytes(f.sizeBytes)}</td>
                    <td className="p-3.5 text-xs text-neutral-500">
                      {new Date(f.createdAt).toLocaleDateString()}
                    </td>
                    <td className="p-3.5 text-right">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await deleteStoredFile(f.kind, f.fileId, superAdminSession?.token);
                            setStoredFiles((prev) => prev.filter((x) => x.fileId !== f.fileId));
                            notify(tr('videoDeleted'), 'info');
                          } catch (err) {
                            notify(err instanceof Error ? err.message : 'Delete failed.', 'error');
                          }
                        }}
                        className="h-8 px-3 rounded-lg bg-rose-50 dark:bg-rose-950/30 text-rose-600 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> {tr('delete')}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'videos' && (
        <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 overflow-x-auto bg-white dark:bg-[#141414]">
          <table className="w-full text-sm text-left min-w-[640px]">
            <thead className="border-b border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500 uppercase">
              <tr>
                <th className="p-3.5">Title</th>
                <th className="p-3.5">Channel</th>
                <th className="p-3.5">Visibility</th>
                <th className="p-3.5">Views</th>
                <th className="p-3.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
              {allVideos.map((v) => (
                <tr key={v.videoId}>
                  <td className="p-3.5 max-w-xs truncate">
                    <button
                      type="button"
                      onClick={() => onNavigate(`/watch/${encodeURIComponent(v.videoId)}`)}
                      className="hover:text-rose-600 font-medium cursor-pointer"
                    >
                      {v.title}
                    </button>
                  </td>
                  <td className="p-3.5 text-xs text-neutral-500">{v.channelName}</td>
                  <td className="p-3.5 text-xs capitalize">{v.visibility}</td>
                  <td className="p-3.5 font-mono text-xs">{v.views}</td>
                  <td className="p-3.5 text-right">
                    <button
                      type="button"
                      onClick={async () => {
                        await deleteVideoRecord(v);
                        setAllVideos((prev) => prev.filter((x) => x.videoId !== v.videoId));
                      }}
                      className="h-8 px-3 rounded-lg bg-rose-50 dark:bg-rose-950/30 text-rose-600 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> {tr('delete')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'channels' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {channels.map((c) => (
            <div
              key={c.uid}
              className="rounded-2xl border border-neutral-200 dark:border-neutral-800 p-4 flex items-center justify-between gap-3 bg-white dark:bg-[#141414]"
            >
              <div className="min-w-0">
                <p className="font-semibold text-sm flex items-center gap-1 truncate">
                  {c.name}
                  {c.verified && <BadgeCheck className="w-4 h-4 text-sky-500 shrink-0" />}
                </p>
                <p className="text-xs text-neutral-500">
                  @{c.handle} · {c.subscribersCount} subs · {c.suspended ? 'Suspended' : 'Active'}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={async () => {
                    const next = !c.verified;
                    await updateDoc(doc(db, 'channels', c.uid), { verified: next, updatedAt: serverTimestamp() });
                    setChannels((prev) => prev.map((x) => (x.uid === c.uid ? { ...x, verified: next } : x)));
                    notify(tr('savedSuccess'), 'success');
                  }}
                  className="h-8 px-3 rounded-lg bg-sky-50 dark:bg-sky-950/30 text-sky-600 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <BadgeCheck className="w-3.5 h-3.5" /> {c.verified ? 'Unverify' : 'Verify'}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const next = !c.suspended;
                    await updateDoc(doc(db, 'channels', c.uid), { suspended: next, updatedAt: serverTimestamp() });
                    setChannels((prev) => prev.map((x) => (x.uid === c.uid ? { ...x, suspended: next } : x)));
                    notify(tr('savedSuccess'), 'info');
                  }}
                  className="h-8 px-3 rounded-lg bg-rose-50 dark:bg-rose-950/30 text-rose-600 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Ban className="w-3.5 h-3.5" /> {c.suspended ? 'Restore' : 'Suspend'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'reports' && (
        <div className="space-y-3">
          {reports.length === 0 ? (
            <p className="text-sm text-neutral-500">No reports in queue.</p>
          ) : (
            reports.map((r) => (
              <div
                key={r.reportId}
                className="rounded-2xl border border-neutral-200 dark:border-neutral-800 p-4 flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#141414]"
              >
                <div className="space-y-1 text-sm">
                  <p className="font-semibold">
                    {r.reason} <span className="text-xs font-normal text-neutral-500">({r.targetType})</span>
                  </p>
                  <p className="text-xs text-neutral-500">
                    {r.targetTitle || r.targetId} · {formatRelativeTime(r.createdAtMs, lang)}
                  </p>
                  {r.details && <p className="text-xs text-neutral-600 dark:text-neutral-300">{r.details}</p>}
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] uppercase font-bold text-neutral-400">{r.status}</span>
                  {r.status === 'open' && (
                    <>
                      <button
                        type="button"
                        onClick={async () => {
                          await updateDoc(doc(db, 'reports', r.reportId), { status: 'resolved' });
                          setReports((prev) =>
                            prev.map((x) => (x.reportId === r.reportId ? { ...x, status: 'resolved' } : x))
                          );
                        }}
                        className="h-8 px-3 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                      >
                        Resolve
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await updateDoc(doc(db, 'reports', r.reportId), { status: 'dismissed' });
                          setReports((prev) =>
                            prev.map((x) => (x.reportId === r.reportId ? { ...x, status: 'dismissed' } : x))
                          );
                        }}
                        className="h-8 px-3 rounded-lg bg-neutral-200 dark:bg-neutral-800 text-xs font-semibold cursor-pointer"
                      >
                        Dismiss
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'payouts' && (
        <div className="space-y-3">
          {payouts.length === 0 ? (
            <p className="text-sm text-neutral-500">No payout requests yet.</p>
          ) : (
            payouts.map((p) => (
              <div
                key={p.requestId}
                className="rounded-2xl border border-neutral-200 dark:border-neutral-800 p-4 flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#141414]"
              >
                <div className="text-sm">
                  <p className="font-semibold">
                    {p.channelName} — ${p.amountUsd.toFixed(2)} ({p.method})
                  </p>
                  <p className="text-xs text-neutral-500">
                    {p.accountNote || 'No note'} · {formatRelativeTime(p.createdAtMs, lang)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] uppercase font-bold text-neutral-400">{p.status}</span>
                  {p.status === 'pending' && (
                    <>
                      <button
                        type="button"
                        onClick={async () => {
                          await updateDoc(doc(db, 'payoutRequests', p.requestId), {
                            status: 'approved',
                            updatedAt: serverTimestamp(),
                          });
                          setPayouts((prev) =>
                            prev.map((x) => (x.requestId === p.requestId ? { ...x, status: 'approved' } : x))
                          );
                        }}
                        className="h-8 px-3 rounded-lg bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <CheckCircle className="w-3.5 h-3.5" /> Approve
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await updateDoc(doc(db, 'payoutRequests', p.requestId), {
                            status: 'rejected',
                            updatedAt: serverTimestamp(),
                          });
                          setPayouts((prev) =>
                            prev.map((x) => (x.requestId === p.requestId ? { ...x, status: 'rejected' } : x))
                          );
                        }}
                        className="h-8 px-3 rounded-lg bg-rose-600 text-white text-xs font-semibold cursor-pointer"
                      >
                        Reject
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'settings' && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await updateSettings({
              siteName,
              maintenanceMode: maintenance,
              platformCommissionPct: Math.min(90, Math.max(0, Number(commission) || 0)),
            });
          }}
          className="rounded-2xl border border-neutral-200 dark:border-neutral-800 p-5 space-y-4 max-w-lg bg-white dark:bg-[#141414]"
        >
          <div>
            <label className="text-xs font-semibold block mb-1">Platform name</label>
            <input
              value={siteName}
              onChange={(e) => setSiteName(e.target.value)}
              className="w-full h-10 px-3 rounded-xl bg-neutral-100 dark:bg-neutral-900 text-sm"
            />
          </div>
          <div>
            <label className="text-xs font-semibold block mb-1">Platform commission (%)</label>
            <input
              type="number"
              min="0"
              max="90"
              value={commission}
              onChange={(e) => setCommission(e.target.value)}
              className="w-full h-10 px-3 rounded-xl bg-neutral-100 dark:bg-neutral-900 text-sm"
            />
          </div>
          <label className="flex items-center gap-2.5 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={maintenance}
              onChange={(e) => setMaintenance(e.target.checked)}
              className="accent-rose-600 w-4 h-4"
            />
            <span>{tr('maintenanceMode')}</span>
          </label>
          <button
            type="submit"
            disabled={!isFirebaseAdmin}
            className="h-10 px-6 rounded-xl bg-rose-600 disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
          >
            {tr('saveChanges')}
          </button>
        </form>
      )}
    </div>
  );
};
