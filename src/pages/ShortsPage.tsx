import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BadgeCheck,
  Bookmark,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Download,
  Forward,
  Heart,
  Link2,
  MessageSquareText,
  MoreHorizontal,
  Pause,
  Play,
  PlusSquare,
  RefreshCw,
  Search,
  Send,
  SmilePlus,
  ThumbsDown,
  UserRound,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  collection,
  doc,
  increment,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { useApp } from '../context/AppContext';
import {
  recordCommentPosted,
  validateCommentSubmission,
} from '../lib/commentSpam';
import { db } from '../lib/firebase';
import { formatChannelDisplayLabel, formatCompactNumber } from '../lib/format';
import { fetchServerComments, postServerComment } from '../lib/socialApi';
import { fetchVideoTrustStats } from '../lib/trustApi';
import { flushVideoAnalytics } from '../lib/videoAnalytics';
import { applyVideoSeo } from '../lib/seo';
import { getVideoFilterClass } from '../lib/videoFilters';
import { trackViralEvent } from '../lib/viralApi';
import {
  EMOJI_REACTIONS,
  getReactionEmoji,
  isPositiveReaction,
  parseVideoReaction,
} from '../lib/reactions';
import { getVideoYouTubeId, getYouTubeEmbedUrl, isYouTubeEmbedVideo } from '../lib/youtube';
import type { VideoComment, VideoReactionType, VideoRecord } from '../types/media';

interface ShortsPageProps {
  onNavigate: (to: string) => void;
  initialId?: string;
}

