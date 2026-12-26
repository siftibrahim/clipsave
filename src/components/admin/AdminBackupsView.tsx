import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, DatabaseBackup, Download, RotateCcw, Trash2 } from 'lucide-react';
import {
  adminApi,
  getAdminAuthHeaders,
  type ServerBackupMeta,
  type ServerPlatformState,
} from '../../lib/adminApi';
import { formatBytes } from '../../lib/format';
import type { Channel, ReportItem, UserProfile, VideoRecord } from '../../types/media';
import {
  type AdminCommonProps,
  ConfirmDialog,
  EmptyState,
  formatDateTime,
  SectionHeader,
  StatusText,
  ToggleSwitch,
} from './adminUi';

interface Props extends AdminCommonProps {
  platformState: ServerPlatformState | null;
  users: UserProfile[];
  channels: Channel[];
  videos: VideoRecord[];
  reports: ReportItem[];
  onPlatformSaved: (state: ServerPlatformState) => void;
}

export const AdminBackupsView: React.FC<Props> = ({
  lang,
  adminToken,
  can,
  notify,
  platformState,
  users,
  channels,
  videos,
  reports,
  onPlatformSaved,
  onAuditLogged,
}) => {
  const [backups, setBackups] = useState<ServerBackupMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [label, setLabel] = useState('');
  const [includeSnapshot, setIncludeSnapshot] = useState(true);

  const [autoEnabled, setAutoEnabled] = useState(Boolean(platformState?.backups?.autoBackupEnabled));
  const [freqHours, setFreqHours] = useState(String(platformState?.backups?.frequencyHours || 24));
  const [retention, setRetention] = useState(String(platformState?.backups?.retentionCount || 10));

  const [restoreTarget, setRestoreTarget] = useState<ServerBackupMeta | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ServerBackupMeta | null>(null);
  const [busy, setBusy] = useState(false);

  const canManage = can('settings', 'manage');

  const loadBackups = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminApi<{ ok: boolean; backups: ServerBackupMeta[] }>(
        '/api/admin/backups',
        { token: adminToken }
      );
      setBackups(res.backups || []);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not load backups', 'error');
    } finally {
      setLoading(false);
    }
  }, [adminToken, notify]);

  useEffect(() => {
    void loadBackups();
  }, [loadBackups]);

  const handleCreateBackup = async () => {
    if (!canManage) return;
    setCreating(true);
    try {
      const firestoreSnapshot = includeSnapshot
        ? {
            exportedAt: new Date().toISOString(),
            usersCount: users.length,
            channelsCount: channels.length,
            videosCount: videos.length,
            reportsCount: reports.length,
            users,
            channels,
            videos,
            reports,
          }
        : null;
      await adminApi('/api/admin/backups', {
        method: 'POST',
        body: {
          label: label.trim() || `Manual Backup ${new Date().toLocaleDateString('en-US')}`,
          firestoreSnapshot,
        },
        token: adminToken,
      });
      setLabel('');
      notify('Backup created and checksummed (SHA-256)', 'success');
      await loadBackups();
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Backup failed', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleVerify = async (b: ServerBackupMeta) => {
    try {
      const res = await adminApi<{ ok: boolean; valid: boolean }>(
        `/api/admin/backups/${encodeURIComponent(b.backupId)}/verify`,
        { method: 'POST', token: adminToken }
      );
      notify(
        res.valid ? 'Checksum verified — backup integrity OK' : 'WARNING: Checksum mismatch!',
        res.valid ? 'success' : 'error'
      );
      await loadBackups();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Verify failed', 'error');
    }
  };

  const handleDownload = async (b: ServerBackupMeta) => {
    try {
      const headers = await getAdminAuthHeaders(adminToken);
      const resp = await fetch(`/api/admin/backups/${encodeURIComponent(b.backupId)}/download`, {
        headers,
      });
      if (!resp.ok) throw new Error('Download failed');
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${b.backupId}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Download failed', 'error');
    }
  };

  const handleRestore = async () => {
    if (!restoreTarget) return;
    setBusy(true);
    try {
      await adminApi(`/api/admin/backups/${encodeURIComponent(restoreTarget.backupId)}/restore`, {
        method: 'POST',
        body: { confirmText: 'RESTORE' },
        token: adminToken,
      });
      notify('Backup restored (pre-restore snapshot saved)', 'success');
      setRestoreTarget(null);
      await loadBackups();
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Restore failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await adminApi(`/api/admin/backups/${encodeURIComponent(deleteTarget.backupId)}`, {
        method: 'DELETE',
        headers: { 'x-confirm-delete': 'DELETE' },
        token: adminToken,
      });
      notify('Backup deleted', 'success');
      setDeleteTarget(null);
      await loadBackups();
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const saveSchedule = async () => {
    if (!canManage) return;
    try {
      const res = await adminApi<{ ok: boolean; state: ServerPlatformState }>(
        '/api/admin/platform-state',
        {
          method: 'PATCH',
          body: {
            backups: {
              autoBackupEnabled: autoEnabled,
              frequencyHours: Math.max(1, Number(freqHours) || 24),
              retentionCount: Math.max(1, Number(retention) || 10),
            },
          },
          token: adminToken,
        }
      );
      if (res.state) onPlatformSaved(res.state);
      notify('Backup schedule saved', 'success');
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Save failed', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title={lang === 'bn' ? 'ডাটাবেস ব্যাকআপ ও রিস্টোর' : 'Database Backup & Restore'}
        description="Create SHA-256 verified backups bundling server state and Firestore snapshots, with double-confirmed restore."
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] p-5 space-y-3">
          <h3 className="text-sm font-semibold">Create Manual Backup</h3>
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Backup label (e.g. Pre-release snapshot)"
            className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
          />
          <ToggleSwitch
            label="Include live Firestore snapshot"
            description="Bundles loaded users, channels, videos, and reports."
            checked={includeSnapshot}
            onChange={setIncludeSnapshot}
          />
          <button
            type="button"
            disabled={!canManage || creating}
            onClick={() => void handleCreateBackup()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 disabled:opacity-50"
          >
            <DatabaseBackup className="w-4 h-4" />
            {creating ? 'Creating…' : 'Create Backup Now'}
          </button>
        </div>

        <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] p-5 space-y-3">
          <h3 className="text-sm font-semibold">Automatic Backup Schedule</h3>
          <ToggleSwitch label="Enable Automatic Backups" checked={autoEnabled} onChange={setAutoEnabled} disabled={!canManage} />
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-neutral-500 mb-1">Frequency (hours)</label>
              <input type="number" min={1} value={freqHours} onChange={(e) => setFreqHours(e.target.value)} className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent" />
            </div>
            <div>
              <label className="block text-xs text-neutral-500 mb-1">Retention Count</label>
              <input type="number" min={1} value={retention} onChange={(e) => setRetention(e.target.value)} className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent" />
            </div>
          </div>
          {canManage && (
            <button type="button" onClick={() => void saveSchedule()} className="px-3.5 py-2 text-sm font-medium rounded-lg border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800">
              Save Schedule
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <p className="text-sm text-neutral-500 py-8 text-center">Loading backup history…</p>
      ) : backups.length === 0 ? (
        <EmptyState title="No backups created yet" description="Run a manual backup above to create your first verified snapshot." />
      ) : (
        <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="border-b border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500">
              <tr>
                <th className="px-4 py-3 font-medium">Backup</th>
                <th className="px-4 py-3 font-medium">Type & Size</th>
                <th className="px-4 py-3 font-medium">Checksum</th>
                <th className="px-4 py-3 font-medium">Created</th>
                <th className="px-4 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
              {backups.map((b) => (
                <tr key={b.backupId}>
                  <td className="px-4 py-3">
                    <div className="font-medium">{b.label}</div>
                    <div className="text-xs font-mono text-neutral-500">
                      {b.backupId} {b.includesFirestoreSnapshot ? '· Firestore included' : ''}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs font-mono">
                    <StatusText label={b.type} tone={b.type === 'pre_restore' ? 'info' : 'neutral'} />
                    <div className="text-neutral-500">{formatBytes(b.sizeBytes)}</div>
                  </td>
                  <td className="px-4 py-3 text-xs font-mono text-neutral-500">
                    {b.checksumSha256.slice(0, 12)}…
                    {b.verifiedAt && <div className="text-emerald-600">verified</div>}
                  </td>
                  <td className="px-4 py-3 text-xs font-mono text-neutral-500">
                    {formatDateTime(b.createdAt)}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-1">
                      <button type="button" onClick={() => void handleVerify(b)} title="Verify SHA-256" className="p-1.5 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-950/40 text-emerald-600">
                        <CheckCircle2 className="w-4 h-4" />
                      </button>
                      <button type="button" onClick={() => void handleDownload(b)} title="Download JSON" className="p-1.5 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-800">
                        <Download className="w-4 h-4" />
                      </button>
                      {canManage && (
                        <>
                          <button type="button" onClick={() => setRestoreTarget(b)} title="Restore backup" className="p-1.5 rounded-lg hover:bg-amber-100 dark:hover:bg-amber-950/40 text-amber-600">
                            <RotateCcw className="w-4 h-4" />
                          </button>
                          <button type="button" onClick={() => setDeleteTarget(b)} title="Delete backup" className="p-1.5 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-950/40 text-rose-600">
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(restoreTarget)}
        danger
        busy={busy}
        title="Restore Server Backup"
        description={`Restore "${restoreTarget?.label}". A pre-restore snapshot will automatically be saved first.`}
        requireText="RESTORE"
        confirmLabel="Restore Now"
        onCancel={() => setRestoreTarget(null)}
        onConfirm={() => void handleRestore()}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        danger
        busy={busy}
        title="Delete Backup"
        description={`Permanently delete backup "${deleteTarget?.label}"?`}
        requireText="DELETE"
        confirmLabel="Delete"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
};
