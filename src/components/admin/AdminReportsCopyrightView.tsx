import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { AlertTriangle, Check, CopyCheck, RefreshCw, ShieldAlert, ShieldOff, Trash2, X } from 'lucide-react';
import { db } from '../../lib/firebase';
import {
  type CopyrightClaim,
  fetchAdminTrustOverview,
  indexExistingVideosForCopyright,
  resolveAdminCopyrightClaim,
  resolveAdminSafetyEvent,
  saveAdminSafetyConfig,
  type SafetyAlgorithmConfig,
  type SafetyEvent,
} from '../../lib/trustApi';
import type { ReportItem, VideoRecord } from '../../types/media';
import {
  type AdminCommonProps,
  ConfirmDialog,
  EmptyState,
  formatDateTime,
  logClientAudit,
  PaginationBar,
  SectionHeader,
  StatusText,
  ToggleSwitch,
} from './adminUi';

interface Props extends AdminCommonProps {
  reports: ReportItem[];
  videos?: VideoRecord[];
  onRefresh: () => void;
}

function classifyReport(r: ReportItem): 'copyright' | 'spam' | 'abuse' | 'general' {
  if (r.category && r.category !== 'general') return r.category;
  const hay = `${r.reason} ${r.details || ''}`.toLowerCase();
  if (hay.includes('copyright') || hay.includes('dmca') || hay.includes('stolen')) return 'copyright';
  if (hay.includes('spam') || hay.includes('scam') || hay.includes('mislead')) return 'spam';
  if (hay.includes('abuse') || hay.includes('harass') || hay.includes('hate') || hay.includes('viol')) return 'abuse';
  return 'general';
}

