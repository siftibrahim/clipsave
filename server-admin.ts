import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Request, Response } from 'express';
import {
  canPerform,
  getDefaultPermissionsForRole,
  RBAC_ACTIONS,
  RBAC_RESOURCES,
  type AdminRole,
  type PermissionMatrix,
  type RbacAction,
  type RbacResource,
} from './src/lib/rbac.ts';

export interface StaffAdminRecord {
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

export interface AuditLogRecord {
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

export interface ActiveSessionRecord {
  jti: string;
  role: AdminRole;
  label: string;
  maskedPhone?: string;
  ip: string;
  userAgent: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: number;
  revoked: boolean;
}

export interface SecurityEventRecord {
  eventId: string;
  type: 'login_success' | 'login_failed' | 'suspicious_login' | 'session_revoked' | 'lockdown' | 'rbac_denied' | 'reverify';
  label: string;
  ip: string;
  details: string;
  severity: 'info' | 'warning' | 'critical';
  timestamp: string;
}

export interface PlatformState {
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

export interface BackupMeta {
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

export interface DirectoryUserRecord {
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

export interface DirectoryChannelRecord {
  uid: string;
  name: string;
  handle: string;
  description: string;
  category?: string;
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

export interface DirectoryVideoRecord {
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
  publishOrigin?: PublishOriginRecord;
  publishHistory?: PublishOriginRecord[];
  createdAt: string;
  updatedAt: string;
}

export interface PlatformDirectoryStore {
  users: Record<string, DirectoryUserRecord>;
  channels: Record<string, DirectoryChannelRecord>;
  videos: Record<string, DirectoryVideoRecord>;
}

export interface ChannelApplicationRecord {
  uid: string;
  emailMasked: string;
  maskedPhone: string;
  channelName: string;
  channelHandle: string;
  channelDescription: string;
  legalName: string;
  docType: 'nid' | 'passport' | 'driving_license';
  docNumber: string;
  docFrontFile: string;
  docBackFile: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewNote: string;
  reviewedBy: string;
  reviewedAt: string;
  createdAt: string;
  updatedAt: string;
}

const VALID_ROLES = new Set<AdminRole>([
  'super_admin',
  'admin',
  'content_manager',
  'moderator',
  'finance_manager',
  'support_manager',
  'analytics_manager',
]);

export function sanitizeText(val: unknown, maxLen: number): string {
  return String(val ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, maxLen);
}

export function maskEmailAddress(email?: string): string {
  const clean = String(email || '').trim().toLowerCase();
  const at = clean.indexOf('@');
  if (at <= 0) return '';
  const local = clean.slice(0, at);
  const domain = clean.slice(at + 1);
  if (!domain) return '';
  const visible = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${visible}***@${domain}`;
}

export function sanitizeUrlOrEmpty(val: unknown, maxLen = 500): string {
  const s = String(val ?? '').trim().slice(0, maxLen);
  if (!s) return '';
  if (s.startsWith('/') && !s.startsWith('//')) return s;
  try {
    const parsed = new URL(s);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return s;
  } catch {
    // ignore invalid URL
  }
  return '';
}

function getClientIp(req: Request): string {
  const cf = String(req.headers['cf-connecting-ip'] || '').trim();
  const trueClient = String(req.headers['true-client-ip'] || '').trim();
  const realIp = String(req.headers['x-real-ip'] || '').trim();
  const xff = String(req.headers['x-forwarded-for'] || '').split(',')[0]?.trim();
  const raw = cf || trueClient || realIp || xff || req.ip || req.socket.remoteAddress || 'local';
  return raw.replace(/^::ffff:/i, '').trim().slice(0, 64) || 'local';
}

function classifyIp(ip: string): 'public' | 'private' | 'local' {
  const clean = ip.trim().toLowerCase();
  if (!clean || clean === 'local' || clean === 'localhost' || clean === '::1' || clean === '0.0.0.0') {
    return 'local';
  }
  const m4 = clean.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m4) {
    const [a, b, c, d] = [Number(m4[1]), Number(m4[2]), Number(m4[3]), Number(m4[4])];
    if (a > 255 || b > 255 || c > 255 || d > 255) return 'local';
    if (a === 127 || a === 0) return 'local';
    if (a === 10) return 'private';
    if (a === 192 && b === 168) return 'private';
    if (a === 172 && b >= 16 && b <= 31) return 'private';
    if (a === 169 && b === 254) return 'private';
    if (a === 100 && b >= 64 && b <= 127) return 'private';
    return 'public';
  }
  if (clean.includes(':')) {
    if (clean === '::' || clean === '::1') return 'local';
    if (clean.startsWith('fc') || clean.startsWith('fd') || clean.startsWith('fe80:')) return 'private';
    return 'public';
  }
  return 'local';
}

function parseUserAgentDetails(uaRaw: string): {
  deviceType: PublishOriginRecord['deviceType'];
  os: string;
  browser: string;
} {
  const ua = uaRaw || '';
  const low = ua.toLowerCase();
  let deviceType: PublishOriginRecord['deviceType'] = 'Desktop';
  if (/bot|crawl|spider|curl|wget|postman/.test(low)) deviceType = 'Bot';
  else if (/ipad|tablet|playbook|silk/.test(low) || (/android/.test(low) && !/mobile/.test(low))) deviceType = 'Tablet';
  else if (/mobi|iphone|ipod|android|blackberry|opera mini|iemobile/.test(low)) deviceType = 'Mobile';
  else if (!ua) deviceType = 'Unknown';

  let os = 'Unknown OS';
  const androidMatch = ua.match(/Android\s+([\d.]+)/i);
  const iosMatch = ua.match(/(?:iPhone OS|CPU OS)\s+([\d_]+)/i);
  const winMatch = ua.match(/Windows NT\s+([\d.]+)/i);
  const macMatch = ua.match(/Mac OS X\s+([\d_]+)/i);
  if (androidMatch) os = `Android ${androidMatch[1]}`;
  else if (iosMatch) os = `iOS ${iosMatch[1].replace(/_/g, '.')}`;
  else if (winMatch) {
    const ver = winMatch[1] === '10.0' ? '10/11' : winMatch[1];
    os = `Windows ${ver}`;
  } else if (macMatch) os = `macOS ${macMatch[1].replace(/_/g, '.')}`;
  else if (/CrOS/i.test(ua)) os = 'ChromeOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = 'Unknown Browser';
  const edgeMatch = ua.match(/Edg(?:A|iOS)?\/([\d.]+)/i);
  const oprMatch = ua.match(/(?:OPR|Opera)\/([\d.]+)/i);
  const chromeMatch = ua.match(/(?:Chrome|CriOS)\/([\d.]+)/i);
  const firefoxMatch = ua.match(/(?:Firefox|FxiOS)\/([\d.]+)/i);
  const safariMatch = ua.match(/Version\/([\d.]+).*Safari/i);
  if (edgeMatch) browser = `Edge ${edgeMatch[1].split('.')[0]}`;
  else if (oprMatch) browser = `Opera ${oprMatch[1].split('.')[0]}`;
  else if (chromeMatch) browser = `Chrome ${chromeMatch[1].split('.')[0]}`;
  else if (firefoxMatch) browser = `Firefox ${firefoxMatch[1].split('.')[0]}`;
  else if (safariMatch) browser = `Safari ${safariMatch[1].split('.')[0]}`;
  else if (/curl/i.test(ua)) browser = 'cURL';

  return { deviceType, os, browser };
}

interface GeoCacheEntry {
  city: string;
  region: string;
  country: string;
  countryCode: string;
  postal: string;
  isp: string;
  timezone: string;
  latitude: number | null;
  longitude: number | null;
  expiresAt: number;
}
const ipGeoCache = new Map<string, GeoCacheEntry>();

async function resolveGeoForPublicIp(ip: string): Promise<Omit<GeoCacheEntry, 'expiresAt'> | null> {
  if (classifyIp(ip) !== 'public') return null;
  const cached = ipGeoCache.get(ip);
  if (cached && cached.expiresAt > Date.now()) {
    return cached;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const resp = await fetch(`https://ipwho.is/${encodeURIComponent(ip)}`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    }).finally(() => clearTimeout(timer));
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      success?: boolean;
      city?: string;
      region?: string;
      country?: string;
      country_code?: string;
      postal?: string;
      latitude?: number;
      longitude?: number;
      connection?: { isp?: string; org?: string };
      timezone?: { id?: string };
    };
    if (data.success === false) return null;
    const entry: GeoCacheEntry = {
      city: sanitizeText(data.city || '', 80),
      region: sanitizeText(data.region || '', 80),
      country: sanitizeText(data.country || '', 80),
      countryCode: sanitizeText(data.country_code || '', 8).toUpperCase(),
      postal: sanitizeText(data.postal || '', 24),
      isp: sanitizeText(data.connection?.isp || data.connection?.org || '', 120),
      timezone: sanitizeText(data.timezone?.id || '', 64),
      latitude: typeof data.latitude === 'number' && Number.isFinite(data.latitude) ? data.latitude : null,
      longitude: typeof data.longitude === 'number' && Number.isFinite(data.longitude) ? data.longitude : null,
      expiresAt: Date.now() + 60 * 60 * 1000,
    };
    if (ipGeoCache.size > 500) {
      const oldestKey = ipGeoCache.keys().next().value;
      if (oldestKey) ipGeoCache.delete(oldestKey);
    }
    ipGeoCache.set(ip, entry);
    return entry;
  } catch {
    // Fallback geo provider when primary rate-limits or times out
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2500);
      const resp = await fetch(`https://ipapi.co/${encodeURIComponent(ip)}/json/`, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      }).finally(() => clearTimeout(timer));
      if (!resp.ok) return null;
      const d = (await resp.json()) as {
        error?: boolean;
        city?: string;
        region?: string;
        country_name?: string;
        country_code?: string;
        postal?: string;
        org?: string;
        timezone?: string;
        latitude?: number;
        longitude?: number;
      };
      if (d.error) return null;
      const fallbackEntry: GeoCacheEntry = {
        city: sanitizeText(d.city || '', 80),
        region: sanitizeText(d.region || '', 80),
        country: sanitizeText(d.country_name || '', 80),
        countryCode: sanitizeText(d.country_code || '', 8).toUpperCase(),
        postal: sanitizeText(d.postal || '', 24),
        isp: sanitizeText(d.org || '', 120),
        timezone: sanitizeText(d.timezone || '', 64),
        latitude: typeof d.latitude === 'number' && Number.isFinite(d.latitude) ? d.latitude : null,
        longitude: typeof d.longitude === 'number' && Number.isFinite(d.longitude) ? d.longitude : null,
        expiresAt: Date.now() + 60 * 60 * 1000,
      };
      ipGeoCache.set(ip, fallbackEntry);
      return fallbackEntry;
    } catch {
      return null;
    }
  }
}

async function capturePublishOrigin(
  req: Request,
  action: PublishOriginRecord['action'],
  clientMeta?: { timezone?: string; language?: string }
): Promise<PublishOriginRecord> {
  const ip = getClientIp(req);
  const ipType = classifyIp(ip);
  const rawUa = sanitizeText(req.headers['user-agent'] || '', 300);
  const { deviceType, os, browser } = parseUserAgentDetails(rawUa);

  let city = sanitizeText(
    req.headers['x-vercel-ip-city'] || req.headers['cf-ipcity'] || req.headers['x-appengine-city'] || req.headers['x-geo-city'] || '',
    80
  );
  let region = sanitizeText(
    req.headers['x-vercel-ip-country-region'] || req.headers['cf-region'] || req.headers['x-appengine-region'] || '',
    80
  );
  let country = sanitizeText(
    req.headers['x-vercel-ip-country'] || req.headers['cf-ipcountry'] || req.headers['x-appengine-country'] || '',
    80
  );
  let countryCode = country.length === 2 ? country.toUpperCase() : '';
  let postal = sanitizeText(req.headers['cf-postal-code'] || '', 24);
  let isp = '';
  let timezone = sanitizeText(req.headers['x-vercel-ip-timezone'] || req.headers['cf-timezone'] || '', 64);
  let latitude: number | null = null;
  let longitude: number | null = null;
  let source: PublishOriginRecord['source'] = city || country ? 'proxy_headers' : ipType !== 'public' ? 'local' : 'unknown';

  const latHdr = Number(req.headers['cf-iplatitude'] || req.headers['x-vercel-ip-latitude']);
  const lonHdr = Number(req.headers['cf-iplongitude'] || req.headers['x-vercel-ip-longitude']);
  if (Number.isFinite(latHdr) && Number.isFinite(lonHdr) && (latHdr !== 0 || lonHdr !== 0)) {
    latitude = latHdr;
    longitude = lonHdr;
  }

  if (ipType === 'public' && (!city || !isp)) {
    const lookedUp = await resolveGeoForPublicIp(ip);
    if (lookedUp) {
      if (!city) city = lookedUp.city;
      if (!region) region = lookedUp.region;
      if (!country) country = lookedUp.country;
      if (!countryCode) countryCode = lookedUp.countryCode;
      if (!postal) postal = lookedUp.postal;
      if (!isp) isp = lookedUp.isp;
      if (!timezone) timezone = lookedUp.timezone;
      if (latitude === null) latitude = lookedUp.latitude;
      if (longitude === null) longitude = lookedUp.longitude;
      source = 'ip_lookup';
    }
  }

  const placeParts = [city, region, country].filter(Boolean);
  const locationLabel =
    placeParts.length > 0
      ? placeParts.join(', ')
      : ipType === 'local'
        ? 'Localhost / Development'
        : ipType === 'private'
          ? 'Private Network'
          : 'Unknown Location';

  return {
    ip,
    ipType,
    deviceType,
    os,
    browser,
    userAgent: rawUa || 'Unknown',
    city,
    region,
    country,
    countryCode,
    postal,
    isp,
    timezone,
    latitude,
    longitude,
    locationLabel,
    source,
    action,
    clientTimezone: sanitizeText(clientMeta?.timezone || '', 64) || undefined,
    clientLanguage: sanitizeText(clientMeta?.language || '', 24) || undefined,
    recordedAt: new Date().toISOString(),
  };
}

function readJsonSafe<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as T;
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(filePath: string, data: unknown): void {
  const tmpPath = `${filePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
}

export interface AdminCaller {
  id: string;
  email?: string;
  role: AdminRole;
  label: string;
  isPrimarySuperAdmin: boolean;
  permissions: PermissionMatrix;
  jti?: string;
  via: 'otp_session' | 'firebase';
}

export interface AdminSubsystemDeps {
  dataRoot: string;
  primaryAdminEmail: string;
  superAdminMaskedPhone: string;
  getStorageStats: () => Record<string, unknown>;
  getVerifiedPhonesMap: () => Record<string, { uid: string; phone?: string; maskedPhone: string; verifiedAt: string; verified?: boolean; email?: string }>;
  verifySuperAdminToken: (authHeader?: string) => { jti: string; phoneMasked: string; expiresAt: number } | null;
  verifyFirebaseIdToken: (authHeader?: string) => Promise<{ uid: string; email: string; emailVerified: boolean; isAdmin: boolean }>;
  revokeAdminJti: (jti: string) => void;
  rateLimit: (maxPerMin: number) => (req: Request, res: Response, next: () => void) => void;
  manifestPath: string;
  verifiedPhonesPath: string;
}

export function createAdminSubsystem(deps: AdminSubsystemDeps) {
  const STAFF_PATH = path.resolve(deps.dataRoot, 'admin_rbac.json');
  const AUDIT_PATH = path.resolve(deps.dataRoot, 'audit_logs.json');
  const STATE_PATH = path.resolve(deps.dataRoot, 'platform_state.json');
  const SECURITY_PATH = path.resolve(deps.dataRoot, 'security_events.json');
  const SESSIONS_PATH = path.resolve(deps.dataRoot, 'active_sessions.json');
  const DIRECTORY_PATH = path.resolve(deps.dataRoot, 'platform_directory.json');
  const CHANNEL_APPS_PATH = path.resolve(deps.dataRoot, 'channel_applications.json');
  const KYC_DOCS_DIR = path.resolve(deps.dataRoot, 'kyc_docs');
  const BACKUPS_DIR = path.resolve(deps.dataRoot, 'backups');
  const BACKUPS_INDEX_PATH = path.resolve(BACKUPS_DIR, 'index.json');

  fs.mkdirSync(BACKUPS_DIR, { recursive: true });
  fs.mkdirSync(KYC_DOCS_DIR, { recursive: true });

  const defaultState = (): PlatformState => ({
    website: {
      siteName: 'TWING BOX',
      logoUrl: '',
      faviconUrl: '',
      description: 'Upload, stream, subscribe, comment, and share videos with built-in storage.',
      seoTitle: 'TWING BOX – Video Upload & Streaming Platform',
      seoDescription: 'Upload, stream, subscribe, comment, and share videos with built-in storage.',
      homepageLayout: 'grid',
      defaultTheme: 'light',
      defaultLanguage: 'en',
      supportedLanguages: ['bn', 'en'],
      videoCategories: [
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
      ],
      videoQualityOptions: ['360p', '480p', '720p', '1080p'],
      privacyUrl: '',
      termsUrl: '',
      guidelinesUrl: '',
    },
    controls: {
      registrationEnabled: true,
      uploadEnabled: true,
      shortsEnabled: true,
      liveEnabled: true,
      commentsEnabled: true,
      communityEnabled: true,
      adsEnabled: false,
      monetizationEnabled: true,
      newChannelsEnabled: true,
      publicSharingEnabled: true,
      youtubeEmbedsEnabled: false,
      maintenanceMode: false,
      temporaryShutdown: false,
      emergencyLockdown: false,
    },
    monetization: {
      enabled: true,
      minSubscribers: 500,
      minWatchHours: 1000,
      platformCommissionPct: 15,
      estimatedRpmUsd: 1.5,
    },
    ads: {
      enabled: false,
      bannerEnabled: false,
      preRollEnabled: false,
      midRollEnabled: false,
      displayEnabled: false,
      adFrequencyMinutes: 8,
      defaultNetwork: 'Direct / AdSense',
    },
    storage: {
      maxVideoMb: 102400,
      maxImageMb: 8,
      storageProvider: 'local-disk',
      cdnEnabled: false,
    },
    backups: {
      autoBackupEnabled: false,
      frequencyHours: 24,
      retentionCount: 10,
      lastBackupAt: null,
    },
    updatedAt: new Date().toISOString(),
  });

  const primaryStaffSeed = (): StaffAdminRecord => {
    const now = new Date().toISOString();
    return {
      adminId: 'primary-super-admin',
      email: deps.primaryAdminEmail.toLowerCase(),
      displayName: 'Primary Super Admin',
      phoneMasked: deps.superAdminMaskedPhone,
      role: 'super_admin',
      active: true,
      suspended: false,
      isPrimary: true,
      permissions: getDefaultPermissionsForRole('super_admin'),
      createdAt: now,
      updatedAt: now,
    };
  };

  let staff: StaffAdminRecord[] = readJsonSafe<StaffAdminRecord[]>(STAFF_PATH, []);
  if (!Array.isArray(staff) || staff.length === 0) {
    staff = [primaryStaffSeed()];
    writeJsonAtomic(STAFF_PATH, staff);
  } else if (!staff.some((s) => s.isPrimary)) {
    staff.unshift(primaryStaffSeed());
    writeJsonAtomic(STAFF_PATH, staff);
  }

  let auditLogs: AuditLogRecord[] = readJsonSafe<AuditLogRecord[]>(AUDIT_PATH, []);
  let platformState: PlatformState = (() => {
    const loaded = readJsonSafe<Partial<PlatformState>>(STATE_PATH, {});
    const base = defaultState();
    return {
      website: { ...base.website, ...(loaded.website || {}) },
      controls: { ...base.controls, ...(loaded.controls || {}) },
      monetization: { ...base.monetization, ...(loaded.monetization || {}) },
      ads: { ...base.ads, ...(loaded.ads || {}) },
      storage: { ...base.storage, ...(loaded.storage || {}) },
      backups: { ...base.backups, ...(loaded.backups || {}) },
      updatedAt: loaded.updatedAt || base.updatedAt,
    };
  })();

  let securityEvents: SecurityEventRecord[] = readJsonSafe<SecurityEventRecord[]>(SECURITY_PATH, []);
  let sessions: ActiveSessionRecord[] = readJsonSafe<ActiveSessionRecord[]>(SESSIONS_PATH, []);
  let backupIndex: BackupMeta[] = readJsonSafe<BackupMeta[]>(BACKUPS_INDEX_PATH, []);
  const stepUpTokens = new Map<string, { actorId: string; expiresAt: number }>();

  // Re-hydrate revoked sessions on startup so restarts don't un-revoke terminated sessions
  for (const s of sessions) {
    if (s.revoked) deps.revokeAdminJti(s.jti);
  }

  const saveStaff = () => writeJsonAtomic(STAFF_PATH, staff);
  const saveAudit = () => writeJsonAtomic(AUDIT_PATH, auditLogs);
  const saveState = () => {
    platformState.updatedAt = new Date().toISOString();
    writeJsonAtomic(STATE_PATH, platformState);
  };
  const saveSecurity = () => writeJsonAtomic(SECURITY_PATH, securityEvents);
  const saveSessions = () => writeJsonAtomic(SESSIONS_PATH, sessions);
  const saveBackupIndex = () => writeJsonAtomic(BACKUPS_INDEX_PATH, backupIndex);

  let directory: PlatformDirectoryStore = (() => {
    const loaded = readJsonSafe<Partial<PlatformDirectoryStore>>(DIRECTORY_PATH, {});
    return {
      users: loaded.users && typeof loaded.users === 'object' ? loaded.users : {},
      channels: loaded.channels && typeof loaded.channels === 'object' ? loaded.channels : {},
      videos: loaded.videos && typeof loaded.videos === 'object' ? loaded.videos : {},
    };
  })();

  const saveDirectory = () => writeJsonAtomic(DIRECTORY_PATH, directory);

  let channelApps: Record<string, ChannelApplicationRecord> = readJsonSafe<Record<string, ChannelApplicationRecord>>(
    CHANNEL_APPS_PATH,
    {}
  );
  const saveChannelApps = () => writeJsonAtomic(CHANNEL_APPS_PATH, channelApps);

  const decodeAndSaveKycImage = (
    uid: string,
    side: 'front' | 'back',
    dataUrl: string
  ): { fileName: string } | { error: string } => {
    const match = String(dataUrl || '').match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\r\n]+)$/);
    if (!match) {
      return { error: 'Document must be a valid JPEG, PNG, or WebP image.' };
    }
    const mime = match[1];
    const b64 = match[2].replace(/\s+/g, '');
    const buf = Buffer.from(b64, 'base64');
    if (buf.length < 128) {
      return { error: 'Uploaded document image is empty or corrupted.' };
    }
    if (buf.length > 3 * 1024 * 1024) {
      return { error: 'Each document image must be 3 MB or smaller.' };
    }
    // Validate actual file magic bytes
    const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    const isWebp = buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP';
    if ((mime === 'image/jpeg' && !isJpeg) || (mime === 'image/png' && !isPng) || (mime === 'image/webp' && !isWebp)) {
      return { error: 'Invalid image file signature.' };
    }
    const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
    const safeUid = uid.replace(/[^a-zA-Z0-9_\-]/g, '');
    const fileName = `${safeUid}-${side}-${Date.now()}.${ext}`;
    const targetPath = path.resolve(KYC_DOCS_DIR, path.basename(fileName));
    if (!targetPath.startsWith(KYC_DOCS_DIR + path.sep)) {
      return { error: 'Invalid document file path.' };
    }
    fs.writeFileSync(targetPath, buf);
    return { fileName };
  };

  const isPlaceholderName = (name?: string, emailMasked?: string, uid?: string) => {
    const clean = String(name || '').trim();
    if (!clean) return true;
    const prefix = emailMasked ? emailMasked.split('***')[0] : '';
    if (prefix && clean.toLowerCase() === prefix.toLowerCase() && clean.length <= 3) return true;
    if (uid && clean.toLowerCase() === `user ${uid.slice(0, 6).toLowerCase()}`) return true;
    return clean === 'Name Pending Sync';
  };

  const isPlaceholderHandle = (handle?: string, uid?: string) => {
    const clean = String(handle || '').trim().replace(/^@+/, '').toLowerCase();
    if (!clean) return true;
    if (/^(?:pending-sync|(?:channel|creator|user|ch|u)-[a-z0-9]{4,10})$/i.test(clean)) return true;
    if (uid) {
      const s6 = uid.slice(0, 6).toLowerCase();
      return (
        clean === `user-${s6}` ||
        clean === `channel-${s6}` ||
        clean === `creator-${s6}` ||
        clean === `ch-${s6}` ||
        clean === `u-${s6}`
      );
    }
    return false;
  };

  const upsertDirectoryFromPhone = (rec: {
    uid: string;
    maskedPhone: string;
    email?: string;
    phone?: string;
    verified?: boolean;
    verifiedAt?: string;
    channelName?: string;
    channelHandle?: string;
    emailVerified?: boolean;
  }) => {
    if (!rec.uid || !/^[a-zA-Z0-9_\-]{1,128}$/.test(rec.uid)) return;
    const now = new Date().toISOString();
    const prevUser = directory.users[rec.uid];
    const prevCh = directory.channels[rec.uid];
    const phoneVerified = rec.verified !== false;
    const emailVerified = typeof rec.emailVerified === 'boolean' ? rec.emailVerified : Boolean(prevUser?.emailVerified);
    const adminVerified = Boolean(prevUser?.adminVerified || prevCh?.verified);
    const appRec = channelApps[rec.uid];
    const isChannelOwner = Boolean(
      adminVerified || (emailVerified && phoneVerified) || appRec?.status === 'approved' || prevCh
    );
    const accountType: 'user' | 'channel_owner' = isChannelOwner ? 'channel_owner' : 'user';
    const emailMasked = rec.email ? maskEmailAddress(rec.email) : prevUser?.emailMasked || '';

    const suppliedName = sanitizeText(rec.channelName || '', 80);
    const prevRealName = !isPlaceholderName(prevUser?.displayName, emailMasked, rec.uid)
      ? prevUser!.displayName
      : !isPlaceholderName(prevCh?.name, emailMasked, rec.uid)
        ? prevCh!.name
        : '';
    const finalDisplayName = suppliedName || prevRealName || 'Name Pending Sync';
    const namePendingSync = !suppliedName && !prevRealName;

    const suppliedHandle = rec.channelHandle
      ? sanitizeText(rec.channelHandle, 40).toLowerCase().replace(/[^a-z0-9_\-]/g, '')
      : '';
    const cleanSupplied = suppliedHandle && !isPlaceholderHandle(suppliedHandle, rec.uid) ? suppliedHandle : '';
    const prevRealHandle = !isPlaceholderHandle(prevCh?.handle, rec.uid) ? prevCh!.handle : '';
    const finalHandle = cleanSupplied || prevRealHandle || '';

    directory.users[rec.uid] = {
      uid: rec.uid,
      displayName: finalDisplayName,
      photoURL: prevUser?.photoURL || '',
      emailMasked,
      fullEmail: rec.email || prevUser?.fullEmail || '',
      maskedPhone: rec.maskedPhone || prevUser?.maskedPhone || '',
      fullPhone: rec.phone || prevUser?.fullPhone || '',
      phoneVerified,
      emailVerified,
      adminVerified,
      isChannelOwner,
      accountType,
      role: prevUser?.role || 'user',
      language: prevUser?.language || 'bn',
      theme: prevUser?.theme || 'light',
      suspended: Boolean(prevUser?.suspended),
      banned: Boolean(prevUser?.banned),
      banReason: prevUser?.banReason || '',
      commentsDisabled: Boolean(prevUser?.commentsDisabled),
      shortsDisabled: Boolean(prevUser?.shortsDisabled),
      liveDisabled: Boolean(prevUser?.liveDisabled),
      namePendingSync,
      createdAt: prevUser?.createdAt || rec.verifiedAt || now,
      updatedAt: now,
    };

    if (prevCh || suppliedName || isChannelOwner) {
      directory.channels[rec.uid] = {
        uid: rec.uid,
        name: suppliedName || prevRealName || 'Name Pending Sync',
        handle: finalHandle,
        description: prevCh?.description || '',
        avatarUrl: prevCh?.avatarUrl || '',
        bannerUrl: prevCh?.bannerUrl || '',
        subscribersCount: Number(prevCh?.subscribersCount || 0),
        videosCount: Number(prevCh?.videosCount || 0),
        verified: Boolean(prevCh?.verified || adminVerified),
        ownerVerified: isChannelOwner,
        emailVerified,
        phoneVerified,
        accountType,
        suspended: Boolean(prevCh?.suspended || prevUser?.suspended || prevUser?.banned),
        monetized: Boolean(prevCh?.monetized),
        monetizationStatus: prevCh?.monetizationStatus || 'none',
        shortsDisabled: Boolean(prevCh?.shortsDisabled || prevUser?.shortsDisabled),
        liveDisabled: Boolean(prevCh?.liveDisabled || prevUser?.liveDisabled),
        commentsDisabled: Boolean(prevCh?.commentsDisabled || prevUser?.commentsDisabled),
        restrictionsNote: prevCh?.restrictionsNote || '',
        namePendingSync,
        createdAt: prevCh?.createdAt || rec.verifiedAt || now,
        updatedAt: now,
      };
    }
    saveDirectory();
  };

  // Seed directory & normalize any legacy truncated email-prefix placeholder names (like "tw" / "@user-2clv6g")
  (() => {
    const phonesMap = deps.getVerifiedPhonesMap();
    let changed = false;
    for (const rec of Object.values(phonesMap)) {
      if (!rec?.uid) continue;
      const existingUser = directory.users[rec.uid];
      const existingCh = directory.channels[rec.uid];
      const hasStalePlaceholder =
        isPlaceholderName(existingUser?.displayName, existingUser?.emailMasked, rec.uid) &&
        !existingUser?.namePendingSync;
      const hasStaleHandle =
        isPlaceholderHandle(existingCh?.handle, rec.uid) && !existingCh?.namePendingSync;
      if (
        !existingUser ||
        existingUser.maskedPhone !== rec.maskedPhone ||
        existingUser.phoneVerified !== (rec.verified !== false) ||
        hasStalePlaceholder ||
        hasStaleHandle
      ) {
        upsertDirectoryFromPhone(rec);
        changed = true;
      }
    }
    if (changed || !fs.existsSync(DIRECTORY_PATH)) {
      saveDirectory();
    }
  })();

  const appendAudit = (entry: Omit<AuditLogRecord, 'logId' | 'timestamp'>) => {
    const rec: AuditLogRecord = {
      logId: `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
      ...entry,
      previousValue: sanitizeText(entry.previousValue, 500),
      newValue: sanitizeText(entry.newValue, 500),
      timestamp: new Date().toISOString(),
    };
    auditLogs.unshift(rec);
    if (auditLogs.length > 2000) auditLogs = auditLogs.slice(0, 2000);
    saveAudit();
    return rec;
  };

  const appendSecurityEvent = (entry: Omit<SecurityEventRecord, 'eventId' | 'timestamp'>) => {
    const rec: SecurityEventRecord = {
      eventId: `sec_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
      ...entry,
      details: sanitizeText(entry.details, 300),
      timestamp: new Date().toISOString(),
    };
    securityEvents.unshift(rec);
    if (securityEvents.length > 1000) securityEvents = securityEvents.slice(0, 1000);
    saveSecurity();
    return rec;
  };

  const recordSessionStart = (jti: string, maskedPhone: string, req: Request) => {
    const now = new Date().toISOString();
    const rec: ActiveSessionRecord = {
      jti,
      role: 'super_admin',
      label: 'Super Admin OTP Session',
      maskedPhone,
      ip: getClientIp(req),
      userAgent: sanitizeText(req.headers['user-agent'] || 'Unknown', 160),
      createdAt: now,
      lastSeenAt: now,
      expiresAt: Date.now() + 24 * 60 * 60 * 1000,
      revoked: false,
    };
    sessions.unshift(rec);
    if (sessions.length > 100) sessions = sessions.slice(0, 100);
    saveSessions();
    appendSecurityEvent({
      type: 'login_success',
      label: `Super Admin (${maskedPhone})`,
      ip: rec.ip,
      details: 'Authenticated via 6-digit SMS OTP',
      severity: 'info',
    });
  };

  const recordFailedLogin = (label: string, ip: string, details: string) => {
    const now = Date.now();
    const recentSameIp = securityEvents.filter(
      (e) => e.type === 'login_failed' && e.ip === ip && now - Date.parse(e.timestamp) < 15 * 60_000
    ).length;
    appendSecurityEvent({
      type: 'login_failed',
      label: sanitizeText(label, 80),
      ip,
      details,
      severity: recentSameIp >= 3 ? 'critical' : 'warning',
    });
    if (recentSameIp === 3) {
      appendSecurityEvent({
        type: 'suspicious_login',
        label: sanitizeText(label, 80),
        ip,
        details: 'Multiple failed login attempts detected within 15 minutes.',
        severity: 'critical',
      });
    }
  };

  const sanitizePermissions = (input: unknown): PermissionMatrix => {
    const clean = getDefaultPermissionsForRole('moderator');
    const src = (input && typeof input === 'object' ? input : {}) as Record<string, Record<string, unknown>>;
    for (const r of RBAC_RESOURCES) {
      const row = src[r] && typeof src[r] === 'object' ? src[r] : {};
      clean[r] = {
        view: Boolean(row.view),
        create: Boolean(row.create),
        edit: Boolean(row.edit),
        delete: Boolean(row.delete),
        approve: Boolean(row.approve),
        reject: Boolean(row.reject),
        manage: Boolean(row.manage),
      };
    }
    return clean;
  };

  const resolveCaller = async (req: Request): Promise<AdminCaller | null> => {
    const authHeader = req.headers.authorization;
    const sa = deps.verifySuperAdminToken(authHeader);
    if (sa) {
      const sess = sessions.find((s) => s.jti === sa.jti);
      if (sess?.revoked) return null;
      if (sess) {
        sess.lastSeenAt = new Date().toISOString();
      }
      return {
        id: 'primary-super-admin',
        role: 'super_admin',
        label: `Super Admin (${sa.phoneMasked})`,
        isPrimarySuperAdmin: true,
        permissions: getDefaultPermissionsForRole('super_admin'),
        jti: sa.jti,
        via: 'otp_session',
      };
    }

    try {
      const fbUser = await deps.verifyFirebaseIdToken(authHeader);
      if (fbUser.isAdmin) {
        return {
          id: fbUser.uid,
          email: fbUser.email,
          role: 'super_admin',
          label: fbUser.email || 'Primary Super Admin',
          isPrimarySuperAdmin: true,
          permissions: getDefaultPermissionsForRole('super_admin'),
          via: 'firebase',
        };
      }
      if (!fbUser.emailVerified) return null;
      const match = staff.find(
        (s) =>
          (s.uid && s.uid === fbUser.uid) ||
          (s.email && s.email.toLowerCase() === fbUser.email.toLowerCase())
      );
      if (!match || !match.active || match.suspended) return null;
      if (!match.uid) {
        match.uid = fbUser.uid;
      }
      match.lastLoginAt = new Date().toISOString();
      saveStaff();
      return {
        id: match.adminId,
        email: match.email,
        role: match.role,
        label: `${match.displayName} (${match.role})`,
        isPrimarySuperAdmin: match.isPrimary,
        permissions: match.permissions,
        via: 'firebase',
      };
    } catch {
      return null;
    }
  };

  const requirePermission = async (
    req: Request,
    res: Response,
    resource: RbacResource,
    action: RbacAction
  ): Promise<AdminCaller | null> => {
    const caller = await resolveCaller(req);
    if (!caller) {
      res.status(401).json({ error: 'Administrative authentication required.' });
      return null;
    }
    if (!canPerform(caller.permissions, caller.role, resource, action)) {
      appendAudit({
        actorId: caller.id,
        actorRole: caller.role,
        actorLabel: caller.label,
        action: `rbac_denied:${resource}.${action}`,
        targetType: resource,
        targetId: '',
        previousValue: '',
        newValue: '',
        ip: getClientIp(req),
        status: 'denied',
      });
      res.status(403).json({ error: `Permission denied: ${resource}.${action} required.` });
      return null;
    }
    return caller;
  };

  const requireSuperAdmin = async (req: Request, res: Response): Promise<AdminCaller | null> => {
    const caller = await resolveCaller(req);
    if (!caller) {
      res.status(401).json({ error: 'Super Admin authentication required.' });
      return null;
    }
    if (caller.role !== 'super_admin') {
      appendAudit({
        actorId: caller.id,
        actorRole: caller.role,
        actorLabel: caller.label,
        action: 'super_admin_only_denied',
        targetType: 'rbac',
        targetId: req.path,
        previousValue: '',
        newValue: '',
        ip: getClientIp(req),
        status: 'denied',
      });
      res.status(403).json({ error: 'Only Super Admin can perform this operation.' });
      return null;
    }
    return caller;
  };

  const resolveConfinedBackupFile = (backupId: string): string | null => {
    if (!/^[a-zA-Z0-9_\-]{6,64}$/.test(backupId)) return null;
    const target = path.resolve(BACKUPS_DIR, `${backupId}.json`);
    if (!target.startsWith(BACKUPS_DIR + path.sep)) return null;
    return target;
  };

  const createBackupInternal = (
    type: BackupMeta['type'],
    label: string,
    createdBy: string,
    firestoreSnapshot?: Record<string, unknown>
  ): BackupMeta => {
    const backupId = `bkp_${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}_${crypto.randomBytes(3).toString('hex')}`;
    const payload = {
      meta: {
        backupId,
        label: sanitizeText(label, 120) || `${type} backup`,
        type,
        createdBy,
        createdAt: new Date().toISOString(),
      },
      serverData: {
        manifest: readJsonSafe<Record<string, unknown>>(deps.manifestPath, {}),
        verifiedPhonesCount: Object.keys(deps.getVerifiedPhonesMap()).length,
        platformState,
        adminRbac: staff,
        auditLogsCount: auditLogs.length,
        securityEventsCount: securityEvents.length,
      },
      ...(firestoreSnapshot ? { firestoreSnapshot } : {}),
    };
    const raw = JSON.stringify(payload, null, 2);
    const checksumSha256 = crypto.createHash('sha256').update(raw).digest('hex');
    const filePath = resolveConfinedBackupFile(backupId)!;
    fs.writeFileSync(filePath, raw, { encoding: 'utf8', mode: 0o600 });
    const sizeBytes = Buffer.byteLength(raw, 'utf8');
    const meta: BackupMeta = {
      backupId,
      label: payload.meta.label,
      type,
      sizeBytes,
      checksumSha256,
      includesFirestoreSnapshot: Boolean(firestoreSnapshot),
      createdBy,
      createdAt: payload.meta.createdAt,
    };
    backupIndex.unshift(meta);
    // Enforce retention cap
    const cap = Math.max(2, Math.min(50, platformState.backups.retentionCount || 10));
    while (backupIndex.length > cap) {
      const removed = backupIndex.pop();
      if (removed) {
        const rmPath = resolveConfinedBackupFile(removed.backupId);
        if (rmPath && fs.existsSync(rmPath)) {
          fs.unlinkSync(rmPath);
        }
      }
    }
    platformState.backups.lastBackupAt = meta.createdAt;
    saveBackupIndex();
    saveState();
    return meta;
  };

  const getSuperAdminUids = (): string[] => {
    const uids = new Set<string>();
    const primaryMasked = maskEmailAddress(deps.primaryAdminEmail);
    for (const s of staff) {
      if (s.isPrimary && s.uid) uids.add(s.uid);
    }
    for (const u of Object.values(directory.users)) {
      if (u.role === 'admin' && primaryMasked && u.emailMasked === primaryMasked) {
        uids.add(u.uid);
      }
    }
    return Array.from(uids);
  };

  const getPublicPlatformConfig = () => ({
    website: platformState.website,
    controls: platformState.controls,
    monetization: {
      enabled: platformState.monetization.enabled,
      minSubscribers: platformState.monetization.minSubscribers,
      minWatchHours: platformState.monetization.minWatchHours,
      platformCommissionPct: platformState.monetization.platformCommissionPct,
    },
    ads: {
      enabled: platformState.ads.enabled && platformState.controls.adsEnabled,
      bannerEnabled: platformState.ads.bannerEnabled,
      preRollEnabled: platformState.ads.preRollEnabled,
      midRollEnabled: platformState.ads.midRollEnabled,
      displayEnabled: platformState.ads.displayEnabled,
    },
    storage: {
      maxVideoMb: platformState.storage.maxVideoMb,
      maxImageMb: platformState.storage.maxImageMb,
    },
    superAdminUids: getSuperAdminUids(),
    updatedAt: platformState.updatedAt,
  });

  const registerRoutes = (app: import('express').Express) => {
    // Public non-secret config for honoring global switches across the main site
    app.get('/api/platform/public-config', (_req, res) => {
      res.json(getPublicPlatformConfig());
    });

    // Effective role & permissions for the signed-in admin/staff member
    app.get('/api/admin/rbac/me', deps.rateLimit(60), async (req, res) => {
      const caller = await resolveCaller(req);
      if (!caller) {
        res.json({ isAdmin: false, role: null, permissions: null, isPrimarySuperAdmin: false });
        return;
      }
      res.json({
        isAdmin: true,
        adminId: caller.id,
        role: caller.role,
        label: caller.label,
        isPrimarySuperAdmin: caller.isPrimarySuperAdmin,
        permissions: caller.permissions,
        via: caller.via,
      });
    });

    // Masked creator phone verification status for Super Admin Users/Channels tables (never raw phone!)
    app.get('/api/admin/creator-phones', deps.rateLimit(60), async (req, res) => {
      const caller = await requirePermission(req, res, 'users', 'view');
      if (!caller) return;
      const map = deps.getVerifiedPhonesMap();
      const summary = Object.values(map).map((r) => ({
        uid: r.uid,
        maskedPhone: r.maskedPhone,
        phoneVerified: r.verified !== false,
        verified: r.verified !== false,
        verifiedAt: r.verifiedAt,
      }));
      res.json({ phones: summary });
    });

    // Live server-side directory snapshot for Super Admin (works even on OTP-only login!)
    app.get('/api/admin/directory', deps.rateLimit(60), async (req, res) => {
      const caller = await requirePermission(req, res, 'users', 'view');
      if (!caller) return;
      // Ensure latest verified_phones entries are reflected
      const phonesMap = deps.getVerifiedPhonesMap();
      for (const rec of Object.values(phonesMap)) {
        if (rec?.uid && !directory.users[rec.uid]) {
          upsertDirectoryFromPhone(rec);
        }
      }
      const userList = Object.values(directory.users)
        .map((u) => {
          const pRec = phonesMap[u.uid];
          return {
            ...u,
            fullPhone: u.fullPhone || pRec?.phone || '',
            fullEmail: u.fullEmail || pRec?.email || '',
          };
        })
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
      const channelList = Object.values(directory.channels).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
      const videoList = Object.values(directory.videos).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
      const verifiedChannelOwners = userList.filter((u) => u.isChannelOwner).length;
      const regularUsers = userList.length - verifiedChannelOwners;
      res.json({
        ok: true,
        users: userList,
        channels: channelList,
        videos: videoList,
        summary: {
          totalUsers: userList.length,
          verifiedChannelOwners,
          regularUsers,
          verifiedChannels: channelList.filter((c) => c.ownerVerified || c.verified).length,
          publicVideos: videoList.filter((v) => v.visibility === 'public' && !v.softDeleted && v.ownerVerified).length,
        },
      });
    });

    // Full Super Admin control over server directory users (works on OTP-only login AND Firebase Admin!)
    app.patch('/api/admin/directory/users/:uid', deps.rateLimit(60), async (req, res) => {
      const caller = await requirePermission(req, res, 'users', 'edit');
      if (!caller) return;
      const uid = String(req.params.uid || '').trim();
      if (!/^[a-zA-Z0-9_\-]{1,128}$/.test(uid)) {
        res.status(400).json({ error: 'Invalid user ID.' });
        return;
      }
      const userRec = directory.users[uid];
      if (!userRec) {
        res.status(404).json({ error: 'User not found in server directory.' });
        return;
      }
      const body = (req.body || {}) as {
        displayName?: string;
        language?: string;
        theme?: string;
        role?: 'user' | 'admin';
        channelName?: string;
        channelHandle?: string;
        channelDescription?: string;
        emailVerified?: boolean;
        phoneVerified?: boolean;
        adminVerified?: boolean;
        suspended?: boolean;
        banned?: boolean;
        banReason?: string;
        commentsDisabled?: boolean;
        shortsDisabled?: boolean;
        liveDisabled?: boolean;
      };
      const now = new Date().toISOString();
      if (typeof body.displayName === 'string' && body.displayName.trim()) {
        userRec.displayName = sanitizeText(body.displayName, 80);
        userRec.namePendingSync = false;
      }
      if (body.language === 'bn' || body.language === 'en') userRec.language = body.language;
      if (body.theme === 'light' || body.theme === 'dark') userRec.theme = body.theme;
      if ((body.role === 'user' || body.role === 'admin') && caller.role === 'super_admin') {
        userRec.role = body.role;
      }
      if (typeof body.emailVerified === 'boolean') userRec.emailVerified = body.emailVerified;
      if (typeof body.phoneVerified === 'boolean') userRec.phoneVerified = body.phoneVerified;
      if (typeof body.adminVerified === 'boolean') userRec.adminVerified = body.adminVerified;
      if (typeof body.suspended === 'boolean') userRec.suspended = body.suspended;
      if (typeof body.banned === 'boolean') {
        userRec.banned = body.banned;
        if (body.banned) userRec.suspended = true;
      }
      if (typeof body.banReason === 'string') userRec.banReason = sanitizeText(body.banReason, 240);
      if (typeof body.commentsDisabled === 'boolean') userRec.commentsDisabled = body.commentsDisabled;
      if (typeof body.shortsDisabled === 'boolean') userRec.shortsDisabled = body.shortsDisabled;
      if (typeof body.liveDisabled === 'boolean') userRec.liveDisabled = body.liveDisabled;

      userRec.isChannelOwner = Boolean(userRec.adminVerified || (userRec.emailVerified && userRec.phoneVerified));
      userRec.accountType = userRec.isChannelOwner ? 'channel_owner' : 'user';
      userRec.updatedAt = now;

      const normalizeHandle = (raw: string): string =>
        sanitizeText(raw || '', 40)
          .replace(/^@+/, '')
          .toLowerCase()
          .replace(/[^a-z0-9_\-]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 32);
      const RESERVED_HANDLES = new Set([
        'admin', 'api', 'support', 'help', 'privacy', 'terms',
        'settings', 'studio', 'upload', 'watch', 'shorts', 'live',
        'search', 'channel', 'channels', 'login', 'signup', 'auth',
      ]);
      const checkHandleConflict = (handle: string, excludeUid: string): 'invalid' | 'reserved' | 'taken' | null => {
        if (!handle || handle.length < 2 || !/^[a-z0-9_-]{2,40}$/.test(handle)) return 'invalid';
        if (RESERVED_HANDLES.has(handle)) return 'reserved';
        for (const ch of Object.values(directory.channels)) {
          if (ch.uid !== excludeUid && normalizeHandle(ch.handle || '') === handle) return 'taken';
        }
        for (const appItem of Object.values(channelApps)) {
          if (
            appItem.uid !== excludeUid &&
            (appItem.status === 'pending' || appItem.status === 'approved') &&
            normalizeHandle(appItem.channelHandle || '') === handle
          ) {
            return 'taken';
          }
        }
        return null;
      };

      if (!directory.channels[uid]) {
        const requestedHandle = normalizeHandle(body.channelHandle || '');
        if (requestedHandle) {
          const conflict = checkHandleConflict(requestedHandle, uid);
          if (conflict === 'reserved') {
            res.status(409).json({ error: `ইউজারনেম "@${requestedHandle}" সংরক্ষিত (reserved)। অন্য একটি দিন।` });
            return;
          }
          if (conflict === 'taken') {
            res.status(409).json({ error: `ইউজারনেম "@${requestedHandle}" ইতিমধ্যে অন্য একটি চ্যানেলে ব্যবহৃত হয়েছে।` });
            return;
          }
        }
        directory.channels[uid] = {
          uid,
          name: sanitizeText(body.channelName || userRec.displayName, 80),
          handle: requestedHandle && !isPlaceholderHandle(requestedHandle, uid) ? requestedHandle : '',
          description: sanitizeText(body.channelDescription || '', 500),
          subscribersCount: 0,
          videosCount: 0,
          verified: Boolean(userRec.adminVerified),
          ownerVerified: userRec.isChannelOwner,
          emailVerified: userRec.emailVerified,
          phoneVerified: userRec.phoneVerified,
          accountType: userRec.accountType,
          suspended: Boolean(userRec.suspended || userRec.banned),
          namePendingSync: Boolean(userRec.namePendingSync && !body.channelName),
          createdAt: now,
          updatedAt: now,
        };
      } else {
        const ch = directory.channels[uid];
        if (typeof body.channelName === 'string' && body.channelName.trim()) {
          ch.name = sanitizeText(body.channelName, 80);
          ch.namePendingSync = false;
        }
        if (typeof body.channelHandle === 'string' && body.channelHandle.trim()) {
          const cleanHandle = normalizeHandle(body.channelHandle);
          if (!cleanHandle || cleanHandle.length < 2) {
            res.status(400).json({ error: 'ইউজারনেম কমপক্ষে ২ অক্ষরের হতে হবে (ইংরেজি অক্ষর/সংখ্যা)।' });
            return;
          }
          const conflict = checkHandleConflict(cleanHandle, uid);
          if (conflict === 'reserved') {
            res.status(409).json({ error: `ইউজারনেম "@${cleanHandle}" সংরক্ষিত (reserved)। অন্য একটি দিন।` });
            return;
          }
          if (conflict === 'taken') {
            res.status(409).json({ error: `ইউজারনেম "@${cleanHandle}" ইতিমধ্যে অন্য একটি চ্যানেলে ব্যবহৃত হয়েছে।` });
            return;
          }
          ch.handle = cleanHandle;
          ch.namePendingSync = false;
        }
        if (typeof body.channelDescription === 'string') {
          ch.description = sanitizeText(body.channelDescription, 500);
        }
        ch.verified = Boolean(userRec.adminVerified);
        ch.ownerVerified = userRec.isChannelOwner;
        ch.emailVerified = userRec.emailVerified;
        ch.phoneVerified = userRec.phoneVerified;
        ch.accountType = userRec.accountType;
        ch.suspended = Boolean(userRec.suspended || userRec.banned);
        if (typeof body.commentsDisabled === 'boolean') ch.commentsDisabled = body.commentsDisabled;
        if (typeof body.shortsDisabled === 'boolean') ch.shortsDisabled = body.shortsDisabled;
        if (typeof body.liveDisabled === 'boolean') ch.liveDisabled = body.liveDisabled;
        ch.updatedAt = now;
      }

      const activeCh = directory.channels[uid];
      for (const vid of Object.values(directory.videos)) {
        if (vid.ownerUid === uid) {
          vid.ownerVerified = userRec.isChannelOwner;
          if (activeCh) {
            vid.channelName = activeCh.name;
            vid.channelHandle = activeCh.handle;
          }
          vid.updatedAt = now;
        }
      }
      saveDirectory();
      appendAudit({
        actorId: caller.id,
        actorRole: caller.role,
        actorLabel: caller.label,
        action: 'directory_user_updated',
        targetType: 'user',
        targetId: uid,
        previousValue: '',
        newValue: JSON.stringify({
          displayName: userRec.displayName,
          channelName: activeCh?.name,
          isChannelOwner: userRec.isChannelOwner,
          suspended: userRec.suspended,
          banned: userRec.banned,
          role: userRec.role,
        }),
        ip: getClientIp(req),
        status: 'success',
      });
      res.json({ ok: true, user: userRec, channel: activeCh || null });
    });

    app.delete('/api/admin/directory/users/:uid', deps.rateLimit(30), async (req, res) => {
      const caller = await requirePermission(req, res, 'users', 'delete');
      if (!caller) return;
      const uid = String(req.params.uid || '').trim();
      if (!/^[a-zA-Z0-9_\-]{1,128}$/.test(uid)) {
        res.status(400).json({ error: 'Invalid user ID.' });
        return;
      }
      const prev = directory.users[uid];
      delete directory.users[uid];
      delete directory.channels[uid];
      for (const [vidId, vid] of Object.entries(directory.videos)) {
        if (vid.ownerUid === uid) delete directory.videos[vidId];
      }
      saveDirectory();
      appendAudit({
        actorId: caller.id,
        actorRole: caller.role,
        actorLabel: caller.label,
        action: 'directory_user_deleted',
        targetType: 'user',
        targetId: uid,
        previousValue: prev?.displayName || uid,
        newValue: 'deleted',
        ip: getClientIp(req),
        status: 'success',
      });
      res.json({ ok: true });
    });

    // Full Super Admin control over server directory channels
    app.patch('/api/admin/directory/channels/:uid', deps.rateLimit(60), async (req, res) => {
      const caller = await requirePermission(req, res, 'channels', 'edit');
      if (!caller) return;
      const uid = String(req.params.uid || '').trim();
      if (!/^[a-zA-Z0-9_\-]{1,128}$/.test(uid)) {
        res.status(400).json({ error: 'Invalid channel ID.' });
        return;
      }
      const ch = directory.channels[uid];
      if (!ch) {
        res.status(404).json({ error: 'Channel not found in server directory.' });
        return;
      }
      const body = (req.body || {}) as {
        name?: string;
        handle?: string;
        description?: string;
        verified?: boolean;
        monetized?: boolean;
        monetizationStatus?: 'none' | 'pending' | 'approved' | 'rejected' | 'suspended';
        suspended?: boolean;
        shortsDisabled?: boolean;
        liveDisabled?: boolean;
        commentsDisabled?: boolean;
        restrictionsNote?: string;
      };
      const now = new Date().toISOString();
      if (typeof body.name === 'string' && body.name.trim()) {
        ch.name = sanitizeText(body.name, 80);
        ch.namePendingSync = false;
      }
      if (typeof body.handle === 'string' && body.handle.trim()) {
        const clean = sanitizeText(body.handle, 40).toLowerCase().replace(/[^a-z0-9_\-]/g, '');
        if (clean) {
          ch.handle = clean;
          ch.namePendingSync = false;
        }
      }
      if (typeof body.description === 'string') ch.description = sanitizeText(body.description, 500);
      if (typeof body.monetized === 'boolean') {
        ch.monetized = body.monetized;
        ch.monetizationStatus = body.monetized ? 'approved' : (body.monetizationStatus || 'suspended');
      } else if (body.monetizationStatus) {
        ch.monetizationStatus = body.monetizationStatus;
      }
      if (typeof body.suspended === 'boolean') ch.suspended = body.suspended;
      if (typeof body.shortsDisabled === 'boolean') ch.shortsDisabled = body.shortsDisabled;
      if (typeof body.liveDisabled === 'boolean') ch.liveDisabled = body.liveDisabled;
      if (typeof body.commentsDisabled === 'boolean') ch.commentsDisabled = body.commentsDisabled;
      if (typeof body.restrictionsNote === 'string') ch.restrictionsNote = sanitizeText(body.restrictionsNote, 240);
      if (typeof body.verified === 'boolean') {
        ch.verified = body.verified;
        if (directory.users[uid]) {
          directory.users[uid].adminVerified = body.verified;
          directory.users[uid].isChannelOwner = Boolean(
            body.verified || (directory.users[uid].emailVerified && directory.users[uid].phoneVerified)
          );
          directory.users[uid].accountType = directory.users[uid].isChannelOwner ? 'channel_owner' : 'user';
          ch.ownerVerified = directory.users[uid].isChannelOwner;
          ch.accountType = directory.users[uid].accountType;
        } else {
          ch.ownerVerified = body.verified;
          ch.accountType = body.verified ? 'channel_owner' : 'user';
        }
      }
      if (directory.users[uid]) {
        if (typeof body.shortsDisabled === 'boolean') directory.users[uid].shortsDisabled = body.shortsDisabled;
        if (typeof body.liveDisabled === 'boolean') directory.users[uid].liveDisabled = body.liveDisabled;
        if (typeof body.commentsDisabled === 'boolean') directory.users[uid].commentsDisabled = body.commentsDisabled;
        if (typeof body.suspended === 'boolean') directory.users[uid].suspended = body.suspended;
        directory.users[uid].updatedAt = now;
      }
      ch.updatedAt = now;

      for (const vid of Object.values(directory.videos)) {
        if (vid.ownerUid === uid) {
          vid.channelName = ch.name;
          vid.channelHandle = ch.handle;
          vid.ownerVerified = ch.ownerVerified;
          vid.updatedAt = now;
        }
      }
      saveDirectory();
      appendAudit({
        actorId: caller.id,
        actorRole: caller.role,
        actorLabel: caller.label,
        action: 'directory_channel_updated',
        targetType: 'channel',
        targetId: uid,
        previousValue: '',
        newValue: JSON.stringify({ name: ch.name, handle: ch.handle, verified: ch.verified, monetized: ch.monetized, suspended: ch.suspended }),
        ip: getClientIp(req),
        status: 'success',
      });
      res.json({ ok: true, channel: ch });
    });

    app.delete('/api/admin/directory/channels/:uid', deps.rateLimit(30), async (req, res) => {
      const caller = await requirePermission(req, res, 'channels', 'delete');
      if (!caller) return;
      const uid = String(req.params.uid || '').trim();
      if (!/^[a-zA-Z0-9_\-]{1,128}$/.test(uid)) {
        res.status(400).json({ error: 'Invalid channel ID.' });
        return;
      }
      const prev = directory.channels[uid];
      delete directory.channels[uid];
      if (directory.users[uid]) {
        directory.users[uid].adminVerified = false;
        directory.users[uid].isChannelOwner = false;
        directory.users[uid].accountType = 'user';
      }
      saveDirectory();
      appendAudit({
        actorId: caller.id,
        actorRole: caller.role,
        actorLabel: caller.label,
        action: 'directory_channel_deleted',
        targetType: 'channel',
        targetId: uid,
        previousValue: prev?.name || uid,
        newValue: 'deleted',
        ip: getClientIp(req),
        status: 'success',
      });
      res.json({ ok: true });
    });

    // Full Super Admin control over server directory videos & shorts
    app.patch('/api/admin/directory/videos/:videoId', deps.rateLimit(60), async (req, res) => {
      const caller = await requirePermission(req, res, 'videos', 'edit');
      if (!caller) return;
      const videoId = String(req.params.videoId || '').trim();
      const vid = directory.videos[videoId];
      if (!vid) {
        res.status(404).json({ error: 'Video not found in server directory.' });
        return;
      }
      const body = (req.body || {}) as {
        title?: string;
        description?: string;
        category?: string;
        visibility?: 'public' | 'unlisted' | 'private';
        softDeleted?: boolean;
        moderationNote?: string;
        ownerUid?: string;
        channelName?: string;
        channelHandle?: string;
        channelAvatar?: string;
      };
      const prevOwnerUid = vid.ownerUid;
      let ownershipTransferred = false;
      if (typeof body.title === 'string' && body.title.trim()) vid.title = sanitizeText(body.title, 140);
      if (typeof body.description === 'string') vid.description = sanitizeText(body.description, 500);
      if (typeof body.category === 'string' && body.category.trim()) vid.category = sanitizeText(body.category, 40);
      if (body.visibility === 'public' || body.visibility === 'unlisted' || body.visibility === 'private') {
        vid.visibility = body.visibility;
      }
      if (typeof body.softDeleted === 'boolean') vid.softDeleted = body.softDeleted;
      if (typeof body.moderationNote === 'string') vid.moderationNote = sanitizeText(body.moderationNote, 240);
      if (typeof body.ownerUid === 'string' && body.ownerUid.trim() && body.ownerUid.trim() !== prevOwnerUid) {
        if (caller.role !== 'super_admin') {
          res.status(403).json({ error: 'Only Super Admin can transfer video ownership.' });
          return;
        }
        const nextOwnerUid = body.ownerUid.trim();
        if (!/^[a-zA-Z0-9_-]{1,128}$/.test(nextOwnerUid)) {
          res.status(400).json({ error: 'Invalid target owner UID.' });
          return;
        }
        vid.ownerUid = nextOwnerUid;
        ownershipTransferred = true;
      }
      if (ownershipTransferred || caller.role === 'super_admin') {
        if (typeof body.channelName === 'string' && body.channelName.trim()) {
          vid.channelName = sanitizeText(body.channelName, 80);
        }
        if (typeof body.channelHandle === 'string') {
          vid.channelHandle = sanitizeText(body.channelHandle, 40);
        }
        if (typeof body.channelAvatar === 'string') {
          vid.channelAvatar = sanitizeUrlOrEmpty(body.channelAvatar);
        }
      }
      vid.updatedAt = new Date().toISOString();
      if (ownershipTransferred) {
        if (directory.channels[prevOwnerUid]) {
          directory.channels[prevOwnerUid].videosCount = Object.values(directory.videos).filter(
            (v) => v.ownerUid === prevOwnerUid && !v.softDeleted
          ).length;
        }
        if (directory.channels[vid.ownerUid]) {
          directory.channels[vid.ownerUid].videosCount = Object.values(directory.videos).filter(
            (v) => v.ownerUid === vid.ownerUid && !v.softDeleted
          ).length;
        }
      }
      saveDirectory();
      appendAudit({
        actorId: caller.id,
        actorRole: caller.role,
        actorLabel: caller.label,
        action: ownershipTransferred ? 'video_ownership_transferred' : 'directory_video_updated',
        targetType: 'video',
        targetId: videoId,
        previousValue: ownershipTransferred ? JSON.stringify({ ownerUid: prevOwnerUid }) : '',
        newValue: JSON.stringify({
          ownerUid: vid.ownerUid,
          channelName: vid.channelName,
          title: vid.title,
          visibility: vid.visibility,
          softDeleted: vid.softDeleted,
        }),
        ip: getClientIp(req),
        status: 'success',
      });
      res.json({ ok: true, video: vid });
    });

    app.delete('/api/admin/directory/videos/:videoId', deps.rateLimit(30), async (req, res) => {
      const caller = await requirePermission(req, res, 'videos', 'delete');
      if (!caller) return;
      const videoId = String(req.params.videoId || '').trim();
      const prev = directory.videos[videoId];
      if (!prev) {
        res.json({ ok: true });
        return;
      }
      delete directory.videos[videoId];
      if (directory.channels[prev.ownerUid]) {
        directory.channels[prev.ownerUid].videosCount = Object.values(directory.videos).filter(
          (v) => v.ownerUid === prev.ownerUid && !v.softDeleted
        ).length;
      }
      saveDirectory();
      appendAudit({
        actorId: caller.id,
        actorRole: caller.role,
        actorLabel: caller.label,
        action: 'directory_video_deleted',
        targetType: 'video',
        targetId: videoId,
        previousValue: prev.title,
        newValue: 'deleted',
        ip: getClientIp(req),
        status: 'success',
      });
      res.json({ ok: true });
    });

    // Bulk sync real Firestore names/channels/videos into server directory (when linked Firebase Admin refreshes)
    app.post('/api/admin/directory/bulk-sync', deps.rateLimit(20), async (req, res) => {
      const caller = await requirePermission(req, res, 'settings', 'manage');
      if (!caller) return;
      const body = (req.body || {}) as {
        users?: Array<Record<string, unknown>>;
        channels?: Array<Record<string, unknown>>;
        videos?: Array<Record<string, unknown>>;
      };
      const now = new Date().toISOString();
      if (Array.isArray(body.users)) {
        for (const u of body.users.slice(0, 500)) {
          const uid = String(u.uid || '').trim();
          if (!/^[a-zA-Z0-9_\-]{1,128}$/.test(uid)) continue;
          const prev = directory.users[uid];
          const phoneRec = deps.getVerifiedPhonesMap()[uid];
          const phoneVerified = Boolean(phoneRec?.verified !== false && phoneRec) || Boolean(prev?.phoneVerified);
          const emailVerified = Boolean(prev?.emailVerified);
          const adminVerified = Boolean(prev?.adminVerified);
          const isChannelOwner = Boolean(adminVerified || (emailVerified && phoneVerified));
          const displayName = sanitizeText(u.displayName || prev?.displayName || '', 80) || 'Name Pending Sync';
          directory.users[uid] = {
            uid,
            displayName,
            photoURL: sanitizeUrlOrEmpty(u.photoURL ?? prev?.photoURL ?? ''),
            emailMasked: prev?.emailMasked || '',
            maskedPhone: phoneRec?.maskedPhone || prev?.maskedPhone || '',
            phoneVerified,
            emailVerified,
            adminVerified,
            isChannelOwner,
            accountType: isChannelOwner ? 'channel_owner' : 'user',
            role: u.role === 'admin' ? 'admin' : prev?.role || 'user',
            language: u.language === 'en' ? 'en' : 'bn',
            theme: u.theme === 'dark' ? 'dark' : 'light',
            suspended: Boolean(u.suspended ?? prev?.suspended),
            banned: Boolean(u.banned ?? prev?.banned),
            banReason: sanitizeText(u.banReason ?? prev?.banReason ?? '', 240),
            commentsDisabled: Boolean(u.commentsDisabled ?? prev?.commentsDisabled),
            shortsDisabled: Boolean(u.shortsDisabled ?? prev?.shortsDisabled),
            liveDisabled: Boolean(u.liveDisabled ?? prev?.liveDisabled),
            namePendingSync: isPlaceholderName(displayName, prev?.emailMasked, uid),
            createdAt: prev?.createdAt || now,
            updatedAt: now,
          };
        }
      }
      if (Array.isArray(body.channels)) {
        for (const c of body.channels.slice(0, 500)) {
          const uid = String(c.uid || '').trim();
          if (!/^[a-zA-Z0-9_\-]{1,128}$/.test(uid)) continue;
          const prev = directory.channels[uid];
          const u = directory.users[uid];
          const verified = Boolean(c.verified ?? prev?.verified);
          const ownerVerified = Boolean(verified || u?.isChannelOwner);
          const name = sanitizeText(c.name || prev?.name || '', 80) || 'Name Pending Sync';
          const rawH = sanitizeText(c.handle || prev?.handle || '', 40).toLowerCase().replace(/[^a-z0-9_\-]/g, '');
          const handle = rawH && !isPlaceholderHandle(rawH, uid) ? rawH : '';
          directory.channels[uid] = {
            uid,
            name,
            handle,
            description: sanitizeText(c.description ?? prev?.description ?? '', 500),
            avatarUrl: sanitizeUrlOrEmpty(c.avatarUrl ?? prev?.avatarUrl ?? ''),
            bannerUrl: sanitizeUrlOrEmpty(c.bannerUrl ?? prev?.bannerUrl ?? ''),
            subscribersCount: Math.max(0, Math.round(Number(c.subscribersCount ?? prev?.subscribersCount ?? 0))),
            videosCount: Math.max(0, Math.round(Number(c.videosCount ?? prev?.videosCount ?? 0))),
            verified,
            ownerVerified,
            emailVerified: Boolean(u?.emailVerified),
            phoneVerified: Boolean(u?.phoneVerified),
            accountType: ownerVerified ? 'channel_owner' : 'user',
            suspended: Boolean(c.suspended ?? prev?.suspended),
            monetized: Boolean(c.monetized ?? prev?.monetized),
            monetizationStatus: (c.monetizationStatus as DirectoryChannelRecord['monetizationStatus']) || prev?.monetizationStatus || 'none',
            shortsDisabled: Boolean(c.shortsDisabled ?? prev?.shortsDisabled),
            liveDisabled: Boolean(c.liveDisabled ?? prev?.liveDisabled),
            commentsDisabled: Boolean(c.commentsDisabled ?? prev?.commentsDisabled),
            restrictionsNote: sanitizeText(c.restrictionsNote ?? prev?.restrictionsNote ?? '', 240),
            namePendingSync: isPlaceholderName(name, u?.emailMasked, uid) || isPlaceholderHandle(handle, uid),
            createdAt: prev?.createdAt || now,
            updatedAt: now,
          };
          if (u) {
            u.adminVerified = Boolean(verified || u.adminVerified);
            u.isChannelOwner = Boolean(u.adminVerified || (u.emailVerified && u.phoneVerified));
            u.accountType = u.isChannelOwner ? 'channel_owner' : 'user';
            if (isPlaceholderName(u.displayName, u.emailMasked, uid) && !isPlaceholderName(name, u.emailMasked, uid)) {
              u.displayName = name;
              u.namePendingSync = false;
            }
          }
        }
      }
      saveDirectory();
      res.json({ ok: true, syncedUsers: Object.keys(directory.users).length, syncedChannels: Object.keys(directory.channels).length });
    });

    // Public list of ONLY verified channel owners (zero email, zero phone, zero private account info!)
    app.get('/api/public/channels', deps.rateLimit(60), (_req, res) => {
      const publicChannels = Object.values(directory.channels)
        .filter((c) => (c.ownerVerified || c.verified) && !c.suspended && !c.namePendingSync)
        .map((c) => ({
          uid: c.uid,
          name: c.name,
          handle: c.handle,
          description: c.description,
          category: c.category || '',
          avatarUrl: c.avatarUrl || '',
          bannerUrl: c.bannerUrl || '',
          subscribersCount: c.subscribersCount,
          videosCount: c.videosCount,
          verified: Boolean(c.verified),
          ownerVerified: Boolean(c.ownerVerified || c.verified),
        }));
      res.json({ channels: publicChannels });
    });

    app.get('/api/public/channels/:uid', deps.rateLimit(60), (req, res) => {
      const uid = String(req.params.uid || '').trim();
      if (!/^[a-zA-Z0-9_\-]{1,128}$/.test(uid)) {
        res.status(400).json({ error: 'Invalid channel ID.' });
        return;
      }
      const c = directory.channels[uid];
      if (!c || !(c.ownerVerified || c.verified) || c.suspended || c.namePendingSync) {
        res.status(404).json({ error: 'Channel is private or not yet verified.' });
        return;
      }
      res.json({
        channel: {
          uid: c.uid,
          name: c.name,
          handle: c.handle,
          description: c.description,
          category: c.category || '',
          avatarUrl: c.avatarUrl || '',
          bannerUrl: c.bannerUrl || '',
          subscribersCount: c.subscribersCount,
          videosCount: c.videosCount,
          verified: Boolean(c.verified),
          ownerVerified: Boolean(c.ownerVerified || c.verified),
        },
      });
    });

    // Authenticated self-sync: caller can ONLY sync their own profile/channel summary.
    // Server strictly computes isChannelOwner from real emailVerified + phoneVerified OR adminVerified.
    app.post('/api/directory/sync-me', deps.rateLimit(40), async (req, res) => {
      let callerUser: { uid: string; email: string; emailVerified: boolean; isAdmin: boolean };
      try {
        callerUser = await deps.verifyFirebaseIdToken(req.headers.authorization);
      } catch (err) {
        res.status(401).json({ error: err instanceof Error ? err.message : 'Unauthorized' });
        return;
      }
      const body = (req.body || {}) as {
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
      };
      const now = new Date().toISOString();
      const phoneRec = deps.getVerifiedPhonesMap()[callerUser.uid];
      const phoneVerified = Boolean(phoneRec && phoneRec.verified !== false);
      const prevUser = directory.users[callerUser.uid];
      const prevCh = directory.channels[callerUser.uid];
      const adminVerified = Boolean(prevUser?.adminVerified || prevCh?.verified || callerUser.isAdmin);
      const appRec = channelApps[callerUser.uid];
      const isFullyVerified = Boolean(
        adminVerified || (callerUser.emailVerified && phoneVerified) || appRec?.status === 'approved'
      );
      const isChannelOwner = Boolean(isFullyVerified || prevCh);
      const accountType: 'user' | 'channel_owner' = isChannelOwner ? 'channel_owner' : 'user';

      if (
        callerUser.emailVerified &&
        callerUser.email.toLowerCase() === deps.primaryAdminEmail.toLowerCase()
      ) {
        const primaryStaff = staff.find((s) => s.isPrimary);
        if (primaryStaff && primaryStaff.uid !== callerUser.uid) {
          primaryStaff.uid = callerUser.uid;
          primaryStaff.updatedAt = now;
          saveStaff();
        }
      }

      const displayName = sanitizeText(body.displayName || prevUser?.displayName || callerUser.email.split('@')[0] || 'User', 80);
      const requestedChannelName = sanitizeText(body.channelName || '', 80);

      directory.users[callerUser.uid] = {
        uid: callerUser.uid,
        displayName,
        photoURL: sanitizeUrlOrEmpty(body.photoURL ?? prevUser?.photoURL ?? ''),
        emailMasked: maskEmailAddress(callerUser.email) || prevUser?.emailMasked || '',
        fullEmail: callerUser.email || prevUser?.fullEmail || '',
        maskedPhone: phoneRec?.maskedPhone || prevUser?.maskedPhone || '',
        fullPhone: phoneRec?.phone || prevUser?.fullPhone || '',
        phoneVerified,
        emailVerified: callerUser.emailVerified,
        adminVerified,
        isChannelOwner,
        accountType,
        role: callerUser.isAdmin ? 'admin' : 'user',
        language: body.language === 'en' ? 'en' : 'bn',
        theme: body.theme === 'dark' ? 'dark' : 'light',
        suspended: Boolean(prevUser?.suspended),
        banned: Boolean(prevUser?.banned),
        banReason: prevUser?.banReason || '',
        commentsDisabled: Boolean(prevUser?.commentsDisabled),
        shortsDisabled: Boolean(prevUser?.shortsDisabled),
        liveDisabled: Boolean(prevUser?.liveDisabled),
        namePendingSync: false,
        lastIp: prevUser?.lastIp || getClientIp(req),
        lastLocation: prevUser?.lastLocation,
        lastDevice: prevUser?.lastDevice,
        lastOriginAt: prevUser?.lastOriginAt || now,
        createdAt: prevUser?.createdAt || now,
        updatedAt: now,
      };

      const shouldSyncChannel = Boolean(
        prevCh ||
        isFullyVerified ||
        (body.createChannel === true && requestedChannelName && callerUser.isAdmin)
      );

      if (shouldSyncChannel) {
        const channelName = requestedChannelName || prevCh?.name || displayName;
        const normalizeHandleSync = (raw: string): string =>
          sanitizeText(raw || '', 40)
            .replace(/^@+/, '')
            .toLowerCase()
            .replace(/[^a-z0-9_\-]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .slice(0, 32);
        const RESERVED_HANDLES_SYNC = new Set([
          'admin', 'api', 'support', 'help', 'privacy', 'terms',
          'settings', 'studio', 'upload', 'watch', 'shorts', 'live',
          'search', 'channel', 'channels', 'login', 'signup', 'auth',
        ]);
        const rawRequestedHandle = typeof body.channelHandle === 'string' ? normalizeHandleSync(body.channelHandle) : '';
        const cleanRequestedHandle =
          rawRequestedHandle && !isPlaceholderHandle(rawRequestedHandle, callerUser.uid) ? rawRequestedHandle : '';
        const prevHandleRaw = normalizeHandleSync(prevCh?.handle || '');
        const prevHandle = prevHandleRaw && !isPlaceholderHandle(prevHandleRaw, callerUser.uid) ? prevHandleRaw : '';
        const candidateHandle = cleanRequestedHandle || prevHandle || '';
        const isExplicitHandleChange = Boolean(cleanRequestedHandle && cleanRequestedHandle !== prevHandle);
        const handleTakenByOther = (h: string): boolean => {
          for (const ch of Object.values(directory.channels)) {
            if (ch.uid !== callerUser.uid && normalizeHandleSync(ch.handle || '') === h) return true;
          }
          for (const appItem of Object.values(channelApps)) {
            if (
              appItem.uid !== callerUser.uid &&
              (appItem.status === 'pending' || appItem.status === 'approved') &&
              normalizeHandleSync(appItem.channelHandle || '') === h
            ) {
              return true;
            }
          }
          return false;
        };
        if (isExplicitHandleChange) {
          if (RESERVED_HANDLES_SYNC.has(cleanRequestedHandle)) {
            res.status(409).json({
              error: `ইউজারনেম "@${cleanRequestedHandle}" সংরক্ষিত (reserved)। অন্য একটি ইউজারনেম দিন।`,
              code: 'handle_reserved',
            });
            return;
          }
          if (handleTakenByOther(cleanRequestedHandle)) {
            res.status(409).json({
              error: `ইউজারনেম "@${cleanRequestedHandle}" ইতিমধ্যে অন্য একটি চ্যানেলে ব্যবহৃত হয়েছে। অন্য একটি ইউজারনেম দিন।`,
              code: 'handle_taken',
            });
            return;
          }
        }
        const channelHandle =
          candidateHandle && !handleTakenByOther(candidateHandle) && !RESERVED_HANDLES_SYNC.has(candidateHandle)
            ? candidateHandle
            : prevHandle || '';

        directory.channels[callerUser.uid] = {
          uid: callerUser.uid,
          name: channelName,
          handle: channelHandle,
          description: sanitizeText(body.channelDescription ?? prevCh?.description ?? '', 500),
          category: sanitizeText(body.channelCategory ?? prevCh?.category ?? '', 40),
          avatarUrl: sanitizeUrlOrEmpty(body.channelAvatarUrl ?? prevCh?.avatarUrl ?? ''),
          bannerUrl: sanitizeUrlOrEmpty(body.channelBannerUrl ?? prevCh?.bannerUrl ?? ''),
          subscribersCount: callerUser.isAdmin
            ? Math.max(0, Math.min(1_000_000_000, Math.round(Number(body.subscribersCount ?? prevCh?.subscribersCount ?? 0))))
            : (prevCh?.subscribersCount ?? 0),
          videosCount: callerUser.isAdmin
            ? Math.max(0, Math.min(1_000_000, Math.round(Number(body.videosCount ?? prevCh?.videosCount ?? 0))))
            : Object.values(directory.videos).filter((v) => v.ownerUid === callerUser.uid && !v.softDeleted).length,
          verified: adminVerified,
          ownerVerified: isChannelOwner,
          emailVerified: callerUser.emailVerified,
          phoneVerified,
          accountType,
          suspended: Boolean(prevCh?.suspended || prevUser?.suspended || prevUser?.banned),
          monetized: Boolean(prevCh?.monetized),
          monetizationStatus: prevCh?.monetizationStatus || 'none',
          shortsDisabled: Boolean(prevCh?.shortsDisabled || prevUser?.shortsDisabled),
          liveDisabled: Boolean(prevCh?.liveDisabled || prevUser?.liveDisabled),
          commentsDisabled: Boolean(prevCh?.commentsDisabled || prevUser?.commentsDisabled),
          restrictionsNote: prevCh?.restrictionsNote || '',
          namePendingSync: false,
          lastIp: prevCh?.lastIp || getClientIp(req),
          lastLocation: prevCh?.lastLocation,
          lastDevice: prevCh?.lastDevice,
          lastOriginAt: prevCh?.lastOriginAt || now,
          createdAt: prevCh?.createdAt || now,
          updatedAt: now,
        };

        // Propagate updated channel logo, name, and handle to all directory videos owned by this creator
        const activeCh = directory.channels[callerUser.uid];
        for (const vid of Object.values(directory.videos)) {
          if (vid.ownerUid === callerUser.uid) {
            vid.channelName = activeCh.name;
            vid.channelHandle = activeCh.handle;
            vid.channelAvatar = activeCh.avatarUrl || '';
            vid.updatedAt = now;
          }
        }
      }

      saveDirectory();
      res.json({
        ok: true,
        accountType,
        isChannelOwner,
        adminVerified,
        emailVerified: callerUser.emailVerified,
        phoneVerified,
        ownerVerified: isChannelOwner,
        applicationStatus: appRec?.status || null,
      });
    });

    // ── Public read-only Channel Handle (Username ID) availability check ──
    app.get('/api/channels/handle-availability', deps.rateLimit(120), (req, res) => {
      const raw = String(req.query.handle || '');
      const excludeUid = String(req.query.excludeUid || '').trim();
      const handle = sanitizeText(raw, 40)
        .replace(/^@+/, '')
        .toLowerCase()
        .replace(/[^a-z0-9_\-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 32);
      if (!handle || handle.length < 2 || !/^[a-z0-9_-]{2,40}$/.test(handle)) {
        res.json({ ok: true, handle, available: false, reason: 'invalid' });
        return;
      }
      const RESERVED = new Set([
        'admin', 'api', 'support', 'help', 'privacy', 'terms',
        'settings', 'studio', 'upload', 'watch', 'shorts', 'live',
        'search', 'channel', 'channels', 'login', 'signup', 'auth',
      ]);
      if (RESERVED.has(handle)) {
        res.json({ ok: true, handle, available: false, reason: 'reserved' });
        return;
      }
      const normalize = (v: string) =>
        sanitizeText(v || '', 40)
          .replace(/^@+/, '')
          .toLowerCase()
          .replace(/[^a-z0-9_\-]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 32);
      for (const ch of Object.values(directory.channels)) {
        if (ch.uid !== excludeUid && normalize(ch.handle || '') === handle) {
          res.json({ ok: true, handle, available: false, reason: 'taken' });
          return;
        }
      }
      for (const appItem of Object.values(channelApps)) {
        if (
          appItem.uid !== excludeUid &&
          (appItem.status === 'pending' || appItem.status === 'approved') &&
          normalize(appItem.channelHandle || '') === handle
        ) {
          res.json({ ok: true, handle, available: false, reason: 'taken' });
          return;
        }
      }
      res.json({ ok: true, handle, available: true });
    });

    // ── Channel Creation Application (requires verified Gmail + mobile OTP + ID document) ──
    app.get('/api/channel-applications/me', deps.rateLimit(40), async (req, res) => {
      let callerUser: { uid: string; email: string; emailVerified: boolean; isAdmin: boolean };
      try {
        callerUser = await deps.verifyFirebaseIdToken(req.headers.authorization);
      } catch (err) {
        res.status(401).json({ error: err instanceof Error ? err.message : 'Unauthorized' });
        return;
      }
      const phoneRec = deps.getVerifiedPhonesMap()[callerUser.uid];
      const phoneVerified = Boolean(phoneRec && phoneRec.verified !== false);
      const appRec = channelApps[callerUser.uid] || null;
      res.json({
        ok: true,
        emailVerified: callerUser.emailVerified,
        phoneVerified,
        application: appRec,
      });
    });

    app.post('/api/channel-applications', deps.rateLimit(10), async (req, res) => {
      let callerUser: { uid: string; email: string; emailVerified: boolean; isAdmin: boolean };
      try {
        callerUser = await deps.verifyFirebaseIdToken(req.headers.authorization);
      } catch (err) {
        res.status(401).json({ error: err instanceof Error ? err.message : 'Unauthorized' });
        return;
      }
      const phoneRec = deps.getVerifiedPhonesMap()[callerUser.uid];
      const phoneVerified = Boolean(phoneRec && phoneRec.verified !== false);
      if (!callerUser.emailVerified) {
        res.status(403).json({ error: 'চ্যানেল আবেদনের আগে আপনার জিমেইল (ইমেইল) ভেরিফাই করুন।' });
        return;
      }
      if (!phoneVerified) {
        res.status(403).json({ error: 'চ্যানেল আবেদনের আগে আপনার মোবাইল নাম্বার OTP দিয়ে ভেরিফাই করুন।' });
        return;
      }

      const body = (req.body || {}) as {
        channelName?: string;
        channelHandle?: string;
        channelDescription?: string;
        legalName?: string;
        docType?: string;
        docNumber?: string;
        docFrontDataUrl?: string;
        docBackDataUrl?: string;
      };

      const channelName = sanitizeText(body.channelName || '', 80);
      const channelHandle = sanitizeText(body.channelHandle || '', 40)
        .replace(/^@+/, '')
        .toLowerCase()
        .replace(/[^a-z0-9_\-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 32);
      const channelDescription = sanitizeText(body.channelDescription || '', 500);
      const legalName = sanitizeText(body.legalName || '', 100);
      const docType: ChannelApplicationRecord['docType'] =
        body.docType === 'passport'
          ? 'passport'
          : body.docType === 'driving_license'
            ? 'driving_license'
            : 'nid';
      const docNumber = sanitizeText(body.docNumber || '', 40);

      if (channelName.length < 2) {
        res.status(400).json({ error: 'চ্যানেলের নাম কমপক্ষে ২ অক্ষরের হতে হবে।' });
        return;
      }
      if (!channelHandle || channelHandle.length < 2) {
        res.status(400).json({ error: 'সঠিক চ্যানেল ইউজারনেম লিখুন (ইংরেজি অক্ষর/সংখ্যা)।' });
        return;
      }
      const RESERVED_APP_HANDLES = new Set([
        'admin', 'api', 'support', 'help', 'privacy', 'terms',
        'settings', 'studio', 'upload', 'watch', 'shorts', 'live',
        'search', 'channel', 'channels', 'login', 'signup', 'auth',
      ]);
      if (RESERVED_APP_HANDLES.has(channelHandle)) {
        res.status(409).json({ error: `ইউজারনেম "@${channelHandle}" সংরক্ষিত (reserved)। অন্য একটি ইউজারনেম দিন।` });
        return;
      }
      const normAppHandle = (v: string) =>
        sanitizeText(v || '', 40)
          .replace(/^@+/, '')
          .toLowerCase()
          .replace(/[^a-z0-9_\-]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 32);
      const isDuplicateAppHandle =
        Object.values(directory.channels).some(
          (ch) => ch.uid !== callerUser.uid && normAppHandle(ch.handle || '') === channelHandle
        ) ||
        Object.values(channelApps).some(
          (a) =>
            a.uid !== callerUser.uid &&
            (a.status === 'pending' || a.status === 'approved') &&
            normAppHandle(a.channelHandle || '') === channelHandle
        );
      if (isDuplicateAppHandle) {
        res.status(409).json({ error: `ইউজারনেম "@${channelHandle}" ইতিমধ্যে অন্য একটি চ্যানেলে ব্যবহৃত হয়েছে। অন্য একটি ইউজারনেম দিন।` });
        return;
      }
      if (legalName.length < 2) {
        res.status(400).json({ error: 'ডকুমেন্ট অনুযায়ী আপনার পূর্ণ নাম লিখুন।' });
        return;
      }
      if (docNumber.length < 4) {
        res.status(400).json({ error: 'সঠিক ডকুমেন্ট/NID নাম্বার লিখুন।' });
        return;
      }
      if (!body.docFrontDataUrl) {
        res.status(400).json({ error: 'ডকুমেন্টের সামনের ছবি আপলোড করা বাধ্যতামূলক।' });
        return;
      }

      const prev = channelApps[callerUser.uid];
      if (prev && prev.status === 'approved') {
        res.status(409).json({ error: 'আপনার চ্যানেল আবেদন ইতিমধ্যেই অনুমোদিত হয়েছে।' });
        return;
      }

      const frontSaved = decodeAndSaveKycImage(callerUser.uid, 'front', body.docFrontDataUrl);
      if ('error' in frontSaved) {
        res.status(400).json({ error: frontSaved.error });
        return;
      }
      let docBackFile = '';
      if (body.docBackDataUrl) {
        const backSaved = decodeAndSaveKycImage(callerUser.uid, 'back', body.docBackDataUrl);
        if ('error' in backSaved) {
          res.status(400).json({ error: backSaved.error });
          return;
        }
        docBackFile = backSaved.fileName;
      }

      // Clean up previous document files if resubmitting after rejection
      if (prev?.docFrontFile) {
        const oldFront = path.resolve(KYC_DOCS_DIR, path.basename(prev.docFrontFile));
        if (oldFront.startsWith(KYC_DOCS_DIR + path.sep) && fs.existsSync(oldFront)) {
          fs.unlinkSync(oldFront);
        }
      }
      if (prev?.docBackFile) {
        const oldBack = path.resolve(KYC_DOCS_DIR, path.basename(prev.docBackFile));
        if (oldBack.startsWith(KYC_DOCS_DIR + path.sep) && fs.existsSync(oldBack)) {
          fs.unlinkSync(oldBack);
        }
      }

      const now = new Date().toISOString();
      const record: ChannelApplicationRecord = {
        uid: callerUser.uid,
        emailMasked: maskEmailAddress(callerUser.email),
        maskedPhone: phoneRec?.maskedPhone || '',
        channelName,
        channelHandle,
        channelDescription,
        legalName,
        docType,
        docNumber,
        docFrontFile: frontSaved.fileName,
        docBackFile,
        status: 'pending',
        reviewNote: '',
        reviewedBy: '',
        reviewedAt: '',
        createdAt: prev?.createdAt || now,
        updatedAt: now,
      };
      channelApps[callerUser.uid] = record;
      saveChannelApps();

      res.status(201).json({ ok: true, application: record });
    });

    // Private document preview route — accessible ONLY to applicant themselves or authenticated admin
    app.get('/api/channel-applications/doc/:uid/:side', deps.rateLimit(60), async (req, res) => {
      const targetUid = String(req.params.uid || '').trim();
      const side = req.params.side === 'back' ? 'back' : 'front';
      if (!/^[a-zA-Z0-9_\-]{1,128}$/.test(targetUid)) {
        res.status(400).json({ error: 'Invalid user ID.' });
        return;
      }
      let authorized = false;
      try {
        const fbUser = await deps.verifyFirebaseIdToken(req.headers.authorization);
        if (fbUser.uid === targetUid || fbUser.isAdmin) authorized = true;
      } catch {
        // fallback to admin token check
      }
      if (!authorized) {
        const adminCaller = await requirePermission(req, res, 'channels', 'view');
        if (!adminCaller) return;
      }
      const rec = channelApps[targetUid];
      if (!rec) {
        res.status(404).json({ error: 'Application not found.' });
        return;
      }
      const fileName = side === 'back' ? rec.docBackFile : rec.docFrontFile;
      if (!fileName) {
        res.status(404).json({ error: 'Document not uploaded.' });
        return;
      }
      const resolved = path.resolve(KYC_DOCS_DIR, path.basename(fileName));
      if (!resolved.startsWith(KYC_DOCS_DIR + path.sep) || !fs.existsSync(resolved)) {
        res.status(404).json({ error: 'Document file missing.' });
        return;
      }
      res.setHeader('Cache-Control', 'private, no-store');
      res.sendFile(resolved);
    });

    app.get('/api/admin/channel-applications', deps.rateLimit(60), async (req, res) => {
      const caller = await requirePermission(req, res, 'channels', 'view');
      if (!caller) return;
      const list = Object.values(channelApps).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
      res.json({
        ok: true,
        applications: list,
        summary: {
          total: list.length,
          pending: list.filter((a) => a.status === 'pending').length,
          approved: list.filter((a) => a.status === 'approved').length,
          rejected: list.filter((a) => a.status === 'rejected').length,
        },
      });
    });

    app.patch('/api/admin/channel-applications/:uid', deps.rateLimit(30), async (req, res) => {
      const caller = await requirePermission(req, res, 'channels', 'edit');
      if (!caller) return;
      const uid = String(req.params.uid || '').trim();
      const rec = channelApps[uid];
      if (!rec) {
        res.status(404).json({ error: 'Channel application not found.' });
        return;
      }
      const body = (req.body || {}) as { status?: string; reviewNote?: string };
      if (body.status !== 'approved' && body.status !== 'rejected') {
        res.status(400).json({ error: 'Status must be approved or rejected.' });
        return;
      }
      const now = new Date().toISOString();
      const prevStatus = rec.status;
      rec.status = body.status;
      rec.reviewNote = sanitizeText(body.reviewNote || '', 300);
      rec.reviewedBy = caller.label;
      rec.reviewedAt = now;
      rec.updatedAt = now;
      channelApps[uid] = rec;
      saveChannelApps();

      if (body.status === 'approved') {
        const prevUser = directory.users[uid];
        const prevCh = directory.channels[uid];
        if (prevUser) {
          prevUser.isChannelOwner = true;
          prevUser.accountType = 'channel_owner';
          prevUser.updatedAt = now;
        }
        directory.channels[uid] = {
          uid,
          name: prevCh?.name || rec.channelName,
          handle: prevCh?.handle || rec.channelHandle,
          description: prevCh?.description || rec.channelDescription,
          avatarUrl: prevCh?.avatarUrl || prevUser?.photoURL || '',
          bannerUrl: prevCh?.bannerUrl || '',
          subscribersCount: Number(prevCh?.subscribersCount || 0),
          videosCount: Number(prevCh?.videosCount || 0),
          verified: Boolean(prevCh?.verified || prevUser?.adminVerified),
          ownerVerified: true,
          emailVerified: true,
          phoneVerified: true,
          accountType: 'channel_owner',
          suspended: Boolean(prevCh?.suspended),
          monetized: Boolean(prevCh?.monetized),
          monetizationStatus: prevCh?.monetizationStatus || 'none',
          shortsDisabled: Boolean(prevCh?.shortsDisabled),
          liveDisabled: Boolean(prevCh?.liveDisabled),
          commentsDisabled: Boolean(prevCh?.commentsDisabled),
          restrictionsNote: prevCh?.restrictionsNote || '',
          namePendingSync: false,
          createdAt: prevCh?.createdAt || now,
          updatedAt: now,
        };
        saveDirectory();
      }

      appendAudit({
        actorId: caller.id,
        actorRole: caller.role,
        actorLabel: caller.label,
        action: `channel_application.${body.status}`,
        targetType: 'channel_application',
        targetId: uid,
        previousValue: prevStatus,
        newValue: body.status,
        ip: getClientIp(req),
        status: 'success',
      });
      res.json({ ok: true, application: rec });
    });

    // Authenticated owner-only video summary sync for OTP-only Super Admin panel visibility
    app.post('/api/directory/sync-video', deps.rateLimit(60), async (req, res) => {
      let callerUser: { uid: string; email: string; emailVerified: boolean; isAdmin: boolean };
      try {
        callerUser = await deps.verifyFirebaseIdToken(req.headers.authorization);
      } catch (err) {
        res.status(401).json({ error: err instanceof Error ? err.message : 'Unauthorized' });
        return;
      }
      const body = (req.body || {}) as Partial<DirectoryVideoRecord> & {
        publishAction?: PublishOriginRecord['action'];
        clientTimezone?: string;
        clientLanguage?: string;
      };
      const videoId = String(body.videoId || '').trim();
      if (!/^[a-zA-Z0-9_\-]{1,128}$/.test(videoId)) {
        res.status(400).json({ error: 'Invalid video ID.' });
        return;
      }
      const existingVid = directory.videos[videoId];
      if (existingVid && existingVid.ownerUid !== callerUser.uid && !callerUser.isAdmin) {
        res.status(403).json({ error: 'Not allowed to update another owner video.' });
        return;
      }
      const ownerUid = callerUser.isAdmin && body.ownerUid ? String(body.ownerUid) : callerUser.uid;
      const phoneRec = deps.getVerifiedPhonesMap()[ownerUid];
      const phoneVerified = Boolean(phoneRec && phoneRec.verified !== false);
      const userRec = directory.users[ownerUid];
      const ownerVerified = Boolean(
        callerUser.isAdmin ||
          userRec?.adminVerified ||
          (callerUser.emailVerified && phoneVerified)
      );
      const vis =
        body.visibility === 'private'
          ? 'private'
          : body.visibility === 'unlisted'
            ? 'unlisted'
            : 'public';
      const now = new Date().toISOString();

      const shouldCaptureOrigin =
        !existingVid ||
        !existingVid.publishOrigin ||
        existingVid.visibility !== vis ||
        Boolean(body.scheduledAt && body.scheduledAt !== existingVid.scheduledAt) ||
        Boolean(body.publishAction);

      let nextOrigin = existingVid?.publishOrigin;
      let nextHistory = Array.isArray(existingVid?.publishHistory) ? [...existingVid.publishHistory] : [];
      if (shouldCaptureOrigin) {
        const action: PublishOriginRecord['action'] =
          body.publishAction ||
          (!existingVid
            ? body.scheduledAt
              ? 'scheduled'
              : vis === 'public'
                ? 'published'
                : 'uploaded'
            : existingVid.visibility !== vis
              ? vis === 'public'
                ? 'published'
                : 'visibility_changed'
              : body.scheduledAt && body.scheduledAt !== existingVid.scheduledAt
                ? 'scheduled'
                : 'updated');
        const captured = await capturePublishOrigin(req, action, {
          timezone: body.clientTimezone,
          language: body.clientLanguage,
        });
        nextOrigin = captured;
        nextHistory = [captured, ...nextHistory].slice(0, 15);
      }

      directory.videos[videoId] = {
        videoId,
        ownerUid,
        channelName: sanitizeText(body.channelName || directory.channels[ownerUid]?.name || 'Creator', 80),
        channelHandle: sanitizeText(body.channelHandle || directory.channels[ownerUid]?.handle || '', 40),
        channelAvatar: sanitizeUrlOrEmpty(body.channelAvatar || directory.channels[ownerUid]?.avatarUrl || ''),
        title: sanitizeText(body.title || existingVid?.title || 'Untitled', 140),
        description: sanitizeText(body.description ?? existingVid?.description ?? '', 500),
        category: sanitizeText(body.category || existingVid?.category || 'entertainment', 40),
        tags: Array.isArray(body.tags) ? body.tags.map((t) => sanitizeText(t, 30)).filter(Boolean).slice(0, 10) : [],
        videoFileId: sanitizeText(body.videoFileId || existingVid?.videoFileId || '', 64),
        videoUrl: sanitizeUrlOrEmpty(body.videoUrl || existingVid?.videoUrl || ''),
        thumbnailUrl: sanitizeUrlOrEmpty(body.thumbnailUrl || existingVid?.thumbnailUrl || ''),
        isShort: Boolean(body.isShort),
        scheduledAt: sanitizeText(body.scheduledAt ?? existingVid?.scheduledAt ?? '', 40) || undefined,
        durationSec: Math.max(0, Math.round(Number(body.durationSec || 0))),
        fileSizeBytes: Math.max(0, Math.round(Number(body.fileSizeBytes || 0))),
        mimeType: sanitizeText(body.mimeType || 'video/mp4', 40),
        visibility: vis,
        allowDownload: Boolean(body.allowDownload),
        views: callerUser.isAdmin
          ? Math.max(0, Math.round(Number(body.views ?? existingVid?.views ?? 0)))
          : (existingVid?.views ?? 0),
        likesCount: callerUser.isAdmin
          ? Math.max(0, Math.round(Number(body.likesCount ?? existingVid?.likesCount ?? 0)))
          : (existingVid?.likesCount ?? 0),
        commentsCount: callerUser.isAdmin
          ? Math.max(0, Math.round(Number(body.commentsCount ?? existingVid?.commentsCount ?? 0)))
          : (existingVid?.commentsCount ?? 0),
        softDeleted: Boolean(body.softDeleted),
        moderationNote: existingVid?.moderationNote,
        ownerVerified,
        publishOrigin: nextOrigin,
        publishHistory: nextHistory.length > 0 ? nextHistory : undefined,
        createdAt: existingVid?.createdAt || now,
        updatedAt: now,
      };
      if (nextOrigin) {
        const deviceSummary = `${nextOrigin.deviceType} · ${nextOrigin.os}`;
        if (directory.users[ownerUid]) {
          directory.users[ownerUid].lastIp = nextOrigin.ip;
          directory.users[ownerUid].lastLocation = nextOrigin.locationLabel;
          directory.users[ownerUid].lastDevice = deviceSummary;
          directory.users[ownerUid].lastOriginAt = nextOrigin.recordedAt;
        }
        if (directory.channels[ownerUid]) {
          directory.channels[ownerUid].lastIp = nextOrigin.ip;
          directory.channels[ownerUid].lastLocation = nextOrigin.locationLabel;
          directory.channels[ownerUid].lastDevice = deviceSummary;
          directory.channels[ownerUid].lastOriginAt = nextOrigin.recordedAt;
        }
      }
      if (directory.channels[ownerUid]) {
        directory.channels[ownerUid].videosCount = Object.values(directory.videos).filter(
          (v) => v.ownerUid === ownerUid && !v.softDeleted
        ).length;
      }
      saveDirectory();
      res.json({ ok: true });
    });

    app.post('/api/directory/remove-video', deps.rateLimit(40), async (req, res) => {
      let callerUser: { uid: string; email: string; emailVerified: boolean; isAdmin: boolean };
      try {
        callerUser = await deps.verifyFirebaseIdToken(req.headers.authorization);
      } catch (err) {
        res.status(401).json({ error: err instanceof Error ? err.message : 'Unauthorized' });
        return;
      }
      const videoId = String((req.body || {}).videoId || '').trim();
      const existingVid = directory.videos[videoId];
      if (!existingVid) {
        res.json({ ok: true });
        return;
      }
      if (existingVid.ownerUid !== callerUser.uid && !callerUser.isAdmin) {
        res.status(403).json({ error: 'Not allowed.' });
        return;
      }
      const ownerUid = existingVid.ownerUid;
      delete directory.videos[videoId];
      if (directory.channels[ownerUid]) {
        directory.channels[ownerUid].videosCount = Object.values(directory.videos).filter(
          (v) => v.ownerUid === ownerUid && !v.softDeleted
        ).length;
      }
      saveDirectory();
      res.json({ ok: true });
    });

    // Live server health telemetry for Storage & Server module
    app.get('/api/admin/server-health', deps.rateLimit(60), async (req, res) => {
      const caller = await requirePermission(req, res, 'dashboard', 'view');
      if (!caller) return;
      const mem = process.memoryUsage();
      res.json({
        uptimeSec: Math.round(process.uptime()),
        nodeVersion: process.version,
        platform: process.platform,
        memoryRssBytes: mem.rss,
        memoryHeapUsedBytes: mem.heapUsed,
        memoryHeapTotalBytes: mem.heapTotal,
        cpuCount: os.cpus().length,
        loadAvg: os.loadavg(),
        storage: deps.getStorageStats(),
        activeSessionsCount: sessions.filter((s) => !s.revoked && s.expiresAt > Date.now()).length,
        failedLogins24h: securityEvents.filter(
          (e) => e.type === 'login_failed' && Date.now() - Date.parse(e.timestamp) < 86_400_000
        ).length,
        backupsCount: backupIndex.length,
        lastBackupAt: platformState.backups.lastBackupAt,
      });
    });

    // STAFF & RBAC MANAGEMENT (Super Admin ONLY!)
    app.get('/api/admin/staff', deps.rateLimit(60), async (req, res) => {
      const caller = await requireSuperAdmin(req, res);
      if (!caller) return;
      res.json({
        staff,
        resources: RBAC_RESOURCES,
        actions: RBAC_ACTIONS,
      });
    });

    app.post('/api/admin/staff', deps.rateLimit(30), async (req, res) => {
      const caller = await requireSuperAdmin(req, res);
      if (!caller) return;
      const body = (req.body || {}) as Partial<StaffAdminRecord> & { permissions?: PermissionMatrix };
      const email = sanitizeText(body.email, 120).toLowerCase();
      const displayName = sanitizeText(body.displayName, 80);
      const role = body.role && VALID_ROLES.has(body.role) ? body.role : 'moderator';

      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        res.status(400).json({ error: 'Valid administrator email is required.' });
        return;
      }
      if (!displayName) {
        res.status(400).json({ error: 'Display name is required.' });
        return;
      }
      if (role === 'super_admin' && !caller.isPrimarySuperAdmin) {
        res.status(403).json({ error: 'Only the primary Super Admin can create another Super Admin.' });
        return;
      }
      if (staff.some((s) => s.email.toLowerCase() === email)) {
        res.status(409).json({ error: 'An admin account with this email already exists.' });
        return;
      }

      const now = new Date().toISOString();
      const record: StaffAdminRecord = {
        adminId: `adm_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
        email,
        displayName,
        phoneMasked: body.phoneMasked ? sanitizeText(body.phoneMasked, 32) : undefined,
        role,
        active: true,
        suspended: false,
        isPrimary: false,
        permissions: body.permissions ? sanitizePermissions(body.permissions) : getDefaultPermissionsForRole(role),
        createdAt: now,
        updatedAt: now,
      };
      staff.push(record);
      saveStaff();
      appendAudit({
        actorId: caller.id,
        actorRole: caller.role,
        actorLabel: caller.label,
        action: 'staff_created',
        targetType: 'admin',
        targetId: record.adminId,
        previousValue: '',
        newValue: `${record.email} (${record.role})`,
        ip: getClientIp(req),
        status: 'success',
      });
      res.status(201).json({ ok: true, staff: record });
    });

    app.patch('/api/admin/staff/:adminId', deps.rateLimit(40), async (req, res) => {
      const caller = await requireSuperAdmin(req, res);
      if (!caller) return;
      const targetId = String(req.params.adminId || '');
      const idx = staff.findIndex((s) => s.adminId === targetId);
      if (idx === -1) {
        res.status(404).json({ error: 'Admin account not found.' });
        return;
      }
      const existing = staff[idx];
      if (existing.isPrimary) {
        res.status(403).json({ error: 'The primary Super Admin account is protected from modification.' });
        return;
      }

      const body = (req.body || {}) as Partial<StaffAdminRecord>;
      const prevSummary = `${existing.role}|active:${existing.active}|susp:${existing.suspended}`;

      if (body.role && VALID_ROLES.has(body.role)) {
        if (body.role === 'super_admin' && !caller.isPrimarySuperAdmin) {
          res.status(403).json({ error: 'Only the primary Super Admin can assign Super Admin role.' });
          return;
        }
        existing.role = body.role;
      }
      if (typeof body.displayName === 'string' && body.displayName.trim()) {
        existing.displayName = sanitizeText(body.displayName, 80);
      }
      if (typeof body.active === 'boolean') existing.active = body.active;
      if (typeof body.suspended === 'boolean') existing.suspended = body.suspended;
      if (body.permissions) existing.permissions = sanitizePermissions(body.permissions);
      existing.updatedAt = new Date().toISOString();

      saveStaff();
      appendAudit({
        actorId: caller.id,
        actorRole: caller.role,
        actorLabel: caller.label,
        action: 'staff_updated',
        targetType: 'admin',
        targetId: existing.adminId,
        previousValue: prevSummary,
        newValue: `${existing.role}|active:${existing.active}|susp:${existing.suspended}`,
        ip: getClientIp(req),
        status: 'success',
      });
      res.json({ ok: true, staff: existing });
    });

    app.delete('/api/admin/staff/:adminId', deps.rateLimit(20), async (req, res) => {
      const caller = await requireSuperAdmin(req, res);
      if (!caller) return;
      const targetId = String(req.params.adminId || '');
      const target = staff.find((s) => s.adminId === targetId);
      if (!target) {
        res.status(404).json({ error: 'Admin account not found.' });
        return;
      }
      if (target.isPrimary) {
        res.status(403).json({ error: 'The primary Super Admin cannot be deleted.' });
        return;
      }
      staff = staff.filter((s) => s.adminId !== targetId);
      saveStaff();
      appendAudit({
        actorId: caller.id,
        actorRole: caller.role,
        actorLabel: caller.label,
        action: 'staff_deleted',
        targetType: 'admin',
        targetId,
        previousValue: `${target.email} (${target.role})`,
        newValue: 'deleted',
        ip: getClientIp(req),
        status: 'success',
      });
      res.json({ ok: true });
    });

    // PLATFORM STATE (settings, global controls, monetization, ads, storage, backup schedule)
    app.get('/api/admin/platform-state', deps.rateLimit(60), async (req, res) => {
      const caller = await requirePermission(req, res, 'dashboard', 'view');
      if (!caller) return;
      res.json({ state: platformState });
    });

    app.patch('/api/admin/platform-state', deps.rateLimit(40), async (req, res) => {
      const body = (req.body || {}) as Partial<PlatformState>;
      let requiredResource: RbacResource = 'settings';
      if (body.monetization && !body.controls && !body.website) requiredResource = 'monetization';
      else if (body.ads && !body.controls && !body.website) requiredResource = 'advertisements';

      const caller = await requirePermission(req, res, requiredResource, 'edit');
      if (!caller) return;

      const prevSnap = JSON.stringify({
        controls: platformState.controls,
        commission: platformState.monetization.platformCommissionPct,
        siteName: platformState.website.siteName,
      });

      if (body.website && typeof body.website === 'object') {
        const w = body.website;
        if (typeof w.siteName === 'string' && w.siteName.trim()) {
          platformState.website.siteName = sanitizeText(w.siteName, 80);
        }
        if (typeof w.logoUrl === 'string') platformState.website.logoUrl = sanitizeUrlOrEmpty(w.logoUrl);
        if (typeof w.faviconUrl === 'string') platformState.website.faviconUrl = sanitizeUrlOrEmpty(w.faviconUrl);
        if (typeof w.description === 'string') platformState.website.description = sanitizeText(w.description, 300);
        if (typeof w.seoTitle === 'string') platformState.website.seoTitle = sanitizeText(w.seoTitle, 120);
        if (typeof w.seoDescription === 'string') platformState.website.seoDescription = sanitizeText(w.seoDescription, 240);
        if (w.homepageLayout && ['grid', 'compact', 'featured'].includes(w.homepageLayout)) {
          platformState.website.homepageLayout = w.homepageLayout;
        }
        if (w.defaultTheme && ['light', 'dark'].includes(w.defaultTheme)) {
          platformState.website.defaultTheme = w.defaultTheme;
        }
        if (w.defaultLanguage && ['bn', 'en'].includes(w.defaultLanguage)) {
          platformState.website.defaultLanguage = w.defaultLanguage;
        }
        if (Array.isArray(w.supportedLanguages)) {
          platformState.website.supportedLanguages = w.supportedLanguages
            .map((x) => sanitizeText(x, 10))
            .filter(Boolean)
            .slice(0, 10);
        }
        if (Array.isArray(w.videoCategories)) {
          platformState.website.videoCategories = w.videoCategories
            .map((x) => sanitizeText(x, 40))
            .filter(Boolean)
            .slice(0, 20);
        }
        if (Array.isArray(w.videoQualityOptions)) {
          platformState.website.videoQualityOptions = w.videoQualityOptions
            .map((x) => sanitizeText(x, 20))
            .filter(Boolean)
            .slice(0, 8);
        }
        if (typeof w.privacyUrl === 'string') platformState.website.privacyUrl = sanitizeUrlOrEmpty(w.privacyUrl);
        if (typeof w.termsUrl === 'string') platformState.website.termsUrl = sanitizeUrlOrEmpty(w.termsUrl);
        if (typeof w.guidelinesUrl === 'string') platformState.website.guidelinesUrl = sanitizeUrlOrEmpty(w.guidelinesUrl);
      }

      if (body.controls && typeof body.controls === 'object') {
        if (caller.role !== 'super_admin' && (body.controls.emergencyLockdown || body.controls.temporaryShutdown)) {
          res.status(403).json({ error: 'Only Super Admin can toggle emergency lockdown or shutdown.' });
          return;
        }
        const boolKeys: (keyof PlatformState['controls'])[] = [
          'registrationEnabled',
          'uploadEnabled',
          'shortsEnabled',
          'liveEnabled',
          'commentsEnabled',
          'communityEnabled',
          'adsEnabled',
          'monetizationEnabled',
          'newChannelsEnabled',
          'publicSharingEnabled',
          'youtubeEmbedsEnabled',
          'maintenanceMode',
          'temporaryShutdown',
          'emergencyLockdown',
        ];
        for (const k of boolKeys) {
          if (typeof body.controls[k] === 'boolean') {
            platformState.controls[k] = body.controls[k]!;
          }
        }
        if (body.controls.emergencyLockdown === true) {
          appendSecurityEvent({
            type: 'lockdown',
            label: caller.label,
            ip: getClientIp(req),
            details: 'Emergency platform lockdown enabled.',
            severity: 'critical',
          });
        }
      }

      if (body.monetization && typeof body.monetization === 'object') {
        const m = body.monetization;
        if (typeof m.enabled === 'boolean') platformState.monetization.enabled = m.enabled;
        if (typeof m.minSubscribers === 'number' && Number.isFinite(m.minSubscribers)) {
          platformState.monetization.minSubscribers = Math.max(0, Math.min(10_000_000, Math.round(m.minSubscribers)));
        }
        if (typeof m.minWatchHours === 'number' && Number.isFinite(m.minWatchHours)) {
          platformState.monetization.minWatchHours = Math.max(0, Math.min(10_000_000, Math.round(m.minWatchHours)));
        }
        if (typeof m.platformCommissionPct === 'number' && Number.isFinite(m.platformCommissionPct)) {
          platformState.monetization.platformCommissionPct = Math.max(0, Math.min(90, m.platformCommissionPct));
        }
        if (typeof m.estimatedRpmUsd === 'number' && Number.isFinite(m.estimatedRpmUsd)) {
          platformState.monetization.estimatedRpmUsd = Math.max(0, Math.min(100, m.estimatedRpmUsd));
        }
      }

      if (body.ads && typeof body.ads === 'object') {
        const a = body.ads;
        if (typeof a.enabled === 'boolean') platformState.ads.enabled = a.enabled;
        if (typeof a.bannerEnabled === 'boolean') platformState.ads.bannerEnabled = a.bannerEnabled;
        if (typeof a.preRollEnabled === 'boolean') platformState.ads.preRollEnabled = a.preRollEnabled;
        if (typeof a.midRollEnabled === 'boolean') platformState.ads.midRollEnabled = a.midRollEnabled;
        if (typeof a.displayEnabled === 'boolean') platformState.ads.displayEnabled = a.displayEnabled;
        if (typeof a.adFrequencyMinutes === 'number' && Number.isFinite(a.adFrequencyMinutes)) {
          platformState.ads.adFrequencyMinutes = Math.max(1, Math.min(120, Math.round(a.adFrequencyMinutes)));
        }
        if (typeof a.defaultNetwork === 'string') {
          platformState.ads.defaultNetwork = sanitizeText(a.defaultNetwork, 60);
        }
      }

      if (body.storage && typeof body.storage === 'object') {
        const s = body.storage;
        if (typeof s.maxVideoMb === 'number' && Number.isFinite(s.maxVideoMb)) {
          platformState.storage.maxVideoMb = s.maxVideoMb <= 0 ? 0 : Math.max(10, Math.min(102400, Math.round(s.maxVideoMb)));
        }
        if (typeof s.maxImageMb === 'number' && Number.isFinite(s.maxImageMb)) {
          platformState.storage.maxImageMb = Math.max(1, Math.min(50, Math.round(s.maxImageMb)));
        }
        if (s.storageProvider === 'local-disk' || s.storageProvider === 'r2') {
          platformState.storage.storageProvider = s.storageProvider;
        }
        if (typeof s.cdnEnabled === 'boolean') platformState.storage.cdnEnabled = s.cdnEnabled;
      }

      if (body.backups && typeof body.backups === 'object') {
        const b = body.backups;
        if (typeof b.autoBackupEnabled === 'boolean') platformState.backups.autoBackupEnabled = b.autoBackupEnabled;
        if (typeof b.frequencyHours === 'number' && Number.isFinite(b.frequencyHours)) {
          platformState.backups.frequencyHours = Math.max(1, Math.min(168, Math.round(b.frequencyHours)));
        }
        if (typeof b.retentionCount === 'number' && Number.isFinite(b.retentionCount)) {
          platformState.backups.retentionCount = Math.max(2, Math.min(50, Math.round(b.retentionCount)));
        }
      }

      saveState();
      appendAudit({
        actorId: caller.id,
        actorRole: caller.role,
        actorLabel: caller.label,
        action: 'platform_state_updated',
        targetType: requiredResource,
        targetId: 'platform_state',
        previousValue: prevSnap,
        newValue: JSON.stringify({
          controls: platformState.controls,
          commission: platformState.monetization.platformCommissionPct,
          siteName: platformState.website.siteName,
        }),
        ip: getClientIp(req),
        status: 'success',
      });
      res.json({ ok: true, state: platformState });
    });

    // AUDIT LOGS (Strictly append-only — NO PUT/PATCH/DELETE endpoints exist!)
    app.get('/api/admin/audit-logs', deps.rateLimit(60), async (req, res) => {
      const caller = await requirePermission(req, res, 'dashboard', 'view');
      if (!caller) return;
      const q = sanitizeText(req.query.q, 100).toLowerCase();
      const status = sanitizeText(req.query.status, 20);
      const limit = Math.min(200, Math.max(10, Number(req.query.limit) || 100));
      const filtered = auditLogs.filter((entry) => {
        if (status && status !== 'all' && entry.status !== status) return false;
        if (!q) return true;
        return `${entry.action} ${entry.actorLabel} ${entry.targetType} ${entry.targetId} ${entry.newValue}`
          .toLowerCase()
          .includes(q);
      });
      res.json({ logs: filtered.slice(0, limit), total: filtered.length });
    });

    app.post('/api/admin/audit-logs', deps.rateLimit(120), async (req, res) => {
      const caller = await resolveCaller(req);
      if (!caller) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const body = (req.body || {}) as Partial<AuditLogRecord>;
      const action = sanitizeText(body.action, 100);
      if (!action) {
        res.status(400).json({ error: 'Action name is required.' });
        return;
      }
      const rec = appendAudit({
        actorId: caller.id,
        actorRole: caller.role,
        actorLabel: caller.label,
        action,
        targetType: sanitizeText(body.targetType, 60),
        targetId: sanitizeText(body.targetId, 128),
        previousValue: sanitizeText(body.previousValue, 500),
        newValue: sanitizeText(body.newValue, 500),
        ip: getClientIp(req),
        status: body.status === 'failed' || body.status === 'denied' ? body.status : 'success',
      });
      res.status(201).json({ ok: true, log: rec });
    });

    // SECURITY CENTER (Sessions, Events, Step-up Verification)
    app.get('/api/admin/security', deps.rateLimit(60), async (req, res) => {
      const caller = await requireSuperAdmin(req, res);
      if (!caller) return;
      const now = Date.now();
      const activeSessions = sessions.filter((s) => !s.revoked && s.expiresAt > now);
      res.json({
        activeSessions,
        allSessions: sessions.slice(0, 50),
        events: securityEvents.slice(0, 150),
        alertsCount: securityEvents.filter(
          (e) => (e.severity === 'critical' || e.severity === 'warning') && now - Date.parse(e.timestamp) < 7 * 86_400_000
        ).length,
        primarySuperAdminProtected: true,
        mandatory2fa: true,
      });
    });

    app.post('/api/admin/security/sessions/:jti/revoke', deps.rateLimit(30), async (req, res) => {
      const caller = await requireSuperAdmin(req, res);
      if (!caller) return;
      const jti = String(req.params.jti || '');
      const target = sessions.find((s) => s.jti === jti);
      if (!target) {
        res.status(404).json({ error: 'Session not found.' });
        return;
      }
      target.revoked = true;
      deps.revokeAdminJti(jti);
      saveSessions();
      appendSecurityEvent({
        type: 'session_revoked',
        label: caller.label,
        ip: getClientIp(req),
        details: `Terminated session ${jti.slice(0, 8)}... (${target.ip})`,
        severity: 'warning',
      });
      appendAudit({
        actorId: caller.id,
        actorRole: caller.role,
        actorLabel: caller.label,
        action: 'session_revoked',
        targetType: 'session',
        targetId: jti.slice(0, 16),
        previousValue: 'active',
        newValue: 'revoked',
        ip: getClientIp(req),
        status: 'success',
      });
      res.json({ ok: true });
    });

    app.post('/api/admin/reverify', deps.rateLimit(20), async (req, res) => {
      const caller = await requireSuperAdmin(req, res);
      if (!caller) return;
      const confirmPhrase = sanitizeText((req.body || {}).confirmPhrase, 60);
      if (confirmPhrase !== 'CONFIRM') {
        res.status(400).json({ error: 'Type CONFIRM to authorize this critical operation.' });
        return;
      }
      const token = crypto.randomBytes(18).toString('hex');
      stepUpTokens.set(token, { actorId: caller.id, expiresAt: Date.now() + 5 * 60_000 });
      appendSecurityEvent({
        type: 'reverify',
        label: caller.label,
        ip: getClientIp(req),
        details: 'Critical action confirmation window granted (5 min).',
        severity: 'info',
      });
      res.json({ ok: true, stepUpToken: token, expiresInSec: 300 });
    });

    // DATABASE BACKUP & RESTORE
    app.get('/api/admin/backups', deps.rateLimit(40), async (req, res) => {
      const caller = await requireSuperAdmin(req, res);
      if (!caller) return;
      res.json({
        backups: backupIndex,
        schedule: platformState.backups,
      });
    });

    app.post('/api/admin/backups', deps.rateLimit(10), async (req, res) => {
      const caller = await requireSuperAdmin(req, res);
      if (!caller) return;
      const body = (req.body || {}) as { label?: string; firestoreSnapshot?: Record<string, unknown> };
      const meta = createBackupInternal(
        'manual',
        body.label || `Manual backup ${new Date().toISOString().slice(0, 10)}`,
        caller.label,
        body.firestoreSnapshot
      );
      appendAudit({
        actorId: caller.id,
        actorRole: caller.role,
        actorLabel: caller.label,
        action: 'backup_created',
        targetType: 'backup',
        targetId: meta.backupId,
        previousValue: '',
        newValue: `${meta.label} (${meta.sizeBytes} bytes)`,
        ip: getClientIp(req),
        status: 'success',
      });
      res.status(201).json({ ok: true, backup: meta });
    });

    app.get('/api/admin/backups/:backupId/download', deps.rateLimit(20), async (req, res) => {
      const caller = await requireSuperAdmin(req, res);
      if (!caller) return;
      const backupId = String(req.params.backupId || '');
      const filePath = resolveConfinedBackupFile(backupId);
      if (!filePath || !fs.existsSync(filePath)) {
        res.status(404).json({ error: 'Backup file not found.' });
        return;
      }
      const safeDownloadId = backupId.replace(/[^a-zA-Z0-9_\-]/g, '') || 'backup';
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadId}.json"`);
      fs.createReadStream(filePath).pipe(res);
    });

    app.post('/api/admin/backups/:backupId/verify', deps.rateLimit(20), async (req, res) => {
      const caller = await requireSuperAdmin(req, res);
      if (!caller) return;
      const backupId = String(req.params.backupId || '');
      const meta = backupIndex.find((b) => b.backupId === backupId);
      const filePath = resolveConfinedBackupFile(backupId);
      if (!meta || !filePath || !fs.existsSync(filePath)) {
        res.status(404).json({ error: 'Backup file not found.' });
        return;
      }
      const raw = fs.readFileSync(filePath, 'utf8');
      const actualHash = crypto.createHash('sha256').update(raw).digest('hex');
      const valid = actualHash === meta.checksumSha256;
      if (valid) {
        meta.verifiedAt = new Date().toISOString();
        saveBackupIndex();
      }
      res.json({ ok: true, valid, expected: meta.checksumSha256, actual: actualHash });
    });

    app.post('/api/admin/backups/:backupId/restore', deps.rateLimit(5), async (req, res) => {
      const caller = await requireSuperAdmin(req, res);
      if (!caller) return;
      const backupId = String(req.params.backupId || '');
      const body = (req.body || {}) as { confirmText?: string };
      if (body.confirmText !== 'RESTORE') {
        res.status(400).json({ error: 'Type RESTORE to confirm database restoration.' });
        return;
      }
      const meta = backupIndex.find((b) => b.backupId === backupId);
      const filePath = resolveConfinedBackupFile(backupId);
      if (!meta || !filePath || !fs.existsSync(filePath)) {
        res.status(404).json({ error: 'Backup file not found.' });
        return;
      }
      const raw = fs.readFileSync(filePath, 'utf8');
      const actualHash = crypto.createHash('sha256').update(raw).digest('hex');
      if (actualHash !== meta.checksumSha256) {
        res.status(409).json({ error: 'Backup checksum mismatch. Restore aborted for safety.' });
        return;
      }
      // Always take a pre-restore safety snapshot first
      createBackupInternal('pre_restore', `Auto safety snapshot before restoring ${backupId}`, caller.label);
      const parsed = JSON.parse(raw) as { serverData?: { platformState?: PlatformState; adminRbac?: StaffAdminRecord[] } };
      if (parsed.serverData?.platformState) {
        platformState = { ...defaultState(), ...parsed.serverData.platformState };
        saveState();
      }
      if (Array.isArray(parsed.serverData?.adminRbac) && parsed.serverData.adminRbac.length > 0) {
        const hasPrimary = parsed.serverData.adminRbac.some((s) => s.isPrimary);
        staff = hasPrimary ? parsed.serverData.adminRbac : [primaryStaffSeed(), ...parsed.serverData.adminRbac];
        saveStaff();
      }
      appendAudit({
        actorId: caller.id,
        actorRole: caller.role,
        actorLabel: caller.label,
        action: 'backup_restored',
        targetType: 'backup',
        targetId: backupId,
        previousValue: 'live_state',
        newValue: `restored_from:${backupId}`,
        ip: getClientIp(req),
        status: 'success',
      });
      res.json({ ok: true, restored: backupId, state: platformState });
    });

    app.delete('/api/admin/backups/:backupId', deps.rateLimit(10), async (req, res) => {
      const caller = await requireSuperAdmin(req, res);
      if (!caller) return;
      const backupId = String(req.params.backupId || '');
      const confirmHeader = String(req.headers['x-confirm-delete'] || '');
      if (confirmHeader !== 'DELETE') {
        res.status(400).json({ error: 'Confirmation required before deleting a backup.' });
        return;
      }
      const filePath = resolveConfinedBackupFile(backupId);
      if (!filePath) {
        res.status(400).json({ error: 'Invalid backup identifier.' });
        return;
      }
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      backupIndex = backupIndex.filter((b) => b.backupId !== backupId);
      saveBackupIndex();
      appendAudit({
        actorId: caller.id,
        actorRole: caller.role,
        actorLabel: caller.label,
        action: 'backup_deleted',
        targetType: 'backup',
        targetId: backupId,
        previousValue: backupId,
        newValue: 'deleted',
        ip: getClientIp(req),
        status: 'success',
      });
      res.json({ ok: true });
    });
  };

  return {
    registerRoutes,
    recordSessionStart,
    recordFailedLogin,
    appendAudit,
    upsertDirectoryFromPhone,
    getDirectoryStats: () => {
      const usersList = Object.values(directory.users);
      const ownersCount = usersList.filter((u) => u.isChannelOwner).length;
      return {
        totalUsers: usersList.length,
        verifiedChannelOwners: ownersCount,
        regularUsers: usersList.length - ownersCount,
        verifiedChannels: Object.values(directory.channels).filter((c) => c.ownerVerified || c.verified).length,
      };
    },
    getPlatformState: () => platformState,
    getActiveSessionsCount: () => sessions.filter((s) => !s.revoked && s.expiresAt > Date.now()).length,
    getSecurityAlertsCount: () =>
      securityEvents.filter(
        (e) => (e.severity === 'critical' || e.severity === 'warning') && Date.now() - Date.parse(e.timestamp) < 7 * 86_400_000
      ).length,
    getBackupsCount: () => backupIndex.length,
    getEffectiveMaxVideoBytes: () => {
      const mb = platformState.storage.maxVideoMb;
      if (!Number.isFinite(mb) || mb <= 0) return 100 * 1024 * 1024 * 1024; // 0 = unlimited (100 GB cap)
      return Math.max(10, Math.min(102400, mb)) * 1024 * 1024;
    },
    getVideoOwnerUid: (videoId: string): string | null => directory.videos[videoId]?.ownerUid || null,
    getUserRecord: (uid: string) => directory.users[uid] || null,
    getChannelRecord: (uid: string) => directory.channels[uid] || null,
    updatePrimaryStaffIdentity: (email: string, phoneMasked: string) => {
      const cleanEmail = String(email || '').trim().toLowerCase();
      const now = new Date().toISOString();
      const primary = staff.find((s) => s.isPrimary);
      if (primary) {
        if (cleanEmail) primary.email = cleanEmail;
        if (phoneMasked) primary.phoneMasked = phoneMasked;
        primary.updatedAt = now;
        saveStaff();
      }
    },
  };
}
