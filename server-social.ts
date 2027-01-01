import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Express, RequestHandler } from 'express';

export interface SocialComment {
  commentId: string;
  videoId: string;
  parentId?: string;
  authorUid: string;
  authorName: string;
  authorAvatar?: string;
  text: string;
  likedBy: string[];
  likesCount: number;
  hearted: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface SocialLiveChatMessage {
  msgId: string;
  streamId: string;
  authorUid: string;
  authorName: string;
  authorAvatar?: string;
  text: string;
  createdAtMs: number;
}

export interface SocialSubscription {
  channelUid: string;
  channelName: string;
  channelAvatar?: string;
  notifyMode: 'all' | 'personalized' | 'none';
  subscribedAtMs: number;
}

export interface VideoEngagementStats {
  impressions: number;
  clicks: number;
  totalWatchSec: number;
  watchSamples: number;
  completions: number;
  earlySkips: number;
  shares: number;
  saves: number;
  recentEvents: Array<{ t: number; k: 'click' | 'watch' | 'complete' | 'share' | 'save' }>;
  updatedAtMs: number;
}

export type PromotionGoal = 'video_views' | 'subscribers';
export type PromotionPackageId = 'starter' | 'growth' | 'pro' | 'viral';
export type PromotionPaymentMethod = 'bkash' | 'nagad' | 'rocket';
export type PromotionStatus = 'pending' | 'active' | 'paused' | 'completed' | 'rejected';

export interface PromotionCampaign {
  promoId: string;
  ownerUid: string;
  channelName: string;
  goal: PromotionGoal;
  targetVideoId: string;
  targetVideoTitle: string;
  packageId: PromotionPackageId;
  amountBdt: number;
  targetImpressions: number;
  deliveredImpressions: number;
  clicks: number;
  subsGained: number;
  paymentMethod: PromotionPaymentMethod;
  senderPhone: string;
  trxId: string;
  status: PromotionStatus;
  adminNote: string;
  createdAtMs: number;
  updatedAtMs: number;
  reviewedAtMs?: number;
  completedAtMs?: number;
}

export interface PromotionConfig {
  enabled: boolean;
  bkashNumber: string;
  nagadNumber: string;
  rocketNumber: string;
  updatedAtMs: number;
}

const PROMOTION_PACKAGES: Record<
  PromotionPackageId,
  { id: PromotionPackageId; label: string; amountBdt: number; targetImpressions: number; velocityBoost: number }
> = {
  starter: { id: 'starter', label: 'Starter', amountBdt: 100, targetImpressions: 1000, velocityBoost: 24 },
  growth: { id: 'growth', label: 'Growth', amountBdt: 500, targetImpressions: 6000, velocityBoost: 42 },
  pro: { id: 'pro', label: 'Pro', amountBdt: 1000, targetImpressions: 15000, velocityBoost: 68 },
  viral: { id: 'viral', label: 'Viral', amountBdt: 2500, targetImpressions: 40000, velocityBoost: 96 },
};

function defaultPromotionConfig(): PromotionConfig {
  return {
    enabled: true,
    bkashNumber: '',
    nagadNumber: '',
    rocketNumber: '',
    updatedAtMs: Date.now(),
  };
}

function normalizePromoPhone(raw: string): string | null {
  const digits = String(raw || '').replace(/[^\d]/g, '');
  if (/^01[3-9]\d{8}$/.test(digits)) return digits;
  if (/^8801[3-9]\d{8}$/.test(digits)) return digits.slice(2);
  return null;
}

interface SocialStore {
  comments: Record<string, SocialComment[]>; // videoId -> comments
  liveChat: Record<string, SocialLiveChatMessage[]>; // streamId -> messages
  subscriptions: Record<string, Record<string, SocialSubscription>>; // subscriberUid -> channelUid -> entry
  engagement: Record<string, VideoEngagementStats>; // videoId -> viral metrics
  seenAnnouncements: Record<string, string[]>; // uid -> completed announcement videoIds
  promotions: Record<string, PromotionCampaign>; // promoId -> campaign
  promotionConfig: PromotionConfig;
}

export interface SocialVerifiedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  isAdmin: boolean;
}

