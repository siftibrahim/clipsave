import { auth } from './firebase';
import type { AdminRole, PermissionMatrix } from './rbac';

export interface StaffAdmin {
  adminId: string;
  uid?: string;
  email: string;
  displayName: string;
  phoneMasked?: string;
  role: AdminRole;
  active: boolean;
  suspended: boolean;
  isPrimary: boolean;
  permissions: PermissionMatrix;
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
}

export interface ServerAuditLog {
  logId: string;
  actorId: string;
  actorRole: string;
  actorLabel: string;
  action: string;
  targetType: string;
  targetId: string;
  previousValue: string;
  newValue: string;
  ip: string;
  status: 'success' | 'denied' | 'failed';
  timestamp: string;
}

export interface ServerPlatformState {
  website: {
    siteName: string;
    logoUrl: string;
    faviconUrl: string;
    description: string;
    seoTitle: string;
    seoDescription: string;
    homepageLayout: 'grid' | 'compact' | 'featured';
    defaultTheme: 'light' | 'dark';
    defaultLanguage: 'bn' | 'en';
    supportedLanguages: string[];
    videoCategories: string[];
    videoQualityOptions: string[];
    privacyUrl: string;
    termsUrl: string;
    guidelinesUrl: string;
  };
  controls: {
    registrationEnabled: boolean;
    uploadEnabled: boolean;
    shortsEnabled: boolean;
    liveEnabled: boolean;
    commentsEnabled: boolean;
    communityEnabled: boolean;
    adsEnabled: boolean;
    monetizationEnabled: boolean;
    newChannelsEnabled: boolean;
    publicSharingEnabled: boolean;
    youtubeEmbedsEnabled?: boolean;
    maintenanceMode: boolean;
    temporaryShutdown: boolean;
    emergencyLockdown: boolean;
  };
  monetization: {
    enabled: boolean;
    minSubscribers: number;
    minWatchHours: number;
    platformCommissionPct: number;
    estimatedRpmUsd: number;
  };
  ads: {
    enabled: boolean;
    bannerEnabled: boolean;
    preRollEnabled: boolean;
    midRollEnabled: boolean;
    displayEnabled: boolean;
    adFrequencyMinutes: number;
    defaultNetwork: string;
  };
  storage: {
    maxVideoMb: number;
    maxImageMb: number;
    storageProvider: 'local-disk' | 'r2';
    cdnEnabled: boolean;
  };
  backups: {
    autoBackupEnabled: boolean;
    frequencyHours: number;
    retentionCount: number;
    lastBackupAt: string | null;
  };
  updatedAt: string;
}

export interface ServerSecurityPayload {
  activeSessions: Array<{
    jti: string;
    role: string;
    label: string;
    maskedPhone?: string;
    ip: string;
    userAgent: string;
    createdAt: string;
    lastSeenAt: string;
    expiresAt: number;
    revoked: boolean;
  }>;
  allSessions: Array<{
    jti: string;
    role: string;
    label: string;
    maskedPhone?: string;
    ip: string;
    userAgent: string;
    createdAt: string;
    lastSeenAt: string;
    expiresAt: number;
    revoked: boolean;
  }>;
  events: Array<{
    eventId: string;
    type: string;
    label: string;
    ip: string;
    details: string;
    severity: 'info' | 'warning' | 'critical';
    timestamp: string;
  }>;
  alertsCount: number;
  primarySuperAdminProtected: boolean;
  mandatory2fa: boolean;
}

export interface SuperAdminIdentityPayload {
  ok: boolean;
  phoneLocal: string;
  phoneMasked: string;
  email: string;
  updatedAt: string;
  updatedBy: string;
  bulksmsConfigured?: boolean;
  refreshedSession?: {
    token: string;
    maskedPhone: string;
    expiresAt: number;
  };
}

export interface ServerBackupMeta {
  backupId: string;
  label: string;
  type: 'manual' | 'scheduled' | 'pre_restore';
  sizeBytes: number;
  checksumSha256: string;
  includesFirestoreSnapshot: boolean;
  verifiedAt?: string;
  createdBy: string;
  createdAt: string;
}

export interface ServerHealthPayload {
  uptimeSec: number;
  nodeVersion: string;
  platform: string;
  memoryRssBytes: number;
  memoryHeapUsedBytes: number;
  memoryHeapTotalBytes: number;
  cpuCount: number;
  loadAvg: number[];
  activeSessionsCount: number;
  failedLogins24h: number;
  backupsCount: number;
  lastBackupAt: string | null;
}

