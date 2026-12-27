import { auth } from './firebase';
import type { VideoRecord } from '../types/media';

export type ViralEventType = 'impression' | 'click' | 'watch' | 'complete' | 'skip' | 'share' | 'save';

export interface VideoViralStats {
  impressions: number;
  clicks: number;
  ctr: number;
  totalWatchSec: number;
  watchSamples: number;
  completions: number;
  completionRate: number;
  earlySkips: number;
  shares: number;
  saves: number;
  velocity24h: number;
}

export type ViralStatsMap = Record<string, VideoViralStats>;

/**
 * Computes a YouTube/TikTok-style Viral Ranking Score combining:
 * 1. Core engagement (views, likes, comments, shares, saves)
 * 2. Watch-time & completion retention boost (minus early-skip penalty)
 * 3. Click-through rate (CTR) appeal boost
 * 4. 24h momentum velocity
 * 5. Gentle time-decay gravity so rising fresh videos beat stale ones
 */
export function computeViralScore(video: VideoRecord, stats?: VideoViralStats, nowMs = Date.now()): number {
  const shares = stats?.shares || 0;
  const saves = stats?.saves || 0;
  const completions = stats?.completions || 0;
  const totalWatchSec = stats?.totalWatchSec || 0;
  const completionRate = stats?.completionRate || 0;
  const impressions = stats?.impressions || 0;
  const clicks = stats?.clicks || 0;
  const ctr = stats?.ctr || 0;
  const earlySkips = stats?.earlySkips || 0;
  const velocity24h = stats?.velocity24h || 0;

  // Base engagement points (shares & saves carry the strongest viral weight)
  const baseEngagement =
    Math.max(0, video.views || 0) * 1 +
    Math.max(0, video.likesCount || 0) * 6 +
    Math.max(0, video.commentsCount || 0) * 9 +
    shares * 14 +
    saves * 10 +
    completions * 5;

  // Give brand-new uploads a small "testing window" floor so the algorithm tests them in front of viewers
  const ageHours = Math.max(1, (nowMs - (video.createdAtMs || nowMs)) / 3_600_000);
  const freshnessTestFloor = ageHours <= 24 ? 12 : ageHours <= 72 ? 5 : 1;
  const base = Math.max(freshnessTestFloor, baseEngagement);

  // Retention / Watch-Time multiplier
  const retentionBoost = 1 + Math.min(0.85, completionRate * 0.85) + Math.min(0.55, totalWatchSec / 2400);

  // Early-skip penalty when viewers swipe/leave under 3 seconds
  const skipRatio = earlySkips / Math.max(5, clicks + earlySkips);
  const skipPenalty = earlySkips >= 3 ? Math.max(0.68, 1 - skipRatio * 0.38) : 1;

  // Thumbnail / Title CTR multiplier (only after enough impressions to be meaningful)
  const ctrBoost = impressions >= 5 ? 1 + Math.min(0.45, Math.max(0, ctr - 0.06) * 2.2) : 1;

  // Momentum / Velocity boost for engagement spikes in the last 24 hours
  const velocityBoost = 1 + Math.min(1.6, velocity24h / 20);

  // Gentle Hacker-News-style gravity decay
  const gravity = Math.pow(ageHours + 2, 0.42);

  return Math.round(((base * retentionBoost * ctrBoost * velocityBoost * skipPenalty) / gravity) * 10) / 10;
}

export async function fetchViralStats(): Promise<ViralStatsMap> {
  try {
    const resp = await fetch('/api/viral/scores', { cache: 'no-store' });
    if (!resp.ok) return {};
    const data = (await resp.json()) as { stats?: ViralStatsMap };
    return data && typeof data.stats === 'object' && data.stats ? data.stats : {};
  } catch {
    return {};
  }
}

interface QueuedEvent {
  videoId: string;
  type: ViralEventType;
  watchSec?: number;
}

let eventQueue: QueuedEvent[] = [];
let flushTimer: number | null = null;
const impressionSentSession = new Set<string>();

export function flushViralEvents(useBeacon = false): void {
  if (eventQueue.length === 0) return;
  const batch = eventQueue.splice(0, 30);
  const payload = JSON.stringify({ events: batch });

  if (useBeacon && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
    try {
      const blob = new Blob([payload], { type: 'application/json' });
      navigator.sendBeacon('/api/viral/event', blob);
      return;
    } catch {
      // fall through to fetch
    }
  }

  void fetch('/api/viral/event', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: payload,
    keepalive: true,
  }).catch(() => {});
}

export function trackViralEvent(videoId: string, type: ViralEventType, watchSec?: number): void {
  if (!videoId) return;
  if (type === 'impression') {
    if (impressionSentSession.has(videoId)) return;
    impressionSentSession.add(videoId);
  }
  eventQueue.push({
    videoId,
    type,
    ...(typeof watchSec === 'number' && Number.isFinite(watchSec) ? { watchSec: Math.round(watchSec) } : {}),
  });

  // Immediate flush for strong intent actions (share / complete / save)
  if (type === 'share' || type === 'complete' || type === 'save' || eventQueue.length >= 20) {
    if (flushTimer !== null) {
      window.clearTimeout(flushTimer);
      flushTimer = null;
    }
    flushViralEvents();
    return;
  }

  if (flushTimer === null && typeof window !== 'undefined') {
    flushTimer = window.setTimeout(() => {
      flushTimer = null;
      flushViralEvents();
    }, 4000);
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => flushViralEvents(true));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushViralEvents(true);
  });
}

export async function fetchSeenAnnouncements(): Promise<string[]> {
  if (!auth.currentUser) return [];
  try {
    const token = await auth.currentUser.getIdToken();
    const resp = await fetch('/api/social/seen-announcements', {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    if (!resp.ok) return [];
    const data = (await resp.json()) as { videoIds?: string[] };
    return Array.isArray(data.videoIds) ? data.videoIds : [];
  } catch {
    return [];
  }
}

export async function saveSeenAnnouncement(videoId: string): Promise<void> {
  if (!auth.currentUser || !videoId) return;
  try {
    const token = await auth.currentUser.getIdToken();
    await fetch('/api/social/seen-announcements', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ videoId }),
    });
  } catch {
    // non-blocking
  }
}
