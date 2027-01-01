import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BadgeCheck,
  Bell,
  Bookmark,
  CornerDownRight,
  Download,
  Flag,
  Heart,
  ListPlus,
  MapPin,
  Pin,
  Send,
  Share2,
  ShieldAlert,
  SmilePlus,
  ThumbsDown,
  ThumbsUp,
  Trash2,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  increment,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { ReportModal } from '../components/ReportModal';
import { SaveToPlaylistModal } from '../components/SaveToPlaylistModal';
import { VideoCard } from '../components/VideoCard';
import { VideoPlayer, type VideoQualitySource, type VideoQualityStatus } from '../components/VideoPlayer';
import { mapChannelDoc, mapVideoDoc, tsToMs, useApp } from '../context/AppContext';
import { formatChapterTime, parseTimestampSec, parseVideoChapters } from '../lib/chapters';
import {
  recordCommentPosted,
  validateCommentSubmission,
} from '../lib/commentSpam';
import { db } from '../lib/firebase';
import { formatBytes, formatRelativeTime, formatViews } from '../lib/format';
import { getRelatedVideos } from '../lib/recommendations';
import {
  deleteServerComment,
  fetchServerChannelSubStats,
  fetchServerComments,
  postServerComment,
  toggleServerCommentHeart,
  toggleServerCommentLike,
} from '../lib/socialApi';
import { fetchVideoTrustStats, reportViewProgress } from '../lib/trustApi';
import { createPlaySessionId, flushVideoAnalytics } from '../lib/videoAnalytics';
import { applyVideoSeo } from '../lib/seo';
import { trackViralEvent } from '../lib/viralApi';
import {
  extractLiveYouTubeId,
  fetchYouTubeApiVideo,
  getVideoYouTubeId,
  getYouTubeEmbedUrl,
  isExternalChannelUid,
  isLiveYouTubeVideoId,
  isYouTubeEmbedVideo,
  searchYouTubeApiVideos,
} from '../lib/youtube';
import {
  EMOJI_REACTIONS,
  getReactionEmoji,
  isPositiveReaction,
  parseVideoReaction,
} from '../lib/reactions';
import type { Channel, NotifyMode, VideoComment, VideoReactionType, VideoRecord } from '../types/media';

interface WatchPageProps {
  videoId: string;
  onNavigate: (to: string) => void;
}

