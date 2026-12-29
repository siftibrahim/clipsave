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
import { AlertCircle, BadgeCheck, CheckCheck, Loader2, Send, ShieldCheck, X } from 'lucide-react';
import { db } from '../lib/firebase';
import { tsToMs } from '../context/AppContext';
import type { Channel } from '../types/media';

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

interface SupportThreadMeta {
  channelUid: string;
  status: 'open' | 'resolved';
  unreadByChannel: number;
  unreadByAdmin: number;
  lastMessageText: string;
  lastSenderRole: 'channel' | 'admin';
  lastMessageAtMs: number;
}

interface ChannelSupportChatModalProps {
  channel: Channel;
  userUid: string;
  lang: 'bn' | 'en';
  canAccess?: boolean;
  onClose: () => void;
}

const SAFE_MEDIA_RE = /^(?:\/api\/media\/|https?:\/\/|\/src\/assets\/)/;

function sanitizeMediaUrl(url?: string): string {
  if (!url) return '';
  const trimmed = url.trim().slice(0, 500);
  return SAFE_MEDIA_RE.test(trimmed) ? trimmed : '';
}

function formatChatTime(ms: number): string {
  if (!ms) return '';
  const d = new Date(ms);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  }
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export const ChannelSupportChatModal: React.FC<ChannelSupportChatModalProps> = ({
  channel,
  userUid,
  lang,
  canAccess,
  onClose,
}) => {
  const hasAccess = canAccess ?? Boolean(channel.verified || channel.ownerVerified);
  const [messages, setMessages] = useState<SupportMessageItem[]>([]);
  const [threadMeta, setThreadMeta] = useState<SupportThreadMeta | null>(null);
  const [threadExists, setThreadExists] = useState(false);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const isBn = lang === 'bn';
  const safeChannelAvatar = useMemo(() => sanitizeMediaUrl(channel.avatarUrl), [channel.avatarUrl]);

  useEffect(() => {
    if (!channel.uid || !hasAccess) {
      setLoading(false);
      return;
    }

    const threadRef = doc(db, 'supportChats', channel.uid);
    const msgsQuery = query(
      collection(db, 'supportChats', channel.uid, 'messages'),
      orderBy('createdAt', 'asc'),
      limit(200),
    );

    const unsubThread = onSnapshot(
      threadRef,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          setThreadExists(true);
          const meta: SupportThreadMeta = {
            channelUid: String(data.channelUid || channel.uid),
            status: data.status === 'resolved' ? 'resolved' : 'open',
            unreadByChannel: Number(data.unreadByChannel || 0),
            unreadByAdmin: Number(data.unreadByAdmin || 0),
            lastMessageText: String(data.lastMessageText || ''),
            lastSenderRole: data.lastSenderRole === 'admin' ? 'admin' : 'channel',
            lastMessageAtMs: tsToMs(data.lastMessageAt),
          };
          setThreadMeta(meta);
          if (meta.unreadByChannel > 0) {
            void updateDoc(threadRef, {
              unreadByChannel: 0,
              updatedAt: serverTimestamp(),
            }).catch(() => {});
          }
        } else {
          setThreadExists(false);
          setThreadMeta(null);
        }
      },
      (err) => {
        if (err?.code === 'permission-denied') {
          setError(
            isBn
              ? 'শুধু ভেরিফায়েড চ্যানেল এবং ভেরিফায়েড ইমেইল অ্যাকাউন্ট সাপোর্টে মেসেজ করতে পারবে।'
              : 'Only verified channels with a verified email account can access Live Support.',
          );
        }
      },
    );

    const unsubMsgs = onSnapshot(
      msgsQuery,
      (snap) => {
        const list: SupportMessageItem[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            msgId: String(data.msgId || d.id),
            channelUid: String(data.channelUid || channel.uid),
            senderUid: String(data.senderUid || ''),
            senderRole: data.senderRole === 'admin' ? 'admin' : 'channel',
            senderName: String(data.senderName || 'Support'),
            senderAvatar: typeof data.senderAvatar === 'string' ? data.senderAvatar : '',
            text: String(data.text || ''),
            createdAtMs: tsToMs(data.createdAt) || Date.now(),
          };
        });
        setMessages(list);
        setLoading(false);
        setError(null);
      },
      (err) => {
        setLoading(false);
        if (err?.code === 'permission-denied') {
          setError(
            isBn
              ? 'শুধু ভেরিফায়েড চ্যানেল সাপোর্টে যোগাযোগ করতে পারবে।'
              : 'Only verified channels can access Super Admin Support.',
          );
        } else {
          setError(err?.message || (isBn ? 'মেসেজ লোড করা যায়নি।' : 'Failed to load support messages.'));
        }
      },
    );

    return () => {
      unsubThread();
      unsubMsgs();
    };
  }, [channel.uid, hasAccess, isBn]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, loading]);

  useEffect(() => {
    const t = window.setTimeout(() => inputRef.current?.focus(), 120);
    return () => window.clearTimeout(t);
  }, []);

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleanText = text.trim();
    if (!cleanText || sending || !hasAccess) return;
    if (cleanText.length > 2000) {
      setError(isBn ? 'মেসেজ সর্বোচ্চ ২০০০ অক্ষরের হতে পারবে।' : 'Message must be 2000 characters or fewer.');
      return;
    }

    setSending(true);
    setError(null);
    try {
      const batch = writeBatch(db);
      const threadRef = doc(db, 'supportChats', channel.uid);
      const msgRef = doc(collection(db, 'supportChats', channel.uid, 'messages'));
      const safeName = (channel.name || 'Channel').trim().slice(0, 80) || 'Channel';
      const safeHandle = (channel.handle || '').trim().slice(0, 40);
      const preview = cleanText.slice(0, 500);

      batch.set(msgRef, {
        msgId: msgRef.id,
        channelUid: channel.uid,
        senderUid: userUid,
        senderRole: 'channel',
        senderName: safeName,
        ...(safeChannelAvatar ? { senderAvatar: safeChannelAvatar } : {}),
        text: cleanText,
        createdAt: serverTimestamp(),
      });

      if (threadExists) {
        batch.update(threadRef, {
          channelName: safeName,
          ...(safeHandle ? { channelHandle: safeHandle } : {}),
          ...(safeChannelAvatar ? { channelAvatar: safeChannelAvatar } : {}),
          lastMessageText: preview,
          lastSenderRole: 'channel',
          lastMessageAt: serverTimestamp(),
          unreadByAdmin: increment(1),
          unreadByChannel: 0,
          status: 'open',
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(threadRef, {
          channelUid: channel.uid,
          channelName: safeName,
          ...(safeHandle ? { channelHandle: safeHandle } : {}),
          ...(safeChannelAvatar ? { channelAvatar: safeChannelAvatar } : {}),
          lastMessageText: preview,
          lastSenderRole: 'channel',
          lastMessageAt: serverTimestamp(),
          unreadByAdmin: 1,
          unreadByChannel: 0,
          status: 'open',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
      setText('');
      inputRef.current?.focus();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: string }).code) : '';
      if (code === 'permission-denied') {
        setError(
          isBn
            ? 'অনুমতি নেই। নিশ্চিত করুন আপনার চ্যানেল ও ইমেইল ভেরিফায়েড।'
            : 'Permission denied. Make sure both your email and channel are verified.',
        );
      } else {
        setError(msg || (isBn ? 'মেসেজ পাঠানো যায়নি।' : 'Could not send message. Please try again.'));
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-end justify-end sm:p-5 bg-black/35 sm:bg-transparent pointer-events-auto"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label={isBn ? 'TWING BOX লাইভ সাপোর্ট' : 'TWING BOX Live Support'}
        data-allow-copy="true"
        onClick={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        className="w-full sm:w-[375px] h-[78dvh] sm:h-[530px] max-h-[92dvh] bg-white dark:bg-[#161618] border border-neutral-200 dark:border-neutral-800 rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Messenger-style header */}
        <div className="px-4 py-3 bg-gradient-to-r from-[#0084FF] to-[#0066CC] text-white flex items-center justify-between shrink-0 shadow-sm">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="relative shrink-0">
              <div className="w-9 h-9 rounded-full bg-white/20 flex items-center justify-center border border-white/30">
                <ShieldCheck className="w-5 h-5 text-white" />
              </div>
              <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-400 border-2 border-[#0073E6]" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-sm truncate">TWING BOX Support</span>
                <BadgeCheck className="w-4 h-4 text-white/95 shrink-0" />
              </div>
              <div className="text-[11px] text-white/85 flex items-center gap-1.5 truncate">
                <span>{isBn ? 'সুপার অ্যাডমিন · লাইভ চ্যাট' : 'Super Admin · Live Support'}</span>
                {threadMeta?.status === 'resolved' && (
                  <span className="px-1.5 py-0.5 rounded bg-white/20 text-[10px] font-medium">
                    {isBn ? 'সমাধান হয়েছে' : 'Resolved'}
                  </span>
                )}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isBn ? 'বন্ধ করুন' : 'Close chat'}
            className="w-8 h-8 rounded-full hover:bg-white/20 flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Channel identity bar */}
        <div className="px-3.5 py-2 bg-neutral-50 dark:bg-neutral-900/70 border-b border-neutral-200 dark:border-neutral-800 flex items-center gap-2 text-xs text-neutral-600 dark:text-neutral-300 shrink-0">
          {safeChannelAvatar ? (
            <img src={safeChannelAvatar} alt={channel.name} className="w-5 h-5 rounded-full object-cover shrink-0" />
          ) : (
            <div className="w-5 h-5 rounded-full bg-neutral-300 dark:bg-neutral-700 flex items-center justify-center text-[10px] font-bold shrink-0">
              {(channel.name || 'C').charAt(0).toUpperCase()}
            </div>
          )}
          <span className="font-medium truncate text-neutral-900 dark:text-white">{channel.name}</span>
          <BadgeCheck className="w-3.5 h-3.5 text-[#0084FF] shrink-0" />
          <span className="ml-auto text-[11px] text-neutral-500 shrink-0">
            {isBn ? 'ভেরিফায়েড সাপোর্ট' : 'Verified Priority'}
          </span>
        </div>

        {/* Messages body */}
        <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-2.5 bg-white dark:bg-[#111113]">
          {!hasAccess ? (
            <div className="h-full flex flex-col items-center justify-center text-center px-6 text-neutral-500 gap-2">
              <AlertCircle className="w-8 h-8 text-amber-500" />
              <p className="text-sm font-medium text-neutral-800 dark:text-neutral-200">
                {isBn ? 'ইমেইল ও ফোন ভেরিফিকেশন প্রয়োজন' : 'Email & phone verification required'}
              </p>
              <p className="text-xs leading-relaxed">
                {isBn
                  ? 'সুপার অ্যাডমিনের সাথে লাইভ সাপোর্ট চ্যাট ব্যবহার করতে আপনার ইমেইল এবং ফোন নাম্বার ভেরিফাই করুন।'
                  : 'Verify both your email address and phone number to message Super Admin support.'}
              </p>
            </div>
          ) : loading ? (
            <div className="h-full flex items-center justify-center">
              <Loader2 className="w-6 h-6 animate-spin text-[#0084FF]" />
            </div>
          ) : messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center px-6 gap-2.5">
              <div className="w-12 h-12 rounded-full bg-blue-50 dark:bg-blue-950/50 flex items-center justify-center text-[#0084FF]">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <p className="text-sm font-semibold text-neutral-900 dark:text-white">
                {isBn ? 'TWING BOX সাপোর্টে স্বাগতম' : 'Welcome to TWING BOX Support'}
              </p>
              <p className="text-xs text-neutral-500 leading-relaxed">
                {isBn
                  ? 'যেকোনো সমস্যা বা প্রশ্ন এখানে লিখুন। সুপার অ্যাডমিন সরাসরি আপনাকে উত্তর দেবেন।'
                  : 'Send a message anytime. A Super Admin will reply directly in this chat.'}
              </p>
            </div>
          ) : (
            messages.map((msg) => {
              const mine = msg.senderRole === 'channel';
              return (
                <div
                  key={msg.id}
                  className={`flex items-end gap-2 ${mine ? 'justify-end' : 'justify-start'}`}
                >
                  {!mine && (
                    <div className="w-7 h-7 rounded-full bg-[#0084FF] text-white flex items-center justify-center shrink-0 mb-4">
                      <ShieldCheck className="w-4 h-4" />
                    </div>
                  )}
                  <div className={`max-w-[78%] flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                    <div
                      data-allow-copy="true"
                      className={`px-3.5 py-2 text-[13.5px] leading-relaxed whitespace-pre-wrap break-words select-text ${
                        mine
                          ? 'bg-[#0084FF] text-white rounded-2xl rounded-br-sm'
                          : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 rounded-2xl rounded-bl-sm'
                      }`}
                    >
                      {msg.text}
                    </div>
                    <div className="mt-1 px-1 flex items-center gap-1 text-[10px] text-neutral-400">
                      <span>{formatChatTime(msg.createdAtMs)}</span>
                      {mine && <CheckCheck className="w-3 h-3 text-[#0084FF]" />}
                    </div>
                  </div>
                </div>
              );
            })
          )}
          <div ref={bottomRef} />
        </div>

        {/* Error banner */}
        {error && (
          <div className="px-3.5 py-2 bg-rose-50 dark:bg-rose-950/50 border-t border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2 shrink-0">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span className="line-clamp-2">{error}</span>
          </div>
        )}

        {/* Composer */}
        <form
          onSubmit={handleSend}
          className="px-3 py-2.5 bg-white dark:bg-[#161618] border-t border-neutral-200 dark:border-neutral-800 flex items-center gap-2 shrink-0"
        >
          <input
            ref={inputRef}
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={2000}
            disabled={!hasAccess || sending}
            placeholder={isBn ? 'মেসেজ লিখুন...' : 'Type a message...'}
            className="flex-1 min-w-0 h-10 px-4 rounded-full bg-neutral-100 dark:bg-neutral-800 text-sm text-neutral-900 dark:text-white placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-[#0084FF]/40 select-text disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={!hasAccess || sending || !text.trim()}
            aria-label={isBn ? 'পাঠান' : 'Send'}
            className="w-10 h-10 rounded-full bg-[#0084FF] hover:bg-[#0073E6] text-white flex items-center justify-center transition-colors disabled:opacity-40 cursor-pointer shrink-0"
          >
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          </button>
        </form>
      </div>
    </div>
  );
};