export const ShortsPage: React.FC<ShortsPageProps> = ({ onNavigate, initialId }) => {
  const {
    videos,
    user,
    myChannel,
    isSubscribed,
    toggleSubscribe,
    isSaved,
    toggleSave,
    isChannelVerified,
    resolveChannelMeta,
    getViralScore,
    markAnnouncementSeen,
    patchVideoCounts,
    getVideoReaction,
    setLocalVideoReaction,
    openAuthModal,
    notify,
    tr,
    lang,
  } = useApp();

  const shorts = useMemo(() => {
    const list = [...videos.filter((v) => v.isShort)].sort((a, b) => {
      const ae = isYouTubeEmbedVideo(a);
      const be = isYouTubeEmbedVideo(b);
      if (ae !== be) return ae ? 1 : -1;
      return getViralScore(b) - getViralScore(a);
    });
    if (!initialId) return list;
    const target = list.find((v) => v.videoId === initialId);
    if (!target) return list;
    return [target, ...list.filter((v) => v.videoId !== initialId)];
  }, [getViralScore, initialId, videos]);

  const [activeIdx, setActiveIdx] = useState(0);
  const [muted, setMuted] = useState(false);
  const [paused, setPaused] = useState(false);
  const [autoAdvance, setAutoAdvance] = useState(false);
  const [tapFeedback, setTapFeedback] = useState<'play' | 'pause' | null>(null);
  const [progressPct, setProgressPct] = useState(0);
  const [errorMap, setErrorMap] = useState<Record<string, boolean>>({});
  const [reactionMap, setReactionMap] = useState<Record<string, VideoReactionType | null>>({});
  const [emojiPickerForId, setEmojiPickerForId] = useState<string | null>(null);
  const [likeDeltaMap, setLikeDeltaMap] = useState<Record<string, number>>({});
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [comments, setComments] = useState<VideoComment[]>([]);
  const [commentText, setCommentText] = useState('');
  const [postingComment, setPostingComment] = useState(false);
  const [commentDeltaMap, setCommentDeltaMap] = useState<Record<string, number>>({});
  const [metaMap, setMetaMap] = useState<Record<string, { filterPreset?: string; overlayText?: string }>>({});
  const fsCommentsRef = useRef<VideoComment[]>([]);
  const srvCommentsRef = useRef<VideoComment[]>([]);
  const pendingCommentsRef = useRef<Map<string, VideoComment>>(new Map());
  const longPressTimerRef = useRef<number | null>(null);
  const commentInputRef = useRef<HTMLInputElement | null>(null);

  const feedRef = useRef<HTMLDivElement | null>(null);
  const slideRefs = useRef<(HTMLDivElement | null)[]>([]);
  const videoRefs = useRef<(HTMLVideoElement | null)[]>([]);
  const tapTimerRef = useRef<number | null>(null);

  const current = shorts[activeIdx];
  const isBn = lang === 'bn';

  useEffect(() => {
    if (current && (initialId || activeIdx > 0)) {
      applyVideoSeo(current, true);
    }
  }, [activeIdx, current, initialId]);

  const clearTapTimer = useCallback(() => {
    if (tapTimerRef.current !== null) {
      window.clearTimeout(tapTimerRef.current);
      tapTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearTapTimer, [clearTapTimer]);

  const handleTogglePlayPause = useCallback(() => {
    setEmojiPickerForId(null);
    setPaused((prev) => {
      const next = !prev;
      setTapFeedback(next ? 'pause' : 'play');
      clearTapTimer();
      tapTimerRef.current = window.setTimeout(() => {
        setTapFeedback(null);
      }, 650);
      return next;
    });
  }, [clearTapTimer]);

  // Reset scroll position when initial short changes
  useEffect(() => {
    if (!feedRef.current) return;
    feedRef.current.scrollTop = 0;
    setActiveIdx(0);
    setPaused(false);
    setProgressPct(0);
  }, [initialId]);

  // Track active short smoothly via IntersectionObserver as user scrolls the snap feed
  useEffect(() => {
    const root = feedRef.current;
    if (!root || shorts.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        let bestIdx = -1;
        let bestRatio = 0;
        for (const entry of entries) {
          if (entry.intersectionRatio >= 0.6 && entry.intersectionRatio > bestRatio) {
            const raw = (entry.target as HTMLElement).dataset.shortIdx;
            const idx = raw !== undefined ? Number(raw) : -1;
            if (Number.isInteger(idx) && idx >= 0 && idx < shorts.length) {
              bestRatio = entry.intersectionRatio;
              bestIdx = idx;
            }
          }
        }
        if (bestIdx >= 0) {
          setActiveIdx((prev) => {
            if (prev === bestIdx) return prev;
            setPaused(false);
            setTapFeedback(null);
            setProgressPct(0);
            setCommentsOpen(false);
            setMoreOpen(false);
            return bestIdx;
          });
        }
      },
      { root, threshold: [0.55, 0.65, 0.8, 0.95] }
    );

    slideRefs.current.forEach((el) => {
      if (el) observer.observe(el);
    });
    return () => observer.disconnect();
  }, [shorts.length]);

  useEffect(() => {
    const vid = current?.videoId;
    if (!vid) return;
    const startedAt = Date.now();
    trackViralEvent(vid, 'click');
    return () => {
      const elapsedSec = (Date.now() - startedAt) / 1000;
      if (elapsedSec < 3) {
        trackViralEvent(vid, 'skip');
      } else {
        trackViralEvent(vid, 'watch', Math.min(elapsedSec, 300));
      }
    };
  }, [current?.videoId]);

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
    setProgressPct(0);
  }, [activeIdx, paused, shorts.length]);

  const scrollToShort = useCallback(
    (targetIdx: number) => {
      const clamped = Math.max(0, Math.min(shorts.length - 1, targetIdx));
      const root = feedRef.current;
      const slideEl = slideRefs.current[clamped];
      setCommentsOpen(false);
      setMoreOpen(false);
      setPaused(false);
      setTapFeedback(null);
      if (slideEl) {
        slideEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else if (root) {
        root.scrollTo({ top: clamped * root.clientHeight, behavior: 'smooth' });
      }
      setActiveIdx(clamped);
    },
    [shorts.length]
  );

  const goPrev = useCallback(() => {
    if (activeIdx <= 0) return;
    scrollToShort(activeIdx - 1);
  }, [activeIdx, scrollToShort]);

  const goNext = useCallback(() => {
    if (activeIdx >= shorts.length - 1) return;
    scrollToShort(activeIdx + 1);
  }, [activeIdx, scrollToShort, shorts.length]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA'].includes(target.tagName)) return;
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        goPrev();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        goNext();
      } else if (e.key === ' ') {
        e.preventDefault();
        handleTogglePlayPause();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goNext, goPrev, handleTogglePlayPause]);

  const shortReactBusyRef = useRef(false);
  const shortWatchStartRef = useRef<{ videoId: string; ownerUid: string; startedAtMs: number; counted: boolean } | null>(null);
  const shortCountedKeyRef = useRef<string>('');
  const shortAttemptedKeyRef = useRef<string>('');

  // Real-time Short view & watch-time counter (counts once per visit after 3s; pause/resume never double-counts)
  useEffect(() => {
    if (!current || paused) return;
    if (current.visibility !== 'public' && current.visibility !== 'unlisted') return;
    const targetVideoId = current.videoId;
    const targetOwnerUid = current.ownerUid;
    const visitKey = `${activeIdx}:${targetVideoId}`;
    const alreadyCountedForVisit = shortCountedKeyRef.current === visitKey;
    const startedAtMs = Date.now();
    const visit = {
      videoId: targetVideoId,
      ownerUid: targetOwnerUid,
      startedAtMs,
      counted: alreadyCountedForVisit,
    };
    shortWatchStartRef.current = visit;

    const minMs = current.durationSec > 0 && current.durationSec < 6 ? Math.max(1500, current.durationSec * 500) : 3000;
    const timer =
      alreadyCountedForVisit || shortAttemptedKeyRef.current === visitKey
        ? null
        : window.setTimeout(() => {
            if (visit.counted || shortCountedKeyRef.current === visitKey) return;
            visit.counted = true;
            shortAttemptedKeyRef.current = visitKey;
            void flushVideoAnalytics({
              videoId: targetVideoId,
              ownerUid: targetOwnerUid,
              countView: true,
              deltaWatchSec: Math.max(3, Math.round(minMs / 1000)),
              knownViews: current.views || 0,
              knownWatchSeconds: current.watchSeconds || 0,
            })
              .then((res) => {
                if (res) {
                  shortCountedKeyRef.current = visitKey;
                  patchVideoCounts(targetVideoId, { views: res.views });
                }
              })
              .catch((err) => {
                console.warn('Short view count update failed:', targetVideoId, err);
              });
          }, minMs);

    return () => {
      if (timer !== null) window.clearTimeout(timer);
      const elapsedSec = Math.round((Date.now() - visit.startedAtMs) / 1000);
      const extraSec =
        visit.counted && !alreadyCountedForVisit
          ? Math.max(0, elapsedSec - Math.round(minMs / 1000))
          : elapsedSec;
      if (extraSec >= 2) {
        void flushVideoAnalytics({
          videoId: targetVideoId,
          ownerUid: targetOwnerUid,
          countView: false,
          deltaWatchSec: Math.min(60, extraSec),
          knownViews: current.views || 0,
          knownWatchSeconds: current.watchSeconds || 0,
        }).catch(() => {});
      }
      if (shortWatchStartRef.current === visit) {
        shortWatchStartRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIdx, current?.videoId, paused]);

  useEffect(() => {
    setEmojiPickerForId(null);
    const vid = current?.videoId;
    const uid = user?.uid;
    if (!vid || !uid) return;
    const unsub = onSnapshot(
      doc(db, 'videos', vid, 'likes', uid),
      (snap) => {
        if (shortReactBusyRef.current) return;
        if (snap.exists()) {
          const r = parseVideoReaction(snap.data().reaction);
          setReactionMap((prev) => (prev[vid] === r ? prev : { ...prev, [vid]: r }));
          setLocalVideoReaction(vid, r);
        } else {
          setReactionMap((prev) => (prev[vid] === null ? prev : { ...prev, [vid]: null }));
          setLocalVideoReaction(vid, null);
        }
      },
      () => {}
    );
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.videoId, user?.uid]);

  useEffect(() => {
    if (!commentsOpen || !current) return;
    let active = true;
    const vid = current.videoId;
    fsCommentsRef.current = [];
    srvCommentsRef.current = [];
    setComments([]);

    const syncMerged = () => {
      const merged = new Map<string, VideoComment>();
      fsCommentsRef.current.forEach((c) => {
        merged.set(c.commentId, c);
        pendingCommentsRef.current.delete(c.commentId);
      });
      // Keep newly posted comments for this short until confirmed by Firestore snapshot
      pendingCommentsRef.current.forEach((c, id) => {
        if (c.videoId === vid && !merged.has(id)) merged.set(id, c);
      });
      srvCommentsRef.current.forEach((c) => {
        if (!merged.has(c.commentId)) merged.set(c.commentId, c);
      });
      setComments(Array.from(merged.values()).sort((a, b) => b.createdAtMs - a.createdAtMs));
    };

    void fetchServerComments(vid).then((srvList) => {
      if (!active) return;
      srvCommentsRef.current = srvList;
      syncMerged();
    });

    const unsub = onSnapshot(
      query(collection(db, 'videos', vid, 'comments'), orderBy('createdAt', 'desc')),
      (snap) => {
        if (!active) return;
        fsCommentsRef.current = snap.docs.map((d) => {
          const x = d.data() as Record<string, unknown>;
          const id = String(x.commentId || d.id);
          return {
            commentId: id,
            videoId: vid,
            parentId: x.parentId ? String(x.parentId) : undefined,
            authorUid: String(x.authorUid || ''),
            authorName: String(x.authorName || 'User'),
            authorAvatar: x.authorAvatar ? String(x.authorAvatar) : undefined,
            text: String(x.text || ''),
            likesCount: Number(x.likesCount || 0),
            hearted: Boolean(x.hearted),
            createdAtMs:
              typeof x.createdAt === 'object' &&
              x.createdAt &&
              'toMillis' in (x.createdAt as { toMillis?: () => number })
                ? (x.createdAt as { toMillis: () => number }).toMillis()
                : Date.now(),
            updatedAtMs: Date.now(),
          };
        });
        syncMerged();
      },
      () => {
        // Keep server/pending comments visible if Firestore listener is temporarily offline
      }
    );

    return () => {
      active = false;
      unsub();
    };
  }, [commentsOpen, current?.videoId]);

  const handleReact = async (video: VideoRecord, kind: VideoReactionType) => {
    setEmojiPickerForId(null);
    if (shortReactBusyRef.current) return;
    if (!user) {
      openAuthModal();
      return;
    }
    if (!user.emailVerified) {
      notify(isBn ? 'লাইক করার আগে ইমেইল ভেরিফাই করুন।' : 'Please verify your email before liking.', 'info');
      return;
    }
    shortReactBusyRef.current = true;
    const prev = reactionMap[video.videoId] ?? getVideoReaction(video.videoId);
    const wasPos = isPositiveReaction(prev);
    const isSame = prev === kind;
    const nextReaction: VideoReactionType | null = isSame ? null : kind;
    const nextPos = isPositiveReaction(nextReaction);

    setReactionMap((p) => ({ ...p, [video.videoId]: nextReaction }));
    setLocalVideoReaction(video.videoId, nextReaction);
    const optimisticDelta = (nextPos ? 1 : 0) - (wasPos ? 1 : 0);
    if (optimisticDelta !== 0) {
      setLikeDeltaMap((p) => ({ ...p, [video.videoId]: (p[video.videoId] || 0) + optimisticDelta }));
    }

    const runShortTx = async () => {
      const rRef = doc(db, 'videos', video.videoId, 'likes', user.uid);
      const vRef = doc(db, 'videos', video.videoId);
      return runTransaction(db, async (tx) => {
        const [vSnap, rSnap] = await Promise.all([tx.get(vRef), tx.get(rRef)]);
        if (!vSnap.exists()) throw new Error('Video not found');
        const vData = vSnap.data() as Record<string, unknown>;
        const curLikes = Math.max(0, Math.round(Number(vData.likesCount || 0) || 0));
        const curDislikes = Math.max(0, Math.round(Number(vData.dislikesCount || 0) || 0));
        const prevSrv: VideoReactionType | null = rSnap.exists()
          ? parseVideoReaction(rSnap.data().reaction)
          : null;
        const prevSrvPos = isPositiveReaction(prevSrv);

        if (prevSrv === kind) {
          const likesNext = prevSrvPos ? Math.max(0, curLikes - 1) : curLikes;
          const dislikesNext = prevSrv === 'dislike' ? Math.max(0, curDislikes - 1) : curDislikes;
          tx.delete(rRef);
          tx.update(vRef, { likesCount: likesNext, dislikesCount: dislikesNext, updatedAt: serverTimestamp() });
          return { reaction: null as VideoReactionType | null, likesCount: likesNext, dislikesCount: dislikesNext };
        }

        const kindPos = isPositiveReaction(kind);
        let likesNext = curLikes;
        let dislikesNext = curDislikes;
        if (prevSrvPos && !kindPos) likesNext = Math.max(0, likesNext - 1);
        else if (!prevSrvPos && kindPos) likesNext += 1;
        if (prevSrv === 'dislike' && kind !== 'dislike') dislikesNext = Math.max(0, dislikesNext - 1);
        else if (prevSrv !== 'dislike' && kind === 'dislike') dislikesNext += 1;

        tx.set(rRef, { uid: user.uid, reaction: kind, likedAt: serverTimestamp() });
        tx.update(vRef, { likesCount: likesNext, dislikesCount: dislikesNext, updatedAt: serverTimestamp() });
        return { reaction: kind, likesCount: likesNext, dislikesCount: dislikesNext };
      });
    };

    try {
      let txRes: { reaction: VideoReactionType | null; likesCount: number; dislikesCount: number };
      try {
        txRes = await runShortTx();
      } catch (firstErr) {
        const firstCode =
          typeof firstErr === 'object' && firstErr && 'code' in firstErr
            ? String((firstErr as { code?: unknown }).code || '')
            : '';
        if (firstCode === 'permission-denied') {
          await user.getIdToken(true).catch(() => {});
          txRes = await runShortTx();
        } else {
          throw firstErr;
        }
      }

      setReactionMap((p) => ({ ...p, [video.videoId]: txRes.reaction }));
      setLocalVideoReaction(video.videoId, txRes.reaction);
      setLikeDeltaMap((p) => ({ ...p, [video.videoId]: 0 }));
      patchVideoCounts(video.videoId, { likesCount: txRes.likesCount, dislikesCount: txRes.dislikesCount });
    } catch (err) {
      const code = typeof err === 'object' && err && 'code' in err ? String((err as { code?: unknown }).code || '') : '';
      console.warn('Shorts reaction update failed:', code || err);
      setReactionMap((p) => ({ ...p, [video.videoId]: prev }));
      setLocalVideoReaction(video.videoId, prev);
      if (optimisticDelta !== 0) {
        setLikeDeltaMap((p) => ({ ...p, [video.videoId]: (p[video.videoId] || 0) - optimisticDelta }));
      }
      notify(
        code === 'permission-denied'
          ? isBn
            ? 'রিয়েক্ট পারমিশন পাওয়া যায়নি। লগআউট করে আবার লগইন করুন।'
            : 'Permission denied updating reaction. Please sign out and sign in again.'
          : isBn
            ? 'রিয়েক্ট আপডেট করা যায়নি, আবার চেষ্টা করুন।'
            : 'Could not update reaction. Please try again.',
        'error'
      );
    } finally {
      shortReactBusyRef.current = false;
    }
  };

  const handlePostComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!current || postingComment) return;
    if (!user) {
      openAuthModal();
      return;
    }
    if (!user.emailVerified) {
      notify(isBn ? 'কমেন্ট করার আগে ইমেইল ভেরিফাই করুন।' : 'Please verify your email before posting a comment.', 'info');
      return;
    }
    const check = validateCommentSubmission({
      videoId: current.videoId,
      userUid: user.uid,
      text: commentText,
      lang,
    });
    if (!check.ok) {
      notify(check.error, 'info');
      return;
    }
    const text = check.cleanText;
    setPostingComment(true);
    try {
      const commentId = `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const authorName = (myChannel?.name || user.displayName || 'Creator').trim().slice(0, 80) || 'Creator';
      const rawAvatar = (myChannel?.avatarUrl || user.photoURL || '').trim().slice(0, 500);
      const authorAvatar = /^(?:\/api\/media\/|https?:\/\/|\/src\/assets\/)/.test(rawAvatar) ? rawAvatar : '';

      // Persist permanently in Firebase Firestore first so Shorts comments always work & never disappear
      await setDoc(doc(db, 'videos', current.videoId, 'comments', commentId), {
        commentId,
        videoId: current.videoId,
        authorUid: user.uid,
        authorName,
        authorAvatar,
        text,
        likesCount: 0,
        hearted: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      recordCommentPosted(current.videoId, user.uid, text);

      const saved: VideoComment = {
        commentId,
        videoId: current.videoId,
        authorUid: user.uid,
        authorName,
        authorAvatar: authorAvatar || undefined,
        text,
        likesCount: 0,
        hearted: false,
        createdAtMs: Date.now(),
        updatedAtMs: Date.now(),
      };
      pendingCommentsRef.current.set(commentId, saved);
      fsCommentsRef.current = [saved, ...fsCommentsRef.current.filter((c) => c.commentId !== commentId)];
      setComments((prev) => [saved, ...prev.filter((c) => c.commentId !== commentId)]);
      const nextCommentsCount = (current.commentsCount || 0) + 1;
      patchVideoCounts(current.videoId, { commentsCount: nextCommentsCount });
      setCommentDeltaMap((prev) => ({
        ...prev,
        [current.videoId]: 0,
      }));
      setCommentText('');

      // Update comment count and server mirror best-effort
      void updateDoc(doc(db, 'videos', current.videoId), {
        commentsCount: increment(1),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
      void postServerComment(current.videoId, {
        commentId,
        authorName,
        authorAvatar,
        text,
      }).catch(() => {});

      notify(isBn ? 'কমেন্ট পোস্ট হয়েছে!' : 'Comment posted!', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not post comment.', 'error');
    } finally {
      setPostingComment(false);
    }
  };

  const handleShare = async () => {
    if (!current) return;
    const url = `${window.location.origin}/shorts?id=${encodeURIComponent(current.videoId)}`;
    await navigator.clipboard.writeText(url).catch(() => {});
    trackViralEvent(current.videoId, 'share');
    notify(tr('copiedLink'), 'success');
  };

  const handleDownload = () => {
    if (!current) return;
    setMoreOpen(false);
    const a = document.createElement('a');
    a.href = `${current.videoUrl}?download=1&filename=${encodeURIComponent(current.title)}`;
    a.download = `${current.title}.mp4`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const el = videoRefs.current[activeIdx];
    if (!el || !Number.isFinite(el.duration) || el.duration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    el.currentTime = ratio * el.duration;
    setProgressPct(ratio * 100);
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

  const currentDisliked = current ? reactionMap[current.videoId] === 'dislike' : false;
  const iconShadow = 'drop-shadow-[0_1.5px_4px_rgba(0,0,0,0.75)]';

  return (
    <div className="relative bg-black text-white flex items-center justify-center overflow-hidden select-none h-[calc(100dvh-3.5rem)] md:h-[calc(100vh-3.5rem)]">
      {/* Full-bleed vertical scroll-snap feed on mobile, centered 9:16 card on desktop */}
      <div className="relative w-full h-full md:w-auto md:aspect-[9/16] md:h-[calc(100%-24px)] md:rounded-2xl overflow-hidden bg-black">
        <div
          ref={feedRef}
          className={`w-full h-full snap-y snap-mandatory overscroll-y-contain no-scrollbar ${
            commentsOpen || moreOpen ? 'overflow-y-hidden' : 'overflow-y-scroll'
          }`}
        >
          {shorts.map((item, idx) => {
            const isActive = idx === activeIdx;
            const shouldMountMedia = Math.abs(idx - activeIdx) <= 1;
            const itemLikes = Math.max(0, (item.likesCount || 0) + (likeDeltaMap[item.videoId] || 0));
            const itemComments = Math.max(
              (item.commentsCount || 0) + (commentDeltaMap[item.videoId] || 0),
              isActive && commentsOpen ? comments.length : 0
            );
            const itemSaved = isSaved(item.videoId);
            const itemReaction = reactionMap[item.videoId] ?? getVideoReaction(item.videoId);
            const itemLikedPos = isPositiveReaction(itemReaction);
            const itemEmoji = getReactionEmoji(itemReaction);
            const itemSubbed = isSubscribed(item.ownerUid);
            const chMeta = resolveChannelMeta(item.ownerUid, {
              name: item.channelName,
              handle: item.channelHandle,
              avatarUrl: item.channelAvatar,
            });
            const creatorName = chMeta?.name || item.channelName || 'Creator';
            const creatorLabel = formatChannelDisplayLabel(
              chMeta?.handle || item.channelHandle,
              creatorName,
              item.ownerUid
            );
            const creatorAvatar = chMeta?.avatarUrl || item.channelAvatar || '';
            const overlayText = metaMap[item.videoId]?.overlayText || item.overlayText;
            const filterClass = getVideoFilterClass(metaMap[item.videoId]?.filterPreset || item.filterPreset);

            return (
              <div
                key={item.videoId}
                data-short-idx={idx}
                ref={(el) => {
                  slideRefs.current[idx] = el;
                }}
                className="relative w-full h-full shrink-0 snap-start snap-always overflow-hidden bg-black"
              >
                {/* Media layer (mount live video/iframe only for active + adjacent slides for smooth 60fps scrolling) */}
                {shouldMountMedia ? (
                  isYouTubeEmbedVideo(item) && getVideoYouTubeId(item) ? (
                    <iframe
                      src={getYouTubeEmbedUrl(getVideoYouTubeId(item)!)}
                      title={item.title}
                      className="relative z-[1] w-full h-full border-0"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                      allowFullScreen
                      referrerPolicy="strict-origin-when-cross-origin"
                    />
                  ) : (
                    <video
                      ref={(el) => {
                        videoRefs.current[idx] = el;
                      }}
                      src={item.videoUrl}
                      poster={item.thumbnailUrl || undefined}
                      loop={!autoAdvance || idx >= shorts.length - 1}
                      muted={muted}
                      playsInline
                      preload={isActive ? 'auto' : 'metadata'}
                      autoPlay={isActive && !paused}
                      onTimeUpdate={(e) => {
                        if (!isActive) return;
                        const v = e.currentTarget;
                        if (Number.isFinite(v.duration) && v.duration > 0) {
                          setProgressPct((v.currentTime / v.duration) * 100);
                        }
                      }}
                      onEnded={() => {
                        if (!isActive) return;
                        markAnnouncementSeen(item.videoId);
                        trackViralEvent(item.videoId, 'complete');
                        if (autoAdvance && idx < shorts.length - 1) {
                          goNext();
                        }
                      }}
                      onError={() => setErrorMap((prev) => ({ ...prev, [item.videoId]: true }))}
                      onCanPlay={() => setErrorMap((prev) => ({ ...prev, [item.videoId]: false }))}
                      onClick={handleTogglePlayPause}
                      className={`relative z-[1] w-full h-full object-cover cursor-pointer ${filterClass}`}
                    />
                  )
                ) : item.thumbnailUrl ? (
                  <img
                    src={item.thumbnailUrl}
                    alt={item.title}
                    loading="lazy"
                    className={`relative z-[1] w-full h-full object-cover ${filterClass}`}
                  />
                ) : (
                  <div className="relative z-[1] w-full h-full bg-neutral-950" />
                )}

                {/* Top subtle scrim for crisp white icons */}
                <div className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-black/50 via-black/15 to-transparent z-[5]" />

                {/* Optional Creator Overlay Text */}
                {overlayText && !errorMap[item.videoId] && (
                  <div className="pointer-events-none absolute top-16 inset-x-4 flex justify-center z-10">
                    <span className="px-3 py-1 rounded-lg bg-black/55 backdrop-blur-sm text-white text-sm font-bold drop-shadow text-center max-w-[85%]">
                      {overlayText}
                    </span>
                  </div>
                )}

                {/* Playback error overlay */}
                {errorMap[item.videoId] && (
                  <div className="absolute inset-0 bg-neutral-950/90 flex flex-col items-center justify-center p-6 text-center gap-2 z-10">
                    <Clapperboard className="w-9 h-9 text-rose-500" />
                    <p className="text-sm font-semibold">
                      {isBn ? 'শর্ট ভিডিও ফাইলটি সার্ভারে নেই' : 'Short video file is unavailable'}
                    </p>
                    <p className="text-xs text-neutral-300 max-w-xs">
                      {isBn
                        ? 'সার্ভার রিসেট হওয়ায় লোকাল ফাইলটি মুছে গেছে। অনুগ্রহ করে আবার আপলোড করুন।'
                        : 'Please re-upload this short to restore playback.'}
                    </p>
                  </div>
                )}

                {/* Clean subtle center icon — ONLY visible while paused or briefly after tap */}
                {isActive && !errorMap[item.videoId] && (paused || tapFeedback) && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center z-10">
                    <div
                      className={`w-16 h-16 rounded-full bg-black/45 backdrop-blur-sm flex items-center justify-center text-white transition-opacity duration-300 ${
                        paused || tapFeedback ? 'opacity-100 scale-100' : 'opacity-0 scale-90'
                      }`}
                    >
                      {paused || tapFeedback === 'pause' ? (
                        <Play className="w-8 h-8 ml-1" fill="currentColor" />
                      ) : (
                        <Pause className="w-8 h-8" fill="currentColor" />
                      )}
                    </div>
                  </div>
                )}

                {/* Top-Right Minimal White Overlay Icons (matches screenshot clean 3-icon rhythm) */}
                <div className="absolute top-3 right-3 flex items-center gap-0.5 z-20">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setMuted((m) => !m);
                    }}
                    aria-label={muted ? (isBn ? 'সাউন্ড চালু' : 'Unmute') : isBn ? 'মিউট' : 'Mute'}
                    className="w-10 h-10 rounded-full flex items-center justify-center text-white/95 hover:bg-black/25 active:scale-95 transition cursor-pointer"
                  >
                    {muted ? (
                      <VolumeX className={`w-[22px] h-[22px] ${iconShadow}`} strokeWidth={2} />
                    ) : (
                      <Volume2 className={`w-[22px] h-[22px] ${iconShadow}`} strokeWidth={2} />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onNavigate('/search');
                    }}
                    aria-label={tr('searchBtn')}
                    className="w-10 h-10 rounded-full flex items-center justify-center text-white/95 hover:bg-black/25 active:scale-95 transition cursor-pointer"
                  >
                    <Search className={`w-[22px] h-[22px] ${iconShadow}`} strokeWidth={2.2} />
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setMoreOpen(true);
                    }}
                    aria-label={isBn ? 'আরও অপশন' : 'More options'}
                    className="w-10 h-10 rounded-full flex items-center justify-center text-white/95 hover:bg-black/25 active:scale-95 transition cursor-pointer"
                  >
                    <MoreHorizontal className={`w-[22px] h-[22px] ${iconShadow}`} strokeWidth={2.4} />
                  </button>
                </div>

                {/* Right Engagement Rail (translucent white icons + crisp counts, matching screenshot) */}
                <div className="absolute right-2.5 bottom-5 flex flex-col items-center gap-4 z-20">
                  <div className="relative flex flex-col items-center">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleReact(item, itemLikedPos ? (itemReaction as VideoReactionType) : 'love');
                      }}
                      onTouchStart={() => {
                        if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
                        longPressTimerRef.current = window.setTimeout(() => {
                          setEmojiPickerForId(item.videoId);
                        }, 450);
                      }}
                      onTouchEnd={() => {
                        if (longPressTimerRef.current) {
                          window.clearTimeout(longPressTimerRef.current);
                          longPressTimerRef.current = null;
                        }
                      }}
                      onTouchMove={() => {
                        if (longPressTimerRef.current) {
                          window.clearTimeout(longPressTimerRef.current);
                          longPressTimerRef.current = null;
                        }
                      }}
                      className="flex flex-col items-center gap-1 active:scale-90 transition cursor-pointer"
                      aria-label={tr('like')}
                    >
                      {itemEmoji ? (
                        <span className={`text-[28px] leading-none ${iconShadow}`}>{itemEmoji}</span>
                      ) : (
                        <Heart
                          className={`w-7 h-7 ${iconShadow} text-white/90`}
                          fill="none"
                          strokeWidth={2}
                        />
                      )}
                      <span className={`text-[11.5px] font-semibold leading-none text-white/95 tabular-nums ${iconShadow}`}>
                        {itemLikes > 0 ? formatCompactNumber(itemLikes) : isBn ? 'লাইক' : 'Like'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEmojiPickerForId((cur) => (cur === item.videoId ? null : item.videoId));
                      }}
                      aria-label={isBn ? 'ইমোজি বাছাই করুন' : 'Choose emoji reaction'}
                      className="mt-1 w-6 h-5 rounded-full bg-black/35 backdrop-blur-sm text-white/90 flex items-center justify-center hover:bg-black/55 cursor-pointer"
                    >
                      <SmilePlus className="w-3.5 h-3.5" />
                    </button>

                    {emojiPickerForId === item.videoId && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="absolute right-12 top-0 flex items-center gap-1 rounded-full bg-black/75 backdrop-blur-md border border-white/15 px-2 py-1.5 shadow-2xl"
                      >
                        {EMOJI_REACTIONS.map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => void handleReact(item, opt.id)}
                            title={isBn ? opt.labelBn : opt.labelEn}
                            className={`w-8 h-8 rounded-full flex items-center justify-center text-xl hover:scale-125 active:scale-95 transition cursor-pointer ${
                              itemReaction === opt.id ? 'bg-white/20 scale-110' : ''
                            }`}
                          >
                            {opt.emoji}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setEmojiPickerForId(null);
                      setCommentsOpen(true);
                    }}
                    className="flex flex-col items-center gap-1 active:scale-90 transition cursor-pointer"
                    aria-label={tr('comments')}
                  >
                    <MessageSquareText className={`w-7 h-7 text-white ${iconShadow}`} strokeWidth={1.9} />
                    <span className={`text-[11.5px] font-semibold leading-none text-white ${iconShadow}`}>
                      {formatCompactNumber(itemComments)}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void toggleSave(item);
                    }}
                    className="flex flex-col items-center gap-1 active:scale-90 transition cursor-pointer"
                    aria-label={tr('save')}
                  >
                    <Bookmark
                      className={`w-7 h-7 ${iconShadow} ${itemSaved ? 'text-amber-300' : 'text-white'}`}
                      fill={itemSaved ? 'currentColor' : 'none'}
                      strokeWidth={1.9}
                    />
                    <span className={`text-[11.5px] font-semibold leading-none text-white ${iconShadow}`}>
                      {itemSaved ? (isBn ? 'সেভড' : 'Saved') : isBn ? 'সেভ' : 'Save'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleShare();
                    }}
                    className="flex flex-col items-center gap-1 active:scale-90 transition cursor-pointer"
                    aria-label={tr('share')}
                  >
                    <Forward className={`w-7 h-7 text-white ${iconShadow}`} strokeWidth={2} />
                    <span className={`text-[11.5px] font-semibold leading-none text-white ${iconShadow}`}>
                      {isBn ? 'শেয়ার' : 'Share'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setAutoAdvance((prev) => {
                        const next = !prev;
                        notify(
                          next
                            ? isBn
                              ? 'অটো নেক্সট চালু হয়েছে'
                              : 'Auto-advance enabled'
                            : isBn
                              ? 'লুপ মোড চালু হয়েছে'
                              : 'Loop mode enabled',
                          'info'
                        );
                        return next;
                      });
                    }}
                    className="flex flex-col items-center gap-1 active:scale-90 transition cursor-pointer"
                    aria-label={isBn ? 'অটো নেক্সট / লুপ' : 'Auto-advance / Loop'}
                  >
                    <RefreshCw
                      className={`w-6 h-6 ${iconShadow} ${autoAdvance ? 'text-rose-400' : 'text-white'}`}
                      strokeWidth={2}
                    />
                    <span className={`text-[11.5px] font-semibold leading-none text-white ${iconShadow}`}>
                      {autoAdvance ? (isBn ? 'অটো' : 'Auto') : isBn ? 'লুপ' : 'Loop'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onNavigate(`/channel/${encodeURIComponent(item.ownerUid)}`);
                    }}
                    aria-label={creatorName}
                    className="w-9 h-9 rounded-lg overflow-hidden border-[1.5px] border-white/85 shadow-lg bg-rose-600 text-white font-bold text-xs flex items-center justify-center active:scale-95 transition cursor-pointer"
                  >
                    {creatorAvatar || item.thumbnailUrl ? (
                      <img
                        src={creatorAvatar || item.thumbnailUrl}
                        alt={creatorName}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      creatorName.charAt(0).toUpperCase()
                    )}
                  </button>
                </div>

                {/* Bottom Creator Info & Title Overlay */}
                <div className="absolute inset-x-0 bottom-0 pt-20 pb-4 pl-3.5 pr-16 bg-gradient-to-t from-black/85 via-black/45 to-transparent space-y-2 z-10 pointer-events-none">
                  <div className="flex items-center gap-2.5 pointer-events-auto">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onNavigate(`/channel/${encodeURIComponent(item.ownerUid)}`);
                      }}
                      className="w-9 h-9 rounded-full overflow-hidden ring-1 ring-white/40 bg-rose-600 text-white font-bold text-sm flex items-center justify-center shrink-0 cursor-pointer"
                    >
                      {creatorAvatar ? (
                        <img
                          src={creatorAvatar}
                          alt={creatorName}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        creatorName.charAt(0).toUpperCase()
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onNavigate(`/channel/${encodeURIComponent(item.ownerUid)}`);
                      }}
                      className={`font-bold text-[14px] text-white hover:underline cursor-pointer inline-flex items-center gap-1 min-w-0 truncate ${iconShadow}`}
                    >
                      <span className="truncate">{creatorLabel}</span>
                      {isChannelVerified(item.ownerUid) && <BadgeCheck className="w-4 h-4 text-sky-400 shrink-0" />}
                    </button>

                    {user?.uid !== item.ownerUid && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void toggleSubscribe({
                            uid: item.ownerUid,
                            name: creatorName,
                            avatarUrl: creatorAvatar || undefined,
                          });
                        }}
                        className={`shrink-0 whitespace-nowrap h-8 px-3.5 rounded-full text-xs font-semibold cursor-pointer transition ${
                          itemSubbed
                            ? 'bg-white/20 backdrop-blur-md text-white border border-white/30'
                            : 'bg-white text-neutral-950 hover:bg-neutral-100'
                        }`}
                      >
                        {itemSubbed ? tr('subscribed') : tr('subscribe')}
                      </button>
                    )}
                  </div>

                  <p className={`text-[13.5px] font-medium text-white leading-snug line-clamp-2 ${iconShadow}`}>
                    {item.title}
                  </p>
                </div>

                {/* Thin Bottom Red Progress Bar */}
                {isActive && (
                  <div
                    onClick={handleSeek}
                    className="absolute inset-x-0 bottom-0 h-[3px] bg-white/25 z-30 cursor-pointer"
                    aria-hidden="true"
                  >
                    <div
                      className="h-full bg-[#ff0033] transition-[width] duration-150"
                      style={{ width: `${Math.min(100, Math.max(0, progressPct))}%` }}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* More Options Bottom Sheet */}
        {moreOpen && current && (
          <>
            <div
              className="absolute inset-0 bg-black/50 z-30"
              onClick={() => setMoreOpen(false)}
            />
            <div className="absolute inset-x-0 bottom-0 bg-[#1c1c1c] rounded-t-2xl z-40 border-t border-white/10 p-3 space-y-1 text-sm">
              <div className="w-10 h-1 rounded-full bg-white/25 mx-auto mb-2" />
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  onNavigate('/upload?short=1');
                }}
                className="w-full px-3.5 py-2.5 rounded-xl hover:bg-white/10 flex items-center gap-3 text-left cursor-pointer"
              >
                <PlusSquare className="w-5 h-5 text-rose-400" />
                <span>{tr('uploadShort')}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  void handleReact(current, 'dislike');
                }}
                className="w-full px-3.5 py-2.5 rounded-xl hover:bg-white/10 flex items-center gap-3 text-left cursor-pointer"
              >
                <ThumbsDown className={`w-5 h-5 ${currentDisliked ? 'text-rose-400' : 'text-white/80'}`} />
                <span>{currentDisliked ? (isBn ? 'ডিসলাইক সরান' : 'Remove dislike') : isBn ? 'ডিসলাইক' : 'Dislike'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  void handleShare();
                }}
                className="w-full px-3.5 py-2.5 rounded-xl hover:bg-white/10 flex items-center gap-3 text-left cursor-pointer"
              >
                <Link2 className="w-5 h-5 text-white/80" />
                <span>{isBn ? 'লিংক কপি করুন' : 'Copy link'}</span>
              </button>
              {current.allowDownload && (
                <button
                  type="button"
                  onClick={handleDownload}
                  className="w-full px-3.5 py-2.5 rounded-xl hover:bg-white/10 flex items-center gap-3 text-left cursor-pointer"
                >
                  <Download className="w-5 h-5 text-white/80" />
                  <span>{tr('download')}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  onNavigate(`/channel/${encodeURIComponent(current.ownerUid)}`);
                }}
                className="w-full px-3.5 py-2.5 rounded-xl hover:bg-white/10 flex items-center gap-3 text-left cursor-pointer"
              >
                <UserRound className="w-5 h-5 text-white/80" />
                <span>{isBn ? 'চ্যানেল দেখুন' : 'View channel'}</span>
              </button>
            </div>
          </>
        )}

        {/* Comments Drawer */}
        {commentsOpen && current && (
          <>
            <div
              className="fixed inset-0 bg-black/50 z-50 md:absolute"
              onClick={(e) => {
                e.stopPropagation();
                setCommentsOpen(false);
              }}
            />
            <div
              onClick={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
              onTouchEnd={(e) => e.stopPropagation()}
              onWheel={(e) => e.stopPropagation()}
              className="fixed inset-x-0 bottom-0 h-[68dvh] max-h-[68dvh] md:absolute md:h-[62%] bg-[#161616] rounded-t-2xl flex flex-col z-50 border-t border-neutral-800 pb-safe"
            >
              <div className="flex items-center justify-between px-4 py-3 border-b border-neutral-800 shrink-0">
                <span className="font-semibold text-sm text-white">
                  {tr('comments')}{' '}
                  {current && Math.max((current.commentsCount || 0) + (commentDeltaMap[current.videoId] || 0), comments.length) > 0
                    ? `(${formatCompactNumber(
                        Math.max((current.commentsCount || 0) + (commentDeltaMap[current.videoId] || 0), comments.length)
                      )})`
                    : ''}
                </span>
                <button
                  type="button"
                  onClick={() => setCommentsOpen(false)}
                  className="w-8 h-8 rounded-full hover:bg-neutral-800 flex items-center justify-center cursor-pointer text-white"
                  aria-label="Close comments"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {comments.length === 0 ? (
                  <p className="text-xs text-neutral-400 text-center py-6">{tr('noComments')}</p>
                ) : (
                  comments.map((c) => {
                    const cMeta = resolveChannelMeta(c.authorUid, { name: c.authorName, avatarUrl: c.authorAvatar });
                    const cName = cMeta.name || c.authorName;
                    const cAvatar = cMeta.avatarUrl || c.authorAvatar || '';
                    return (
                    <div key={c.commentId} className="flex items-start gap-2.5">
                      <div className="w-7 h-7 rounded-full overflow-hidden bg-neutral-700 text-white text-xs font-bold flex items-center justify-center shrink-0">
                        {cAvatar ? (
                          <img src={cAvatar} alt={cName} className="w-full h-full object-cover" />
                        ) : (
                          cName.charAt(0).toUpperCase()
                        )}
                      </div>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="text-xs font-semibold text-neutral-300 truncate">{cName}</p>
                        <p className="text-sm text-white whitespace-pre-wrap break-words">{c.text}</p>
                      </div>
                    </div>
                    );
                  })
                )}
              </div>
              <form
                onSubmit={handlePostComment}
                className="p-3 border-t border-neutral-800 flex items-center gap-2 shrink-0 bg-[#161616]"
              >
                <input
                  ref={commentInputRef}
                  type="text"
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  onFocus={() => {
                    if (!user) {
                      commentInputRef.current?.blur();
                      openAuthModal();
                    }
                  }}
                  maxLength={1000}
                  placeholder={user ? tr('addComment') : isBn ? 'কমেন্ট করতে লগইন করুন…' : 'Sign in to comment…'}
                  className="flex-1 h-10 px-3.5 rounded-full bg-neutral-900 text-sm text-white placeholder:text-neutral-500 select-text focus:outline-none focus:ring-1 focus:ring-rose-500"
                />
                <button
                  type="submit"
                  disabled={postingComment || (Boolean(user) && !commentText.trim())}
                  className="w-10 h-10 rounded-full bg-rose-600 hover:bg-rose-700 text-white flex items-center justify-center disabled:opacity-50 cursor-pointer shrink-0"
                  aria-label="Post comment"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          </>
        )}
      </div>

      {/* Desktop Prev / Next controls */}
      <div className="hidden md:flex flex-col gap-3 ml-5">
        <button
          type="button"
          disabled={activeIdx === 0}
          onClick={goPrev}
          aria-label={isBn ? 'আগের শর্ট' : 'Previous short'}
          className="w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-30 flex items-center justify-center cursor-pointer"
        >
          <ChevronUp className="w-5 h-5" />
        </button>
        <button
          type="button"
          disabled={activeIdx >= shorts.length - 1}
          onClick={goNext}
          aria-label={isBn ? 'পরের শর্ট' : 'Next short'}
          className="w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-30 flex items-center justify-center cursor-pointer"
        >
          <ChevronDown className="w-5 h-5" />
        </button>
      </div>
    </div>
  );
};
