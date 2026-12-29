const YT_ID_RE = /^[a-zA-Z0-9_-]{11}$/;

/**
 * Extracts an 11-character YouTube video ID from common YouTube URL formats
 * (watch, youtu.be, shorts, embed, live) or a raw 11-char ID.
 */
export function extractYouTubeId(input: string): string | null {
  const raw = String(input || '').trim();
  if (!raw) return null;
  if (YT_ID_RE.test(raw)) return raw;

  try {
    const withProto = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    const u = new URL(withProto);
    const host = u.hostname.replace(/^(www\.|m\.|music\.)/i, '').toLowerCase();

    if (host === 'youtu.be') {
      const seg = u.pathname.split('/').filter(Boolean)[0] || '';
      return YT_ID_RE.test(seg) ? seg : null;
    }

    if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      const vParam = u.searchParams.get('v') || '';
      if (YT_ID_RE.test(vParam)) return vParam;

      const parts = u.pathname.split('/').filter(Boolean);
      const markerIdx = parts.findIndex((p) =>
        ['embed', 'shorts', 'live', 'v'].includes(p.toLowerCase())
      );
      if (markerIdx >= 0 && parts[markerIdx + 1] && YT_ID_RE.test(parts[markerIdx + 1])) {
        return parts[markerIdx + 1];
      }
    }
  } catch {
    // Fallback regex extraction for partial pasted links
    const match = raw.match(/(?:v=|youtu\.be\/|\/embed\/|\/shorts\/|\/live\/)([a-zA-Z0-9_-]{11})/);
    if (match?.[1] && YT_ID_RE.test(match[1])) return match[1];
  }

  return null;
}

export function getYouTubeEmbedUrl(ytId: string): string {
  const safeId = extractYouTubeId(ytId);
  if (!safeId) return '';
  return `https://www.youtube-nocookie.com/embed/${safeId}?rel=0&modestbranding=1&playsinline=1`;
}

export function getYouTubeThumbnailUrl(ytId: string): string {
  const safeId = extractYouTubeId(ytId);
  if (!safeId) return '';
  return `https://i.ytimg.com/vi/${safeId}/hqdefault.jpg`;
}

export function getYouTubeMaxResThumbnailUrl(ytId: string): string {
  const safeId = extractYouTubeId(ytId);
  if (!safeId) return '';
  return `https://i.ytimg.com/vi/${safeId}/maxresdefault.jpg`;
}

export function getYouTubeWatchUrl(ytId: string): string {
  const safeId = extractYouTubeId(ytId);
  if (!safeId) return '';
  return `https://www.youtube.com/watch?v=${safeId}`;
}

export function isYouTubeEmbedVideo(v?: {
  sourceType?: string;
  videoUrl?: string;
  externalVideoId?: string;
} | null): boolean {
  if (!v) return false;
  if (v.sourceType === 'youtube') return true;
  if (v.externalVideoId && YT_ID_RE.test(v.externalVideoId)) return true;
  const url = String(v.videoUrl || '');
  return (
    /^https:\/\/www\.youtube-nocookie\.com\/embed\/[a-zA-Z0-9_-]{11}/i.test(url) ||
    /^https:\/\/www\.youtube\.com\/embed\/[a-zA-Z0-9_-]{11}/i.test(url)
  );
}

export function getVideoYouTubeId(v?: {
  sourceType?: string;
  videoUrl?: string;
  externalVideoId?: string;
} | null): string | null {
  if (!v) return null;
  if (v.externalVideoId && YT_ID_RE.test(v.externalVideoId)) return v.externalVideoId;
  return extractYouTubeId(String(v.videoUrl || ''));
}

export interface YouTubeOEmbedMeta {
  id: string;
  title: string;
  authorName: string;
  thumbnailUrl: string;
}

export async function fetchYouTubeMeta(urlOrId: string): Promise<YouTubeOEmbedMeta | null> {
  const id = extractYouTubeId(urlOrId);
  if (!id) return null;
  try {
    const res = await fetch(`/api/youtube/oembed?id=${encodeURIComponent(id)}`, {
      cache: 'no-store',
    });
    if (res.ok) {
      const data = (await res.json()) as {
        ok?: boolean;
        title?: string;
        authorName?: string;
        thumbnailUrl?: string;
      };
      if (data.ok) {
        return {
          id,
          title: String(data.title || '').trim(),
          authorName: String(data.authorName || '').trim(),
          thumbnailUrl: String(data.thumbnailUrl || getYouTubeThumbnailUrl(id)).trim(),
        };
      }
    }
  } catch {
    // Return fallback thumbnail below
  }
  return {
    id,
    title: '',
    authorName: '',
    thumbnailUrl: getYouTubeThumbnailUrl(id),
  };
}

export const LIVE_YT_VIDEO_PREFIX = 'ytlive_';
export const LIVE_YT_CHANNEL_PREFIX = 'twingbox_ext_';

export function isLiveYouTubeVideoId(videoId?: string | null): boolean {
  if (!videoId) return false;
  return videoId.startsWith(LIVE_YT_VIDEO_PREFIX) && YT_ID_RE.test(videoId.slice(LIVE_YT_VIDEO_PREFIX.length));
}

export function extractLiveYouTubeId(videoId?: string | null): string | null {
  if (!isLiveYouTubeVideoId(videoId)) return null;
  return String(videoId).slice(LIVE_YT_VIDEO_PREFIX.length);
}

