import {
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from './firebase';
import type { AppLanguage, VideoRecord } from '../types/media';

export interface DailyStatPoint {
  dateKey: string; // YYYY-MM-DD
  label: string; // short chart label
  views: number;
  watchSeconds: number;
  watchMinutes: number;
}

export interface RankedVideoAnalytics extends VideoRecord {
  rank: number;
  watchSec: number;
  watchMinutes: number;
  watchHours: number;
  avgViewSec: number;
  retentionPct: number;
  engagementCount: number;
  engagementRatePct: number;
  likeRatioPct: number;
  performanceScore: number;
}

export function getTodayDateKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatShortDateLabel(dateKey: string, lang: AppLanguage): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString(lang === 'bn' ? 'bn-BD' : 'en-US', {
    month: 'short',
    day: 'numeric',
  });
}

export function formatWatchDuration(totalSeconds: number, lang: AppLanguage): string {
  const s = Math.max(0, Math.round(totalSeconds || 0));
  if (s === 0) return lang === 'bn' ? '০ সে.' : '0s';
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return lang === 'bn'
      ? `${hrs.toLocaleString('bn-BD')} ঘ. ${mins.toLocaleString('bn-BD')} মি.`
      : `${hrs}h ${mins}m`;
  }
  if (mins > 0) {
    return lang === 'bn'
      ? `${mins.toLocaleString('bn-BD')} মি. ${secs.toLocaleString('bn-BD')} সে.`
      : `${mins}m ${secs}s`;
  }
  return lang === 'bn' ? `${secs.toLocaleString('bn-BD')} সে.` : `${secs}s`;
}

export function formatWatchMinutesLabel(totalSeconds: number, lang: AppLanguage): string {
  const mins = Math.max(0, totalSeconds || 0) / 60;
  if (mins >= 60) {
    const hrs = mins / 60;
    return lang === 'bn'
      ? `${hrs.toFixed(1)} ঘণ্টা (${Math.round(mins).toLocaleString()} মি.)`
      : `${hrs.toFixed(1)} hrs (${Math.round(mins).toLocaleString()} min)`;
  }
  return lang === 'bn' ? `${mins.toFixed(1)} মিনিট` : `${mins.toFixed(1)} min`;
}

/**
 * Generates a unique playback visit ID so every time a viewer opens/plays a video
 * and watches for at least 10 seconds, it reliably counts as a new view.
 */
