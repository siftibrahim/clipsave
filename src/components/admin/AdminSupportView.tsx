import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  doc,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  ArrowLeft,
  BadgeCheck,
  CheckCheck,
  CheckCircle2,
  ExternalLink,
  Loader2,
  MessageCircle,
  Plus,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { db } from '../../lib/firebase';
import { cleanPublicHandle } from '../../lib/format';
import { tsToMs } from '../../context/AppContext';
import type { Channel } from '../../types/media';
import type { AdminCommonProps } from './adminUi';

interface SupportThreadItem {
  channelUid: string;
  channelName: string;
  channelHandle: string;
  channelAvatar: string;
  lastMessageText: string;
  lastSenderRole: 'channel' | 'admin';
  lastMessageAtMs: number;
  unreadByAdmin: number;
  unreadByChannel: number;
  status: 'open' | 'resolved';
}

interface SupportMessageItem {
  id: string;
  msgId: string;
  channelUid: string;
  senderUid: string;
  senderRole: 'channel' | 'admin';
  senderName: string;
  senderAvatar?: string;
  text: string;
  createdAtMs: number;
}

interface AdminSupportViewProps extends AdminCommonProps {
  channels: Channel[];
  onSignInGoogleAdmin: () => void;
}

const SAFE_MEDIA_RE = /^(?:\/api\/media\/|https?:\/\/|\/src\/assets\/)/;

function sanitizeMediaUrl(url?: string): string {
  if (!url) return '';
  const trimmed = url.trim().slice(0, 500);
  return SAFE_MEDIA_RE.test(trimmed) ? trimmed : '';
}

