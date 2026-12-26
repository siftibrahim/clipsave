import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Heart,
  MonitorUp,
  Radio,
  Send,
  StopCircle,
  Trash2,
  Users,
  VideoOff,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  increment,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { VerificationGate } from '../components/VerificationGate';
import { mapLiveStreamDoc, tsToMs, useApp } from '../context/AppContext';
import { db } from '../lib/firebase';
import { formatRelativeTime } from '../lib/format';
import { deleteServerLiveChat, fetchServerLiveChat, postServerLiveChat } from '../lib/socialApi';
import type { LiveChatMessage, LiveStream } from '../types/media';

interface LivePageProps {
  streamId?: string;
  onNavigate: (to: string) => void;
}

export const LivePage: React.FC<LivePageProps> = ({ streamId, onNavigate }) => {
  const { user, myChannel, isAdmin, phoneVerified, liveStreams, refreshLiveStreams, openAuthModal, notify, tr, lang } = useApp();
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [scheduledFor, setScheduledFor] = useState('');
  const [busy, setBusy] = useState(false);

  // Viewer room state
  const [activeStream, setActiveStream] = useState<LiveStream | null>(null);
  const [chat, setChat] = useState<LiveChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [sendingChat, setSendingChat] = useState(false);
  const [previewMode, setPreviewMode] = useState<'none' | 'camera' | 'screen'>('none');
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const fsChatRef = useRef<LiveChatMessage[]>([]);
  const srvChatRef = useRef<LiveChatMessage[]>([]);

  const mergeChat = () => {
    const map = new Map<string, LiveChatMessage>();
    fsChatRef.current.forEach((m) => map.set(m.msgId, m));
    srvChatRef.current.forEach((m) => map.set(m.msgId, m));
    setChat(Array.from(map.values()).sort((a, b) => a.createdAtMs - b.createdAtMs));
  };

  const stopLocalMedia = () => {
    mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    mediaStreamRef.current = null;
    if (previewVideoRef.current) previewVideoRef.current.srcObject = null;
    setPreviewMode('none');
  };

  useEffect(() => () => stopLocalMedia(), []);

  useEffect(() => {
    if (!streamId) {
      setActiveStream(null);
      return;
    }
    let active = true;
    fsChatRef.current = [];
    srvChatRef.current = [];
    setChat([]);

    const syncServerChat = () => {
      void fetchServerLiveChat(streamId).then((msgs) => {
        if (!active) return;
        srvChatRef.current = msgs;
        mergeChat();
      });
    };
    syncServerChat();
    const pollTimer = window.setInterval(syncServerChat, 4000);

    const unsubStream = onSnapshot(
      doc(db, 'liveStreams', streamId),
      (snap) => {
        if (snap.exists()) {
          setActiveStream(mapLiveStreamDoc(snap.id, snap.data() as Record<string, unknown>));
        } else {
          setActiveStream(null);
        }
      },
      () => {
        // Ignore transient Firestore listener errors
      }
    );
    const unsubChat = onSnapshot(
      query(collection(db, 'liveStreams', streamId, 'chat'), orderBy('createdAt', 'asc')),
      (snap) => {
        if (!active) return;
        fsChatRef.current = snap.docs.map((d) => {
          const x = d.data() as Record<string, unknown>;
          return {
            msgId: String(x.msgId || d.id),
            streamId,
            authorUid: String(x.authorUid || ''),
            authorName: String(x.authorName || 'Viewer'),
            authorAvatar: x.authorAvatar ? String(x.authorAvatar) : undefined,
            text: String(x.text || ''),
            createdAtMs: tsToMs(x.createdAt),
          };
        });
        mergeChat();
      },
      () => {
        // Keep server live chat visible if Firestore listener is offline/blocked
      }
    );
    return () => {
      active = false;
      window.clearInterval(pollTimer);
      unsubStream();
      unsubChat();
    };
  }, [streamId]);

  const startPreview = async (kind: 'camera' | 'screen') => {
    try {
      stopLocalMedia();
      const ms =
        kind === 'camera'
          ? await navigator.mediaDevices.getUserMedia({ video: true, audio: true })
          : await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      mediaStreamRef.current = ms;
      setPreviewMode(kind);
      if (previewVideoRef.current) {
        previewVideoRef.current.srcObject = ms;
      }
    } catch {
      notify(
        lang === 'bn'
          ? 'ক্যামেরা বা স্ক্রিন অনুমতি পাওয়া যায়নি।'
          : 'Camera or screen permission was denied.',
        'error'
      );
    }
  };

  const handleCreateStream = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) { openAuthModal(); return; }
    if (!isAdmin && (!user.emailVerified || !phoneVerified)) {
      notify(tr('creatorVerifyDesc'), 'info');
      return;
    }
    if (!title.trim()) return;
    setBusy(true);
    try {
      const id = `live-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const status = scheduledFor ? 'scheduled' : 'live';
      await setDoc(doc(db, 'liveStreams', id), {
        streamId: id,
        ownerUid: user.uid,
        channelName: (myChannel?.name || user.displayName || 'Creator').slice(0, 80),
        channelAvatar: (myChannel?.avatarUrl || user.photoURL || '').slice(0, 500),
        title: title.trim().slice(0, 140),
        description: description.trim().slice(0, 1000),
        thumbnailUrl: '',
        status,
        scheduledFor: scheduledFor || '',
        viewersCount: 0,
        likesCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await refreshLiveStreams();
      setCreating(false);
      setTitle('');
      setDescription('');
      setScheduledFor('');
      onNavigate(`/live/${encodeURIComponent(id)}`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to start stream.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleEndStream = async () => {
    if (!activeStream) return;
    stopLocalMedia();
    await updateDoc(doc(db, 'liveStreams', activeStream.streamId), {
      status: 'ended',
      updatedAt: serverTimestamp(),
    });
    await refreshLiveStreams();
    notify(lang === 'bn' ? 'লাইভ স্ট্রিম শেষ হয়েছে' : 'Live stream ended', 'info');
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeStream || sendingChat) return;
    if (!user) { openAuthModal(); return; }
    const text = chatInput.trim();
    if (!text) return;
    setSendingChat(true);
    try {
      const msgId = `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const authorName = (myChannel?.name || user.displayName || 'Viewer').slice(0, 80);
      const authorAvatar = (myChannel?.avatarUrl || user.photoURL || '').slice(0, 500);
      const saved = await postServerLiveChat(activeStream.streamId, {
        msgId,
        authorName,
        authorAvatar,
        text: text.slice(0, 400),
      });
      srvChatRef.current = [...srvChatRef.current.filter((m) => m.msgId !== saved.msgId), saved];
      mergeChat();
      setChatInput('');
      void setDoc(doc(db, 'liveStreams', activeStream.streamId, 'chat', msgId), {
        msgId,
        streamId: activeStream.streamId,
        authorUid: user.uid,
        authorName,
        authorAvatar,
        text: text.slice(0, 400),
        createdAt: serverTimestamp(),
      }).catch(() => {});
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not send message.', 'error');
    } finally {
      setSendingChat(false);
    }
  };

  const handleLikeStream = async () => {
    if (!activeStream) return;
    await updateDoc(doc(db, 'liveStreams', activeStream.streamId), {
      likesCount: increment(1),
      updatedAt: serverTimestamp(),
    }).catch(() => {});
  };

  if (streamId && activeStream) {
    const canModerate = user?.uid === activeStream.ownerUid || isAdmin;
    return (
      <div className="max-w-[1440px] mx-auto px-3 sm:px-6 py-5 grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 space-y-4">
          <div className="relative aspect-video rounded-2xl overflow-hidden bg-neutral-950 text-white flex items-center justify-center">
            <video
              ref={previewVideoRef}
              autoPlay
              muted
              playsInline
              className={`w-full h-full object-contain ${previewMode === 'none' ? 'hidden' : 'block'}`}
            />
            {previewMode === 'none' && (
              <div className="text-center p-6 space-y-3 max-w-md">
                <Radio className={`w-10 h-10 mx-auto ${activeStream.status === 'live' ? 'text-rose-500 animate-pulse' : 'text-neutral-500'}`} />
                <p className="text-sm font-semibold">
                  {activeStream.status === 'live'
                    ? lang === 'bn'
                      ? 'লাইভ রুম চালু আছে'
                      : 'Live room is active'
                    : activeStream.status === 'scheduled'
                      ? `${tr('scheduled')}: ${activeStream.scheduledFor || ''}`
                      : tr('ended')}
                </p>
                <p className="text-xs text-neutral-400">
                  {canModerate && activeStream.status === 'live'
                    ? lang === 'bn'
                      ? 'ব্রাউজার ক্যামেরা বা স্ক্রিন প্রিভিউ চালু করুন। পাবলিক ব্রডকাস্টিংয়ের জন্য .env-এ RTMP_INGEST_URL যুক্ত করুন।'
                      : 'Start your camera or screen preview below. Connect an RTMP ingest server via RTMP_INGEST_URL for multi-viewer broadcast.'
                    : lang === 'bn'
                      ? 'রিয়েল-টাইম লাইভ চ্যাট ও রিঅ্যাকশন সক্রিয় আছে।'
                      : 'Real-time live chat and reactions are active.'}
                </p>
                {canModerate && activeStream.status === 'live' && (
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => void startPreview('camera')}
                      className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-rose-600 text-white text-xs font-semibold cursor-pointer"
                    >
                      <Camera className="w-4 h-4" />
                      Camera
                    </button>
                    <button
                      type="button"
                      onClick={() => void startPreview('screen')}
                      className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-white/15 text-white text-xs font-semibold cursor-pointer"
                    >
                      <MonitorUp className="w-4 h-4" />
                      Share Screen
                    </button>
                  </div>
                )}
              </div>
            )}

            <span className={`absolute top-3 left-3 px-2.5 py-1 rounded-md text-[11px] font-bold uppercase ${activeStream.status === 'live' ? 'bg-rose-600 text-white' : 'bg-black/70 text-neutral-200'}`}>
              {activeStream.status}
            </span>

            {previewMode !== 'none' && (
              <button
                type="button"
                onClick={stopLocalMedia}
                className="absolute top-3 right-3 h-8 px-3 rounded-full bg-black/60 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <VideoOff className="w-3.5 h-3.5" />
                Stop preview
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <h1 className="text-xl font-bold">{activeStream.title}</h1>
              <p className="text-sm text-neutral-500">{activeStream.channelName} · {formatRelativeTime(activeStream.createdAtMs, lang)}</p>
              {activeStream.description && <p className="text-sm text-neutral-700 dark:text-neutral-300 pt-1">{activeStream.description}</p>}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleLikeStream()}
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-neutral-100 dark:bg-neutral-800 text-sm font-semibold cursor-pointer"
              >
                <Heart className="w-4 h-4 text-rose-600" />
                {activeStream.likesCount}
              </button>
              {canModerate && activeStream.status !== 'ended' && (
                <button
                  type="button"
                  onClick={() => void handleEndStream()}
                  className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-rose-600 text-white text-sm font-semibold cursor-pointer"
                >
                  <StopCircle className="w-4 h-4" />
                  {tr('endStream')}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Real-time Live Chat */}
        <aside className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] flex flex-col h-[520px] lg:h-[600px] overflow-hidden">
          <div className="px-4 py-3 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
            <span className="font-semibold text-sm">{tr('liveChat')}</span>
            <span className="inline-flex items-center gap-1 text-xs text-neutral-500">
              <Users className="w-3.5 h-3.5" />
              {chat.length}
            </span>
          </div>
          <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5">
            {chat.length === 0 ? (
              <p className="text-xs text-neutral-500 text-center py-8">{tr('noComments')}</p>
            ) : (
              chat.map((m) => (
                <div key={m.msgId} className="group flex items-start justify-between gap-2 text-sm">
                  <div className="min-w-0">
                    <span className="font-semibold text-xs text-rose-600 dark:text-rose-400 mr-2">{m.authorName}</span>
                    <span className="break-words">{m.text}</span>
                  </div>
                  {(canModerate || user?.uid === m.authorUid) && (
                    <button
                      type="button"
                      onClick={async () => {
                        await deleteServerLiveChat(activeStream.streamId, m.msgId);
                        srvChatRef.current = srvChatRef.current.filter((x) => x.msgId !== m.msgId);
                        fsChatRef.current = fsChatRef.current.filter((x) => x.msgId !== m.msgId);
                        setChat((prev) => prev.filter((x) => x.msgId !== m.msgId));
                        void deleteDoc(doc(db, 'liveStreams', activeStream.streamId, 'chat', m.msgId)).catch(() => {});
                      }}
                      className="opacity-0 group-hover:opacity-100 text-neutral-400 hover:text-rose-600 p-1 cursor-pointer"
                      aria-label={tr('delete')}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
          <form onSubmit={handleSendChat} className="p-3 border-t border-neutral-200 dark:border-neutral-800 flex gap-2">
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder={tr('addComment')}
              maxLength={400}
              className="flex-1 h-10 px-3 rounded-full bg-neutral-100 dark:bg-neutral-900 text-sm focus:outline-none"
            />
            <button type="submit" disabled={sendingChat} className="w-10 h-10 rounded-full bg-rose-600 text-white flex items-center justify-center cursor-pointer disabled:opacity-60">
              <Send className="w-4 h-4" />
            </button>
          </form>
        </aside>
      </div>
    );
  }

  return (
    <div className="max-w-[1400px] mx-auto px-3 sm:px-6 py-6 space-y-6">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Radio className="w-6 h-6 text-rose-600" />
            {tr('liveTitle')}
          </h1>
          <p className="text-sm text-neutral-500 mt-1">
            {lang === 'bn'
              ? 'লাইভ রুম তৈরি করুন, শিডিউল করুন এবং রিয়েল-টাইম চ্যাটে দর্শকদের সাথে যুক্ত হন।'
              : 'Create or schedule live rooms with real-time chat, reactions, and moderation.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => (user ? setCreating((v) => !v) : openAuthModal())}
          className="h-10 px-5 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
        >
          <Radio className="w-4 h-4" />
          {tr('goLive')}
        </button>
      </div>

      {creating && (
        <div className="space-y-4 max-w-2xl">
          {!isAdmin && <VerificationGate />}
          <form onSubmit={handleCreateStream} className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#141414] p-5 space-y-4">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            maxLength={140}
            placeholder={tr('titlePlaceholder')}
            className="w-full h-11 px-4 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-sm"
          />
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={2}
            maxLength={1000}
            placeholder={tr('descPlaceholder')}
            className="w-full p-3.5 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-sm resize-none"
          />
          <div>
            <label className="text-xs font-medium text-neutral-500 mb-1 block">{tr('scheduleLabel')}</label>
            <input
              type="datetime-local"
              value={scheduledFor}
              onChange={(e) => setScheduledFor(e.target.value)}
              className="h-10 px-3 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCreating(false)} className="h-10 px-4 rounded-xl text-sm font-medium hover:bg-neutral-200 dark:hover:bg-neutral-800 cursor-pointer">
              {tr('cancel')}
            </button>
            <button type="submit" disabled={busy} className="h-10 px-5 rounded-xl bg-rose-600 text-white text-sm font-semibold disabled:opacity-60 cursor-pointer">
              {scheduledFor ? tr('scheduleStream') : tr('goLive')}
            </button>
          </div>
          </form>
        </div>
      )}

      {liveStreams.length === 0 ? (
        <div className="py-20 text-center space-y-2 border border-dashed border-neutral-300 dark:border-neutral-800 rounded-2xl">
          <Radio className="w-10 h-10 text-neutral-400 mx-auto" />
          <p className="text-sm text-neutral-500">{tr('noLiveStreams')}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {liveStreams.map((s) => (
            <button
              key={s.streamId}
              type="button"
              onClick={() => onNavigate(`/live/${encodeURIComponent(s.streamId)}`)}
              className="text-left rounded-2xl overflow-hidden border border-neutral-200 dark:border-neutral-800 hover:border-rose-500 transition cursor-pointer"
            >
              <div className="relative aspect-video bg-gradient-to-br from-neutral-900 to-rose-950 flex items-center justify-center">
                <Radio className={`w-10 h-10 ${s.status === 'live' ? 'text-rose-500 animate-pulse' : 'text-neutral-500'}`} />
                <span className={`absolute top-2.5 left-2.5 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${s.status === 'live' ? 'bg-rose-600 text-white' : 'bg-black/70 text-neutral-200'}`}>
                  {s.status}
                </span>
              </div>
              <div className="p-3.5 space-y-1">
                <p className="font-semibold text-sm line-clamp-1">{s.title}</p>
                <p className="text-xs text-neutral-500">{s.channelName} · {formatRelativeTime(s.createdAtMs, lang)}</p>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
