import type { Server as HttpServer } from 'node:http';
import crypto from 'node:crypto';
import { WebSocket, WebSocketServer } from 'ws';

export interface LiveChatWire {
  msgId: string;
  streamId: string;
  authorUid: string;
  authorName: string;
  authorAvatar?: string;
  text: string;
  isHost?: boolean;
  createdAtMs: number;
}

interface LiveClient {
  id: string;
  ws: WebSocket;
  role: 'host' | 'viewer';
  streamId: string;
  uid: string;
  name: string;
  avatar: string;
  alive: boolean;
  lastReactionAt: number;
  lastChatAt: number;
}

interface LiveRoom {
  streamId: string;
  host: LiveClient | null;
  hostUid: string;
  broadcasting: boolean;
  mode: 'camera' | 'screen' | 'none';
  viewers: Map<string, LiveClient>;
  recentChat: LiveChatWire[];
  chatIds: Set<string>;
}

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{2,128}$/;

function safeSend(ws: WebSocket | undefined | null, payload: unknown): void {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  try {
    ws.send(JSON.stringify(payload));
  } catch {
    // ignore closed/broken socket
  }
}

export interface LiveServerOptions {
  verifyToken?: (authHeader: string) => Promise<{ uid: string; isAdmin?: boolean }>;
  isHostVerified?: (uid: string, isAdmin?: boolean) => boolean;
  onChatPersist?: (msg: LiveChatWire) => void;
}