function formatThreadTime(ms: number): string {
  if (!ms) return '';
  const diff = Date.now() - ms;
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'Now';
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d`;
  return new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function formatBubbleTime(ms: number): string {
  if (!ms) return '';
  return new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

export const AdminSupportView: React.FC<AdminSupportViewProps> = ({
  lang,
  isFirebaseAdmin,
  actorUid,
  actorLabel,
  channels,
  notify,
  onNavigate,
  onSignInGoogleAdmin,
}) => {
  const isBn = lang === 'bn';
  const [threads, setThreads] = useState<SupportThreadItem[]>([]);
  const [loadingThreads, setLoadingThreads] = useState(true);
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [messages, setMessages] = useState<SupportMessageItem[]>([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'open' | 'unread' | 'resolved'>('all');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [togglingStatus, setTogglingStatus] = useState(false);
  const [newChatOpen, setNewChatOpen] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const verifiedChannels = useMemo(
    () =>
      channels.filter((c) =>
        Boolean(c.verified || c.ownerVerified || (c.emailVerified && c.phoneVerified))
      ),
    [channels],
  );

  const channelMap = useMemo(() => {
    const map = new Map<string, Channel>();
    for (const c of channels) map.set(c.uid, c);
    return map;
  }, [channels]);

  useEffect(() => {
    if (!isFirebaseAdmin) {
      setLoadingThreads(false);
      setThreads([]);
      return;
    }

    setLoadingThreads(true);
    const q = query(
      collection(db, 'supportChats'),
      orderBy('lastMessageAt', 'desc'),
      limit(100),
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: SupportThreadItem[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            channelUid: String(data.channelUid || d.id),
            channelName: String(data.channelName || 'Verified Channel'),
            channelHandle: String(data.channelHandle || ''),
            channelAvatar: typeof data.channelAvatar === 'string' ? data.channelAvatar : '',
            lastMessageText: String(data.lastMessageText || ''),
            lastSenderRole: data.lastSenderRole === 'admin' ? 'admin' : 'channel',
            lastMessageAtMs: tsToMs(data.lastMessageAt),
            unreadByAdmin: Number(data.unreadByAdmin || 0),
            unreadByChannel: Number(data.unreadByChannel || 0),
            status: data.status === 'resolved' ? 'resolved' : 'open',
          };
        });
        setThreads(list);
        setLoadingThreads(false);
      },
      (err) => {
        setLoadingThreads(false);
        notify(err?.message || 'Could not load support threads.', 'error');
      },
    );

    return () => unsub();
  }, [isFirebaseAdmin, notify]);

  const activeThread = useMemo(
    () => threads.find((t) => t.channelUid === selectedUid) || null,
    [threads, selectedUid],
  );

  const activeChannel = selectedUid ? channelMap.get(selectedUid) || null : null;

  useEffect(() => {
    if (!isFirebaseAdmin || !selectedUid) {
      setMessages([]);
      setLoadingMsgs(false);
      return;
    }

    setLoadingMsgs(true);
    const msgsQ = query(
      collection(db, 'supportChats', selectedUid, 'messages'),
      orderBy('createdAt', 'asc'),
      limit(200),
    );

    const unsub = onSnapshot(
      msgsQ,
      (snap) => {
        const list: SupportMessageItem[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            msgId: String(data.msgId || d.id),
            channelUid: String(data.channelUid || selectedUid),
            senderUid: String(data.senderUid || ''),
            senderRole: data.senderRole === 'admin' ? 'admin' : 'channel',
            senderName: String(data.senderName || ''),
            senderAvatar: typeof data.senderAvatar === 'string' ? data.senderAvatar : '',
            text: String(data.text || ''),
            createdAtMs: tsToMs(data.createdAt) || Date.now(),
          };
        });
        setMessages(list);
        setLoadingMsgs(false);
      },
      (err) => {
        setLoadingMsgs(false);
        notify(err?.message || 'Could not load messages.', 'error');
      },
    );

    return () => unsub();
  }, [isFirebaseAdmin, selectedUid, notify]);

  useEffect(() => {
    if (!isFirebaseAdmin || !activeThread || activeThread.unreadByAdmin <= 0) return;
    void updateDoc(doc(db, 'supportChats', activeThread.channelUid), {
      unreadByAdmin: 0,
      updatedAt: serverTimestamp(),
    }).catch(() => {});
  }, [isFirebaseAdmin, activeThread]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, loadingMsgs]);

  const filteredThreads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return threads.filter((t) => {
      if (filter === 'open' && t.status !== 'open') return false;
      if (filter === 'resolved' && t.status !== 'resolved') return false;
      if (filter === 'unread' && t.unreadByAdmin <= 0) return false;
      if (!q) return true;
      return (
        t.channelName.toLowerCase().includes(q) ||
        t.channelHandle.toLowerCase().includes(q) ||
        t.lastMessageText.toLowerCase().includes(q)
      );
    });
  }, [threads, search, filter]);

  const totalUnread = useMemo(
    () => threads.reduce((sum, t) => sum + (t.unreadByAdmin > 0 ? t.unreadByAdmin : 0), 0),
    [threads],
  );

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleanText = draft.trim();
    if (!cleanText || !selectedUid || sending || !isFirebaseAdmin) return;
    if (cleanText.length > 2000) {
      notify(isBn ? 'মেসেজ সর্বোচ্চ ২০০০ অক্ষর।' : 'Message must be 2000 characters or fewer.', 'error');
      return;
    }

    setSending(true);
    try {
      const batch = writeBatch(db);
      const threadRef = doc(db, 'supportChats', selectedUid);
      const msgRef = doc(collection(db, 'supportChats', selectedUid, 'messages'));
      const displayName = (actorLabel || 'TWING BOX Support').trim().slice(0, 80) || 'TWING BOX Support';
      const channelName = (activeThread?.channelName || activeChannel?.name || 'Verified Channel').trim().slice(0, 80);
      const channelHandle = (activeThread?.channelHandle || activeChannel?.handle || '').trim().slice(0, 40);
      const channelAvatar = sanitizeMediaUrl(activeThread?.channelAvatar || activeChannel?.avatarUrl);

      batch.set(msgRef, {
        msgId: msgRef.id,
        channelUid: selectedUid,
        senderUid: actorUid || 'super_admin',
        senderRole: 'admin',
        senderName: displayName,
        text: cleanText,
        createdAt: serverTimestamp(),
      });

      if (activeThread) {
        batch.update(threadRef, {
          lastMessageText: cleanText.slice(0, 500),
          lastSenderRole: 'admin',
          lastMessageAt: serverTimestamp(),
          unreadByAdmin: 0,
          unreadByChannel: increment(1),
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(threadRef, {
          channelUid: selectedUid,
          channelName,
          ...(channelHandle ? { channelHandle } : {}),
          ...(channelAvatar ? { channelAvatar } : {}),
          lastMessageText: cleanText.slice(0, 500),
          lastSenderRole: 'admin',
          lastMessageAt: serverTimestamp(),
          unreadByAdmin: 0,
          unreadByChannel: 1,
          status: 'open',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
      setDraft('');
      inputRef.current?.focus();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to send reply.';
      notify(msg, 'error');
    } finally {
      setSending(false);
    }
  };

  const handleToggleStatus = async () => {
    if (!activeThread || togglingStatus || !isFirebaseAdmin) return;
    setTogglingStatus(true);
    try {
      const nextStatus = activeThread.status === 'resolved' ? 'open' : 'resolved';
      await updateDoc(doc(db, 'supportChats', activeThread.channelUid), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      notify(
        nextStatus === 'resolved'
          ? isBn ? 'চ্যাট সমাধান হিসেবে চিহ্নিত হয়েছে।' : 'Conversation marked as resolved.'
          : isBn ? 'চ্যাট পুনরায় খোলা হয়েছে।' : 'Conversation reopened.',
        'success',
      );
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to update status.', 'error');
    } finally {
      setTogglingStatus(false);
    }
  };

  if (!isFirebaseAdmin) {
    return (
      <div className="max-w-lg mx-auto mt-12 p-6 rounded-2xl bg-white dark:bg-[#141416] border border-neutral-200 dark:border-neutral-800 text-center space-y-4">
        <div className="w-12 h-12 mx-auto rounded-full bg-amber-100 dark:bg-amber-950/60 flex items-center justify-center text-amber-600 dark:text-amber-400">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <div className="space-y-1.5">
          <h2 className="text-lg font-semibold text-neutral-900 dark:text-white">
            {isBn ? 'ফায়ারবেস অ্যাডমিন সাইন-ইন প্রয়োজন' : 'Firebase Admin Sign-In Required'}
          </h2>
          <p className="text-sm text-neutral-500">
            {isBn
              ? 'ভেরিফায়েড চ্যানেলগুলোর সাথে রিয়েল-টাইম লাইভ সাপোর্ট চ্যাট দেখতে এবং রিপ্লাই দিতে Google সুপার অ্যাডমিন অ্যাকাউন্ট দিয়ে সাইন ইন করুন।'
              : 'Sign in with your Google Super Admin account to read and reply to real-time live support chats with verified channels.'}
          </p>
        </div>
        <button
          type="button"
          onClick={onSignInGoogleAdmin}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0084FF] hover:bg-[#0073E6] text-white text-sm font-medium transition-colors cursor-pointer"
        >
          <ShieldCheck className="w-4 h-4" />
          <span>{isBn ? 'Google Admin দিয়ে সাইন ইন' : 'Sign in with Google Admin'}</span>
        </button>
      </div>
    );
  }

  return (
    <div className="h-[calc(100dvh-132px)] min-h-[520px] bg-white dark:bg-[#141416] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden flex">
      {/* Left pane: Conversation list */}
      <div
        className={`w-full md:w-[320px] lg:w-[350px] border-r border-neutral-200 dark:border-neutral-800 flex flex-col shrink-0 ${
          selectedUid ? 'hidden md:flex' : 'flex'
        }`}
      >
        <div className="p-3.5 border-b border-neutral-200 dark:border-neutral-800 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <h2 className="text-base font-bold text-neutral-900 dark:text-white truncate">
                {isBn ? 'সাপোর্ট চ্যাট' : 'Support Chat'}
              </h2>
              {totalUnread > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[11px] font-bold">
                  {totalUnread}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setNewChatOpen(true)}
              title={isBn ? 'নতুন চ্যাট শুরু করুন' : 'Start new chat with verified channel'}
              className="w-8 h-8 rounded-full bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 flex items-center justify-center cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={isBn ? 'চ্যানেল খুঁজুন...' : 'Search verified channels...'}
              className="w-full h-9 pl-9 pr-3 rounded-full bg-neutral-100 dark:bg-neutral-800 text-sm focus:outline-none focus:ring-2 focus:ring-[#0084FF]/40"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {(['all', 'open', 'unread', 'resolved'] as const).map((key) => {
              const active = filter === key;
              const label =
                key === 'all'
                  ? isBn ? 'সব' : 'All'
                  : key === 'open'
                    ? isBn ? 'খোলা' : 'Open'
                    : key === 'unread'
                      ? isBn ? 'অপঠিত' : 'Unread'
                      : isBn ? 'সমাধান' : 'Resolved';
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={`px-2.5 py-1 rounded-full text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#0084FF] text-white'
                      : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-700'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          {loadingThreads ? (
            <div className="py-12 flex items-center justify-center">
              <Loader2 className="w-5 h-5 animate-spin text-[#0084FF]" />
            </div>
          ) : filteredThreads.length === 0 ? (
            <div className="px-6 py-12 text-center text-sm text-neutral-500 space-y-2">
              <MessageCircle className="w-8 h-8 mx-auto text-neutral-300 dark:text-neutral-600" />
              <p>{isBn ? 'কোনো সাপোর্ট চ্যাট পাওয়া যায়নি।' : 'No support conversations yet.'}</p>
            </div>
          ) : (
            filteredThreads.map((t) => {
              const active = t.channelUid === selectedUid;
              const unread = t.unreadByAdmin > 0;
              const safeAvatar = sanitizeMediaUrl(t.channelAvatar || channelMap.get(t.channelUid)?.avatarUrl);
              return (
                <button
                  key={t.channelUid}
                  type="button"
                  onClick={() => setSelectedUid(t.channelUid)}
                  className={`w-full px-3.5 py-3 flex items-center gap-3 text-left transition-colors border-b border-neutral-100 dark:border-neutral-800/60 cursor-pointer ${
                    active
                      ? 'bg-blue-50 dark:bg-blue-950/35'
                      : 'hover:bg-neutral-50 dark:hover:bg-neutral-900/60'
                  }`}
                >
                  <div className="relative shrink-0">
                    {safeAvatar ? (
                      <img src={safeAvatar} alt={t.channelName} className="w-11 h-11 rounded-full object-cover" />
                    ) : (
                      <div className="w-11 h-11 rounded-full bg-neutral-200 dark:bg-neutral-700 flex items-center justify-center font-bold text-neutral-700 dark:text-neutral-200">
                        {(t.channelName || 'C').charAt(0).toUpperCase()}
                      </div>
                    )}
                    <span
                      className={`absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-white dark:border-[#141416] ${
                        t.status === 'resolved' ? 'bg-neutral-400' : 'bg-emerald-500'
                      }`}
                    />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1 min-w-0">
                        <span className={`text-sm truncate ${unread ? 'font-bold text-neutral-950 dark:text-white' : 'font-semibold text-neutral-800 dark:text-neutral-200'}`}>
                          {t.channelName}
                        </span>
                        <BadgeCheck className="w-3.5 h-3.5 text-[#0084FF] shrink-0" />
                      </div>
                      <span className="text-[11px] text-neutral-400 shrink-0">
                        {formatThreadTime(t.lastMessageAtMs)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      <p
                        className={`text-xs truncate ${
                          unread
                            ? 'font-semibold text-neutral-900 dark:text-white'
                            : 'text-neutral-500 dark:text-neutral-400'
                        }`}
                      >
                        {t.lastSenderRole === 'admin' ? `${isBn ? 'আপনি: ' : 'You: '}` : ''}
                        {t.lastMessageText || (isBn ? 'চ্যাট শুরু হয়েছে' : 'Chat started')}
                      </p>
                      {unread && (
                        <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#0084FF] text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                          {t.unreadByAdmin}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Right pane: Active conversation */}
      <div className={`flex-1 flex flex-col min-w-0 ${selectedUid ? 'flex' : 'hidden md:flex'}`}>
        {!selectedUid ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center px-8 text-neutral-500 gap-3">
            <div className="w-16 h-16 rounded-full bg-blue-50 dark:bg-blue-950/50 flex items-center justify-center text-[#0084FF]">
              <MessageCircle className="w-8 h-8" />
            </div>
            <h3 className="text-base font-semibold text-neutral-900 dark:text-white">
              {isBn ? 'একটি চ্যাট নির্বাচন করুন' : 'Select a conversation'}
            </h3>
            <p className="text-sm max-w-sm">
              {isBn
                ? 'বাম পাশ থেকে যেকোনো ভেরিফায়েড চ্যানেল সিলেক্ট করে সরাসরি মেসেজ দেখুন ও উত্তর দিন।'
                : 'Choose a verified channel from the list to view messages and reply in real time.'}
            </p>
          </div>
        ) : (
          <>
            {/* Conversation header */}
            <div className="px-4 py-3 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-3 shrink-0 bg-white dark:bg-[#141416]">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setSelectedUid(null)}
                  className="md:hidden w-8 h-8 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-center shrink-0 cursor-pointer"
                  aria-label="Back"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                {(() => {
                  const avatar = sanitizeMediaUrl(activeThread?.channelAvatar || activeChannel?.avatarUrl);
                  const name = activeThread?.channelName || activeChannel?.name || 'Verified Channel';
                  return avatar ? (
                    <img src={avatar} alt={name} className="w-10 h-10 rounded-full object-cover shrink-0" />
                  ) : (
                    <div className="w-10 h-10 rounded-full bg-neutral-200 dark:bg-neutral-700 flex items-center justify-center font-bold shrink-0">
                      {name.charAt(0).toUpperCase()}
                    </div>
                  );
                })()}
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-sm text-neutral-900 dark:text-white truncate">
                      {activeThread?.channelName || activeChannel?.name || 'Verified Channel'}
                    </span>
                    <BadgeCheck className="w-4 h-4 text-[#0084FF] shrink-0" />
                  </div>
                  <div className="text-xs text-neutral-500 flex items-center gap-1.5 truncate">
                    {cleanPublicHandle(activeThread?.channelHandle || activeChannel?.handle, selectedUid) && (
                      <span>@{cleanPublicHandle(activeThread?.channelHandle || activeChannel?.handle, selectedUid)}</span>
                    )}
                    {activeThread && (
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                          activeThread.status === 'resolved'
                            ? 'bg-neutral-100 dark:bg-neutral-800 text-neutral-500'
                            : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                        }`}
                      >
                        {activeThread.status === 'resolved'
                          ? isBn ? 'সমাধান' : 'Resolved'
                          : isBn ? 'খোলা' : 'Open'}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate(`/channel/${selectedUid}`)}
                    className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 text-xs font-medium hover:bg-neutral-50 dark:hover:bg-neutral-800 cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>{isBn ? 'চ্যানেল' : 'Channel'}</span>
                  </button>
                )}
                {activeThread && (
                  <button
                    type="button"
                    disabled={togglingStatus}
                    onClick={() => void handleToggleStatus()}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                      activeThread.status === 'resolved'
                        ? 'bg-neutral-100 dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 hover:bg-neutral-200'
                        : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                    }`}
                  >
                    {activeThread.status === 'resolved' ? (
                      <>
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>{isBn ? 'পুনরায় খুলুন' : 'Reopen'}</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{isBn ? 'সমাধান হয়েছে' : 'Resolve'}</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>

            {/* Messages list */}
            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-2.5 bg-neutral-50/50 dark:bg-[#0E0E10]">
              {loadingMsgs ? (
                <div className="h-full flex items-center justify-center">
                  <Loader2 className="w-6 h-6 animate-spin text-[#0084FF]" />
                </div>
              ) : messages.length === 0 ? (
                <div className="h-full flex items-center justify-center text-sm text-neutral-500">
                  {isBn ? 'প্রথম মেসেজ পাঠিয়ে কথোপকথন শুরু করুন।' : 'Send a message to start this conversation.'}
                </div>
              ) : (
                messages.map((msg) => {
                  const isAdminMsg = msg.senderRole === 'admin';
                  return (
                    <div
                      key={msg.id}
                      className={`flex items-end gap-2 ${isAdminMsg ? 'justify-end' : 'justify-start'}`}
                    >
                      {!isAdminMsg && (
                        <div className="w-7 h-7 rounded-full bg-neutral-200 dark:bg-neutral-700 flex items-center justify-center text-[11px] font-bold shrink-0 mb-4 overflow-hidden">
                          {sanitizeMediaUrl(msg.senderAvatar) ? (
                            <img src={sanitizeMediaUrl(msg.senderAvatar)} alt={msg.senderName} className="w-full h-full object-cover" />
                          ) : (
                            (msg.senderName || 'C').charAt(0).toUpperCase()
                          )}
                        </div>
                      )}
                      <div className={`max-w-[75%] flex flex-col ${isAdminMsg ? 'items-end' : 'items-start'}`}>
                        <div
                          className={`px-3.5 py-2 text-sm leading-relaxed whitespace-pre-wrap break-words ${
                            isAdminMsg
                              ? 'bg-[#0084FF] text-white rounded-2xl rounded-br-sm'
                              : 'bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 border border-neutral-200 dark:border-neutral-700 rounded-2xl rounded-bl-sm'
                          }`}
                        >
                          {msg.text}
                        </div>
                        <div className="mt-1 px-1 flex items-center gap-1 text-[10px] text-neutral-400">
                          <span>{formatBubbleTime(msg.createdAtMs)}</span>
                          {isAdminMsg && <CheckCheck className="w-3 h-3 text-[#0084FF]" />}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={bottomRef} />
            </div>

            {/* Reply composer */}
            <form
              onSubmit={handleSend}
              className="p-3 border-t border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141416] flex items-center gap-2 shrink-0"
            >
              <input
                ref={inputRef}
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                maxLength={2000}
                disabled={sending}
                placeholder={isBn ? 'রিপ্লাই লিখুন...' : 'Write a reply...'}
                className="flex-1 min-w-0 h-10 px-4 rounded-full bg-neutral-100 dark:bg-neutral-800 text-sm focus:outline-none focus:ring-2 focus:ring-[#0084FF]/40"
              />
              <button
                type="submit"
                disabled={sending || !draft.trim()}
                className="w-10 h-10 rounded-full bg-[#0084FF] hover:bg-[#0073E6] text-white flex items-center justify-center transition-colors disabled:opacity-40 cursor-pointer shrink-0"
                aria-label="Send reply"
              >
                {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              </button>
            </form>
          </>
        )}
      </div>

      {/* Start New Chat modal (verified channels picker) */}
      {newChatOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setNewChatOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#18181B] border border-neutral-200 dark:border-neutral-800 shadow-2xl overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
              <h3 className="font-semibold text-sm">
                {isBn ? 'ভেরিফায়েড চ্যানেল নির্বাচন করুন' : 'Start Chat with Verified Channel'}
              </h3>
              <button
                type="button"
                onClick={() => setNewChatOpen(false)}
                className="p-1 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-80 overflow-y-auto divide-y divide-neutral-100 dark:divide-neutral-800">
              {verifiedChannels.length === 0 ? (
                <p className="p-6 text-center text-sm text-neutral-500">
                  {isBn ? 'কোনো ভেরিফায়েড চ্যানেল পাওয়া যায়নি।' : 'No verified channels found.'}
                </p>
              ) : (
                verifiedChannels.map((c) => (
                  <button
                    key={c.uid}
                    type="button"
                    onClick={() => {
                      setSelectedUid(c.uid);
                      setNewChatOpen(false);
                    }}
                    className="w-full px-4 py-2.5 flex items-center gap-3 hover:bg-neutral-50 dark:hover:bg-neutral-800/70 text-left cursor-pointer"
                  >
                    {sanitizeMediaUrl(c.avatarUrl) ? (
                      <img src={sanitizeMediaUrl(c.avatarUrl)} alt={c.name} className="w-9 h-9 rounded-full object-cover shrink-0" />
                    ) : (
                      <div className="w-9 h-9 rounded-full bg-neutral-200 dark:bg-neutral-700 flex items-center justify-center font-bold text-xs shrink-0">
                        {(c.name || 'C').charAt(0).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1">
                        <span className="text-sm font-medium truncate">{c.name}</span>
                        <BadgeCheck className="w-3.5 h-3.5 text-[#0084FF] shrink-0" />
                      </div>
                      {cleanPublicHandle(c.handle, c.uid) && (
                        <p className="text-xs text-neutral-500 truncate">@{cleanPublicHandle(c.handle, c.uid)}</p>
                      )}
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