export interface SocialAuditEntry {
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

export interface SocialSubsystemDeps {
  dataRoot: string;
  verifyFirebaseIdToken: (authHeader?: string) => Promise<SocialVerifiedUser>;
  verifySuperAdminToken?: (
    authHeader?: string
  ) => { jti: string; phoneMasked: string; expiresAt: number } | null;
  rateLimit: (maxPerMinute: number) => RequestHandler;
  getVideoOwnerUid?: (videoId: string) => string | null;
  canUserComment?: (uid: string, isAdmin: boolean) => { ok: boolean; error?: string };
  appendAudit?: (entry: SocialAuditEntry) => unknown;
}

const SAFE_ID_RE = /^[a-zA-Z0-9_\-]{1,128}$/;

function cleanText(val: unknown, maxLen: number): string {
  return String(val ?? '')
    .replace(/\u0000/g, '')
    .trim()
    .slice(0, maxLen);
}

function cleanMediaUrl(val: unknown, maxLen = 500): string {
  const s = String(val ?? '').trim().slice(0, maxLen);
  if (!s) return '';
  if (s.startsWith('/api/media/') || s.startsWith('https://') || s.startsWith('http://')) {
    return s;
  }
  return '';
}

function toPublicComment(c: SocialComment) {
  return {
    commentId: c.commentId,
    videoId: c.videoId,
    parentId: c.parentId || undefined,
    authorUid: c.authorUid,
    authorName: c.authorName,
    authorAvatar: c.authorAvatar || undefined,
    text: c.text,
    likesCount: Math.max(c.likesCount || 0, Array.isArray(c.likedBy) ? c.likedBy.length : 0),
    hearted: Boolean(c.hearted),
    createdAtMs: c.createdAtMs,
    updatedAtMs: c.updatedAtMs,
  };
}

export function createSocialSubsystem(deps: SocialSubsystemDeps) {
  const storePath = path.join(deps.dataRoot, 'social_store.json');

  const loadStore = (): SocialStore => {
    try {
      if (!fs.existsSync(storePath)) {
        return {
          comments: {},
          liveChat: {},
          subscriptions: {},
          engagement: {},
          seenAnnouncements: {},
          promotions: {},
          promotionConfig: defaultPromotionConfig(),
        };
      }
      const parsed = JSON.parse(fs.readFileSync(storePath, 'utf8')) as Partial<SocialStore>;
      return {
        comments: parsed && typeof parsed.comments === 'object' && parsed.comments ? parsed.comments : {},
        liveChat: parsed && typeof parsed.liveChat === 'object' && parsed.liveChat ? parsed.liveChat : {},
        subscriptions:
          parsed && typeof parsed.subscriptions === 'object' && parsed.subscriptions ? parsed.subscriptions : {},
        engagement:
          parsed && typeof parsed.engagement === 'object' && parsed.engagement ? parsed.engagement : {},
        seenAnnouncements:
          parsed && typeof parsed.seenAnnouncements === 'object' && parsed.seenAnnouncements
            ? parsed.seenAnnouncements
            : {},
        promotions:
          parsed && typeof parsed.promotions === 'object' && parsed.promotions ? parsed.promotions : {},
        promotionConfig:
          parsed && typeof parsed.promotionConfig === 'object' && parsed.promotionConfig
            ? {
                enabled: parsed.promotionConfig.enabled !== false,
                bkashNumber: cleanText(parsed.promotionConfig.bkashNumber || '', 24),
                nagadNumber: cleanText(parsed.promotionConfig.nagadNumber || '', 24),
                rocketNumber: cleanText(parsed.promotionConfig.rocketNumber || '', 24),
                updatedAtMs: Number(parsed.promotionConfig.updatedAtMs || Date.now()),
              }
            : defaultPromotionConfig(),
      };
    } catch {
      return {
        comments: {},
        liveChat: {},
        subscriptions: {},
        engagement: {},
        seenAnnouncements: {},
        promotions: {},
        promotionConfig: defaultPromotionConfig(),
      };
    }
  };

  const store: SocialStore = loadStore();
  const viralDedupeCache = new Map<string, number>();

  const saveStore = (): void => {
    fs.mkdirSync(deps.dataRoot, { recursive: true });
    const tmp = `${storePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(store, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, storePath);
  };

  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  const scheduleSaveStore = (): void => {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      try {
        saveStore();
      } catch {
        // non-fatal background flush
      }
    }, 4500);
  };

  const ensureEngagement = (videoId: string): VideoEngagementStats => {
    const existing = store.engagement[videoId];
    if (existing) {
      if (!Array.isArray(existing.recentEvents)) existing.recentEvents = [];
      return existing;
    }
    const created: VideoEngagementStats = {
      impressions: 0,
      clicks: 0,
      totalWatchSec: 0,
      watchSamples: 0,
      completions: 0,
      earlySkips: 0,
      shares: 0,
      saves: 0,
      recentEvents: [],
      updatedAtMs: Date.now(),
    };
    store.engagement[videoId] = created;
    return created;
  };

  const countSubscribersForChannel = (channelUid: string): number => {
    let count = 0;
    for (const userSubs of Object.values(store.subscriptions)) {
      if (userSubs && userSubs[channelUid]) count += 1;
    }
    return count;
  };

  const getActivePromotions = (): PromotionCampaign[] => {
    return Object.values(store.promotions).filter(
      (c) => c && c.status === 'active' && c.deliveredImpressions < c.targetImpressions
    );
  };

  const getPromoBoostMaps = () => {
    const videoBoost = new Map<string, number>();
    const channelBoost = new Map<string, number>();
    for (const c of getActivePromotions()) {
      const pkg = PROMOTION_PACKAGES[c.packageId];
      const boost = pkg ? pkg.velocityBoost : 24;
      if (c.targetVideoId) {
        videoBoost.set(c.targetVideoId, Math.max(videoBoost.get(c.targetVideoId) || 0, boost));
      }
      if (c.goal === 'subscribers' && c.ownerUid) {
        channelBoost.set(c.ownerUid, Math.max(channelBoost.get(c.ownerUid) || 0, boost));
      }
    }
    return { videoBoost, channelBoost };
  };

  const requireAdmin = async (
    authHeader?: string
  ): Promise<{ id: string; role: string; label: string } | null> => {
    const sa = deps.verifySuperAdminToken ? deps.verifySuperAdminToken(authHeader) : null;
    if (sa) {
      return { id: 'super_admin', role: 'super_admin', label: `Super Admin (${sa.phoneMasked})` };
    }
    try {
      const fb = await deps.verifyFirebaseIdToken(authHeader);
      if (fb.isAdmin) {
        return { id: fb.uid, role: 'admin', label: fb.email || 'Admin' };
      }
    } catch {
      return null;
    }
    return null;
  };

  const getReqIp = (req: { headers: Record<string, unknown>; socket?: { remoteAddress?: string } }): string => {
    const xff = req.headers['x-forwarded-for'];
    if (typeof xff === 'string' && xff.trim()) return xff.split(',')[0].trim().slice(0, 64);
    return String(req.socket?.remoteAddress || 'unknown').slice(0, 64);
  };

  const registerRoutes = (app: Express) => {
    // Public read of video/short comments
    app.get('/api/social/comments/:videoId', deps.rateLimit(120), (req, res) => {
      const videoId = String(req.params.videoId || '').trim();
      if (!SAFE_ID_RE.test(videoId)) {
        res.status(400).json({ error: 'Invalid video ID.' });
        return;
      }
      const list = (store.comments[videoId] || [])
        .map(toPublicComment)
        .sort((a, b) => b.createdAtMs - a.createdAtMs)
        .slice(0, 300);
      res.json({ comments: list });
    });

    // Authenticated post comment/reply
    app.post('/api/social/comments/:videoId', deps.rateLimit(40), async (req, res) => {
      let user: SocialVerifiedUser;
      try {
        user = await deps.verifyFirebaseIdToken(req.headers.authorization);
      } catch (err) {
        res.status(401).json({ error: err instanceof Error ? err.message : 'Please sign in first.' });
        return;
      }
      const videoId = String(req.params.videoId || '').trim();
      if (!SAFE_ID_RE.test(videoId)) {
        res.status(400).json({ error: 'Invalid video ID.' });
        return;
      }
      if (deps.canUserComment) {
        const perm = deps.canUserComment(user.uid, user.isAdmin);
        if (!perm.ok) {
          res.status(403).json({ error: perm.error || 'Commenting is currently restricted for your account.' });
          return;
        }
      }
      const body = (req.body || {}) as {
        commentId?: string;
        parentId?: string;
        authorName?: string;
        authorAvatar?: string;
        text?: string;
      };
      const text = cleanText(body.text, 1000);
      if (!text) {
        res.status(400).json({ error: 'Comment text cannot be empty.' });
        return;
      }
      const linkMatches = text.match(/(?:https?:\/\/|www\.)\S+/gi) || [];
      if (linkMatches.length > 3) {
        res.status(400).json({ error: 'Too many links in a single comment.' });
        return;
      }
      if (/(.)\1{14,}/u.test(text)) {
        res.status(400).json({ error: 'Comment contains excessive repeated characters.' });
        return;
      }
      const rawId = String(body.commentId || '').trim();
      const commentId = SAFE_ID_RE.test(rawId)
        ? rawId
        : `c-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
      const rawParent = String(body.parentId || '').trim();
      const parentId = rawParent && SAFE_ID_RE.test(rawParent) ? rawParent : undefined;
      const now = Date.now();
      const existingList = store.comments[videoId] || [];
      const isEditingExisting = existingList.some((c) => c.commentId === commentId);
      if (!isEditingExisting) {
        const normText = text.toLowerCase().replace(/\s+/g, ' ').trim();
        const userRecent = existingList.filter(
          (c) => c.authorUid === user.uid && now - (c.createdAtMs || 0) < 60_000
        );
        if (userRecent.some((c) => now - (c.createdAtMs || 0) < 2000)) {
          res.status(429).json({ error: 'Please wait a moment before posting another comment.' });
          return;
        }
        if (userRecent.some((c) => c.text.toLowerCase().replace(/\s+/g, ' ').trim() === normText)) {
          res.status(429).json({ error: 'Duplicate comment detected. Please post something new.' });
          return;
        }
      }
      const entry: SocialComment = {
        commentId,
        videoId,
        parentId,
        authorUid: user.uid,
        authorName: cleanText(body.authorName || 'Creator', 80) || 'Creator',
        authorAvatar: cleanMediaUrl(body.authorAvatar) || undefined,
        text,
        likedBy: [],
        likesCount: 0,
        hearted: false,
        createdAtMs: now,
        updatedAtMs: now,
      };
      const list = store.comments[videoId] || [];
      const existingIdx = list.findIndex((c) => c.commentId === commentId);
      let saved: SocialComment = entry;
      if (existingIdx >= 0) {
        if (list[existingIdx].authorUid !== user.uid && !user.isAdmin) {
          res.status(403).json({ error: 'Not allowed.' });
          return;
        }
        saved = { ...list[existingIdx], text, updatedAtMs: now };
        list[existingIdx] = saved;
      } else {
        list.unshift(entry);
      }
      store.comments[videoId] = list.slice(0, 500);
      saveStore();
      res.status(201).json({ ok: true, comment: toPublicComment(saved) });
    });

