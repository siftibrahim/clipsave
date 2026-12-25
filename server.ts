import dotenv from 'dotenv';
dotenv.config();

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Request, type Response, type NextFunction } from 'express';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Load Firebase projectId from firebase-applet-config.json (public project identifier, not a secret)
let FIREBASE_PROJECT_ID = '';
try {
  const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
  const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { projectId?: string };
  FIREBASE_PROJECT_ID = String(raw.projectId || '').trim();
} catch {
  FIREBASE_PROJECT_ID = String(process.env.FIREBASE_PROJECT_ID || '').trim();
}

const ADMIN_EMAIL = 'siftibrahim@gmail.com';

// BulkSMSBD & Super Admin configuration (API key & sender ID loaded strictly from server env)
const BULKSMSBD_API_KEY = String(process.env.BULKSMSBD_API_KEY || '').trim();
const BULKSMSBD_SENDER_ID = String(process.env.BULKSMSBD_SENDER_ID || '').trim();
const BULKSMSBD_CONFIGURED = Boolean(BULKSMSBD_API_KEY && BULKSMSBD_SENDER_ID);

// Session signing key (per-boot random fallback kept strictly in server memory)
const SESSION_SIGNING_KEY =
  String(process.env.SESSION_SECRET || '').trim() || crypto.randomBytes(32).toString('hex');

function normalizeBdPhone(raw: string): string | null {
  const digits = String(raw || '').replace(/[^\d]/g, '');
  if (/^01[3-9]\d{8}$/.test(digits)) return `88${digits}`;
  if (/^8801[3-9]\d{8}$/.test(digits)) return digits;
  return null;
}

function maskPhone(normalized88: string): string {
  if (!normalized88 || normalized88.length < 6) return '****';
  return `${normalized88.slice(0, 5)}****${normalized88.slice(-3)}`;
}

const SUPER_ADMIN_PHONE =
  normalizeBdPhone(String(process.env.SUPER_ADMIN_PHONE || '01306908115')) || '8801306908115';

// Optional external infrastructure detection (never leaks secret keys!)
const R2_CONFIGURED = Boolean(
  process.env.R2_ACCOUNT_ID &&
    process.env.R2_ACCESS_KEY_ID &&
    process.env.R2_SECRET_ACCESS_KEY &&
    process.env.R2_BUCKET_NAME
);
const RTMP_CONFIGURED = Boolean(process.env.RTMP_INGEST_URL);
const ADSENSE_CONFIGURED = Boolean(process.env.ADSENSE_CLIENT_ID);

// Media storage directories (strictly confined under ./data/uploads)
const UPLOAD_ROOT = path.resolve(__dirname, 'data', 'uploads');
const DATA_ROOT = path.resolve(__dirname, 'data');
const VERIFIED_PHONES_PATH = path.resolve(DATA_ROOT, 'verified_phones.json');
const MEDIA_DIRS = {
  video: path.resolve(UPLOAD_ROOT, 'videos'),
  thumbnail: path.resolve(UPLOAD_ROOT, 'thumbnails'),
  avatar: path.resolve(UPLOAD_ROOT, 'avatars'),
  banner: path.resolve(UPLOAD_ROOT, 'banners'),
  subtitle: path.resolve(UPLOAD_ROOT, 'subtitles'),
  postImage: path.resolve(UPLOAD_ROOT, 'posts'),
} as const;

type MediaKind = keyof typeof MEDIA_DIRS;
const VALID_KINDS = new Set<MediaKind>([
  'video',
  'thumbnail',
  'avatar',
  'banner',
  'subtitle',
  'postImage',
]);
const MANIFEST_PATH = path.resolve(UPLOAD_ROOT, 'manifest.json');

// Max upload sizes
const MAX_BYTES: Record<MediaKind, number> = {
  video: 250 * 1024 * 1024, // 250 MB
  thumbnail: 8 * 1024 * 1024, // 8 MB
  avatar: 4 * 1024 * 1024, // 4 MB
  banner: 8 * 1024 * 1024, // 8 MB
  subtitle: 1 * 1024 * 1024, // 1 MB
  postImage: 8 * 1024 * 1024, // 8 MB
};

fs.mkdirSync(DATA_ROOT, { recursive: true });
for (const dir of Object.values(MEDIA_DIRS)) {
  fs.mkdirSync(dir, { recursive: true });
}

interface ManifestEntry {
  fileId: string;
  kind: MediaKind;
  ext: string;
  mimeType: string;
  sizeBytes: number;
  originalName: string;
  ownerUid: string;
  createdAt: string;
}

