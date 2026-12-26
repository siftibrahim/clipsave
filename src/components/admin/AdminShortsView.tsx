import React, { useMemo, useState } from 'react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { ArchiveRestore, Globe, MapPin, Play, Search, ShieldOff } from 'lucide-react';
import { db } from '../../lib/firebase';
import { adminApi } from '../../lib/adminApi';
import type { ReportItem, VideoRecord } from '../../types/media';
import {
  type AdminCommonProps,
  AdminModal,
  EmptyState,
  formatInt,
  logClientAudit,
  PaginationBar,
  SectionHeader,
  StatusText,
} from './adminUi';

interface Props extends AdminCommonProps {
  videos: VideoRecord[];
  reports: ReportItem[];
  onRefresh: () => void;
}

export const AdminShortsView: React.FC<Props> = ({
  lang,
  adminToken,
  isFirebaseAdmin,
  actorUid,
  actorLabel,
  actorRole,
  can,
  notify,
  videos,
  reports,
  onRefresh,
  onAuditLogged,
}) => {
  const [search, setSearch] = useState('');
  const [reportedOnly, setReportedOnly] = useState(false);
  const [page, setPage] = useState(1);
  const pageSize = 15;
  const [preview, setPreview] = useState<VideoRecord | null>(null);

  const canEdit = can('shorts', 'edit');

  const reportCount = useMemo(() => {
    const m = new Map<string, number>();
    reports.forEach((r) => {
      if (r.targetType === 'video' && r.status === 'open') {
        m.set(r.targetId, (m.get(r.targetId) || 0) + 1);
      }
    });
    return m;
  }, [reports]);

  const shorts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return videos.filter((v) => {
      if (!v.isShort) return false;
      if (reportedOnly && !(reportCount.get(v.videoId) || 0)) return false;
      if (!q) return true;
      return (
        v.title.toLowerCase().includes(q) ||
        v.channelName.toLowerCase().includes(q) ||
        v.videoId.toLowerCase().includes(q)
      );
    });
  }, [videos, search, reportedOnly, reportCount]);

  const paged = useMemo(
    () => shorts.slice((page - 1) * pageSize, page * pageSize),
    [shorts, page]
  );

  const toggleRemove = async (v: VideoRecord) => {
    if (!canEdit) return;
    const next = !v.softDeleted;
    try {
      await adminApi(`/api/admin/directory/videos/${encodeURIComponent(v.videoId)}`, {
        method: 'PATCH',
        token: adminToken,
        body: {
          softDeleted: next,
          visibility: next ? 'private' : 'public',
        },
      });
      if (isFirebaseAdmin) {
        await updateDoc(doc(db, 'videos', v.videoId), {
          softDeleted: next,
          visibility: next ? 'private' : 'public',
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
      await logClientAudit({
        adminToken,
        isFirebaseAdmin,
        actorUid,
        actorRole,
        actorLabel,
        action: next ? 'short.remove' : 'short.restore',
        targetType: 'video',
        targetId: v.videoId,
        newValue: String(next),
      });
      notify(next ? 'Short removed from feed' : 'Short restored', 'success');
      onRefresh();
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Action failed', 'error');
    }
  };

  const suspendShortsPrivilege = async (ownerUid: string, channelName: string) => {
    if (!canEdit) return;
    try {
      await adminApi(`/api/admin/directory/users/${encodeURIComponent(ownerUid)}`, {
        method: 'PATCH',
        token: adminToken,
        body: { shortsDisabled: true },
      });
      if (isFirebaseAdmin) {
        await updateDoc(doc(db, 'users', ownerUid), {
          shortsDisabled: true,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
        await updateDoc(doc(db, 'channels', ownerUid), {
          shortsDisabled: true,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
      await logClientAudit({
        adminToken,
        isFirebaseAdmin,
        actorUid,
        actorRole,
        actorLabel,
        action: 'user.suspend_shorts',
        targetType: 'user',
        targetId: ownerUid,
        newValue: channelName,
      });
      notify(`Shorts privilege suspended for ${channelName}`, 'success');
      onRefresh();
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Action failed', 'error');
    }
  };

  return (
    <div className="space-y-4">
      <SectionHeader
        title={lang === 'bn' ? 'শর্টস ব্যবস্থাপনা' : 'Shorts Management'}
        description={`${formatInt(shorts.length)} Shorts · Monitor performance, handle reported clips, remove or suspend creator Shorts privileges.`}
      />

      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search Shorts by title or creator…"
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414]"
          />
        </div>
        <button
          type="button"
          onClick={() => {
            setReportedOnly((p) => !p);
            setPage(1);
          }}
          className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors ${
            reportedOnly
              ? 'border-rose-600 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300'
              : 'border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414]'
          }`}
        >
          Reported only
        </button>
      </div>

      {paged.length === 0 ? (
        <EmptyState title="No Shorts found" />
      ) : (
        <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="border-b border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500">
              <tr>
                <th className="px-4 py-3 font-medium">Short</th>
                <th className="px-4 py-3 font-medium">Creator</th>
                <th className="px-4 py-3 font-medium">Views & Likes</th>
                <th className="px-4 py-3 font-medium">{lang === 'bn' ? 'IP / লোকেশন' : 'Publish Origin'}</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Reports</th>
                <th className="px-4 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
              {paged.map((s) => {
                const openRep = reportCount.get(s.videoId) || 0;
                return (
                  <tr key={s.videoId} className="hover:bg-neutral-50 dark:hover:bg-neutral-900/50">
                    <td className="px-4 py-3 font-medium max-w-xs truncate">{s.title}</td>
                    <td className="px-4 py-3 text-xs text-neutral-600 dark:text-neutral-400">
                      {s.channelName}
                    </td>
                    <td className="px-4 py-3 text-xs font-mono tabular-nums text-neutral-600 dark:text-neutral-400">
                      {formatInt(s.views)} views · {formatInt(s.likesCount)} likes
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {s.publishOrigin ? (
                        <div className="space-y-0.5">
                          <div className="font-mono flex items-center gap-1">
                            <Globe className="w-3 h-3 text-sky-500 shrink-0" />
                            <span>{s.publishOrigin.ip}</span>
                          </div>
                          <div className="text-[11px] text-neutral-500 truncate max-w-[160px] flex items-center gap-1">
                            <MapPin className="w-3 h-3 text-rose-500 shrink-0" />
                            <span className="truncate">{s.publishOrigin.locationLabel}</span>
                          </div>
                        </div>
                      ) : (
                        <span className="text-[11px] text-neutral-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <StatusText
                        label={s.softDeleted ? 'Removed' : s.visibility}
                        tone={s.softDeleted ? 'danger' : s.visibility === 'public' ? 'success' : 'warning'}
                      />
                    </td>
                    <td className="px-4 py-3">
                      {openRep > 0 ? (
                        <StatusText label={`${openRep} open`} tone="danger" />
                      ) : (
                        <span className="text-xs text-neutral-400 font-mono">0</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => setPreview(s)}
                          title="Preview Short"
                          className="p-1.5 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-800"
                        >
                          <Play className="w-4 h-4" />
                        </button>
                        {canEdit && (
                          <>
                            <button
                              type="button"
                              onClick={() => toggleRemove(s)}
                              title={s.softDeleted ? 'Restore Short' : 'Remove Short'}
                              className="p-1.5 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-800 text-amber-600"
                            >
                              <ArchiveRestore className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => suspendShortsPrivilege(s.ownerUid, s.channelName)}
                              title="Suspend creator Shorts access"
                              className="p-1.5 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-950/40 text-rose-600"
                            >
                              <ShieldOff className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <PaginationBar page={page} pageSize={pageSize} total={shorts.length} onPageChange={setPage} />

      <AdminModal
        open={Boolean(preview)}
        title={preview?.title || 'Short Preview'}
        maxWidthClass="max-w-sm"
        onClose={() => setPreview(null)}
      >
        {preview && (
          <div className="space-y-3">
            <div className="aspect-[9/16] max-h-[60vh] mx-auto rounded-lg overflow-hidden bg-black">
              <video src={preview.videoUrl} controls className="w-full h-full object-contain" />
            </div>
            {preview.publishOrigin && (
              <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/50 p-3 text-xs space-y-1">
                <div className="font-mono">IP: {preview.publishOrigin.ip} ({preview.publishOrigin.ipType})</div>
                <div>Location: {preview.publishOrigin.locationLabel}</div>
                <div>Device: {preview.publishOrigin.deviceType} · {preview.publishOrigin.os} · {preview.publishOrigin.browser}</div>
                {preview.publishOrigin.isp && <div>ISP: {preview.publishOrigin.isp}</div>}
              </div>
            )}
          </div>
        )}
      </AdminModal>
    </div>
  );
};
