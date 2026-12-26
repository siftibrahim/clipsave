import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
import { RefreshCw, Search, ShieldOff, Trash2 } from 'lucide-react';
import { db } from '../../lib/firebase';
import { tsToMs } from '../../context/AppContext';
import type { VideoComment, VideoRecord } from '../../types/media';
import {
  type AdminCommonProps,
  EmptyState,
  formatDateTime,
  logClientAudit,
  SectionHeader,
} from './adminUi';

interface ExtendedComment extends VideoComment {
  videoTitle: string;
}

interface Props extends AdminCommonProps {
  videos: VideoRecord[];
}

export const AdminCommentsView: React.FC<Props> = ({
  lang,
  adminToken,
  isFirebaseAdmin,
  actorUid,
  actorLabel,
  actorRole,
  can,
  notify,
  videos,
  onAuditLogged,
}) => {
  const [selectedVideoId, setSelectedVideoId] = useState<string>('recent');
  const [comments, setComments] = useState<ExtendedComment[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');

  const canDelete = can('comments', 'delete') && isFirebaseAdmin;
  const canEdit = can('comments', 'edit') && isFirebaseAdmin;

  const loadComments = useCallback(async () => {
    setLoading(true);
    try {
      const targetVideos =
        selectedVideoId === 'recent'
          ? videos.slice(0, 12)
          : videos.filter((v) => v.videoId === selectedVideoId);

      const collected: ExtendedComment[] = [];
      for (const v of targetVideos) {
        try {
          const snap = await getDocs(
            query(
              collection(db, 'videos', v.videoId, 'comments'),
              orderBy('createdAt', 'desc'),
              limit(25)
            )
          );
          snap.docs.forEach((d) => {
            const x = d.data() as Record<string, unknown>;
            collected.push({
              commentId: String(x.commentId || d.id),
              videoId: v.videoId,
              videoTitle: v.title,
              parentId: x.parentId ? String(x.parentId) : undefined,
              authorUid: String(x.authorUid || ''),
              authorName: String(x.authorName || 'User'),
              text: String(x.text || ''),
              likesCount: Number(x.likesCount || 0),
              createdAtMs: tsToMs(x.createdAt),
              updatedAtMs: tsToMs(x.updatedAt),
            });
          });
        } catch {
          // skip inaccessible/unindexed video comment subcollection
        }
      }
      collected.sort((a, b) => b.createdAtMs - a.createdAtMs);
      setComments(collected);
    } finally {
      setLoading(false);
    }
  }, [selectedVideoId, videos]);

  useEffect(() => {
    if (videos.length > 0) void loadComments();
  }, [loadComments, videos.length]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return comments;
    return comments.filter(
      (c) =>
        c.text.toLowerCase().includes(q) ||
        c.authorName.toLowerCase().includes(q) ||
        c.videoTitle.toLowerCase().includes(q)
    );
  }, [comments, search]);

  const removeComment = async (c: ExtendedComment) => {
    if (!canDelete) return;
    try {
      await deleteDoc(doc(db, 'videos', c.videoId, 'comments', c.commentId));
      setComments((prev) =>
        prev.filter((item) => !(item.videoId === c.videoId && item.commentId === c.commentId))
      );
      await logClientAudit({
        adminToken,
        isFirebaseAdmin,
        actorUid,
        actorRole,
        actorLabel,
        action: 'comment.delete',
        targetType: 'comment',
        targetId: `${c.videoId}/${c.commentId}`,
        previousValue: c.text.slice(0, 120),
      });
      notify('Comment deleted', 'success');
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete failed', 'error');
    }
  };

  const suspendAuthor = async (authorUid: string, authorName: string) => {
    if (!canEdit) return;
    try {
      await updateDoc(doc(db, 'users', authorUid), {
        commentsDisabled: true,
        updatedAt: serverTimestamp(),
      });
      await logClientAudit({
        adminToken,
        isFirebaseAdmin,
        actorUid,
        actorRole,
        actorLabel,
        action: 'user.suspend_comments',
        targetType: 'user',
        targetId: authorUid,
        newValue: authorName,
      });
      notify(`Commenting suspended for ${authorName}`, 'success');
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Action failed', 'error');
    }
  };

  return (
    <div className="space-y-4">
      <SectionHeader
        title={lang === 'bn' ? 'কমেন্ট মডারেশন' : 'Comment Moderation'}
        description="Inspect and delete spam or abusive comments across videos, or suspend repeat offender commenting privileges."
        actions={
          <button
            type="button"
            onClick={() => void loadComments()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        }
      />

      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by comment text, author, or video title…"
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414]"
          />
        </div>
        <select
          value={selectedVideoId}
          onChange={(e) => setSelectedVideoId(e.target.value)}
          className="px-3 py-2 text-sm rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] max-w-xs"
        >
          <option value="recent">Latest 12 videos (scan)</option>
          {videos.slice(0, 60).map((v) => (
            <option key={v.videoId} value={v.videoId}>
              {v.title.slice(0, 48)}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <p className="text-sm text-neutral-500 py-8 text-center">Loading comments…</p>
      ) : filtered.length === 0 ? (
        <EmptyState title="No comments found" description="Try selecting another video or refreshing." />
      ) : (
        <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] divide-y divide-neutral-200 dark:divide-neutral-800">
          {filtered.map((c) => (
            <div key={`${c.videoId}-${c.commentId}`} className="p-4 flex items-start justify-between gap-4">
              <div className="min-w-0 space-y-1">
                <div className="text-xs font-mono text-neutral-500 flex flex-wrap gap-x-2">
                  <span className="font-semibold text-neutral-800 dark:text-neutral-200">{c.authorName}</span>
                  <span>·</span>
                  <span className="truncate max-w-xs">{c.videoTitle}</span>
                  <span>·</span>
                  <span>{formatDateTime(c.createdAtMs)}</span>
                </div>
                <p className="text-sm text-neutral-900 dark:text-neutral-100 break-words">{c.text}</p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => void suspendAuthor(c.authorUid, c.authorName)}
                    title="Suspend author commenting"
                    className="p-1.5 rounded-lg hover:bg-amber-100 dark:hover:bg-amber-950/40 text-amber-600"
                  >
                    <ShieldOff className="w-4 h-4" />
                  </button>
                )}
                {canDelete && (
                  <button
                    type="button"
                    onClick={() => void removeComment(c)}
                    title="Delete comment"
                    className="p-1.5 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-950/40 text-rose-600"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
