import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { Check, Pause, Play, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import { db } from '../../lib/firebase';
import { adminApi, type ServerPlatformState } from '../../lib/adminApi';
import {
  fetchAdminPromotions,
  type PromotionAdminSummary,
  type PromotionCampaign,
  type PromotionPaymentConfig,
  type PromotionStatus,
  reviewAdminPromotion,
  updatePromotionConfig,
} from '../../lib/promotionsApi';
import type { AdPlacement } from '../../types/media';
import {
  type AdminCommonProps,
  AdminModal,
  ConfirmDialog,
  EmptyState,
  formatInt,
  formatMoney,
  logClientAudit,
  SectionHeader,
  StatusText,
  ToggleSwitch,
} from './adminUi';

interface Props extends AdminCommonProps {
  platformState: ServerPlatformState | null;
  ads: AdPlacement[];
  onRefresh: () => void;
  onPlatformSaved: (state: ServerPlatformState) => void;
}

export const AdminAdsView: React.FC<Props> = ({
  lang,
  adminToken,
  isFirebaseAdmin,
  actorUid,
  actorLabel,
  actorRole,
  can,
  notify,
  platformState,
  ads,
  onRefresh,
  onPlatformSaved,
  onAuditLogged,
}) => {
  const cfg = platformState?.ads || {
    enabled: false,
    bannerEnabled: true,
    preRollEnabled: true,
    midRollEnabled: false,
    displayEnabled: true,
    adFrequencyMinutes: 8,
    defaultNetwork: 'adsense',
  };

  const [enabled, setEnabled] = useState(cfg.enabled);
  const [banner, setBanner] = useState(cfg.bannerEnabled);
  const [preRoll, setPreRoll] = useState(cfg.preRollEnabled);
  const [midRoll, setMidRoll] = useState(cfg.midRollEnabled);
  const [display, setDisplay] = useState(cfg.displayEnabled);
  const [freq, setFreq] = useState(String(cfg.adFrequencyMinutes));
  const [network, setNetwork] = useState(cfg.defaultNetwork);
  const [saving, setSaving] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [format, setFormat] = useState<AdPlacement['format']>('banner');
  const [placement, setPlacement] = useState('home_top');
  const [slotId, setSlotId] = useState('');
  const [targetUrl, setTargetUrl] = useState('');
  const [revenueUsd, setRevenueUsd] = useState('0');
  const [deleting, setDeleting] = useState<AdPlacement | null>(null);

  const [promoCampaigns, setPromoCampaigns] = useState<PromotionCampaign[]>([]);
  const [promoSummary, setPromoSummary] = useState<PromotionAdminSummary>({
    pending: 0,
    active: 0,
    paused: 0,
    completed: 0,
    rejected: 0,
    revenueBdt: 0,
  });
  const [promoCfg, setPromoCfg] = useState<PromotionPaymentConfig>({
    enabled: true,
    bkashNumber: '',
    nagadNumber: '',
    rocketNumber: '',
    updatedAtMs: 0,
  });
  const [promoFilter, setPromoFilter] = useState<'all' | PromotionStatus>('pending');
  const [promoNoteMap, setPromoNoteMap] = useState<Record<string, string>>({});
  const [promoLoading, setPromoLoading] = useState(false);
  const [promoBusyId, setPromoBusyId] = useState<string | null>(null);
  const [savingPromoCfg, setSavingPromoCfg] = useState(false);

  const canManage = can('advertisements', 'manage');
  const canCreate = can('advertisements', 'create') && isFirebaseAdmin;
  const canDelete = can('advertisements', 'delete') && isFirebaseAdmin;

  const loadPromotions = useCallback(async () => {
    setPromoLoading(true);
    try {
      const res = await fetchAdminPromotions(adminToken);
      setPromoCampaigns(Array.isArray(res.campaigns) ? res.campaigns : []);
      if (res.config) setPromoCfg(res.config);
      if (res.summary) setPromoSummary(res.summary);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to load creator promotions', 'error');
    } finally {
      setPromoLoading(false);
    }
  }, [adminToken, notify]);

  useEffect(() => {
    void loadPromotions();
  }, [loadPromotions]);

  const filteredPromos = useMemo(() => {
    if (promoFilter === 'all') return promoCampaigns;
    return promoCampaigns.filter((c) => c.status === promoFilter);
  }, [promoCampaigns, promoFilter]);

  const savePromoPaymentConfig = async () => {
    if (!canManage) return;
    setSavingPromoCfg(true);
    try {
      const updated = await updatePromotionConfig(
        {
          enabled: promoCfg.enabled,
          bkashNumber: promoCfg.bkashNumber,
          nagadNumber: promoCfg.nagadNumber,
          rocketNumber: promoCfg.rocketNumber,
        },
        adminToken
      );
      setPromoCfg(updated);
      notify('Promotion payment numbers saved', 'success');
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Save failed', 'error');
    } finally {
      setSavingPromoCfg(false);
    }
  };

  const handlePromoAction = async (
    promoId: string,
    action: 'approve' | 'pause' | 'resume' | 'reject' | 'complete'
  ) => {
    if (!canManage) return;
    setPromoBusyId(promoId);
    try {
      const note = promoNoteMap[promoId];
      await reviewAdminPromotion(promoId, action, adminToken, note !== undefined ? note : undefined);
      notify(`Promotion ${action}d`, 'success');
      onAuditLogged?.();
      await loadPromotions();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Action failed', 'error');
    } finally {
      setPromoBusyId(null);
    }
  };

  const saveGlobalAds = async () => {
    if (!canManage) return;
    setSaving(true);
    try {
      const payload = {
        enabled,
        bannerEnabled: banner,
        preRollEnabled: preRoll,
        midRollEnabled: midRoll,
        displayEnabled: display,
        adFrequencyMinutes: Math.max(1, Number(freq) || 8),
        defaultNetwork: network.trim() || 'adsense',
      };
      const res = await adminApi<{ ok: boolean; state: ServerPlatformState }>(
        '/api/admin/platform-state',
        { method: 'PATCH', body: { ads: payload }, token: adminToken }
      );
      if (res.state) onPlatformSaved(res.state);
      notify('Advertisement settings saved', 'success');
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Save failed', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleCreate = async () => {
    if (!canCreate || !name.trim()) return;
    setSaving(true);
    try {
      const ref = await addDoc(collection(db, 'advertisements'), {
        name: name.trim().slice(0, 100),
        format,
        network: network.trim() || 'custom',
        placement: placement.trim().slice(0, 60),
        slotId: slotId.trim().slice(0, 80),
        targetUrl: targetUrl.trim().slice(0, 300),
        enabled: true,
        frequencyMin: Math.max(1, Number(freq) || 8),
        impressions: 0,
        clicks: 0,
        revenueUsd: Math.max(0, Number(revenueUsd) || 0),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logClientAudit({
        adminToken,
        isFirebaseAdmin,
        actorUid,
        actorRole,
        actorLabel,
        action: 'ad.create',
        targetType: 'advertisement',
        targetId: ref.id,
        newValue: `${name.trim()} (${format})`,
      });
      setCreateOpen(false);
      setName('');
      setSlotId('');
      setTargetUrl('');
      setRevenueUsd('0');
      notify('Ad placement created', 'success');
      onRefresh();
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Create failed', 'error');
    } finally {
      setSaving(false);
    }
  };

  const toggleAd = async (ad: AdPlacement) => {
    if (!canCreate) return;
    try {
      await updateDoc(doc(db, 'advertisements', ad.adId), {
        enabled: !ad.enabled,
        updatedAt: serverTimestamp(),
      });
      notify('Ad status updated', 'success');
      onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed', 'error');
    }
  };

  const handleDelete = async () => {
    if (!deleting || !canDelete) return;
    try {
      await deleteDoc(doc(db, 'advertisements', deleting.adId));
      await logClientAudit({
        adminToken,
        isFirebaseAdmin,
        actorUid,
        actorRole,
        actorLabel,
        action: 'ad.delete',
        targetType: 'advertisement',
        targetId: deleting.adId,
        previousValue: deleting.name,
      });
      setDeleting(null);
      notify('Ad placement removed', 'success');
      onRefresh();
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete failed', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title={lang === 'bn' ? 'বিজ্ঞাপন ব্যবস্থাপনা' : 'Advertisement Management'}
        description="Global ad format toggles, ad frequency, placements, and performance revenue tracking."
        actions={
          canCreate && (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900"
            >
              <Plus className="w-3.5 h-3.5" />
              New Ad Placement
            </button>
          )
        }
      />

      <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] p-5 space-y-3">
        <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
          <ToggleSwitch label="Global Advertising" checked={enabled} onChange={setEnabled} disabled={!canManage} />
          <ToggleSwitch label="Banner Ads" checked={banner} onChange={setBanner} disabled={!canManage} />
          <ToggleSwitch label="Pre-roll Video Ads" checked={preRoll} onChange={setPreRoll} disabled={!canManage} />
          <ToggleSwitch label="Mid-roll Video Ads" checked={midRoll} onChange={setMidRoll} disabled={!canManage} />
          <ToggleSwitch label="Display Ads" checked={display} onChange={setDisplay} disabled={!canManage} />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-neutral-200 dark:border-neutral-800">
          <div>
            <label className="block text-xs text-neutral-500 mb-1">Ad Frequency (minutes)</label>
            <input
              type="number"
              min={1}
              value={freq}
              onChange={(e) => setFreq(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
            />
          </div>
          <div>
            <label className="block text-xs text-neutral-500 mb-1">Default Ad Network</label>
            <input
              type="text"
              value={network}
              onChange={(e) => setNetwork(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
            />
          </div>
        </div>
        {canManage && (
          <div className="flex justify-end pt-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => void saveGlobalAds()}
              className="px-4 py-2 text-sm font-medium rounded-lg bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 disabled:opacity-50"
            >
              Save Ad Settings
            </button>
          </div>
        )}
      </div>

      {/* Private Creator Promotions Review & Payment Numbers */}
      <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] p-5 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold flex items-center gap-2">
              {lang === 'bn' ? 'ক্রিয়েটর প্রমোশন (গোপন অর্গানিক বুস্ট)' : 'Creator Promotions (Stealth Organic Boost)'}
              {promoSummary.pending > 0 && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-600 text-white font-mono">
                  {promoSummary.pending} pending
                </span>
              )}
            </h3>
            <p className="text-xs text-neutral-500 mt-0.5">
              Verify bKash/Nagad/Rocket TrxIDs submitted inside Creator Studio. Approved campaigns boost organic ranking invisibly.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadPromotions()}
            disabled={promoLoading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${promoLoading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {/* Summary metrics */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-3">
            <div className="text-neutral-500">Pending Review</div>
            <div className="text-lg font-bold font-mono mt-0.5 text-amber-600">{promoSummary.pending}</div>
          </div>
          <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-3">
            <div className="text-neutral-500">Active Campaigns</div>
            <div className="text-lg font-bold font-mono mt-0.5 text-emerald-600">{promoSummary.active}</div>
          </div>
          <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-3">
            <div className="text-neutral-500">Completed</div>
            <div className="text-lg font-bold font-mono mt-0.5">{promoSummary.completed}</div>
          </div>
          <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-3">
            <div className="text-neutral-500">Approved Revenue</div>
            <div className="text-lg font-bold font-mono mt-0.5">৳{promoSummary.revenueBdt.toLocaleString()}</div>
          </div>
        </div>

        {/* Receiver payment numbers */}
        <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-4 space-y-3 bg-neutral-50/70 dark:bg-neutral-900/40">
          <ToggleSwitch
            label="Accept New Promotion Requests in Studio"
            checked={promoCfg.enabled}
            onChange={(val) => setPromoCfg((p) => ({ ...p, enabled: val }))}
            disabled={!canManage}
          />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-neutral-500 mb-1">bKash Number</label>
              <input
                type="text"
                value={promoCfg.bkashNumber}
                onChange={(e) => setPromoCfg((p) => ({ ...p, bkashNumber: e.target.value }))}
                placeholder="01XXXXXXXXX"
                className="w-full px-3 py-1.5 text-sm font-mono rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#141414]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-neutral-500 mb-1">Nagad Number</label>
              <input
                type="text"
                value={promoCfg.nagadNumber}
                onChange={(e) => setPromoCfg((p) => ({ ...p, nagadNumber: e.target.value }))}
                placeholder="01XXXXXXXXX"
                className="w-full px-3 py-1.5 text-sm font-mono rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#141414]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-neutral-500 mb-1">Rocket Number</label>
              <input
                type="text"
                value={promoCfg.rocketNumber}
                onChange={(e) => setPromoCfg((p) => ({ ...p, rocketNumber: e.target.value }))}
                placeholder="01XXXXXXXXX"
                className="w-full px-3 py-1.5 text-sm font-mono rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#141414]"
              />
            </div>
          </div>
          {canManage && (
            <div className="flex justify-end">
              <button
                type="button"
                disabled={savingPromoCfg}
                onClick={() => void savePromoPaymentConfig()}
                className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 disabled:opacity-50"
              >
                {savingPromoCfg ? 'Saving...' : 'Save Payment Numbers'}
              </button>
            </div>
          )}
        </div>

        {/* Filter bar */}
        <div className="flex flex-wrap gap-1.5">
          {(['pending', 'active', 'paused', 'completed', 'rejected', 'all'] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setPromoFilter(f)}
              className={`px-3 py-1 rounded-lg text-xs font-semibold capitalize ${
                promoFilter === f
                  ? 'bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900'
                  : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300'
              }`}
            >
              {f}
            </button>
          ))}
        </div>

        {filteredPromos.length === 0 ? (
          <p className="text-xs text-neutral-500 py-6 text-center">No promotion campaigns in this status.</p>
        ) : (
          <div className="space-y-3">
            {filteredPromos.map((c) => {
              const busy = promoBusyId === c.promoId;
              const pct =
                c.targetImpressions > 0
                  ? Math.min(100, Math.round((c.deliveredImpressions / c.targetImpressions) * 100))
                  : 0;
              return (
                <div
                  key={c.promoId}
                  className="rounded-xl border border-neutral-200 dark:border-neutral-800 p-4 space-y-2.5 text-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-sm">{c.targetVideoTitle}</div>
                      <div className="text-neutral-500">
                        {c.channelName} · {c.goal === 'subscribers' ? 'Subscribers' : 'Video Views'} ·{' '}
                        <span className="uppercase font-semibold">{c.packageId}</span> (৳{c.amountBdt.toLocaleString()})
                      </div>
                    </div>
                    <StatusText
                      label={c.status.toUpperCase()}
                      tone={
                        c.status === 'active' || c.status === 'completed'
                          ? 'success'
                          : c.status === 'pending'
                            ? 'warning'
                            : c.status === 'rejected'
                              ? 'danger'
                              : 'neutral'
                      }
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 font-mono text-[11px] text-neutral-600 dark:text-neutral-300 bg-neutral-50 dark:bg-neutral-900 rounded-lg px-3 py-2">
                    <div>
                      Method: <strong className="uppercase">{c.paymentMethod}</strong> · {c.senderPhone}
                    </div>
                    <div>
                      TrxID: <strong className="select-all">{c.trxId}</strong>
                    </div>
                    <div>
                      Delivery: <strong>{c.deliveredImpressions.toLocaleString()}/{c.targetImpressions.toLocaleString()}</strong> ({pct}%) · {c.clicks} clicks
                      {c.goal === 'subscribers' ? ` · +${c.subsGained} subs` : ''}
                    </div>
                  </div>

                  {canManage && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <input
                        type="text"
                        value={promoNoteMap[c.promoId] ?? c.adminNote}
                        onChange={(e) =>
                          setPromoNoteMap((prev) => ({ ...prev, [c.promoId]: e.target.value }))
                        }
                        placeholder="Optional note to creator..."
                        maxLength={240}
                        className="flex-1 min-w-[180px] px-2.5 py-1.5 text-xs rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
                      />
                      {c.status === 'pending' && (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handlePromoAction(c.promoId, 'approve')}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold disabled:opacity-50"
                          >
                            <Check className="w-3.5 h-3.5" /> Approve
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handlePromoAction(c.promoId, 'reject')}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 text-white font-semibold disabled:opacity-50"
                          >
                            <X className="w-3.5 h-3.5" /> Reject
                          </button>
                        </>
                      )}
                      {c.status === 'active' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handlePromoAction(c.promoId, 'pause')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-neutral-200 dark:bg-neutral-800 font-semibold disabled:opacity-50"
                        >
                          <Pause className="w-3.5 h-3.5" /> Pause
                        </button>
                      )}
                      {c.status === 'paused' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handlePromoAction(c.promoId, 'resume')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold disabled:opacity-50"
                        >
                          <Play className="w-3.5 h-3.5" /> Resume
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {ads.length === 0 ? (
        <EmptyState
          title="No ad placements configured"
          description="Create banner, pre-roll, mid-roll, or display ad placements to track impressions and revenue."
        />
      ) : (
        <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="border-b border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500">
              <tr>
                <th className="px-4 py-3 font-medium">Placement</th>
                <th className="px-4 py-3 font-medium">Format & Network</th>
                <th className="px-4 py-3 font-medium">Performance</th>
                <th className="px-4 py-3 font-medium">Revenue</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
              {ads.map((ad) => (
                <tr key={ad.adId}>
                  <td className="px-4 py-3">
                    <div className="font-medium">{ad.name}</div>
                    <div className="text-xs font-mono text-neutral-500">{ad.placement}</div>
                  </td>
                  <td className="px-4 py-3 text-xs font-mono text-neutral-500">
                    {ad.format} · {ad.network}
                  </td>
                  <td className="px-4 py-3 text-xs font-mono tabular-nums text-neutral-600 dark:text-neutral-400">
                    {formatInt(ad.impressions)} imp · {formatInt(ad.clicks)} clicks
                  </td>
                  <td className="px-4 py-3 text-xs font-mono tabular-nums font-medium">
                    {formatMoney(ad.revenueUsd)}
                  </td>
                  <td className="px-4 py-3">
                    <StatusText label={ad.enabled ? 'Active' : 'Paused'} tone={ad.enabled ? 'success' : 'neutral'} />
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-2">
                      <ToggleSwitch checked={ad.enabled} onChange={() => void toggleAd(ad)} disabled={!canCreate} />
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => setDeleting(ad)}
                          className="p-1.5 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-950/40 text-rose-600"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <AdminModal open={createOpen} title="Create Ad Placement" maxWidthClass="max-w-md" onClose={() => setCreateOpen(false)}>
        <div className="space-y-3">
          <div>
            <label className="block text-xs text-neutral-500 mb-1">Ad Name</label>
            <input type="text" value={name} onChange={(e) => setName(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-neutral-500 mb-1">Format</label>
              <select value={format} onChange={(e) => setFormat(e.target.value as AdPlacement['format'])} className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#141414]">
                <option value="banner">Banner</option>
                <option value="pre_roll">Pre-roll</option>
                <option value="mid_roll">Mid-roll</option>
                <option value="display">Display</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-neutral-500 mb-1">Placement Key</label>
              <input type="text" value={placement} onChange={(e) => setPlacement(e.target.value)} className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-neutral-500 mb-1">Slot ID (optional)</label>
              <input type="text" value={slotId} onChange={(e) => setSlotId(e.target.value)} className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent" />
            </div>
            <div>
              <label className="block text-xs text-neutral-500 mb-1">Recorded Revenue ($)</label>
              <input type="number" step="0.01" value={revenueUsd} onChange={(e) => setRevenueUsd(e.target.value)} className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent" />
            </div>
          </div>
          <div>
            <label className="block text-xs text-neutral-500 mb-1">Target URL (optional)</label>
            <input type="url" value={targetUrl} onChange={(e) => setTargetUrl(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700">Cancel</button>
            <button type="button" disabled={saving || !name.trim()} onClick={() => void handleCreate()} className="px-3.5 py-2 text-sm font-medium rounded-lg bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 disabled:opacity-50">Create</button>
          </div>
        </div>
      </AdminModal>

      <ConfirmDialog
        open={Boolean(deleting)}
        danger
        title="Delete Ad Placement"
        description={`Delete "${deleting?.name}"?`}
        confirmLabel="Delete"
        onCancel={() => setDeleting(null)}
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
};
