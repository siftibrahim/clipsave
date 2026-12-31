import React, { useMemo, useState } from 'react';
import { deleteDoc, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { BadgeCheck, Ban, CheckCircle2, Eye, Pencil, Search, ShieldOff, Trash2 } from 'lucide-react';
import { db } from '../../lib/firebase';
import { adminApi, exportToCsv } from '../../lib/adminApi';
import type { Channel, ReportItem, UserProfile, VideoRecord } from '../../types/media';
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
  ToggleSwitch,
} from './adminUi';

interface Props extends AdminCommonProps {
  users: UserProfile[];
  channels: Channel[];
  videos: VideoRecord[];
  reports: ReportItem[];
  maskedPhones: Record<string, { maskedPhone: string; verified: boolean }>;
  onRefresh: () => void;
}

export const AdminUsersView: React.FC<Props> = ({
  lang,
  adminToken,
  isFirebaseAdmin,
  actorUid,
  actorLabel,
  actorRole,
  can,
  notify,
  users,
  channels,
  videos,
  reports,
  maskedPhones,
  onRefresh,
  onAuditLogged,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'suspended' | 'banned'>('all');
  const [accountTypeFilter, setAccountTypeFilter] = useState<'all' | 'channel_owner' | 'user'>('all');
  const [page, setPage] = useState(1);
  const pageSize = 15;

  const [selected, setSelected] = useState<UserProfile | null>(null);
  const [editing, setEditing] = useState<UserProfile | null>(null);
  const [editName, setEditName] = useState('');
  const [editChannelName, setEditChannelName] = useState('');
  const [editChannelHandle, setEditChannelHandle] = useState('');
  const [editLang, setEditLang] = useState<'bn' | 'en'>('bn');
  const [editRole, setEditRole] = useState<'user' | 'admin'>('user');
  const [editEmailVerified, setEditEmailVerified] = useState(false);
  const [editPhoneVerified, setEditPhoneVerified] = useState(false);
  const [editOwnerVerified, setEditOwnerVerified] = useState(false);
  const [editCommentsOff, setEditCommentsOff] = useState(false);
  const [editShortsOff, setEditShortsOff] = useState(false);
  const [editLiveOff, setEditLiveOff] = useState(false);
  const [busy, setBusy] = useState(false);

  const [confirmAction, setConfirmAction] = useState<{
    kind: 'suspend' | 'ban' | 'delete';
    user: UserProfile;
  } | null>(null);

  const channelMap = useMemo(() => new Map(channels.map((c) => [c.uid, c])), [channels]);

  const ownerCount = useMemo(
    () => users.filter((u) => Boolean(u.isChannelOwner)).length,
    [users]
  );
  const regularCount = useMemo(
    () => Math.max(0, users.length - ownerCount),
    [users.length, ownerCount]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (statusFilter === 'active' && (u.suspended || u.banned)) return false;
      if (statusFilter === 'suspended' && !u.suspended) return false;
      if (statusFilter === 'banned' && !u.banned) return false;
      if (accountTypeFilter === 'channel_owner' && !u.isChannelOwner) return false;
      if (accountTypeFilter === 'user' && u.isChannelOwner) return false;
      if (!q) return true;
      const ch = channelMap.get(u.uid);
      const phone = u.fullPhone || maskedPhones[u.uid]?.maskedPhone || u.maskedPhone || '';
      const email = u.fullEmail || u.emailMasked || '';
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.uid.toLowerCase().includes(q) ||
        email.toLowerCase().includes(q) ||
        phone.toLowerCase().includes(q) ||
        (u.lastIp || '').toLowerCase().includes(q) ||
        (u.lastLocation || '').toLowerCase().includes(q) ||
        (ch?.handle || '').toLowerCase().includes(q) ||
        (ch?.name || '').toLowerCase().includes(q)
      );
    });
  }, [users, search, statusFilter, accountTypeFilter, channelMap, maskedPhones]);

  const paged = useMemo(
    () => filtered.slice((page - 1) * pageSize, page * pageSize),
    [filtered, page]
  );

  const canModerate = can('users', 'edit');
  const canEdit = can('users', 'edit');
  const canDelete = can('users', 'delete');

  const openEdit = (u: UserProfile) => {
    const ch = channelMap.get(u.uid);
    setEditing(u);
    setEditName(u.namePendingSync ? '' : u.displayName);
    setEditChannelName(ch?.namePendingSync ? '' : ch?.name || '');
    setEditChannelHandle(ch?.namePendingSync || ch?.handle === 'pending-sync' ? '' : ch?.handle || '');
    setEditLang(u.language === 'en' ? 'en' : 'bn');
    setEditRole(u.role === 'admin' ? 'admin' : 'user');
    setEditEmailVerified(Boolean(u.emailVerified));
    setEditPhoneVerified(Boolean(u.phoneVerified || maskedPhones[u.uid]?.verified));
    setEditOwnerVerified(Boolean(u.adminVerified || ch?.verified));
    setEditCommentsOff(Boolean(u.commentsDisabled));
    setEditShortsOff(Boolean(u.shortsDisabled));
    setEditLiveOff(Boolean(u.liveDisabled));
  };

  const handleSaveEdit = async () => {
    if (!editing || !canEdit) return;
    setBusy(true);
    try {
      const cleanName = editName.trim().slice(0, 80);
      const cleanChName = editChannelName.trim().slice(0, 80) || cleanName;
      const cleanChHandle = editChannelHandle
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_\-]/g, '')
        .slice(0, 40);

      await adminApi(`/api/admin/directory/users/${encodeURIComponent(editing.uid)}`, {
        method: 'PATCH',
        token: adminToken,
        body: {
          ...(cleanName ? { displayName: cleanName } : {}),
          ...(cleanChName ? { channelName: cleanChName } : {}),
          ...(cleanChHandle ? { channelHandle: cleanChHandle } : {}),
          language: editLang,
          role: editRole,
          emailVerified: editEmailVerified,
          phoneVerified: editPhoneVerified,
          adminVerified: editOwnerVerified,
          commentsDisabled: editCommentsOff,
          shortsDisabled: editShortsOff,
          liveDisabled: editLiveOff,
        },
      });

      if (isFirebaseAdmin) {
        await updateDoc(doc(db, 'users', editing.uid), {
          ...(cleanName ? { displayName: cleanName } : {}),
          language: editLang,
          role: editRole,
          commentsDisabled: editCommentsOff,
          shortsDisabled: editShortsOff,
          liveDisabled: editLiveOff,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
        await updateDoc(doc(db, 'channels', editing.uid), {
          ...(cleanChName ? { name: cleanChName } : {}),
          ...(cleanChHandle ? { handle: cleanChHandle } : {}),
          verified: editOwnerVerified,
          commentsDisabled: editCommentsOff,
          shortsDisabled: editShortsOff,
          liveDisabled: editLiveOff,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }

      await logClientAudit({
        adminToken,
        isFirebaseAdmin,
        actorUid,
        actorRole,
        actorLabel,
        action: 'user.edit',
        targetType: 'user',
        targetId: editing.uid,
        previousValue: editing.displayName,
        newValue: `${cleanName || editing.displayName} / Ch: ${cleanChName || 'unchanged'} (@${cleanChHandle || 'unchanged'})`,
      });
      notify(lang === 'bn' ? 'ব্যবহারকারী ও চ্যানেলের তথ্য আপডেট হয়েছে' : 'User & channel updated', 'success');
      setEditing(null);
      if (selected?.uid === editing.uid) setSelected(null);
      onRefresh();
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Update failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const toggleVerifyOwner = async (u: UserProfile) => {
    if (!canModerate) return;
    setBusy(true);
    try {
      const next = !Boolean(u.adminVerified || (u.isChannelOwner && u.source === 'server_directory'));
      await adminApi(`/api/admin/directory/users/${encodeURIComponent(u.uid)}`, {
        method: 'PATCH',
        token: adminToken,
        body: { adminVerified: next },
      });
      if (isFirebaseAdmin) {
        await updateDoc(doc(db, 'channels', u.uid), {
          verified: next,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
      notify(
        next
          ? (lang === 'bn' ? 'চ্যানেল মালিক ভেরিফাই করা হয়েছে' : 'Verified as Channel Owner')
          : (lang === 'bn' ? 'ভেরিফিকেশন বাতিল করা হয়েছে' : 'Channel owner verification removed'),
        'success'
      );
      onRefresh();
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Update failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const runConfirm = async (note: string) => {
    if (!confirmAction) return;
    const { kind, user } = confirmAction;
    setBusy(true);
    try {
      if (kind === 'suspend') {
        const next = !user.suspended;
        if (isFirebaseAdmin) {
          await updateDoc(doc(db, 'users', user.uid), {
            suspended: next,
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }
        await adminApi(`/api/admin/directory/users/${encodeURIComponent(user.uid)}`, {
          method: 'PATCH',
          token: adminToken,
          body: { suspended: next },
        });
        await logClientAudit({
          adminToken,
          isFirebaseAdmin,
          actorUid,
          actorRole,
          actorLabel,
          action: next ? 'user.suspend' : 'user.reactivate',
          targetType: 'user',
          targetId: user.uid,
          previousValue: String(Boolean(user.suspended)),
          newValue: `${next}${note ? ` (${note})` : ''}`,
        });
        notify(next ? 'Account suspended' : 'Account reactivated', 'success');
      } else if (kind === 'ban') {
        const next = !user.banned;
        if (isFirebaseAdmin) {
          await updateDoc(doc(db, 'users', user.uid), {
            banned: next,
            suspended: next ? true : user.suspended,
            banReason: next ? (note || 'Policy violation').slice(0, 200) : '',
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }
        await adminApi(`/api/admin/directory/users/${encodeURIComponent(user.uid)}`, {
          method: 'PATCH',
          token: adminToken,
          body: { banned: next, ...(next ? { suspended: true, banReason: (note || 'Policy violation').slice(0, 200) } : { banReason: '' }) },
        });
        await logClientAudit({
          adminToken,
          isFirebaseAdmin,
          actorUid,
          actorRole,
          actorLabel,
          action: next ? 'user.ban' : 'user.unban',
          targetType: 'user',
          targetId: user.uid,
          newValue: next ? note || 'Policy violation' : 'unbanned',
        });
        notify(next ? 'User permanently banned' : 'Ban removed', 'success');
      } else if (kind === 'delete') {
        await adminApi(`/api/admin/directory/users/${encodeURIComponent(user.uid)}`, {
          method: 'DELETE',
          token: adminToken,
        });
        if (isFirebaseAdmin) {
          await deleteDoc(doc(db, 'users', user.uid)).catch(() => {});
          await deleteDoc(doc(db, 'channels', user.uid)).catch(() => {});
        }
        await logClientAudit({
          adminToken,
          isFirebaseAdmin,
          actorUid,
          actorRole,
          actorLabel,
          action: 'user.delete',
          targetType: 'user',
          targetId: user.uid,
          previousValue: user.displayName,
          newValue: 'deleted',
        });
        notify(lang === 'bn' ? 'ব্যবহারকারীর অ্যাকাউন্ট মুছে ফেলা হয়েছে' : 'User account deleted', 'success');
        if (selected?.uid === user.uid) setSelected(null);
      }
      setConfirmAction(null);
      onRefresh();
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Action failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const selectedChannel = selected ? channelMap.get(selected.uid) : undefined;
  const selectedVideos = useMemo(
    () => (selected ? videos.filter((v) => v.ownerUid === selected.uid) : []),
    [selected, videos]
  );
  const selectedReports = useMemo(
    () =>
      selected
        ? reports.filter(
            (r) =>
              r.reporterUid === selected.uid ||
              r.targetId === selected.uid ||
              selectedVideos.some((v) => v.videoId === r.targetId)
          )
        : [],
    [selected, reports, selectedVideos]
  );

  return (
    <div className="space-y-4">
      <SectionHeader
        title={lang === 'bn' ? 'ভিউয়ার তালিকা (অভেরিফায়েড)' : 'Viewers (Unverified)'}
        description={
          lang === 'bn'
            ? `${formatInt(users.length)} জন ভিউয়ার (যাদের সম্পূর্ণ ভেরিফিকেশন সম্পন্ন হয়নি — ভেরিফাই হলে অটোমেটিক চ্যানেল লিস্টে চলে যাবে)`
            : `${formatInt(users.length)} unverified viewers · Fully verified accounts automatically move to Channels.`
        }
        actions={
          <button
            type="button"
            onClick={() =>
              exportToCsv(
                'twingbox-users.csv',
                ['UID', 'Name', 'Account Type', 'Email', 'Phone', 'Last IP', 'Last Location', 'Email Verified', 'Phone Verified', 'Suspended', 'Banned', 'Videos'],
                filtered.map((u) => [
                  u.uid,
                  u.displayName,
                  u.isChannelOwner ? 'Channel Owner' : 'Regular User',
                  u.fullEmail || u.emailMasked || '',
                  u.fullPhone || maskedPhones[u.uid]?.maskedPhone || u.maskedPhone || '',
                  u.lastIp || '',
                  u.lastLocation || '',
                  Boolean(u.emailVerified),
                  Boolean(u.phoneVerified || maskedPhones[u.uid]?.verified),
                  Boolean(u.suspended),
                  Boolean(u.banned),
                  videos.filter((v) => v.ownerUid === u.uid).length,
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
            placeholder={lang === 'bn' ? 'নাম, UID, ইমেইল, ফোন বা @হ্যান্ডেল…' : 'Search by name, UID, email, phone, or @handle…'}
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] focus:outline-none focus:ring-2 focus:ring-neutral-400"
          />
        </div>
        <select
          value={accountTypeFilter}
          onChange={(e) => {
            setAccountTypeFilter(e.target.value as typeof accountTypeFilter);
            setPage(1);
          }}
          className="px-3 py-2 text-sm rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414]"
        >
          <option value="all">{lang === 'bn' ? 'সব ধরন' : 'All types'}</option>
          <option value="channel_owner">{lang === 'bn' ? 'চ্যানেল মালিক (ভেরিফাইড)' : 'Verified Channel Owners'}</option>
          <option value="user">{lang === 'bn' ? 'সাধারণ ইউজার' : 'Regular Users'}</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value as typeof statusFilter);
            setPage(1);
          }}
          className="px-3 py-2 text-sm rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414]"
        >
          <option value="all">{lang === 'bn' ? 'সব স্ট্যাটাস' : 'All statuses'}</option>
          <option value="active">{lang === 'bn' ? 'সক্রিয়' : 'Active'}</option>
          <option value="suspended">{lang === 'bn' ? 'সাসপেন্ডেড' : 'Suspended'}</option>
          <option value="banned">{lang === 'bn' ? 'ব্যানড' : 'Banned'}</option>
        </select>
      </div>

      {paged.length === 0 ? (
        <EmptyState title="No matching users" description="Adjust your search or status filter." />
      ) : (
        <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="border-b border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500 dark:text-neutral-400">
              <tr>
                <th className="px-4 py-3 font-medium">User</th>
                <th className="px-4 py-3 font-medium">Channel & Contact</th>
                <th className="px-4 py-3 font-medium">Account Type</th>
                <th className="px-4 py-3 font-medium">Verification</th>
                <th className="px-4 py-3 font-medium">Content</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
              {paged.map((u) => {
                const ch = channelMap.get(u.uid);
                const phone = maskedPhones[u.uid]?.maskedPhone || u.maskedPhone;
                const phoneOk = Boolean(u.phoneVerified || maskedPhones[u.uid]?.verified);
                const emailOk = Boolean(u.emailVerified);
                const vidCount = videos.filter((v) => v.ownerUid === u.uid).length;
                return (
                  <tr key={u.uid} className="hover:bg-neutral-50 dark:hover:bg-neutral-900/50">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        {u.photoURL ? (
                          <img
                            src={u.photoURL}
                            alt=""
                            className="w-8 h-8 rounded-full object-cover shrink-0 border border-neutral-200 dark:border-neutral-700"
                          />
                        ) : (
                          <div className="w-8 h-8 rounded-full bg-neutral-200 dark:bg-neutral-800 flex items-center justify-center text-xs font-semibold shrink-0">
                            {u.displayName.slice(0, 1).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="font-medium text-neutral-900 dark:text-neutral-100 truncate">
                            {u.namePendingSync
                              ? (lang === 'bn' ? 'নাম সিঙ্ক হয়নি (এডিট করুন)' : 'Name pending sync')
                              : u.displayName}
                          </div>
                          <div className="text-xs text-neutral-500 font-mono truncate">
                            {u.uid.slice(0, 14)}…
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-neutral-600 dark:text-neutral-400">
                      <div className="truncate">
                        {ch
                          ? ch.namePendingSync || ch.handle === 'pending-sync'
                            ? (lang === 'bn' ? 'চ্যানেলের নাম সিঙ্ক বাকি' : 'Handle pending sync')
                            : `${ch.name} (@${ch.handle})`
                          : '—'}
                      </div>
                      <div className="font-mono text-neutral-600 dark:text-neutral-300 mt-0.5 truncate">
                        {u.fullPhone || phone || 'No phone'}
                      </div>
                      {(u.fullEmail || u.emailMasked) && (
                        <div className="font-mono text-neutral-500 dark:text-neutral-400 truncate">
                          {u.fullEmail || u.emailMasked}
                        </div>
                      )}
                      {(u.lastIp || ch?.lastIp) && (
                        <div className="font-mono text-[11px] text-sky-600 dark:text-sky-400 truncate mt-0.5">
                          IP: {u.lastIp || ch?.lastIp}
                          {(u.lastLocation || ch?.lastLocation) ? ` · ${u.lastLocation || ch?.lastLocation}` : ''}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <StatusText
                        label={u.role === 'admin' ? 'Admin' : u.isChannelOwner ? 'Channel Owner' : 'User'}
                        tone={u.role === 'admin' || u.isChannelOwner ? 'info' : 'neutral'}
                      />
                    </td>
                    <td className="px-4 py-3 text-xs font-mono whitespace-nowrap">
                      <div className={emailOk ? 'text-emerald-600 dark:text-emerald-400' : 'text-neutral-400'}>
                        Email {emailOk ? '✓' : '✗'}
                      </div>
                      <div className={phoneOk ? 'text-emerald-600 dark:text-emerald-400' : 'text-neutral-400'}>
                        Phone {phoneOk ? '✓' : '✗'}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs font-mono tabular-nums text-neutral-600 dark:text-neutral-400">
                      {vidCount} videos · {formatInt(ch?.subscribersCount || 0)} subs
                    </td>
                    <td className="px-4 py-3">
                      {u.banned ? (
                        <StatusText label="Banned" tone="danger" />
                      ) : u.suspended ? (
                        <StatusText label="Suspended" tone="warning" />
                      ) : (
                        <StatusText label="Active" tone="success" />
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => setSelected(u)}
                          title="Inspect profile"
                          className="p-1.5 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-800"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        {canModerate && (
                          <>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void toggleVerifyOwner(u)}
                              title={u.isChannelOwner ? 'Revoke Channel Owner verification' : 'Verify as Channel Owner'}
                              className={`p-1.5 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-800 ${u.isChannelOwner ? 'text-sky-600' : 'text-neutral-500'}`}
                            >
                              <BadgeCheck className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmAction({ kind: 'suspend', user: u })}
                              title={u.suspended ? 'Reactivate' : 'Suspend'}
                              className="p-1.5 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-800 text-amber-600"
                            >
                              {u.suspended ? <CheckCircle2 className="w-4 h-4" /> : <ShieldOff className="w-4 h-4" />}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmAction({ kind: 'ban', user: u })}
                              title={u.banned ? 'Remove ban' : 'Permanent ban'}
                              className="p-1.5 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-800 text-rose-600"
                            >
                              <Ban className="w-4 h-4" />
                            </button>
                          </>
                        )}
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => openEdit(u)}
                            title="Edit user"
                            className="p-1.5 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-800"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => setConfirmAction({ kind: 'delete', user: u })}
                            title="Delete user profile"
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

      {/* Profile Drawer Modal */}
      <AdminModal
        open={Boolean(selected)}
        title={
          selected
            ? selected.namePendingSync || selected.displayName === 'Name Pending Sync'
              ? lang === 'bn'
                ? 'নাম সিঙ্ক হয়নি (এডিট করুন)'
                : 'Name Pending Sync'
              : selected.displayName
            : 'User Profile'
        }
        subtitle={selected ? `UID: ${selected.uid}` : undefined}
        onClose={() => setSelected(null)}
      >
        {selected && (
          <div className="space-y-5 text-sm">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-3">
                <div className="text-xs text-neutral-500">Account Type</div>
                <div className="mt-1 font-medium">
                  {selected.isChannelOwner ? 'Channel Owner' : 'Regular User'}
                </div>
              </div>
              <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-3">
                <div className="text-xs text-neutral-500">Status</div>
                <div className="mt-1 font-medium">
                  {selected.banned ? 'Banned' : selected.suspended ? 'Suspended' : 'Active'}
                </div>
              </div>
              <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-3 col-span-2 sm:col-span-2">
                <div className="text-xs text-neutral-500">Phone / Email</div>
                <div className="mt-1 font-mono text-xs break-all">
                  <div>{selected.fullPhone || maskedPhones[selected.uid]?.maskedPhone || selected.maskedPhone || 'No phone'}</div>
                  {(selected.fullEmail || selected.emailMasked) && (
                    <div className="text-neutral-500 mt-0.5">{selected.fullEmail || selected.emailMasked}</div>
                  )}
                </div>
                {(selected.lastIp || selected.lastLocation) && (
                  <div className="mt-1.5 font-mono text-[11px] text-sky-600 dark:text-sky-400 break-all">
                    IP: {selected.lastIp || '—'}{selected.lastLocation ? ` · ${selected.lastLocation}` : ''}
                    {selected.lastDevice ? ` · ${selected.lastDevice}` : ''}
                  </div>
                )}
              </div>
              <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-3">
                <div className="text-xs text-neutral-500">Videos / Joined</div>
                <div className="mt-1 font-mono text-xs">
                  {selectedVideos.length} · {formatDateTime(selected.createdAtMs)}
                </div>
              </div>
            </div>

            {selected.banReason && (
              <div className="rounded-lg border border-rose-200 dark:border-rose-900/50 bg-rose-50/50 dark:bg-rose-950/20 p-3 text-xs text-rose-700 dark:text-rose-300">
                Ban reason: {selected.banReason}
              </div>
            )}

            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wide text-neutral-500 mb-2">
                Restrictions & Privileges
              </h4>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-mono">
                <span>Comments: {selected.commentsDisabled ? 'Disabled' : 'Allowed'}</span>
                <span>Shorts: {selected.shortsDisabled ? 'Disabled' : 'Allowed'}</span>
                <span>Live: {selected.liveDisabled ? 'Disabled' : 'Allowed'}</span>
              </div>
            </div>

            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wide text-neutral-500 mb-2">
                Channel
              </h4>
              {selectedChannel ? (
                <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-3 flex items-center justify-between">
                  <div>
                    <div className="font-medium">
                      {selectedChannel.namePendingSync || selectedChannel.name === 'Name Pending Sync'
                        ? lang === 'bn'
                          ? 'চ্যানেলের নাম সিঙ্ক হয়নি (এডিট করুন)'
                          : 'Name Pending Sync'
                        : selectedChannel.name}
                    </div>
                    <div className="text-xs text-neutral-500 font-mono">
                      {selectedChannel.namePendingSync || selectedChannel.handle === 'pending-sync'
                        ? lang === 'bn'
                          ? 'হ্যান্ডেল সিঙ্ক বাকি'
                          : 'Handle pending sync'
                        : `@${selectedChannel.handle}`}{' '}
                      · {formatInt(selectedChannel.subscribersCount)} subscribers
                    </div>
                  </div>
                  <StatusText
                    label={selectedChannel.verified ? 'Verified' : 'Standard'}
                    tone={selectedChannel.verified ? 'info' : 'neutral'}
                  />
                </div>
              ) : (
                <p className="text-xs text-neutral-500">No channel record found.</p>
              )}
            </div>

            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wide text-neutral-500 mb-2">
                Uploaded Content ({selectedVideos.length})
              </h4>
              {selectedVideos.length === 0 ? (
                <p className="text-xs text-neutral-500">No uploaded videos.</p>
              ) : (
                <div className="divide-y divide-neutral-200 dark:divide-neutral-800 border border-neutral-200 dark:border-neutral-800 rounded-lg max-h-56 overflow-y-auto">
                  {selectedVideos.map((v) => (
                    <div key={v.videoId} className="px-3 py-2 space-y-0.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-medium">{v.title}</span>
                        <span className="font-mono text-neutral-500 shrink-0">
                          {formatInt(v.views)} views · {v.visibility}
                        </span>
                      </div>
                      {v.publishOrigin && (
                        <div className="font-mono text-[11px] text-sky-600 dark:text-sky-400 break-all">
                          IP: {v.publishOrigin.ip}
                          {v.publishOrigin.locationLabel ? ` · ${v.publishOrigin.locationLabel}` : ''}
                          {v.publishOrigin.deviceType ? ` · ${v.publishOrigin.deviceType}` : ''}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wide text-neutral-500 mb-2">
                Related Reports ({selectedReports.length})
              </h4>
              {selectedReports.length === 0 ? (
                <p className="text-xs text-neutral-500">No reports associated with this account.</p>
              ) : (
                <div className="divide-y divide-neutral-200 dark:divide-neutral-800 border border-neutral-200 dark:border-neutral-800 rounded-lg max-h-36 overflow-y-auto">
                  {selectedReports.map((r) => (
                    <div key={r.reportId} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                      <span className="truncate">{r.reason}</span>
                      <StatusText label={r.status} tone={r.status === 'open' ? 'warning' : 'neutral'} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </AdminModal>

      {/* Edit User Modal */}
      <AdminModal
        open={Boolean(editing)}
        title={lang === 'bn' ? 'ব্যবহারকারী, চ্যানেল ও ক্ষমতা এডিট করুন' : 'Edit User, Channel & Privileges'}
        subtitle={editing?.uid}
        maxWidthClass="max-w-lg"
        onClose={() => setEditing(null)}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                {lang === 'bn' ? 'ব্যবহারকারীর নাম' : 'Display Name'}
              </label>
              <input
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                placeholder={lang === 'bn' ? 'আসল নাম লিখুন' : 'Enter real display name'}
                className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                {lang === 'bn' ? 'চ্যানেলের আসল নাম' : 'Real Channel Name'}
              </label>
              <input
                type="text"
                value={editChannelName}
                onChange={(e) => setEditChannelName(e.target.value)}
                placeholder={lang === 'bn' ? 'চ্যানেলের নাম লিখুন' : 'Enter real channel name'}
                className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                {lang === 'bn' ? 'চ্যানেল হ্যান্ডেল (@)' : 'Channel Handle'}
              </label>
              <input
                type="text"
                value={editChannelHandle}
                onChange={(e) => setEditChannelHandle(e.target.value)}
                placeholder="channel-handle"
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                {lang === 'bn' ? 'ভাষা' : 'Language'}
              </label>
              <select
                value={editLang}
                onChange={(e) => setEditLang(e.target.value as 'bn' | 'en')}
                className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#141414]"
              >
                <option value="bn">Bangla (BN)</option>
                <option value="en">English (EN)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                {lang === 'bn' ? 'রোল' : 'Role'}
              </label>
              <select
                value={editRole}
                onChange={(e) => setEditRole(e.target.value as 'user' | 'admin')}
                className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#141414]"
              >
                <option value="user">User / Owner</option>
                <option value="admin">Admin</option>
              </select>
            </div>
          </div>
          <div className="divide-y divide-neutral-200 dark:divide-neutral-800 border-t border-b border-neutral-200 dark:border-neutral-800">
            <ToggleSwitch
              label={lang === 'bn' ? 'ইমেইল ভেরিফাইড' : 'Email verified'}
              checked={editEmailVerified}
              onChange={setEditEmailVerified}
            />
            <ToggleSwitch
              label={lang === 'bn' ? 'মোবাইল ভেরিফাইড' : 'Phone verified'}
              checked={editPhoneVerified}
              onChange={setEditPhoneVerified}
            />
            <ToggleSwitch
              label={lang === 'bn' ? 'ভেরিফাইড চ্যানেল মালিক' : 'Verified Channel Owner'}
              checked={editOwnerVerified}
              onChange={setEditOwnerVerified}
            />
            <ToggleSwitch
              label="Disable commenting"
              checked={editCommentsOff}
              onChange={setEditCommentsOff}
              danger
            />
            <ToggleSwitch
              label="Disable Shorts upload"
              checked={editShortsOff}
              onChange={setEditShortsOff}
              danger
            />
            <ToggleSwitch
              label="Disable Live streaming"
              checked={editLiveOff}
              onChange={setEditLiveOff}
              danger
            />
          </div>
          <div className="flex justify-end gap-2">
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
              Save Changes
            </button>
          </div>
        </div>
      </AdminModal>

      <ConfirmDialog
        open={Boolean(confirmAction)}
        busy={busy}
        danger={confirmAction?.kind === 'delete' || (confirmAction?.kind === 'ban' && !confirmAction.user.banned)}
        title={
          confirmAction?.kind === 'delete'
            ? 'Delete User Profile'
            : confirmAction?.kind === 'ban'
            ? confirmAction.user.banned
              ? 'Remove Permanent Ban'
              : 'Permanently Ban User'
            : confirmAction?.user.suspended
            ? 'Reactivate Account'
            : 'Suspend Account'
        }
        description={
          confirmAction?.kind === 'delete'
            ? `Permanently delete Firestore profile record for "${confirmAction.user.displayName}".`
            : confirmAction?.kind === 'ban'
            ? confirmAction.user.banned
              ? `Lift permanent ban on "${confirmAction.user.displayName}".`
              : `Ban "${confirmAction.user.displayName}" from using the platform.`
            : confirmAction?.user.suspended
            ? `Restore account access for "${confirmAction.user.displayName}".`
            : `Suspend "${confirmAction?.user.displayName}". They can be reactivated later.`
        }
        noteLabel={confirmAction?.kind === 'ban' && !confirmAction.user.banned ? 'Ban reason' : confirmAction?.kind === 'suspend' ? 'Reason (optional)' : undefined}
        notePlaceholder="e.g. Repeated spam violations"
        requireText={confirmAction?.kind === 'delete' ? 'DELETE' : undefined}
        confirmLabel={
          confirmAction?.kind === 'delete'
            ? 'Delete'
            : confirmAction?.kind === 'ban'
            ? confirmAction.user.banned
              ? 'Unban'
              : 'Ban User'
            : confirmAction?.user.suspended
            ? 'Reactivate'
            : 'Suspend'
        }
        onCancel={() => setConfirmAction(null)}
        onConfirm={runConfirm}
      />
    </div>
  );
};
