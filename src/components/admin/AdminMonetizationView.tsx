import React, { useEffect, useState } from 'react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { Check, Plus, ShieldOff, Trash2, X } from 'lucide-react';
import { db } from '../../lib/firebase';
import { cleanPublicHandle } from '../../lib/format';
import { adminApi, type ServerPlatformState } from '../../lib/adminApi';
import {
  type CustomMonetizationRule,
  type CustomRuleMetricKey,
  DEFAULT_MONETIZATION_POLICY,
  fetchMonetizationPolicy,
  saveMonetizationPolicy,
} from '../../lib/trustApi';
import type { Channel, MonetizationApp } from '../../types/media';
import {
  type AdminCommonProps,
  EmptyState,
  formatInt,
  logClientAudit,
  SectionHeader,
  StatusText,
  ToggleSwitch,
} from './adminUi';

interface Props extends AdminCommonProps {
  platformState: ServerPlatformState | null;
  apps: MonetizationApp[];
  channels: Channel[];
  onRefresh: () => void;
  onPlatformSaved: (state: ServerPlatformState) => void;
}

const METRIC_OPTIONS: { value: CustomRuleMetricKey; label: string; labelBn: string }[] = [
  { value: 'subscribers', label: 'Subscribers', labelBn: 'সাবস্ক্রাইবার' },
  { value: 'watchHours', label: 'Watch Hours', labelBn: 'ওয়াচ আওয়ার (ঘণ্টা)' },
  { value: 'videos', label: 'Uploaded Videos', labelBn: 'মোট ভিডিও' },
  { value: 'qualifiedViews', label: 'Qualified Views (30s+)', labelBn: 'কোয়ালিফায়েড ভিউ (৩০সে+)' },
  { value: 'shortsViews', label: 'Shorts Views', labelBn: 'শর্টস ভিউ' },
  { value: 'accountAgeDays', label: 'Channel Age (days)', labelBn: 'চ্যানেলের বয়স (দিন)' },
  { value: 'custom_manual', label: 'Custom / Manual Requirement', labelBn: 'কাস্টম / ম্যানুয়াল শর্ত' },
];