    // Authenticated like toggle on comment
    app.post('/api/social/comments/:videoId/:commentId/like', deps.rateLimit(60), async (req, res) => {
      let user: SocialVerifiedUser;
      try {
        user = await deps.verifyFirebaseIdToken(req.headers.authorization);
      } catch (err) {
        res.status(401).json({ error: err instanceof Error ? err.message : 'Please sign in first.' });
        return;
      }
      const videoId = String(req.params.videoId || '').trim();
      const commentId = String(req.params.commentId || '').trim();
      if (!SAFE_ID_RE.test(videoId) || !SAFE_ID_RE.test(commentId)) {
        res.status(400).json({ error: 'Invalid ID.' });
        return;
      }
      const list = store.comments[videoId] || [];
      const target = list.find((c) => c.commentId === commentId);
      if (!target) {
        res.status(404).json({ error: 'Comment not found.' });
        return;
      }
      const set = new Set(Array.isArray(target.likedBy) ? target.likedBy : []);
      let liked = false;
      if (set.has(user.uid)) {
        set.delete(user.uid);
        liked = false;
      } else {
        set.add(user.uid);
        liked = true;
      }
      target.likedBy = Array.from(set);
      target.likesCount = target.likedBy.length;
      target.updatedAtMs = Date.now();
      saveStore();
      res.json({ ok: true, liked, likesCount: target.likesCount });
    });

    // Authenticated heart toggle on comment (video owner or admin only)
    app.post('/api/social/comments/:videoId/:commentId/heart', deps.rateLimit(40), async (req, res) => {
      let user: SocialVerifiedUser;
      try {
        user = await deps.verifyFirebaseIdToken(req.headers.authorization);
      } catch (err) {
        res.status(401).json({ error: err instanceof Error ? err.message : 'Please sign in first.' });
        return;
      }
      const videoId = String(req.params.videoId || '').trim();
      const commentId = String(req.params.commentId || '').trim();
      if (!SAFE_ID_RE.test(videoId) || !SAFE_ID_RE.test(commentId)) {
        res.status(400).json({ error: 'Invalid ID.' });
        return;
      }
      const ownerUid = deps.getVideoOwnerUid ? deps.getVideoOwnerUid(videoId) : null;
      if (!user.isAdmin && (!ownerUid || ownerUid !== user.uid)) {
        res.status(403).json({ error: 'Only the video creator can heart comments.' });
        return;
      }
      const list = store.comments[videoId] || [];
      const target = list.find((c) => c.commentId === commentId);
      if (!target) {
        res.status(404).json({ error: 'Comment not found.' });
        return;
      }
      target.hearted = !target.hearted;
      target.updatedAtMs = Date.now();
      saveStore();
      res.json({ ok: true, hearted: target.hearted });
    });

