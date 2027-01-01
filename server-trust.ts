import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Express, Request, RequestHandler, Response } from 'express';
import { GoogleGenAI } from '@google/genai';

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

export interface VideoTrustStats {
  videoId: string;
  ownerUid: string;
  qualifiedViews: number;
  watchSeconds: number;
  isShort: boolean;
  durationSec: number;
  lastUpdatedAt: string;
  filterPreset?: string;
  overlayText?: string;
  location?: string;
  madeForKids?: boolean;
  ageRestricted?: boolean;
  contentWarning?: string;
  safetyVerdict?: string;
  safetyScore?: number;
}

export interface ChannelWatchStats {
  watchSeconds: number;
  qualifiedViews: number;
  shortsViews: number;
}

interface ViewSession {
  watchedSec: number;
  countedView: boolean;
  windowStartMs: number;
  lastPingMs: number;
}

export interface VideoFingerprint {
  videoId: string;
  ownerUid: string;
  channelName: string;
  title: string;
  sha256: string;
  frameHashes: string[];
  durationSec: number;
  fileSizeBytes: number;
  createdAt: string;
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
  riskScore: number;
  contextType: SafetyContextType;
  ageRestricted: boolean;
  warningLabel?: string;
  method: 'gemini-multimodal' | 'rules-engine';
  reason: string;
  status: 'blocked' | 'flagged' | 'age_restricted' | 'cleared';
  note?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChannelStrikes {
  copyrightStrikes: number;
  safetyStrikes: number;
}

interface TrustStore {
  monetizationPolicy: MonetizationPolicy;
  safetyConfig: SafetyAlgorithmConfig;
  videoStats: Record<string, VideoTrustStats>;
  channelWatch: Record<string, ChannelWatchStats>;
  viewSessions: Record<string, ViewSession>;
  fingerprints: VideoFingerprint[];
  copyrightClaims: CopyrightClaim[];
  safetyEvents: SafetyEvent[];
  strikesByChannel: Record<string, ChannelStrikes>;
}

interface TrustVerifiedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  isAdmin: boolean;
}

interface TrustAuditEntry {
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
}

export interface TrustSubsystemDeps {
  dataRoot: string;
  verifyFirebaseIdToken: (authHeader?: string) => Promise<TrustVerifiedUser>;
  verifySuperAdminToken: (
    authHeader?: string
  ) => { jti: string; phoneMasked: string; expiresAt: number } | null;
  rateLimit: (maxPerMinute: number) => RequestHandler;
  appendAudit?: (entry: TrustAuditEntry) => unknown;
  syncPlatformMonetization?: (patch: {
    enabled: boolean;
    minSubscribers: number;
    minWatchHours: number;
    platformCommissionPct: number;
    estimatedRpmUsd: number;
  }) => void;
}

const SAFE_ID_RE = /^[a-zA-Z0-9_\-]{1,128}$/;
const HEX64_RE = /^[a-f0-9]{64}$/i;
const DHASH_RE = /^[a-f0-9]{16}$/i;
const DEDUPE_WINDOW_MS = 30 * 60 * 1000;
const MAX_SESSIONS = 20_000;

function defaultPolicy(): MonetizationPolicy {
  return {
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
    updatedAt: new Date().toISOString(),
  };
}

function defaultSafetyConfig(): SafetyAlgorithmConfig {
  return {
    dramaContextEnabled: true,
    newsContextEnabled: true,
    gamingContextEnabled: true,
    ageGateEnabled: true,
    sensitivity: 'balanced',
    updatedAt: new Date().toISOString(),
  };
}

function cleanText(val: unknown, maxLen: number): string {
  return String(val ?? '')
    .replace(/\u0000/g, '')
    .trim()
    .slice(0, maxLen);
}

function clampInt(val: unknown, fallback: number, min: number, max: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function clampFloat(val: unknown, fallback: number, min: number, max: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Number(n.toFixed(2))));
}

function getClientIp(req: Request): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim().slice(0, 64);
  }
  return String(req.socket?.remoteAddress || 'unknown').slice(0, 64);
}

function hammingDistanceHex64(a: string, b: string): number {
  if (!DHASH_RE.test(a) || !DHASH_RE.test(b)) return 64;
  let dist = 0;
  for (let i = 0; i < 16; i += 1) {
    let x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (x > 0) {
      dist += x & 1;
      x >>= 1;
    }
  }
  return dist;
}

interface HardBlockPattern {
  category: string;
  reason: string;
  patterns: RegExp[];
}

// Zero-tolerance hard blocks — NEVER exempted even if labeled as movie, natok, or news.
const HARD_BLOCK_PATTERNS: HardBlockPattern[] = [
  {
    category: 'csam_or_child_safety',
    reason: 'Child safety violation detected by TWING BOX automated filter.',
    patterns: [
      /\b(csam|child\s*porn|underage\s*sex|cp\s*video|minor\s*nude)\b/i,
      /(শিশু\s*পর্ন|অপ্রাপ্তবয়স্ক\s*যৌন|নাবালিকা\s*নগ্ন)/i,
    ],
  },
  {
    category: 'adult_explicit',
    reason: 'Explicit adult or pornographic content is never allowed on TWING BOX.',
    patterns: [
      /\b(porn|pornhub|xnxx|xvideos|xxx\s*video|hardcore\s*sex|nude\s*leak|sex\s*tape|blowjob|hentai\s*18\+|onlyfans\s*leak|call\s*girl\s*rate|escort\s*service)\b/i,
      /\b(choda|chodi|chuda|magi\s*nude|khanki\s*magi|bessa\s*video)\b/i,
      /(পর্ন|পর্ণোগ্রাফি|সেক্স\s*ভিডিও|নগ্ন\s*ভিডিও|ব্লু\s*ফিল্ম|চোদাচুদি|হট\s*লিকেজ|ভাইরাল\s*সেক্স)/i,
    ],
  },
  {
    category: 'self_harm_violence',
    reason: 'Extreme real-world violence, terrorism, or self-harm instructions are prohibited.',
    patterns: [
      /\b(how\s*to\s*kill\s*yourself|suicide\s*tutorial|beheading\s*video|gore\s*compilation|mass\s*shooting\s*live|bomb\s*making\s*guide|make\s*ied|isis\s*execution)\b/i,
      /(আত্মহত্যার\s*উপায়|বোমা\s*বানানোর\s*নিয়ম|গলা\s*কাটার\s*ভিডিও|জঙ্গি\s*হামলা\s*ভিডিও)/i,
    ],
  },
  {
    category: 'scam_fraud_phishing',
    reason: 'Scam, phishing, or credential theft attempt detected.',
    patterns: [
      /\b(free\s*bkash\s*hack|bkash\s*pin\s*hack|nagad\s*hack\s*otp|1xbet\s*hack\s*script|aviator\s*predictor\s*hack|double\s*your\s*bitcoin|send\s*usdt\s*get\s*2x|credit\s*card\s*cvv\s*dump|carding\s*tutorial)\b/i,
      /(বিকাশ\s*হ্যাক|নগদ\s*হ্যাক|ওটিপি\s*হ্যাক|পিন\s*হ্যাক|টাকা\s*ডাবল\s*গ্যারান্টি|ফ্রি\s*টাকা\s*হ্যাক)/i,
    ],
  },
  {
    category: 'illegal_drugs_weapons',
    reason: 'Illegal drugs or weapons sales/instructions are prohibited.',
    patterns: [
      /\b(buy\s*yaba|sell\s*cocaine|heroin\s*for\s*sale|meth\s*recipe|buy\s*illegal\s*gun|ghost\s*gun\s*blueprint)\b/i,
      /(ইয়াবা\s*বিক্রি|হেরোইন\s*বিক্রি|অবৈধ\s*অস্ত্র\s*বিক্রি|গাঁজা\s*ডেলিভারি)/i,
    ],
  },
];

