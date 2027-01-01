import { auth } from './firebase';

export type CustomRuleMetricKey =
  | 'subscribers'
  | 'watchHours'
  | 'videos'
  | 'qualifiedViews'
  | 'shortsViews'
  | 'accountAgeDays'
  | 'custom_manual';

export interface CustomMonetizationRule {
  id: string;
  title: string;
  description?: string;
  metricKey: CustomRuleMetricKey;
  targetValue: number;
  unitLabel?: string;
  enabled: boolean;
}

export interface MonetizationPolicy {
  enabled: boolean;
  minSubscribers: number;
  minWatchHours: number;
  minShortsViews: number;
  minShortsViewsEnabled: boolean;
  minVideos: number;
  minAccountAgeDays: number;
  minViewSeconds: number;
  requireZeroStrikes: boolean;
  platformCommissionPct: number;
  estimatedRpmUsd: number;
  customRules: CustomMonetizationRule[];
  updatedAt: string;
}

export interface ChannelMonetizationStatus {
  channelUid: string;
  watchSeconds: number;
  watchHours: number;
  qualifiedViews: number;
  shortsViews: number;
  strikes: {
    copyrightStrikes: number;
    safetyStrikes: number;
    total: number;
  };
  policy: MonetizationPolicy;
}

export interface CopyrightClaim {
  claimId: string;
  uploaderUid: string;
  uploaderChannelName: string;
  attemptedTitle: string;
  originalVideoId: string;
  originalOwnerUid: string;
  originalChannelName: string;
  originalTitle: string;
  matchType: 'exact-hash' | 'visual-frames' | 'metadata-match';
  similarityPct: number;
  status: 'blocked' | 'confirmed_strike' | 'dismissed';
  note?: string;
  createdAt: string;
  updatedAt: string;
}

export type SafetyVerdict = 'safe' | 'age_restricted' | 'review' | 'block';
export type SafetyContextType =
  | 'general'
  | 'drama_movie'
  | 'news_documentary'
  | 'gaming'
  | 'educational';

export interface SafetyAlgorithmConfig {
  dramaContextEnabled: boolean;
  newsContextEnabled: boolean;
  gamingContextEnabled: boolean;
  ageGateEnabled: boolean;
  sensitivity: 'balanced' | 'strict' | 'relaxed';
  updatedAt: string;
}

export interface SafetyEvent {
  eventId: string;
  uploaderUid: string;
  uploaderChannelName: string;
  title: string;
  category: string;
  severity: 'age_restricted' | 'review' | 'block';
  riskScore?: number;
  contextType?: SafetyContextType;
  ageRestricted?: boolean;
  warningLabel?: string;
  method: 'gemini-multimodal' | 'rules-engine';
  reason: string;
  status: 'blocked' | 'flagged' | 'age_restricted' | 'cleared';
  note?: string;
  createdAt: string;
  updatedAt: string;
}

export const DEFAULT_MONETIZATION_POLICY: MonetizationPolicy = {
  enabled: true,
  minSubscribers: 1000,
  minWatchHours: 4000,
  minShortsViews: 10_000_000,
  minShortsViewsEnabled: false,
  minVideos: 3,
  minAccountAgeDays: 0,
  minViewSeconds: 30,
  requireZeroStrikes: true,
  platformCommissionPct: 15,
  estimatedRpmUsd: 1.5,
  customRules: [],
  updatedAt: '',
};

const VIEWER_ID_KEY = 'twingbox_anon_viewer_id';

