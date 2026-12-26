import React, { useState } from 'react';
import { Cpu, HardDrive, RefreshCw, Server, Trash2 } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatBytes } from '../../lib/format';
import { adminApi, type ServerHealthPayload, type ServerPlatformState } from '../../lib/adminApi';
import type { AdminOverviewData, VideoRecord } from '../../types/media';
import {
  type AdminCommonProps,
  ConfirmDialog,
  EmptyState,
  formatUptime,
  KpiCard,
  logClientAudit,
  SectionHeader,
  StatusText,
  ToggleSwitch,
} from './adminUi';
import { deleteStoredFile } from '../../lib/storage';

interface Props extends AdminCommonProps {
  overview: AdminOverviewData | null;
  health: ServerHealthPayload | null;
  platformState: ServerPlatformState | null;
  videos: VideoRecord[];
  onRefresh: () => void;
  onPlatformSaved: (state: ServerPlatformState) => void;
}

export const AdminStorageServerView: React.FC<Props> = ({
  lang,
  adminToken,
  isFirebaseAdmin,
  actorUid,
  actorLabel,
  actorRole,
  can,
  notify,
  overview,
  health,
  platformState,
  videos,
  onRefresh,
  onPlatformSaved,
  onAuditLogged,
}) => {
  const st = platformState?.storage || {
    maxVideoMb: 250,
    maxImageMb: 10,
    storageProvider: 'local-disk' as const,
    cdnEnabled: false,
  };

  const [maxVideoMb, setMaxVideoMb] = useState(String(st.maxVideoMb));
  const [maxImageMb, setMaxImageMb] = useState(String(st.maxImageMb));
  const [provider, setProvider] = useState<'local-disk' | 'r2'>(st.storageProvider);
  const [cdnEnabled, setCdnEnabled] = useState(st.cdnEnabled);
  const [saving, setSaving] = useState(false);
  const [fileToDelete, setFileToDelete] = useState<{ kind: 'video' | 'thumbnail' | 'subtitle'; fileId: string; title: string } | null>(null);

  const canManage = can('settings', 'manage');

  const videoBytes = overview?.storage?.videoBytes || 0;
  const totalBytes = overview?.storage?.totalBytes || 0;
  const otherBytes = Math.max(0, totalBytes - videoBytes);

  const chartData = [
    { name: 'Videos', mb: Number((videoBytes / (1024 * 1024)).toFixed(2)) },
    { name: 'Thumbnails & Assets', mb: Number((otherBytes / (1024 * 1024)).toFixed(2)) },
    { name: 'Heap Used', mb: Number(((health?.memoryHeapUsedBytes || 0) / (1024 * 1024)).toFixed(2)) },
    { name: 'RSS Memory', mb: Number(((health?.memoryRssBytes || 0) / (1024 * 1024)).toFixed(2)) },
  ];

  const saveStorageConfig = async () => {
    if (!canManage) return;
    setSaving(true);
    try {
      const res = await adminApi<{ ok: boolean; state: ServerPlatformState }>(
        '/api/admin/platform-state',
        {
          method: 'PATCH',
          body: {
            storage: {
              maxVideoMb: Math.max(10, Math.min(4096, Number(maxVideoMb) || 250)),
              maxImageMb: Math.max(1, Math.min(50, Number(maxImageMb) || 10)),
              storageProvider: provider,
              cdnEnabled,
            },
          },
          token: adminToken,
        }
      );
      if (res.state) onPlatformSaved(res.state);
      notify('Storage configuration saved', 'success');
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Save failed', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteFile = async () => {
    if (!fileToDelete) return;
    try {
      await deleteStoredFile(fileToDelete.kind, fileToDelete.fileId);
      await logClientAudit({
        adminToken,
        isFirebaseAdmin,
        actorUid,
        actorRole,
        actorLabel,
        action: 'storage.delete_file',
        targetType: fileToDelete.kind,
        targetId: fileToDelete.fileId,
        previousValue: fileToDelete.title,
      });
      setFileToDelete(null);
      notify('Stored file removed', 'success');
      onRefresh();
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete failed', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title={lang === 'bn' ? 'স্টোরেজ ও সার্ভার ব্যবস্থাপনা' : 'Storage & Server'}
        description="Live storage capacity breakdown, server runtime health, integration status, and upload limits."
        actions={
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh Health
          </button>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard label="Total Storage" value={formatBytes(totalBytes)} meta={`${overview?.storage?.totalFiles || 0} files`} icon={<HardDrive className="w-4 h-4" />} />
        <KpiCard label="Video Bytes" value={formatBytes(videoBytes)} meta={`${overview?.storage?.videoCount || 0} video files`} />
        <KpiCard label="Server Uptime" value={formatUptime(health?.uptimeSec || 0)} meta={health?.nodeVersion || 'Node.js'} icon={<Server className="w-4 h-4" />} tone="positive" />
        <KpiCard label="Memory (RSS)" value={formatBytes(health?.memoryRssBytes || 0)} meta={`Heap ${formatBytes(health?.memoryHeapUsedBytes || 0)}`} icon={<Cpu className="w-4 h-4" />} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] p-4">
          <h3 className="text-sm font-semibold mb-3">Storage & Memory Allocation (MB)</h3>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} stroke="#737373" />
                <YAxis tick={{ fontSize: 11 }} stroke="#737373" />
                <Tooltip />
                <Bar dataKey="mb" fill="#0ea5e9" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] p-4 space-y-3">
          <h3 className="text-sm font-semibold">Connected Services</h3>
          <div className="divide-y divide-neutral-200 dark:divide-neutral-800 text-xs">
            {[
              { name: 'Cloudflare R2', ok: Boolean(overview?.r2Configured) },
              { name: 'RTMP Live Server', ok: Boolean(overview?.rtmpConfigured) },
              { name: 'Google AdSense', ok: Boolean(overview?.adsenseConfigured) },
              { name: 'BulkSMSBD OTP', ok: Boolean(overview?.bulksmsConfigured) },
            ].map((svc) => (
              <div key={svc.name} className="py-2.5 flex items-center justify-between">
                <span className="font-medium">{svc.name}</span>
                <StatusText label={svc.ok ? 'Configured' : 'Not set'} tone={svc.ok ? 'success' : 'neutral'} />
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Upload & Provider Config */}
      <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] p-5 space-y-4">
        <h3 className="text-sm font-semibold">Upload Limits & Storage Provider</h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs text-neutral-500 mb-1">Max Video Size (MB)</label>
            <input type="number" value={maxVideoMb} onChange={(e) => setMaxVideoMb(e.target.value)} className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent" />
          </div>
          <div>
            <label className="block text-xs text-neutral-500 mb-1">Max Image Size (MB)</label>
            <input type="number" value={maxImageMb} onChange={(e) => setMaxImageMb(e.target.value)} className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent" />
          </div>
          <div>
            <label className="block text-xs text-neutral-500 mb-1">Active Provider</label>
            <select value={provider} onChange={(e) => setProvider(e.target.value as 'local-disk' | 'r2')} className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#141414]">
              <option value="local-disk">Local Server Disk</option>
              <option value="r2">Cloudflare R2</option>
            </select>
          </div>
        </div>
        <ToggleSwitch label="CDN Caching Headers" checked={cdnEnabled} onChange={setCdnEnabled} disabled={!canManage} />
        {canManage && (
          <div className="flex justify-end">
            <button type="button" disabled={saving} onClick={() => void saveStorageConfig()} className="px-4 py-2 text-sm font-medium rounded-lg bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 disabled:opacity-50">
              Save Storage Policy
            </button>
          </div>
        )}
      </div>

      {/* Stored Media Browser */}
      <div className="space-y-3">
        <h3 className="text-sm font-semibold">Stored Video Files ({videos.length})</h3>
        {videos.length === 0 ? (
          <EmptyState title="No video files indexed" />
        ) : (
          <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="border-b border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Title & File ID</th>
                  <th className="px-4 py-3 font-medium">MIME</th>
                  <th className="px-4 py-3 font-medium">Size</th>
                  <th className="px-4 py-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {videos.slice(0, 30).map((v) => (
                  <tr key={v.videoId}>
                    <td className="px-4 py-2.5">
                      <div className="font-medium truncate max-w-sm">{v.title}</div>
                      <div className="text-xs font-mono text-neutral-500">{v.videoFileId || '—'}</div>
                    </td>
                    <td className="px-4 py-2.5 text-xs font-mono text-neutral-500">{v.mimeType}</td>
                    <td className="px-4 py-2.5 text-xs font-mono tabular-nums">{formatBytes(v.fileSizeBytes)}</td>
                    <td className="px-4 py-2.5 text-right">
                      {canManage && v.videoFileId && (
                        <button
                          type="button"
                          onClick={() => setFileToDelete({ kind: 'video', fileId: v.videoFileId, title: v.title })}
                          className="p-1.5 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-950/40 text-rose-600"
                          title="Delete stored file"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(fileToDelete)}
        danger
        title="Delete Stored File"
        description={`Remove raw media file for "${fileToDelete?.title}" from server storage?`}
        requireText="DELETE"
        confirmLabel="Delete File"
        onCancel={() => setFileToDelete(null)}
        onConfirm={() => void handleDeleteFile()}
      />
    </div>
  );
};