    // Authenticated delete comment (author, video owner, or admin)
    app.delete('/api/social/comments/:videoId/:commentId', deps.rateLimit(40), async (req, res) => {
      let user: SocialVerifiedUser;
      try {
        user = await deps.verifyFirebaseIdToken(req.headers.authorization);
      } catch (err) {
        res.status(401).json({ error: err instanceof Error ? err.message : 'Please sign in first.' });
        return;
      }
      const videoId = String(req.params.videoId || '').trim();
      const commentId = String(req.params.commentId || '').trim();
      if (!SAFE_ID_RE.test(videoId) || !SAFE_ID_RE.test(commentId)) {
        res.status(400).json({ error: 'Invalid ID.' });
        return;
      }
      const list = store.comments[videoId] || [];
      const target = list.find((c) => c.commentId === commentId);
      if (!target) {
        res.json({ ok: true });
        return;
      }
      const ownerUid = deps.getVideoOwnerUid ? deps.getVideoOwnerUid(videoId) : null;
      if (target.authorUid !== user.uid && !user.isAdmin && (!ownerUid || ownerUid !== user.uid)) {
        res.status(403).json({ error: 'Not allowed to delete this comment.' });
        return;
      }
      store.comments[videoId] = list.filter((c) => c.commentId !== commentId && c.parentId !== commentId);
      saveStore();
      res.json({ ok: true });
    });

    // Public read of live stream chat
    app.get('/api/social/live-chat/:streamId', deps.rateLimit(180), (req, res) => {
      const streamId = String(req.params.streamId || '').trim();
      if (!SAFE_ID_RE.test(streamId)) {
        res.status(400).json({ error: 'Invalid stream ID.' });
        return;
      }
      const messages = (store.liveChat[streamId] || [])
        .slice()
        .sort((a, b) => a.createdAtMs - b.createdAtMs)
        .slice(-200);
      res.json({ messages });
    });