export function attachLiveStreamingServer(server: HttpServer, options: LiveServerOptions = {}) {
  const wss = new WebSocketServer({
    server,
    path: '/ws/live',
    maxPayload: 256 * 1024, // 256 KB max signaling packet
  });

  const rooms = new Map<string, LiveRoom>();

  const getOrCreateRoom = (streamId: string): LiveRoom => {
    let room = rooms.get(streamId);
    if (!room) {
      room = {
        streamId,
        host: null,
        hostUid: '',
        broadcasting: false,
        mode: 'none',
        viewers: new Map(),
        recentChat: [],
        chatIds: new Set(),
      };
      rooms.set(streamId, room);
    }
    return room;
  };

  const cleanupRoomIfEmpty = (room: LiveRoom) => {
    if (!room.host && room.viewers.size === 0) {
      // Keep chat cache briefly in memory only while active
      if (room.recentChat.length === 0) {
        rooms.delete(room.streamId);
      } else {
        room.broadcasting = false;
        room.mode = 'none';
      }
    }
  };

  const getViewersCount = (room: LiveRoom): number => {
    return room.viewers.size;
  };

  const broadcastToRoom = (room: LiveRoom, payload: unknown, excludeId?: string) => {
    if (room.host && room.host.id !== excludeId) {
      safeSend(room.host.ws, payload);
    }
    room.viewers.forEach((viewer) => {
      if (viewer.id !== excludeId) {
        safeSend(viewer.ws, payload);
      }
    });
  };

  const broadcastRoomState = (room: LiveRoom) => {
    broadcastToRoom(room, {
      type: 'room-state',
      viewersCount: getViewersCount(room),
      hostOnline: Boolean(room.host),
      broadcasting: Boolean(room.host && room.broadcasting),
      mode: room.host ? room.mode : 'none',
    });
  };

  const detachClient = (client: LiveClient | null) => {
    if (!client) return;
    const room = rooms.get(client.streamId);
    if (!room) return;

    if (client.role === 'host' && room.host?.id === client.id) {
      room.host = null;
      room.broadcasting = false;
      room.mode = 'none';
      broadcastRoomState(room);
    } else if (client.role === 'viewer' && room.viewers.has(client.id)) {
      room.viewers.delete(client.id);
      if (room.host) {
        safeSend(room.host.ws, {
          type: 'viewer-left',
          viewerId: client.id,
        });
      }
      broadcastRoomState(room);
    }
    cleanupRoomIfEmpty(room);
  };

  const heartbeat = setInterval(() => {
    wss.clients.forEach((ws) => {
      const ext = ws as WebSocket & { __liveClient?: LiveClient };
      const c = ext.__liveClient;
      if (c) {
        if (!c.alive) {
          detachClient(c);
          ws.terminate();
          return;
        }
        c.alive = false;
      }
      try {
        ws.ping();
      } catch {
        // ignore
      }
    });
  }, 25_000);

  wss.on('close', () => clearInterval(heartbeat));

  wss.on('connection', (ws) => {
    const ext = ws as WebSocket & { __liveClient?: LiveClient };
    ws.on('pong', () => {
      if (ext.__liveClient) ext.__liveClient.alive = true;
    });

    ws.on('close', () => {
      detachClient(ext.__liveClient || null);
      ext.__liveClient = undefined;
    });

    ws.on('error', () => {
      detachClient(ext.__liveClient || null);
      ext.__liveClient = undefined;
    });

    ws.on('message', (raw) => {
      let data: Record<string, unknown>;
      try {
        data = JSON.parse(String(raw || '{}')) as Record<string, unknown>;
      } catch {
        return;
      }
      const msgType = String(data.type || '');

      if (msgType === 'ping') {
        if (ext.__liveClient) ext.__liveClient.alive = true;
        safeSend(ws, { type: 'pong', ts: Date.now() });
        return;
      }

      if (msgType === 'join') {
        void (async () => {
          const streamId = String(data.streamId || '').trim();
          if (!SAFE_ID_RE.test(streamId)) {
            safeSend(ws, { type: 'error', message: 'Invalid stream id.' });
            return;
          }

          // Clean up if socket switched rooms
          if (ext.__liveClient) {
            detachClient(ext.__liveClient);
            ext.__liveClient = undefined;
          }

          const requestedRole = data.role === 'host' ? 'host' : 'viewer';
          const name = String(data.name || 'Viewer').trim().slice(0, 80) || 'Viewer';
          const avatar = String(data.avatar || '').trim().slice(0, 500);
          let uid = String(data.uid || '').trim().slice(0, 128);
          let isVerifiedToken = false;
          let isCallerAdmin = false;

          const token = String(data.token || '').trim();
          if (token && options.verifyToken) {
            try {
              const verified = await options.verifyToken(`Bearer ${token}`);
              uid = verified.uid;
              isCallerAdmin = Boolean(verified.isAdmin);
              isVerifiedToken = true;
            } catch {
              isVerifiedToken = false;
            }
          }

          if (ws.readyState !== WebSocket.OPEN) return;

          const room = getOrCreateRoom(streamId);
          let finalRole: 'host' | 'viewer' = 'viewer';

          if (requestedRole === 'host') {
            const channelAllowed =
              !options.isHostVerified || options.isHostVerified(uid, isCallerAdmin);
            if (!channelAllowed && isVerifiedToken) {
              safeSend(ws, {
                type: 'error',
                code: 'verified_required',
                message: 'Live streaming is only available for verified channels.',
              });
            } else if (isVerifiedToken && (!room.hostUid || room.hostUid === uid)) {
              finalRole = 'host';
              room.hostUid = uid;
            } else if (!options.verifyToken) {
              finalRole = 'host';
            }
          }

          const clientId = crypto.randomUUID().slice(0, 12);
          const client: LiveClient = {
            id: clientId,
            ws,
            role: finalRole,
            streamId,
            uid,
            name,
            avatar: /^(?:\/api\/media\/|https?:\/\/|\/src\/assets\/)/.test(avatar) ? avatar : '',
            alive: true,
            lastReactionAt: 0,
            lastChatAt: 0,
          };
          ext.__liveClient = client;

          if (finalRole === 'host') {
            if (room.host && room.host.id !== clientId) {
              safeSend(room.host.ws, { type: 'replaced' });
              room.host.ws.close();
            }
            room.host = client;
            safeSend(ws, {
              type: 'welcome',
              clientId,
              role: 'host',
              viewersCount: getViewersCount(room),
              hostOnline: true,
              broadcasting: room.broadcasting,
              mode: room.mode,
              recentChat: room.recentChat,
              viewerIds: Array.from(room.viewers.keys()),
            });
            broadcastRoomState(room);
          } else {
            room.viewers.set(clientId, client);
            safeSend(ws, {
              type: 'welcome',
              clientId,
              role: 'viewer',
              viewersCount: getViewersCount(room),
              hostOnline: Boolean(room.host),
              broadcasting: Boolean(room.host && room.broadcasting),
              mode: room.host ? room.mode : 'none',
              recentChat: room.recentChat,
            });
            if (room.host) {
              safeSend(room.host.ws, {
                type: 'viewer-joined',
                viewerId: clientId,
                viewerName: name,
              });
            }
            broadcastRoomState(room);
          }
        })();
        return;
      }

      const client = ext.__liveClient;
      if (!client) return;
      client.alive = true;
      const room = rooms.get(client.streamId);
      if (!room) return;

      if (msgType === 'host-state' && client.role === 'host') {
        const broadcasting = Boolean(data.broadcasting);
        const mode =
          data.mode === 'camera' || data.mode === 'screen' ? data.mode : 'none';
        const wasBroadcasting = room.broadcasting;
        room.broadcasting = broadcasting;
        room.mode = broadcasting ? mode : 'none';
        broadcastRoomState(room);
        if (broadcasting && !wasBroadcasting) {
          // Notify host of all waiting viewers so WebRTC offers fire immediately
          room.viewers.forEach((viewer) => {
            safeSend(client.ws, {
              type: 'viewer-joined',
              viewerId: viewer.id,
              viewerName: viewer.name,
            });
          });
        }
        return;
      }

      if (msgType === 'webrtc-offer' && client.role === 'host') {
        const targetId = String(data.targetId || '');
        const viewer = room.viewers.get(targetId);
        if (viewer && data.sdp) {
          safeSend(viewer.ws, {
            type: 'webrtc-offer',
            fromId: client.id,
            sdp: data.sdp,
          });
        }
        return;
      }

      if (msgType === 'webrtc-answer' && client.role === 'viewer') {
        if (room.host && data.sdp) {
          safeSend(room.host.ws, {
            type: 'webrtc-answer',
            fromId: client.id,
            sdp: data.sdp,
          });
        }
        return;
      }

      if (msgType === 'webrtc-ice') {
        const targetId = String(data.targetId || '');
        if (!data.candidate) return;
        if (client.role === 'host') {
          const viewer = room.viewers.get(targetId);
          if (viewer) {
            safeSend(viewer.ws, {
              type: 'webrtc-ice',
              fromId: client.id,
              candidate: data.candidate,
            });
          }
        } else if (room.host) {
          safeSend(room.host.ws, {
            type: 'webrtc-ice',
            fromId: client.id,
            candidate: data.candidate,
          });
        }
        return;
      }

      if (msgType === 'chat') {
        const now = Date.now();
        if (now - client.lastChatAt < 350) return;
        const text = String(data.text || '').trim().slice(0, 400);
        if (!text) return;
        const rawId = String(data.msgId || '').trim();
        const msgId = SAFE_ID_RE.test(rawId)
          ? rawId
          : `m-${now.toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
        if (room.chatIds.has(msgId)) return; // idempotent dedupe

        client.lastChatAt = now;
        const authorName = String(data.authorName || client.name || 'Viewer').trim().slice(0, 80) || 'Viewer';
        const rawAvatar = String(data.authorAvatar || client.avatar || '').trim().slice(0, 500);
        const authorAvatar = /^(?:\/api\/media\/|https?:\/\/|\/src\/assets\/)/.test(rawAvatar) ? rawAvatar : undefined;

        const wire: LiveChatWire = {
          msgId,
          streamId: room.streamId,
          authorUid: client.uid || 'guest',
          authorName,
          authorAvatar,
          text,
          isHost: client.role === 'host',
          createdAtMs: now,
        };
        room.chatIds.add(msgId);
        room.recentChat.push(wire);
        if (room.recentChat.length > 100) {
          const removed = room.recentChat.shift();
          if (removed) room.chatIds.delete(removed.msgId);
        }
        broadcastToRoom(room, { type: 'chat', message: wire });
        options.onChatPersist?.(wire);
        return;
      }

      if (msgType === 'chat-delete') {
        const msgId = String(data.msgId || '').trim();
        if (!SAFE_ID_RE.test(msgId)) return;
        const found = room.recentChat.find((m) => m.msgId === msgId);
        if (client.role === 'host' || (found && found.authorUid === client.uid)) {
          room.recentChat = room.recentChat.filter((m) => m.msgId !== msgId);
          room.chatIds.delete(msgId);
          broadcastToRoom(room, { type: 'chat-deleted', msgId });
        }
        return;
      }

      if (msgType === 'reaction') {
        const now = Date.now();
        if (now - client.lastReactionAt < 180) return;
        client.lastReactionAt = now;
        const rawKind = String(data.kind || 'heart');
        const kind =
          rawKind === 'fire' || rawKind === 'like' || rawKind === 'clap' ? rawKind : 'heart';
        broadcastToRoom(room, {
          type: 'reaction',
          id: `${now}-${Math.random().toString(36).slice(2, 6)}`,
          kind,
          fromName: client.name,
        });
        return;
      }

      if (msgType === 'stream-ended' && client.role === 'host') {
        room.broadcasting = false;
        room.mode = 'none';
        broadcastToRoom(room, { type: 'stream-ended' });
        broadcastRoomState(room);
      }
    });
  });

  const getRoomStats = () => {
    const stats: Record<string, { viewersCount: number; hostOnline: boolean; broadcasting: boolean; mode: string }> = {};
    rooms.forEach((room, id) => {
      if (room.host || room.viewers.size > 0) {
        stats[id] = {
          viewersCount: room.viewers.size,
          hostOnline: Boolean(room.host),
          broadcasting: Boolean(room.host && room.broadcasting),
          mode: room.host ? room.mode : 'none',
        };
      }
    });
    return stats;
  };

  const forceEndStream = (streamId: string): boolean => {
    const room = rooms.get(streamId);
    if (!room) return false;
    room.broadcasting = false;
    room.mode = 'none';
    broadcastToRoom(room, { type: 'stream-ended', forcedByAdmin: true });
    broadcastRoomState(room);
    return true;
  };

  return { wss, getRoomStats, forceEndStream };
}
