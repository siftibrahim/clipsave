export type AppLanguage = 'bn' | 'en';
export type AppTheme = 'light' | 'dark';

export type VideoCategory =
  | 'entertainment'
  | 'music'
  | 'education'
  | 'tutorials'
  | 'gaming'
  | 'vlog'
  | 'technology'
  | 'sports'
  | 'news'
  | 'movies';

export type VideoVisibility = 'public' | 'unlisted' | 'private';
export type VideoMimeType = 'video/mp4' | 'video/webm' | 'video/quicktime' | 'video/ogg';
export type NotifyMode = 'all' | 'personalized' | 'none';
export type LiveStreamStatus = 'live' | 'scheduled' | 'ended';
export type UploadKind = 'video' | 'thumbnail' | 'avatar' | 'banner' | 'subtitle' | 'postImage';

export interface UserProfile {
  uid: string;
  displayName: string;
  photoURL?: string;
  role: 'user' | 'admin';
  language: AppLanguage;
  theme: AppTheme;
  historyPaused?: boolean;
  suspended?: boolean;
}

export interface Channel {
  uid: string;
  name: string;
  handle: string;
  description: string;
  avatarUrl?: string;
  bannerUrl?: string;
  subscribersCount: number;
  videosCount: number;
  verified?: boolean;
  suspended?: boolean;
  createdAt?: number;
  updatedAt?: number;
}

export interface VideoRecord {
  videoId: string;
  ownerUid: string;
  channelName: string;
  channelHandle?: string;
  channelAvatar?: string;
  title: string;
  description: string;
  category: VideoCategory;
  tags: string[];
  videoFileId: string;
  videoUrl: string;
  thumbnailFileId?: string;
  thumbnailUrl: string;
  subtitleFileId?: string;
  subtitleUrl?: string;
  isShort?: boolean;
  scheduledAt?: string;
  durationSec: number;
  fileSizeBytes: number;
  mimeType: VideoMimeType;
  visibility: VideoVisibility;
  allowDownload: boolean;
  views: number;
  likesCount: number;
  dislikesCount: number;
  commentsCount: number;
  pinnedCommentId?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface VideoComment {
  commentId: string;
  videoId: string;
  parentId?: string;
  authorUid: string;
  authorName: string;
  authorAvatar?: string;
  text: string;
  likesCount: number;
  hearted?: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface Playlist {
  playlistId: string;
  ownerUid: string;
  title: string;
  description: string;
  visibility: 'public' | 'private';
  videoIds: string[];
  thumbnailUrl?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface LiveStream {
  streamId: string;
  ownerUid: string;
  channelName: string;
  channelAvatar?: string;
  title: string;
  description: string;
  thumbnailUrl?: string;
  status: LiveStreamStatus;
  scheduledFor?: string;
  viewersCount: number;
  likesCount: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface LiveChatMessage {
  msgId: string;
  streamId: string;
  authorUid: string;
  authorName: string;
  authorAvatar?: string;
  text: string;
  createdAtMs: number;
}

export interface CommunityPost {
  postId: string;
  ownerUid: string;
  channelName: string;
  channelAvatar?: string;
  text: string;
  imageUrl?: string;
  pollOptions?: string[];
  pollCounts?: number[];
  likesCount: number;
  createdAtMs: number;
}

export interface NotificationItem {
  notifId: string;
  type: 'subscribe' | 'comment' | 'reply' | 'like' | 'upload' | 'live' | 'system';
  title: string;
  link: string;
  read: boolean;
  createdAtMs: number;
}

export interface ReportItem {
  reportId: string;
  reporterUid: string;
  targetType: 'video' | 'comment' | 'channel' | 'post';
  targetId: string;
  targetTitle?: string;
  reason: string;
  details?: string;
  status: 'open' | 'resolved' | 'dismissed';
  createdAtMs: number;
}

export interface PayoutRequest {
  requestId: string;
  ownerUid: string;
  channelName: string;
  amountUsd: number;
  method: string;
  accountNote?: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAtMs: number;
  updatedAtMs: number;
}

export interface SavedVideoItem {
  videoId: string;
  ownerUid: string;
  title: string;
  thumbnailUrl: string;
  channelName: string;
  durationSec: number;
  allowDownload: boolean;
  videoUrl: string;
  savedAtMs: number;
}

export interface WatchHistoryItem {
  videoId: string;
  ownerUid: string;
  title: string;
  thumbnailUrl: string;
  channelName: string;
  durationSec: number;
  progressSec: number;
  watchedAtMs: number;
}

export interface SubscriptionEntry {
  channelUid: string;
  channelName: string;
  channelAvatar?: string;
  notifyMode: NotifyMode;
  subscribedAtMs: number;
}

export interface SiteSettingsItem {
  siteName: string;
  seoTitle: string;
  seoDescription: string;
  maintenanceMode: boolean;
  platformCommissionPct: number;
}

export interface StorageStats {
  totalFiles: number;
  videoCount: number;
  imageCount: number;
  subtitleCount?: number;
  totalBytes: number;
  videoBytes: number;
  maxVideoBytes: number;
  maxImageBytes: number;
  storageMode?: 'r2-configured' | 'local-disk';
  r2Configured?: boolean;
  rtmpConfigured?: boolean;
  adsenseConfigured?: boolean;
  bulksmsConfigured?: boolean;
}

export interface SuperAdminSession {
  token: string;
  maskedPhone: string;
  expiresAt: number;
}

export interface PhoneVerificationStatus {
  phoneVerified: boolean;
  maskedPhone: string | null;
}

export interface AdminOverviewData {
  storage: StorageStats;
  verifiedCreatorsCount: number;
  bulksmsConfigured: boolean;
  r2Configured: boolean;
  rtmpConfigured: boolean;
  adsenseConfigured: boolean;
  superAdminMaskedPhone: string;
}

export interface UploadResult {
  fileId: string;
  kind: UploadKind;
  url: string;
  mimeType: string;
  sizeBytes: number;
  ext: string;
}