export const AdminMonetizationView: React.FC<Props> = ({
  lang,
  adminToken,
  isFirebaseAdmin,
  actorUid,
  actorLabel,
  actorRole,
  can,
  notify,
  platformState,
  apps,
  channels,
  onRefresh,
  onPlatformSaved,
  onAuditLogged,
}) => {
  const monoFallback = platformState?.monetization || {
    enabled: DEFAULT_MONETIZATION_POLICY.enabled,
    minSubscribers: DEFAULT_MONETIZATION_POLICY.minSubscribers,
    minWatchHours: DEFAULT_MONETIZATION_POLICY.minWatchHours,
    platformCommissionPct: DEFAULT_MONETIZATION_POLICY.platformCommissionPct,
    estimatedRpmUsd: DEFAULT_MONETIZATION_POLICY.estimatedRpmUsd,
  };

  const [enabled, setEnabled] = useState(monoFallback.enabled);
  const [minSubs, setMinSubs] = useState(String(monoFallback.minSubscribers));
  const [minHours, setMinHours] = useState(String(monoFallback.minWatchHours));
  const [minShortsViews, setMinShortsViews] = useState(String(DEFAULT_MONETIZATION_POLICY.minShortsViews));
  const [minShortsViewsEnabled, setMinShortsViewsEnabled] = useState(false);
  const [minVideos, setMinVideos] = useState(String(DEFAULT_MONETIZATION_POLICY.minVideos));
  const [minAccountAgeDays, setMinAccountAgeDays] = useState('0');
  const [minViewSeconds, setMinViewSeconds] = useState('30');
  const [requireZeroStrikes, setRequireZeroStrikes] = useState(true);
  const [commission, setCommission] = useState(String(monoFallback.platformCommissionPct));
  const [rpm, setRpm] = useState(String(monoFallback.estimatedRpmUsd));
  const [customRules, setCustomRules] = useState<CustomMonetizationRule[]>([]);
  const [saving, setSaving] = useState(false);

  // Add custom rule form
  const [newRuleTitle, setNewRuleTitle] = useState('');
  const [newRuleMetric, setNewRuleMetric] = useState<CustomRuleMetricKey>('videos');
  const [newRuleTarget, setNewRuleTarget] = useState('10');
  const [newRuleUnit, setNewRuleUnit] = useState('');
  const [newRuleDesc, setNewRuleDesc] = useState('');

  const canManage = can('monetization', 'manage');
  const canApprove = can('monetization', 'approve') && isFirebaseAdmin;

  useEffect(() => {
    let active = true;
    void fetchMonetizationPolicy().then((policy) => {
      if (!active) return;
      setEnabled(policy.enabled);
      setMinSubs(String(policy.minSubscribers));
      setMinHours(String(policy.minWatchHours));
      setMinShortsViews(String(policy.minShortsViews));
      setMinShortsViewsEnabled(Boolean(policy.minShortsViewsEnabled));
      setMinVideos(String(policy.minVideos));
      setMinAccountAgeDays(String(policy.minAccountAgeDays));
      setMinViewSeconds(String(policy.minViewSeconds || 30));
      setRequireZeroStrikes(Boolean(policy.requireZeroStrikes));
      setCommission(String(policy.platformCommissionPct));
      setRpm(String(policy.estimatedRpmUsd));
      setCustomRules(Array.isArray(policy.customRules) ? policy.customRules : []);
    });
    return () => {
      active = false;
    };
  }, []);

  const addCustomRule = () => {
    const cleanTitle = newRuleTitle.trim();
    if (!cleanTitle) {
      notify(lang === 'bn' ? 'শর্তের নাম লিখুন।' : 'Please enter a rule title.', 'error');
      return;
    }
    const rule: CustomMonetizationRule = {
      id: `rule_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      title: cleanTitle.slice(0, 120),
      description: newRuleDesc.trim().slice(0, 260) || undefined,
      metricKey: newRuleMetric,
      targetValue: Math.max(0, Number(newRuleTarget) || 0),
      unitLabel: newRuleUnit.trim().slice(0, 30) || undefined,
      enabled: true,
    };
    setCustomRules((prev) => [...prev, rule]);
    setNewRuleTitle('');
    setNewRuleDesc('');
    setNewRuleTarget('10');
    setNewRuleUnit('');
  };

  const saveConfig = async () => {
    if (!canManage) return;
    setSaving(true);
    try {
      const fullPolicy = {
        enabled,
        minSubscribers: Math.max(0, Math.round(Number(minSubs) || 0)),
        minWatchHours: Math.max(0, Number(minHours) || 0),
        minShortsViews: Math.max(0, Math.round(Number(minShortsViews) || 0)),
        minShortsViewsEnabled,
        minVideos: Math.max(0, Math.round(Number(minVideos) || 0)),
        minAccountAgeDays: Math.max(0, Math.round(Number(minAccountAgeDays) || 0)),
        minViewSeconds: Math.max(3, Math.min(300, Math.round(Number(minViewSeconds) || 30))),
        requireZeroStrikes,
        platformCommissionPct: Math.min(90, Math.max(0, Number(commission) || 0)),
        estimatedRpmUsd: Math.max(0, Number(rpm) || 0),
        customRules,
      };

      // Save full dynamic policy in server-trust store
      await saveMonetizationPolicy(fullPolicy, adminToken);

      // Keep platformState summary synced as well
      const res = await adminApi<{ ok: boolean; state: ServerPlatformState }>(
        '/api/admin/platform-state',
        {
          method: 'PATCH',
          body: {
            monetization: {
              enabled: fullPolicy.enabled,
              minSubscribers: fullPolicy.minSubscribers,
              minWatchHours: fullPolicy.minWatchHours,
              platformCommissionPct: fullPolicy.platformCommissionPct,
              estimatedRpmUsd: fullPolicy.estimatedRpmUsd,
            },
          },
          token: adminToken,
        }
      );
      if (res.state) onPlatformSaved(res.state);

      if (isFirebaseAdmin) {
        await updateDoc(doc(db, 'settings', 'site'), {
          monetizationEnabled: fullPolicy.enabled,
          platformCommissionPct: fullPolicy.platformCommissionPct,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
      notify(
        lang === 'bn' ? 'মনিটাইজেশন পলিসি সফলভাবে সেভ হয়েছে।' : 'Monetization policy saved.',
        'success'
      );
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Save failed', 'error');
    } finally {
      setSaving(false);
    }
  };

  const decideApp = async (app: MonetizationApp, status: 'approved' | 'rejected' | 'suspended') => {
    if (!canApprove) return;
    try {
      await updateDoc(doc(db, 'monetizationApps', app.appId), {
        status,
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'channels', app.ownerUid), {
        monetized: status === 'approved',
        monetizationStatus: status,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
      await logClientAudit({
        adminToken,
        isFirebaseAdmin,
        actorUid,
        actorRole,
        actorLabel,
        action: `monetization.${status}`,
        targetType: 'monetizationApp',
        targetId: app.appId,
        previousValue: app.status,
        newValue: status,
      });
      notify(`Application ${status}`, 'success');
      onRefresh();
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Action failed', 'error');
    }
  };

  const toggleChannelMonetized = async (c: Channel) => {
    if (!canApprove) return;
    const next = !c.monetized;
    try {
      await updateDoc(doc(db, 'channels', c.uid), {
        monetized: next,
        monetizationStatus: next ? 'approved' : 'suspended',
        updatedAt: serverTimestamp(),
      });
      await logClientAudit({
        adminToken,
        isFirebaseAdmin,
        actorUid,
        actorRole,
        actorLabel,
        action: next ? 'channel.monetize' : 'channel.demonetize',
        targetType: 'channel',
        targetId: c.uid,
        newValue: String(next),
      });
      notify(`${c.name} monetization ${next ? 'enabled' : 'disabled'}`, 'success');
      onRefresh();
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Action failed', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title={lang === 'bn' ? 'মনিটাইজেশন পলিসি ও কন্ট্রোল' : 'Monetization Policy & Control'}
        description={
          lang === 'bn'
            ? 'ইউটিউবের মতো ডিফল্ট শর্ত (১০০০ সাবস্ক্রাইবার, ৪০০০ ঘণ্টা ওয়াচ টাইম, ৩০ সেকেন্ড ভিউ) যেকোনো সময় কমাতে, বাড়াতে বা নতুন কাস্টম শর্ত যোগ করতে পারবেন।'
            : 'Adjust YouTube-style eligibility thresholds, view-count duration, or add/remove custom requirements anytime.'
        }
      />

      <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] p-5 space-y-5">
        <div className="space-y-3">
          <ToggleSwitch
            label={lang === 'bn' ? 'গ্লোবাল মনিটাইজেশন প্রোগ্রাম' : 'Global Monetization Program'}
            description={
              lang === 'bn'
                ? 'সকল ক্রিয়েটরের আয়ের ও মনিটাইজেশন আবেদনের মূল সুইচ।'
                : 'Master toggle for creator earnings and monetization applications.'
            }
            checked={enabled}
            onChange={setEnabled}
            disabled={!canManage}
          />
          <ToggleSwitch
            label={lang === 'bn' ? 'কপিরাইট ও সেফটি স্ট্রাইক মুক্ত থাকতে হবে' : 'Require Zero Active Strikes'}
            description={
              lang === 'bn'
                ? 'কপিরাইট বা অনুপযুক্ত ভিডিওর স্ট্রাইক থাকলে মনিটাইজেশন পাওয়া যাবে না।'
                : 'Creators must have zero copyright or safety strikes to qualify.'
            }
            checked={requireZeroStrikes}
            onChange={setRequireZeroStrikes}
            disabled={!canManage}
          />
          <ToggleSwitch
            label={lang === 'bn' ? 'শর্টস ভিউ শর্ত সক্রিয় করুন' : 'Enable Shorts Views Requirement'}
            description={
              lang === 'bn'
                ? 'চালু করলে শর্টসের নির্দিষ্ট ভিউও মনিটাইজেশনের শর্ত হিসেবে গণ্য হবে।'
                : 'Require creators to meet the Shorts views target below.'
            }
            checked={minShortsViewsEnabled}
            onChange={setMinShortsViewsEnabled}
            disabled={!canManage}
          />
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 pt-4 border-t border-neutral-200 dark:border-neutral-800">
          <div>
            <label className="block text-xs text-neutral-500 mb-1">
              {lang === 'bn' ? 'সর্বনিম্ন সাবস্ক্রাইবার' : 'Min Subscribers'}
            </label>
            <input
              type="number"
              min={0}
              value={minSubs}
              onChange={(e) => setMinSubs(e.target.value)}
              disabled={!canManage}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
            />
          </div>
          <div>
            <label className="block text-xs text-neutral-500 mb-1">
              {lang === 'bn' ? 'সর্বনিম্ন ওয়াচ আওয়ার (ঘণ্টা)' : 'Min Watch Hours'}
            </label>
            <input
              type="number"
              min={0}
              value={minHours}
              onChange={(e) => setMinHours(e.target.value)}
              disabled={!canManage}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
            />
          </div>
          <div>
            <label className="block text-xs text-neutral-500 mb-1">
              {lang === 'bn' ? 'ভিউ কাউন্টের সর্বনিম্ন সেকেন্ড' : 'Min View Time (sec)'}
            </label>
            <input
              type="number"
              min={3}
              max={300}
              value={minViewSeconds}
              onChange={(e) => setMinViewSeconds(e.target.value)}
              disabled={!canManage}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
            />
          </div>
          <div>
            <label className="block text-xs text-neutral-500 mb-1">
              {lang === 'bn' ? 'সর্বনিম্ন ভিডিও সংখ্যা' : 'Min Public Videos'}
            </label>
            <input
              type="number"
              min={0}
              value={minVideos}
              onChange={(e) => setMinVideos(e.target.value)}
              disabled={!canManage}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
            />
          </div>
          <div>
            <label className="block text-xs text-neutral-500 mb-1">
              {lang === 'bn' ? 'সর্বনিম্ন শর্টস ভিউ' : 'Min Shorts Views'}
            </label>
            <input
              type="number"
              min={0}
              value={minShortsViews}
              onChange={(e) => setMinShortsViews(e.target.value)}
              disabled={!canManage}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
            />
          </div>
          <div>
            <label className="block text-xs text-neutral-500 mb-1">
              {lang === 'bn' ? 'চ্যানেলের সর্বনিম্ন বয়স (দিন)' : 'Min Channel Age (days)'}
            </label>
            <input
              type="number"
              min={0}
              value={minAccountAgeDays}
              onChange={(e) => setMinAccountAgeDays(e.target.value)}
              disabled={!canManage}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
            />
          </div>
          <div>
            <label className="block text-xs text-neutral-500 mb-1">
              {lang === 'bn' ? 'প্ল্যাটফর্ম কমিশন %' : 'Platform Commission %'}
            </label>
            <input
              type="number"
              min={0}
              max={90}
              value={commission}
              onChange={(e) => setCommission(e.target.value)}
              disabled={!canManage}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
            />
          </div>
          <div>
            <label className="block text-xs text-neutral-500 mb-1">
              {lang === 'bn' ? 'আনুমানিক RPM ($)' : 'Estimated RPM ($)'}
            </label>
            <input
              type="number"
              step="0.1"
              min={0}
              value={rpm}
              onChange={(e) => setRpm(e.target.value)}
              disabled={!canManage}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
            />
          </div>
        </div>

        {/* Custom Rules Editor */}
        <div className="pt-4 border-t border-neutral-200 dark:border-neutral-800 space-y-3">
          <div>
            <h3 className="text-sm font-semibold">
              {lang === 'bn' ? 'কাস্টম মনিটাইজেশন শর্তাবলি' : 'Custom Monetization Rules'} ({customRules.length})
            </h3>
            <p className="text-xs text-neutral-500">
              {lang === 'bn'
                ? 'আপনার ইচ্ছামতো যেকোনো নতুন শর্ত যোগ করুন — সেগুলো সাথে সাথে ক্রিয়েটর স্টুডিওতে দেখাবে।'
                : 'Add any extra requirement here — enabled rules appear immediately inside Creator Studio.'}
            </p>
          </div>

          {customRules.length > 0 && (
            <div className="divide-y divide-neutral-200 dark:divide-neutral-800 rounded-lg border border-neutral-200 dark:border-neutral-800">
              {customRules.map((rule) => (
                <div key={rule.id} className="p-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium">{rule.title}</div>
                    <div className="text-xs text-neutral-500">
                      {METRIC_OPTIONS.find((m) => m.value === rule.metricKey)?.[lang === 'bn' ? 'labelBn' : 'label'] ||
                        rule.metricKey}{' '}
                      · {lang === 'bn' ? 'লক্ষ্য' : 'Target'}:{' '}
                      <span className="font-mono">{rule.targetValue}</span> {rule.unitLabel || ''}
                      {rule.description ? ` — ${rule.description}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <ToggleSwitch
                      checked={rule.enabled}
                      onChange={(checked) =>
                        setCustomRules((prev) =>
                          prev.map((r) => (r.id === rule.id ? { ...r, enabled: checked } : r))
                        )
                      }
                      disabled={!canManage}
                    />
                    {canManage && (
                      <button
                        type="button"
                        onClick={() => setCustomRules((prev) => prev.filter((r) => r.id !== rule.id))}
                        className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                        title="Remove rule"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {canManage && (
            <div className="grid grid-cols-1 md:grid-cols-5 gap-2.5 bg-neutral-50 dark:bg-neutral-900/50 p-3 rounded-lg border border-neutral-200 dark:border-neutral-800">
              <input
                type="text"
                value={newRuleTitle}
                onChange={(e) => setNewRuleTitle(e.target.value)}
                placeholder={lang === 'bn' ? 'নতুন শর্তের নাম (যেমন: কমপক্ষে ১০টি ভিডিও)' : 'Rule title (e.g. Upload 10 videos)'}
                className="md:col-span-2 px-3 py-2 text-xs rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#141414]"
              />
              <select
                value={newRuleMetric}
                onChange={(e) => setNewRuleMetric(e.target.value as CustomRuleMetricKey)}
                className="px-2.5 py-2 text-xs rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#141414]"
              >
                {METRIC_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {lang === 'bn' ? opt.labelBn : opt.label}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={0}
                value={newRuleTarget}
                onChange={(e) => setNewRuleTarget(e.target.value)}
                placeholder={lang === 'bn' ? 'লক্ষ্য সংখ্যা' : 'Target'}
                className="px-3 py-2 text-xs font-mono rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#141414]"
              />
              <button
                type="button"
                onClick={addCustomRule}
                className="px-3 py-2 text-xs font-semibold rounded-lg bg-rose-600 hover:bg-rose-700 text-white inline-flex items-center justify-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {lang === 'bn' ? 'শর্ত যোগ' : 'Add Rule'}
              </button>
              <input
                type="text"
                value={newRuleUnit}
                onChange={(e) => setNewRuleUnit(e.target.value)}
                placeholder={lang === 'bn' ? 'একক (ঐচ্ছিক, যেমন: ভিডিও/ঘণ্টা)' : 'Unit (optional)'}
                className="md:col-span-2 px-3 py-1.5 text-xs rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#141414]"
              />
              <input
                type="text"
                value={newRuleDesc}
                onChange={(e) => setNewRuleDesc(e.target.value)}
                placeholder={lang === 'bn' ? 'সংক্ষিপ্ত বিবরণ (ঐচ্ছিক)' : 'Short description (optional)'}
                className="md:col-span-3 px-3 py-1.5 text-xs rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#141414]"
              />
            </div>
          )}
        </div>

        {canManage && (
          <div className="flex justify-end pt-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => void saveConfig()}
              className="px-5 py-2.5 text-sm font-semibold rounded-lg bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 disabled:opacity-50 cursor-pointer"
            >
              {saving
                ? lang === 'bn'
                  ? 'সেভ হচ্ছে…'
                  : 'Saving…'
                : lang === 'bn'
                  ? 'সব পলিসি সেভ করুন'
                  : 'Save Monetization Policy'}
            </button>
          </div>
        )}
      </div>

      {/* Applications */}
      <div className="space-y-3">
        <h3 className="text-sm font-semibold">Monetization Applications ({apps.length})</h3>
        {apps.length === 0 ? (
          <EmptyState
            title="No monetization applications submitted"
            description="Creator applications will appear here for approval, rejection, or suspension."
          />
        ) : (
          <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="border-b border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Channel</th>
                  <th className="px-4 py-3 font-medium">Eligibility</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {apps.map((a) => (
                  <tr key={a.appId}>
                    <td className="px-4 py-3 font-medium">{a.channelName}</td>
                    <td className="px-4 py-3 text-xs font-mono text-neutral-500">
                      {formatInt(a.subscribersCount)} subs · {a.watchHours.toFixed(1)} hrs
                    </td>
                    <td className="px-4 py-3">
                      <StatusText
                        label={a.status}
                        tone={a.status === 'approved' ? 'success' : a.status === 'pending' ? 'warning' : 'danger'}
                      />
                    </td>
                    <td className="px-4 py-3">
                      {canApprove && (
                        <div className="flex justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => void decideApp(a, 'approved')}
                            title="Approve"
                            className="p-1.5 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-950/40 text-emerald-600"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void decideApp(a, 'rejected')}
                            title="Reject"
                            className="p-1.5 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-800"
                          >
                            <X className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void decideApp(a, 'suspended')}
                            title="Suspend"
                            className="p-1.5 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-950/40 text-rose-600"
                          >
                            <ShieldOff className="w-4 h-4" />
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

      {/* Per-channel overrides */}
      <div className="space-y-3">
        <h3 className="text-sm font-semibold">Channel Monetization Overrides</h3>
        {channels.length === 0 ? (
          <EmptyState title="No channels loaded" />
        ) : (
          <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] divide-y divide-neutral-200 dark:divide-neutral-800 max-h-80 overflow-y-auto">
            {channels.slice(0, 40).map((c) => (
              <div key={c.uid} className="px-4 py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium truncate">{c.name}</div>
                  <div className="text-xs font-mono text-neutral-500">
                    {cleanPublicHandle(c.handle, c.uid) ? `@${cleanPublicHandle(c.handle, c.uid)} · ` : ''}
                    {formatInt(c.subscribersCount)} subs
                  </div>
                </div>
                <ToggleSwitch
                  checked={Boolean(c.monetized)}
                  onChange={() => void toggleChannelMonetized(c)}
                  disabled={!canApprove}
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