export const AdminReportsCopyrightView: React.FC<Props> = ({
  lang,
  adminToken,
  isFirebaseAdmin,
  actorUid,
  actorLabel,
  actorRole,
  can,
  notify,
  reports,
  videos = [],
  onRefresh,
  onAuditLogged,
}) => {
  const [section, setSection] = useState<'auto_copyright' | 'safety_algo' | 'user_reports'>('auto_copyright');
  const [tab, setTab] = useState<'all' | 'copyright' | 'spam' | 'abuse'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'resolved' | 'dismissed'>('all');
  const [page, setPage] = useState(1);
  const pageSize = 15;
  const [actionTarget, setActionTarget] = useState<{
    report: ReportItem;
    kind: 'resolved' | 'dismissed' | 'remove_content' | 'suspend_reporter';
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const [claims, setClaims] = useState<CopyrightClaim[]>([]);
  const [safetyEvents, setSafetyEvents] = useState<SafetyEvent[]>([]);
  const [fingerprintsCount, setFingerprintsCount] = useState(0);
  const [aiSafetyActive, setAiSafetyActive] = useState(false);
  const [trustLoading, setTrustLoading] = useState(false);
  const [algoCfg, setAlgoCfg] = useState<SafetyAlgorithmConfig>({
    dramaContextEnabled: true,
    newsContextEnabled: true,
    gamingContextEnabled: true,
    ageGateEnabled: true,
    sensitivity: 'balanced',
    updatedAt: '',
  });
  const [savingAlgo, setSavingAlgo] = useState(false);

  const canApprove = can('reports', 'approve') && isFirebaseAdmin;
  const canManageTrust = can('reports', 'approve') || Boolean(adminToken);

  const loadTrustData = useCallback(async () => {
    setTrustLoading(true);
    try {
      const overview = await fetchAdminTrustOverview(adminToken);
      setClaims(overview.copyrightClaims || []);
      setSafetyEvents(overview.safetyEvents || []);
      setFingerprintsCount(overview.fingerprintsCount || 0);
      setAiSafetyActive(Boolean(overview.aiSafetyActive));
      if (overview.safetyConfig) setAlgoCfg(overview.safetyConfig);
    } catch {
      // ignore if user lacks permission
    } finally {
      setTrustLoading(false);
    }
  }, [adminToken]);

  const [indexing, setIndexing] = useState(false);
  const handleIndexExisting = async () => {
    if (!canManageTrust || videos.length === 0) return;
    setIndexing(true);
    try {
      const payload = videos.map((v) => ({
        videoId: v.videoId,
        ownerUid: v.ownerUid,
        channelName: v.channelName || 'Creator',
        title: v.title || 'Untitled',
        durationSec: Math.max(0, Math.round(v.durationSec || 0)),
        fileSizeBytes: Math.max(0, Math.round(v.fileSizeBytes || 0)),
      }));
      const res = await indexExistingVideosForCopyright(payload, adminToken);
      setFingerprintsCount(res.fingerprintsCount);
      notify(
        lang === 'bn'
          ? `নতুন ${res.added}টি ভিডিও কপিরাইট ইনডেক্সে যুক্ত হয়েছে (মোট: ${res.fingerprintsCount}টি)।`
          : `Indexed ${res.added} existing videos (${res.fingerprintsCount} total protected).`,
        'success'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Indexing failed', 'error');
    } finally {
      setIndexing(false);
    }
  };

  const updateAlgoCfg = async (patch: Partial<SafetyAlgorithmConfig>) => {
    if (!canManageTrust) return;
    setSavingAlgo(true);
    try {
      const next = await saveAdminSafetyConfig({ ...algoCfg, ...patch }, adminToken);
      setAlgoCfg(next);
      notify(
        lang === 'bn' ? 'অ্যালগরিদম সেটিংস আপডেট হয়েছে।' : 'Algorithm settings updated.',
        'success'
      );
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Save failed', 'error');
    } finally {
      setSavingAlgo(false);
    }
  };

  useEffect(() => {
    void loadTrustData();
  }, [loadTrustData]);

  const filtered = useMemo(() => {
    return reports.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (tab === 'all') return true;
      return classifyReport(r) === tab;
    });
  }, [reports, tab, statusFilter]);

  const paged = useMemo(
    () => filtered.slice((page - 1) * pageSize, page * pageSize),
    [filtered, page]
  );

  const handleClaimAction = async (claimId: string, action: 'dismiss' | 'confirm_strike') => {
    setBusy(true);
    try {
      await resolveAdminCopyrightClaim(claimId, action, '', adminToken);
      notify(
        lang === 'bn'
          ? action === 'dismiss'
            ? 'কপিরাইট ক্লেইম বাতিল করা হয়েছে।'
            : 'কপিরাইট স্ট্রাইক নিশ্চিত করা হয়েছে।'
          : `Claim ${action === 'dismiss' ? 'dismissed' : 'confirmed'}.`,
        'success'
      );
      await loadTrustData();
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Action failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSafetyAction = async (eventId: string, action: 'clear' | 'confirm_block') => {
    setBusy(true);
    try {
      await resolveAdminSafetyEvent(eventId, action, '', adminToken);
      notify(
        lang === 'bn'
          ? action === 'clear'
            ? 'নিরাপত্তা ফ্ল্যাগ ক্লিয়ার করা হয়েছে।'
            : 'ব্লক ও স্ট্রাইক নিশ্চিত করা হয়েছে।'
          : `Safety event ${action === 'clear' ? 'cleared' : 'confirmed'}.`,
        'success'
      );
      await loadTrustData();
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Action failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const runAction = async (note: string) => {
    if (!actionTarget || !canApprove) return;
    const { report, kind } = actionTarget;
    setBusy(true);
    try {
      if (kind === 'remove_content') {
        if (report.targetType === 'video') {
          await updateDoc(doc(db, 'videos', report.targetId), {
            softDeleted: true,
            visibility: 'private',
            moderationNote: (note || `Removed due to report: ${report.reason}`).slice(0, 300),
            updatedAt: serverTimestamp(),
          });
        } else if (report.targetType === 'channel') {
          await updateDoc(doc(db, 'channels', report.targetId), {
            suspended: true,
            restrictionsNote: (note || report.reason).slice(0, 200),
            updatedAt: serverTimestamp(),
          });
        }
        await updateDoc(doc(db, 'reports', report.reportId), {
          status: 'resolved',
          resolutionNote: (note || 'Violating content removed').slice(0, 300),
        });
      } else if (kind === 'suspend_reporter') {
        await updateDoc(doc(db, 'users', report.reporterUid), {
          suspended: true,
          updatedAt: serverTimestamp(),
        });
        await updateDoc(doc(db, 'reports', report.reportId), {
          status: 'dismissed',
          resolutionNote: (note || 'Abusive report — user suspended').slice(0, 300),
        });
      } else {
        await updateDoc(doc(db, 'reports', report.reportId), {
          status: kind,
          resolutionNote: note.slice(0, 300),
        });
      }

      await logClientAudit({
        adminToken,
        isFirebaseAdmin,
        actorUid,
        actorRole,
        actorLabel,
        action: `report.${kind}`,
        targetType: 'report',
        targetId: report.reportId,
        previousValue: report.status,
        newValue: `${kind}${note ? ` (${note})` : ''}`,
      });
      notify('Report updated', 'success');
      setActionTarget(null);
      onRefresh();
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Action failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <SectionHeader
        title={lang === 'bn' ? 'কপিরাইট, নিরাপত্তা অ্যালগরিদম ও রিপোর্ট' : 'Copyright, Safety & Reports'}
        description={
          lang === 'bn'
            ? `স্বয়ংক্রিয় কপিরাইট ও ক্ষতিকর ভিডিও প্রতিরোধ ব্যবস্থা। নিবন্ধিত ফিঙ্গারপ্রিন্ট: ${fingerprintsCount}টি · AI ভিজ্যুয়াল স্ক্যান: ${aiSafetyActive ? 'সক্রিয়' : 'রুলস ইঞ্জিন সক্রিয়'}`
            : `Automated cross-channel copyright blocks (${fingerprintsCount} indexed videos) and unsafe-content screening (${aiSafetyActive ? 'AI + Rules active' : 'Rules engine active'}).`
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canManageTrust && videos.length > 0 && (
              <button
                type="button"
                disabled={indexing}
                onClick={() => void handleIndexExisting()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-neutral-900 text-white dark:bg-white dark:text-neutral-900 disabled:opacity-50 cursor-pointer"
              >
                <CopyCheck className={`w-3.5 h-3.5 ${indexing ? 'animate-pulse' : ''}`} />
                {indexing
                  ? lang === 'bn' ? 'ইনডেক্স হচ্ছে...' : 'Indexing…'
                  : lang === 'bn' ? `পুরনো ভিডিও ইনডেক্স (${videos.length})` : `Index Existing (${videos.length})`}
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadTrustData()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${trustLoading ? 'animate-spin' : ''}`} />
              {lang === 'bn' ? 'রিফ্রেশ' : 'Refresh'}
            </button>
          </div>
        }
      />

      <div className="flex flex-wrap gap-2 border-b border-neutral-200 dark:border-neutral-800 pb-2">
        <button
          type="button"
          onClick={() => setSection('auto_copyright')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg cursor-pointer ${
            section === 'auto_copyright'
              ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900'
              : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300'
          }`}
        >
          <CopyCheck className="w-3.5 h-3.5" />
          {lang === 'bn' ? `অটো কপিরাইট (${claims.length})` : `Auto Copyright (${claims.length})`}
        </button>
        <button
          type="button"
          onClick={() => setSection('safety_algo')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg cursor-pointer ${
            section === 'safety_algo'
              ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900'
              : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300'
          }`}
        >
          <ShieldAlert className="w-3.5 h-3.5" />
          {lang === 'bn' ? `সেফটি অ্যালগরিদম (${safetyEvents.length})` : `Safety Blocks (${safetyEvents.length})`}
        </button>
        <button
          type="button"
          onClick={() => setSection('user_reports')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg cursor-pointer ${
            section === 'user_reports'
              ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900'
              : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300'
          }`}
        >
          <AlertTriangle className="w-3.5 h-3.5" />
          {lang === 'bn' ? `দর্শক রিপোর্ট (${reports.length})` : `User Reports (${reports.length})`}
        </button>
      </div>

      {section === 'auto_copyright' && (
        <div className="space-y-3">
          {claims.length === 0 ? (
            <EmptyState
              title={lang === 'bn' ? 'এখনো কোনো কপিরাইট ক্লেইম নেই' : 'No automatic copyright claims yet'}
              description={
                lang === 'bn'
                  ? 'কেউ এক চ্যানেলের ভিডিও অন্য চ্যানেলে আপলোড করার চেষ্টা করলে সাথে সাথে ব্লক হয়ে এখানে দেখা যাবে।'
                  : 'Re-uploads matching another TWING BOX channel are blocked automatically and logged here.'
              }
            />
          ) : (
            <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="border-b border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500">
                  <tr>
                    <th className="px-4 py-3 font-medium">{lang === 'bn' ? 'চেষ্টাকারী চ্যানেল' : 'Attempted By'}</th>
                    <th className="px-4 py-3 font-medium">{lang === 'bn' ? 'মূল চ্যানেল ও ভিডিও' : 'Matched Original'}</th>
                    <th className="px-4 py-3 font-medium">{lang === 'bn' ? 'মিল' : 'Match'}</th>
                    <th className="px-4 py-3 font-medium">{lang === 'bn' ? 'অবস্থা' : 'Status'}</th>
                    <th className="px-4 py-3 font-medium text-right">{lang === 'bn' ? 'অ্যাকশন' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                  {claims.map((c) => (
                    <tr key={c.claimId}>
                      <td className="px-4 py-3">
                        <div className="font-medium truncate max-w-xs">{c.uploaderChannelName}</div>
                        <div className="text-xs text-neutral-500 truncate max-w-xs">{c.attemptedTitle}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium truncate max-w-xs">{c.originalChannelName}</div>
                        <div className="text-xs text-neutral-500 truncate max-w-xs">{c.originalTitle}</div>
                      </td>
                      <td className="px-4 py-3 text-xs font-mono">
                        {c.similarityPct}% ·{' '}
                        {c.matchType === 'exact-hash'
                          ? 'Exact'
                          : c.matchType === 'metadata-match'
                            ? 'Metadata'
                            : 'Visual'}
                      </td>
                      <td className="px-4 py-3">
                        <StatusText
                          label={c.status}
                          tone={c.status === 'dismissed' ? 'neutral' : 'danger'}
                        />
                      </td>
                      <td className="px-4 py-3">
                        {canManageTrust && (
                          <div className="flex justify-end gap-1">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleClaimAction(c.claimId, 'confirm_strike')}
                              title="Confirm strike"
                              className="px-2.5 py-1 text-xs rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-600 cursor-pointer"
                            >
                              {lang === 'bn' ? 'স্ট্রাইক' : 'Strike'}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleClaimAction(c.claimId, 'dismiss')}
                              title="Dismiss claim"
                              className="px-2.5 py-1 text-xs rounded-lg bg-neutral-100 dark:bg-neutral-800 cursor-pointer"
                            >
                              {lang === 'bn' ? 'বাতিল' : 'Dismiss'}
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {section === 'safety_algo' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold">
                  {lang === 'bn'
                    ? 'TWING BOX কন্টেক্সট-সচেতন অ্যালগরিদম (ইউটিউব EDSA মডেল)'
                    : 'Context-Aware Safety Algorithm (YouTube EDSA Model)'}
                </h3>
                <p className="text-xs text-neutral-500">
                  {lang === 'bn'
                    ? 'নাটক, সিনেমা, হরর, খবর ও গেমিং-এর সাধারণ দৃশ্য ব্লক না করে ১৮+ সতর্কতাসহ অনুমোদন দেয়।'
                    : 'Distinguishes legitimate movie, drama, news, and gaming scenes (18+ advisory) from real harmful uploads.'}
                </p>
              </div>
              <select
                value={algoCfg.sensitivity}
                disabled={savingAlgo || !canManageTrust}
                onChange={(e) =>
                  void updateAlgoCfg({
                    sensitivity: e.target.value as SafetyAlgorithmConfig['sensitivity'],
                  })
                }
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
              >
                <option value="relaxed">{lang === 'bn' ? 'শিথিল (Relaxed)' : 'Relaxed'}</option>
                <option value="balanced">{lang === 'bn' ? 'ভারসাম্যপূর্ণ (Balanced)' : 'Balanced'}</option>
                <option value="strict">{lang === 'bn' ? 'কঠোর (Strict)' : 'Strict'}</option>
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-neutral-200 dark:border-neutral-800">
              <ToggleSwitch
                label={lang === 'bn' ? 'সিনেমা/নাটক কনটেক্সট' : 'Movie & Drama Context'}
                checked={algoCfg.dramaContextEnabled}
                onChange={(v) => void updateAlgoCfg({ dramaContextEnabled: v })}
                disabled={savingAlgo || !canManageTrust}
              />
              <ToggleSwitch
                label={lang === 'bn' ? 'সংবাদ ও ডকুমেন্টারি' : 'News & Documentary'}
                checked={algoCfg.newsContextEnabled}
                onChange={(v) => void updateAlgoCfg({ newsContextEnabled: v })}
                disabled={savingAlgo || !canManageTrust}
              />
              <ToggleSwitch
                label={lang === 'bn' ? 'গেমিং কনটেক্সট' : 'Gaming Context'}
                checked={algoCfg.gamingContextEnabled}
                onChange={(v) => void updateAlgoCfg({ gamingContextEnabled: v })}
                disabled={savingAlgo || !canManageTrust}
              />
              <ToggleSwitch
                label={lang === 'bn' ? '১৮+ সতর্কতা গেট' : '18+ Warning Gate'}
                checked={algoCfg.ageGateEnabled}
                onChange={(v) => void updateAlgoCfg({ ageGateEnabled: v })}
                disabled={savingAlgo || !canManageTrust}
              />
            </div>
          </div>

          {safetyEvents.length === 0 ? (
            <EmptyState
              title={lang === 'bn' ? 'কোনো ব্লক বা ফ্ল্যাগ করা ভিডিও নেই' : 'No safety flags or blocks yet'}
              description={
                lang === 'bn'
                  ? 'ক্ষতিকর, অশ্লীল, হিংসাত্মক বা প্রতারণামূলক ভিডিও আপলোড করার চেষ্টা করলে অ্যালগরিদম তা ধরে এখানে দেখাবে।'
                  : 'Unsafe or abusive uploads blocked/flagged by TWING BOX automated screening appear here.'
              }
            />
          ) : (
            <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="border-b border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500">
                  <tr>
                    <th className="px-4 py-3 font-medium">{lang === 'bn' ? 'চ্যানেল ও শিরোনাম' : 'Channel & Title'}</th>
                    <th className="px-4 py-3 font-medium">{lang === 'bn' ? 'কারণ, কনটেক্সট ও স্কোর' : 'Reason, Context & Score'}</th>
                    <th className="px-4 py-3 font-medium">{lang === 'bn' ? 'অবস্থা' : 'Status'}</th>
                    <th className="px-4 py-3 font-medium text-right">{lang === 'bn' ? 'অ্যাকশন' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                  {safetyEvents.map((ev) => (
                    <tr key={ev.eventId}>
                      <td className="px-4 py-3">
                        <div className="font-medium truncate max-w-xs">{ev.uploaderChannelName}</div>
                        <div className="text-xs text-neutral-500 truncate max-w-xs">{ev.title}</div>
                      </td>
                      <td className="px-4 py-3 max-w-sm">
                        <div className="text-xs font-medium">
                          {ev.category} · {ev.contextType || 'general'} ·{' '}
                          <span className="font-mono">score {ev.riskScore ?? 0}/100</span> ·{' '}
                          {ev.method === 'gemini-multimodal' ? 'AI Vision' : 'Rules'}
                        </div>
                        <div className="text-xs text-neutral-500 mt-0.5">{ev.reason}</div>
                      </td>
                      <td className="px-4 py-3">
                        <StatusText
                          label={ev.status === 'age_restricted' ? '18+ advisory' : ev.status}
                          tone={
                            ev.status === 'blocked'
                              ? 'danger'
                              : ev.status === 'flagged' || ev.status === 'age_restricted'
                                ? 'warning'
                                : 'success'
                          }
                        />
                      </td>
                      <td className="px-4 py-3">
                        {canManageTrust && (
                          <div className="flex justify-end gap-1">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleSafetyAction(ev.eventId, 'confirm_block')}
                              className="px-2.5 py-1 text-xs rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-600 cursor-pointer"
                            >
                              {lang === 'bn' ? 'ব্লক' : 'Block'}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleSafetyAction(ev.eventId, 'clear')}
                              className="px-2.5 py-1 text-xs rounded-lg bg-neutral-100 dark:bg-neutral-800 cursor-pointer"
                            >
                              {lang === 'bn' ? 'ক্লিয়ার' : 'Clear'}
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {section === 'user_reports' && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1 border-b border-neutral-200 dark:border-neutral-800">
              {(['all', 'copyright', 'spam', 'abuse'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    setTab(t);
                    setPage(1);
                  }}
                  className={`px-3 py-2 text-xs font-medium capitalize border-b-2 transition-colors ${
                    tab === t
                      ? 'border-neutral-900 dark:border-neutral-100 text-neutral-900 dark:text-neutral-100'
                      : 'border-transparent text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as typeof statusFilter);
                setPage(1);
              }}
              className="px-3 py-1.5 text-xs rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414]"
            >
              <option value="all">All statuses</option>
              <option value="open">Open</option>
              <option value="resolved">Resolved</option>
              <option value="dismissed">Dismissed</option>
            </select>
          </div>

          {paged.length === 0 ? (
            <EmptyState title="No reports in this queue" />
          ) : (
            <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="border-b border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500">
                  <tr>
                    <th className="px-4 py-3 font-medium">Target</th>
                    <th className="px-4 py-3 font-medium">Category & Reason</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium">Submitted</th>
                    <th className="px-4 py-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                  {paged.map((r) => {
                    const cat = classifyReport(r);
                    return (
                      <tr key={r.reportId} className="hover:bg-neutral-50 dark:hover:bg-neutral-900/50">
                        <td className="px-4 py-3">
                          <div className="font-medium truncate max-w-xs">
                            {r.targetTitle || r.targetId}
                          </div>
                          <div className="text-xs font-mono text-neutral-500">
                            {r.targetType} · {r.targetId.slice(0, 14)}
                          </div>
                        </td>
                        <td className="px-4 py-3 max-w-sm">
                          <div className="text-xs font-medium capitalize text-neutral-900 dark:text-neutral-100">
                            {cat} · {r.reason}
                          </div>
                          {r.details && (
                            <div className="text-xs text-neutral-500 truncate mt-0.5">{r.details}</div>
                          )}
                          {r.resolutionNote && (
                            <div className="text-xs text-emerald-700 dark:text-emerald-400 mt-0.5">
                              Note: {r.resolutionNote}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <StatusText
                            label={r.status}
                            tone={r.status === 'open' ? 'warning' : r.status === 'resolved' ? 'success' : 'neutral'}
                          />
                        </td>
                        <td className="px-4 py-3 text-xs font-mono text-neutral-500">
                          {formatDateTime(r.createdAtMs)}
                        </td>
                        <td className="px-4 py-3">
                          {canApprove && (
                            <div className="flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => setActionTarget({ report: r, kind: 'resolved' })}
                                title="Resolve report"
                                className="p-1.5 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-950/40 text-emerald-600"
                              >
                                <Check className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setActionTarget({ report: r, kind: 'dismissed' })}
                                title="Dismiss report"
                                className="p-1.5 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-800"
                              >
                                <X className="w-4 h-4" />
                              </button>
                              {(r.targetType === 'video' || r.targetType === 'channel') && (
                                <button
                                  type="button"
                                  onClick={() => setActionTarget({ report: r, kind: 'remove_content' })}
                                  title="Remove violating content"
                                  className="p-1.5 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-950/40 text-rose-600"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setActionTarget({ report: r, kind: 'suspend_reporter' })}
                                title="Suspend abusive reporter"
                                className="p-1.5 rounded-lg hover:bg-amber-100 dark:hover:bg-amber-950/40 text-amber-600"
                              >
                                <ShieldOff className="w-4 h-4" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <PaginationBar page={page} pageSize={pageSize} total={filtered.length} onPageChange={setPage} />
        </>
      )}

      <ConfirmDialog
        open={Boolean(actionTarget)}
        busy={busy}
        danger={actionTarget?.kind === 'remove_content' || actionTarget?.kind === 'suspend_reporter'}
        title={
          actionTarget?.kind === 'remove_content'
            ? 'Remove Violating Content'
            : actionTarget?.kind === 'suspend_reporter'
            ? 'Suspend Reporter'
            : actionTarget?.kind === 'resolved'
            ? 'Mark Report Resolved'
            : 'Dismiss Report'
        }
        description={
          actionTarget
            ? `Action on ${actionTarget.report.targetType} "${actionTarget.report.targetTitle || actionTarget.report.targetId}".`
            : ''
        }
        noteLabel="Moderation note"
        notePlaceholder="Add decision details for the audit log…"
        onCancel={() => setActionTarget(null)}
        onConfirm={runAction}
      />
    </div>
  );
};
