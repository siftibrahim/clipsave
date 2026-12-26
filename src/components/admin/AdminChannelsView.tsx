import React, { useMemo, useState } from 'react';
import { deleteDoc, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { BadgeCheck, DollarSign, Eye, Pencil, Search, ShieldOff, Trash2 } from 'lucide-react';
import { db } from '../../lib/firebase';
import { adminApi, exportToCsv } from '../../lib/adminApi';
import type { Channel, VideoRecord } from '../../types/media';
import {
  type AdminCommonProps,
  AdminModal,
  ConfirmDialog,
  EmptyState,
  formatInt,
  logClientAudit,
  PaginationBar,
  SectionHeader,
  StatusText,
  ToggleSwitch,
} from './adminUi';

interface Props extends AdminCommonProps {
  channels: Channel[];
  videos: VideoRecord[];
  onRefresh: () => void;
}

export const AdminChannelsView: React.FC<Props> = ({
  lang,
  adminToken,
  isFirebaseAdmin,
  actorUid,
  actorLabel,
  actorRole,
  can,
  notify,
  channels,
  videos,
  onRefresh,
  onAuditLogged,
}) => {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'verified' | 'pending' | 'monetized' | 'suspended'>('all');
  const [page, setPage] = useState(1);
  const pageSize = 15;

  const [inspect, setInspect] = useState<Channel | null>(null);
  const [editing, setEditing] = useState<Channel | null>(null);
  const [editName, setEditName] = useState('');
  const [editHandle, setEditHandle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editMonetized, setEditMonetized] = useState(false);
  const [editShortsOff, setEditShortsOff] = useState(false);
  const [editLiveOff, setEditLiveOff] = useState(false);
  const [editCommentsOff, setEditCommentsOff] = useState(false);
  const [editNote, setEditNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<Channel | null>(null);

  const canVerify = can('channels', 'edit');
  const canEdit = can('channels', 'edit');
  const canDelete = can('channels', 'delete');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return channels.filter((c) => {
      const isVerifiedOwner = Boolean(c.ownerVerified || c.verified);
      if (filter === 'verified' && !isVerifiedOwner) return false;
      if (filter === 'pending' && isVerifiedOwner) return false;
      if (filter === 'monetized' && !c.monetized) return false;
      if (filter === 'suspended' && !c.suspended) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.handle.toLowerCase().includes(q) ||
        c.uid.toLowerCase().includes(q)
      );
    });
  }, [channels, search, filter]);

  const paged = useMemo(
    () => filtered.slice((page - 1) * pageSize, page * pageSize),
    [filtered, page]
  );

  const openEdit = (c: Channel) => {
    setEditing(c);
    setEditName(c.name);
    setEditHandle(c.handle);
    setEditDesc(c.description || '');
    setEditMonetized(Boolean(c.monetized));
    setEditShortsOff(Boolean(c.shortsDisabled));
    setEditLiveOff(Boolean(c.liveDisabled));
    setEditCommentsOff(Boolean(c.commentsDisabled));
    setEditNote(c.restrictionsNote || '');
  };

  const toggleFlag = async (c: Channel, key: 'verified' | 'suspended' | 'monetized') => {
    if (!canVerify) return;
    const next = key === 'verified' ? !Boolean(c.ownerVerified || c.verified) : !c[key];
    try {
      await adminApi(`/api/admin/directory/channels/${encodeURIComponent(c.uid)}`, {
        method: 'PATCH',
        token: adminToken,
        body:
          key === 'verified'
            ? { verified: next }
            : key === 'monetized'
              ? { monetized: next, monetizationStatus: next ? 'approved' : 'suspended' }
              : { suspended: next },
      });
      if (isFirebaseAdmin) {
        await updateDoc(doc(db, 'channels', c.uid), {
          [key]: next,
          ...(key === 'monetized' ? { monetizationStatus: next ? 'approved' : 'suspended' } : {}),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
      await logClientAudit({
        adminToken,
        isFirebaseAdmin,
        actorUid,
        actorRole,
        actorLabel,
        action: `channel.${key}`,
        targetType: 'channel',
        targetId: c.uid,
        previousValue: String(Boolean(c[key])),
        newValue: String(next),
      });
      notify(`Channel ${key} updated`, 'success');
      onRefresh();
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Update failed', 'error');
    }
  };

  const handleSaveEdit = async () => {
    if (!editing || !canEdit) return;
    setBusy(true);
    try {
      const cleanName = editName.trim().slice(0, 80) || editing.name;
      const cleanHandle = editHandle.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40) || editing.handle;
      await adminApi(`/api/admin/directory/channels/${encodeURIComponent(editing.uid)}`, {
        method: 'PATCH',
        token: adminToken,
        body: {
          name: cleanName,
          handle: cleanHandle,
          description: editDesc.trim().slice(0, 500),
          monetized: editMonetized,
          monetizationStatus: editMonetized ? 'approved' : editing.monetizationStatus || 'none',
          shortsDisabled: editShortsOff,
          liveDisabled: editLiveOff,
          commentsDisabled: editCommentsOff,
          restrictionsNote: editNote.trim().slice(0, 200),
        },
      });
      if (isFirebaseAdmin) {
        await updateDoc(doc(db, 'channels', editing.uid), {
          name: cleanName,
          handle: cleanHandle,
          description: editDesc.trim().slice(0, 500),
          monetized: editMonetized,
          monetizationStatus: editMonetized ? 'approved' : editing.monetizationStatus || 'none',
          shortsDisabled: editShortsOff,
          liveDisabled: editLiveOff,
          commentsDisabled: editCommentsOff,
          restrictionsNote: editNote.trim().slice(0, 200),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
      await logClientAudit({
        adminToken,
        isFirebaseAdmin,
        actorUid,
        actorRole,
        actorLabel,
        action: 'channel.edit',
        targetType: 'channel',
        targetId: editing.uid,
        newValue: `${cleanName} (@${cleanHandle})`,
      });
      notify(lang === 'bn' ? 'চ্যানেল আপডেট হয়েছে' : 'Channel updated', 'success');
      setEditing(null);
      onRefresh();
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Save failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!deleting || !canDelete) return;
    setBusy(true);
    try {
      await adminApi(`/api/admin/directory/channels/${encodeURIComponent(deleting.uid)}`, {
        method: 'DELETE',
        token: adminToken,
      });
      if (isFirebaseAdmin) {
        await deleteDoc(doc(db, 'channels', deleting.uid)).catch(() => {});
      }
      await logClientAudit({
        adminToken,
        isFirebaseAdmin,
        actorUid,
        actorRole,
        actorLabel,
        action: 'channel.delete',
        targetType: 'channel',
        targetId: deleting.uid,
        previousValue: deleting.name,
        newValue: 'deleted',
      });
      notify(lang === 'bn' ? 'চ্যানেল মুছে ফেলা হয়েছে' : 'Channel deleted', 'success');
      setDeleting(null);
      onRefresh();
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const inspectVideos = useMemo(
    () => (inspect ? videos.filter((v) => v.ownerUid === inspect.uid) : []),
    [inspect, videos]
  );

  return (
    <div className="space-y-4">
      <SectionHeader
        title={lang === 'bn' ? 'চ্যানেল ব্যবস্থাপনা' : 'Channel Management'}
        description={`${formatInt(channels.length)} channels · Verification, suspension, monetization, and creator restrictions.`}
        actions={
          <button
            type="button"
            onClick={() =>
              exportToCsv(
                'clipsave-channels.csv',
                ['UID', 'Name', 'Handle', 'Subscribers', 'Videos', 'Verified', 'Monetized', 'Suspended'],
                filtered.map((c) => [
                  c.uid,
                  c.name,
                  c.handle,
                  c.subscribersCount,
                  c.videosCount,
                  Boolean(c.verified),
                  Boolean(c.monetized),
                  Boolean(c.suspended),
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
            placeholder="Search by channel name, @handle, or owner UID…"
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414]"
          />
        </div>
        <select
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value as typeof filter);
            setPage(1);
          }}
          className="px-3 py-2 text-sm rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414]"
        >
          <option value="all">{lang === 'bn' ? 'সব চ্যানেল' : 'All channels'}</option>
          <option value="verified">{lang === 'bn' ? 'ভেরিফাইড মালিক' : 'Verified Owner'}</option>
          <option value="pending">{lang === 'bn' ? 'ভেরিফিকেশন বাকি' : 'Pending Verification'}</option>
          <option value="monetized">{lang === 'bn' ? 'মনিটাইজড' : 'Monetized'}</option>
          <option value="suspended">{lang === 'bn' ? 'সাসপেন্ডেড' : 'Suspended'}</option>
        </select>
      </div>

      {paged.length === 0 ? (
        <EmptyState title="No channels found" />
      ) : (
        <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="border-b border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500">
              <tr>
                <th className="px-4 py-3 font-medium">Channel</th>
                <th className="px-4 py-3 font-medium">Audience</th>
                <th className="px-4 py-3 font-medium">Verification</th>
                <th className="px-4 py-3 font-medium">Monetization</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
              {paged.map((c) => {
                const count = videos.filter((v) => v.ownerUid === c.uid).length;
                return (
                  <tr key={c.uid} className="hover:bg-neutral-50 dark:hover:bg-neutral-900/50">
                    <td className="px-4 py-3">
                      <div className="font-medium text-neutral-900 dark:text-neutral-100">
                        {c.namePendingSync ? (lang === 'bn' ? 'নাম সিঙ্ক হয়নি (এডিট করুন)' : 'Name pending sync') : c.name}
                      </div>
                      <div className="text-xs text-neutral-500 font-mono">
                        {c.handle === 'pending-sync' ? '@pending-sync' : `@${c.handle}`}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs font-mono tabular-nums text-neutral-600 dark:text-neutral-400">
                      {formatInt(c.subscribersCount)} subs · {count} videos
                    </td>
                    <td className="px-4 py-3">
                      <StatusText
                        label={c.ownerVerified || c.verified ? 'Verified Owner' : 'Pending Verification'}
                        tone={c.ownerVerified || c.verified ? 'info' : 'warning'}
                      />
                      <div className="text-[11px] font-mono text-neutral-500 mt-0.5">
                        E:{c.emailVerified ? '✓' : '✗'} · P:{c.phoneVerified ? '✓' : '✗'}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <StatusText
                        label={c.monetized ? 'Enabled' : c.monetizationStatus || 'Off'}
                        tone={c.monetized ? 'success' : 'neutral'}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <StatusText
                        label={c.suspended ? 'Suspended' : 'Active'}
                        tone={c.suspended ? 'danger' : 'success'}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => setInspect(c)}
                          title="Inspect channel"
                          className="p-1.5 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-800"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        {canVerify && (
                          <>
                            <button
                              type="button"
                              onClick={() => toggleFlag(c, 'verified')}
                              title={c.ownerVerified || c.verified ? 'Remove verification' : 'Verify channel owner'}
                              className={`p-1.5 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-800 ${c.ownerVerified || c.verified ? 'text-sky-600' : ''}`}
                            >
                              <BadgeCheck className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleFlag(c, 'suspended')}
                              title={c.suspended ? 'Restore channel' : 'Suspend channel'}
                              className={`p-1.5 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-800 ${c.suspended ? 'text-rose-600' : 'text-amber-600'}`}
                            >
                              <ShieldOff className="w-4 h-4" />
                            </button>
                          </>
                        )}
                        {canEdit && (
                          <>
                            <button
                              type="button"
                              onClick={() => toggleFlag(c, 'monetized')}
                              title="Toggle monetization"
                              className={`p-1.5 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-800 ${c.monetized ? 'text-emerald-600' : ''}`}
                            >
                              <DollarSign className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openEdit(c)}
                              title="Edit channel"
                              className="p-1.5 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-800"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                          </>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => setDeleting(c)}
                            title="Delete channel"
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
        open={Boolean(inspect)}
        title={inspect?.name || 'Channel'}
        subtitle={inspect ? `@${inspect.handle} · ${formatInt(inspect.subscribersCount)} subscribers` : undefined}
        onClose={() => setInspect(null)}
      >
        {inspect && (
          <div className="space-y-4 text-sm">
            <div className="flex items-center gap-3 text-xs font-mono">
              <StatusText
                label={inspect.ownerVerified || inspect.verified ? 'Verified Owner' : 'Pending Verification'}
                tone={inspect.ownerVerified || inspect.verified ? 'info' : 'warning'}
              />
              <span className="text-neutral-500">Email: {inspect.emailVerified ? 'Verified' : 'Pending'}</span>
              <span className="text-neutral-500">Phone: {inspect.phoneVerified ? 'Verified' : 'Pending'}</span>
            </div>
            <p className="text-neutral-600 dark:text-neutral-400">
              {inspect.description || 'No channel description.'}
            </p>
            {inspect.restrictionsNote && (
              <div className="text-xs rounded-lg border border-amber-200 dark:border-amber-900/50 bg-amber-50/50 dark:bg-amber-950/20 p-3 text-amber-800 dark:text-amber-300">
                Restriction note: {inspect.restrictionsNote}
              </div>
            )}
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wide text-neutral-500 mb-2">
                Channel Videos ({inspectVideos.length})
              </h4>
              {inspectVideos.length === 0 ? (
                <p className="text-xs text-neutral-500">No videos uploaded yet.</p>
              ) : (
                <div className="divide-y divide-neutral-200 dark:divide-neutral-800 border border-neutral-200 dark:border-neutral-800 rounded-lg max-h-60 overflow-y-auto">
                  {inspectVideos.map((v) => (
                    <div key={v.videoId} className="px-3 py-2 flex items-center justify-between gap-3 text-xs">
                      <span className="truncate font-medium">{v.title}</span>
                      <span className="font-mono text-neutral-500 shrink-0">
                        {formatInt(v.views)} views · {v.isShort ? 'Short' : 'Video'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </AdminModal>

      <AdminModal
        open={Boolean(editing)}
        title="Edit Channel"
        subtitle={editing?.uid}
        maxWidthClass="max-w-lg"
        onClose={() => setEditing(null)}
      >
        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-neutral-500 mb-1">Channel Name</label>
            <input
              type="text"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-neutral-500 mb-1">Handle</label>
            <input
              type="text"
              value={editHandle}
              onChange={(e) => setEditHandle(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-neutral-500 mb-1">Description</label>
            <textarea
              rows={2}
              value={editDesc}
              onChange={(e) => setEditDesc(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
            />
          </div>
          <div className="divide-y divide-neutral-200 dark:divide-neutral-800 border-t border-b border-neutral-200 dark:border-neutral-800">
            <ToggleSwitch label="Monetization enabled" checked={editMonetized} onChange={setEditMonetized} />
            <ToggleSwitch label="Restrict Shorts" checked={editShortsOff} onChange={setEditShortsOff} danger />
            <ToggleSwitch label="Restrict Live" checked={editLiveOff} onChange={setEditLiveOff} danger />
            <ToggleSwitch label="Restrict Comments" checked={editCommentsOff} onChange={setEditCommentsOff} danger />
          </div>
          <div>
            <label className="block text-xs font-medium text-neutral-500 mb-1">Restriction Note</label>
            <input
              type="text"
              value={editNote}
              onChange={(e) => setEditNote(e.target.value)}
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
              Save Channel
            </button>
          </div>
        </div>
      </AdminModal>

      <ConfirmDialog
        open={Boolean(deleting)}
        danger
        busy={busy}
        title="Delete Channel"
        description={`Permanently delete channel "${deleting?.name}"? Type DELETE to confirm.`}
        requireText="DELETE"
        confirmLabel="Delete Channel"
        onCancel={() => setDeleting(null)}
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
};
