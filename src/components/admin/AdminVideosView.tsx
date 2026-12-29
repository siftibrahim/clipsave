import React, { useMemo, useState } from 'react';
import { deleteDoc, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { ArchiveRestore, Eye, Globe, MapPin, Pencil, Play, Search, Smartphone, Trash2, EyeOff } from 'lucide-react';
import { db } from '../../lib/firebase';
import { formatBytes, formatDuration } from '../../lib/format';
import { deleteStoredFile } from '../../lib/storage';
import { adminApi, exportToCsv } from '../../lib/adminApi';
import type { ReportItem, VideoCategory, VideoRecord, VideoVisibility } from '../../types/media';
import {
  type AdminCommonProps,
  AdminModal,
  ConfirmDialog,
  EmptyState,
  formatDateTime,
  formatInt,
  logClientAudit,
  PaginationBar,
  SectionHeader,
  StatusText,
} from './adminUi';

const CATEGORIES: VideoCategory[] = [
  'entertainment',
  'music',
  'education',
  'tutorials',
  'gaming',
  'vlog',
  'technology',
  'sports',
  'news',
  'movies',
];

interface Props extends AdminCommonProps {
  videos: VideoRecord[];
  reports: ReportItem[];
  onRefresh: () => void;
}

export const AdminVideosView: React.FC<Props> = ({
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
  const [visFilter, setVisFilter] = useState<'all' | 'public' | 'unlisted' | 'private' | 'removed'>('all');
  const [catFilter, setCatFilter] = useState<string>('all');
  const [page, setPage] = useState(1);
  const pageSize = 15;

  const [preview, setPreview] = useState<VideoRecord | null>(null);
  const [editing, setEditing] = useState<VideoRecord | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editCat, setEditCat] = useState<VideoCategory>('entertainment');
  const [editVis, setEditVis] = useState<VideoVisibility>('public');
  const [editNote, setEditNote] = useState('');
  const [busy, setBusy] = useState(false);

  const [permDelete, setPermDelete] = useState<VideoRecord | null>(null);
  const [originTarget, setOriginTarget] = useState<VideoRecord | null>(null);

  const canEdit = can('videos', 'edit');
  const canDelete = can('videos', 'delete');

  const reportCountMap = useMemo(() => {
    const m = new Map<string, number>();
    reports.forEach((r) => {
      if (r.targetType === 'video' && r.status === 'open') {
        m.set(r.targetId, (m.get(r.targetId) || 0) + 1);
      }
    });
    return m;
  }, [reports]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return videos.filter((v) => {
      if (v.isShort) return false;
      if (visFilter === 'removed' && !v.softDeleted) return false;
      if (visFilter !== 'all' && visFilter !== 'removed') {
        if (v.softDeleted || v.visibility !== visFilter) return false;
      }
      if (catFilter !== 'all' && v.category !== catFilter) return false;
      if (!q) return true;
      return (
        v.title.toLowerCase().includes(q) ||
        v.channelName.toLowerCase().includes(q) ||
        v.videoId.toLowerCase().includes(q)
      );
    });
  }, [videos, search, visFilter, catFilter]);

  const paged = useMemo(
    () => filtered.slice((page - 1) * pageSize, page * pageSize),
    [filtered, page]
  );

  const openEdit = (v: VideoRecord) => {
    setEditing(v);
    setEditTitle(v.title);
    setEditDesc(v.description || '');
    setEditCat(v.category);
    setEditVis(v.visibility);
    setEditNote(v.moderationNote || '');
  };

  const handleSaveEdit = async () => {
    if (!editing || !canEdit) return;
    setBusy(true);
    try {
      await adminApi(`/api/admin/directory/videos/${encodeURIComponent(editing.videoId)}`, {
        method: 'PATCH',
        token: adminToken,
        body: {
          title: editTitle.trim().slice(0, 140) || editing.title,
          description: editDesc.trim().slice(0, 2000),
          category: editCat,
          visibility: editVis,
          moderationNote: editNote.trim().slice(0, 300),
        },
      });
      if (isFirebaseAdmin) {
        await updateDoc(doc(db, 'videos', editing.videoId), {
          title: editTitle.trim().slice(0, 140) || editing.title,
          description: editDesc.trim().slice(0, 2000),
          category: editCat,
          visibility: editVis,
          moderationNote: editNote.trim().slice(0, 300),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
      await logClientAudit({
        adminToken,
        isFirebaseAdmin,
        actorUid,
        actorRole,
        actorLabel,
        action: 'video.edit',
        targetType: 'video',
        targetId: editing.videoId,
        previousValue: `${editing.title} (${editing.visibility})`,
        newValue: `${editTitle.trim()} (${editVis})`,
      });
      notify('Video updated', 'success');
      setEditing(null);
      onRefresh();
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Save failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const toggleSoftDelete = async (v: VideoRecord) => {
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
        action: next ? 'video.soft_delete' : 'video.restore',
        targetType: 'video',
        targetId: v.videoId,
        previousValue: String(Boolean(v.softDeleted)),
        newValue: String(next),
      });
      notify(next ? 'Video moved to removed/private' : 'Video restored & published', 'success');
      onRefresh();
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Action failed', 'error');
    }
  };

  const togglePublish = async (v: VideoRecord) => {
    if (!canEdit) return;
    const next: VideoVisibility = v.visibility === 'public' ? 'private' : 'public';
    try {
      await adminApi(`/api/admin/directory/videos/${encodeURIComponent(v.videoId)}`, {
        method: 'PATCH',
        token: adminToken,
        body: { visibility: next },
      });
      if (isFirebaseAdmin) {
        await updateDoc(doc(db, 'videos', v.videoId), {
          visibility: next,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
      await logClientAudit({
        adminToken,
        isFirebaseAdmin,
        actorUid,
        actorRole,
        actorLabel,
        action: next === 'public' ? 'video.publish' : 'video.unpublish',
        targetType: 'video',
        targetId: v.videoId,
        newValue: next,
      });
      notify(next === 'public' ? 'Video published' : 'Video unpublished', 'success');
      onRefresh();
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Action failed', 'error');
    }
  };

  const handlePermanentDelete = async () => {
    if (!permDelete || !canDelete) return;
    setBusy(true);
    try {
      await adminApi(`/api/admin/directory/videos/${encodeURIComponent(permDelete.videoId)}`, {
        method: 'DELETE',
        token: adminToken,
      });
      if (isFirebaseAdmin) {
        await deleteDoc(doc(db, 'videos', permDelete.videoId)).catch(() => {});
      }
      if (permDelete.videoFileId) await deleteStoredFile('video', permDelete.videoFileId).catch(() => {});
      if (permDelete.thumbnailFileId) await deleteStoredFile('thumbnail', permDelete.thumbnailFileId).catch(() => {});
      if (permDelete.subtitleFileId) await deleteStoredFile('subtitle', permDelete.subtitleFileId).catch(() => {});
      await logClientAudit({
        adminToken,
        isFirebaseAdmin,
        actorUid,
        actorRole,
        actorLabel,
        action: 'video.permanent_delete',
        targetType: 'video',
        targetId: permDelete.videoId,
        previousValue: permDelete.title,
        newValue: 'permanently_deleted',
      });
      notify('Video permanently deleted', 'success');
      setPermDelete(null);
      onRefresh();
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <SectionHeader
        title={lang === 'bn' ? 'ভিডিও ব্যবস্থাপনা' : 'Video Management'}
        description="Preview, edit, publish/unpublish, soft-delete, restore, or permanently remove videos."
        actions={
          <button
            type="button"
            onClick={() =>
              exportToCsv(
                'twingbox-videos.csv',
                ['VideoID', 'Title', 'Channel', 'Category', 'Visibility', 'Views', 'Likes', 'SizeBytes', 'PublishIP', 'PublishLocation', 'PublishDevice'],
                filtered.map((v) => [
                  v.videoId,
                  v.title,
                  v.channelName,
                  v.category,
                  v.softDeleted ? 'removed' : v.visibility,
                  v.views,
                  v.likesCount,
                  v.fileSizeBytes,
                  v.publishOrigin?.ip || '',
                  v.publishOrigin?.locationLabel || '',
                  v.publishOrigin ? `${v.publishOrigin.deviceType} · ${v.publishOrigin.os} · ${v.publishOrigin.browser}` : '',
                ])
              )
            }
            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800"
          >
            Export CSV
          </button>
        }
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
            placeholder="Search by title, channel, or video ID…"
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414]"
          />
        </div>
        <select
          value={visFilter}
          onChange={(e) => {
            setVisFilter(e.target.value as typeof visFilter);
            setPage(1);
          }}
          className="px-3 py-2 text-sm rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414]"
        >
          <option value="all">All statuses</option>
          <option value="public">Public</option>
          <option value="unlisted">Unlisted</option>
          <option value="private">Private</option>
          <option value="removed">Soft-deleted</option>
        </select>
        <select
          value={catFilter}
          onChange={(e) => {
            setCatFilter(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 text-sm rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] capitalize"
        >
          <option value="all">All categories</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c} className="capitalize">
              {c}
            </option>
          ))}
        </select>
      </div>

      {paged.length === 0 ? (
        <EmptyState title="No videos match your filter" />
      ) : (
        <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="border-b border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500">
              <tr>
                <th className="px-4 py-3 font-medium">Video</th>
                <th className="px-4 py-3 font-medium">Category</th>
                <th className="px-4 py-3 font-medium">Stats</th>
                <th className="px-4 py-3 font-medium">{lang === 'bn' ? 'পাবলিশ তথ্য (IP/লোকেশন)' : 'Publish Origin'}</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Reports</th>
                <th className="px-4 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
              {paged.map((v) => {
                const openRep = reportCountMap.get(v.videoId) || 0;
                return (
                  <tr key={v.videoId} className="hover:bg-neutral-50 dark:hover:bg-neutral-900/50">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3 min-w-[220px] max-w-sm">
                        <div className="w-16 h-10 rounded-md bg-neutral-200 dark:bg-neutral-800 overflow-hidden shrink-0">
                          {v.thumbnailUrl ? (
                            <img src={v.thumbnailUrl} alt="" className="w-full h-full object-cover" />
                          ) : null}
                        </div>
                        <div className="min-w-0">
                          <div className="font-medium truncate text-neutral-900 dark:text-neutral-100">
                            {v.title}
                          </div>
                          <div className="text-xs text-neutral-500 truncate font-mono">
                            {v.channelName} · {formatDuration(v.durationSec)} · {formatBytes(v.fileSizeBytes)}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs capitalize text-neutral-600 dark:text-neutral-400">
                      {v.category}
                    </td>
                    <td className="px-4 py-3 text-xs font-mono tabular-nums text-neutral-600 dark:text-neutral-400">
                      {formatInt(v.views)} views · {formatInt(v.likesCount)} likes
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {v.publishOrigin ? (
                        <button
                          type="button"
                          onClick={() => setOriginTarget(v)}
                          className="text-left group space-y-0.5 hover:opacity-80 cursor-pointer"
                          title={lang === 'bn' ? 'সম্পূর্ণ IP, ডিভাইস ও লোকেশন দেখুন' : 'Inspect full IP, device & location'}
                        >
                          <div className="font-mono text-neutral-900 dark:text-neutral-100 flex items-center gap-1">
                            <Globe className="w-3 h-3 text-sky-500 shrink-0" />
                            <span>{v.publishOrigin.ip}</span>
                          </div>
                          <div className="text-[11px] text-neutral-500 truncate max-w-[180px] flex items-center gap-1">
                            <MapPin className="w-3 h-3 text-rose-500 shrink-0" />
                            <span className="truncate">{v.publishOrigin.locationLabel}</span>
                          </div>
                          <div className="text-[11px] text-neutral-400 truncate max-w-[180px] flex items-center gap-1">
                            <Smartphone className="w-3 h-3 shrink-0" />
                            <span className="truncate">{v.publishOrigin.deviceType} · {v.publishOrigin.os}</span>
                          </div>
                        </button>
                      ) : (
                        <span className="text-[11px] text-neutral-400">
                          {lang === 'bn' ? 'রেকর্ড নেই' : 'Not recorded'}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {v.softDeleted ? (
                        <StatusText label="Removed" tone="danger" />
                      ) : v.visibility === 'public' ? (
                        <StatusText label="Public" tone="success" />
                      ) : (
                        <StatusText label={v.visibility} tone="warning" />
                      )}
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
                          onClick={() => setOriginTarget(v)}
                          title={lang === 'bn' ? 'IP, ডিভাইস ও লোকেশন' : 'Publish Origin (IP, Device & Location)'}
                          className="p-1.5 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-800 text-sky-600"
                        >
                          <MapPin className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreview(v)}
                          title="Preview video"
                          className="p-1.5 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-800"
                        >
                          <Play className="w-4 h-4" />
                        </button>
                        {canEdit && (
                          <>
                            <button
                              type="button"
                              onClick={() => togglePublish(v)}
                              title={v.visibility === 'public' ? 'Unpublish' : 'Publish'}
                              className="p-1.5 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-800"
                            >
                              {v.visibility === 'public' ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                            </button>
                            <button
                              type="button"
                              onClick={() => openEdit(v)}
                              title="Edit video"
                              className="p-1.5 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-800"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleSoftDelete(v)}
                              title={v.softDeleted ? 'Restore video' : 'Soft-delete video'}
                              className="p-1.5 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-800 text-amber-600"
                            >
                              <ArchiveRestore className="w-4 h-4" />
                            </button>
                          </>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => setPermDelete(v)}
                            title="Permanent delete"
                            className="p-1.5 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-950/40 text-rose-600"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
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

      <PaginationBar page={page} pageSize={pageSize} total={filtered.length} onPageChange={setPage} />

      <AdminModal
        open={Boolean(preview)}
        title={preview?.title || 'Preview'}
        subtitle={preview ? `${preview.channelName} · ${formatDateTime(preview.createdAtMs)}` : undefined}
        onClose={() => setPreview(null)}
      >
        {preview && (
          <div className="space-y-4">
            <div className="aspect-video w-full rounded-lg overflow-hidden bg-black">
              <video
                src={preview.videoUrl}
                poster={preview.thumbnailUrl || undefined}
                controls
                className="w-full h-full"
              />
            </div>
            <div className="text-xs font-mono text-neutral-500 flex flex-wrap gap-x-4 gap-y-1">
              <span>Views: {formatInt(preview.views)}</span>
              <span>Likes: {formatInt(preview.likesCount)}</span>
              <span>Comments: {formatInt(preview.commentsCount)}</span>
              <span>Size: {formatBytes(preview.fileSizeBytes)}</span>
              <span>ID: {preview.videoId}</span>
            </div>
            <p className="text-sm text-neutral-600 dark:text-neutral-400 whitespace-pre-wrap">
              {preview.description || 'No description.'}
            </p>
            {preview.publishOrigin && (
              <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/50 p-3 text-xs space-y-1">
                <div className="font-semibold text-neutral-800 dark:text-neutral-200 flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-rose-500" />
                  <span>{lang === 'bn' ? 'পাবলিশের তথ্য (শুধু সুপার অ্যাডমিন)' : 'Publish Origin (Super Admin Only)'}</span>
                </div>
                <div className="font-mono text-neutral-600 dark:text-neutral-300">
                  IP: {preview.publishOrigin.ip} ({preview.publishOrigin.ipType})
                </div>
                <div className="text-neutral-600 dark:text-neutral-300">
                  Location: {preview.publishOrigin.locationLabel}
                  {preview.publishOrigin.isp ? ` · ISP: ${preview.publishOrigin.isp}` : ''}
                </div>
                <div className="text-neutral-600 dark:text-neutral-300">
                  Device: {preview.publishOrigin.deviceType} · {preview.publishOrigin.os} · {preview.publishOrigin.browser}
                </div>
              </div>
            )}
          </div>
        )}
      </AdminModal>

      <AdminModal
        open={Boolean(originTarget)}
        title={lang === 'bn' ? 'পাবলিশের সম্পূর্ণ তথ্য (IP, ডিভাইস ও লোকেশন)' : 'Publish Origin Details'}
        subtitle={originTarget ? `${originTarget.title} · ${originTarget.channelName}` : undefined}
        maxWidthClass="max-w-xl"
        onClose={() => setOriginTarget(null)}
      >
        {originTarget && (
          <div className="space-y-4 text-sm">
            {!originTarget.publishOrigin ? (
              <p className="text-xs text-neutral-500">
                {lang === 'bn'
                  ? 'এই ভিডিওটি আপলোড/পাবলিশ করার সময় IP ও লোকেশন ট্র্যাকিং চালু ছিল না। নতুন করে পাবলিশ বা ভিজিবিলিটি পরিবর্তন করলে এখান থেকে দেখা যাবে।'
                  : 'No origin record was captured for this video yet. New uploads or publish status changes are logged automatically.'}
              </p>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-3 space-y-1">
                    <div className="text-neutral-500 font-medium">{lang === 'bn' ? 'IP অ্যাড্রেস' : 'IP Address'}</div>
                    <div className="font-mono text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                      {originTarget.publishOrigin.ip}
                    </div>
                    <div className="text-neutral-500 capitalize">
                      Type: {originTarget.publishOrigin.ipType} · Source: {originTarget.publishOrigin.source}
                    </div>
                  </div>
                  <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-3 space-y-1">
                    <div className="text-neutral-500 font-medium">{lang === 'bn' ? 'লোকেশন (অবস্থান)' : 'Location'}</div>
                    <div className="font-semibold text-neutral-900 dark:text-neutral-100">
                      {originTarget.publishOrigin.locationLabel}
                    </div>
                    <div className="text-neutral-500">
                      {[
                        originTarget.publishOrigin.postal ? `Postal: ${originTarget.publishOrigin.postal}` : '',
                        originTarget.publishOrigin.timezone || originTarget.publishOrigin.clientTimezone || '',
                      ]
                        .filter(Boolean)
                        .join(' · ') || '—'}
                    </div>
                  </div>
                  <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-3 space-y-1">
                    <div className="text-neutral-500 font-medium">{lang === 'bn' ? 'ডিভাইস ও ব্রাউজার' : 'Device & Browser'}</div>
                    <div className="font-semibold text-neutral-900 dark:text-neutral-100">
                      {originTarget.publishOrigin.deviceType} · {originTarget.publishOrigin.os}
                    </div>
                    <div className="text-neutral-500">
                      {originTarget.publishOrigin.browser}
                      {originTarget.publishOrigin.clientLanguage ? ` · ${originTarget.publishOrigin.clientLanguage}` : ''}
                    </div>
                  </div>
                  <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-3 space-y-1">
                    <div className="text-neutral-500 font-medium">{lang === 'bn' ? 'ISP / নেটওয়ার্ক ও সময়' : 'Network & Timestamp'}</div>
                    <div className="font-semibold text-neutral-900 dark:text-neutral-100 truncate">
                      {originTarget.publishOrigin.isp || '—'}
                    </div>
                    <div className="text-neutral-500 font-mono">
                      {formatDateTime(Date.parse(originTarget.publishOrigin.recordedAt) || 0)}
                    </div>
                  </div>
                </div>

                {(originTarget.publishOrigin.latitude !== null && originTarget.publishOrigin.longitude !== null) && (
                  <div className="text-xs font-mono text-neutral-500">
                    Coordinates: {originTarget.publishOrigin.latitude.toFixed(4)}, {originTarget.publishOrigin.longitude.toFixed(4)}
                  </div>
                )}

                <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-3 text-xs space-y-1">
                  <div className="text-neutral-500 font-medium">User-Agent</div>
                  <div className="font-mono break-all text-neutral-700 dark:text-neutral-300">
                    {originTarget.publishOrigin.userAgent}
                  </div>
                </div>

                {Array.isArray(originTarget.publishHistory) && originTarget.publishHistory.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
                      {lang === 'bn' ? `পাবলিশ হিস্ট্রি (${originTarget.publishHistory.length})` : `Publish History (${originTarget.publishHistory.length})`}
                    </h4>
                    <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                      {originTarget.publishHistory.map((h, idx) => (
                        <div
                          key={`${h.recordedAt}-${idx}`}
                          className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-2.5 text-xs space-y-0.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold capitalize text-neutral-900 dark:text-neutral-100">
                              {h.action.replace(/_/g, ' ')}
                            </span>
                            <span className="font-mono text-neutral-500">
                              {formatDateTime(Date.parse(h.recordedAt) || 0)}
                            </span>
                          </div>
                          <div className="font-mono text-neutral-600 dark:text-neutral-300">
                            {h.ip} · {h.locationLabel}
                          </div>
                          <div className="text-neutral-500">
                            {h.deviceType} · {h.os} · {h.browser}
                            {h.isp ? ` · ${h.isp}` : ''}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </AdminModal>

      <AdminModal
        open={Boolean(editing)}
        title="Edit Video Metadata"
        subtitle={editing?.videoId}
        maxWidthClass="max-w-lg"
        onClose={() => setEditing(null)}
      >
        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-neutral-500 mb-1">Title</label>
            <input
              type="text"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-neutral-500 mb-1">Description</label>
            <textarea
              rows={3}
              value={editDesc}
              onChange={(e) => setEditDesc(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-neutral-500 mb-1">Category</label>
              <select
                value={editCat}
                onChange={(e) => setEditCat(e.target.value as VideoCategory)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#141414] capitalize"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-500 mb-1">Visibility</label>
              <select
                value={editVis}
                onChange={(e) => setEditVis(e.target.value as VideoVisibility)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#141414]"
              >
                <option value="public">Public</option>
                <option value="unlisted">Unlisted</option>
                <option value="private">Private</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-neutral-500 mb-1">Moderation Note</label>
            <input
              type="text"
              value={editNote}
              onChange={(e) => setEditNote(e.target.value)}
              placeholder="Internal note or copyright strike memo"
              className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleSaveEdit}
              className="px-3.5 py-2 text-sm font-medium rounded-lg bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 disabled:opacity-50"
            >
              Save Video
            </button>
          </div>
        </div>
      </AdminModal>

      <ConfirmDialog
        open={Boolean(permDelete)}
        danger
        busy={busy}
        title="Permanently Delete Video"
        description={`This deletes "${permDelete?.title}" from Firestore and removes stored media files.`}
        requireText="DELETE"
        confirmLabel="Delete Forever"
        onCancel={() => setPermDelete(null)}
        onConfirm={() => void handlePermanentDelete()}
      />
    </div>
  );
};