    // Authenticated send live stream chat message
    app.post('/api/social/live-chat/:streamId', deps.rateLimit(60), async (req, res) => {
      let user: SocialVerifiedUser;
      try {
        user = await deps.verifyFirebaseIdToken(req.headers.authorization);
      } catch (err) {
        res.status(401).json({ error: err instanceof Error ? err.message : 'Please sign in first.' });
        return;
      }
      const streamId = String(req.params.streamId || '').trim();
      if (!SAFE_ID_RE.test(streamId)) {
        res.status(400).json({ error: 'Invalid stream ID.' });
        return;
      }
      if (deps.canUserComment) {
        const perm = deps.canUserComment(user.uid, user.isAdmin);
        if (!perm.ok) {
          res.status(403).json({ error: perm.error || 'Chat is currently restricted for your account.' });
          return;
        }
      }
      const body = (req.body || {}) as {
        msgId?: string;
        authorName?: string;
        authorAvatar?: string;
        text?: string;
      };
      const text = cleanText(body.text, 400);
      if (!text) {
        res.status(400).json({ error: 'Message cannot be empty.' });
        return;
      }
      const rawId = String(body.msgId || '').trim();
      const msgId = SAFE_ID_RE.test(rawId)
        ? rawId
        : `m-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
      const entry: SocialLiveChatMessage = {
        msgId,
        streamId,
        authorUid: user.uid,
        authorName: cleanText(body.authorName || 'Viewer', 80) || 'Viewer',
        authorAvatar: cleanMediaUrl(body.authorAvatar) || undefined,
        text,
        createdAtMs: Date.now(),
      };
      const list = store.liveChat[streamId] || [];
      if (!list.some((m) => m.msgId === msgId)) {
        list.push(entry);
      }
      store.liveChat[streamId] = list.slice(-300);
      saveStore();
      res.status(201).json({ ok: true, message: entry });
    });

    // Authenticated delete live stream chat message (author or admin)
    app.delete('/api/social/live-chat/:streamId/:msgId', deps.rateLimit(40), async (req, res) => {
      let user: SocialVerifiedUser;
      try {
        user = await deps.verifyFirebaseIdToken(req.headers.authorization);
      } catch (err) {
        res.status(401).json({ error: err instanceof Error ? err.message : 'Please sign in first.' });
        return;
      }
      const streamId = String(req.params.streamId || '').trim();
      const msgId = String(req.params.msgId || '').trim();
      if (!SAFE_ID_RE.test(streamId) || !SAFE_ID_RE.test(msgId)) {
        res.status(400).json({ error: 'Invalid ID.' });
        return;
      }
      const list = store.liveChat[streamId] || [];
      const target = list.find((m) => m.msgId === msgId);
      if (!target) {
        res.json({ ok: true });
        return;
      }
      if (target.authorUid !== user.uid && !user.isAdmin) {
        res.status(403).json({ error: 'Not allowed to delete this message.' });
        return;
      }
      store.liveChat[streamId] = list.filter((m) => m.msgId !== msgId);
      saveStore();
      res.json({ ok: true });
    });

    // Authenticated fetch caller subscriptions
    app.get('/api/social/subscriptions', deps.rateLimit(60), async (req, res) => {
      let user: SocialVerifiedUser;
      try {
        user = await deps.verifyFirebaseIdToken(req.headers.authorization);
      } catch (err) {
        res.status(401).json({ error: err instanceof Error ? err.message : 'Please sign in first.' });
        return;
      }
      const map = store.subscriptions[user.uid] || {};
      const subscriptions = Object.values(map).sort((a, b) => b.subscribedAtMs - a.subscribedAtMs);
      res.json({ subscriptions });
    });

    // Public channel subscriber count (plus caller subscribed flag if signed in)
    app.get('/api/social/channels/:channelUid/stats', deps.rateLimit(120), async (req, res) => {
      const channelUid = String(req.params.channelUid || '').trim();
      if (!SAFE_ID_RE.test(channelUid)) {
        res.status(400).json({ error: 'Invalid channel ID.' });
        return;
      }
      let subscribed = false;
      if (req.headers.authorization) {
        try {
          const user = await deps.verifyFirebaseIdToken(req.headers.authorization);
          subscribed = Boolean(store.subscriptions[user.uid]?.[channelUid]);
        } catch {
          // ignore invalid optional token
        }
      }
      res.json({
        subscribersCount: countSubscribersForChannel(channelUid),
        subscribed,
      });
    });

    // Owner-only list of subscribers for reliable upload notification fan-out
    app.get('/api/social/channels/:channelUid/subscribers', deps.rateLimit(60), async (req, res) => {
      let user: SocialVerifiedUser;
      try {
        user = await deps.verifyFirebaseIdToken(req.headers.authorization);
      } catch (err) {
        res.status(401).json({ error: err instanceof Error ? err.message : 'Please sign in first.' });
        return;
      }
      const channelUid = String(req.params.channelUid || '').trim();
      if (!SAFE_ID_RE.test(channelUid)) {
        res.status(400).json({ error: 'Invalid channel ID.' });
        return;
      }
      if (user.uid !== channelUid) {
        res.status(403).json({ error: 'Only the channel owner can view subscriber notification recipients.' });
        return;
      }
      const subscribers: { uid: string; notifyMode: 'all' | 'personalized' | 'none' }[] = [];
      Object.entries(store.subscriptions).forEach(([subUid, map]) => {
        const entry = map?.[channelUid];
        if (entry && subUid && subUid !== channelUid) {
          subscribers.push({
            uid: subUid,
            notifyMode: entry.notifyMode === 'none' ? 'none' : entry.notifyMode === 'personalized' ? 'personalized' : 'all',
          });
        }
      });
      res.json({ subscribers: subscribers.slice(0, 500) });
    });

    // Authenticated toggle subscribe/unsubscribe
    app.post('/api/social/subscriptions/toggle', deps.rateLimit(40), async (req, res) => {
      let user: SocialVerifiedUser;
      try {
        user = await deps.verifyFirebaseIdToken(req.headers.authorization);
      } catch (err) {
        res.status(401).json({ error: err instanceof Error ? err.message : 'Please sign in first.' });
        return;
      }
      const body = (req.body || {}) as {
        channelUid?: string;
        channelName?: string;
        channelAvatar?: string;
        desiredSubscribed?: boolean;
      };
      const channelUid = String(body.channelUid || '').trim();
      if (!SAFE_ID_RE.test(channelUid)) {
        res.status(400).json({ error: 'Invalid channel ID.' });
        return;
      }
      if (channelUid === user.uid) {
        res.status(400).json({ error: 'You cannot subscribe to your own channel.' });
        return;
      }
      const userSubs = store.subscriptions[user.uid] || {};
      const wasSubscribed = Boolean(userSubs[channelUid]);
      const targetSubscribed =
        typeof body.desiredSubscribed === 'boolean' ? body.desiredSubscribed : !wasSubscribed;
      let subscribed = targetSubscribed;
      let entry: SocialSubscription | null = null;
      if (!targetSubscribed) {
        delete userSubs[channelUid];
        subscribed = false;
      } else {
        entry = {
          channelUid,
          channelName: cleanText(body.channelName || userSubs[channelUid]?.channelName || 'Channel', 80) || 'Channel',
          channelAvatar: cleanMediaUrl(body.channelAvatar) || undefined,
          notifyMode: userSubs[channelUid]?.notifyMode || 'all',
          subscribedAtMs: userSubs[channelUid]?.subscribedAtMs || Date.now(),
        };
        userSubs[channelUid] = entry;
        subscribed = true;
      }
      store.subscriptions[user.uid] = userSubs;
      // Quietly attribute newly added subscriber to any active subscriber campaign for this channel
      if (subscribed && !wasSubscribed) {
        const now = Date.now();
        for (const c of getActivePromotions()) {
          if (c.goal === 'subscribers' && c.ownerUid === channelUid) {
            c.subsGained += 1;
            c.updatedAtMs = now;
          }
        }
      }
      saveStore();
      res.json({
        ok: true,
        subscribed,
        subscribersCount: countSubscribersForChannel(channelUid),
        subscription: entry,
      });
    });

    // Authenticated update subscription notifyMode
    app.patch('/api/social/subscriptions/:channelUid', deps.rateLimit(40), async (req, res) => {
      let user: SocialVerifiedUser;
      try {
        user = await deps.verifyFirebaseIdToken(req.headers.authorization);
      } catch (err) {
        res.status(401).json({ error: err instanceof Error ? err.message : 'Please sign in first.' });
        return;
      }
      const channelUid = String(req.params.channelUid || '').trim();
      if (!SAFE_ID_RE.test(channelUid)) {
        res.status(400).json({ error: 'Invalid channel ID.' });
        return;
      }
      const rawMode = String((req.body as { notifyMode?: string } | undefined)?.notifyMode || '');
      const notifyMode: 'all' | 'personalized' | 'none' =
        rawMode === 'none' ? 'none' : rawMode === 'personalized' ? 'personalized' : 'all';
      const userSubs = store.subscriptions[user.uid];
      if (!userSubs || !userSubs[channelUid]) {
        res.status(404).json({ error: 'Subscription not found.' });
        return;
      }
      userSubs[channelUid].notifyMode = notifyMode;
      saveStore();
      res.json({ ok: true, notifyMode });
    });

    // Public viral engagement stats map for smart feed ranking.
    // Active creator campaigns blend invisibly into velocity24h so viewers never see any promotion markers.
    app.get('/api/viral/scores', deps.rateLimit(120), (_req, res) => {
      const now = Date.now();
      const cutoff24h = now - 24 * 3_600_000;
      const { videoBoost, channelBoost } = getPromoBoostMaps();
      const stats: Record<
        string,
        {
          impressions: number;
          clicks: number;
          ctr: number;
          totalWatchSec: number;
          watchSamples: number;
          completions: number;
          completionRate: number;
          earlySkips: number;
          shares: number;
          saves: number;
          velocity24h: number;
        }
      > = {};
      for (const [videoId, s] of Object.entries(store.engagement)) {
        if (!s) continue;
        const recent = Array.isArray(s.recentEvents) ? s.recentEvents : [];
        let velocity24h = 0;
        for (const ev of recent) {
          if (ev.t >= cutoff24h) {
            if (ev.k === 'share') velocity24h += 3;
            else if (ev.k === 'complete') velocity24h += 2.5;
            else if (ev.k === 'save') velocity24h += 2;
            else velocity24h += 1;
          }
        }
        const directBoost = videoBoost.get(videoId) || 0;
        const ownerUid = deps.getVideoOwnerUid ? deps.getVideoOwnerUid(videoId) : null;
        const ownerBoost = ownerUid ? channelBoost.get(ownerUid) || 0 : 0;
        const silentBoost = Math.max(directBoost, ownerBoost);

        const impressions = Number(s.impressions || 0);
        const clicks = Number(s.clicks || 0);
        const watchSamples = Number(s.watchSamples || 0);
        const completions = Number(s.completions || 0);
        stats[videoId] = {
          impressions,
          clicks,
          ctr: impressions >= 5 ? Math.min(1, clicks / impressions) : 0,
          totalWatchSec: Math.round(Number(s.totalWatchSec || 0)),
          watchSamples,
          completions,
          completionRate: watchSamples > 0 ? Math.min(1, completions / watchSamples) : 0,
          earlySkips: Number(s.earlySkips || 0),
          shares: Number(s.shares || 0),
          saves: Number(s.saves || 0),
          velocity24h: Math.round((velocity24h + silentBoost) * 10) / 10,
        };
      }
      // Ensure brand-new videos with zero engagement yet still receive their ranking boost immediately
      for (const [videoId, boost] of videoBoost.entries()) {
        if (!stats[videoId]) {
          stats[videoId] = {
            impressions: 0,
            clicks: 0,
            ctr: 0,
            totalWatchSec: 0,
            watchSamples: 0,
            completions: 0,
            completionRate: 0,
            earlySkips: 0,
            shares: 0,
            saves: 0,
            velocity24h: boost,
          };
        }
      }
      res.json({ ok: true, stats });
    });

    // Lightweight batched viral engagement event ingestion (guest or signed-in)
    app.post('/api/viral/event', deps.rateLimit(120), (req, res) => {
      const body = (req.body || {}) as {
        events?: Array<{
          videoId?: string;
          type?: string;
          watchSec?: number;
        }>;
      };
      const events = Array.isArray(body.events) ? body.events.slice(0, 30) : [];
      if (events.length === 0) {
        res.status(400).json({ error: 'No events supplied.' });
        return;
      }
      const now = Date.now();
      const cutoff48h = now - 48 * 3_600_000;
      const clientIp = getReqIp(req);
      const clientUa = String(req.headers['user-agent'] || '').slice(0, 80);
      const clientSig = crypto.createHash('sha256').update(`${clientIp}|${clientUa}`).digest('hex').slice(0, 12);
      const activePromos = getActivePromotions();
      let accepted = 0;

      const dedupeWindows: Record<string, number> = {
        impression: 15_000,
        click: 60_000,
        share: 30_000,
        save: 30_000,
        complete: 120_000,
        skip: 30_000,
      };

      for (const raw of events) {
        const videoId = String(raw?.videoId || '').trim();
        if (!SAFE_ID_RE.test(videoId)) continue;
        const type = String(raw?.type || '');
        if (!dedupeWindows[type] && type !== 'watch') continue;

        if (dedupeWindows[type]) {
          const dk = `${clientSig}:${videoId}:${type}`;
          const lastAt = viralDedupeCache.get(dk) || 0;
          if (now - lastAt < dedupeWindows[type]) {
            continue;
          }
          viralDedupeCache.set(dk, now);
          if (viralDedupeCache.size > 15_000) {
            const cutoff = now - 180_000;
            for (const [k, ts] of viralDedupeCache.entries()) {
              if (ts < cutoff) viralDedupeCache.delete(k);
            }
          }
        }

        const entry = ensureEngagement(videoId);

        if (type === 'impression') {
          entry.impressions += 1;
        } else if (type === 'click') {
          entry.clicks += 1;
          entry.recentEvents.push({ t: now, k: 'click' });
        } else if (type === 'watch') {
          const sec = Math.max(0, Math.min(3600, Number(raw?.watchSec || 0)));
          if (sec >= 3) {
            entry.totalWatchSec += sec;
            entry.watchSamples += 1;
            entry.recentEvents.push({ t: now, k: 'watch' });
          }
        } else if (type === 'complete') {
          entry.completions += 1;
          if (entry.watchSamples < entry.completions) entry.watchSamples = entry.completions;
          entry.recentEvents.push({ t: now, k: 'complete' });
        } else if (type === 'skip') {
          entry.earlySkips += 1;
        } else if (type === 'share') {
          entry.shares += 1;
          entry.recentEvents.push({ t: now, k: 'share' });
        } else if (type === 'save') {
          entry.saves += 1;
          entry.recentEvents.push({ t: now, k: 'save' });
        } else {
          continue;
        }

        // Track delivery silently against matching active campaigns
        if (activePromos.length > 0 && (type === 'impression' || type === 'click')) {
          const ownerUid = deps.getVideoOwnerUid ? deps.getVideoOwnerUid(videoId) : null;
          for (const c of activePromos) {
            if (c.status !== 'active') continue;
            const matched =
              (c.targetVideoId && c.targetVideoId === videoId) ||
              (c.goal === 'subscribers' && ownerUid && ownerUid === c.ownerUid);
            if (!matched) continue;
            if (type === 'impression') {
              c.deliveredImpressions += 1;
              c.updatedAtMs = now;
              if (c.deliveredImpressions >= c.targetImpressions) {
                c.status = 'completed';
                c.completedAtMs = now;
              }
            } else if (type === 'click') {
              c.clicks += 1;
              c.updatedAtMs = now;
            }
          }
        }

        if (entry.recentEvents.length > 140) {
          entry.recentEvents = entry.recentEvents.filter((e) => e.t >= cutoff48h).slice(-120);
        }
        entry.updatedAtMs = now;
        accepted += 1;
      }

      if (accepted > 0) scheduleSaveStore();
      res.json({ ok: true, accepted });
    });

    // Cross-device persistence for completed Super Admin announcement videos (no Firestore rules edits needed)
    app.get('/api/social/seen-announcements', deps.rateLimit(60), async (req, res) => {
      let user: SocialVerifiedUser;
      try {
        user = await deps.verifyFirebaseIdToken(req.headers.authorization);
      } catch {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }
      res.json({ ok: true, videoIds: store.seenAnnouncements[user.uid] || [] });
    });

    app.post('/api/social/seen-announcements', deps.rateLimit(60), async (req, res) => {
      let user: SocialVerifiedUser;
      try {
        user = await deps.verifyFirebaseIdToken(req.headers.authorization);
      } catch {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }
      const videoId = String((req.body as { videoId?: string } | undefined)?.videoId || '').trim();
      if (!SAFE_ID_RE.test(videoId)) {
        res.status(400).json({ error: 'Invalid video ID.' });
        return;
      }
      const prev = Array.isArray(store.seenAnnouncements[user.uid]) ? store.seenAnnouncements[user.uid] : [];
      if (!prev.includes(videoId)) {
        store.seenAnnouncements[user.uid] = [...prev.slice(-199), videoId];
        saveStore();
      }
      res.json({ ok: true, videoIds: store.seenAnnouncements[user.uid] });
    });

    // =========================================================================
    // PRIVATE CREATOR PROMOTIONS (Studio-only & Admin-only — never public!)
    // =========================================================================

    // Authenticated creator fetches payment numbers & package definitions
    app.get('/api/promotions/config', deps.rateLimit(60), async (req, res) => {
      try {
        await deps.verifyFirebaseIdToken(req.headers.authorization);
      } catch (err) {
        res.status(401).json({ error: err instanceof Error ? err.message : 'Please sign in first.' });
        return;
      }
      res.json({
        ok: true,
        config: store.promotionConfig,
        packages: Object.values(PROMOTION_PACKAGES).map(({ id, label, amountBdt, targetImpressions }) => ({
          id,
          label,
          amountBdt,
          targetImpressions,
        })),
      });
    });

    // Authenticated creator fetches ONLY their own campaigns
    app.get('/api/promotions/me', deps.rateLimit(60), async (req, res) => {
      let user: SocialVerifiedUser;
      try {
        user = await deps.verifyFirebaseIdToken(req.headers.authorization);
      } catch (err) {
        res.status(401).json({ error: err instanceof Error ? err.message : 'Please sign in first.' });
        return;
      }
      const campaigns = Object.values(store.promotions)
        .filter((c) => c && c.ownerUid === user.uid)
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      res.json({ ok: true, campaigns });
    });

    // Authenticated creator submits a new manual-payment promotion request
    app.post('/api/promotions', deps.rateLimit(25), async (req, res) => {
      let user: SocialVerifiedUser;
      try {
        user = await deps.verifyFirebaseIdToken(req.headers.authorization);
      } catch (err) {
        res.status(401).json({ error: err instanceof Error ? err.message : 'Please sign in first.' });
        return;
      }
      if (!store.promotionConfig.enabled) {
        res.status(503).json({ error: 'Promotions are temporarily paused by admin.' });
        return;
      }

      const body = (req.body || {}) as {
        goal?: string;
        targetVideoId?: string;
        targetVideoTitle?: string;
        channelName?: string;
        packageId?: string;
        paymentMethod?: string;
        senderPhone?: string;
        trxId?: string;
      };

      const goal: PromotionGoal = body.goal === 'subscribers' ? 'subscribers' : 'video_views';
      const rawPkg = String(body.packageId || '') as PromotionPackageId;
      const pkg = PROMOTION_PACKAGES[rawPkg];
      if (!pkg) {
        res.status(400).json({ error: 'Please select a valid promotion package.' });
        return;
      }

      const targetVideoId = String(body.targetVideoId || '').trim();
      if (goal === 'video_views') {
        if (!SAFE_ID_RE.test(targetVideoId)) {
          res.status(400).json({ error: 'Please select one of your public videos to promote.' });
          return;
        }
        const knownOwner = deps.getVideoOwnerUid ? deps.getVideoOwnerUid(targetVideoId) : null;
        if (knownOwner && knownOwner !== user.uid && !user.isAdmin) {
          res.status(403).json({ error: 'You can only promote your own videos.' });
          return;
        }
      } else if (targetVideoId && !SAFE_ID_RE.test(targetVideoId)) {
        res.status(400).json({ error: 'Invalid featured video selection.' });
        return;
      }

      const rawMethod = String(body.paymentMethod || '').toLowerCase();
      if (rawMethod !== 'bkash' && rawMethod !== 'nagad' && rawMethod !== 'rocket') {
        res.status(400).json({ error: 'Select bKash, Nagad, or Rocket.' });
        return;
      }
      const paymentMethod = rawMethod as PromotionPaymentMethod;

      const senderPhone = normalizePromoPhone(String(body.senderPhone || ''));
      if (!senderPhone) {
        res.status(400).json({ error: 'Enter a valid Bangladesh sender mobile number (01XXXXXXXXX).' });
        return;
      }

      const trxId = String(body.trxId || '')
        .trim()
        .toUpperCase()
        .replace(/\s+/g, '');
      if (!/^[A-Z0-9\-_]{6,32}$/.test(trxId)) {
        res.status(400).json({ error: 'Enter a valid Transaction ID (6-32 alphanumeric characters).' });
        return;
      }

      // Prevent reusing the same Transaction ID across non-rejected campaigns
      const duplicate = Object.values(store.promotions).find(
        (c) => c && c.status !== 'rejected' && c.trxId.toUpperCase() === trxId
      );
      if (duplicate) {
        res.status(409).json({ error: 'This Transaction ID has already been submitted.' });
        return;
      }

      const now = Date.now();
      const promoId = `prm-${now.toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
      const campaign: PromotionCampaign = {
        promoId,
        ownerUid: user.uid,
        channelName: cleanText(body.channelName || 'Creator', 80) || 'Creator',
        goal,
        targetVideoId: SAFE_ID_RE.test(targetVideoId) ? targetVideoId : '',
        targetVideoTitle: cleanText(
          body.targetVideoTitle || (goal === 'subscribers' ? 'Channel Growth' : 'Selected Video'),
          140
        ),
        packageId: pkg.id,
        amountBdt: pkg.amountBdt,
        targetImpressions: pkg.targetImpressions,
        deliveredImpressions: 0,
        clicks: 0,
        subsGained: 0,
        paymentMethod,
        senderPhone,
        trxId,
        status: 'pending',
        adminNote: '',
        createdAtMs: now,
        updatedAtMs: now,
      };
      store.promotions[promoId] = campaign;
      saveStore();
      res.status(201).json({ ok: true, campaign });
    });

    // Authenticated owner toggles Pause/Resume on their approved campaign
    app.patch('/api/promotions/:promoId/toggle', deps.rateLimit(30), async (req, res) => {
      let user: SocialVerifiedUser;
      try {
        user = await deps.verifyFirebaseIdToken(req.headers.authorization);
      } catch (err) {
        res.status(401).json({ error: err instanceof Error ? err.message : 'Please sign in first.' });
        return;
      }
      const promoId = String(req.params.promoId || '').trim();
      const campaign = store.promotions[promoId];
      if (!campaign || campaign.ownerUid !== user.uid) {
        res.status(404).json({ error: 'Campaign not found.' });
        return;
      }
      if (campaign.status !== 'active' && campaign.status !== 'paused') {
        res.status(400).json({ error: 'Only active or paused campaigns can be toggled.' });
        return;
      }
      if (campaign.deliveredImpressions >= campaign.targetImpressions) {
        campaign.status = 'completed';
        campaign.completedAtMs = Date.now();
      } else {
        campaign.status = campaign.status === 'active' ? 'paused' : 'active';
      }
      campaign.updatedAtMs = Date.now();
      saveStore();
      res.json({ ok: true, campaign });
    });

    // Admin: list all promotion campaigns + config + summary totals
    app.get('/api/admin/promotions', deps.rateLimit(60), async (req, res) => {
      const admin = await requireAdmin(req.headers.authorization);
      if (!admin) {
        res.status(403).json({ error: 'Admin access required.' });
        return;
      }
      const all = Object.values(store.promotions).sort((a, b) => {
        if (a.status === 'pending' && b.status !== 'pending') return -1;
        if (b.status === 'pending' && a.status !== 'pending') return 1;
        return b.createdAtMs - a.createdAtMs;
      });
      const summary = {
        pending: 0,
        active: 0,
        paused: 0,
        completed: 0,
        rejected: 0,
        revenueBdt: 0,
      };
      for (const c of all) {
        if (c.status === 'pending') summary.pending += 1;
        else if (c.status === 'active') {
          summary.active += 1;
          summary.revenueBdt += c.amountBdt;
        } else if (c.status === 'paused') {
          summary.paused += 1;
          summary.revenueBdt += c.amountBdt;
        } else if (c.status === 'completed') {
          summary.completed += 1;
          summary.revenueBdt += c.amountBdt;
        } else if (c.status === 'rejected') {
          summary.rejected += 1;
        }
      }
      res.json({ ok: true, campaigns: all, config: store.promotionConfig, summary });
    });

    // Admin: update payment receiver numbers and global enable toggle
    app.patch('/api/admin/promotions/config', deps.rateLimit(30), async (req, res) => {
      const admin = await requireAdmin(req.headers.authorization);
      if (!admin) {
        res.status(403).json({ error: 'Admin access required.' });
        return;
      }
      const body = (req.body || {}) as {
        enabled?: boolean;
        bkashNumber?: string;
        nagadNumber?: string;
        rocketNumber?: string;
      };
      const prev = { ...store.promotionConfig };
      store.promotionConfig = {
        enabled: typeof body.enabled === 'boolean' ? body.enabled : prev.enabled,
        bkashNumber:
          typeof body.bkashNumber === 'string' ? cleanText(body.bkashNumber, 24) : prev.bkashNumber,
        nagadNumber:
          typeof body.nagadNumber === 'string' ? cleanText(body.nagadNumber, 24) : prev.nagadNumber,
        rocketNumber:
          typeof body.rocketNumber === 'string' ? cleanText(body.rocketNumber, 24) : prev.rocketNumber,
        updatedAtMs: Date.now(),
      };
      saveStore();
      deps.appendAudit?.({
        actorId: admin.id,
        actorRole: admin.role,
        actorLabel: admin.label,
        action: 'promotion.config_update',
        targetType: 'promotion_config',
        targetId: 'global',
        previousValue: `enabled=${prev.enabled}`,
        newValue: `enabled=${store.promotionConfig.enabled}`,
        ip: getReqIp(req),
        status: 'success',
      });
      res.json({ ok: true, config: store.promotionConfig });
    });

    // Admin: approve, pause, resume, complete, or reject a promotion campaign
    app.patch('/api/admin/promotions/:promoId', deps.rateLimit(40), async (req, res) => {
      const admin = await requireAdmin(req.headers.authorization);
      if (!admin) {
        res.status(403).json({ error: 'Admin access required.' });
        return;
      }
      const promoId = String(req.params.promoId || '').trim();
      const campaign = store.promotions[promoId];
      if (!campaign) {
        res.status(404).json({ error: 'Campaign not found.' });
        return;
      }
      const body = (req.body || {}) as { action?: string; adminNote?: string };
      const action = String(body.action || '').toLowerCase();
      const prevStatus = campaign.status;
      const now = Date.now();

      if (action === 'approve' || action === 'resume') {
        campaign.status = campaign.deliveredImpressions >= campaign.targetImpressions ? 'completed' : 'active';
        if (!campaign.reviewedAtMs) campaign.reviewedAtMs = now;
        if (campaign.status === 'completed' && !campaign.completedAtMs) campaign.completedAtMs = now;
      } else if (action === 'pause') {
        campaign.status = 'paused';
      } else if (action === 'reject') {
        campaign.status = 'rejected';
        campaign.reviewedAtMs = now;
      } else if (action === 'complete') {
        campaign.status = 'completed';
        campaign.completedAtMs = now;
      } else {
        res.status(400).json({ error: 'Invalid review action.' });
        return;
      }

      if (typeof body.adminNote === 'string') {
        campaign.adminNote = cleanText(body.adminNote, 240);
      }
      campaign.updatedAtMs = now;
      saveStore();
      deps.appendAudit?.({
        actorId: admin.id,
        actorRole: admin.role,
        actorLabel: admin.label,
        action: `promotion.${action}`,
        targetType: 'promotion',
        targetId: promoId,
        previousValue: prevStatus,
        newValue: `${campaign.status}${campaign.adminNote ? ` (${campaign.adminNote})` : ''}`,
        ip: getReqIp(req),
        status: 'success',
      });
      res.json({ ok: true, campaign });
    });
  };

  return { registerRoutes, countSubscribersForChannel };
}
