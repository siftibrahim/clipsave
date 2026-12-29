import type { Channel, SubscriptionEntry, VideoCategory, VideoRecord, WatchHistoryItem } from '../types/media';
import { isYouTubeEmbedVideo } from './youtube';

const TOKEN_SPLIT_RE = /[\s,.;:!?()[\]{}"'\/\\|#@_+\-]+/;

function tokenize(raw: string): string[] {
  return String(raw || '')
    .toLowerCase()
    .split(TOKEN_SPLIT_RE)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
}

interface ViewerAffinity {
  categoryWeights: Map<VideoCategory, number>;
  tagWeights: Map<string, number>;
  channelWeights: Map<string, number>;
  titleTokenWeights: Map<string, number>;
  watchedVideoIds: Set<string>;
}

function buildViewerAffinity(
  watchHistory: WatchHistoryItem[],
  allVideos: VideoRecord[],
  subscriptions: SubscriptionEntry[]
): ViewerAffinity {
  const videoMap = new Map<string, VideoRecord>();
  allVideos.forEach((v) => videoMap.set(v.videoId, v));

  const categoryWeights = new Map<VideoCategory, number>();
  const tagWeights = new Map<string, number>();
  const channelWeights = new Map<string, number>();
  const titleTokenWeights = new Map<string, number>();
  const watchedVideoIds = new Set<string>();

  const now = Date.now();

  watchHistory.slice(0, 60).forEach((entry, idx) => {
    watchedVideoIds.add(entry.videoId);
    const ageDays = Math.max(0, (now - (entry.watchedAtMs || now)) / 86_400_000);
    const recency = Math.exp(-ageDays / 14) * Math.max(0.4, 1 - idx * 0.015);
    const video = videoMap.get(entry.videoId);
    const ownerUid = video?.ownerUid || entry.ownerUid;
    if (ownerUid) {
      channelWeights.set(ownerUid, (channelWeights.get(ownerUid) || 0) + 2.2 * recency);
    }
    if (video?.category) {
      categoryWeights.set(video.category, (categoryWeights.get(video.category) || 0) + 2.5 * recency);
    }
    if (video?.tags?.length) {
      video.tags.forEach((tag) => {
        const clean = tag.toLowerCase().trim();
        if (!clean) return;
        tagWeights.set(clean, (tagWeights.get(clean) || 0) + 1.8 * recency);
      });
    }
    tokenize(video?.title || entry.title).forEach((tok) => {
      titleTokenWeights.set(tok, (titleTokenWeights.get(tok) || 0) + 0.5 * recency);
    });
  });

  subscriptions.forEach((sub) => {
    channelWeights.set(sub.channelUid, (channelWeights.get(sub.channelUid) || 0) + 3.5);
  });

  return {
    categoryWeights,
    tagWeights,
    channelWeights,
    titleTokenWeights,
    watchedVideoIds,
  };
}

export function rankHomeFeedVideos(params: {
  videos: VideoRecord[];
  watchHistory: WatchHistoryItem[];
  subscriptions: SubscriptionEntry[];
  getViralScore: (v: VideoRecord) => number;
  allVideosForContext?: VideoRecord[];
}): VideoRecord[] {
  const { videos, watchHistory, subscriptions, getViralScore } = params;
  if (videos.length <= 1) return videos;

  const contextPool = params.allVideosForContext || videos;
  const affinity = buildViewerAffinity(watchHistory, contextPool, subscriptions);

  // Count how many videos each channel has so newer/smaller channels receive a fair discovery boost
  const channelVideoCounts = new Map<string, number>();
  contextPool.forEach((v) => {
    channelVideoCounts.set(v.ownerUid, (channelVideoCounts.get(v.ownerUid) || 0) + 1);
  });

  const now = Date.now();
  const hasHistory = watchHistory.length > 0 || subscriptions.length > 0;

  return [...videos]
    .map((video) => {
      const viral = getViralScore(video);
      const popularity = Math.log10((video.views || 0) + 1) * 14 + Math.log10((video.likesCount || 0) + 1) * 10;
      const ageHours = Math.max(0, (now - (video.createdAtMs || now)) / 3_600_000);

      // Freshness / new video discovery boost (first 7 days)
      const freshVideoBoost = ageHours < 24 ? 22 : ageHours < 72 ? 14 : ageHours < 168 ? 8 : 0;

      // New / small channel opportunity boost
      const chCount = channelVideoCounts.get(video.ownerUid) || 1;
      const newChannelBoost = chCount <= 3 ? 10 : chCount <= 6 ? 5 : 0;

      let interestBoost = 0;
      if (hasHistory) {
        interestBoost += Math.min(24, (affinity.categoryWeights.get(video.category) || 0) * 6);
        interestBoost += Math.min(26, (affinity.channelWeights.get(video.ownerUid) || 0) * 6);
        let tagHit = 0;
        (video.tags || []).forEach((tag) => {
          tagHit += affinity.tagWeights.get(tag.toLowerCase().trim()) || 0;
        });
        interestBoost += Math.min(20, tagHit * 5);

        let tokenHit = 0;
        tokenize(video.title).forEach((tok) => {
          tokenHit += affinity.titleTokenWeights.get(tok) || 0;
        });
        interestBoost += Math.min(12, tokenHit * 3);

        // Mildly push down videos the user already watched recently so feed stays fresh
        if (affinity.watchedVideoIds.has(video.videoId)) {
          interestBoost -= 16;
        }
      }

      const total = viral * 1.15 + popularity + freshVideoBoost + newChannelBoost + interestBoost;
      const isEmbed = isYouTubeEmbedVideo(video);
      return { video, total, isEmbed };
    })
    .sort((a, b) => {
      if (a.isEmbed !== b.isEmbed) return a.isEmbed ? 1 : -1;
      return b.total - a.total;
    })
    .map((entry) => entry.video);
}

export function getRelatedVideos(params: {
  target: VideoRecord;
  candidates: VideoRecord[];
  watchHistory: WatchHistoryItem[];
  subscriptions: SubscriptionEntry[];
  getViralScore: (v: VideoRecord) => number;
  maxItems?: number;
}): VideoRecord[] {
  const { target, candidates, watchHistory, subscriptions, getViralScore, maxItems = 14 } = params;
  const targetTokens = new Set(tokenize(target.title));
  const targetTags = new Set((target.tags || []).map((t) => t.toLowerCase().trim()).filter(Boolean));
  const affinity = buildViewerAffinity(watchHistory, candidates, subscriptions);
  const now = Date.now();

  return candidates
    .filter((v) => v.videoId !== target.videoId && !v.isShort && v.visibility === 'public')
    .map((v) => {
      let score = 0;

      // Same category relevance
      if (v.category === target.category) score += 28;

      // Tag overlap
      let tagOverlap = 0;
      (v.tags || []).forEach((tag) => {
        if (targetTags.has(tag.toLowerCase().trim())) tagOverlap += 1;
      });
      score += Math.min(32, tagOverlap * 12);

      // Title keyword overlap
      let tokOverlap = 0;
      tokenize(v.title).forEach((tok) => {
        if (targetTokens.has(tok)) tokOverlap += 1;
      });
      score += Math.min(30, tokOverlap * 9);

      // Mild same-channel boost (don't drown out other creators)
      if (v.ownerUid === target.ownerUid) score += 14;

      // Watch history affinity
      score += Math.min(14, (affinity.categoryWeights.get(v.category) || 0) * 3);
      score += Math.min(12, (affinity.channelWeights.get(v.ownerUid) || 0) * 2.5);

      // Popularity / viral quality
      score += getViralScore(v) * 0.28;
      score += Math.log10((v.views || 0) + 1) * 4;

      // Small boost for fresh uploads
      const ageHours = Math.max(0, (now - (v.createdAtMs || now)) / 3_600_000);
      if (ageHours < 72) score += 6;

      // Slightly de-prioritize already-watched videos
      if (affinity.watchedVideoIds.has(v.videoId)) score -= 8;

      return { video: v, score, isEmbed: isYouTubeEmbedVideo(v) };
    })
    .sort((a, b) => {
      if (a.isEmbed !== b.isEmbed) return a.isEmbed ? 1 : -1;
      return b.score - a.score;
    })
    .slice(0, maxItems)
    .map((x) => x.video);
}

export interface RecommendedChannelItem extends Channel {
  reason: 'similar' | 'popular' | 'new' | 'history';
}

export function getRecommendedChannels(params: {
  channels: Channel[];
  videos: VideoRecord[];
  watchHistory: WatchHistoryItem[];
  subscriptions: SubscriptionEntry[];
  excludeUid?: string;
  targetCategory?: VideoCategory;
  maxItems?: number;
}): RecommendedChannelItem[] {
  const { channels, videos, watchHistory, subscriptions, excludeUid, targetCategory, maxItems = 8 } = params;
  const subSet = new Set(subscriptions.map((s) => s.channelUid));
  const affinity = buildViewerAffinity(watchHistory, videos, subscriptions);

  // Map each channel to its most common video category and total views
  const chCategory = new Map<string, VideoCategory>();
  const chViews = new Map<string, number>();
  const chVideoCount = new Map<string, number>();
  const chLatestMs = new Map<string, number>();

  videos.forEach((v) => {
    chViews.set(v.ownerUid, (chViews.get(v.ownerUid) || 0) + (v.views || 0));
    chVideoCount.set(v.ownerUid, (chVideoCount.get(v.ownerUid) || 0) + 1);
    if (!chCategory.has(v.ownerUid) && v.category) {
      chCategory.set(v.ownerUid, v.category);
    }
    const prevLatest = chLatestMs.get(v.ownerUid) || 0;
    if ((v.createdAtMs || 0) > prevLatest) {
      chLatestMs.set(v.ownerUid, v.createdAtMs || 0);
    }
  });

  const now = Date.now();

  return channels
    .filter((ch) => ch.uid && ch.uid !== excludeUid && !subSet.has(ch.uid) && !ch.suspended)
    .map((ch) => {
      const cat = ch.category || chCategory.get(ch.uid);
      const views = chViews.get(ch.uid) || 0;
      const subs = ch.subscribersCount || 0;
      const vids = Math.max(ch.videosCount || 0, chVideoCount.get(ch.uid) || 0);
      const latestMs = chLatestMs.get(ch.uid) || ch.createdAt || 0;
      const ageDays = Math.max(0, (now - latestMs) / 86_400_000);

      const historyAffinity = (affinity.channelWeights.get(ch.uid) || 0) * 8 + (cat ? (affinity.categoryWeights.get(cat) || 0) * 6 : 0);
      const similarScore = targetCategory && cat === targetCategory ? 26 : 0;
      const popularScore = Math.log10(subs + 1) * 14 + Math.log10(views + 1) * 9;
      const newChannelScore = vids > 0 && vids <= 4 && ageDays < 30 ? 16 : ageDays < 14 ? 10 : 0;
      const verifiedBoost = ch.verified ? 6 : 0;

      let reason: RecommendedChannelItem['reason'] = 'popular';
      if (similarScore > 0) reason = 'similar';
      else if (historyAffinity >= 10) reason = 'history';
      else if (newChannelScore >= 12 && subs < 50) reason = 'new';

      const score = similarScore + historyAffinity + popularScore + newChannelScore + verifiedBoost;
      return {
        item: {
          ...ch,
          category: cat,
          videosCount: vids,
          reason,
        },
        score,
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, maxItems)
    .map((x) => x.item);
}