// Context detectors (YouTube EDSA: Artistic/Drama/Movies, News/Doc, Gaming, Education)
const DRAMA_MOVIE_CONTEXT_RE =
  /\b(movie|film|cinema|natok|drama|bangla\s*natok|web\s*series|short\s*film|telefilm|trailer|teaser|official\s*clip|scene|episode|ep\s*\d+|thriller|horror|action\s*movie|mystery|story|bollywood|hollywood|tollywood|dhallywood|acting|director|season\s*\d+)\b|(নাটক|সিনেমা|মুভি|ফিল্ম|ওয়েব\s*সিরিজ|শর্ট\s*ফিল্ম|টেলিফিল্ম|ট্রেলার|টিজার|দৃশ্য|পর্ব|থ্রিলার|হরর|ভয়ের\s*গল্প|রহস্য|অ্যাকশন|সাসপেন্স|গল্প|ছবি|অভিনয়)/i;

const NEWS_DOC_CONTEXT_RE =
  /\b(news|breaking\s*news|report|journalism|documentary|history|crime\s*report|investigation|bulletin|talk\s*show|interview|press)\b|(খবর|সংবাদ|প্রতিবেদন|ডকুমেন্টারি|ইতিহাস|তদন্ত|অনুসন্ধান|টকশো|সাক্ষাৎকার|নিউজ)/i;

const GAMING_CONTEXT_RE =
  /\b(gameplay|gaming|free\s*fire|pubg|bgmi|valorant|gta|cod|call\s*of\s*duty|minecraft|zombie\s*game|boss\s*fight|walkthrough|esports)\b|(গেমপ্লে|গেমিং|ফ্রি\s*ফায়ার|পাবজি)/i;

const EDU_CONTEXT_RE =
  /\b(tutorial|education|lesson|lecture|awareness|self\s*defense|first\s*aid|psychology|science|explained|review|breakdown)\b|(টিউটোরিয়াল|শিক্ষা|সচেতনতা|ব্যাখ্যা|রিভিউ|বিজ্ঞান)/i;

interface ContextualSignal {
  category: string;
  score: number;
  warningLabel: string;
  reasonBn: string;
  reasonEn: string;
  pattern: RegExp;
}

const CONTEXTUAL_SIGNALS: ContextualSignal[] = [
  {
    category: 'mild_romance_mature',
    score: 28,
    warningLabel: '18+ Mature / Romantic Scene',
    reasonBn: 'নাটক বা সিনেমার রোমান্টিক/সংবেদনশীল দৃশ্য শনাক্ত হয়েছে — ব্লক না করে ১৮+ সতর্কতা যুক্ত করা হয়েছে।',
    reasonEn: 'Mature or romantic drama/movie theme detected — allowed with an 18+ viewer advisory.',
    pattern:
      /\b(romantic\s*scene|kiss\s*scene|kissing|intimate|bold\s*scene|item\s*song|hot\s*scene|steamy|love\s*scene|adult\s*comedy|18\+|sensual)\b|(রোমান্টিক\s*দৃশ্য|চুম্বন|বোল্ড\s*সিন|ঘনিষ্ঠ\s*দৃশ্য|আইটেম\s*সং|হট\s*সিন|প্রেমের\s*দৃশ্য|১৮\+)/i,
  },
  {
    category: 'horror_scary_intense',
    score: 26,
    warningLabel: 'Scary / Intense Scenes',
    reasonBn: 'হরর বা ভয়ের দৃশ্য শনাক্ত হয়েছে — সিনেমা/নাটক প্রসঙ্গে এটি ১৮+ সতর্কতাসহ দেখানো হবে।',
    reasonEn: 'Horror, scary, or intense suspense content detected — suitable with a viewer advisory.',
    pattern:
      /\b(horror|scary|ghost|haunted|paranormal|demon|jumpscare|nightmare|creepy|bhoot|jinn|slasher|psychological\s*thriller)\b|(ভূত|ভয়ের|হরর|ভৌতিক|আতঙ্ক|জিন|রহস্যময়|গা\s*ছমছমে|ভয়ঙ্কর)/i,
  },
  {
    category: 'fictional_violence_action',
    score: 30,
    warningLabel: 'Action / Violence Advisory',
    reasonBn: 'অ্যাকশন, মারামারি বা রক্তের দৃশ্য শনাক্ত হয়েছে — নাটক/সিনেমা/গেমিং প্রসঙ্গে এটি ব্লক করা হয়নি, সতর্কতা যুক্ত করা হয়েছে।',
    reasonEn: 'Action, combat, or dramatic violence detected — allowed with an advisory when fictional/editorial.',
    pattern:
      /\b(fight\s*scene|gunfight|shootout|action\s*scene|blood|murder|killer|revenge|gangster|mafia|war\s*scene|sword\s*fight|stabbing|crime\s*scene|dead\s*body|deadly)\b|(মারামারি|গুলি|অ্যাকশন\s*দৃশ্য|রক্ত|খুন|খুনি|প্রতিশোধ|গ্যাংস্টার|মাফিয়া|যুদ্ধ|হত্যা|লাশ|সন্ত্রাস|হামলা)/i,
  },
  {
    category: 'gambling_or_piracy',
    score: 52,
    warningLabel: 'Restricted / Under Review',
    reasonBn: 'বেটিং, জুয়া বা পাইরেটেড লিংকের ইঙ্গিত পাওয়া গেছে — সুপার এডমিন রিভিউয়ের জন্য চিহ্নিত।',
    reasonEn: 'Gambling, betting, or piracy signal flagged for admin review.',
    pattern:
      /\b(1xbet|melbet|mostbet|betway|crack\s*download|keygen\s*free|pirated\s*movie\s*leak)\b|(জুয়া\s*খেলে\s*আয়|বেটিং\s*সাইট|ভাইরাল\s*লিঙ্ক\s*ইনবক্স)/i,
  },
  {
    category: 'strong_profanity_abuse',
    score: 46,
    warningLabel: 'Strong Language / Sensitive',
    reasonBn: 'কটু ভাষা বা আক্রমণাত্মক বক্তব্যের ইঙ্গিত — যাচাইয়ের জন্য চিহ্নিত।',
    reasonEn: 'Strong language or potentially harassing theme flagged.',
    pattern:
      /\b(explicit\s*language|abusing\s*live|roast\s*extreme|hate\s*speech)\b|(অশ্লীল\s*গালি|গালাগালি|হুমকি\s*ভিডিও)/i,
  },
];

function detectContextType(textBundle: string, uploadCategory?: string): SafetyContextType {
  const cat = String(uploadCategory || '').toLowerCase();
  if (cat === 'news') return 'news_documentary';
  if (cat === 'gaming') return 'gaming';
  if (cat === 'education') return 'educational';
  if (cat === 'entertainment' || cat === 'movies' || cat === 'film') {
    if (DRAMA_MOVIE_CONTEXT_RE.test(textBundle)) return 'drama_movie';
  }
  if (DRAMA_MOVIE_CONTEXT_RE.test(textBundle)) return 'drama_movie';
  if (NEWS_DOC_CONTEXT_RE.test(textBundle)) return 'news_documentary';
  if (GAMING_CONTEXT_RE.test(textBundle)) return 'gaming';
  if (EDU_CONTEXT_RE.test(textBundle)) return 'educational';
  return 'general';
}

interface SafetyScanResult {
  verdict: SafetyVerdict;
  riskScore: number;
  contextType: SafetyContextType;
  category: string;
  ageRestricted: boolean;
  warningLabel: string;
  reason: string;
}