type ManifestMap = Record<string, ManifestEntry>;

function loadManifest(): ManifestMap {
  try {
    if (!fs.existsSync(MANIFEST_PATH)) return {};
    const parsed = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8')) as ManifestMap;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

let manifest: ManifestMap = loadManifest();

function saveManifestAtomic(): void {
  const tmpPath = `${MANIFEST_PATH}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(manifest, null, 2), 'utf8');
  fs.renameSync(tmpPath, MANIFEST_PATH);
}

// Verified creator phone numbers store (stores HMAC hash + masked string only — no raw phone PII on disk)
interface VerifiedPhoneRecord {
  uid: string;
  phoneHash: string;
  maskedPhone: string;
  verifiedAt: string;
}
type VerifiedPhoneMap = Record<string, VerifiedPhoneRecord>;

function loadVerifiedPhones(): VerifiedPhoneMap {
  try {
    if (!fs.existsSync(VERIFIED_PHONES_PATH)) return {};
    const parsed = JSON.parse(fs.readFileSync(VERIFIED_PHONES_PATH, 'utf8')) as VerifiedPhoneMap;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

let verifiedPhones: VerifiedPhoneMap = loadVerifiedPhones();

function saveVerifiedPhonesAtomic(): void {
  const tmpPath = `${VERIFIED_PHONES_PATH}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(verifiedPhones, null, 2), 'utf8');
  fs.renameSync(tmpPath, VERIFIED_PHONES_PATH);
}

function hashValue(val: string): string {
  return crypto.createHmac('sha256', SESSION_SIGNING_KEY).update(val).digest('hex');
}

function timingSafeHexEqual(hexA: string, hexB: string): boolean {
  try {
    const a = Buffer.from(hexA, 'hex');
    const b = Buffer.from(hexB, 'hex');
    if (a.length !== b.length || a.length === 0) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

// In-memory OTP store (HMAC-hashed OTPs only, 5-min TTL, max 5 attempts, 60s resend cooldown)
interface OtpEntry {
  key: string;
  otpHash: string;
  purpose: 'verify' | 'super_admin_login';
  uid?: string;
  phone: string;
  expiresAt: number;
  attempts: number;
  lastSentAt: number;
}
const otpStore = new Map<string, OtpEntry>();
const otpSendHistory = new Map<string, number[]>(); // phone -> timestamps in last 15m
const revokedAdminTokenJtis = new Set<string>();

function createSuperAdminToken(phone: string): { token: string; expiresAt: number } {
  const jti = crypto.randomBytes(16).toString('hex');
  const expiresAt = Date.now() + 24 * 60 * 60 * 1000;
  const payload = Buffer.from(
    JSON.stringify({ role: 'super_admin', phoneMasked: maskPhone(phone), jti, exp: expiresAt }),
    'utf8'
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(payload)
    .digest('base64url');
  return { token: `sa.${payload}.${sig}`, expiresAt };
}

function verifySuperAdminToken(
  authHeader?: string
): { jti: string; phoneMasked: string; expiresAt: number } | null {
  if (!authHeader || !authHeader.startsWith('Bearer sa.')) return null;
  const raw = authHeader.slice(7).trim();
  const parts = raw.split('.');
  if (parts.length !== 3 || parts[0] !== 'sa') return null;
  const [, payloadB64, sigB64] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(payloadB64)
    .digest('base64url');
  try {
    const a = Buffer.from(sigB64, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      role?: string;
      phoneMasked?: string;
      jti?: string;
      exp?: number;
    };
    if (payload.role !== 'super_admin' || !payload.jti || !payload.exp) return null;
    if (payload.exp <= Date.now()) return null;
    if (revokedAdminTokenJtis.has(payload.jti)) return null;
    return {
      jti: payload.jti,
      phoneMasked: String(payload.phoneMasked || maskPhone(SUPER_ADMIN_PHONE)),
      expiresAt: payload.exp,
    };
  } catch {
    return null;
  }
}

async function sendBulkSmsBd(
  normalizedPhone: string,
  message: string
): Promise<{ ok: boolean; error?: string }> {
  if (!BULKSMSBD_CONFIGURED) {
    return {
      ok: false,
      error:
        'BulkSMSBD SMS gateway is not configured on the server. Set BULKSMSBD_API_KEY and BULKSMSBD_SENDER_ID in Secrets.',
    };
  }
  const params = new URLSearchParams({
    api_key: BULKSMSBD_API_KEY,
    type: 'text',
    number: normalizedPhone,
    senderid: BULKSMSBD_SENDER_ID,
    message,
  });
  const url = `https://bulksmsbd.net/api/smsapi?${params.toString()}`;
  const resp = await fetch(url, { method: 'GET', signal: AbortSignal.timeout(10_000) });
  const text = await resp.text();
  if (!resp.ok) {
    return { ok: false, error: `SMS provider returned HTTP ${resp.status}.` };
  }
  try {
    const parsed = JSON.parse(text) as { response_code?: number; error_message?: string };
    // BulkSMSBD uses 202 for successfully submitted SMS
    if (Number(parsed.response_code) === 202) {
      return { ok: true };
    }
    return {
      ok: false,
      error: parsed.error_message
        ? `SMS gateway error: ${String(parsed.error_message).slice(0, 120)}`
        : 'SMS gateway rejected the request.',
    };
  } catch {
    // Some BulkSMSBD endpoints return plain text confirmation containing "202" or "submitted"
    if (/202|submitted/i.test(text)) {
      return { ok: true };
    }
    return { ok: false, error: 'Unexpected response from SMS gateway.' };
  }
}

// Per-IP sliding window rate limiter
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function rateLimit(maxPerMin: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip =
      (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ||
      req.socket.remoteAddress ||
      'local';
    const key = `${ip}:${maxPerMin}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      rateBuckets.set(key, { count: 1, resetAt: now + 60_000 });
      next();
      return;
    }
    if (bucket.count >= maxPerMin) {
      res.status(429).json({ error: 'Too many requests. Please wait a moment.' });
      return;
    }
    bucket.count += 1;
    next();
  };
}

// Cryptographic Firebase ID token verification using Google public x509 certs (no IAM needed)
const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
let certCache: { certs: Record<string, string>; expiresAt: number } | null = null;

async function getGooglePublicCerts(): Promise<Record<string, string>> {
  if (certCache && Date.now() < certCache.expiresAt) {
    return certCache.certs;
  }
  const resp = await fetch(GOOGLE_CERTS_URL, { signal: AbortSignal.timeout(8000) });
  if (!resp.ok) {
    throw new Error(`Unable to fetch signing certs (HTTP ${resp.status})`);
  }
  const certs = (await resp.json()) as Record<string, string>;
  const cc = resp.headers.get('cache-control') || '';
  const maxAgeMatch = /max-age=(\d+)/i.exec(cc);
  const ttlSec = maxAgeMatch ? Math.min(3600, Math.max(60, Number(maxAgeMatch[1]))) : 600;
  certCache = { certs, expiresAt: Date.now() + ttlSec * 1000 };
  return certs;
}

interface VerifiedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  isAdmin: boolean;
}

function base64UrlDecode(str: string): Buffer {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

async function verifyFirebaseIdToken(authHeader?: string): Promise<VerifiedUser> {
  if (!FIREBASE_PROJECT_ID) {
    throw new Error('Server Firebase project ID is not configured.');
  }
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new Error('Authentication required. Please sign in.');
  }
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Invalid authentication token.');
  }

  const [headerB64, payloadB64, sigB64] = parts;
  let header: { alg?: string; kid?: string };
  let payload: {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
  };
  try {
    header = JSON.parse(base64UrlDecode(headerB64).toString('utf8')) as {
      alg?: string;
      kid?: string;
    };
    payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf8')) as typeof payload;
  } catch {
    throw new Error('Invalid authentication token.');
  }
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported token algorithm.');
  }

  const certs = await getGooglePublicCerts();
  const cert = certs[header.kid];
  if (!cert) {
    throw new Error('Unknown signing key.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const validSig = verifier.verify(cert, base64UrlDecode(sigB64));
  if (!validSig) {
    throw new Error('Invalid token signature.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== FIREBASE_PROJECT_ID) {
    throw new Error('Token audience mismatch.');
  }
  if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) {
    throw new Error('Token issuer mismatch.');
  }
  if (!payload.sub || typeof payload.sub !== 'string' || payload.sub.length > 128) {
    throw new Error('Invalid token subject.');
  }
  if (!payload.exp || payload.exp <= nowSec) {
    throw new Error('Session expired. Please sign in again.');
  }
  if (payload.iat && payload.iat > nowSec + 120) {
    throw new Error('Token issued in the future.');
  }

  const email = String(payload.email || '').toLowerCase();
  const emailVerified = Boolean(payload.email_verified);
  return {
    uid: payload.sub,
    email,
    emailVerified,
    isAdmin: emailVerified && email === ADMIN_EMAIL,
  };
}

// Convert simple SRT timestamps (00:00:01,500) to WebVTT (00:00:01.500) so browsers render captions natively
function convertSrtToVtt(srt: string): string {
  const cleaned = srt.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (cleaned.startsWith('WEBVTT')) return cleaned;
  const converted = cleaned.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
  return `WEBVTT\n\n${converted}\n`;
}

// Magic-byte sniffing so attackers cannot disguise scripts/HTML as videos or images
function detectFileType(
  kind: MediaKind,
  buf: Buffer
): { ext: string; mimeType: string } | null {
  if (kind === 'subtitle') {
    if (buf.length === 0) return null;
    const head = buf.toString('utf8', 0, Math.min(buf.length, 256)).trimStart();
    if (head.startsWith('WEBVTT') || /^\d+\s*\n\d{2}:\d{2}:\d{2}[,.]\d{3}/.test(head)) {
      return { ext: 'vtt', mimeType: 'text/vtt; charset=utf-8' };
    }
    return null;
  }

  if (buf.length < 12) return null;

  if (kind === 'video') {
    if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
      return { ext: 'webm', mimeType: 'video/webm' };
    }
    if (buf.toString('ascii', 4, 8) === 'ftyp') {
      const brand = buf.toString('ascii', 8, 12).toLowerCase();
      if (brand === 'qt  ') return { ext: 'mov', mimeType: 'video/quicktime' };
      return { ext: 'mp4', mimeType: 'video/mp4' };
    }
    if (buf.toString('ascii', 0, 4) === 'OggS') {
      return { ext: 'ogv', mimeType: 'video/ogg' };
    }
    return null;
  }

  // Image kinds: thumbnail, avatar, banner, postImage
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: 'jpg', mimeType: 'image/jpeg' };
  }
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { ext: 'png', mimeType: 'image/png' };
  }
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    return { ext: 'webp', mimeType: 'image/webp' };
  }
  return null;
}

function isSafeFileId(id: string): boolean {
  return /^[a-zA-Z0-9_\-]{8,64}$/.test(id);
}

function sanitizeDownloadFilename(raw: string, ext: string): string {
  const cleaned = raw
    .replace(/[^a-zA-Z0-9_\-. ]+/g, '')
    .replace(/\s+/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 80);
  const base = cleaned || 'clipsave_video';
  return base.toLowerCase().endsWith(`.${ext}`) ? base : `${base}.${ext}`;
}

function resolveConfinedPath(kind: MediaKind, fileName: string): string | null {
  const baseDir = MEDIA_DIRS[kind];
  const resolved = path.resolve(baseDir, path.basename(fileName));
  if (!resolved.startsWith(baseDir + path.sep)) return null;
  return resolved;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'clipsave-platform',
      projectId: FIREBASE_PROJECT_ID || null,
      infrastructure: {
        storageMode: R2_CONFIGURED ? 'r2-configured' : 'local-disk',
        r2Configured: R2_CONFIGURED,
        rtmpConfigured: RTMP_CONFIGURED,
        adsenseConfigured: ADSENSE_CONFIGURED,
        bulksmsConfigured: BULKSMSBD_CONFIGURED,
      },
    });
  });

  app.get('/api/sms/status', (_req, res) => {
    res.json({
      configured: BULKSMSBD_CONFIGURED,
      superAdminMaskedPhone: maskPhone(SUPER_ADMIN_PHONE),
    });
  });

  const buildStorageStats = () => {
    const entries = Object.values(manifest);
    let totalBytes = 0;
    let videoBytes = 0;
    let videoCount = 0;
    let imageCount = 0;
    let subtitleCount = 0;
    for (const e of entries) {
      totalBytes += e.sizeBytes;
      if (e.kind === 'video') {
        videoCount += 1;
        videoBytes += e.sizeBytes;
      } else if (e.kind === 'subtitle') {
        subtitleCount += 1;
      } else {
        imageCount += 1;
      }
    }
    return {
      totalFiles: entries.length,
      videoCount,
      imageCount,
      subtitleCount,
      totalBytes,
      videoBytes,
      maxVideoBytes: MAX_BYTES.video,
      maxImageBytes: MAX_BYTES.thumbnail,
      storageMode: R2_CONFIGURED ? 'r2-configured' : 'local-disk',
      r2Configured: R2_CONFIGURED,
      rtmpConfigured: RTMP_CONFIGURED,
      adsenseConfigured: ADSENSE_CONFIGURED,
      bulksmsConfigured: BULKSMSBD_CONFIGURED,
    };
  };

  app.get('/api/storage/stats', (_req, res) => {
    res.json(buildStorageStats());
  });

  // Check current authenticated user's verified mobile number status
  app.get('/api/auth/phone-status', rateLimit(60), async (req, res) => {
    let user: VerifiedUser;
    try {
      user = await verifyFirebaseIdToken(req.headers.authorization);
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Unauthorized' });
      return;
    }
    const rec = verifiedPhones[user.uid];
    res.json({
      phoneVerified: Boolean(rec),
      maskedPhone: rec?.maskedPhone || null,
    });
  });

  // Send 6-digit OTP via BulkSMSBD (never exposes OTP in response)
  app.post('/api/auth/otp/send', rateLimit(15), async (req, res) => {
    const body = (req.body || {}) as { phone?: string; purpose?: string };
    const purpose = body.purpose === 'super_admin_login' ? 'super_admin_login' : 'verify';
    const normalizedPhone = normalizeBdPhone(String(body.phone || ''));
    if (!normalizedPhone) {
      res.status(400).json({ error: 'Please enter a valid Bangladesh mobile number (01XXXXXXXXX).' });
      return;
    }

    let uid: string | undefined;
    if (purpose === 'super_admin_login') {
      if (normalizedPhone !== SUPER_ADMIN_PHONE) {
        res.status(403).json({ error: 'This mobile number is not authorized for Super Admin access.' });
        return;
      }
    } else {
      try {
        const user = await verifyFirebaseIdToken(req.headers.authorization);
        uid = user.uid;
      } catch (err) {
        res.status(401).json({ error: err instanceof Error ? err.message : 'Please sign in first.' });
        return;
      }
    }

    const now = Date.now();
    const key = purpose === 'super_admin_login' ? 'super_admin' : `verify:${uid}:${normalizedPhone}`;
    const existing = otpStore.get(key);
    if (existing && now - existing.lastSentAt < 60_000) {
      const waitSec = Math.ceil((60_000 - (now - existing.lastSentAt)) / 1000);
      res.status(429).json({ error: `Please wait ${waitSec}s before requesting another OTP.` });
      return;
    }

    const recentSends = (otpSendHistory.get(normalizedPhone) || []).filter((t) => now - t < 15 * 60_000);
    if (recentSends.length >= 5) {
      res.status(429).json({ error: 'OTP limit reached for this number. Please try again in 15 minutes.' });
      return;
    }

    if (!BULKSMSBD_CONFIGURED) {
      res.status(503).json({
        error:
          'BulkSMSBD SMS gateway is not configured on the server. Add BULKSMSBD_API_KEY and BULKSMSBD_SENDER_ID in Settings -> Secrets.',
      });
      return;
    }

    const otpCode = String(crypto.randomInt(100000, 1000000));
    const message =
      purpose === 'super_admin_login'
        ? `Your ClipSave Super Admin OTP is ${otpCode}. Valid for 5 minutes. Do not share this code.`
        : `Your ClipSave verification OTP is ${otpCode}. Valid for 5 minutes.`;

    try {
      const smsRes = await sendBulkSmsBd(normalizedPhone, message);
      if (!smsRes.ok) {
        res.status(502).json({ error: smsRes.error || 'Failed to send SMS OTP.' });
        return;
      }
    } catch {
      res.status(502).json({ error: 'Could not reach BulkSMSBD SMS service.' });
      return;
    }

    otpStore.set(key, {
      key,
      otpHash: hashValue(`${key}:${otpCode}`),
      purpose,
      uid,
      phone: normalizedPhone,
      expiresAt: now + 5 * 60_000,
      attempts: 0,
      lastSentAt: now,
    });
    otpSendHistory.set(normalizedPhone, [...recentSends, now]);

    res.json({
      ok: true,
      maskedPhone: maskPhone(normalizedPhone),
      expiresInSec: 300,
    });
  });

  // Verify 6-digit OTP strictly (constant-time hash check, max 5 wrong guesses)
  app.post('/api/auth/otp/verify', rateLimit(25), async (req, res) => {
    const body = (req.body || {}) as { phone?: string; otp?: string; purpose?: string };
    const purpose = body.purpose === 'super_admin_login' ? 'super_admin_login' : 'verify';
    const normalizedPhone = normalizeBdPhone(String(body.phone || ''));
    const otp = String(body.otp || '').replace(/\s+/g, '');

    if (!normalizedPhone) {
      res.status(400).json({ error: 'Invalid mobile number.' });
      return;
    }
    if (!/^\d{6}$/.test(otp)) {
      res.status(400).json({ error: 'Please enter a valid 6-digit OTP code.' });
      return;
    }

    let uid: string | undefined;
    if (purpose === 'super_admin_login') {
      if (normalizedPhone !== SUPER_ADMIN_PHONE) {
        res.status(403).json({ error: 'This mobile number is not authorized for Super Admin access.' });
        return;
      }
    } else {
      try {
        const user = await verifyFirebaseIdToken(req.headers.authorization);
        uid = user.uid;
      } catch (err) {
        res.status(401).json({ error: err instanceof Error ? err.message : 'Please sign in first.' });
        return;
      }
    }

    const key = purpose === 'super_admin_login' ? 'super_admin' : `verify:${uid}:${normalizedPhone}`;
    const entry = otpStore.get(key);
    if (!entry) {
      res.status(401).json({ error: 'No active OTP found. Please request a new OTP.' });
      return;
    }
    if (Date.now() > entry.expiresAt) {
      otpStore.delete(key);
      res.status(401).json({ error: 'OTP has expired. Please request a new OTP.' });
      return;
    }
    if (entry.attempts >= 5) {
      otpStore.delete(key);
      res.status(429).json({ error: 'Too many wrong OTP attempts. Request a new OTP.' });
      return;
    }

    const candidateHash = hashValue(`${key}:${otp}`);
    if (!timingSafeHexEqual(entry.otpHash, candidateHash)) {
      entry.attempts += 1;
      if (entry.attempts >= 5) {
        otpStore.delete(key);
        res.status(401).json({ error: 'Wrong OTP. Maximum attempts reached; request a new OTP.' });
        return;
      }
      res.status(401).json({ error: `Invalid OTP code. ${5 - entry.attempts} attempts left.` });
      return;
    }

    // Consume OTP immediately so it cannot be replayed
    otpStore.delete(key);

    if (purpose === 'super_admin_login') {
      const { token, expiresAt } = createSuperAdminToken(normalizedPhone);
      res.json({
        ok: true,
        role: 'super_admin',
        token,
        maskedPhone: maskPhone(normalizedPhone),
        expiresAt,
      });
      return;
    }

    // Creator mobile verification
    const maskedPhone = maskPhone(normalizedPhone);
    verifiedPhones[uid!] = {
      uid: uid!,
      phoneHash: hashValue(`phone:${normalizedPhone}`),
      maskedPhone,
      verifiedAt: new Date().toISOString(),
    };
    saveVerifiedPhonesAtomic();

    res.json({
      ok: true,
      phoneVerified: true,
      maskedPhone,
    });
  });

  // Super Admin Overview (accepts Super Admin OTP Bearer token OR verified admin Firebase ID token)
  app.get('/api/admin/overview', rateLimit(60), async (req, res) => {
    const sa = verifySuperAdminToken(req.headers.authorization);
    if (!sa) {
      try {
        const fbUser = await verifyFirebaseIdToken(req.headers.authorization);
        if (!fbUser.isAdmin) {
          res.status(403).json({ error: 'Admin access required.' });
          return;
        }
      } catch {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
    }

    res.json({
      storage: buildStorageStats(),
      verifiedCreatorsCount: Object.keys(verifiedPhones).length,
      bulksmsConfigured: BULKSMSBD_CONFIGURED,
      r2Configured: R2_CONFIGURED,
      rtmpConfigured: RTMP_CONFIGURED,
      adsenseConfigured: ADSENSE_CONFIGURED,
      superAdminMaskedPhone: maskPhone(SUPER_ADMIN_PHONE),
    });
  });

  // Protected list of stored files for Super Admin moderation (works with Phone OTP session or Firebase Admin)
  app.get('/api/admin/files', rateLimit(60), async (req, res) => {
    const sa = verifySuperAdminToken(req.headers.authorization);
    if (!sa) {
      try {
        const fbUser = await verifyFirebaseIdToken(req.headers.authorization);
        if (!fbUser.isAdmin) {
          res.status(403).json({ error: 'Admin access required.' });
          return;
        }
      } catch {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
    }

    const files = Object.values(manifest)
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
      .slice(0, 200)
      .map((e) => ({
        fileId: e.fileId,
        kind: e.kind,
        ext: e.ext,
        mimeType: e.mimeType,
        sizeBytes: e.sizeBytes,
        originalName: e.originalName,
        ownerUid: e.ownerUid,
        createdAt: e.createdAt,
        url: `/api/media/${e.kind}/${e.fileId}`,
      }));
    res.json({ files });
  });

  app.post('/api/admin/logout', (req, res) => {
    const sa = verifySuperAdminToken(req.headers.authorization);
    if (sa) {
      revokedAdminTokenJtis.add(sa.jti);
    }
    res.json({ ok: true });
  });

  // Streaming binary upload endpoint (authenticated with Firebase ID Token)
  app.post('/api/storage/upload', rateLimit(60), async (req, res) => {
    let user: VerifiedUser;
    try {
      user = await verifyFirebaseIdToken(req.headers.authorization);
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Unauthorized' });
      return;
    }

    const kindParam = String(req.query.kind || '').trim() as MediaKind;
    if (!VALID_KINDS.has(kindParam)) {
      res.status(400).json({ error: 'Invalid upload kind.' });
      return;
    }

    // Enforce both email & mobile verification before publishing videos (admins exempt)
    if (kindParam === 'video' && !user.isAdmin) {
      if (!user.emailVerified) {
        res.status(403).json({ error: 'Please verify your email address before uploading videos.' });
        return;
      }
      if (!verifiedPhones[user.uid]) {
        res.status(403).json({ error: 'Please verify your mobile number via SMS OTP before uploading videos.' });
        return;
      }
    }

    const maxSize = MAX_BYTES[kindParam];
    const contentLength = Number(req.headers['content-length'] || 0);
    if (contentLength > maxSize) {
      res.status(413).json({
        error: `File exceeds ${Math.round(maxSize / (1024 * 1024))} MB limit.`,
      });
      return;
    }

    const rawOriginalName = String(req.query.name || `${kindParam}_upload`).slice(0, 120);
    const fileId = crypto.randomUUID();
    const tmpPath = resolveConfinedPath(kindParam, `${fileId}.uploading`);
    if (!tmpPath) {
      res.status(400).json({ error: 'Invalid upload path.' });
      return;
    }

    const writeStream = fs.createWriteStream(tmpPath);
    let receivedBytes = 0;
    let firstChunk: Buffer | null = null;
    let detected: { ext: string; mimeType: string } | null = null;
    let aborted = false;

    const cleanupTmp = () => {
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {
        // ignore
      }
    };

    const fail = (status: number, message: string) => {
      if (aborted) return;
      aborted = true;
      writeStream.destroy();
      cleanupTmp();
      if (!res.headersSent) {
        res.status(status).json({ error: message });
      }
    };

    req.on('data', (chunk: Buffer) => {
      if (aborted) return;
      receivedBytes += chunk.length;
      if (receivedBytes > maxSize) {
        fail(413, `File exceeds ${Math.round(maxSize / (1024 * 1024))} MB limit.`);
        req.destroy();
        return;
      }

      if (!detected) {
        firstChunk = firstChunk ? Buffer.concat([firstChunk, chunk]) : Buffer.from(chunk);
        const minCheckLen = kindParam === 'subtitle' ? 16 : 16;
        if (firstChunk.length >= minCheckLen) {
          detected = detectFileType(kindParam, firstChunk);
          if (!detected) {
            fail(
              415,
              kindParam === 'video'
                ? 'Unsupported video format. Upload MP4, WebM, MOV, or OGG.'
                : kindParam === 'subtitle'
                  ? 'Unsupported subtitle format. Upload a valid .vtt or .srt file.'
                  : 'Unsupported image format. Upload JPG, PNG, or WebP.'
            );
            req.destroy();
            return;
          }
        }
      }

      if (!writeStream.write(chunk)) {
        req.pause();
        writeStream.once('drain', () => req.resume());
      }
    });

    req.on('aborted', () => fail(499, 'Upload cancelled.'));
    req.on('error', () => fail(500, 'Upload stream failed.'));
    writeStream.on('error', () => fail(500, 'Storage write failed.'));

    req.on('end', () => {
      if (aborted) return;
      if (!detected && firstChunk) {
        detected = detectFileType(kindParam, firstChunk);
      }
      if (receivedBytes === 0 || !detected) {
        fail(400, 'Empty or unsupported file uploaded.');
        return;
      }

      const finalDetected = detected;
      writeStream.end(() => {
        if (aborted) return;
        const finalPath = resolveConfinedPath(kindParam, `${fileId}.${finalDetected.ext}`);
        if (!finalPath) {
          cleanupTmp();
          res.status(500).json({ error: 'Storage path error.' });
          return;
        }
        try {
          if (kindParam === 'subtitle') {
            const rawText = fs.readFileSync(tmpPath, 'utf8');
            const vttText = convertSrtToVtt(rawText);
            fs.writeFileSync(finalPath, vttText, 'utf8');
            cleanupTmp();
          } else {
            fs.renameSync(tmpPath, finalPath);
          }

          const sizeBytes = fs.statSync(finalPath).size;
          const entry: ManifestEntry = {
            fileId,
            kind: kindParam,
            ext: finalDetected.ext,
            mimeType: finalDetected.mimeType,
            sizeBytes,
            originalName: rawOriginalName,
            ownerUid: user.uid,
            createdAt: new Date().toISOString(),
          };
          manifest[fileId] = entry;
          saveManifestAtomic();

          res.status(201).json({
            fileId,
            kind: kindParam,
            url: `/api/media/${kindParam}/${fileId}`,
            mimeType: entry.mimeType,
            sizeBytes: entry.sizeBytes,
            ext: entry.ext,
          });
        } catch {
          cleanupTmp();
          res.status(500).json({ error: 'Could not finalize uploaded file.' });
        }
      });
    });
  });

  // Stream video/image/subtitle with full HTTP 206 Range support & optional attachment download
  app.get('/api/media/:kind/:fileId', (req, res) => {
    const kind = String(req.params.kind || '') as MediaKind;
    const fileId = String(req.params.fileId || '');

    if (!VALID_KINDS.has(kind) || !isSafeFileId(fileId)) {
      res.status(400).json({ error: 'Invalid media identifier.' });
      return;
    }

    const entry = manifest[fileId];
    if (!entry || entry.kind !== kind) {
      res.status(404).json({ error: 'Media file not found.' });
      return;
    }

    const filePath = resolveConfinedPath(kind, `${entry.fileId}.${entry.ext}`);
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Stored file missing.' });
      return;
    }

    const stat = fs.statSync(filePath);
    const total = stat.size;
    const wantsDownload = req.query.download === '1';

    res.setHeader('Content-Type', entry.mimeType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');

    if (wantsDownload) {
      const requestedName = String(req.query.filename || entry.originalName || fileId);
      const safeName = sanitizeDownloadFilename(requestedName, entry.ext);
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    }

    const range = req.headers.range;
    if (range && kind === 'video' && !wantsDownload) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (!match) {
        res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
        return;
      }
      const start = match[1] ? Number(match[1]) : 0;
      const end = match[2]
        ? Math.min(total - 1, Number(match[2]))
        : Math.min(total - 1, start + 4 * 1024 * 1024 - 1);
      if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= total) {
        res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
        return;
      }
      const chunkSize = end - start + 1;
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
      res.setHeader('Content-Length', String(chunkSize));
      fs.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }

    res.setHeader('Content-Length', String(total));
    fs.createReadStream(filePath).pipe(res);
  });

  // Delete an uploaded file (strictly owner, Firebase admin, or Super Admin OTP session)
  app.delete('/api/storage/:kind/:fileId', rateLimit(40), async (req, res) => {
    const sa = verifySuperAdminToken(req.headers.authorization);
    let user: VerifiedUser | null = null;
    if (!sa) {
      try {
        user = await verifyFirebaseIdToken(req.headers.authorization);
      } catch (err) {
        res.status(401).json({ error: err instanceof Error ? err.message : 'Unauthorized' });
        return;
      }
    }

    const kind = String(req.params.kind || '') as MediaKind;
    const fileId = String(req.params.fileId || '');
    if (!VALID_KINDS.has(kind) || !isSafeFileId(fileId)) {
      res.status(400).json({ error: 'Invalid media identifier.' });
      return;
    }

    const entry = manifest[fileId];
    if (!entry || entry.kind !== kind) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }

    const allowed = Boolean(sa) || Boolean(user && (entry.ownerUid === user.uid || user.isAdmin));
    if (!allowed) {
      res.status(403).json({ error: 'You do not have permission to delete this file.' });
      return;
    }

    const filePath = resolveConfinedPath(kind, `${entry.fileId}.${entry.ext}`);
    try {
      if (filePath && fs.existsSync(filePath)) fs.unlinkSync(filePath);
      delete manifest[fileId];
      saveManifestAtomic();
      res.json({ deleted: true, fileId });
    } catch {
      res.status(500).json({ error: 'Failed to delete stored file.' });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false, watch: null },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir, { index: false }));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ClipSave server listening on http://localhost:${PORT} (storage: ${UPLOAD_ROOT})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
