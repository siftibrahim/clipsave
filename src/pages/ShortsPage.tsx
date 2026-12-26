import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Clapperboard,
  MessageCircle,
  Play,
  PlusSquare,
  Send,
  Share2,
  ThumbsDown,
  ThumbsUp,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { useApp } from '../context/AppContext';
import { db } from '../lib/firebase';
import { formatViews } from '../lib/format';
import { fetchServerComments, postServerComment } from '../lib/socialApi';
import { fetchVideoTrustStats } from '../lib/trustApi';
import { getVideoFilterClass } from '../lib/videoFilters';
import type { VideoComment, VideoRecord } from '../types/media';

interface ShortsPageProps {
  onNavigate: (to: string) => void;
  initialId?: string;
}

export const ShortsPage: React.FC<ShortsPageProps> = ({ onNavigate, initialId }) => {
  const { videos, user, myChannel, isSubscribed, toggleSubscribe, openAuthModal, notify, tr, lang } = useApp();
  const shorts = useMemo(() => {
    const list = videos.filter((v) => v.isShort);
    if (!initialId) return list;
    const target = list.find((v) => v.videoId === initialId);
    if (!target) return list;
    return [target, ...list.filter((v) => v.videoId !== initialId)];
  }, [initialId, videos]);

  const [activeIdx, setActiveIdx] = useState(0);
  const [muted, setMuted] = useState(false);
  const [paused, setPaused] = useState(false);
  const [errorMap, setErrorMap] = useState<Record<string, boolean>>({});
  const [reactionMap, setReactionMap] = useState<Record<string, 'like' | 'dislike' | null>>({});
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [comments, setComments] = useState<VideoComment[]>([]);
  const [commentText, setCommentText] = useState('');
  const [postingComment, setPostingComment] = useState(false);
  const [metaMap, setMetaMap] = useState<Record<string, { filterPreset?: string; overlayText?: string }>>({});
  const videoRefs = useRef<(HTMLVideoElement | null)[]>([]);

  const current = shorts[activeIdx];

  useEffect(() => {
    const vid = current?.videoId;
    if (!vid || metaMap[vid]) return;
    let alive = true;
    void fetchVideoTrustStats(vid).then((res) => {
      if (!alive || !res) return;
      setMetaMap((prev) => ({
        ...prev,
        [vid]: {
          filterPreset: res.filterPreset || 'normal',
          overlayText: res.overlayText || '',
        },
      }));
    });
    return () => {
      alive = false;
    };
  }, [current?.videoId, metaMap]);

  useEffect(() => {
    videoRefs.current.forEach((el, idx) => {
      if (!el) return;
      if (idx === activeIdx && !paused) {
        void el.play().catch(() => {});
      } else {
        el.pause();
      }
    });
  }, [activeIdx, paused, shorts.length]);

  useEffect(() => {
    if (!current || !user) return;
    getDoc(doc(db, 'videos', current.videoId, 'likes', user.uid))
      .then((snap) => {
        if (snap.exists()) {
          const r = snap.data().reaction === 'dislike' ? 'dislike' : 'like';
          setReactionMap((prev) => ({ ...prev, [current.videoId]: r }));
        }
      })
      .catch(() => {});
  }, [current, user]);

  useEffect(() => {
    if (!commentsOpen || !current) return;
    let active = true;
    const vid = current.videoId;
    Promise.all([
      getDocs(query(collection(db, 'videos', vid, 'comments'), orderBy('createdAt', 'desc'))).catch(() => null),
      fetchServerComments(vid),
    ]).then(([snap, srvList]) => {
      if (!active) return;
      const merged = new Map<string, VideoComment>();
      if (snap) {
        snap.docs.forEach((d) => {
          const x = d.data() as Record<string, unknown>;
          const id = String(x.commentId || d.id);
          merged.set(id, {
            commentId: id,
            videoId: vid,
            authorUid: String(x.authorUid || ''),
            authorName: String(x.authorName || 'User'),
            authorAvatar: x.authorAvatar ? String(x.authorAvatar) : undefined,
            text: String(x.text || ''),
            likesCount: Number(x.likesCount || 0),
            hearted: Boolean(x.hearted),
            createdAtMs: typeof x.createdAt === 'object' && x.createdAt && 'toMillis' in (x.createdAt as { toMillis?: () => number })
              ? (x.createdAt as { toMillis: () => number }).toMillis()
              : Date.now(),
            updatedAtMs: Date.now(),
          });
        });
      }
      srvList.forEach((c) => merged.set(c.commentId, c));
      setComments(Array.from(merged.values()).sort((a, b) => b.createdAtMs - a.createdAtMs));
    });
    return () => {
      active = false;
    };
  }, [commentsOpen, current]);

  const handleReact = async (video: VideoRecord, kind: 'like' | 'dislike') => {
    if (!user) {
      openAuthModal();
      return;
    }
    const prev = reactionMap[video.videoId] || null;
    const ref = doc(db, 'videos', video.videoId, 'likes', user.uid);
    const vRef = doc(db, 'videos', video.videoId);
    const batch = writeBatch(db);
    if (prev === kind) {
      batch.delete(ref);
      batch.update(vRef, {
        [kind === 'like' ? 'likesCount' : 'dislikesCount']: increment(-1),
        updatedAt: serverTimestamp(),
      });
      await batch.commit().catch(() => {});
      setReactionMap((p) => ({ ...p, [video.videoId]: null }));
    } else {
      batch.set(ref, { uid: user.uid, reaction: kind, likedAt: serverTimestamp() });
      const patch: Record<string, unknown> = {
        [kind === 'like' ? 'likesCount' : 'dislikesCount']: increment(1),
        updatedAt: serverTimestamp(),
      };
      if (prev) patch[prev === 'like' ? 'likesCount' : 'dislikesCount'] = increment(-1);
      batch.update(vRef, patch);
      await batch.commit().catch(() => {});
      setReactionMap((p) => ({ ...p, [video.videoId]: kind }));
    }
  };

  const handlePostComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!current || postingComment) return;
    if (!user) { openAuthModal(); return; }
    const text = commentText.trim();
    if (!text) return;
    setPostingComment(true);
    try {
      const commentId = `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const authorName = (myChannel?.name || user.displayName || 'Creator').slice(0, 80);
      const authorAvatar = (myChannel?.avatarUrl || user.photoURL || '').slice(0, 500);
      const saved = await postServerComment(current.videoId, {
        commentId,
        authorName,
        authorAvatar,
        text: text.slice(0, 1000),
      });
      setComments((prev) => [saved, ...prev.filter((c) => c.commentId !== saved.commentId)]);
      setCommentText('');
      void setDoc(doc(db, 'videos', current.videoId, 'comments', commentId), {
        commentId,
        videoId: current.videoId,
        authorUid: user.uid,
        authorName,
        authorAvatar,
        text: text.slice(0, 1000),
        likesCount: 0,
        hearted: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
      notify(lang === 'bn' ? 'কমেন্ট পোস্ট হয়েছে!' : 'Comment posted!', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not post comment.', 'error');
    } finally {
      setPostingComment(false);
    }
  };

  if (shorts.length === 0) {
    return (
      <div className="min-h-[75vh] flex flex-col items-center justify-center p-6 text-center space-y-4">
        <Clapperboard className="w-12 h-12 text-rose-600" />
        <h1 className="text-xl font-bold">{tr('shortsTitle')}</h1>
        <p className="text-sm text-neutral-500 max-w-sm">{tr('noShortsYet')}</p>
        <button
          type="button"
          onClick={() => onNavigate('/upload?short=1')}
          className="inline-flex items-center gap-2 h-10 px-5 rounded-full bg-rose-600 text-white text-sm font-semibold cursor-pointer"
        >
          <PlusSquare className="w-4 h-4" />
          {tr('uploadShort')}
        </button>
      </div>
    );
  }

  return (
    <div className="relative h-[calc(100vh-3.5rem)] bg-black text-white flex items-center justify-center overflow-hidden">
      <div className="relative w-full max-w-[420px] h-full md:h-[calc(100%-24px)] md:rounded-2xl overflow-hidden bg-neutral-950">
        {current && (
          <>
            <video
              key={current.videoId}
              ref={(el) => { videoRefs.current[activeIdx] = el; }}
              src={current.videoUrl}
              poster={current.thumbnailUrl || undefined}
              loop
              muted={muted}
              playsInline
              autoPlay
              onError={() => setErrorMap((prev) => ({ ...prev, [current.videoId]: true }))}
              onCanPlay={() => setErrorMap((prev) => ({ ...prev, [current.videoId]: false }))}
              onClick={() => setPaused((p) => !p)}
              className={`w-full h-full object-cover cursor-pointer ${getVideoFilterClass(
                metaMap[current.videoId]?.filterPreset || current.filterPreset
              )}`}
            />

            {(metaMap[current.videoId]?.overlayText || current.overlayText) && !errorMap[current.videoId] && (
              <div className="pointer-events-none absolute top-14 inset-x-4 flex justify-center z-10">
                <span className="px-3 py-1 rounded-lg bg-black/55 backdrop-blur-sm text-white text-sm font-bold drop-shadow text-center max-w-[85%]">
                  {metaMap[current.videoId]?.overlayText || current.overlayText}
                </span>
              </div>
            )}

            {errorMap[current.videoId] && (
              <div className="absolute inset-0 bg-neutral-950/90 flex flex-col items-center justify-center p-6 text-center gap-2 z-10">
                <Clapperboard className="w-9 h-9 text-rose-500" />
                <p className="text-sm font-semibold">
                  {lang === 'bn' ? 'শর্ট ভিডিও ফাইলটি সার্ভারে নেই' : 'Short video file is unavailable'}
                </p>
                <p className="text-xs text-neutral-300 max-w-xs">
                  {lang === 'bn'
                    ? 'সার্ভার রিসেট হওয়ায় লোকাল ফাইলটি মুছে গেছে। অনুগ্রহ করে আবার আপলোড করুন।'
                    : 'Please re-upload this short to restore playback.'}
                </p>
              </div>
            )}

            {paused && !errorMap[current.videoId] && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="w-16 h-16 rounded-full bg-black/60 flex items-center justify-center">
                  <Play className="w-8 h-8 ml-1" fill="currentColor" />
                </div>
              </div>
            )}

            {/* Top controls */}
            <div className="absolute top-3 inset-x-3 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setMuted((m) => !m)}
                className="w-10 h-10 rounded-full bg-black/50 backdrop-blur-sm flex items-center justify-center cursor-pointer"
              >
                {muted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/upload?short=1')}
                className="h-9 px-3 rounded-full bg-black/50 backdrop-blur-sm text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <PlusSquare className="w-3.5 h-3.5" />
                {tr('uploadShort')}
              </button>
            </div>

            {/* Right Engagement Rail */}
            <div className="absolute right-3 bottom-24 flex flex-col items-center gap-4">
              <button
                type="button"
                onClick={() => void handleReact(current, 'like')}
                className="flex flex-col items-center gap-1 cursor-pointer"
              >
                <span className={`w-11 h-11 rounded-full flex items-center justify-center ${reactionMap[current.videoId] === 'like' ? 'bg-rose-600' : 'bg-black/55 backdrop-blur-sm'}`}>
                  <ThumbsUp className="w-5 h-5" />
                </span>
                <span className="text-[11px] font-semibold">{current.likesCount}</span>
              </button>

              <button
                type="button"
                onClick={() => void handleReact(current, 'dislike')}
                className="flex flex-col items-center gap-1 cursor-pointer"
              >
                <span className={`w-11 h-11 rounded-full flex items-center justify-center ${reactionMap[current.videoId] === 'dislike' ? 'bg-neutral-700' : 'bg-black/55 backdrop-blur-sm'}`}>
                  <ThumbsDown className="w-5 h-5" />
                </span>
              </button>

              <button
                type="button"
                onClick={() => setCommentsOpen(true)}
                className="flex flex-col items-center gap-1 cursor-pointer"
              >
                <span className="w-11 h-11 rounded-full bg-black/55 backdrop-blur-sm flex items-center justify-center">
                  <MessageCircle className="w-5 h-5" />
                </span>
                <span className="text-[11px] font-semibold">
                  {commentsOpen ? Math.max(current.commentsCount, comments.length) : current.commentsCount}
                </span>
              </button>

              <button
                type="button"
                onClick={async () => {
                  const url = `${window.location.origin}/shorts?id=${encodeURIComponent(current.videoId)}`;
                  await navigator.clipboard.writeText(url).catch(() => {});
                  notify(tr('copiedLink'), 'success');
                }}
                className="flex flex-col items-center gap-1 cursor-pointer"
              >
                <span className="w-11 h-11 rounded-full bg-black/55 backdrop-blur-sm flex items-center justify-center">
                  <Share2 className="w-5 h-5" />
                </span>
              </button>
            </div>

            {/* Bottom Creator & Title */}
            <div className="absolute inset-x-0 bottom-0 p-4 pr-20 bg-gradient-to-t from-black/85 via-black/40 to-transparent space-y-2">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => onNavigate(`/channel/${encodeURIComponent(current.ownerUid)}`)}
                  className="font-semibold text-sm hover:underline cursor-pointer"
                >
                  @{current.channelName}
                </button>
                {user?.uid !== current.ownerUid && (
                  <button
                    type="button"
                    onClick={() =>
                      void toggleSubscribe({
                        uid: current.ownerUid,
                        name: current.channelName,
                        avatarUrl: current.channelAvatar,
                      })
                    }
                    className={`h-7 px-3 rounded-full text-xs font-semibold cursor-pointer ${
                      isSubscribed(current.ownerUid) ? 'bg-white/20 text-white' : 'bg-white text-black'
                    }`}
                  >
                    {isSubscribed(current.ownerUid) ? tr('subscribed') : tr('subscribe')}
                  </button>
                )}
              </div>
              <p className="text-sm leading-snug line-clamp-2">{current.title}</p>
              <p className="text-[11px] text-white/75">{formatViews(current.views, lang)}</p>
            </div>
          </>
        )}

        {/* Comments Drawer */}
        {commentsOpen && current && (
          <div className="absolute inset-x-0 bottom-0 h-[62%] bg-[#161616] rounded-t-2xl flex flex-col z-20 border-t border-neutral-800">
            <div className="flex items-center justify-between px-4 py-3 border-b border-neutral-800">
              <span className="font-semibold text-sm">{tr('comments')}</span>
              <button type="button" onClick={() => setCommentsOpen(false)} className="w-8 h-8 rounded-full hover:bg-neutral-800 flex items-center justify-center">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {comments.length === 0 ? (
                <p className="text-xs text-neutral-400 text-center py-6">{tr('noComments')}</p>
              ) : (
                comments.map((c) => (
                  <div key={c.commentId} className="space-y-0.5">
                    <p className="text-xs font-semibold text-neutral-300">{c.authorName}</p>
                    <p className="text-sm text-white">{c.text}</p>
                  </div>
                ))
              )}
            </div>
            <form onSubmit={handlePostComment} className="p-3 border-t border-neutral-800 flex items-center gap-2">
              <input
                type="text"
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder={tr('addComment')}
                className="flex-1 h-10 px-3 rounded-full bg-neutral-900 text-sm focus:outline-none"
              />
              <button type="submit" disabled={postingComment} className="w-10 h-10 rounded-full bg-rose-600 flex items-center justify-center disabled:opacity-60 cursor-pointer">
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        )}
      </div>

      {/* Desktop Prev / Next controls */}
      <div className="hidden md:flex flex-col gap-3 ml-5">
        <button
          type="button"
          disabled={activeIdx === 0}
          onClick={() => { setCommentsOpen(false); setPaused(false); setActiveIdx((i) => Math.max(0, i - 1)); }}
          className="w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-30 flex items-center justify-center cursor-pointer"
        >
          <ChevronUp className="w-5 h-5" />
        </button>
        <button
          type="button"
          disabled={activeIdx >= shorts.length - 1}
          onClick={() => { setCommentsOpen(false); setPaused(false); setActiveIdx((i) => Math.min(shorts.length - 1, i + 1)); }}
          className="w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-30 flex items-center justify-center cursor-pointer"
        >
          <ChevronDown className="w-5 h-5" />
        </button>
      </div>
    </div>
  );
};