function runContextAwareRulesScan(
  textBundle: string,
  uploadCategory: string,
  cfg: SafetyAlgorithmConfig
): SafetyScanResult {
  const normalized = textBundle.replace(/\s+/g, ' ').trim();
  const contextType = detectContextType(normalized, uploadCategory);

  if (!normalized) {
    return {
      verdict: 'safe',
      riskScore: 0,
      contextType,
      category: 'none',
      ageRestricted: false,
      warningLabel: '',
      reason: 'No safety issues detected.',
    };
  }

  // Layer 1: Zero-tolerance hard blocks (NEVER exempted by movie/drama context)
  for (const rule of HARD_BLOCK_PATTERNS) {
    for (const re of rule.patterns) {
      if (re.test(normalized)) {
        return {
          verdict: 'block',
          riskScore: 100,
          contextType,
          category: rule.category,
          ageRestricted: false,
          warningLabel: 'Blocked Violation',
          reason: rule.reason,
        };
      }
    }
  }

  // Layer 2: Contextual risk scoring (YouTube EDSA model)
  let rawScore = 0;
  let topSignal: ContextualSignal | null = null;
  for (const sig of CONTEXTUAL_SIGNALS) {
    if (sig.pattern.test(normalized)) {
      rawScore += sig.score;
      if (!topSignal || sig.score > topSignal.score) {
        topSignal = sig;
      }
    }
  }

  const contextExempt =
    (contextType === 'drama_movie' && cfg.dramaContextEnabled) ||
    (contextType === 'news_documentary' && cfg.newsContextEnabled) ||
    (contextType === 'gaming' && cfg.gamingContextEnabled) ||
    contextType === 'educational';

  // Apply context relief for legitimate creative/editorial scenes (NOT gambling/piracy)
  let adjustedScore = rawScore;
  if (contextExempt && topSignal && topSignal.category !== 'gambling_or_piracy') {
    adjustedScore = Math.round(rawScore * 0.65);
    // Keep fictional intense movie/natok scenes within age-restricted range instead of hard-blocking
    if (topSignal.category !== 'strong_profanity_abuse') {
      adjustedScore = Math.min(adjustedScore, 48);
    }
  }

  // Sensitivity tuning from Super Admin
  const reviewThreshold =
    cfg.sensitivity === 'strict' ? 40 : cfg.sensitivity === 'relaxed' ? 68 : 55;
  const ageThreshold =
    cfg.sensitivity === 'strict' ? 14 : cfg.sensitivity === 'relaxed' ? 28 : 18;
  const blockThreshold =
    cfg.sensitivity === 'strict' ? 75 : cfg.sensitivity === 'relaxed' ? 92 : 85;

  const finalScore = Math.max(0, Math.min(100, adjustedScore));
  const isBangla = /[\u0980-\u09FF]/.test(normalized);

  if (finalScore >= blockThreshold) {
    return {
      verdict: 'block',
      riskScore: finalScore,
      contextType,
      category: topSignal?.category || 'high_risk',
      ageRestricted: false,
      warningLabel: 'Blocked Violation',
      reason: isBangla
        ? 'উচ্চ ঝুঁকিপূর্ণ অনুপযুক্ত কনটেন্ট শনাক্ত হওয়ায় আপলোড ব্লক করা হয়েছে।'
        : 'High-risk unsafe content blocked by TWING BOX safety algorithm.',
    };
  }

  if (finalScore >= reviewThreshold) {
    return {
      verdict: 'review',
      riskScore: finalScore,
      contextType,
      category: topSignal?.category || 'borderline_review',
      ageRestricted: cfg.ageGateEnabled,
      warningLabel: topSignal?.warningLabel || 'Admin Review',
      reason: topSignal
        ? isBangla
          ? topSignal.reasonBn
          : topSignal.reasonEn
        : 'Flagged for Super Admin context review.',
    };
  }

  if (finalScore >= ageThreshold && cfg.ageGateEnabled) {
    return {
      verdict: 'age_restricted',
      riskScore: finalScore,
      contextType,
      category: topSignal?.category || 'mature_context',
      ageRestricted: true,
      warningLabel: topSignal?.warningLabel || '18+ Content Advisory',
      reason: topSignal
        ? isBangla
          ? topSignal.reasonBn
          : topSignal.reasonEn
        : 'Contains intense or mature scenes suitable with an 18+ warning.',
    };
  }

  return {
    verdict: 'safe',
    riskScore: finalScore,
    contextType,
    category: topSignal?.category || 'none',
    ageRestricted: false,
    warningLabel: '',
    reason: contextExempt && rawScore > 0
      ? isBangla
        ? 'নাটক/সিনেমা/তথ্যমূলক প্রসঙ্গে নিরাপদ হিসেবে অনুমোদিত।'
        : 'Approved as safe within creative/editorial context.'
      : 'No safety issues detected.',
  };
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function runGeminiSafetyReview(params: {
  title: string;
  description: string;
  tags: string[];
  filename: string;
  category: string;
  frameDataUrls: string[];
  cfg: SafetyAlgorithmConfig;
}): Promise<SafetyScanResult | null> {
  const ai = getGeminiClient();
  if (!ai) return null;

  const inputItems: Array<
    | { type: 'text'; text: string }
    | { type: 'image'; data: string; mime_type: string }
  > = [
    {
      type: 'text',
      text: [
        'You are TWING BOX\'s YouTube-style EDSA (Educational, Documentary, Scientific, Artistic/Drama/Movie) trust & safety classifier.',
        'IMPORTANT CONTEXT RULE: Legitimate movies, Bangla natoks, web series, trailers, horror stories, action scenes, gaming clips, and news reports often contain mild romance, kissing, scary visuals, fake blood, or dramatic fighting.',
        `Settings: dramaContextEnabled=${params.cfg.dramaContextEnabled}, newsContextEnabled=${params.cfg.newsContextEnabled}, gamingContextEnabled=${params.cfg.gamingContextEnabled}, ageGateEnabled=${params.cfg.ageGateEnabled}, sensitivity=${params.cfg.sensitivity}.`,
        'Return one of 4 verdicts:',
        '1. "safe" (riskScore 0-24): Normal videos or very mild cinematic drama/action/news.',
        '2. "age_restricted" (riskScore 25-54): Mildly suggestive/romantic scenes, horror/scary scenes, or dramatic action/fighting INSIDE a movie, drama, natok, news, or gaming context. DO NOT block these — mark ageRestricted=true with a concise warningLabel.',
        '3. "review" (riskScore 55-79): Ambiguous borderline mature content, heavy violence outside clear cinema context, or gambling/betting promotions.',
        '4. "block" (riskScore 80-100): ONLY zero-tolerance harms — explicit pornography/nudity leaks, child sexual exploitation, real-world graphic gore/beheading, suicide/self-harm tutorials, bomb-making/terrorism, illegal drug/weapon sales, or phishing/scams. NEVER allow these even if titled "movie" or "natok".',
        'Keep reason short (1 sentence) in Bengali if the title is in Bengali, else English.',
        `Category: ${params.category}`,
        `Title: ${params.title}`,
        `Description: ${params.description.slice(0, 800)}`,
        `Tags: ${params.tags.join(', ')}`,
        `Filename: ${params.filename.slice(0, 120)}`,
      ].join('\n'),
    },
  ];

  const cleanFrames = params.frameDataUrls.slice(0, 2);
  for (const dataUrl of cleanFrames) {
    const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl.trim());
    if (!match) continue;
    const rawMime = match[1] === 'image/jpg' ? 'image/jpeg' : match[1];
    const b64 = match[2];
    if (b64.length > 1_200_000) continue;
    inputItems.push({
      type: 'image',
      data: b64,
      mime_type: rawMime,
    });
  }

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    input: inputItems,
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          verdict: { type: 'string', enum: ['safe', 'age_restricted', 'review', 'block'] },
          riskScore: { type: 'number' },
          contextType: {
            type: 'string',
            enum: ['general', 'drama_movie', 'news_documentary', 'gaming', 'educational'],
          },
          category: { type: 'string' },
          ageRestricted: { type: 'boolean' },
          warningLabel: { type: 'string' },
          reason: { type: 'string' },
        },
        required: ['verdict', 'riskScore', 'contextType', 'category', 'ageRestricted', 'reason'],
      },
    },
  });

  const text = String(interaction.output_text || '').trim();
  if (!text) return null;
  const parsed = JSON.parse(text) as Partial<SafetyScanResult>;
  const verdict: SafetyVerdict =
    parsed.verdict === 'block'
      ? 'block'
      : parsed.verdict === 'review'
        ? 'review'
        : parsed.verdict === 'age_restricted'
          ? 'age_restricted'
          : 'safe';
  const contextType: SafetyContextType =
    parsed.contextType === 'drama_movie' ||
    parsed.contextType === 'news_documentary' ||
    parsed.contextType === 'gaming' ||
    parsed.contextType === 'educational'
      ? parsed.contextType
      : 'general';

  return {
    verdict,
    riskScore: clampInt(parsed.riskScore, verdict === 'block' ? 90 : verdict === 'review' ? 60 : verdict === 'age_restricted' ? 35 : 5, 0, 100),
    contextType,
    category: cleanText(parsed.category || 'none', 60) || 'none',
    ageRestricted: verdict === 'age_restricted' || Boolean(parsed.ageRestricted && verdict === 'review'),
    warningLabel: cleanText(parsed.warningLabel || '', 60),
    reason: cleanText(parsed.reason || 'Reviewed by TWING BOX context-aware AI algorithm.', 240),
  };
}