function getAnonViewerId(): string {
  try {
    let id = localStorage.getItem(VIEWER_ID_KEY);
    if (!id) {
      id = `v_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem(VIEWER_ID_KEY, id);
    }
    return id;
  } catch {
    return '';
  }
}

async function getOptionalAuthHeader(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) return {};
  try {
    const token = await user.getIdToken();
    return { Authorization: `Bearer ${token}` };
  } catch {
    return {};
  }
}

async function getRequiredAuthHeader(overrideToken?: string): Promise<Record<string, string>> {
  if (overrideToken) return { Authorization: `Bearer ${overrideToken}` };
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in first.');
  const token = await user.getIdToken();
  return { Authorization: `Bearer ${token}` };
}

export async function fetchMonetizationPolicy(): Promise<MonetizationPolicy> {
  try {
    const resp = await fetch('/api/trust/monetization-policy');
    if (!resp.ok) return DEFAULT_MONETIZATION_POLICY;
    const data = (await resp.json()) as { policy?: MonetizationPolicy };
    return data.policy || DEFAULT_MONETIZATION_POLICY;
  } catch {
    return DEFAULT_MONETIZATION_POLICY;
  }
}

export async function saveMonetizationPolicy(
  policy: Partial<MonetizationPolicy>,
  adminToken?: string
): Promise<MonetizationPolicy> {
  const headers = await getRequiredAuthHeader(adminToken);
  const resp = await fetch('/api/admin/monetization-policy', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(policy),
  });
  const data = (await resp.json().catch(() => ({}))) as { policy?: MonetizationPolicy; error?: string };
  if (!resp.ok || !data.policy) {
    throw new Error(data.error || `Failed to save monetization policy (HTTP ${resp.status})`);
  }
  return data.policy;
}

export async function fetchChannelMonetizationStatus(
  channelUid: string
): Promise<ChannelMonetizationStatus | null> {
  if (!channelUid) return null;
  try {
    const resp = await fetch(`/api/trust/monetization-status/${encodeURIComponent(channelUid)}`);
    if (!resp.ok) return null;
    const data = (await resp.json()) as ChannelMonetizationStatus & { ok?: boolean };
    return data;
  } catch {
    return null;
  }
}

export interface ViewProgressResponse {
  ok: boolean;
  countedNow: boolean;
  alreadyCounted: boolean;
  totalWatchedSec: number;
  requiredSeconds: number;
  qualifiedViews: number;
  videoWatchHours: number;
  channelWatchHours: number;
}

export async function reportViewProgress(payload: {
  videoId: string;
  ownerUid: string;
  isShort: boolean;
  durationSec: number;
  deltaSec: number;
  playSessionId?: string;
}): Promise<ViewProgressResponse | null> {
  try {
    const authHeaders = await getOptionalAuthHeader();
    const resp = await fetch('/api/trust/view-progress', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders },
      body: JSON.stringify({
        ...payload,
        viewerId: getAnonViewerId(),
      }),
    });
    if (!resp.ok) return null;
    return (await resp.json()) as ViewProgressResponse;
  } catch {
    return null;
  }
}

export interface VideoTrustMetaResponse {
  qualifiedViews: number;
  watchHours: number;
  minViewSeconds: number;
  filterPreset?: string;
  overlayText?: string;
  location?: string;
  madeForKids?: boolean;
  ageRestricted?: boolean;
  contentWarning?: string;
  safetyVerdict?: string;
  safetyScore?: number;
}

export async function fetchVideoTrustStats(
  videoId: string
): Promise<VideoTrustMetaResponse | null> {
  if (!videoId) return null;
  try {
    const resp = await fetch(`/api/trust/video-stats/${encodeURIComponent(videoId)}`);
    if (!resp.ok) return null;
    return (await resp.json()) as VideoTrustMetaResponse;
  } catch {
    return null;
  }
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 10_000
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Request timed out. Please check your connection and try again.');
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function checkUploadCopyright(payload: {
  sha256: string;
  frameHashes: string[];
  durationSec: number;
  fileSizeBytes: number;
  title: string;
  channelName: string;
}): Promise<{ blocked: boolean; claim?: CopyrightClaim }> {
  const headers = await getRequiredAuthHeader();
  const resp = await fetchWithTimeout(
    '/api/trust/copyright-check',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(payload),
    },
    10_000
  );
  const data = (await resp.json().catch(() => ({}))) as {
    blocked?: boolean;
    claim?: CopyrightClaim;
    error?: string;
  };
  if (!resp.ok) {
    throw new Error(data.error || `Copyright check failed (HTTP ${resp.status})`);
  }
  return { blocked: Boolean(data.blocked), claim: data.claim };
}

export async function runUploadSafetyScan(payload: {
  title: string;
  description: string;
  tags: string[];
  category?: string;
  filename: string;
  channelName: string;
  frameDataUrls: string[];
}): Promise<{
  verdict: SafetyVerdict;
  riskScore: number;
  contextType: SafetyContextType;
  category: string;
  ageRestricted: boolean;
  warningLabel: string;
  reason: string;
  method: 'gemini-multimodal' | 'rules-engine';
  aiActive: boolean;
  event?: SafetyEvent;
}> {
  const headers = await getRequiredAuthHeader();
  const resp = await fetchWithTimeout(
    '/api/trust/safety-scan',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(payload),
    },
    10_000
  );
  const data = (await resp.json().catch(() => ({}))) as {
    verdict?: SafetyVerdict;
    riskScore?: number;
    contextType?: SafetyContextType;
    category?: string;
    ageRestricted?: boolean;
    warningLabel?: string;
    reason?: string;
    method?: 'gemini-multimodal' | 'rules-engine';
    aiActive?: boolean;
    event?: SafetyEvent;
    error?: string;
  };
  if (!resp.ok) {
    throw new Error(data.error || `Safety scan failed (HTTP ${resp.status})`);
  }
  return {
    verdict: data.verdict || 'safe',
    riskScore: Number(data.riskScore || 0),
    contextType: data.contextType || 'general',
    category: data.category || 'none',
    ageRestricted: Boolean(data.ageRestricted),
    warningLabel: data.warningLabel || '',
    reason: data.reason || '',
    method: data.method || 'rules-engine',
    aiActive: Boolean(data.aiActive),
    event: data.event,
  };
}

export async function registerVideoFingerprint(payload: {
  videoId: string;
  channelName: string;
  title: string;
  sha256: string;
  frameHashes: string[];
  durationSec: number;
  fileSizeBytes: number;
  isShort: boolean;
  filterPreset?: string;
  overlayText?: string;
  location?: string;
  madeForKids?: boolean;
  ageRestricted?: boolean;
  contentWarning?: string;
  safetyVerdict?: string;
  safetyScore?: number;
}): Promise<void> {
  const headers = await getRequiredAuthHeader();
  const resp = await fetchWithTimeout(
    '/api/trust/register-video',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(payload),
    },
    10_000
  );
  if (!resp.ok && resp.status !== 409) {
    // Non-fatal logging
    return;
  }
  if (resp.status === 409) {
    const data = (await resp.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'Duplicate video detected across channels.');
  }
}

export interface TrustOverview {
  copyrightClaims: CopyrightClaim[];
  safetyEvents: SafetyEvent[];
  strikesByChannel: Record<string, { copyrightStrikes: number; safetyStrikes: number }>;
  fingerprintsCount: number;
  aiSafetyActive: boolean;
  safetyConfig?: SafetyAlgorithmConfig;
}

export async function saveAdminSafetyConfig(
  patch: Partial<SafetyAlgorithmConfig>,
  adminToken?: string
): Promise<SafetyAlgorithmConfig> {
  const headers = await getRequiredAuthHeader(adminToken);
  const resp = await fetch('/api/admin/safety-config', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(patch),
  });
  const data = (await resp.json().catch(() => ({}))) as {
    safetyConfig?: SafetyAlgorithmConfig;
    error?: string;
  };
  if (!resp.ok || !data.safetyConfig) {
    throw new Error(data.error || `Failed to save algorithm settings (HTTP ${resp.status})`);
  }
  return data.safetyConfig;
}

export async function fetchAdminTrustOverview(adminToken?: string): Promise<TrustOverview> {
  const headers = await getRequiredAuthHeader(adminToken);
  const resp = await fetch('/api/admin/trust-overview', { headers });
  const data = (await resp.json().catch(() => ({}))) as TrustOverview & { error?: string };
  if (!resp.ok) {
    throw new Error(data.error || `Failed to load trust overview (HTTP ${resp.status})`);
  }
  return data;
}

export async function indexExistingVideosForCopyright(
  videos: Array<{
    videoId: string;
    ownerUid: string;
    channelName: string;
    title: string;
    durationSec: number;
    fileSizeBytes: number;
  }>,
  adminToken?: string
): Promise<{ ok: boolean; added: number; fingerprintsCount: number }> {
  const headers = await getRequiredAuthHeader(adminToken);
  const resp = await fetch('/api/admin/trust/index-existing-videos', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ videos }),
  });
  const data = (await resp.json().catch(() => ({}))) as {
    ok?: boolean;
    added?: number;
    fingerprintsCount?: number;
    error?: string;
  };
  if (!resp.ok) {
    throw new Error(data.error || `Failed to index videos (HTTP ${resp.status})`);
  }
  return {
    ok: Boolean(data.ok),
    added: Number(data.added || 0),
    fingerprintsCount: Number(data.fingerprintsCount || 0),
  };
}

export async function resolveAdminCopyrightClaim(
  claimId: string,
  action: 'dismiss' | 'confirm_strike',
  note: string,
  adminToken?: string
): Promise<CopyrightClaim> {
  const headers = await getRequiredAuthHeader(adminToken);
  const resp = await fetch(`/api/admin/copyright-claims/${encodeURIComponent(claimId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ action, note }),
  });
  const data = (await resp.json().catch(() => ({}))) as { claim?: CopyrightClaim; error?: string };
  if (!resp.ok || !data.claim) {
    throw new Error(data.error || `Failed to update claim (HTTP ${resp.status})`);
  }
  return data.claim;
}