export function createPlaySessionId(): string {
  return `ps_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Atomically records +1 view and/or watchSeconds delta into both:
 *   1. /videos/{videoId}
 *   2. /videos/{videoId}/dailyStats/{YYYY-MM-DD}
 * Uses atomic server-side FieldValue.increment() so concurrent viewers and
 * mobile long-polling never abort or drop views, and never revert counts downward.
 */
export async function flushVideoAnalytics(params: {
  videoId: string;
  ownerUid: string;
  countView: boolean;
  deltaWatchSec: number;
  knownViews?: number;
  knownWatchSeconds?: number;
}): Promise<{ views: number; watchSeconds: number } | null> {
  const videoId = String(params.videoId || '').trim();
  const ownerUid = String(params.ownerUid || '').trim();
  if (!videoId || !ownerUid) return null;

  const safeWatchDelta = Math.max(0, Math.min(60, Math.round(params.deltaWatchSec || 0)));
  const viewDelta = params.countView ? 1 : 0;
  if (viewDelta === 0 && safeWatchDelta === 0) return null;

  const dateKey = getTodayDateKey();
  const videoRef = doc(db, 'videos', videoId);
  const dailyRef = doc(db, 'videos', videoId, 'dailyStats', dateKey);

  const videoPatch: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (viewDelta > 0) videoPatch.views = increment(viewDelta);
  if (safeWatchDelta > 0) videoPatch.watchSeconds = increment(safeWatchDelta);

  await updateDoc(videoRef, videoPatch);

  // Read back authoritative server counts after the atomic write succeeded
  let resolvedOwnerUid = ownerUid;
  let finalViews = Math.max(0, Math.round(Number(params.knownViews || 0) || 0)) + viewDelta;
  let finalWatch = Math.max(0, Number(params.knownWatchSeconds || 0) || 0) + safeWatchDelta;
  try {
    const snap = await getDoc(videoRef);
    if (snap.exists()) {
      const vData = snap.data() as Record<string, unknown>;
      resolvedOwnerUid = String(vData.ownerUid || ownerUid);
      const srvViews = Math.max(0, Math.round(Number(vData.views || 0) || 0));
      const srvWatch = Math.max(0, Number(vData.watchSeconds || 0) || 0);
      finalViews = Math.max(srvViews, viewDelta > 0 ? finalViews : 0);
      finalWatch = Math.max(srvWatch, safeWatchDelta > 0 ? finalWatch : 0);
    }
  } catch {
    // Atomic updateDoc already succeeded; keep conservative incremented result
  }

  // Update private daily analytics bucket without reading it (keeps dailyStats
  // strictly readable by channel owner & admin only while allowing atomic writes).
  void setDoc(
    dailyRef,
    {
      dateKey,
      ownerUid: resolvedOwnerUid,
      views: increment(viewDelta),
      watchSeconds: increment(safeWatchDelta),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  ).catch((err) => {
    console.warn('Daily video stats write failed:', videoId, dateKey, err);
  });

  return { views: finalViews, watchSeconds: finalWatch };
}

/**
 * Computes YouTube Studio–style ranking across a channel's videos using real
 * views, watch minutes, retention %, and engagement (likes + comments).
 */
export function computeVideoRanking(videos: VideoRecord[]): RankedVideoAnalytics[] {
  const enriched = videos.map((v) => {
    const views = Math.max(0, Number(v.views || 0));
    const watchSec = Math.max(0, Number(v.watchSeconds || 0));
    const watchMinutes = watchSec / 60;
    const watchHours = watchSec / 3600;
    const avgViewSec = views > 0 ? watchSec / views : 0;
    const dur = Math.max(0, Number(v.durationSec || 0));
    const retentionPct = dur > 0 && views > 0 ? Math.min(100, (avgViewSec / dur) * 100) : 0;
    const likes = Math.max(0, Number(v.likesCount || 0));
    const dislikes = Math.max(0, Number(v.dislikesCount || 0));
    const comments = Math.max(0, Number(v.commentsCount || 0));
    const engagementCount = likes + comments;
    const engagementRatePct = views > 0 ? (engagementCount / views) * 100 : 0;
    const likeRatioPct = likes + dislikes > 0 ? (likes / (likes + dislikes)) * 100 : 0;

    // Composite performance score (weighted like YouTube ranking signals)
    const performanceScore =
      views * 1.0 +
      watchMinutes * 3.5 +
      likes * 4.0 +
      comments * 6.0 +
      retentionPct * 0.5;

    return {
      ...v,
      rank: 0,
      watchSec,
      watchMinutes,
      watchHours,
      avgViewSec,
      retentionPct,
      engagementCount,
      engagementRatePct,
      likeRatioPct,
      performanceScore,
    };
  });

  enriched.sort((a, b) => {
    if (b.performanceScore !== a.performanceScore) return b.performanceScore - a.performanceScore;
    if (b.views !== a.views) return b.views - a.views;
    return b.watchSec - a.watchSec;
  });

  return enriched.map((row, idx) => ({ ...row, rank: idx + 1 }));
}

function buildDateRangeKeys(days: number): string[] {
  const keys: string[] = [];
  const now = new Date();
  for (let i = days - 1; i >= 0; i -= 1) {
    const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    keys.push(getTodayDateKey(dt));
  }
  return keys;
}

/**
 * Loads daily views & watchSeconds from Firestore for a single video.
 */
export async function fetchVideoDailyStats(
  videoId: string,
  ownerUid: string,
  days: number,
  lang: AppLanguage
): Promise<DailyStatPoint[]> {
  const rangeKeys = buildDateRangeKeys(days);
  const startKey = rangeKeys[0];
  const map = new Map<string, { views: number; watchSeconds: number }>();

  try {
    const q = query(
      collection(db, 'videos', videoId, 'dailyStats'),
      where('ownerUid', '==', ownerUid),
      where('dateKey', '>=', startKey),
      orderBy('dateKey', 'asc'),
      limit(Math.max(days + 5, 95))
    );
    const snap = await getDocs(q);
    snap.forEach((docSnap) => {
      const d = docSnap.data() as Record<string, unknown>;
      const dk = String(d.dateKey || docSnap.id);
      map.set(dk, {
        views: Math.max(0, Number(d.views || 0)),
        watchSeconds: Math.max(0, Number(d.watchSeconds || 0)),
      });
    });
  } catch {
    // Fallback without range index if composite index isn't created yet
    try {
      const snap = await getDocs(
        query(collection(db, 'videos', videoId, 'dailyStats'), where('ownerUid', '==', ownerUid), limit(120))
      );
      snap.forEach((docSnap) => {
        const d = docSnap.data() as Record<string, unknown>;
        const dk = String(d.dateKey || docSnap.id);
        if (dk >= startKey) {
          map.set(dk, {
            views: Math.max(0, Number(d.views || 0)),
            watchSeconds: Math.max(0, Number(d.watchSeconds || 0)),
          });
        }
      });
    } catch {
      // ignore permission or offline errors silently
    }
  }

  return rangeKeys.map((dk) => {
    const rec = map.get(dk) || { views: 0, watchSeconds: 0 };
    return {
      dateKey: dk,
      label: formatShortDateLabel(dk, lang),
      views: rec.views,
      watchSeconds: rec.watchSeconds,
      watchMinutes: Number((rec.watchSeconds / 60).toFixed(2)),
    };
  });
}

/**
 * Aggregates daily analytics across the channel's top/recent videos.
 */
export async function fetchChannelDailyStats(
  videos: VideoRecord[],
  ownerUid: string,
  days: number,
  lang: AppLanguage
): Promise<{
  series: DailyStatPoint[];
  byVideo: Record<string, DailyStatPoint[]>;
}> {
  const rangeKeys = buildDateRangeKeys(days);
  const startKey = rangeKeys[0];
  const agg = new Map<string, { views: number; watchSeconds: number }>();
  const byVideo: Record<string, DailyStatPoint[]> = {};

  // Cap fan-out to top 30 videos by views+recency so Studio loads fast on mobile
  const targets = [...videos]
    .sort((a, b) => (b.views || 0) - (a.views || 0) || b.createdAtMs - a.createdAtMs)
    .slice(0, 30);

  await Promise.all(
    targets.map(async (v) => {
      const perVideoMap = new Map<string, { views: number; watchSeconds: number }>();
      try {
        const snap = await getDocs(
          query(
            collection(db, 'videos', v.videoId, 'dailyStats'),
            where('ownerUid', '==', ownerUid),
            limit(120)
          )
        );
        snap.forEach((docSnap) => {
          const d = docSnap.data() as Record<string, unknown>;
          const dk = String(d.dateKey || docSnap.id);
          if (dk >= startKey) {
            const views = Math.max(0, Number(d.views || 0));
            const watchSeconds = Math.max(0, Number(d.watchSeconds || 0));
            perVideoMap.set(dk, { views, watchSeconds });
            const prev = agg.get(dk) || { views: 0, watchSeconds: 0 };
            agg.set(dk, {
              views: prev.views + views,
              watchSeconds: prev.watchSeconds + watchSeconds,
            });
          }
        });
      } catch {
        // Ignore individual video read errors so the rest of Studio renders
      }

      byVideo[v.videoId] = rangeKeys.map((dk) => {
        const rec = perVideoMap.get(dk) || { views: 0, watchSeconds: 0 };
        return {
          dateKey: dk,
          label: formatShortDateLabel(dk, lang),
          views: rec.views,
          watchSeconds: rec.watchSeconds,
          watchMinutes: Number((rec.watchSeconds / 60).toFixed(2)),
        };
      });
    })
  );

  const series = rangeKeys.map((dk) => {
    const rec = agg.get(dk) || { views: 0, watchSeconds: 0 };
    return {
      dateKey: dk,
      label: formatShortDateLabel(dk, lang),
      views: rec.views,
      watchSeconds: rec.watchSeconds,
      watchMinutes: Number((rec.watchSeconds / 60).toFixed(2)),
    };
  });

  return { series, byVideo };
}
