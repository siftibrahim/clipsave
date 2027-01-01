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
export type VideoMimeType = 'video/mp4' | 'video/webm' | 'video/quicktime' | 'video/ogg' | (string & {});
export type NotifyMode = 'all' | 'personalized' | 'none';
export type LiveStreamStatus = 'live' | 'scheduled' | 'ended';
export type UploadKind = 'video' | 'thumbnail' | 'avatar' | 'banner' | 'subtitle' | 'postImage';
export type PostReactionType = 'like' | 'love' | 'laugh' | 'wow' | 'sad' | 'fire';
export type VideoReactionType = PostReactionType | 'dislike';

export interface UserProfile {
  uid: string;
  displayName: string;
  photoURL?: string;
  role: 'user' | 'admin';
  accountType?: 'user' | 'channel_owner';
  isChannelOwner?: boolean;
  emailVerified?: boolean;
  phoneVerified?: boolean;
  adminVerified?: boolean;
  emailMasked?: string;
  fullEmail?: string;
  maskedPhone?: string;
  fullPhone?: string;
  source?: 'firestore' | 'server_directory';
  language: AppLanguage;
  theme: AppTheme;
  historyPaused?: boolean;
  suspended?: boolean;
  banned?: boolean;
  banReason?: string;
  commentsDisabled?: boolean;
  shortsDisabled?: boolean;
  liveDisabled?: boolean;
  namePendingSync?: boolean;
  lastIp?: string;
  lastLocation?: string;
  lastDevice?: string;
  lastOriginAt?: string;
  createdAtMs?: number;
  updatedAtMs?: number;
}

export interface Channel {
  uid: string;
  name: string;
  handle: string;
  description: string;
  category?: VideoCategory;
  avatarUrl?: string;
  bannerUrl?: string;
  subscribersCount: number;
  videosCount: number;
  verified?: boolean;
  ownerVerified?: boolean;
  emailVerified?: boolean;
  phoneVerified?: boolean;
  accountType?: 'user' | 'channel_owner';
  source?: 'firestore' | 'server_directory';
  suspended?: boolean;
  monetized?: boolean;
  monetizationStatus?: 'none' | 'pending' | 'approved' | 'rejected' | 'suspended';
  shortsDisabled?: boolean;
  liveDisabled?: boolean;
  commentsDisabled?: boolean;
  restrictionsNote?: string;
  namePendingSync?: boolean;
  lastIp?: string;
  lastLocation?: string;
  lastDevice?: string;
  lastOriginAt?: string;
  createdAt?: number;
  updatedAt?: number;
}

export interface PublishOriginRecord {
  ip: string;
  ipType: 'public' | 'private' | 'local';
  deviceType: 'Mobile' | 'Tablet' | 'Desktop' | 'Bot' | 'Unknown';
  os: string;
  browser: string;
  userAgent: string;
  city: string;
  region: string;
  country: string;
  countryCode: string;
  postal: string;
  isp: string;
  timezone: string;
  latitude: number | null;
  longitude: number | null;
  locationLabel: string;
  source: 'proxy_headers' | 'ip_lookup' | 'local' | 'unknown';
  action: 'uploaded' | 'published' | 'scheduled' | 'visibility_changed' | 'updated';
  clientTimezone?: string;
  clientLanguage?: string;
  recordedAt: string;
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
  watchSeconds?: number;
  likesCount: number;
  dislikesCount: number;
  commentsCount: number;
  pinnedCommentId?: string;
  softDeleted?: boolean;
  moderationNote?: string;
  ageRestricted?: boolean;
  contentWarning?: string;
  safetyVerdict?: 'safe' | 'age_restricted' | 'review' | 'block';
  safetyScore?: number;
  filterPreset?: string;
  location?: string;
  madeForKids?: boolean;
  overlayText?: string;
  ownerVerified?: boolean;
  sourceType?: 'native' | 'youtube';
  externalVideoId?: string;
  publishOrigin?: PublishOriginRecord;
  publishHistory?: PublishOriginRecord[];
  source?: 'firestore' | 'server_directory';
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
  category?: 'general' | 'copyright' | 'spam' | 'abuse';
  resolutionNote?: string;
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
  logoUrl?: string;
  faviconUrl?: string;
  homepageLayout?: 'grid' | 'compact' | 'featured';
  defaultTheme?: 'light' | 'dark';
  defaultLanguage?: 'bn' | 'en';
  uploadMaxMb?: number;
  registrationEnabled?: boolean;
  uploadEnabled?: boolean;
  shortsEnabled?: boolean;
  liveEnabled?: boolean;
  commentsEnabled?: boolean;
  communityEnabled?: boolean;
  adsEnabled?: boolean;
  monetizationEnabled?: boolean;
  newChannelsEnabled?: boolean;
  publicSharingEnabled?: boolean;
  youtubeEmbedsEnabled?: boolean;
  temporaryShutdown?: boolean;
  emergencyLockdown?: boolean;
}

export interface AdPlacement {
  adId: string;
  name: string;
  format: 'banner' | 'pre_roll' | 'mid_roll' | 'display';
  network: string;
  placement: string;
  slotId?: string;
  targetUrl?: string;
  imageUrl?: string;
  enabled: boolean;
  frequencyMin?: number;
  impressions: number;
  clicks: number;
  revenueUsd: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface MonetizationApp {
  appId: string;
  ownerUid: string;
  channelName: string;
  subscribersCount: number;
  watchHours: number;
  status: 'pending' | 'approved' | 'rejected' | 'suspended';
  reviewNote?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface TransactionRecord {
  txId: string;
  ownerUid?: string;
  type: 'ad_revenue' | 'commission' | 'creator_earning' | 'payout' | 'expense' | 'adjustment';
  amountUsd: number;
  note?: string;
  actorUid: string;
  createdAtMs: number;
}

export interface AnnouncementRecord {
  announcementId: string;
  title: string;
  message: string;
  audience: 'all' | 'creators' | 'selected';
  type: 'system' | 'maintenance' | 'feature' | 'warning';
  scheduledFor?: string;
  sentCount: number;
  createdBy: string;
  createdAtMs: number;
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
  r2PublicUrlConfigured?: boolean;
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
  phoneVerifiedCount?: number;
  totalUsersCount?: number;
  regularUsersCount?: number;
  verifiedChannelsCount?: number;
  bulksmsConfigured: boolean;
  r2Configured: boolean;
  rtmpConfigured: boolean;
  adsenseConfigured: boolean;
  superAdminMaskedPhone: string;
  activeSessionsCount?: number;
  securityAlertsCount?: number;
  backupsCount?: number;
  uptimeSec?: number;
}

export interface UploadResult {
  fileId: string;
  kind: UploadKind;
  url: string;
  mimeType: string;
  sizeBytes: number;
  ext: string;
  storage?: 'local' | 'r2';
}