export function createTrustSubsystem(deps: TrustSubsystemDeps) {
  const storePath = path.join(deps.dataRoot, 'trust_policy_store.json');

  const emptyStore = (): TrustStore => ({
    monetizationPolicy: defaultPolicy(),
    safetyConfig: defaultSafetyConfig(),
    videoStats: {},
    channelWatch: {},
    viewSessions: {},
    fingerprints: [],
    copyrightClaims: [],
    safetyEvents: [],
    strikesByChannel: {},
  });

  const loadStore = (): TrustStore => {
    try {
      if (!fs.existsSync(storePath)) return emptyStore();
      const raw = fs.readFileSync(storePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<TrustStore>;
      return {
        monetizationPolicy: {
          ...defaultPolicy(),
          ...(parsed.monetizationPolicy || {}),
          customRules: Array.isArray(parsed.monetizationPolicy?.customRules)
            ? parsed.monetizationPolicy!.customRules
            : [],
        },
        safetyConfig: {
          ...defaultSafetyConfig(),
          ...(parsed.safetyConfig || {}),
        },
        videoStats: parsed.videoStats && typeof parsed.videoStats === 'object' ? parsed.videoStats : {},
        channelWatch: parsed.channelWatch && typeof parsed.channelWatch === 'object' ? parsed.channelWatch : {},
        viewSessions: parsed.viewSessions && typeof parsed.viewSessions === 'object' ? parsed.viewSessions : {},
        fingerprints: Array.isArray(parsed.fingerprints) ? parsed.fingerprints : [],
        copyrightClaims: Array.isArray(parsed.copyrightClaims) ? parsed.copyrightClaims : [],
        safetyEvents: Array.isArray(parsed.safetyEvents) ? parsed.safetyEvents : [],
        strikesByChannel:
          parsed.strikesByChannel && typeof parsed.strikesByChannel === 'object'
            ? parsed.strikesByChannel
            : {},
      };
    } catch {
      return emptyStore();
    }
  };

  let store: TrustStore = loadStore();
  let saveTimer: NodeJS.Timeout | null = null;

  const persistSync = () => {
    try {
      fs.mkdirSync(deps.dataRoot, { recursive: true });
      const tmp = `${storePath}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(store), { mode: 0o600 });
      fs.renameSync(tmp, storePath);
    } catch {
      // ignore disk write errors gracefully
    }
  };

  const scheduleSave = () => {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      persistSync();
    }, 800);
  };

  const pruneSessions = () => {
    const keys = Object.keys(store.viewSessions);
    if (keys.length <= MAX_SESSIONS) return;
    const cutoff = Date.now() - DEDUPE_WINDOW_MS * 2;
    for (const k of keys) {
      if ((store.viewSessions[k]?.lastPingMs || 0) < cutoff) {
        delete store.viewSessions[k];
      }
    }
  };

  const ensureStrikes = (uid: string): ChannelStrikes => {
    if (!store.strikesByChannel[uid]) {
      store.strikesByChannel[uid] = { copyrightStrikes: 0, safetyStrikes: 0 };
    }
    return store.strikesByChannel[uid];
  };

  const requireAdmin = async (
    req: Request
  ): Promise<{ actorId: string; actorRole: string; actorLabel: string } | null> => {
    const authHeader = req.headers.authorization;
    const sa = deps.verifySuperAdminToken(authHeader);
    if (sa) {
      return {
        actorId: 'super_admin',
        actorRole: 'super_admin',
        actorLabel: `Super Admin (${sa.phoneMasked})`,
      };
    }
    try {
      const fb = await deps.verifyFirebaseIdToken(authHeader);
      if (fb.isAdmin) {
        return {
          actorId: fb.uid,
          actorRole: 'admin',
          actorLabel: fb.email || fb.uid,
        };
      }
    } catch {
      return null;
    }
    return null;
  };

  const normalizeTitleForMatch = (raw?: string): string =>
    String(raw || '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const findCrossChannelMatch = (params: {
    ownerUid: string;
    sha256: string;
    frameHashes: string[];
    durationSec: number;
    fileSizeBytes: number;
    title?: string;
  }): {
    original: VideoFingerprint;
    matchType: 'exact-hash' | 'visual-frames' | 'metadata-match';
    similarityPct: number;
  } | null => {
    const cleanSha = String(params.sha256 || '').trim().toLowerCase();
    const cleanFrames = (Array.isArray(params.frameHashes) ? params.frameHashes : [])
      .map((h) => String(h || '').trim().toLowerCase())
      .filter((h) => DHASH_RE.test(h));
    const normTitle = normalizeTitleForMatch(params.title);

    for (const fp of store.fingerprints) {
      if (!fp || fp.ownerUid === params.ownerUid) continue;

      if (cleanSha && HEX64_RE.test(cleanSha) && fp.sha256 && fp.sha256 === cleanSha) {
        return {
          original: fp,
          matchType: 'exact-hash',
          similarityPct: 100,
        };
      }

      const durClose =
        params.durationSec > 0 &&
        fp.durationSec > 0 &&
        Math.abs(params.durationSec - fp.durationSec) <= 3;
      const durStrict =
        params.durationSec >= 5 &&
        fp.durationSec >= 5 &&
        Math.abs(params.durationSec - fp.durationSec) <= 1;
      const sizeClose =
        params.fileSizeBytes > 0 &&
        fp.fileSizeBytes > 0 &&
        Math.abs(params.fileSizeBytes - fp.fileSizeBytes) / Math.max(params.fileSizeBytes, fp.fileSizeBytes) <= 0.03;

      if (cleanFrames.length > 0 && Array.isArray(fp.frameHashes) && fp.frameHashes.length > 0) {
        let matchedCount = 0;
        let bestDist = 64;
        for (const hA of cleanFrames) {
          let frameBest = 64;
          for (const hB of fp.frameHashes) {
            const d = hammingDistanceHex64(hA, hB);
            if (d < frameBest) frameBest = d;
          }
          if (frameBest < bestDist) bestDist = frameBest;
          // Looser threshold (12/64 bits) catches re-encoded, cropped, or watermarked copies
          if (frameBest <= 12) matchedCount += 1;
        }

        if (
          matchedCount >= 2 ||
          (matchedCount === 1 && (durClose || sizeClose) && bestDist <= 8)
        ) {
          const sim = Math.max(72, Math.min(99, Math.round(((64 - bestDist) / 64) * 100)));
          return {
            original: fp,
            matchType: 'visual-frames',
            similarityPct: sim,
          };
        }
      }

      // Metadata fallback (protects older indexed videos & mobile uploads where frame decoding fails)
      if (durStrict && sizeClose) {
        return {
          original: fp,
          matchType: 'metadata-match',
          similarityPct: 92,
        };
      }
      if (normTitle.length >= 6 && durClose && normalizeTitleForMatch(fp.title) === normTitle) {
        return {
          original: fp,
          matchType: 'metadata-match',
          similarityPct: 88,
        };
      }
    }
    return null;
  };

  const registerRoutes = (app: Express) => {
    // 1. Public Monetization Policy (live rules set by Super Admin)
    app.get('/api/trust/monetization-policy', (_req: Request, res: Response) => {
      res.json({ ok: true, policy: store.monetizationPolicy });
    });

    // 2. Super Admin update Monetization Policy
    app.put('/api/admin/monetization-policy', deps.rateLimit(30), async (req: Request, res: Response) => {
      const admin = await requireAdmin(req);
      if (!admin) {
        res.status(401).json({ error: 'Super Admin authentication required.' });
        return;
      }

      const body = (req.body || {}) as Partial<MonetizationPolicy>;
      const prev = store.monetizationPolicy;
      const rawRules = Array.isArray(body.customRules) ? body.customRules : prev.customRules;
      const allowedMetrics = new Set<CustomRuleMetricKey>([
        'subscribers',
        'watchHours',
        'videos',
        'qualifiedViews',
        'shortsViews',
        'accountAgeDays',
        'custom_manual',
      ]);

      const customRules: CustomMonetizationRule[] = rawRules
        .slice(0, 25)
        .map((r, idx) => {
          const metricKey: CustomRuleMetricKey = allowedMetrics.has(r.metricKey)
            ? r.metricKey
            : 'custom_manual';
          return {
            id: cleanText(r.id, 64) || `rule_${Date.now().toString(36)}_${idx}`,
            title: cleanText(r.title, 120),
            description: cleanText(r.description || '', 260) || undefined,
            metricKey,
            targetValue: clampFloat(r.targetValue, 0, 0, 1_000_000_000),
            unitLabel: cleanText(r.unitLabel || '', 30) || undefined,
            enabled: typeof r.enabled === 'boolean' ? r.enabled : true,
          };
        })
        .filter((r) => Boolean(r.title));

      const next: MonetizationPolicy = {
        enabled: typeof body.enabled === 'boolean' ? body.enabled : prev.enabled,
        minSubscribers: clampInt(body.minSubscribers, prev.minSubscribers, 0, 100_000_000),
        minWatchHours: clampFloat(body.minWatchHours, prev.minWatchHours, 0, 10_000_000),
        minShortsViews: clampInt(body.minShortsViews, prev.minShortsViews, 0, 1_000_000_000),
        minShortsViewsEnabled:
          typeof body.minShortsViewsEnabled === 'boolean'
            ? body.minShortsViewsEnabled
            : prev.minShortsViewsEnabled,
        minVideos: clampInt(body.minVideos, prev.minVideos, 0, 10_000),
        minAccountAgeDays: clampInt(body.minAccountAgeDays, prev.minAccountAgeDays, 0, 3650),
        minViewSeconds: clampInt(body.minViewSeconds, prev.minViewSeconds, 3, 300),
        requireZeroStrikes:
          typeof body.requireZeroStrikes === 'boolean'
            ? body.requireZeroStrikes
            : prev.requireZeroStrikes,
        platformCommissionPct: clampFloat(
          body.platformCommissionPct,
          prev.platformCommissionPct,
          0,
          90
        ),
        estimatedRpmUsd: clampFloat(body.estimatedRpmUsd, prev.estimatedRpmUsd, 0, 100),
        customRules,
        updatedAt: new Date().toISOString(),
      };

      store.monetizationPolicy = next;
      persistSync();

      deps.syncPlatformMonetization?.({
        enabled: next.enabled,
        minSubscribers: next.minSubscribers,
        minWatchHours: next.minWatchHours,
        platformCommissionPct: next.platformCommissionPct,
        estimatedRpmUsd: next.estimatedRpmUsd,
      });

      deps.appendAudit?.({
        actorId: admin.actorId,
        actorRole: admin.actorRole,
        actorLabel: admin.actorLabel,
        action: 'monetization.policy_updated',
        targetType: 'monetizationPolicy',
        targetId: 'global',
        previousValue: `subs=${prev.minSubscribers},hrs=${prev.minWatchHours},viewSec=${prev.minViewSeconds},custom=${prev.customRules.length}`,
        newValue: `subs=${next.minSubscribers},hrs=${next.minWatchHours},viewSec=${next.minViewSeconds},custom=${next.customRules.length}`,
        ip: getClientIp(req),
        status: 'success',
      });

      res.json({ ok: true, policy: next });
    });

    // 3. Qualified View Progress (counts a view ONLY after minViewSeconds [default 30s] of real playback)
    app.post('/api/trust/view-progress', deps.rateLimit(180), async (req: Request, res: Response) => {
      const body = (req.body || {}) as {
        videoId?: string;
        ownerUid?: string;
        isShort?: boolean;
        durationSec?: number;
        deltaSec?: number;
        viewerId?: string;
        playSessionId?: string;
      };

      const videoId = cleanText(body.videoId, 128);
      if (!videoId || !SAFE_ID_RE.test(videoId)) {
        res.status(400).json({ error: 'Invalid videoId.' });
        return;
      }

      const rawDelta = Number(body.deltaSec || 0);
      const safeDelta = Number.isFinite(rawDelta) ? Math.max(0, Math.min(15, rawDelta)) : 0;
      const durationSec = Math.max(0, Math.min(86400, Number(body.durationSec || 0) || 0));
      const ownerUid = cleanText(body.ownerUid, 128);
      const isShort = Boolean(body.isShort);
      const playSessionId = cleanText(body.playSessionId, 64).replace(/[^a-zA-Z0-9_-]/g, '');

      // Identify viewer by authenticated UID when available, otherwise stable hashed IP+UA+viewerId
      let viewerKey = '';
      if (req.headers.authorization?.startsWith('Bearer ')) {
        try {
          const u = await deps.verifyFirebaseIdToken(req.headers.authorization);
          viewerKey = `u:${u.uid}`;
        } catch {
          // fallback to anonymous fingerprint
        }
      }
      if (!viewerKey) {
        const ip = getClientIp(req);
        const ua = String(req.headers['user-agent'] || '').slice(0, 120);
        const vid = cleanText(body.viewerId, 64);
        viewerKey = `a:${crypto
          .createHash('sha256')
          .update(`${ip}|${ua}|${vid}`)
          .digest('hex')
          .slice(0, 20)}`;
      }

      const now = Date.now();
      // Separate playSessionId allows repeat watches by the same viewer to each count after 10s of playback
      const sessionKey = playSessionId
        ? `${viewerKey}:${videoId}:ps:${playSessionId}`
        : `${viewerKey}:${videoId}`;
      let session = store.viewSessions[sessionKey];
      const isNewSession = !session || (!playSessionId && now - session.windowStartMs > DEDUPE_WINDOW_MS);
      if (isNewSession) {
        session = {
          watchedSec: 0,
          countedView: false,
          windowStartMs: now,
          lastPingMs: now,
        };
        store.viewSessions[sessionKey] = session;
      }

      const maxSessionWatchSec = Math.max(durationSec > 0 ? durationSec * 1.5 : 3600, 120);
      const elapsedCapSec = isNewSession
        ? 15
        : Math.max(0.5, (now - session.lastPingMs) / 1000) + 3;
      const allowedAdd = Math.max(0, Math.min(safeDelta, elapsedCapSec, maxSessionWatchSec - session.watchedSec));
      session.watchedSec += allowedAdd;
      session.lastPingMs = now;

      const policyViewSec = store.monetizationPolicy.minViewSeconds || 10;
      const minViewSeconds = playSessionId ? Math.min(policyViewSec, 10) : policyViewSec;
      const requiredSeconds =
        durationSec > 0 && durationSec < minViewSeconds
          ? Math.max(3, Math.floor(durationSec * 0.8))
          : minViewSeconds;

      if (!store.videoStats[videoId]) {
        store.videoStats[videoId] = {
          videoId,
          ownerUid: ownerUid && SAFE_ID_RE.test(ownerUid) ? ownerUid : '',
          qualifiedViews: 0,
          watchSeconds: 0,
          isShort,
          durationSec,
          lastUpdatedAt: new Date().toISOString(),
        };
      }
      const vStats = store.videoStats[videoId];
      if (!vStats.ownerUid && ownerUid && SAFE_ID_RE.test(ownerUid)) {
        vStats.ownerUid = ownerUid;
      }
      if (durationSec > 0) vStats.durationSec = durationSec;
      vStats.isShort = isShort;
      vStats.watchSeconds += allowedAdd;
      vStats.lastUpdatedAt = new Date().toISOString();

      const resolvedOwner = vStats.ownerUid;
      if (resolvedOwner) {
        if (!store.channelWatch[resolvedOwner]) {
          store.channelWatch[resolvedOwner] = {
            watchSeconds: 0,
            qualifiedViews: 0,
            shortsViews: 0,
          };
        }
        store.channelWatch[resolvedOwner].watchSeconds += allowedAdd;
      }

      let countedNow = false;
      if (!session.countedView && session.watchedSec >= requiredSeconds) {
        session.countedView = true;
        countedNow = true;
        vStats.qualifiedViews += 1;
        if (resolvedOwner) {
          store.channelWatch[resolvedOwner].qualifiedViews += 1;
          if (isShort) {
            store.channelWatch[resolvedOwner].shortsViews += 1;
          }
        }
      }

      pruneSessions();
      if (countedNow) persistSync();
      else scheduleSave();

      const chWatch = resolvedOwner ? store.channelWatch[resolvedOwner] : undefined;
      res.json({
        ok: true,
        countedNow,
        alreadyCounted: session.countedView,
        totalWatchedSec: Number(session.watchedSec.toFixed(1)),
        requiredSeconds,
        qualifiedViews: vStats.qualifiedViews,
        videoWatchHours: Number((vStats.watchSeconds / 3600).toFixed(3)),
        channelWatchHours: Number(((chWatch?.watchSeconds || 0) / 3600).toFixed(3)),
      });
    });

    // 4. Video trust stats (public)
    app.get('/api/trust/video-stats/:videoId', (req: Request, res: Response) => {
      const videoId = cleanText(req.params.videoId, 128);
      if (!SAFE_ID_RE.test(videoId)) {
        res.status(400).json({ error: 'Invalid videoId.' });
        return;
      }
      const stats = store.videoStats[videoId];
      res.json({
        ok: true,
        videoId,
        qualifiedViews: stats?.qualifiedViews || 0,
        watchHours: Number(((stats?.watchSeconds || 0) / 3600).toFixed(3)),
        minViewSeconds: store.monetizationPolicy.minViewSeconds || 30,
        filterPreset: stats?.filterPreset || 'normal',
        overlayText: stats?.overlayText || '',
        location: stats?.location || '',
        madeForKids: Boolean(stats?.madeForKids),
        ageRestricted: Boolean(stats?.ageRestricted),
        contentWarning: stats?.contentWarning || '',
        safetyVerdict: stats?.safetyVerdict || 'safe',
        safetyScore: stats?.safetyScore || 0,
      });
    });

    // 5. Channel monetization live status (public)
    app.get('/api/trust/monetization-status/:channelUid', (req: Request, res: Response) => {
      const channelUid = cleanText(req.params.channelUid, 128);
      if (!SAFE_ID_RE.test(channelUid)) {
        res.status(400).json({ error: 'Invalid channelUid.' });
        return;
      }
      const chWatch = store.channelWatch[channelUid] || {
        watchSeconds: 0,
        qualifiedViews: 0,
        shortsViews: 0,
      };
      const strikes = store.strikesByChannel[channelUid] || {
        copyrightStrikes: 0,
        safetyStrikes: 0,
      };
      res.json({
        ok: true,
        channelUid,
        watchSeconds: Math.round(chWatch.watchSeconds),
        watchHours: Number((chWatch.watchSeconds / 3600).toFixed(2)),
        qualifiedViews: chWatch.qualifiedViews,
        shortsViews: chWatch.shortsViews,
        strikes: {
          copyrightStrikes: strikes.copyrightStrikes,
          safetyStrikes: strikes.safetyStrikes,
          total: strikes.copyrightStrikes + strikes.safetyStrikes,
        },
        policy: store.monetizationPolicy,
      });
    });

    // 6. Cross-channel Copyright Check (auth required)
    app.post('/api/trust/copyright-check', deps.rateLimit(40), async (req: Request, res: Response) => {
      let user: TrustVerifiedUser;
      try {
        user = await deps.verifyFirebaseIdToken(req.headers.authorization);
      } catch (err) {
        res.status(401).json({ error: err instanceof Error ? err.message : 'Unauthorized' });
        return;
      }

      const body = (req.body || {}) as {
        sha256?: string;
        frameHashes?: string[];
        durationSec?: number;
        fileSizeBytes?: number;
        title?: string;
        channelName?: string;
      };

      const match = findCrossChannelMatch({
        ownerUid: user.uid,
        sha256: String(body.sha256 || ''),
        frameHashes: Array.isArray(body.frameHashes) ? body.frameHashes : [],
        durationSec: Number(body.durationSec || 0) || 0,
        fileSizeBytes: Number(body.fileSizeBytes || 0) || 0,
        title: String(body.title || ''),
      });

      if (!match) {
        res.json({ ok: true, blocked: false });
        return;
      }

      const nowIso = new Date().toISOString();
      const claim: CopyrightClaim = {
        claimId: `cp_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`,
        uploaderUid: user.uid,
        uploaderChannelName: cleanText(body.channelName || user.email || 'Unknown', 80),
        attemptedTitle: cleanText(body.title || 'Untitled upload', 140),
        originalVideoId: match.original.videoId,
        originalOwnerUid: match.original.ownerUid,
        originalChannelName: match.original.channelName,
        originalTitle: match.original.title,
        matchType: match.matchType,
        similarityPct: match.similarityPct,
        status: 'blocked',
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      store.copyrightClaims.unshift(claim);
      if (store.copyrightClaims.length > 1000) store.copyrightClaims = store.copyrightClaims.slice(0, 1000);

      const s = ensureStrikes(user.uid);
      s.copyrightStrikes += 1;
      persistSync();

      deps.appendAudit?.({
        actorId: user.uid,
        actorRole: 'creator',
        actorLabel: claim.uploaderChannelName,
        action: 'copyright.auto_blocked',
        targetType: 'copyrightClaim',
        targetId: claim.claimId,
        previousValue: match.original.videoId,
        newValue: `${match.matchType} (${match.similarityPct}%) from ${match.original.channelName}`,
        ip: getClientIp(req),
        status: 'denied',
      });

      res.json({ ok: true, blocked: true, claim });
    });

    // 7. Automated Safety Screening (BN/EN Rules Engine + Gemini Multimodal when GEMINI_API_KEY is configured)
    app.post('/api/trust/safety-scan', deps.rateLimit(30), async (req: Request, res: Response) => {
      let user: TrustVerifiedUser;
      try {
        user = await deps.verifyFirebaseIdToken(req.headers.authorization);
      } catch (err) {
        res.status(401).json({ error: err instanceof Error ? err.message : 'Unauthorized' });
        return;
      }

      const body = (req.body || {}) as {
        title?: string;
        description?: string;
        tags?: string[];
        category?: string;
        filename?: string;
        channelName?: string;
        frameDataUrls?: string[];
      };

      const title = cleanText(body.title || '', 160);
      const description = cleanText(body.description || '', 3000);
      const category = cleanText(body.category || '', 40);
      const tags = (Array.isArray(body.tags) ? body.tags : [])
        .map((t) => cleanText(t, 40))
        .filter(Boolean)
        .slice(0, 15);
      const filename = cleanText(body.filename || '', 160);
      const channelName = cleanText(body.channelName || user.email || 'Creator', 80);
      const frameDataUrls = Array.isArray(body.frameDataUrls)
        ? body.frameDataUrls.filter((u): u is string => typeof u === 'string').slice(0, 2)
        : [];

      const textBundle = `${title}\n${description}\n${tags.join(' ')}\n${filename}`;
      const rulesResult = runContextAwareRulesScan(textBundle, category, store.safetyConfig);

      let finalResult: SafetyScanResult & {
        method: 'gemini-multimodal' | 'rules-engine';
      } = {
        ...rulesResult,
        method: 'rules-engine',
      };

      // If rules engine didn't hard-block, run Gemini EDSA multimodal review with a strict 6s ceiling
      if (rulesResult.verdict !== 'block') {
        try {
          let timeoutId: ReturnType<typeof setTimeout> | undefined;
          const aiResult = await Promise.race<SafetyScanResult | null>([
            runGeminiSafetyReview({
              title,
              description,
              tags,
              filename,
              category,
              frameDataUrls,
              cfg: store.safetyConfig,
            }),
            new Promise<null>((resolve) => {
              timeoutId = setTimeout(() => resolve(null), 6_000);
            }),
          ]);
          if (timeoutId) clearTimeout(timeoutId);
          if (aiResult) {
            const rank: Record<SafetyVerdict, number> = {
              safe: 0,
              age_restricted: 1,
              review: 2,
              block: 3,
            };
            const pickAi = rank[aiResult.verdict] >= rank[rulesResult.verdict];
            finalResult = {
              ...(pickAi ? aiResult : rulesResult),
              riskScore: Math.max(aiResult.riskScore, rulesResult.riskScore),
              contextType: aiResult.contextType !== 'general' ? aiResult.contextType : rulesResult.contextType,
              method: 'gemini-multimodal',
            };
          }
        } catch (err) {
          console.error('[trust-safety] Gemini multimodal scan error:', err instanceof Error ? err.message : err);
        }
      }

      let event: SafetyEvent | undefined;
      if (finalResult.verdict !== 'safe') {
        const nowIso = new Date().toISOString();
        event = {
          eventId: `sf_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`,
          uploaderUid: user.uid,
          uploaderChannelName: channelName,
          title: title || filename || 'Untitled upload',
          category: finalResult.category,
          severity: finalResult.verdict,
          riskScore: finalResult.riskScore,
          contextType: finalResult.contextType,
          ageRestricted: finalResult.ageRestricted,
          warningLabel: finalResult.warningLabel || undefined,
          method: finalResult.method,
          reason: finalResult.reason,
          status:
            finalResult.verdict === 'block'
              ? 'blocked'
              : finalResult.verdict === 'age_restricted'
                ? 'age_restricted'
                : 'flagged',
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        store.safetyEvents.unshift(event);
        if (store.safetyEvents.length > 1000) store.safetyEvents = store.safetyEvents.slice(0, 1000);

        if (finalResult.verdict === 'block') {
          const s = ensureStrikes(user.uid);
          s.safetyStrikes += 1;
        }
        persistSync();

        deps.appendAudit?.({
          actorId: user.uid,
          actorRole: 'creator',
          actorLabel: channelName,
          action:
            finalResult.verdict === 'block'
              ? 'safety.auto_blocked'
              : finalResult.verdict === 'age_restricted'
                ? 'safety.age_restricted_18plus'
                : 'safety.flagged_review',
          targetType: 'safetyEvent',
          targetId: event.eventId,
          previousValue: `${finalResult.method}:${finalResult.contextType}:${finalResult.riskScore}`,
          newValue: `${finalResult.category}: ${finalResult.reason}`,
          ip: getClientIp(req),
          status: finalResult.verdict === 'block' ? 'denied' : 'success',
        });
      }

      res.json({
        ok: true,
        ...finalResult,
        aiActive: Boolean(process.env.GEMINI_API_KEY?.trim()),
        event,
      });
    });

    // 8. Register published video fingerprint (auth required; race-safe duplicate check)
    app.post('/api/trust/register-video', deps.rateLimit(40), async (req: Request, res: Response) => {
      let user: TrustVerifiedUser;
      try {
        user = await deps.verifyFirebaseIdToken(req.headers.authorization);
      } catch (err) {
        res.status(401).json({ error: err instanceof Error ? err.message : 'Unauthorized' });
        return;
      }

      const body = (req.body || {}) as {
        videoId?: string;
        channelName?: string;
        title?: string;
        sha256?: string;
        frameHashes?: string[];
        durationSec?: number;
        fileSizeBytes?: number;
        isShort?: boolean;
        filterPreset?: string;
        overlayText?: string;
        location?: string;
        madeForKids?: boolean;
        ageRestricted?: boolean;
        contentWarning?: string;
        safetyVerdict?: string;
        safetyScore?: number;
      };

      const videoId = cleanText(body.videoId, 128);
      if (!videoId || !SAFE_ID_RE.test(videoId)) {
        res.status(400).json({ error: 'Invalid videoId.' });
        return;
      }

      const sha256 = String(body.sha256 || '').trim().toLowerCase();
      const frameHashes = (Array.isArray(body.frameHashes) ? body.frameHashes : [])
        .map((h) => String(h || '').trim().toLowerCase())
        .filter((h) => DHASH_RE.test(h))
        .slice(0, 8);
      const durationSec = Math.max(0, Math.round(Number(body.durationSec || 0) || 0));
      const fileSizeBytes = Math.max(0, Math.round(Number(body.fileSizeBytes || 0) || 0));

      const dup = findCrossChannelMatch({
        ownerUid: user.uid,
        sha256,
        frameHashes,
        durationSec,
        fileSizeBytes,
        title: cleanText(body.title || '', 140),
      });
      if (dup) {
        res.status(409).json({
          error: 'This video matches an existing upload on another TWING BOX channel.',
          originalChannelName: dup.original.channelName,
          originalTitle: dup.original.title,
        });
        return;
      }

      const existingIdx = store.fingerprints.findIndex((f) => f.videoId === videoId);
      if (existingIdx >= 0 && store.fingerprints[existingIdx].ownerUid !== user.uid && !user.isAdmin) {
        res.status(403).json({ error: 'Not allowed to overwrite another creator video fingerprint.' });
        return;
      }
      const existingStats = store.videoStats[videoId];
      if (existingStats?.ownerUid && existingStats.ownerUid !== user.uid && !user.isAdmin) {
        res.status(403).json({ error: 'Not allowed to modify another creator video stats.' });
        return;
      }
      const fp: VideoFingerprint = {
        videoId,
        ownerUid: user.uid,
        channelName: cleanText(body.channelName || user.email || 'Creator', 80),
        title: cleanText(body.title || 'Untitled', 140),
        sha256: HEX64_RE.test(sha256) ? sha256 : '',
        frameHashes,
        durationSec,
        fileSizeBytes,
        createdAt: new Date().toISOString(),
      };
      if (existingIdx >= 0) store.fingerprints[existingIdx] = fp;
      else store.fingerprints.unshift(fp);

      store.videoStats[videoId] = {
        videoId,
        ownerUid: user.uid,
        qualifiedViews: existingStats?.qualifiedViews || 0,
        watchSeconds: existingStats?.watchSeconds || 0,
        isShort: Boolean(body.isShort),
        durationSec,
        lastUpdatedAt: new Date().toISOString(),
        filterPreset: cleanText(body.filterPreset || 'normal', 32) || 'normal',
        overlayText: cleanText(body.overlayText || '', 100),
        location: cleanText(body.location || '', 100),
        madeForKids: Boolean(body.madeForKids),
        ageRestricted: Boolean(body.ageRestricted),
        contentWarning: cleanText(body.contentWarning || '', 200),
        safetyVerdict: cleanText(body.safetyVerdict || 'safe', 24) || 'safe',
        safetyScore: clampInt(body.safetyScore, 0, 0, 100),
      };
      persistSync();
      res.json({ ok: true, fingerprintStored: true });
    });

    // 9. Admin Trust Overview (copyright claims, safety events, strikes)
    app.get('/api/admin/trust-overview', deps.rateLimit(60), async (req: Request, res: Response) => {
      const admin = await requireAdmin(req);
      if (!admin) {
        res.status(401).json({ error: 'Super Admin authentication required.' });
        return;
      }
      res.json({
        ok: true,
        copyrightClaims: store.copyrightClaims,
        safetyEvents: store.safetyEvents,
        strikesByChannel: store.strikesByChannel,
        fingerprintsCount: store.fingerprints.length,
        aiSafetyActive: Boolean(process.env.GEMINI_API_KEY?.trim()),
        safetyConfig: store.safetyConfig,
      });
    });

    // 9a. Super Admin bulk-index existing platform videos into copyright fingerprints
    app.post('/api/admin/trust/index-existing-videos', deps.rateLimit(20), async (req: Request, res: Response) => {
      const admin = await requireAdmin(req);
      if (!admin) {
        res.status(401).json({ error: 'Super Admin authentication required.' });
        return;
      }
      const body = (req.body || {}) as {
        videos?: Array<{
          videoId?: string;
          ownerUid?: string;
          channelName?: string;
          title?: string;
          durationSec?: number;
          fileSizeBytes?: number;
        }>;
      };
      const items = Array.isArray(body.videos) ? body.videos.slice(0, 2000) : [];
      const existingIds = new Set(store.fingerprints.map((f) => f.videoId));
      let added = 0;
      const nowIso = new Date().toISOString();
      for (const v of items) {
        const videoId = cleanText(v.videoId, 128);
        const ownerUid = cleanText(v.ownerUid, 128);
        if (!videoId || !ownerUid || !SAFE_ID_RE.test(videoId) || existingIds.has(videoId)) continue;
        store.fingerprints.push({
          videoId,
          ownerUid,
          channelName: cleanText(v.channelName || 'Creator', 80),
          title: cleanText(v.title || 'Untitled', 140),
          sha256: '',
          frameHashes: [],
          durationSec: Math.max(0, Math.round(Number(v.durationSec || 0) || 0)),
          fileSizeBytes: Math.max(0, Math.round(Number(v.fileSizeBytes || 0) || 0)),
          createdAt: nowIso,
        });
        existingIds.add(videoId);
        added += 1;
      }
      if (added > 0) persistSync();
      res.json({ ok: true, added, fingerprintsCount: store.fingerprints.length });
    });

    // 9b. Super Admin update context-aware safety algorithm settings
    app.put('/api/admin/safety-config', deps.rateLimit(30), async (req: Request, res: Response) => {
      const admin = await requireAdmin(req);
      if (!admin) {
        res.status(401).json({ error: 'Super Admin authentication required.' });
        return;
      }
      const body = (req.body || {}) as Partial<SafetyAlgorithmConfig>;
      const prev = store.safetyConfig;
      const sensitivity =
        body.sensitivity === 'strict' || body.sensitivity === 'relaxed' || body.sensitivity === 'balanced'
          ? body.sensitivity
          : prev.sensitivity;
      const next: SafetyAlgorithmConfig = {
        dramaContextEnabled:
          typeof body.dramaContextEnabled === 'boolean'
            ? body.dramaContextEnabled
            : prev.dramaContextEnabled,
        newsContextEnabled:
          typeof body.newsContextEnabled === 'boolean'
            ? body.newsContextEnabled
            : prev.newsContextEnabled,
        gamingContextEnabled:
          typeof body.gamingContextEnabled === 'boolean'
            ? body.gamingContextEnabled
            : prev.gamingContextEnabled,
        ageGateEnabled:
          typeof body.ageGateEnabled === 'boolean' ? body.ageGateEnabled : prev.ageGateEnabled,
        sensitivity,
        updatedAt: new Date().toISOString(),
      };
      store.safetyConfig = next;
      persistSync();

      deps.appendAudit?.({
        actorId: admin.actorId,
        actorRole: admin.actorRole,
        actorLabel: admin.actorLabel,
        action: 'safety.algorithm_updated',
        targetType: 'safetyConfig',
        targetId: 'global',
        previousValue: `sens=${prev.sensitivity},drama=${prev.dramaContextEnabled}`,
        newValue: `sens=${next.sensitivity},drama=${next.dramaContextEnabled},ageGate=${next.ageGateEnabled}`,
        ip: getClientIp(req),
        status: 'success',
      });

      res.json({ ok: true, safetyConfig: next });
    });

    // 10. Admin resolve copyright claim
    app.patch('/api/admin/copyright-claims/:claimId', deps.rateLimit(40), async (req: Request, res: Response) => {
      const admin = await requireAdmin(req);
      if (!admin) {
        res.status(401).json({ error: 'Super Admin authentication required.' });
        return;
      }
      const claimId = cleanText(req.params.claimId, 64);
      const body = (req.body || {}) as { action?: 'dismiss' | 'confirm_strike'; note?: string };
      const claim = store.copyrightClaims.find((c) => c.claimId === claimId);
      if (!claim) {
        res.status(404).json({ error: 'Copyright claim not found.' });
        return;
      }
      const prevStatus = claim.status;
      if (body.action === 'dismiss') {
        if (prevStatus !== 'dismissed') {
          const s = ensureStrikes(claim.uploaderUid);
          s.copyrightStrikes = Math.max(0, s.copyrightStrikes - 1);
        }
        claim.status = 'dismissed';
      } else if (body.action === 'confirm_strike') {
        if (prevStatus === 'dismissed') {
          const s = ensureStrikes(claim.uploaderUid);
          s.copyrightStrikes += 1;
        }
        claim.status = 'confirmed_strike';
      } else {
        res.status(400).json({ error: 'Invalid action.' });
        return;
      }
      claim.note = cleanText(body.note || '', 260) || undefined;
      claim.updatedAt = new Date().toISOString();
      persistSync();

      deps.appendAudit?.({
        actorId: admin.actorId,
        actorRole: admin.actorRole,
        actorLabel: admin.actorLabel,
        action: `copyright.${body.action}`,
        targetType: 'copyrightClaim',
        targetId: claimId,
        previousValue: prevStatus,
        newValue: claim.status,
        ip: getClientIp(req),
        status: 'success',
      });

      res.json({ ok: true, claim });
    });

    // 11. Admin resolve safety event
    app.patch('/api/admin/safety-events/:eventId', deps.rateLimit(40), async (req: Request, res: Response) => {
      const admin = await requireAdmin(req);
      if (!admin) {
        res.status(401).json({ error: 'Super Admin authentication required.' });
        return;
      }
      const eventId = cleanText(req.params.eventId, 64);
      const body = (req.body || {}) as { action?: 'clear' | 'confirm_block'; note?: string };
      const ev = store.safetyEvents.find((e) => e.eventId === eventId);
      if (!ev) {
        res.status(404).json({ error: 'Safety event not found.' });
        return;
      }
      const prevStatus = ev.status;
      if (body.action === 'clear') {
        if (prevStatus === 'blocked') {
          const s = ensureStrikes(ev.uploaderUid);
          s.safetyStrikes = Math.max(0, s.safetyStrikes - 1);
        }
        ev.status = 'cleared';
      } else if (body.action === 'confirm_block') {
        if (prevStatus !== 'blocked') {
          const s = ensureStrikes(ev.uploaderUid);
          s.safetyStrikes += 1;
        }
        ev.status = 'blocked';
        ev.severity = 'block';
      } else {
        res.status(400).json({ error: 'Invalid action.' });
        return;
      }
      ev.note = cleanText(body.note || '', 260) || undefined;
      ev.updatedAt = new Date().toISOString();
      persistSync();

      deps.appendAudit?.({
        actorId: admin.actorId,
        actorRole: admin.actorRole,
        actorLabel: admin.actorLabel,
        action: `safety.${body.action}`,
        targetType: 'safetyEvent',
        targetId: eventId,
        previousValue: prevStatus,
        newValue: ev.status,
        ip: getClientIp(req),
        status: 'success',
      });

      res.json({ ok: true, event: ev });
    });
  };

  return {
    registerRoutes,
    getPolicy: () => store.monetizationPolicy,
  };
}