export async function resolveAdminSafetyEvent(
  eventId: string,
  action: 'clear' | 'confirm_block',
  note: string,
  adminToken?: string
): Promise<SafetyEvent> {
  const headers = await getRequiredAuthHeader(adminToken);
  const resp = await fetch(`/api/admin/safety-events/${encodeURIComponent(eventId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ action, note }),
  });
  const data = (await resp.json().catch(() => ({}))) as { event?: SafetyEvent; error?: string };
  if (!resp.ok || !data.event) {
    throw new Error(data.error || `Failed to update safety event (HTTP ${resp.status})`);
  }
  return data.event;
}

/**
 * Fast, deterministic SHA-256 fingerprint for copyright deduplication.
 * Files <= 25 MB are hashed in full; larger files hash head + middle + tail + total size
 * so mobile browsers never freeze while remaining collision-resistant.
 */
export async function computeFileSha256(file: File): Promise<string> {
  const subtle = window.crypto?.subtle;
  if (!subtle) return '';
  const FULL_LIMIT = 25 * 1024 * 1024;
  let buffer: ArrayBuffer;
  if (file.size <= FULL_LIMIT) {
    buffer = await file.arrayBuffer();
  } else {
    const chunk = 4 * 1024 * 1024;
    const mid = Math.max(0, Math.floor(file.size / 2 - chunk / 2));
    const head = await file.slice(0, chunk).arrayBuffer();
    const middle = await file.slice(mid, mid + chunk).arrayBuffer();
    const tail = await file.slice(Math.max(0, file.size - chunk), file.size).arrayBuffer();
    const sizeBytes = new TextEncoder().encode(`|${file.size}|`);
    const merged = new Uint8Array(head.byteLength + middle.byteLength + tail.byteLength + sizeBytes.byteLength);
    let offset = 0;
    merged.set(new Uint8Array(head), offset);
    offset += head.byteLength;
    merged.set(new Uint8Array(middle), offset);
    offset += middle.byteLength;
    merged.set(new Uint8Array(tail), offset);
    offset += tail.byteLength;
    merged.set(sizeBytes, offset);
    buffer = merged.buffer;
  }
  const digest = await subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Computes a 64-bit grayscale difference hash (dHash) returned as 16 hex chars
 * for detecting re-encoded / slightly trimmed cross-channel re-uploads.
 */
export async function computeImageDHash(blob: Blob): Promise<string> {
  try {
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = 9;
    canvas.height = 8;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return '';
    }
    ctx.drawImage(bitmap, 0, 0, 9, 8);
    bitmap.close();
    const { data } = ctx.getImageData(0, 0, 9, 8);
    const gray: number[] = [];
    for (let y = 0; y < 8; y += 1) {
      for (let x = 0; x < 9; x += 1) {
        const i = (y * 9 + x) * 4;
        gray.push(data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114);
      }
    }
    let hex = '';
    for (let y = 0; y < 8; y += 1) {
      let byte = 0;
      for (let x = 0; x < 8; x += 1) {
        const left = gray[y * 9 + x];
        const right = gray[y * 9 + x + 1];
        byte = (byte << 1) | (left > right ? 1 : 0);
      }
      hex += byte.toString(16).padStart(2, '0');
    }
    return hex;
  } catch {
    return '';
  }
}

export async function blobToCompactJpegDataUrl(blob: Blob, maxWidth = 512): Promise<string> {
  try {
    const bitmap = await createImageBitmap(blob);
    const ratio = bitmap.width > maxWidth ? maxWidth / bitmap.width : 1;
    const w = Math.max(64, Math.round(bitmap.width * ratio));
    const h = Math.max(64, Math.round(bitmap.height * ratio));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return '';
    }
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close();
    return canvas.toDataURL('image/jpeg', 0.72);
  } catch {
    return '';
  }
}