export function isExternalChannelUid(uid?: string | null): boolean {
  return Boolean(uid && uid.startsWith(LIVE_YT_CHANNEL_PREFIX));
}

export interface LiveYouTubeApiVideo {
  id: string;
  title: string;
  description: string;
  channelId: string;
  channelName: string;
  thumbnailUrl: string;
  category: string;
  tags: string[];
  durationSec: number;
  views: number;
  likesCount: number;
  commentsCount: number;
  isShort: boolean;
  createdAtMs: number;
}

const VALID_VIDEO_CATS = new Set([
  'entertainment',
  'music',
  'education',
  'tutorials',
  'gaming',
  'vlog',
  'technology',
  'sports',
  'news',
  'movies',
]);

export function mapLiveYouTubeToVideoRecord(
  item: LiveYouTubeApiVideo
): import('../types/media').VideoRecord {
  const safeCat = (VALID_VIDEO_CATS.has(item.category) ? item.category : 'entertainment') as import('../types/media').VideoCategory;
  return {
    videoId: `${LIVE_YT_VIDEO_PREFIX}${item.id}`,
    ownerUid: `${LIVE_YT_CHANNEL_PREFIX}${item.channelId || item.id}`,
    channelName: item.channelName || 'TWING BOX',
    title: item.title || `Video ${item.id}`,
    description: item.description || '',
    category: safeCat,
    tags: Array.isArray(item.tags) ? item.tags.slice(0, 8) : [],
    videoFileId: `yt_${item.id}`,
    videoUrl: getYouTubeEmbedUrl(item.id),
    thumbnailUrl: item.thumbnailUrl || getYouTubeThumbnailUrl(item.id),
    isShort: Boolean(item.isShort),
    durationSec: Number.isFinite(item.durationSec) ? Math.max(0, item.durationSec) : 0,
    fileSizeBytes: 0,
    mimeType: 'video/mp4',
    visibility: 'public',
    allowDownload: false,
    views: Math.max(0, Math.floor(Number(item.views || 0))),
    likesCount: Math.max(0, Math.floor(Number(item.likesCount || 0))),
    dislikesCount: 0,
    commentsCount: Math.max(0, Math.floor(Number(item.commentsCount || 0))),
    sourceType: 'youtube',
    externalVideoId: item.id,
    source: 'server_directory',
    createdAtMs: item.createdAtMs || Date.now(),
    updatedAtMs: item.createdAtMs || Date.now(),
  };
}

export async function fetchYouTubeApiStatus(): Promise<{ configured: boolean; enabled: boolean }> {
  try {
    const res = await fetch('/api/youtube/status', { cache: 'no-store' });
    if (!res.ok) return { configured: false, enabled: true };
    const data = (await res.json()) as { configured?: boolean; enabled?: boolean };
    return {
      configured: Boolean(data.configured),
      enabled: data.enabled !== false,
    };
  } catch {
    return { configured: false, enabled: true };
  }
}

export interface YouTubeSearchResponse {
  ok: boolean;
  configured: boolean;
  enabled: boolean;
  videos: import('../types/media').VideoRecord[];
  nextPageToken?: string;
}

export async function searchYouTubeApiVideos(params: {
  q?: string;
  category?: string;
  maxResults?: number;
  pageToken?: string;
  order?: 'relevance' | 'viewCount' | 'date';
  videoDuration?: 'any' | 'short' | 'medium' | 'long';
  isShort?: boolean;
}): Promise<YouTubeSearchResponse> {
  const sp = new URLSearchParams();
  if (params.q) sp.set('q', params.q.slice(0, 100));
  if (params.category && params.category !== 'all') sp.set('category', params.category);
  if (params.maxResults) sp.set('maxResults', String(params.maxResults));
  if (params.pageToken) sp.set('pageToken', params.pageToken);
  if (params.order) sp.set('order', params.order);
  if (params.videoDuration) sp.set('videoDuration', params.videoDuration);
  if (params.isShort) sp.set('isShort', '1');
  try {
    const res = await fetch(`/api/youtube/search?${sp.toString()}`, { cache: 'no-store' });
    if (!res.ok) {
      return { ok: false, configured: false, enabled: true, videos: [] };
    }
    const data = (await res.json()) as {
      ok?: boolean;
      configured?: boolean;
      enabled?: boolean;
      videos?: LiveYouTubeApiVideo[];
      nextPageToken?: string;
    };
    const videos = Array.isArray(data.videos)
      ? data.videos
          .filter((v) => v && typeof v.id === 'string' && YT_ID_RE.test(v.id))
          .map(mapLiveYouTubeToVideoRecord)
      : [];
    return {
      ok: Boolean(data.ok),
      configured: Boolean(data.configured),
      enabled: data.enabled !== false,
      videos,
      nextPageToken: data.nextPageToken,
    };
  } catch {
    return { ok: false, configured: false, enabled: true, videos: [] };
  }
}

export async function fetchYouTubeApiVideo(
  ytId: string
): Promise<import('../types/media').VideoRecord | null> {
  const safeId = extractYouTubeId(ytId);
  if (!safeId) return null;
  try {
    const res = await fetch(`/api/youtube/video?id=${encodeURIComponent(safeId)}`, {
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      ok?: boolean;
      enabled?: boolean;
      video?: LiveYouTubeApiVideo;
    };
    if (!data.ok || data.enabled === false || !data.video) return null;
    return mapLiveYouTubeToVideoRecord(data.video);
  } catch {
    return null;
  }
}