export interface AdminRbacMe {
  isAdmin: boolean;
  adminId?: string;
  role: AdminRole | null;
  label?: string;
  isPrimarySuperAdmin: boolean;
  permissions: PermissionMatrix | null;
  via?: 'otp_session' | 'firebase';
}

export async function getAdminAuthHeaders(overrideToken?: string): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (overrideToken) {
    headers.Authorization = `Bearer ${overrideToken}`;
    return headers;
  }
  if (auth.currentUser) {
    const idToken = await auth.currentUser.getIdToken();
    headers.Authorization = `Bearer ${idToken}`;
  }
  return headers;
}

export async function adminApi<T>(
  url: string,
  options: { method?: string; body?: unknown; headers?: Record<string, string>; token?: string } = {}
): Promise<T> {
  const authHeaders = await getAdminAuthHeaders(options.token);
  const resp = await fetch(url, {
    method: options.method || 'GET',
    headers: { ...authHeaders, ...(options.headers || {}) },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = (await resp.json().catch(() => ({}))) as T & { error?: string };
  if (!resp.ok) {
    throw new Error(data.error || `Request failed (${resp.status})`);
  }
  return data;
}

export interface ServerDirectoryUser {
  uid: string;
  displayName: string;
  photoURL?: string;
  emailMasked?: string;
  fullEmail?: string;
  maskedPhone?: string;
  fullPhone?: string;
  phoneVerified: boolean;
  emailVerified: boolean;
  adminVerified?: boolean;
  isChannelOwner: boolean;
  accountType: 'user' | 'channel_owner';
  role: 'user' | 'admin';
  language: 'bn' | 'en';
  theme: 'light' | 'dark';
  suspended: boolean;
  banned: boolean;
  banReason?: string;
  commentsDisabled?: boolean;
  shortsDisabled?: boolean;
  liveDisabled?: boolean;
  namePendingSync?: boolean;
  lastIp?: string;
  lastLocation?: string;
  lastDevice?: string;
  lastOriginAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ServerDirectoryChannel {
  uid: string;
  name: string;
  handle: string;
  description: string;
  avatarUrl?: string;
  bannerUrl?: string;
  subscribersCount: number;
  videosCount: number;
  verified: boolean;
  ownerVerified: boolean;
  emailVerified: boolean;
  phoneVerified: boolean;
  accountType: 'user' | 'channel_owner';
  suspended: boolean;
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
  createdAt: string;
  updatedAt: string;
}

export interface ServerDirectoryVideo {
  videoId: string;
  ownerUid: string;
  channelName: string;
  channelHandle?: string;
  channelAvatar?: string;
  title: string;
  description: string;
  category: string;
  tags: string[];
  videoFileId: string;
  videoUrl: string;
  thumbnailUrl: string;
  isShort: boolean;
  scheduledAt?: string;
  durationSec: number;
  fileSizeBytes: number;
  mimeType: string;
  visibility: 'public' | 'unlisted' | 'private';
  allowDownload: boolean;
  views: number;
  likesCount: number;
  commentsCount: number;
  softDeleted: boolean;
  moderationNote?: string;
  ownerVerified: boolean;
  publishOrigin?: import('../types/media').PublishOriginRecord;
  publishHistory?: import('../types/media').PublishOriginRecord[];
  createdAt: string;
  updatedAt: string;
}

export interface ServerDirectoryPayload {
  ok: boolean;
  users: ServerDirectoryUser[];
  channels: ServerDirectoryChannel[];
  videos: ServerDirectoryVideo[];
  summary: {
    totalUsers: number;
    verifiedChannelOwners: number;
    regularUsers: number;
    verifiedChannels: number;
    publicVideos: number;
  };
}

export async function syncCurrentUserToDirectory(payload: {
  displayName?: string;
  photoURL?: string;
  language?: string;
  theme?: string;
  channelName?: string;
  channelHandle?: string;
  channelDescription?: string;
  channelCategory?: string;
  channelAvatarUrl?: string;
  channelBannerUrl?: string;
  subscribersCount?: number;
  videosCount?: number;
  createChannel?: boolean;
}): Promise<void> {
  if (!auth.currentUser) return;
  try {
    const token = await auth.currentUser.getIdToken();
    await fetch('/api/directory/sync-me', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
  } catch {
    // non-blocking sync
  }
}

export async function syncVideoToDirectory(
  payload: Partial<ServerDirectoryVideo> & {
    videoId: string;
    publishAction?: 'uploaded' | 'published' | 'scheduled' | 'visibility_changed' | 'updated';
  }
): Promise<void> {
  if (!auth.currentUser) return;
  try {
    const token = await auth.currentUser.getIdToken();
    let clientTimezone = '';
    try {
      clientTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    } catch {
      // ignore
    }
    const clientLanguage = typeof navigator !== 'undefined' ? navigator.language || '' : '';
    await fetch('/api/directory/sync-video', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        ...payload,
        clientTimezone,
        clientLanguage,
      }),
    });
  } catch {
    // non-blocking sync
  }
}

export async function removeVideoFromDirectory(videoId: string): Promise<void> {
  if (!auth.currentUser) return;
  try {
    const token = await auth.currentUser.getIdToken();
    await fetch('/api/directory/remove-video', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ videoId }),
    });
  } catch {
    // non-blocking sync
  }
}

