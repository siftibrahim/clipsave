import React, { useMemo, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { MessageSquare, ShieldOff, Square, Trash2 } from 'lucide-react';
import { db } from '../../lib/firebase';
import { tsToMs } from '../../context/AppContext';
import type { LiveChatMessage, LiveStream } from '../../types/media';
import {
  type AdminCommonProps,
  AdminModal,
  EmptyState,
  formatDateTime,
  formatInt,
  logClientAudit,
  SectionHeader,
  StatusText,
} from './adminUi';

interface Props extends AdminCommonProps {
  streams: LiveStream[];
  onRefresh: () => void;
}

export const AdminLiveView: React.FC<Props> = ({
  lang,
  adminToken,
  isFirebaseAdmin,
  actorUid,
  actorLabel,
  actorRole,
  can,
  notify,
  streams,
  onRefresh,
  onAuditLogged,
}) => {
  const [filter, setFilter] = useState<'all' | 'live' | 'scheduled' | 'ended'>('all');
  const [chatStream, setChatStream] = useState<LiveStream | null>(null);
  const [messages, setMessages] = useState<LiveChatMessage[]>([]);
  const [loadingChat, setLoadingChat] = useState(false);

  const canManage = can('liveStreams', 'edit') && isFirebaseAdmin;

  const filtered = useMemo(
    () => streams.filter((s) => (filter === 'all' ? true : s.status === filter)),
    [streams, filter]
  );

  const stopStream = async (s: LiveStream) => {
    if (!canManage) return;
    try {
      await updateDoc(doc(db, 'liveStreams', s.streamId), {
        status: 'ended',
        updatedAt: serverTimestamp(),
      });
      await logClientAudit({
        adminToken,
        isFirebaseAdmin,
        actorUid,
        actorRole,
        actorLabel,
        action: 'live.stop',
        targetType: 'liveStream',
        targetId: s.streamId,
        previousValue: s.status,
        newValue: 'ended',
      });
      notify(`Stopped live stream "${s.title}"`, 'success');
      onRefresh();
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to stop stream', 'error');
    }
  };

  const suspendLiveAccess = async (ownerUid: string, channelName: string) => {
    if (!canManage) return;
    try {
      await updateDoc(doc(db, 'users', ownerUid), {
        liveDisabled: true,
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'channels', ownerUid), {
        liveDisabled: true,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
      await logClientAudit({
        adminToken,
        isFirebaseAdmin,
        actorUid,
        actorRole,
        actorLabel,
        action: 'user.suspend_live',
        targetType: 'user',
        targetId: ownerUid,
        newValue: channelName,
      });
      notify(`Live access suspended for ${channelName}`, 'success');
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed', 'error');
    }
  };

  const openChat = async (s: LiveStream) => {
    setChatStream(s);
    setLoadingChat(true);
    try {
      const snap = await getDocs(
        query(collection(db, 'liveStreams', s.streamId, 'chat'), orderBy('createdAt', 'desc'), limit(50))
      );
      setMessages(
        snap.docs.map((d) => {
          const x = d.data() as Record<string, unknown>;
          return {
            msgId: String(x.msgId || d.id),
            streamId: s.streamId,
            authorUid: String(x.authorUid || ''),
            authorName: String(x.authorName || 'Viewer'),
            text: String(x.text || ''),
            createdAtMs: tsToMs(x.createdAt),
          };
        })
      );
    } catch {
      setMessages([]);
    } finally {
      setLoadingChat(false);
    }
  };

  const deleteChatMsg = async (streamId: string, msgId: string) => {
    if (!canManage) return;
    try {
      await deleteDoc(doc(db, 'liveStreams', streamId, 'chat', msgId));
      setMessages((prev) => prev.filter((m) => m.msgId !== msgId));
      await logClientAudit({
        adminToken,
        isFirebaseAdmin,
        actorUid,
        actorRole,
        actorLabel,
        action: 'live_chat.delete',
        targetType: 'liveChat',
        targetId: `${streamId}/${msgId}`,
      });
      notify('Chat message deleted', 'success');
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete failed', 'error');
    }
  };

  return (
    <div className="space-y-4">
      <SectionHeader
        title={lang === 'bn' ? 'লাইভ স্ট্রিম কন্ট্রোল' : 'Live Stream Control'}
        description="Monitor live broadcasts, inspect viewers, stop violating streams, suspend live access, and moderate live chat."
        actions={
          <div className="inline-flex rounded-lg border border-neutral-200 dark:border-neutral-800 p-0.5">
            {(['all', 'live', 'scheduled', 'ended'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={`px-2.5 py-1 text-xs rounded-md capitalize ${
                  filter === f
                    ? 'bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900'
                    : 'text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100'
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        }
      />

      {filtered.length === 0 ? (
        <EmptyState title="No live streams found" />
      ) : (
        <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="border-b border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500">
              <tr>
                <th className="px-4 py-3 font-medium">Stream</th>
                <th className="px-4 py-3 font-medium">Channel</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Viewers & Likes</th>
                <th className="px-4 py-3 font-medium">Created</th>
                <th className="px-4 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
              {filtered.map((s) => (
                <tr key={s.streamId} className="hover:bg-neutral-50 dark:hover:bg-neutral-900/50">
                  <td className="px-4 py-3 font-medium max-w-xs truncate">{s.title}</td>
                  <td className="px-4 py-3 text-xs text-neutral-600 dark:text-neutral-400">
                    {s.channelName}
                  </td>
                  <td className="px-4 py-3">
                    <StatusText
                      label={s.status}
                      tone={s.status === 'live' ? 'danger' : s.status === 'scheduled' ? 'info' : 'neutral'}
                    />
                  </td>
                  <td className="px-4 py-3 text-xs font-mono tabular-nums text-neutral-600 dark:text-neutral-400">
                    {formatInt(s.viewersCount)} watching · {formatInt(s.likesCount)} likes
                  </td>
                  <td className="px-4 py-3 text-xs font-mono text-neutral-500">
                    {formatDateTime(s.createdAtMs)}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => void openChat(s)}
                        title="Moderate live chat"
                        className="p-1.5 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-800"
                      >
                        <MessageSquare className="w-4 h-4" />
                      </button>
                      {canManage && s.status !== 'ended' && (
                        <button
                          type="button"
                          onClick={() => void stopStream(s)}
                          title="Force stop stream"
                          className="p-1.5 rounded-lg hover:bg-amber-100 dark:hover:bg-amber-950/40 text-amber-600"
                        >
                          <Square className="w-4 h-4" />
                        </button>
                      )}
                      {canManage && (
                        <button
                          type="button"
                          onClick={() => void suspendLiveAccess(s.ownerUid, s.channelName)}
                          title="Suspend live access"
                          className="p-1.5 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-950/40 text-rose-600"
                        >
                          <ShieldOff className="w-4 h-4" />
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

      <AdminModal
        open={Boolean(chatStream)}
        title={`Live Chat — ${chatStream?.title || ''}`}
        subtitle="Latest 50 messages"
        onClose={() => setChatStream(null)}
      >
        {loadingChat ? (
          <p className="text-sm text-neutral-500 py-8 text-center">Loading messages…</p>
        ) : messages.length === 0 ? (
          <EmptyState title="No chat messages recorded" />
        ) : (
          <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
            {messages.map((m) => (
              <div key={m.msgId} className="py-2.5 flex items-start justify-between gap-3 text-sm">
                <div className="min-w-0">
                  <div className="text-xs font-mono text-neutral-500">
                    {m.authorName} · {formatDateTime(m.createdAtMs)}
                  </div>
                  <p className="text-neutral-900 dark:text-neutral-100 break-words mt-0.5">{m.text}</p>
                </div>
                {canManage && chatStream && (
                  <button
                    type="button"
                    onClick={() => void deleteChatMsg(chatStream.streamId, m.msgId)}
                    className="p-1.5 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-950/40 text-rose-600 shrink-0"
                    title="Delete message"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </AdminModal>
    </div>
  );
};
