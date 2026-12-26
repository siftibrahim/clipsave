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

interface SocialStore {
  comments: Record<string, SocialComment[]>; // videoId -> comments
  liveChat: Record<string, SocialLiveChatMessage[]>; // streamId -> messages
  subscriptions: Record<string, Record<string, SocialSubscription>>; // subscriberUid -> channelUid -> entry
}

export interface SocialVerifiedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  isAdmin: boolean;
}

export interface SocialSubsystemDeps {
  dataRoot: string;
  verifyFirebaseIdToken: (authHeader?: string) => Promise<SocialVerifiedUser>;
  rateLimit: (maxPerMinute: number) => RequestHandler;
  getVideoOwnerUid?: (videoId: string) => string | null;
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
        return { comments: {}, liveChat: {}, subscriptions: {} };
      }
      const parsed = JSON.parse(fs.readFileSync(storePath, 'utf8')) as Partial<SocialStore>;
      return {
        comments: parsed && typeof parsed.comments === 'object' && parsed.comments ? parsed.comments : {},
        liveChat: parsed && typeof parsed.liveChat === 'object' && parsed.liveChat ? parsed.liveChat : {},
        subscriptions:
          parsed && typeof parsed.subscriptions === 'object' && parsed.subscriptions ? parsed.subscriptions : {},
      };
    } catch {
      return { comments: {}, liveChat: {}, subscriptions: {} };
    }
  };

  const store: SocialStore = loadStore();

  const saveStore = (): void => {
    fs.mkdirSync(deps.dataRoot, { recursive: true });
    const tmp = `${storePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(store, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, storePath);
  };

  const countSubscribersForChannel = (channelUid: string): number => {
    let count = 0;
    for (const userSubs of Object.values(store.subscriptions)) {
      if (userSubs && userSubs[channelUid]) count += 1;
    }
    return count;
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
      const rawId = String(body.commentId || '').trim();
      const commentId = SAFE_ID_RE.test(rawId)
        ? rawId
        : `c-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
      const rawParent = String(body.parentId || '').trim();
      const parentId = rawParent && SAFE_ID_RE.test(rawParent) ? rawParent : undefined;
      const now = Date.now();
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
      let subscribed = false;
      let entry: SocialSubscription | null = null;
      if (userSubs[channelUid]) {
        delete userSubs[channelUid];
        subscribed = false;
      } else {
        entry = {
          channelUid,
          channelName: cleanText(body.channelName || 'Channel', 80) || 'Channel',
          channelAvatar: cleanMediaUrl(body.channelAvatar) || undefined,
          notifyMode: 'all',
          subscribedAtMs: Date.now(),
        };
        userSubs[channelUid] = entry;
        subscribed = true;
      }
      store.subscriptions[user.uid] = userSubs;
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
  };

  return { registerRoutes, countSubscribersForChannel };
}
