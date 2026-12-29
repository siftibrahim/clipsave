// Client-side comment spam & quality guard (paired with server-side validation in server-social.ts)

const URL_RE = /(?:https?:\/\/|www\.)\S+/gi;
const REPEATED_CHAR_RE = /(.)\1{14,}/u;
const MAX_COMMENT_LENGTH = 1000;
const MAX_LINKS_ALLOWED = 3;
const COOLDOWN_MS = 2500;
const DUPLICATE_WINDOW_MS = 60_000;

interface RecentCommentRecord {
  textNorm: string;
  atMs: number;
}

const lastPostAtByScope = new Map<string, number>();
const recentByScope = new Map<string, RecentCommentRecord[]>();

function normalizeForSpamCheck(text: string): string {
  return text.toLowerCase().replace(/\s+/g, ' ').trim();
}

export function validateCommentSubmission(params: {
  videoId: string;
  userUid: string;
  text: string;
  lang: 'bn' | 'en';
}): { ok: true; cleanText: string } | { ok: false; error: string } {
  const isBn = params.lang === 'bn';
  const cleanText = params.text.replace(/\u0000/g, '').trim().slice(0, MAX_COMMENT_LENGTH);
  if (!cleanText) {
    return {
      ok: false,
      error: isBn ? 'কমেন্ট খালি রাখা যাবে না।' : 'Comment cannot be empty.',
    };
  }
  if (cleanText.length < 1) {
    return {
      ok: false,
      error: isBn ? 'কমেন্ট খালি রাখা যাবে না।' : 'Comment cannot be empty.',
    };
  }

  const urls = cleanText.match(URL_RE) || [];
  if (urls.length > MAX_LINKS_ALLOWED) {
    return {
      ok: false,
      error: isBn
        ? 'একটি কমেন্টে অতিরিক্ত লিংক দেওয়া যাবে না।'
        : 'Too many links in a single comment.',
    };
  }

  if (REPEATED_CHAR_RE.test(cleanText)) {
    return {
      ok: false,
      error: isBn
        ? 'স্প্যাম এড়াতে একই অক্ষর বারবার ব্যবহার করবেন না।'
        : 'Please avoid repeating the same character excessively.',
    };
  }

  const scope = `${params.userUid}:${params.videoId}`;
  const now = Date.now();
  const lastAt = lastPostAtByScope.get(scope) || 0;
  if (now - lastAt < COOLDOWN_MS) {
    return {
      ok: false,
      error: isBn
        ? 'দয়া করে কয়েক সেকেন্ড অপেক্ষা করে আবার কমেন্ট করুন।'
        : 'Please wait a moment before posting another comment.',
    };
  }

  const norm = normalizeForSpamCheck(cleanText);
  const recent = (recentByScope.get(scope) || []).filter((r) => now - r.atMs < DUPLICATE_WINDOW_MS);
  if (recent.some((r) => r.textNorm === norm)) {
    return {
      ok: false,
      error: isBn
        ? 'আপনি ইতিমধ্যেই একই কমেন্ট পোস্ট করেছেন।'
        : 'You already posted this exact comment recently.',
    };
  }

  return { ok: true, cleanText };
}

export function recordCommentPosted(videoId: string, userUid: string, text: string): void {
  const scope = `${userUid}:${videoId}`;
  const now = Date.now();
  lastPostAtByScope.set(scope, now);
  const norm = normalizeForSpamCheck(text);
  const recent = (recentByScope.get(scope) || []).filter((r) => now - r.atMs < DUPLICATE_WINDOW_MS);
  recent.unshift({ textNorm: norm, atMs: now });
  recentByScope.set(scope, recent.slice(0, 10));
}

// Per-viewer view deduplication helper (30-minute window per video)
const VIEW_DEDUPE_STORAGE_KEY = 'twing_recent_views_v1';
const VIEW_DEDUPE_WINDOW_MS = 30 * 60 * 1000;

function readRecentViewsMap(): Record<string, number> {
  try {
    const raw = localStorage.getItem(VIEW_DEDUPE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, number>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function canCountViewForViewer(videoId: string, userUid?: string): boolean {
  const viewerTag = userUid ? `u:${userUid}` : 'anon';
  const key = `${viewerTag}:${videoId}`;
  const now = Date.now();
  const map = readRecentViewsMap();
  const lastMs = Number(map[key] || 0);
  return !lastMs || now - lastMs > VIEW_DEDUPE_WINDOW_MS;
}

export function markViewCountedForViewer(videoId: string, userUid?: string): void {
  const viewerTag = userUid ? `u:${userUid}` : 'anon';
  const key = `${viewerTag}:${videoId}`;
  const now = Date.now();
  const map = readRecentViewsMap();
  // Prune stale entries
  const pruned: Record<string, number> = {};
  for (const [k, ts] of Object.entries(map)) {
    if (now - Number(ts || 0) <= VIEW_DEDUPE_WINDOW_MS) {
      pruned[k] = Number(ts);
    }
  }
  pruned[key] = now;
  try {
    localStorage.setItem(VIEW_DEDUPE_STORAGE_KEY, JSON.stringify(pruned));
  } catch {
    // ignore storage quota errors
  }
}
