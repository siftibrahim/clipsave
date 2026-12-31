import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { deleteDoc, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { BadgeCheck, CheckCircle2, DollarSign, Eye, FileText, Loader2, Pencil, Search, ShieldOff, Trash2, XCircle } from 'lucide-react';
import { db } from '../../lib/firebase';
import { cleanPublicHandle } from '../../lib/format';
import {
  adminApi,
  exportToCsv,
  fetchAdminChannelApplications,
  fetchChannelApplicationDocBlobUrl,
  reviewChannelApplication,
  type ChannelApplicationItem,
} from '../../lib/adminApi';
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

  const [applications, setApplications] = useState<ChannelApplicationItem[]>([]);
  const [appsLoading, setAppsLoading] = useState(false);
  const [appFilter, setAppFilter] = useState<'pending' | 'all' | 'approved' | 'rejected'>('pending');
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [reviewBusyUid, setReviewBusyUid] = useState<string | null>(null);
  const [docPreview, setDocPreview] = useState<{ title: string; url: string } | null>(null);
  const [docPreviewLoading, setDocPreviewLoading] = useState(false);

  const canVerify = can('channels', 'edit');
  const canEdit = can('channels', 'edit');
  const canDelete = can('channels', 'delete');

  const loadApplications = useCallback(async () => {
    setAppsLoading(true);
    try {
      const res = await fetchAdminChannelApplications(adminToken);
      setApplications(res.applications || []);
    } catch {
      // non-blocking
    } finally {
      setAppsLoading(false);
    }
  }, [adminToken]);

  useEffect(() => {
    void loadApplications();
  }, [loadApplications]);

  useEffect(() => {
    return () => {
      if (docPreview?.url) URL.revokeObjectURL(docPreview.url);
    };
  }, [docPreview]);

  const filteredApplications = useMemo(() => {
    if (appFilter === 'all') return applications;
    return applications.filter((a) => a.status === appFilter);
  }, [applications, appFilter]);

  const pendingAppsCount = useMemo(
    () => applications.filter((a) => a.status === 'pending').length,
    [applications]
  );

  const openDocPreview = async (app: ChannelApplicationItem, side: 'front' | 'back') => {
    setDocPreviewLoading(true);
    try {
      if (docPreview?.url) URL.revokeObjectURL(docPreview.url);
      const url = await fetchChannelApplicationDocBlobUrl(app.uid, side, adminToken);
      const sideLabel = side === 'front' ? (lang === 'bn' ? 'সামনের দিক' : 'Front') : (lang === 'bn' ? 'পেছনের দিক' : 'Back');
      setDocPreview({
        title: `${app.legalName} · ${app.docType.toUpperCase()} (${sideLabel})`,
        url,
      });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load document', 'error');
    } finally {
      setDocPreviewLoading(false);
    }
  };

  const closeDocPreview = () => {
    if (docPreview?.url) URL.revokeObjectURL(docPreview.url);
    setDocPreview(null);
  };

  const handleReviewApp = async (app: ChannelApplicationItem, status: 'approved' | 'rejected') => {
    if (!canVerify) return;
    setReviewBusyUid(app.uid);
    try {
      const note = (reviewNotes[app.uid] || '').trim();
      await reviewChannelApplication(app.uid, status, note, adminToken);
      notify(
        status === 'approved'
          ? lang === 'bn' ? 'চ্যানেল আবেদন অনুমোদিত হয়েছে' : 'Channel application approved'
          : lang === 'bn' ? 'চ্যানেল আবেদন বাতিল করা হয়েছে' : 'Channel application rejected',
        'success'
      );
      await loadApplications();
      onRefresh();
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Review failed', 'error');
    } finally {
      setReviewBusyUid(null);
    }
  };

  const docTypeLabel = (dt: ChannelApplicationItem['docType']) => {
    if (dt === 'passport') return lang === 'bn' ? 'পাসপোর্ট' : 'Passport';
    if (dt === 'driving_license') return lang === 'bn' ? 'ড্রাইভিং লাইসেন্স' : 'Driving License';
    return lang === 'bn' ? 'জাতীয় পরিচয়পত্র (NID)' : 'NID';
  };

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
    const next = !Boolean(c[key]);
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
      let fsSynced = false;
      let fsErrMsg = '';
      if (isFirebaseAdmin) {
        try {
          await updateDoc(doc(db, 'channels', c.uid), {
            [key]: next,
            ...(key === 'monetized' ? { monetizationStatus: next ? 'approved' : 'suspended' } : {}),
            updatedAt: serverTimestamp(),
          });
          fsSynced = true;
        } catch (fsErr) {
          fsErrMsg = fsErr instanceof Error ? fsErr.message : 'Firestore sync failed';
        }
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
      if (key === 'verified' && !isFirebaseAdmin) {
        notify(
          lang === 'bn'
            ? 'সার্ভারে আপডেট হয়েছে। লাইভ সাপোর্ট চ্যাট চালু করতে Google Admin (siftibrahim@gmail.com) দিয়ে সাইন ইন করে আবার Verify দিন।'
            : 'Updated in server directory. Sign in with Google Admin (siftibrahim@gmail.com) and click Verify again to sync Firebase for Live Support.',
          'info'
        );
      } else if (key === 'verified' && fsErrMsg) {
        notify(
          lang === 'bn'
            ? `সার্ভারে আপডেট হয়েছে, কিন্তু Firestore সিঙ্ক হয়নি: ${fsErrMsg}`
            : `Updated in directory, but Firestore sync failed: ${fsErrMsg}`,
          'error'
        );
      } else {
        notify(
          key === 'verified'
            ? next
              ? lang === 'bn' ? `চ্যানেল ভেরিফায়েড (ব্লু ব্যাজ + লাইভ সাপোর্ট চালু)${fsSynced ? ' ✓' : ''}!` : `Channel verified (Blue Badge + Live Support enabled)${fsSynced ? ' ✓' : ''}.`
              : lang === 'bn' ? 'চ্যানেল ভেরিফিকেশন সরানো হয়েছে।' : 'Channel verification removed.'
            : `Channel ${key} updated`,
          'success'
        );
      }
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
        title={lang === 'bn' ? 'চ্যানেল তালিকা (সম্পূর্ণ ভেরিফায়েড)' : 'Channels (Verified)'}
        description={
          lang === 'bn'
            ? `${formatInt(channels.length)} টি সম্পূর্ণ ভেরিফায়েড চ্যানেল · ভেরিফিকেশন, সাসপেনশন, মনিটাইজেশন ও আবেদন যাচাই।`
            : `${formatInt(channels.length)} fully verified channels · Verification, suspension, monetization, and creator restrictions.`
        }
        actions={
          <button
            type="button"
            onClick={() =>
              exportToCsv(
                'twingbox-channels.csv',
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

      {(applications.length > 0 || appsLoading) && (
        <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] overflow-hidden">
          <div className="px-4 py-3 border-b border-neutral-200 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-rose-600" />
              <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                {lang === 'bn' ? 'চ্যানেল আবেদন (ডকুমেন্ট ভেরিফিকেশন)' : 'Channel Applications'}
              </h3>
              {pendingAppsCount > 0 && (
                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                  {pendingAppsCount} {lang === 'bn' ? 'পেন্ডিং' : 'Pending'}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <select
                value={appFilter}
                onChange={(e) => setAppFilter(e.target.value as typeof appFilter)}
                className="px-2.5 py-1 text-xs rounded-lg border border-neutral-200 dark:border-neutral-700 bg-transparent"
              >
                <option value="pending">{lang === 'bn' ? 'পেন্ডিং' : 'Pending'}</option>
                <option value="all">{lang === 'bn' ? 'সব আবেদন' : 'All'}</option>
                <option value="approved">{lang === 'bn' ? 'অনুমোদিত' : 'Approved'}</option>
                <option value="rejected">{lang === 'bn' ? 'বাতিল' : 'Rejected'}</option>
              </select>
              <button
                type="button"
                onClick={() => void loadApplications()}
                className="px-2.5 py-1 text-xs rounded-lg border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                {lang === 'bn' ? 'রিফ্রেশ' : 'Refresh'}
              </button>
            </div>
          </div>

          {appsLoading && applications.length === 0 ? (
            <div className="p-6 text-center text-xs text-neutral-500">Loading applications…</div>
          ) : filteredApplications.length === 0 ? (
            <div className="p-5 text-center text-xs text-neutral-500">
              {lang === 'bn' ? 'এই ক্যাটাগরিতে কোনো আবেদন নেই।' : 'No applications in this filter.'}
            </div>
          ) : (
            <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
              {filteredApplications.map((app) => (
                <div key={app.uid} className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-sm text-neutral-900 dark:text-neutral-100">
                        {app.channelName}
                      </span>
                      {cleanPublicHandle(app.channelHandle, app.uid) && (
                        <span className="text-xs font-mono text-neutral-500">@{cleanPublicHandle(app.channelHandle, app.uid)}</span>
                      )}
                      <StatusText
                        label={
                          app.status === 'approved'
                            ? lang === 'bn' ? 'অনুমোদিত' : 'Approved'
                            : app.status === 'rejected'
                              ? lang === 'bn' ? 'বাতিল' : 'Rejected'
                              : lang === 'bn' ? 'পেন্ডিং' : 'Pending'
                        }
                        tone={app.status === 'approved' ? 'success' : app.status === 'rejected' ? 'danger' : 'warning'}
                      />
                    </div>
                    <div className="text-xs text-neutral-600 dark:text-neutral-400">
                      {lang === 'bn' ? 'আইনি নাম' : 'Legal Name'}: <strong className="text-neutral-800 dark:text-neutral-200">{app.legalName}</strong> · {docTypeLabel(app.docType)}: <span className="font-mono">{app.docNumber}</span>
                    </div>
                    <div className="text-[11px] font-mono text-neutral-500">
                      {app.emailMasked} · {app.maskedPhone}
                    </div>
                    {app.reviewNote && (
                      <div className="text-xs text-amber-700 dark:text-amber-300">
                        {lang === 'bn' ? 'নোট' : 'Note'}: {app.reviewNote}
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={docPreviewLoading}
                        onClick={() => void openDocPreview(app, 'front')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer disabled:opacity-50"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>{lang === 'bn' ? 'সামনের ছবি' : 'Front Doc'}</span>
                      </button>
                      {app.docBackFile && (
                        <button
                          type="button"
                          disabled={docPreviewLoading}
                          onClick={() => void openDocPreview(app, 'back')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer disabled:opacity-50"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>{lang === 'bn' ? 'পেছনের ছবি' : 'Back Doc'}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {canVerify && app.status !== 'approved' && (
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                      <input
                        type="text"
                        value={reviewNotes[app.uid] || ''}
                        onChange={(e) => setReviewNotes((prev) => ({ ...prev, [app.uid]: e.target.value }))}
                        placeholder={lang === 'bn' ? 'রিভিউ নোট / বাতিলের কারণ (ঐচ্ছিক)' : 'Review note (optional)'}
                        className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent text-xs sm:w-56"
                      />
                      <button
                        type="button"
                        disabled={reviewBusyUid === app.uid}
                        onClick={() => void handleReviewApp(app, 'approved')}
                        className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {reviewBusyUid === app.uid ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                        <span>{lang === 'bn' ? 'অনুমোদন' : 'Approve'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={reviewBusyUid === app.uid}
                        onClick={() => void handleReviewApp(app, 'rejected')}
                        className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>{lang === 'bn' ? 'বাতিল' : 'Reject'}</span>
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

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
                        {cleanPublicHandle(c.handle, c.uid) ? `@${cleanPublicHandle(c.handle, c.uid)}` : '—'}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs font-mono tabular-nums text-neutral-600 dark:text-neutral-400">
                      {formatInt(c.subscribersCount)} subs · {count} videos
                    </td>
                    <td className="px-4 py-3">
                      <StatusText
                        label={
                          c.verified
                            ? 'Verified Badge'
                            : c.ownerVerified
                              ? 'Owner Only (No Badge)'
                              : 'Pending Verification'
                        }
                        tone={c.verified ? 'info' : c.ownerVerified ? 'neutral' : 'warning'}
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
                              title={c.verified ? 'Remove verified badge' : 'Grant verified badge & Live Support'}
                              className={`p-1.5 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-800 ${c.verified ? 'text-sky-600' : 'text-neutral-400'}`}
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
                label={
                  inspect.verified
                    ? 'Verified Badge'
                    : inspect.ownerVerified
                      ? 'Owner Only (No Badge)'
                      : 'Pending Verification'
                }
                tone={inspect.verified ? 'info' : inspect.ownerVerified ? 'neutral' : 'warning'}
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

      <AdminModal
        open={Boolean(docPreview)}
        title={docPreview?.title || 'Document Preview'}
        maxWidthClass="max-w-2xl"
        onClose={closeDocPreview}
      >
        {docPreview && (
          <div className="flex items-center justify-center bg-neutral-100 dark:bg-neutral-900 rounded-xl p-2">
            <img
              src={docPreview.url}
              alt={docPreview.title}
              className="max-h-[70vh] w-auto rounded-lg object-contain"
            />
          </div>
        )}
      </AdminModal>
    </div>
  );
};
