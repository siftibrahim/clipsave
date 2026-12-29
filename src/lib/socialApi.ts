import { auth } from './firebase';
import type { LiveChatMessage, SubscriptionEntry, VideoComment } from '../types/media';

async function getOptionalAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (auth.currentUser) {
    try {
      const token = await auth.currentUser.getIdToken();
      headers.Authorization = `Bearer ${token}`;
    } catch {
      // ignore
    }
  }
  return headers;
}

async function getRequiredAuthHeaders(): Promise<Record<string, string>> {
  if (!auth.currentUser) throw new Error('Please sign in first.');
  const token = await auth.currentUser.getIdToken();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

export async function fetchServerComments(videoId: string): Promise<VideoComment[]> {
  try {
    const resp = await fetch(`/api/social/comments/${encodeURIComponent(videoId)}`);
    if (!resp.ok) return [];
    const data = (await resp.json()) as { comments?: VideoComment[] };
    return Array.isArray(data.comments) ? data.comments : [];
  } catch {
    return [];
  }
}

export async function postServerComment(
  videoId: string,
  payload: {
    commentId: string;
    parentId?: string;
    authorName: string;
    authorAvatar?: string;
    text: string;
  }
): Promise<VideoComment> {
  const headers = await getRequiredAuthHeaders();
  const resp = await fetch(`/api/social/comments/${encodeURIComponent(videoId)}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = (await resp.json().catch(() => ({}))) as { comment?: VideoComment; error?: string };
  if (!resp.ok || !data.comment) {
    throw new Error(data.error || 'Could not save comment.');
  }
  return data.comment;
}

export async function toggleServerCommentLike(
  videoId: string,
  commentId: string
): Promise<{ liked: boolean; likesCount: number }> {
  const headers = await getRequiredAuthHeaders();
  const resp = await fetch(
    `/api/social/comments/${encodeURIComponent(videoId)}/${encodeURIComponent(commentId)}/like`,
    { method: 'POST', headers }
  );
  const data = (await resp.json().catch(() => ({}))) as {
    liked?: boolean;
    likesCount?: number;
    error?: string;
  };
  if (!resp.ok) throw new Error(data.error || 'Could not like comment.');
  return { liked: Boolean(data.liked), likesCount: Number(data.likesCount || 0) };
}

export async function toggleServerCommentHeart(
  videoId: string,
  commentId: string
): Promise<{ hearted: boolean }> {
  const headers = await getRequiredAuthHeaders();
  const resp = await fetch(
    `/api/social/comments/${encodeURIComponent(videoId)}/${encodeURIComponent(commentId)}/heart`,
    { method: 'POST', headers }
  );
  const data = (await resp.json().catch(() => ({}))) as { hearted?: boolean; error?: string };
  if (!resp.ok) throw new Error(data.error || 'Could not update comment.');
  return { hearted: Boolean(data.hearted) };
}

export async function deleteServerComment(videoId: string, commentId: string): Promise<void> {
  const headers = await getRequiredAuthHeaders();
  await fetch(`/api/social/comments/${encodeURIComponent(videoId)}/${encodeURIComponent(commentId)}`, {
    method: 'DELETE',
    headers,
  }).catch(() => {});
}

export async function fetchServerLiveChat(streamId: string): Promise<LiveChatMessage[]> {
  try {
    const resp = await fetch(`/api/social/live-chat/${encodeURIComponent(streamId)}`);
    if (!resp.ok) return [];
    const data = (await resp.json()) as { messages?: LiveChatMessage[] };
    return Array.isArray(data.messages) ? data.messages : [];
  } catch {
    return [];
  }
}

export async function postServerLiveChat(
  streamId: string,
  payload: {
    msgId: string;
    authorName: string;
    authorAvatar?: string;
    text: string;
  }
): Promise<LiveChatMessage> {
  const headers = await getRequiredAuthHeaders();
  const resp = await fetch(`/api/social/live-chat/${encodeURIComponent(streamId)}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = (await resp.json().catch(() => ({}))) as { message?: LiveChatMessage; error?: string };
  if (!resp.ok || !data.message) {
    throw new Error(data.error || 'Could not send message.');
  }
  return data.message;
}

export async function fetchServerSubscriptions(): Promise<SubscriptionEntry[]> {
  if (!auth.currentUser) return [];
  try {
    const headers = await getRequiredAuthHeaders();
    const resp = await fetch('/api/social/subscriptions', { headers });
    if (!resp.ok) return [];
    const data = (await resp.json()) as { subscriptions?: SubscriptionEntry[] };
    return Array.isArray(data.subscriptions) ? data.subscriptions : [];
  } catch {
    return [];
  }
}

export async function fetchServerChannelSubStats(
  channelUid: string
): Promise<{ subscribersCount: number; subscribed: boolean }> {
  try {
    const headers = await getOptionalAuthHeaders();
    const resp = await fetch(`/api/social/channels/${encodeURIComponent(channelUid)}/stats`, {
      headers,
    });
    if (!resp.ok) return { subscribersCount: 0, subscribed: false };
    const data = (await resp.json()) as { subscribersCount?: number; subscribed?: boolean };
    return {
      subscribersCount: Number(data.subscribersCount || 0),
      subscribed: Boolean(data.subscribed),
    };
  } catch {
    return { subscribersCount: 0, subscribed: false };
  }
}

export async function toggleServerSubscription(payload: {
  channelUid: string;
  channelName: string;
  channelAvatar?: string;
  desiredSubscribed?: boolean;
}): Promise<{
  subscribed: boolean;
  subscribersCount: number;
  subscription: SubscriptionEntry | null;
}> {
  const headers = await getRequiredAuthHeaders();
  const resp = await fetch('/api/social/subscriptions/toggle', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = (await resp.json().catch(() => ({}))) as {
    subscribed?: boolean;
    subscribersCount?: number;
    subscription?: SubscriptionEntry | null;
    error?: string;
  };
  if (!resp.ok) throw new Error(data.error || 'Subscription failed.');
  return {
    subscribed: Boolean(data.subscribed),
    subscribersCount: Number(data.subscribersCount || 0),
    subscription: data.subscription || null,
  };
}

export async function deleteServerLiveChat(streamId: string, msgId: string): Promise<void> {
  const headers = await getRequiredAuthHeaders();
  await fetch(`/api/social/live-chat/${encodeURIComponent(streamId)}/${encodeURIComponent(msgId)}`, {
    method: 'DELETE',
    headers,
  }).catch(() => {});
}

export async function updateServerSubscriptionNotifyMode(
  channelUid: string,
  notifyMode: 'all' | 'personalized' | 'none'
): Promise<void> {
  const headers = await getRequiredAuthHeaders();
  await fetch(`/api/social/subscriptions/${encodeURIComponent(channelUid)}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ notifyMode }),
  }).catch(() => {});
}

export async function fetchChannelSubscribersForNotify(
  channelUid: string
): Promise<{ uid: string; notifyMode: 'all' | 'personalized' | 'none' }[]> {
  try {
    const headers = await getRequiredAuthHeaders();
    const resp = await fetch(`/api/social/channels/${encodeURIComponent(channelUid)}/subscribers`, {
      headers,
    });
    if (!resp.ok) return [];
    const data = (await resp.json()) as {
      subscribers?: { uid?: string; notifyMode?: string }[];
    };
    if (!Array.isArray(data.subscribers)) return [];
    return data.subscribers
      .filter((s) => typeof s.uid === 'string' && s.uid.length > 0)
      .map((s) => ({
        uid: String(s.uid),
        notifyMode:
          s.notifyMode === 'none' ? 'none' : s.notifyMode === 'personalized' ? 'personalized' : 'all',
      }));
  } catch {
    return [];
  }
}
