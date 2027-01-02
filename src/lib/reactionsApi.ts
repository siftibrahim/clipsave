import type { User } from 'firebase/auth';
import {
  doc,
  getDoc,
  increment,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { db } from './firebase';
import {
  isPositiveReaction,
  parsePostReaction,
  parseVideoReaction,
  type PostReactionType,
  type VideoReactionType,
} from './reactions';

export interface VideoReactionResult {
  reaction: VideoReactionType | null;
  likesCount?: number;
  dislikesCount?: number;
  deltaLikes: number;
  deltaDislikes: number;
  addedLike: boolean;
}

export interface CommentLikeResult {
  liked: boolean;
  likesCount?: number;
  deltaLikes: number;
}

export interface PostReactionResult {
  reaction: PostReactionType | null;
  likesCount?: number;
  deltaLikes: number;
}

function getErrCode(err: unknown): string {
  if (typeof err === 'object' && err && 'code' in err) {
    return String((err as { code?: unknown }).code || '');
  }
  return '';
}

function toSafeCount(raw: unknown): number {
  const n = Number(raw || 0);
  return Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;
}

/**
 * Atomically updates videos/{videoId}/likes/{uid} and videos/{videoId} counters
 * using writeBatch + increment() to avoid transaction contention with concurrent
 * views / watchSeconds writes over mobile long-polling connections.
 */
export async function toggleVideoReactionAtomic(
  user: User,
  videoId: string,
  kind: VideoReactionType,
  fallbackCounts?: { likesCount: number; dislikesCount: number }
): Promise<VideoReactionResult> {
  const vRef = doc(db, 'videos', videoId);
  const rRef = doc(db, 'videos', videoId, 'likes', user.uid);

  const attempt = async (): Promise<VideoReactionResult> => {
    const rSnap = await getDoc(rRef);
    const prevSrv: VideoReactionType | null = rSnap.exists()
      ? parseVideoReaction(rSnap.data().reaction)
      : null;
    const prevIsPos = isPositiveReaction(prevSrv);
    const prevIsDislike = prevSrv === 'dislike';

    const nextReaction: VideoReactionType | null = prevSrv === kind ? null : kind;
    const nextIsPos = isPositiveReaction(nextReaction);
    const nextIsDislike = nextReaction === 'dislike';

    const deltaLikes = (nextIsPos ? 1 : 0) - (prevIsPos ? 1 : 0);
    const deltaDislikes = (nextIsDislike ? 1 : 0) - (prevIsDislike ? 1 : 0);

    let effectiveDeltaLikes = deltaLikes;
    let effectiveDeltaDislikes = deltaDislikes;
    let knownLikes = fallbackCounts ? toSafeCount(fallbackCounts.likesCount) : undefined;
    let knownDislikes = fallbackCounts ? toSafeCount(fallbackCounts.dislikesCount) : undefined;

    if (deltaLikes < 0 || deltaDislikes < 0) {
      const vSnap = await getDoc(vRef);
      if (vSnap.exists()) {
        const vData = vSnap.data() as Record<string, unknown>;
        const curLikes = toSafeCount(vData.likesCount);
        const curDislikes = toSafeCount(vData.dislikesCount);
        knownLikes = curLikes;
        knownDislikes = curDislikes;
        if (deltaLikes < 0 && curLikes === 0) effectiveDeltaLikes = 0;
        if (deltaDislikes < 0 && curDislikes === 0) effectiveDeltaDislikes = 0;
      }
    }

    const batch = writeBatch(db);
    if (nextReaction === null) {
      batch.delete(rRef);
    } else {
      batch.set(rRef, {
        uid: user.uid,
        reaction: nextReaction,
        likedAt: serverTimestamp(),
      });
    }

    if (effectiveDeltaLikes !== 0 || effectiveDeltaDislikes !== 0) {
      const patch: Record<string, unknown> = { updatedAt: serverTimestamp() };
      if (effectiveDeltaLikes !== 0) patch.likesCount = increment(effectiveDeltaLikes);
      if (effectiveDeltaDislikes !== 0) patch.dislikesCount = increment(effectiveDeltaDislikes);
      batch.update(vRef, patch);
    }

    await batch.commit();

    const likesCount = knownLikes !== undefined ? Math.max(0, knownLikes + effectiveDeltaLikes) : undefined;
    const dislikesCount =
      knownDislikes !== undefined ? Math.max(0, knownDislikes + effectiveDeltaDislikes) : undefined;

    return {
      reaction: nextReaction,
      likesCount,
      dislikesCount,
      deltaLikes: effectiveDeltaLikes,
      deltaDislikes: effectiveDeltaDislikes,
      addedLike: !prevIsPos && nextIsPos,
    };
  };

  try {
    return await attempt();
  } catch (err) {
    const code = getErrCode(err);
    if (code === 'permission-denied' || code === 'aborted' || code === 'failed-precondition') {
      if (code === 'permission-denied') {
        await user.getIdToken(true).catch(() => {});
      }
      return await attempt();
    }
    throw err;
  }
}

/**
 * Atomically toggles a comment like using writeBatch + increment().
 */
export async function toggleCommentLikeAtomic(
  user: User,
  videoId: string,
  commentId: string,
  fallbackLikes?: number
): Promise<CommentLikeResult> {
  const cRef = doc(db, 'videos', videoId, 'comments', commentId);
  const lRef = doc(db, 'videos', videoId, 'comments', commentId, 'likes', user.uid);

  const attempt = async (): Promise<CommentLikeResult> => {
    const lSnap = await getDoc(lRef);
    const hadLike = lSnap.exists();
    const liked = !hadLike;
    let deltaLikes = liked ? 1 : -1;
    let knownLikes = fallbackLikes !== undefined ? toSafeCount(fallbackLikes) : undefined;

    if (deltaLikes < 0) {
      const cSnap = await getDoc(cRef);
      if (cSnap.exists()) {
        const curLikes = toSafeCount(cSnap.data().likesCount);
        knownLikes = curLikes;
        if (curLikes === 0) deltaLikes = 0;
      }
    }

    const batch = writeBatch(db);
    if (liked) {
      batch.set(lRef, { uid: user.uid, likedAt: serverTimestamp() });
    } else {
      batch.delete(lRef);
    }

    if (deltaLikes !== 0) {
      batch.update(cRef, {
        likesCount: increment(deltaLikes),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();

    return {
      liked,
      likesCount: knownLikes !== undefined ? Math.max(0, knownLikes + deltaLikes) : undefined,
      deltaLikes,
    };
  };

  try {
    return await attempt();
  } catch (err) {
    const code = getErrCode(err);
    if (code === 'permission-denied' || code === 'aborted' || code === 'failed-precondition') {
      if (code === 'permission-denied') {
        await user.getIdToken(true).catch(() => {});
      }
      return await attempt();
    }
    throw err;
  }
}

/**
 * Atomically toggles/switches a community post reaction using writeBatch + increment().
 */
export async function togglePostReactionAtomic(
  user: User,
  postId: string,
  kind: PostReactionType,
  fallbackLikes?: number
): Promise<PostReactionResult> {
  const pRef = doc(db, 'communityPosts', postId);
  const lRef = doc(db, 'communityPosts', postId, 'likes', user.uid);

  const attempt = async (): Promise<PostReactionResult> => {
    const lSnap = await getDoc(lRef);
    const prevSrv = lSnap.exists() ? parsePostReaction(lSnap.data().reaction) : null;
    const nextReaction: PostReactionType | null = prevSrv === kind ? null : kind;
    let deltaLikes = (nextReaction ? 1 : 0) - (prevSrv ? 1 : 0);
    let knownLikes = fallbackLikes !== undefined ? toSafeCount(fallbackLikes) : undefined;

    if (deltaLikes < 0) {
      const pSnap = await getDoc(pRef);
      if (pSnap.exists()) {
        const curLikes = toSafeCount(pSnap.data().likesCount);
        knownLikes = curLikes;
        if (curLikes === 0) deltaLikes = 0;
      }
    }

    const batch = writeBatch(db);
    if (nextReaction === null) {
      batch.delete(lRef);
    } else {
      batch.set(lRef, {
        uid: user.uid,
        reaction: nextReaction,
        likedAt: serverTimestamp(),
      });
    }

    if (deltaLikes !== 0) {
      batch.update(pRef, { likesCount: increment(deltaLikes) });
    }

    await batch.commit();

    return {
      reaction: nextReaction,
      likesCount: knownLikes !== undefined ? Math.max(0, knownLikes + deltaLikes) : undefined,
      deltaLikes,
    };
  };

  try {
    return await attempt();
  } catch (err) {
    const code = getErrCode(err);
    if (code === 'permission-denied' || code === 'aborted' || code === 'failed-precondition') {
      if (code === 'permission-denied') {
        await user.getIdToken(true).catch(() => {});
      }
      return await attempt();
    }
    throw err;
  }
}