export const WatchPage: React.FC<WatchPageProps> = ({ videoId, onNavigate }) => {
  const {
    lang,
    tr,
    user,
    myChannel,
    isAdmin,
    settings,
    videos,
    watchHistory,
    isSaved,
    toggleSave,
    recordWatch,
    markAnnouncementSeen,
    subscriptions,
    isSubscribed,
    toggleSubscribe,
    updateSubscriptionNotifyMode,
    isChannelVerified,
    resolveChannelMeta,
    getViralScore,
    updateVideoMetadata,
    pushNotification,
    openMiniPlayer,
    activeWatchRef,
    patchVideoCounts,
    getVideoReaction,
    setLocalVideoReaction,
    openAuthModal,
    notify,
  } = useApp();

  const cachedVideo = useMemo(
    () => videos.find((v) => v.videoId === videoId) || null,
    // Only lookup initial cached video when videoId changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [videoId]
  );

  const [video, setVideo] = useState<VideoRecord | null>(cachedVideo);
  const [channel, setChannel] = useState<Channel | null>(null);
  const [loading, setLoading] = useState(!cachedVideo);
  const [descExpanded, setDescExpanded] = useState(false);
  const [isTheater, setIsTheater] = useState(false);
  const [autoplay, setAutoplay] = useState<boolean>(() => {
    try {
      return localStorage.getItem('twing_watch_autoplay_v1') === '1';
    } catch {
      return false;
    }
  });
  const [reaction, setReaction] = useState<VideoReactionType | null>(null);
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);
  const [comments, setComments] = useState<VideoComment[]>([]);
  const [commentText, setCommentText] = useState('');
  const [postingComment, setPostingComment] = useState(false);
  const [replyTo, setReplyTo] = useState<VideoComment | null>(null);
  const [serverSubCount, setServerSubCount] = useState(0);
  const [playlistModalOpen, setPlaylistModalOpen] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const viewCountedRef = useRef<boolean>(false);
  const viewAttemptsRef = useRef<number>(0);
  const viewVisitIdRef = useRef<number>(0);
  const watchAccumRef = useRef<number>(0);
  const pendingWatchSecRef = useRef<number>(0);
  const playSessionIdRef = useRef<string>(createPlaySessionId());
  const confirmedMinViewsRef = useRef<number>(0);
  const videoOwnerRef = useRef<string>('');
  const analyticsFlushingRef = useRef<boolean>(false);
  const reactBusyRef = useRef<boolean>(false);
  const fsCommentsRef = useRef<VideoComment[]>([]);
  const srvCommentsRef = useRef<VideoComment[]>([]);
  const pendingCommentsRef = useRef<Map<string, VideoComment>>(new Map());
  const [qualifiedViews, setQualifiedViews] = useState(0);
  const [ageConfirmedForId, setAgeConfirmedForId] = useState<string>('');
  const [seekRequest, setSeekRequest] = useState<{ sec: number; nonce: number } | null>(null);
  const [liveRelated, setLiveRelated] = useState<VideoRecord[]>([]);
  const [qualitySourcesState, setQualitySourcesState] = useState<{
    videoId: string;
    sources: VideoQualitySource[];
    status: VideoQualityStatus;
  }>({ videoId: '', sources: [], status: 'idle' });
  const [qualityRetryNonce, setQualityRetryNonce] = useState(0);
  const [isPlayerRotated, setIsPlayerRotated] = useState(false);
  const isLiveApiVideo = isLiveYouTubeVideoId(videoId);

  useEffect(() => {
    activeWatchRef.current = null;
    setIsPlayerRotated(false);
  }, [videoId, activeWatchRef]);

  useEffect(() => {
    if (video) {
      applyVideoSeo(video, Boolean(video.isShort));
    }
  }, [video]);

  // Fetch real adaptive multi-quality renditions for native uploaded videos
  useEffect(() => {
    const activeVidId = video?.videoId || '';
    if (!video || !activeVidId || isYouTubeEmbedVideo(video) || isLiveYouTubeVideoId(activeVidId)) {
      setQualitySourcesState({ videoId: activeVidId, sources: [], status: 'idle' });
      return;
    }
    const rawFid = video.videoFileId && !video.videoFileId.startsWith('yt_') ? video.videoFileId.trim() : '';
    const urlMatch = String(video.videoUrl || '').match(
      /(?:\/api\/media\/video\/|\/videos\/)([a-zA-Z0-9_-]{8,64})(?:\.(?:mp4|webm|mov|m4v|mkv)|\/|$|\?)/i
    );
    const fileId = rawFid || (urlMatch ? urlMatch[1] : '');
    if (!fileId) {
      setQualitySourcesState({ videoId: activeVidId, sources: [], status: 'idle' });
      return;
    }

    setQualitySourcesState({ videoId: activeVidId, sources: [], status: 'idle' });
    let cancelled = false;
    let pollTimer: number | null = null;
    let attempts = 0;

    const loadQualities = (isManualRetry = false) => {
      const qs = isManualRetry ? '?retry=1' : '';
      fetch(`/api/media/video/${encodeURIComponent(fileId)}/qualities${qs}`, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((data: { status?: VideoQualityStatus; sources?: VideoQualitySource[] } | null) => {
          if (cancelled || !data) return;
          const st: VideoQualityStatus = data.status || 'idle';
          const nextSources = Array.isArray(data.sources) ? data.sources : [];
          setQualitySourcesState((prev) => ({
            videoId: activeVidId,
            sources: nextSources.length > 0 ? nextSources : prev.videoId === activeVidId ? prev.sources : [],
            status: st,
          }));
          if (st === 'processing' && attempts < 24) {
            attempts += 1;
            const delayMs = attempts <= 4 ? 5_000 : 10_000;
            pollTimer = window.setTimeout(() => loadQualities(false), delayMs);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setQualitySourcesState((prev) => ({
              videoId: activeVidId,
              sources: prev.videoId === activeVidId ? prev.sources : [],
              status: 'failed',
            }));
          }
        });
    };

    loadQualities(qualityRetryNonce > 0);
    return () => {
      cancelled = true;
      if (pollTimer) window.clearTimeout(pollTimer);
    };
  }, [video?.videoId, video?.videoFileId, video?.videoUrl, qualityRetryNonce]);

  const scopedQualitySources =
    video && qualitySourcesState.videoId === video.videoId ? qualitySourcesState.sources : [];
  const scopedQualityStatus: VideoQualityStatus =
    video && qualitySourcesState.videoId === video.videoId ? qualitySourcesState.status : 'idle';

  const mergeComments = () => {
    const map = new Map<string, VideoComment>();
    fsCommentsRef.current.forEach((c) => {
      map.set(c.commentId, c);
      pendingCommentsRef.current.delete(c.commentId);
    });
    // Preserve freshly posted comments until Firestore confirms them in a snapshot
    pendingCommentsRef.current.forEach((c, id) => {
      if (!map.has(id)) map.set(id, c);
    });
    srvCommentsRef.current.forEach((c) => {
      const prev = map.get(c.commentId);
      if (!prev) {
        map.set(c.commentId, c);
      } else {
        map.set(c.commentId, {
          ...prev,
          ...c,
          likesCount: Math.max(prev.likesCount, c.likesCount),
          hearted: prev.hearted || c.hearted,
        });
      }
    });
    setComments(Array.from(map.values()).sort((a, b) => b.createdAtMs - a.createdAtMs));
  };

  const resumeSec = useMemo(() => {
    try {
      const tParam = Number(new URLSearchParams(window.location.search).get('t'));
      if (Number.isFinite(tParam) && tParam > 0) return tParam;
    } catch {
      // ignore
    }
    const h = watchHistory.find((item) => item.videoId === videoId);
    if (!h || h.durationSec <= 10 || h.progressSec >= h.durationSec * 0.95) return 0;
    return h.progressSec;
  }, [videoId, watchHistory]);

  const chapters = useMemo(
    () => parseVideoChapters(video?.description, video?.durationSec),
    [video?.description, video?.durationSec]
  );

  const jumpToSec = (sec: number) => {
    setSeekRequest({ sec, nonce: Date.now() });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const renderDescriptionText = (raw: string) => {
    const tokenRe = /(\b\d{1,2}:[0-5]\d(?::[0-5]\d)?\b|#[A-Za-z0-9_\u0980-\u09FF]+)/g;
    const parts = raw.split(tokenRe);
    return parts.map((part, idx) => {
      if (/^\d{1,2}:[0-5]\d(?::[0-5]\d)?$/.test(part)) {
        const sec = parseTimestampSec(part);
        if (sec !== null && (!video?.durationSec || sec < video.durationSec)) {
          return (
            <button
              key={`ts-${idx}`}
              type="button"
              onClick={() => jumpToSec(sec)}
              className="font-mono font-semibold text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
            >
              {part}
            </button>
          );
        }
      }
      if (/^#[A-Za-z0-9_\u0980-\u09FF]+$/.test(part)) {
        return (
          <button
            key={`ht-${idx}`}
            type="button"
            onClick={() => onNavigate(`/search?q=${encodeURIComponent(part)}`)}
            className="font-semibold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
          >
            {part}
          </button>
        );
      }
      return <React.Fragment key={`tx-${idx}`}>{part}</React.Fragment>;
    });
  };

  useEffect(() => {
    let active = true;
    const hit = videos.find((v) => v.videoId === videoId) || null;
    if (hit) {
      setVideo(hit);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setChannel(null);
    setDescExpanded(false);
    setReaction(getVideoReaction(videoId));
    setReplyTo(null);
    watchAccumRef.current = 0;
    pendingWatchSecRef.current = 0;
    viewCountedRef.current = false;
    viewAttemptsRef.current = 0;
    analyticsFlushingRef.current = false;
    viewVisitIdRef.current += 1;
    playSessionIdRef.current = createPlaySessionId();
    confirmedMinViewsRef.current = hit?.views || 0;
    videoOwnerRef.current = hit?.ownerUid || '';
    window.scrollTo({ top: 0, behavior: 'auto' });

    // Live API embed video: blocked unless explicitly enabled
    if (isLiveYouTubeVideoId(videoId)) {
      setComments([]);
      fsCommentsRef.current = [];
      srvCommentsRef.current = [];
      setLiveRelated([]);
      if (settings.youtubeEmbedsEnabled !== true) {
        setVideo(null);
        setLoading(false);
        return () => {
          active = false;
        };
      }
      const ytId = extractLiveYouTubeId(videoId);
      if (!ytId) {
        setVideo(null);
        setLoading(false);
        return () => {
          active = false;
        };
      }
      setLoading(true);
      void fetchYouTubeApiVideo(ytId).then((loaded) => {
        if (!active) return;
        setVideo(loaded);
        setLoading(false);
        if (loaded) {
          void searchYouTubeApiVideos({
            q: loaded.title.split(/\s+/).slice(0, 4).join(' '),
            category: loaded.category,
            maxResults: 10,
          }).then((rel) => {
            if (!active) return;
            setLiveRelated(rel.videos.filter((x) => x.externalVideoId !== ytId));
          });
        }
      });
      return () => {
        active = false;
      };
    }

    setLiveRelated([]);

    // Real-time Firestore listener so views, likes, dislikes & comments update live like YouTube
    let metaFetched = false;
    let unsubChannel: (() => void) | null = null;
    const unsubVideo = onSnapshot(
      doc(db, 'videos', videoId),
      async (snap) => {
        if (!active) return;
        if (!snap.exists()) {
          if (!hit) setVideo(null);
          setLoading(false);
          return;
        }
        const loaded = mapVideoDoc(snap.id, snap.data() as Record<string, unknown>);
        videoOwnerRef.current = loaded.ownerUid;
        // Keep views monotonic within the active watch visit so stale snapshots never revert 4 -> 3
        const safeViews = Math.max(loaded.views || 0, confirmedMinViewsRef.current);
        confirmedMinViewsRef.current = safeViews;
        const mergedLoaded = safeViews !== loaded.views ? { ...loaded, views: safeViews } : loaded;
        setVideo(mergedLoaded);
        patchVideoCounts(loaded.videoId, {
          views: safeViews,
          likesCount: loaded.likesCount,
          dislikesCount: loaded.dislikesCount,
          commentsCount: loaded.commentsCount,
        });
        setLoading(false);

        if (metaFetched) return;
        metaFetched = true;

        // Live listener on channel doc so subscriber count & profile edits sync immediately
        unsubChannel = onSnapshot(
          doc(db, 'channels', loaded.ownerUid),
          (chSnap) => {
            if (!active) return;
            if (chSnap.exists()) {
              setChannel(mapChannelDoc(chSnap.id, chSnap.data() as Record<string, unknown>));
            }
          },
          () => {
            // Fall back to server directory below if rules block unverified channel doc
          }
        );

        const [chSnap, subStats, trustStats] = await Promise.all([
          getDoc(doc(db, 'channels', loaded.ownerUid)).catch(() => null),
          fetchServerChannelSubStats(loaded.ownerUid),
          fetchVideoTrustStats(videoId),
        ]);
        if (active) {
          if (chSnap?.exists()) {
            setChannel(mapChannelDoc(chSnap.id, chSnap.data() as Record<string, unknown>));
          } else {
            fetch(`/api/public/channels/${encodeURIComponent(loaded.ownerUid)}?t=${Date.now()}`, {
              cache: 'no-store',
            })
              .then((r) => (r.ok ? r.json() : null))
              .then((data: { channel?: Record<string, unknown> } | null) => {
                if (!active || !data?.channel) return;
                const c = data.channel;
                setChannel({
                  uid: String(c.uid || loaded.ownerUid),
                  name: String(c.name || loaded.channelName),
                  handle: String(c.handle || loaded.channelHandle || ''),
                  description: String(c.description || ''),
                  category: c.category ? (String(c.category) as Channel['category']) : undefined,
                  avatarUrl: c.avatarUrl ? String(c.avatarUrl) : loaded.channelAvatar,
                  bannerUrl: c.bannerUrl ? String(c.bannerUrl) : undefined,
                  subscribersCount: Number(c.subscribersCount || 0),
                  videosCount: Number(c.videosCount || 0),
                  verified: Boolean(c.verified),
                  ownerVerified: Boolean(c.ownerVerified || c.verified),
                  accountType: 'channel_owner',
                  source: 'server_directory',
                });
              })
              .catch(() => {});
          }
          setServerSubCount(subStats.subscribersCount);
          if (trustStats) {
            setQualifiedViews(trustStats.qualifiedViews);
            setVideo((prev) =>
              prev && prev.videoId === videoId
                ? {
                    ...prev,
                    filterPreset: trustStats.filterPreset || prev.filterPreset,
                    overlayText: trustStats.overlayText || prev.overlayText,
                    ageRestricted: Boolean(trustStats.ageRestricted || prev.ageRestricted),
                    contentWarning: trustStats.contentWarning || prev.contentWarning,
                  }
                : prev
            );
          }
        }

        void recordWatch(loaded, 0);
        trackViralEvent(loaded.videoId, 'click');
      },
      () => {
        if (active) {
          if (!hit) setVideo(null);
          setLoading(false);
        }
      }
    );

    fsCommentsRef.current = [];
    srvCommentsRef.current = [];
    pendingCommentsRef.current.clear();
    setComments([]);

    void fetchServerComments(videoId).then((srvList) => {
      if (!active) return;
      srvCommentsRef.current = srvList;
      mergeComments();
    });

    const unsubComments = onSnapshot(
      query(collection(db, 'videos', videoId, 'comments'), orderBy('createdAt', 'desc')),
      (snap) => {
        if (!active) return;
        fsCommentsRef.current = snap.docs.map((d) => {
          const x = d.data() as Record<string, unknown>;
          return {
            commentId: String(x.commentId || d.id),
            videoId,
            parentId: x.parentId ? String(x.parentId) : undefined,
            authorUid: String(x.authorUid || ''),
            authorName: String(x.authorName || 'User'),
            authorAvatar: x.authorAvatar ? String(x.authorAvatar) : undefined,
            text: String(x.text || ''),
            likesCount: Number(x.likesCount || 0),
            hearted: Boolean(x.hearted),
            createdAtMs: tsToMs(x.createdAt),
            updatedAtMs: tsToMs(x.updatedAt),
          };
        });
        mergeComments();
      },
      () => {
        // Keep server comments visible if Firestore listener is offline/blocked
      }
    );

    return () => {
      active = false;
      unsubVideo();
      unsubComments();
      if (unsubChannel) unsubChannel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoId]);

  useEffect(() => {
    setEmojiPickerOpen(false);
    if (!user?.uid || !videoId) {
      setReaction(null);
      return;
    }
    const uid = user.uid;
    const unsub = onSnapshot(
      doc(db, 'videos', videoId, 'likes', uid),
      (snap) => {
        if (reactBusyRef.current) return;
        if (snap.exists()) {
          const r = parseVideoReaction(snap.data().reaction);
          setReaction(r);
          setLocalVideoReaction(videoId, r);
        } else {
          setReaction(null);
          setLocalVideoReaction(videoId, null);
        }
      },
      () => {}
    );
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid, videoId]);

  const upNext = useMemo(() => {
    if (!video) return videos.filter((v) => v.videoId !== videoId && !v.isShort).slice(0, 12);
    return getRelatedVideos({
      target: video,
      candidates: videos,
      watchHistory,
      subscriptions,
      getViralScore,
      maxItems: 14,
    });
  }, [getViralScore, subscriptions, video, videoId, videos, watchHistory]);

  const rootComments = useMemo(() => {
    const roots = comments.filter((c) => !c.parentId);
    if (!video?.pinnedCommentId) return roots;
    const pinned = roots.find((c) => c.commentId === video.pinnedCommentId);
    if (!pinned) return roots;
    return [pinned, ...roots.filter((c) => c.commentId !== video.pinnedCommentId)];
  }, [comments, video?.pinnedCommentId]);

  const repliesByParent = useMemo(() => {
    const map = new Map<string, VideoComment[]>();
    comments
      .filter((c) => c.parentId)
      .sort((a, b) => a.createdAtMs - b.createdAtMs)
      .forEach((r) => {
        const list = map.get(r.parentId!) || [];
        list.push(r);
        map.set(r.parentId!, list);
      });
    return map;
  }, [comments]);

  const isOwner = Boolean(user && video && user.uid === video.ownerUid);
  const currentSub = subscriptions.find((s) => s.channelUid === video?.ownerUid);

  // Flush any remaining watched seconds when leaving the video page
  useEffect(() => {
    const flushRemaining = () => {
      const rem = Math.round(pendingWatchSecRef.current);
      const ownerUid = videoOwnerRef.current;
      if (rem >= 2 && ownerUid && !isLiveApiVideo) {
        pendingWatchSecRef.current = 0;
        void flushVideoAnalytics({
          videoId,
          ownerUid,
          countView: false,
          deltaWatchSec: Math.min(60, rem),
        }).catch(() => {});
      }
    };
    window.addEventListener('pagehide', flushRemaining);
    return () => {
      window.removeEventListener('pagehide', flushRemaining);
      flushRemaining();
    };
  }, [videoId, isLiveApiVideo]);

  const handleWatchDelta = (deltaSec: number, dur: number) => {
    if (!video || (video.visibility !== 'public' && video.visibility !== 'unlisted')) return;
    if (deltaSec >= 3) trackViralEvent(video.videoId, 'watch', deltaSec);

    watchAccumRef.current += deltaSec;
    pendingWatchSecRef.current += deltaSec;
    // Count a view every time a viewer watches 10s+ (or 80% for videos shorter than 10s, min 3s)
    const minWatchSec = dur > 0 && dur < 10 ? Math.max(3, dur * 0.8) : 10;
    const shouldCountView =
      !viewCountedRef.current &&
      viewAttemptsRef.current < 3 &&
      watchAccumRef.current >= minWatchSec;
    const shouldFlushWatch = pendingWatchSecRef.current >= 8;

    if ((shouldCountView || shouldFlushWatch) && !analyticsFlushingRef.current) {
      const visitId = viewVisitIdRef.current;
      const deltaToFlush = Math.min(60, Math.round(pendingWatchSecRef.current));
      if (shouldCountView) {
        // Lock immediately for this visit and wait for Firestore commit before displaying +1
        viewCountedRef.current = true;
        viewAttemptsRef.current += 1;
      }
      pendingWatchSecRef.current = 0;
      analyticsFlushingRef.current = true;

      void flushVideoAnalytics({
        videoId: video.videoId,
        ownerUid: video.ownerUid,
        countView: shouldCountView,
        deltaWatchSec: deltaToFlush,
        knownViews: confirmedMinViewsRef.current || video.views || 0,
        knownWatchSeconds: video.watchSeconds || 0,
      })
        .then((res) => {
          if (!res || viewVisitIdRef.current !== visitId) return;
          const authoritativeViews = Math.max(res.views, confirmedMinViewsRef.current);
          confirmedMinViewsRef.current = authoritativeViews;
          setVideo((prev) =>
            prev && prev.videoId === video.videoId
              ? { ...prev, views: authoritativeViews, watchSeconds: res.watchSeconds }
              : prev
          );
          patchVideoCounts(video.videoId, { views: authoritativeViews });
        })
        .catch((err) => {
          console.warn('View analytics update failed:', video.videoId, err);
          if (viewVisitIdRef.current === visitId) {
            // Allow retries up to 3 attempts on transient network errors; never bump confirmedMinViewsRef on failure
            if (shouldCountView && viewAttemptsRef.current < 3) {
              viewCountedRef.current = false;
            }
            pendingWatchSecRef.current += deltaToFlush;
          }
        })
        .finally(() => {
          analyticsFlushingRef.current = false;
        });
    }

    // Continue reporting qualified watch time to server analytics in background
    void reportViewProgress({
      videoId: video.videoId,
      ownerUid: video.ownerUid,
      isShort: Boolean(video.isShort),
      durationSec: dur || video.durationSec || 0,
      deltaSec,
      playSessionId: playSessionIdRef.current,
    }).then((res) => {
      if (!res) return;
      setQualifiedViews((prev) => Math.max(prev, res.qualifiedViews));
    });
  };

  const handleReact = async (kind: VideoReactionType) => {
    setEmojiPickerOpen(false);
    if (!video || reactBusyRef.current) return;
    if (!user) { openAuthModal(); return; }
    if (!user.emailVerified) {
      notify(lang === 'bn' ? 'লাইক করার আগে ইমেইল ভেরিফাই করুন।' : 'Please verify your email before liking.', 'info');
      return;
    }

    reactBusyRef.current = true;
    const prevReaction = reaction;
    const prevLikes = video.likesCount;
    const prevDislikes = video.dislikesCount || 0;
    const wasPos = isPositiveReaction(prevReaction);
    const isSame = prevReaction === kind;
    const nextReaction: VideoReactionType | null = isSame ? null : kind;
    const nextPos = isPositiveReaction(nextReaction);

    let nextLikes = prevLikes;
    let nextDislikes = prevDislikes;
    if (wasPos && !nextPos) nextLikes = Math.max(0, nextLikes - 1);
    else if (!wasPos && nextPos) nextLikes += 1;
    if (prevReaction === 'dislike' && nextReaction !== 'dislike') nextDislikes = Math.max(0, nextDislikes - 1);
    else if (prevReaction !== 'dislike' && nextReaction === 'dislike') nextDislikes += 1;

    setReaction(nextReaction);
    setLocalVideoReaction(video.videoId, nextReaction);
    setVideo((prev) => (prev ? { ...prev, likesCount: nextLikes, dislikesCount: nextDislikes } : prev));
    patchVideoCounts(video.videoId, { likesCount: nextLikes, dislikesCount: nextDislikes });

    const runReactionTx = async () => {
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
          tx.update(vRef, {
            likesCount: likesNext,
            dislikesCount: dislikesNext,
            updatedAt: serverTimestamp(),
          });
          return { reaction: null as VideoReactionType | null, likesCount: likesNext, dislikesCount: dislikesNext, addedLike: false };
        }

        const kindPos = isPositiveReaction(kind);
        let likesNext = curLikes;
        let dislikesNext = curDislikes;
        if (prevSrvPos && !kindPos) likesNext = Math.max(0, likesNext - 1);
        else if (!prevSrvPos && kindPos) likesNext += 1;
        if (prevSrv === 'dislike' && kind !== 'dislike') dislikesNext = Math.max(0, dislikesNext - 1);
        else if (prevSrv !== 'dislike' && kind === 'dislike') dislikesNext += 1;

        tx.set(rRef, { uid: user.uid, reaction: kind, likedAt: serverTimestamp() });
        tx.update(vRef, {
          likesCount: likesNext,
          dislikesCount: dislikesNext,
          updatedAt: serverTimestamp(),
        });
        return { reaction: kind, likesCount: likesNext, dislikesCount: dislikesNext, addedLike: !prevSrvPos && kindPos };
      });
    };

    try {
      let txResult: { reaction: VideoReactionType | null; likesCount: number; dislikesCount: number; addedLike: boolean };
      try {
        txResult = await runReactionTx();
      } catch (firstErr) {
        const firstCode =
          typeof firstErr === 'object' && firstErr && 'code' in firstErr
            ? String((firstErr as { code?: unknown }).code || '')
            : '';
        if (firstCode === 'permission-denied') {
          await user.getIdToken(true).catch(() => {});
          txResult = await runReactionTx();
        } else {
          throw firstErr;
        }
      }

      setReaction(txResult.reaction);
      setLocalVideoReaction(video.videoId, txResult.reaction);
      setVideo((prev) =>
        prev ? { ...prev, likesCount: txResult.likesCount, dislikesCount: txResult.dislikesCount } : prev
      );
      patchVideoCounts(video.videoId, { likesCount: txResult.likesCount, dislikesCount: txResult.dislikesCount });

      if (txResult.addedLike) {
        void pushNotification(video.ownerUid, {
          type: 'like',
          title: `${myChannel?.name || user.displayName || 'Someone'} reacted to "${video.title.slice(0, 60)}"`,
          link: `/watch/${video.videoId}`,
        });
      }
    } catch (err) {
      const code = typeof err === 'object' && err && 'code' in err ? String((err as { code?: unknown }).code || '') : '';
      console.warn('Reaction update failed:', code || err);
      setReaction(prevReaction);
      setLocalVideoReaction(video.videoId, prevReaction);
      setVideo((prev) => (prev ? { ...prev, likesCount: prevLikes, dislikesCount: prevDislikes } : prev));
      patchVideoCounts(video.videoId, { likesCount: prevLikes, dislikesCount: prevDislikes });
      notify(
        code === 'permission-denied'
          ? lang === 'bn'
            ? 'রিয়েক্ট পারমিশন পাওয়া যায়নি। লগআউট করে আবার লগইন করুন।'
            : 'Permission denied updating reaction. Please sign out and sign in again.'
          : lang === 'bn'
            ? 'রিয়েক্ট আপডেট করা যায়নি, আবার চেষ্টা করুন।'
            : 'Could not update reaction. Please try again.',
        'error'
      );
    } finally {
      reactBusyRef.current = false;
    }
  };

  const handlePostComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!video || postingComment) return;
    if (!user) { openAuthModal(); return; }
    if (!user.emailVerified) {
      notify(lang === 'bn' ? 'কমেন্ট করার আগে ইমেইল ভেরিফাই করুন।' : 'Please verify your email before posting a comment.', 'info');
      return;
    }
    const check = validateCommentSubmission({
      videoId: video.videoId,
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
      const parentId = replyTo?.parentId || replyTo?.commentId || '';
      const authorName = (myChannel?.name || user.displayName || 'Creator').trim().slice(0, 80) || 'Creator';
      const rawAvatar = (myChannel?.avatarUrl || user.photoURL || '').trim().slice(0, 500);
      const authorAvatar = /^(?:\/api\/media\/|https?:\/\/|\/src\/assets\/)/.test(rawAvatar) ? rawAvatar : '';

      // Persist permanently in Firebase Firestore first so comments never vanish on server restart
      await setDoc(doc(db, 'videos', video.videoId, 'comments', commentId), {
        commentId,
        videoId: video.videoId,
        parentId,
        authorUid: user.uid,
        authorName,
        authorAvatar,
        text,
        likesCount: 0,
        hearted: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      recordCommentPosted(video.videoId, user.uid, text);

      const savedComment: VideoComment = {
        commentId,
        videoId: video.videoId,
        parentId: parentId || undefined,
        authorUid: user.uid,
        authorName,
        authorAvatar: authorAvatar || undefined,
        text,
        likesCount: 0,
        hearted: false,
        createdAtMs: Date.now(),
        updatedAtMs: Date.now(),
      };

      pendingCommentsRef.current.set(commentId, savedComment);
      fsCommentsRef.current = [savedComment, ...fsCommentsRef.current.filter((c) => c.commentId !== commentId)];
      mergeComments();
      const nextCommentCount = (video.commentsCount || 0) + 1;
      setVideo((prev) => (prev ? { ...prev, commentsCount: nextCommentCount } : prev));
      patchVideoCounts(video.videoId, { commentsCount: nextCommentCount });
      setCommentText('');
      const prevReply = replyTo;
      setReplyTo(null);

      // Update comment counter and server mirror best-effort
      void updateDoc(doc(db, 'videos', video.videoId), {
        commentsCount: increment(1),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
      void postServerComment(video.videoId, {
        commentId,
        parentId: parentId || undefined,
        authorName,
        authorAvatar,
        text,
      }).catch(() => {});

      if (prevReply) {
        void pushNotification(prevReply.authorUid, {
          type: 'reply',
          title: `${authorName} replied to your comment`,
          link: `/watch/${video.videoId}`,
        });
      } else {
        void pushNotification(video.ownerUid, {
          type: 'comment',
          title: `${authorName} commented on "${video.title.slice(0, 60)}"`,
          link: `/watch/${video.videoId}`,
        });
      }
      notify(lang === 'bn' ? 'কমেন্ট পোস্ট হয়েছে!' : 'Comment posted!', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not post comment.', 'error');
    } finally {
      setPostingComment(false);
    }
  };

  const handleLikeComment = async (comment: VideoComment) => {
    if (!user) { openAuthModal(); return; }
    if (!user.emailVerified) {
      notify(lang === 'bn' ? 'কমেন্ট লাইক করার আগে ইমেইল ভেরিফাই করুন।' : 'Please verify your email before liking comments.', 'info');
      return;
    }
    try {
      const cRef = doc(db, 'videos', videoId, 'comments', comment.commentId);
      const lRef = doc(db, 'videos', videoId, 'comments', comment.commentId, 'likes', user.uid);
      const txRes = await runTransaction(db, async (tx) => {
        const [cSnap, lSnap] = await Promise.all([tx.get(cRef), tx.get(lRef)]);
        if (!cSnap.exists()) throw new Error('Comment not found');
        const curLikes = Number(cSnap.data().likesCount || 0);
        if (lSnap.exists()) {
          const next = Math.max(0, curLikes - 1);
          tx.delete(lRef);
          tx.update(cRef, { likesCount: next, updatedAt: serverTimestamp() });
          return { likesCount: next };
        }
        const next = curLikes + 1;
        tx.set(lRef, { uid: user.uid, likedAt: serverTimestamp() });
        tx.update(cRef, { likesCount: next, updatedAt: serverTimestamp() });
        return { likesCount: next };
      });
      const nextLikes = txRes.likesCount;
      fsCommentsRef.current = fsCommentsRef.current.map((c) =>
        c.commentId === comment.commentId ? { ...c, likesCount: nextLikes } : c
      );
      srvCommentsRef.current = srvCommentsRef.current.map((c) =>
        c.commentId === comment.commentId ? { ...c, likesCount: nextLikes } : c
      );
      setComments((prev) =>
        prev.map((c) => (c.commentId === comment.commentId ? { ...c, likesCount: nextLikes } : c))
      );
      void toggleServerCommentLike(videoId, comment.commentId).catch(() => {});
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not like comment.', 'error');
    }
  };

  const handleHeartComment = async (comment: VideoComment) => {
    if (!isOwner) return;
    try {
      const nextHeart = !comment.hearted;
      await updateDoc(doc(db, 'videos', videoId, 'comments', comment.commentId), {
        hearted: nextHeart,
        updatedAt: serverTimestamp(),
      });
      fsCommentsRef.current = fsCommentsRef.current.map((c) =>
        c.commentId === comment.commentId ? { ...c, hearted: nextHeart } : c
      );
      srvCommentsRef.current = srvCommentsRef.current.map((c) =>
        c.commentId === comment.commentId ? { ...c, hearted: nextHeart } : c
      );
      setComments((prev) =>
        prev.map((c) => (c.commentId === comment.commentId ? { ...c, hearted: nextHeart } : c))
      );
      void toggleServerCommentHeart(videoId, comment.commentId).catch(() => {});
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not update heart.', 'error');
    }
  };

  const handlePinComment = async (comment: VideoComment) => {
    if (!isOwner || !video) return;
    const nextPin = video.pinnedCommentId === comment.commentId ? '' : comment.commentId;
    await updateVideoMetadata(video.videoId, { pinnedCommentId: nextPin });
    setVideo((prev) => (prev ? { ...prev, pinnedCommentId: nextPin || undefined } : prev));
  };

  const handleDeleteComment = async (comment: VideoComment) => {
    if (!user) return;
    try {
      const childReplies = comments.filter((c) => c.parentId === comment.commentId);
      const deletableReplies = childReplies
        .filter((r) => isOwner || r.authorUid === user.uid)
        .slice(0, 49);
      const batch = writeBatch(db);
      batch.delete(doc(db, 'videos', videoId, 'comments', comment.commentId));
      deletableReplies.forEach((r) => {
        batch.delete(doc(db, 'videos', videoId, 'comments', r.commentId));
      });
      await batch.commit();

      const removedIds = new Set<string>([comment.commentId, ...deletableReplies.map((r) => r.commentId)]);
      const removedCount = Math.min(50, removedIds.size);
      fsCommentsRef.current = fsCommentsRef.current.filter((c) => !removedIds.has(c.commentId));
      srvCommentsRef.current = srvCommentsRef.current.filter((c) => !removedIds.has(c.commentId));
      setComments((prev) => prev.filter((c) => !removedIds.has(c.commentId)));

      const nextCount = Math.max(0, (video?.commentsCount || 0) - removedCount);
      setVideo((prev) => (prev ? { ...prev, commentsCount: nextCount } : prev));
      patchVideoCounts(videoId, { commentsCount: nextCount });
      void updateDoc(doc(db, 'videos', videoId), {
        commentsCount: increment(isOwner ? -removedCount : -1),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
      void deleteServerComment(videoId, comment.commentId).catch(() => {});
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not delete comment.', 'error');
    }
  };

  if (loading) {
    return (
      <div className="max-w-[1440px] mx-auto px-3 sm:px-6 py-6 grid grid-cols-1 md:grid-cols-3 gap-6 animate-pulse">
        <div className="md:col-span-2 aspect-video rounded-2xl bg-neutral-200 dark:bg-neutral-800" />
        <div className="space-y-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-20 rounded-xl bg-neutral-200 dark:bg-neutral-800" />
          ))}
        </div>
      </div>
    );
  }

  if (!video) {
    return (
      <div className="py-24 text-center space-y-4">
        <p className="text-neutral-500">{tr('videoNotFound')}</p>
        <button type="button" onClick={() => onNavigate('/')} className="h-10 px-5 rounded-full bg-rose-600 text-white text-sm font-semibold cursor-pointer">
          {tr('navHome')}
        </button>
      </div>
    );
  }

  const isEmbedVideo = isYouTubeEmbedVideo(video);
  const embedYtId = isEmbedVideo ? getVideoYouTubeId(video) : null;
  const embedSrc = embedYtId ? getYouTubeEmbedUrl(embedYtId) : '';
  if (isEmbedVideo && settings.youtubeEmbedsEnabled !== true && !isAdmin) {
    return (
      <div className="py-24 text-center space-y-4">
        <p className="text-neutral-500">{tr('videoNotFound')}</p>
        <button type="button" onClick={() => onNavigate('/')} className="h-10 px-5 rounded-full bg-rose-600 text-white text-sm font-semibold cursor-pointer">
          {tr('navHome')}
        </button>
      </div>
    );
  }

  const saved = isSaved(video.videoId);
  const subbed = isSubscribed(video.ownerUid);
  const liveVideoChannel = resolveChannelMeta(video.ownerUid, {
    name: channel?.name || video.channelName,
    handle: channel?.handle || video.channelHandle,
    avatarUrl: channel?.avatarUrl || video.channelAvatar,
  });
  const liveChannelName = channel?.name || liveVideoChannel.name || video.channelName;
  const liveChannelAvatar = channel?.avatarUrl ?? (liveVideoChannel.avatarUrl || video.channelAvatar || '');
  const displaySubscribers =
    channel && channel.source !== 'server_directory'
      ? Math.max(0, channel.subscribersCount || 0)
      : Math.max(0, channel?.subscribersCount ?? serverSubCount);

  const toggleAutoplayPref = () => {
    setAutoplay((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('twing_watch_autoplay_v1', next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };

  const renderComment = (c: VideoComment, isReply = false) => {
    const authorMeta = resolveChannelMeta(c.authorUid, { name: c.authorName, avatarUrl: c.authorAvatar });
    const authorName = authorMeta.name || c.authorName;
    const authorAvatar = authorMeta.avatarUrl || c.authorAvatar || '';
    return (
    <div key={c.commentId} className={`flex gap-3 ${isReply ? 'ml-10 mt-2.5' : ''}`}>
      <div className={`${isReply ? 'w-7 h-7' : 'w-9 h-9'} rounded-full overflow-hidden bg-neutral-200 dark:bg-neutral-800 shrink-0 flex items-center justify-center text-xs font-bold`}>
        {authorAvatar ? <img src={authorAvatar} alt={authorName} className="w-full h-full object-cover" /> : authorName.charAt(0).toUpperCase()}
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-semibold">{authorName}</span>
          <span className="text-[11px] text-neutral-500">{formatRelativeTime(c.createdAtMs, lang)}</span>
          {video.pinnedCommentId === c.commentId && (
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-rose-600">
              <Pin className="w-3 h-3" /> {tr('pinned')}
            </span>
          )}
        </div>
        <p className="text-sm mt-0.5 whitespace-pre-wrap break-words">{c.text}</p>
        <div className="flex items-center gap-3 mt-1.5 text-xs text-neutral-500">
          <button type="button" onClick={() => void handleLikeComment(c)} className="inline-flex items-center gap-1 hover:text-neutral-900 dark:hover:text-white cursor-pointer">
            <ThumbsUp className="w-3.5 h-3.5" />
            <span>{c.likesCount > 0 ? c.likesCount : ''}</span>
          </button>
          {!isReply && (
            <button type="button" onClick={() => setReplyTo(c)} className="inline-flex items-center gap-1 hover:text-neutral-900 dark:hover:text-white cursor-pointer">
              <CornerDownRight className="w-3.5 h-3.5" />
              {tr('reply')}
            </button>
          )}
          {isOwner && (
            <button
              type="button"
              onClick={() => void handleHeartComment(c)}
              className={`inline-flex items-center gap-1 cursor-pointer ${c.hearted ? 'text-rose-600' : 'hover:text-rose-600'}`}
              title="Creator heart"
            >
              <Heart className="w-3.5 h-3.5" fill={c.hearted ? 'currentColor' : 'none'} />
            </button>
          )}
          {!isOwner && c.hearted && <Heart className="w-3.5 h-3.5 text-rose-600" fill="currentColor" />}
          {isOwner && !isReply && (
            <button type="button" onClick={() => void handlePinComment(c)} className="hover:text-neutral-900 dark:hover:text-white cursor-pointer">
              {video.pinnedCommentId === c.commentId ? tr('unpinComment') : tr('pinComment')}
            </button>
          )}
          {(user?.uid === c.authorUid || isOwner || isAdmin) && (
            <button type="button" onClick={() => void handleDeleteComment(c)} className="hover:text-rose-600 cursor-pointer">
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        {!isReply && (repliesByParent.get(c.commentId) || []).map((r) => renderComment(r, true))}
      </div>
    </div>
    );
  };

  return (
    <div className="w-full">
      {playlistModalOpen && <SaveToPlaylistModal video={video} onClose={() => setPlaylistModalOpen(false)} />}
      {reportModalOpen && (
        <ReportModal
          targetType="video"
          targetId={video.videoId}
          targetTitle={video.title}
          onClose={() => setReportModalOpen(false)}
        />
      )}

      {isTheater && (
        <div className={isPlayerRotated ? 'fixed inset-0 z-[100] w-screen h-[100dvh] bg-black' : 'sticky top-14 z-30 w-full bg-black'}>
          {video.ageRestricted && ageConfirmedForId !== video.videoId ? (
            <div className="aspect-video max-h-[75vh] w-full flex flex-col items-center justify-center bg-neutral-950 text-white p-6 text-center gap-3">
              <ShieldAlert className="w-11 h-11 text-amber-400" />
              <h2 className="text-lg font-bold">
                {lang === 'bn' ? '১৮+ / সংবেদনশীল দৃশ্য সতর্কতা' : '18+ / Content Advisory'}
              </h2>
              <p className="text-xs sm:text-sm text-neutral-300 max-w-md leading-relaxed">
                {video.contentWarning ||
                  (lang === 'bn'
                    ? 'এই নাটক/সিনেমা/ভিডিওতে কিছুটা তীব্র, ভয়ের বা সংবেদনশীল দৃশ্য থাকতে পারে।'
                    : 'This drama, movie, or video may contain intense, scary, or mature scenes.')}
              </p>
              <div className="flex flex-wrap gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAgeConfirmedForId(video.videoId)}
                  className="h-10 px-5 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-xs sm:text-sm font-semibold cursor-pointer"
                >
                  {lang === 'bn' ? 'আমি বুঝেছি, ভিডিওটি দেখুন (১৮+)' : 'I understand, watch video (18+)'}
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('/')}
                  className="h-10 px-5 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs sm:text-sm font-semibold cursor-pointer"
                >
                  {lang === 'bn' ? 'ফিরে যান' : 'Go back'}
                </button>
              </div>
            </div>
          ) : isEmbedVideo && embedSrc ? (
            <div className="relative w-full aspect-video max-h-[75vh] bg-black">
              <iframe
                key={video.videoId}
                src={embedSrc}
                title={video.title}
                className="w-full h-full border-0"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowFullScreen
                referrerPolicy="strict-origin-when-cross-origin"
              />
            </div>
          ) : (
            <VideoPlayer
              key={video.videoId}
              src={video.videoUrl}
              sources={scopedQualitySources}
              qualityStatus={scopedQualityStatus}
              onRetryQualities={() => setQualityRetryNonce((n) => n + 1)}
              onRotatedChange={setIsPlayerRotated}
              poster={video.thumbnailUrl}
              title={video.title}
              channelName={liveChannelName}
              subtitleUrl={video.subtitleUrl}
              startAtSec={resumeSec}
              isTheater
              autoplay={autoplay}
              onToggleAutoplay={toggleAutoplayPref}
              lang={lang}
              canReupload={isOwner || isAdmin}
              filterPreset={video.filterPreset}
              overlayText={video.overlayText}
              chapters={chapters}
              seekRequest={seekRequest}
              onReupload={() => onNavigate('/upload')}
              onToggleTheater={() => setIsTheater(false)}
              onMinimize={(sec) => {
                activeWatchRef.current = null;
                openMiniPlayer(video, sec);
                onNavigate('/');
              }}
              onPlaybackState={({ playing, currentTime }) => {
                activeWatchRef.current = playing ? { video, currentTime, playing: true } : null;
              }}
              onProgress={(sec) => void recordWatch(video, sec)}
              onWatchTimeDelta={handleWatchDelta}
              onEnded={() => {
                markAnnouncementSeen(video.videoId);
                trackViralEvent(video.videoId, 'complete');
                if (autoplay && upNext.length > 0) onNavigate(`/watch/${encodeURIComponent(upNext[0].videoId)}`);
              }}
            />
          )}
        </div>
      )}

      <div className="max-w-[1480px] mx-auto px-0 md:px-6 py-0 md:py-5 grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="md:col-span-2 space-y-4">
          {!isTheater && (
            <div className={isPlayerRotated ? 'fixed inset-0 z-[100] w-screen h-[100dvh] bg-black' : 'sticky top-14 z-30 md:static bg-black md:rounded-xl md:overflow-hidden'}>
              {video.ageRestricted && ageConfirmedForId !== video.videoId ? (
                <div className="aspect-video md:rounded-2xl w-full flex flex-col items-center justify-center bg-neutral-950 text-white p-6 text-center gap-3">
                  <ShieldAlert className="w-11 h-11 text-amber-400" />
                  <h2 className="text-lg font-bold">
                    {lang === 'bn' ? '১৮+ / সংবেদনশীল দৃশ্য সতর্কতা' : '18+ / Content Advisory'}
                  </h2>
                  <p className="text-xs sm:text-sm text-neutral-300 max-w-md leading-relaxed">
                    {video.contentWarning ||
                      (lang === 'bn'
                        ? 'এই নাটক/সিনেমা/ভিডিওতে কিছুটা তীব্র, ভয়ের বা সংবেদনশীল দৃশ্য থাকতে পারে।'
                        : 'This drama, movie, or video may contain intense, scary, or mature scenes.')}
                  </p>
                  <div className="flex flex-wrap gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setAgeConfirmedForId(video.videoId)}
                      className="h-10 px-5 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-xs sm:text-sm font-semibold cursor-pointer"
                    >
                      {lang === 'bn' ? 'আমি বুঝেছি, ভিডিওটি দেখুন (১৮+)' : 'I understand, watch video (18+)'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('/')}
                      className="h-10 px-5 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs sm:text-sm font-semibold cursor-pointer"
                    >
                      {lang === 'bn' ? 'ফিরে যান' : 'Go back'}
                    </button>
                  </div>
                </div>
              ) : isEmbedVideo && embedSrc ? (
                <div className="relative w-full aspect-video bg-black">
                  <iframe
                    key={video.videoId}
                    src={embedSrc}
                    title={video.title}
                    className="w-full h-full border-0"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                    allowFullScreen
                    referrerPolicy="strict-origin-when-cross-origin"
                  />
                </div>
              ) : (
                <VideoPlayer
                  key={video.videoId}
                  src={video.videoUrl}
                  sources={scopedQualitySources}
                  qualityStatus={scopedQualityStatus}
                  onRetryQualities={() => setQualityRetryNonce((n) => n + 1)}
                  onRotatedChange={setIsPlayerRotated}
                  poster={video.thumbnailUrl}
                  title={video.title}
                  channelName={liveChannelName}
                  subtitleUrl={video.subtitleUrl}
                  startAtSec={resumeSec}
                  isTheater={false}
                  autoplay={autoplay}
                  onToggleAutoplay={toggleAutoplayPref}
                  lang={lang}
                  canReupload={isOwner || isAdmin}
                  filterPreset={video.filterPreset}
                  overlayText={video.overlayText}
                  chapters={chapters}
                  seekRequest={seekRequest}
                  onReupload={() => onNavigate('/upload')}
                  onToggleTheater={() => setIsTheater(true)}
                  onMinimize={(sec) => {
                    activeWatchRef.current = null;
                    openMiniPlayer(video, sec);
                    onNavigate('/');
                  }}
                  onPlaybackState={({ playing, currentTime }) => {
                    activeWatchRef.current = playing ? { video, currentTime, playing: true } : null;
                  }}
                  onProgress={(sec) => void recordWatch(video, sec)}
                  onWatchTimeDelta={handleWatchDelta}
                  onEnded={() => {
                    markAnnouncementSeen(video.videoId);
                    trackViralEvent(video.videoId, 'complete');
                    if (autoplay && upNext.length > 0) onNavigate(`/watch/${encodeURIComponent(upNext[0].videoId)}`);
                  }}
                />
              )}
            </div>
          )}

          <div className="px-3 md:px-0 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <h1 className="text-lg sm:text-xl font-bold leading-snug">{video.title}</h1>
              <div className="flex items-center gap-1.5 shrink-0">
                {video.ageRestricted && (
                  <span className="rounded-md bg-amber-500/20 text-amber-700 dark:text-amber-300 px-2 py-0.5 text-[11px] font-bold">
                    18+
                  </span>
                )}
                {video.visibility !== 'public' && (
                  <span className="rounded-md bg-neutral-200 dark:bg-neutral-800 px-2 py-0.5 text-[11px] font-semibold">
                    {video.visibility === 'private' ? tr('privateBadge') : tr('unlistedBadge')}
                  </span>
                )}
              </div>
            </div>

            {/* Channel + Engagement Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() =>
                    isExternalChannelUid(video.ownerUid)
                      ? onNavigate(`/search?q=${encodeURIComponent(liveChannelName)}`)
                      : onNavigate(`/channel/${encodeURIComponent(video.ownerUid)}`)
                  }
                  className="w-10 h-10 rounded-full overflow-hidden bg-rose-600 text-white font-bold flex items-center justify-center shrink-0 cursor-pointer"
                >
                  {liveChannelAvatar ? (
                    <img src={liveChannelAvatar} alt={liveChannelName} className="w-full h-full object-cover" />
                  ) : (
                    liveChannelName.charAt(0).toUpperCase()
                  )}
                </button>
                <div className="min-w-0">
                  <button
                    type="button"
                    onClick={() =>
                      isExternalChannelUid(video.ownerUid)
                        ? onNavigate(`/search?q=${encodeURIComponent(liveChannelName)}`)
                        : onNavigate(`/channel/${encodeURIComponent(video.ownerUid)}`)
                    }
                    className="font-semibold text-sm flex items-center gap-1 hover:underline truncate cursor-pointer"
                  >
                    {liveChannelName}
                    {!isExternalChannelUid(video.ownerUid) && Boolean(channel?.verified || isChannelVerified(video.ownerUid)) && (
                      <BadgeCheck className="w-4 h-4 text-sky-500 shrink-0" />
                    )}
                  </button>
                  {!isLiveApiVideo && (
                    <p className="text-xs text-neutral-500">{displaySubscribers} {tr('subscribers')}</p>
                  )}
                </div>

                {!isOwner && !isLiveApiVideo && (
                  <div className="flex items-center gap-1.5 relative shrink-0">
                    <button
                      type="button"
                      onClick={async () => {
                        const prevCount = displaySubscribers;
                        const optimisticNext = Math.max(0, prevCount + (subbed ? -1 : 1));
                        if (user && user.emailVerified) {
                          setServerSubCount(optimisticNext);
                          setChannel((prev) => (prev ? { ...prev, subscribersCount: optimisticNext } : prev));
                        }
                        const res = await toggleSubscribe({
                          uid: video.ownerUid,
                          name: liveChannelName,
                          avatarUrl: liveChannelAvatar || undefined,
                        });
                        if (res) {
                          setServerSubCount(res.subscribersCount);
                          setChannel((prev) =>
                            prev ? { ...prev, subscribersCount: res.subscribersCount } : prev
                          );
                        } else {
                          setServerSubCount(prevCount);
                          setChannel((prev) =>
                            prev ? { ...prev, subscribersCount: prevCount } : prev
                          );
                        }
                      }}
                      className={`shrink-0 whitespace-nowrap h-9 px-4 rounded-full text-xs sm:text-sm font-semibold cursor-pointer transition ${
                        subbed
                          ? 'bg-neutral-200 dark:bg-neutral-800 text-neutral-900 dark:text-white'
                          : 'bg-neutral-950 dark:bg-white text-white dark:text-neutral-950'
                      }`}
                    >
                      {subbed ? tr('subscribed') : tr('subscribe')}
                    </button>
                    {subbed && (
                      <>
                        <button
                          type="button"
                          onClick={() => setBellOpen((v) => !v)}
                          className="w-9 h-9 rounded-full bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center cursor-pointer"
                          title={tr('notifications')}
                        >
                          <Bell className={`w-4 h-4 ${currentSub?.notifyMode === 'all' ? 'text-rose-600' : ''}`} />
                        </button>
                        {bellOpen && (
                          <div className="absolute left-0 top-11 z-30 w-44 rounded-xl bg-white dark:bg-[#1a1a1a] border border-neutral-200 dark:border-neutral-800 shadow-xl py-1 text-xs">
                            {(['all', 'personalized', 'none'] as NotifyMode[]).map((mode) => (
                              <button
                                key={mode}
                                type="button"
                                onClick={() => {
                                  void updateSubscriptionNotifyMode(video.ownerUid, mode);
                                  setBellOpen(false);
                                }}
                                className={`w-full text-left px-3 py-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 capitalize cursor-pointer ${
                                  currentSub?.notifyMode === mode ? 'font-bold text-rose-600' : ''
                                }`}
                              >
                                {mode}
                              </button>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                {!isLiveApiVideo && (
                  <>
                    <div className="relative inline-flex items-center rounded-full bg-neutral-100 dark:bg-neutral-800 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleReact(isPositiveReaction(reaction) ? reaction! : 'like')}
                        className={`inline-flex items-center gap-1.5 h-9 px-3.5 rounded-l-full text-xs font-semibold cursor-pointer ${
                          isPositiveReaction(reaction) ? 'bg-rose-600 text-white' : 'hover:bg-neutral-200 dark:hover:bg-neutral-700'
                        }`}
                      >
                        {getReactionEmoji(reaction) ? (
                          <span className="text-base leading-none">{getReactionEmoji(reaction)}</span>
                        ) : (
                          <ThumbsUp className="w-4 h-4" />
                        )}
                        {video.likesCount}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEmojiPickerOpen((v) => !v)}
                        className="inline-flex items-center h-9 px-2.5 border-l border-neutral-200 dark:border-neutral-700 hover:bg-neutral-200 dark:hover:bg-neutral-700 cursor-pointer"
                        aria-label={lang === 'bn' ? 'ইমোজি রিয়েক্ট' : 'React with emoji'}
                      >
                        <SmilePlus className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleReact('dislike')}
                        className={`inline-flex items-center h-9 px-3 rounded-r-full border-l border-neutral-200 dark:border-neutral-700 cursor-pointer ${
                          reaction === 'dislike' ? 'bg-neutral-700 text-white' : 'hover:bg-neutral-200 dark:hover:bg-neutral-700'
                        }`}
                        aria-label={tr('dislike')}
                      >
                        <ThumbsDown className="w-4 h-4" />
                      </button>
                      {emojiPickerOpen && (
                        <div className="absolute left-0 -top-12 z-40 flex items-center gap-1 rounded-full bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 shadow-xl px-2 py-1">
                          {EMOJI_REACTIONS.map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => void handleReact(opt.id)}
                              title={lang === 'bn' ? opt.labelBn : opt.labelEn}
                              className={`w-8 h-8 rounded-full flex items-center justify-center text-lg hover:scale-125 transition cursor-pointer ${
                                reaction === opt.id ? 'bg-rose-100 dark:bg-rose-900/50 scale-110' : ''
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
                      onClick={() => void toggleSave(video)}
                      className={`inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full text-xs font-semibold shrink-0 cursor-pointer ${
                        saved ? 'bg-rose-600 text-white' : 'bg-neutral-100 dark:bg-neutral-800'
                      }`}
                    >
                      <Bookmark className="w-4 h-4" fill={saved ? 'currentColor' : 'none'} />
                      {saved ? tr('saved') : tr('save')}
                    </button>

                    <button
                      type="button"
                      onClick={() => setPlaylistModalOpen(true)}
                      className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-neutral-100 dark:bg-neutral-800 text-xs font-semibold shrink-0 cursor-pointer"
                    >
                      <ListPlus className="w-4 h-4" />
                      {tr('saveToPlaylist')}
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={async () => {
                    const url = `${window.location.origin}/watch/${encodeURIComponent(video.videoId)}`;
                    await navigator.clipboard.writeText(url).catch(() => {});
                    trackViralEvent(video.videoId, 'share');
                    notify(tr('copiedLink'), 'success');
                  }}
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-neutral-100 dark:bg-neutral-800 text-xs font-semibold shrink-0 cursor-pointer"
                >
                  <Share2 className="w-4 h-4" />
                  {tr('share')}
                </button>

                {video.allowDownload && !isEmbedVideo && (
                  <a
                    href={`${video.videoUrl}?download=1&filename=${encodeURIComponent(video.title)}`}
                    download={`${video.title}.mp4`}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-neutral-100 dark:bg-neutral-800 text-xs font-semibold shrink-0"
                  >
                    <Download className="w-4 h-4" />
                    {tr('download')}
                  </a>
                )}

                <button
                  type="button"
                  onClick={() => setReportModalOpen(true)}
                  className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-neutral-100 dark:bg-neutral-800 shrink-0 cursor-pointer"
                  title={tr('report')}
                >
                  <Flag className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Description Box */}
            <div className="rounded-2xl bg-neutral-100 dark:bg-[#1a1a1a] p-4 space-y-2 text-sm">
              <p className="font-semibold text-xs text-neutral-700 dark:text-neutral-300 tabular-nums">
                {formatViews(Math.max(video.views, qualifiedViews), lang)} · {formatRelativeTime(video.createdAtMs, lang)}{!isEmbedVideo ? ` · ${formatBytes(video.fileSizeBytes)}` : ''}
              </p>
              <p className={`whitespace-pre-wrap leading-relaxed ${descExpanded ? '' : 'line-clamp-3'}`}>
                {video.description ? renderDescriptionText(video.description) : tr('descPlaceholder')}
              </p>
              {chapters.length >= 2 && (
                <div className="pt-2 space-y-1.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">
                    {lang === 'bn' ? 'চ্যাপ্টার' : 'Chapters'}
                  </p>
                  <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
                    {chapters.map((ch) => (
                      <button
                        key={ch.timeSec}
                        type="button"
                        onClick={() => jumpToSec(ch.timeSec)}
                        className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 hover:border-rose-500 text-xs cursor-pointer transition-colors"
                      >
                        <span className="font-mono font-semibold text-sky-600 dark:text-sky-400">
                          {formatChapterTime(ch.timeSec)}
                        </span>
                        <span className="max-w-[140px] truncate font-medium">{ch.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {(video.tags.length > 0 || video.location) && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {video.location && (
                    <button
                      type="button"
                      onClick={() => onNavigate(`/search?location=${encodeURIComponent(video.location || '')}`)}
                      className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-neutral-200/80 dark:bg-neutral-800 text-[11px] font-medium text-neutral-700 dark:text-neutral-200 hover:bg-neutral-300 dark:hover:bg-neutral-700 cursor-pointer"
                    >
                      <MapPin className="w-3 h-3 text-emerald-600 shrink-0" />
                      <span>{video.location}</span>
                    </button>
                  )}
                  {video.tags.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => onNavigate(`/search?tag=${encodeURIComponent(tag)}`)}
                      className="text-xs font-medium text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                    >
                      #{tag}
                    </button>
                  ))}
                </div>
              )}
              {video.description.length > 140 && (
                <button type="button" onClick={() => setDescExpanded((v) => !v)} className="text-xs font-semibold hover:underline cursor-pointer">
                  {descExpanded ? tr('showLess') : tr('showMore')}
                </button>
              )}
            </div>

            {/* Comments Section (native/saved videos) */}
            {!isLiveApiVideo && (
              <section className="pt-2 space-y-4">
                <h2 className="text-base font-bold">{comments.length} {tr('comments')}</h2>
                <form onSubmit={handlePostComment} className="space-y-2">
                  {replyTo && (
                    <div className="flex items-center justify-between text-xs bg-neutral-100 dark:bg-neutral-800 px-3 py-1.5 rounded-lg">
                      <span>{tr('reply')} → <strong>{replyTo.authorName}</strong></span>
                      <button type="button" onClick={() => setReplyTo(null)} className="underline cursor-pointer">{tr('cancel')}</button>
                    </div>
                  )}
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={commentText}
                      onChange={(e) => setCommentText(e.target.value)}
                      placeholder={tr('addComment')}
                      maxLength={1000}
                      className="flex-1 h-10 px-4 rounded-full bg-neutral-100 dark:bg-[#1a1a1a] text-sm focus:outline-none focus:ring-2 focus:ring-rose-500"
                    />
                    <button type="submit" disabled={postingComment} className="h-10 px-4 rounded-full bg-rose-600 text-white text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60">
                      <Send className="w-4 h-4" />
                      <span className="hidden sm:inline">{tr('postComment')}</span>
                    </button>
                  </div>
                </form>

                <div className="space-y-4 pt-2">
                  {rootComments.length === 0 ? (
                    <p className="text-sm text-neutral-500">{tr('noComments')}</p>
                  ) : (
                    rootComments.map((c) => renderComment(c))
                  )}
                </div>
              </section>
            )}
          </div>
        </div>

        {/* Up Next Rail */}
        <aside className="px-3 md:px-0 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold">{tr('upNext')}</h2>
            <label className="inline-flex items-center gap-2 text-xs text-neutral-500 cursor-pointer">
              <span>{tr('autoPlay')}</span>
              <input
                type="checkbox"
                checked={autoplay}
                onChange={(e) => {
                  const next = e.target.checked;
                  setAutoplay(next);
                  try {
                    localStorage.setItem('twing_watch_autoplay_v1', next ? '1' : '0');
                  } catch {
                    // ignore
                  }
                }}
                className="accent-rose-600"
              />
            </label>
          </div>
          <div className="space-y-2">
            {[
              ...upNext,
              ...liveRelated.filter(
                (rv) => !upNext.some((u) => u.externalVideoId && u.externalVideoId === rv.externalVideoId)
              ),
            ]
              .slice(0, 14)
              .map((v) => (
                <VideoCard
                  key={v.videoId}
                  video={v}
                  variant="row"
                  onOpen={(vid) => onNavigate(`/watch/${encodeURIComponent(vid.videoId)}`)}
                  onOpenChannel={(uid) =>
                    isExternalChannelUid(uid)
                      ? onNavigate(`/search?q=${encodeURIComponent(v.channelName)}`)
                      : onNavigate(`/channel/${encodeURIComponent(uid)}`)
                  }
                />
              ))}
          </div>
        </aside>
      </div>
    </div>
  );
};
