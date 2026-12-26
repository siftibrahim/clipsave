import React, { useState } from 'react';
import { addDoc, collection, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { Send } from 'lucide-react';
import { db } from '../../lib/firebase';
import type { AnnouncementRecord, Channel, UserProfile } from '../../types/media';
import {
  type AdminCommonProps,
  EmptyState,
  formatDateTime,
  logClientAudit,
  SectionHeader,
  StatusText,
} from './adminUi';

interface Props extends AdminCommonProps {
  users: UserProfile[];
  channels: Channel[];
  announcements: AnnouncementRecord[];
  onRefresh: () => void;
}

export const AdminNotificationsView: React.FC<Props> = ({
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
  announcements,
  onRefresh,
  onAuditLogged,
}) => {
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [audience, setAudience] = useState<'all' | 'creators' | 'selected'>('all');
  const [type, setType] = useState<AnnouncementRecord['type']>('system');
  const [selectedUidsText, setSelectedUidsText] = useState('');
  const [scheduledFor, setScheduledFor] = useState('');
  const [sending, setSending] = useState(false);

  const canSend = can('settings', 'edit') && isFirebaseAdmin;

  const handleBroadcast = async () => {
    if (!canSend || !title.trim() || !message.trim()) return;
    setSending(true);
    try {
      let targetUids: string[] = [];
      if (audience === 'all') {
        targetUids = users.map((u) => u.uid);
      } else if (audience === 'creators') {
        const creatorSet = new Set(channels.filter((c) => c.videosCount > 0).map((c) => c.uid));
        targetUids = Array.from(creatorSet);
      } else {
        targetUids = selectedUidsText
          .split(/[\s,;]+/)
          .map((s) => s.trim())
          .filter(Boolean);
      }
      targetUids = targetUids.slice(0, 100);

      let sentCount = 0;
      const notifBody = `${title.trim()}: ${message.trim()}`.slice(0, 140);
      if (!scheduledFor) {
        await Promise.all(
          targetUids.map(async (uid) => {
            const notifId = `ann-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
            try {
              await setDoc(doc(db, 'users', uid, 'notifications', notifId), {
                notifId,
                type: 'system',
                title: notifBody,
                link: '/',
                read: false,
                createdAt: serverTimestamp(),
              });
              sentCount += 1;
            } catch {
              // continue
            }
          })
        );
      }

      const ref = await addDoc(collection(db, 'announcements'), {
        title: title.trim().slice(0, 120),
        message: message.trim().slice(0, 1000),
        audience,
        type,
        scheduledFor: scheduledFor || '',
        sentCount,
        createdBy: actorLabel,
        createdAt: serverTimestamp(),
      });

      await logClientAudit({
        adminToken,
        isFirebaseAdmin,
        actorUid,
        actorRole,
        actorLabel,
        action: 'notification.broadcast',
        targetType: 'announcement',
        targetId: ref.id,
        newValue: `${audience} (${sentCount} delivered): ${title.trim()}`,
      });

      setTitle('');
      setMessage('');
      setSelectedUidsText('');
      setScheduledFor('');
      notify(
        scheduledFor ? 'Announcement scheduled' : `Sent to ${sentCount} users`,
        'success'
      );
      onRefresh();
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Broadcast failed', 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title={lang === 'bn' ? 'নোটিফিকেশন ও ঘোষণা' : 'Notification Management'}
        description="Broadcast alerts to all users, creators, or targeted user IDs, and review announcement history."
      />

      <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs text-neutral-500 mb-1">Audience</label>
            <select
              value={audience}
              onChange={(e) => setAudience(e.target.value as typeof audience)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#141414]"
            >
              <option value="all">All Users ({users.length})</option>
              <option value="creators">Active Creators</option>
              <option value="selected">Selected UIDs</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-neutral-500 mb-1">Type</label>
            <select
              value={type}
              onChange={(e) => setType(e.target.value as AnnouncementRecord['type'])}
              className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#141414]"
            >
              <option value="system">System Announcement</option>
              <option value="maintenance">Maintenance Alert</option>
              <option value="feature">Feature Update</option>
              <option value="warning">Policy Notice</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-neutral-500 mb-1">Schedule (optional)</label>
            <input
              type="datetime-local"
              value={scheduledFor}
              onChange={(e) => setScheduledFor(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
            />
          </div>
        </div>

        {audience === 'selected' && (
          <div>
            <label className="block text-xs text-neutral-500 mb-1">Target User IDs (comma-separated)</label>
            <input
              type="text"
              value={selectedUidsText}
              onChange={(e) => setSelectedUidsText(e.target.value)}
              placeholder="uid1, uid2, uid3"
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
            />
          </div>
        )}

        <div>
          <label className="block text-xs text-neutral-500 mb-1">Title</label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Scheduled maintenance tonight"
            className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
          />
        </div>
        <div>
          <label className="block text-xs text-neutral-500 mb-1">Message</label>
          <textarea
            rows={3}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Write the notification message…"
            className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
          />
        </div>
        <div className="flex justify-end">
          <button
            type="button"
            disabled={!canSend || sending || !title.trim() || !message.trim()}
            onClick={() => void handleBroadcast()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 disabled:opacity-40"
          >
            <Send className="w-4 h-4" />
            {sending ? 'Sending…' : scheduledFor ? 'Schedule' : 'Send Broadcast'}
          </button>
        </div>
      </div>

      <div className="space-y-3">
        <h3 className="text-sm font-semibold">Announcement History ({announcements.length})</h3>
        {announcements.length === 0 ? (
          <EmptyState title="No announcements sent yet" />
        ) : (
          <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] divide-y divide-neutral-200 dark:divide-neutral-800">
            {announcements.map((a) => (
              <div key={a.announcementId} className="p-4 flex items-start justify-between gap-4">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 text-xs">
                    <StatusText
                      label={a.type}
                      tone={a.type === 'warning' || a.type === 'maintenance' ? 'warning' : 'info'}
                    />
                    <span className="text-neutral-400">·</span>
                    <span className="font-mono text-neutral-500">
                      {a.audience} · {a.sentCount} delivered · {formatDateTime(a.createdAtMs)}
                    </span>
                  </div>
                  <div className="text-sm font-semibold">{a.title}</div>
                  <p className="text-xs text-neutral-600 dark:text-neutral-400">{a.message}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
