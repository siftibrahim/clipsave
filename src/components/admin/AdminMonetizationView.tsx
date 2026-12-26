import React, { useState } from 'react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { Check, ShieldOff, X } from 'lucide-react';
import { db } from '../../lib/firebase';
import { adminApi, type ServerPlatformState } from '../../lib/adminApi';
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
  const mono = platformState?.monetization || {
    enabled: true,
    minSubscribers: 1000,
    minWatchHours: 4000,
    platformCommissionPct: 15,
    estimatedRpmUsd: 1.5,
  };

  const [enabled, setEnabled] = useState(mono.enabled);
  const [minSubs, setMinSubs] = useState(String(mono.minSubscribers));
  const [minHours, setMinHours] = useState(String(mono.minWatchHours));
  const [commission, setCommission] = useState(String(mono.platformCommissionPct));
  const [rpm, setRpm] = useState(String(mono.estimatedRpmUsd));
  const [saving, setSaving] = useState(false);

  const canManage = can('monetization', 'manage');
  const canApprove = can('monetization', 'approve') && isFirebaseAdmin;

  const saveConfig = async () => {
    if (!canManage) return;
    setSaving(true);
    try {
      const payload = {
        enabled,
        minSubscribers: Math.max(0, Number(minSubs) || 0),
        minWatchHours: Math.max(0, Number(minHours) || 0),
        platformCommissionPct: Math.min(90, Math.max(0, Number(commission) || 0)),
        estimatedRpmUsd: Math.max(0, Number(rpm) || 0),
      };
      const res = await adminApi<{ ok: boolean; state: ServerPlatformState }>(
        '/api/admin/platform-state',
        { method: 'PATCH', body: { monetization: payload }, token: adminToken }
      );
      if (res.state) onPlatformSaved(res.state);
      if (isFirebaseAdmin) {
        await updateDoc(doc(db, 'settings', 'site'), {
          monetizationEnabled: payload.enabled,
          platformCommissionPct: payload.platformCommissionPct,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
      notify('Monetization rules saved', 'success');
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
        title={lang === 'bn' ? 'মনিটাইজেশন কন্ট্রোল' : 'Monetization Control'}
        description="Configure global eligibility thresholds, platform commission rate, RPM, and review creator applications."
      />

      <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] p-5 space-y-4">
        <ToggleSwitch
          label="Global Monetization Program"
          description="Master toggle for creator earnings and monetization applications."
          checked={enabled}
          onChange={setEnabled}
          disabled={!canManage}
        />
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 pt-2 border-t border-neutral-200 dark:border-neutral-800">
          <div>
            <label className="block text-xs text-neutral-500 mb-1">Min Subscribers</label>
            <input
              type="number"
              value={minSubs}
              onChange={(e) => setMinSubs(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
            />
          </div>
          <div>
            <label className="block text-xs text-neutral-500 mb-1">Min Watch Hours</label>
            <input
              type="number"
              value={minHours}
              onChange={(e) => setMinHours(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
            />
          </div>
          <div>
            <label className="block text-xs text-neutral-500 mb-1">Platform Commission %</label>
            <input
              type="number"
              min={0}
              max={90}
              value={commission}
              onChange={(e) => setCommission(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
            />
          </div>
          <div>
            <label className="block text-xs text-neutral-500 mb-1">Estimated RPM ($)</label>
            <input
              type="number"
              step="0.1"
              value={rpm}
              onChange={(e) => setRpm(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
            />
          </div>
        </div>
        {canManage && (
          <div className="flex justify-end">
            <button
              type="button"
              disabled={saving}
              onClick={() => void saveConfig()}
              className="px-4 py-2 text-sm font-medium rounded-lg bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Save Monetization Rules'}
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
                    @{c.handle} · {formatInt(c.subscribersCount)} subs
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