export function exportToCsv(filename: string, headers: string[], rows: (string | number | boolean | null | undefined)[][]): void {
  const escape = (v: unknown) => {
    const s = String(v ?? '');
    if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export type ChannelApplicationDocType = 'nid' | 'passport' | 'driving_license';
export type ChannelApplicationStatus = 'pending' | 'approved' | 'rejected';

export interface ChannelApplicationItem {
  uid: string;
  emailMasked: string;
  maskedPhone: string;
  channelName: string;
  channelHandle: string;
  channelDescription: string;
  legalName: string;
  docType: ChannelApplicationDocType;
  docNumber: string;
  docFrontFile: string;
  docBackFile: string;
  status: ChannelApplicationStatus;
  reviewNote: string;
  reviewedBy: string;
  reviewedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface MyChannelApplicationResponse {
  ok: boolean;
  emailVerified: boolean;
  phoneVerified: boolean;
  application: ChannelApplicationItem | null;
}

export interface AdminChannelApplicationsResponse {
  ok: boolean;
  applications: ChannelApplicationItem[];
  summary: {
    total: number;
    pending: number;
    approved: number;
    rejected: number;
  };
}

export async function fetchMyChannelApplication(): Promise<MyChannelApplicationResponse> {
  return adminApi<MyChannelApplicationResponse>('/api/channel-applications/me');
}

export async function submitChannelApplication(payload: {
  channelName: string;
  channelHandle: string;
  channelDescription?: string;
  legalName: string;
  docType: ChannelApplicationDocType;
  docNumber: string;
  docFrontDataUrl: string;
  docBackDataUrl?: string;
}): Promise<{ ok: boolean; application: ChannelApplicationItem }> {
  return adminApi<{ ok: boolean; application: ChannelApplicationItem }>('/api/channel-applications', {
    method: 'POST',
    body: payload,
  });
}

export async function fetchAdminChannelApplications(
  adminToken?: string
): Promise<AdminChannelApplicationsResponse> {
  return adminApi<AdminChannelApplicationsResponse>('/api/admin/channel-applications', {
    token: adminToken,
  });
}

export async function reviewChannelApplication(
  uid: string,
  status: 'approved' | 'rejected',
  reviewNote: string,
  adminToken?: string
): Promise<{ ok: boolean; application: ChannelApplicationItem }> {
  return adminApi<{ ok: boolean; application: ChannelApplicationItem }>(
    `/api/admin/channel-applications/${encodeURIComponent(uid)}`,
    {
      method: 'PATCH',
      token: adminToken,
      body: { status, reviewNote },
    }
  );
}

export async function fetchChannelApplicationDocBlobUrl(
  uid: string,
  side: 'front' | 'back',
  adminToken?: string
): Promise<string> {
  const headers: Record<string, string> = {};
  if (adminToken) {
    headers.Authorization = `Bearer ${adminToken}`;
  } else if (auth.currentUser) {
    const idToken = await auth.currentUser.getIdToken();
    headers.Authorization = `Bearer ${idToken}`;
  }
  const resp = await fetch(`/api/channel-applications/doc/${encodeURIComponent(uid)}/${side}`, {
    headers,
    cache: 'no-store',
  });
  if (!resp.ok) {
    throw new Error(`Failed to load document (${resp.status})`);
  }
  const blob = await resp.blob();
  return URL.createObjectURL(blob);
}

