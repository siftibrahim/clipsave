import React, { useMemo, useState } from 'react';
import {
  Bell,
  BellOff,
  BellRing,
  CheckCheck,
  Clapperboard,
  Heart,
  MessageCircle,
  Radio,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatRelativeTime } from '../lib/format';
import type { NotificationItem } from '../types/media';

interface NotificationCenterProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (to: string) => void;
}

type NotifFilter = 'all' | 'uploads' | 'activity';

function extractVideoIdFromLink(link: string): string | null {
  if (!link) return null;
  const watchMatch = /^\/watch\/([^/?#]+)/.exec(link);
  if (watchMatch) return decodeURIComponent(watchMatch[1]);
  const qIdx = link.indexOf('?');
  if (link.startsWith('/shorts') && qIdx !== -1) {
    try {
      const id = new URLSearchParams(link.slice(qIdx + 1)).get('id');
      if (id) return id;
    } catch {
      // ignore
    }
  }
  return null;
}

function getTypeBadge(type: NotificationItem['type']) {
  switch (type) {
    case 'subscribe':
      return { Icon: UserPlus, cls: 'bg-sky-600 text-white' };
    case 'like':
      return { Icon: Heart, cls: 'bg-rose-600 text-white' };
    case 'comment':
    case 'reply':
      return { Icon: MessageCircle, cls: 'bg-emerald-600 text-white' };
    case 'live':
      return { Icon: Radio, cls: 'bg-red-600 text-white' };
    case 'upload':
      return { Icon: Clapperboard, cls: 'bg-rose-600 text-white' };
    default:
      return { Icon: Bell, cls: 'bg-neutral-700 text-white' };
  }
}

export const NotificationCenter: React.FC<NotificationCenterProps> = ({
  open,
  onClose,
  onNavigate,
}) => {
  const {
    lang,
    tr,
    notifications,
    unreadNotifications,
    markNotificationRead,
    markAllNotificationsRead,
    deleteNotification,
    browserNotifPermission,
    browserNotifEnabled,
    requestBrowserNotifications,
    videos,
    resolveChannelMeta,
  } = useApp();
  const [filter, setFilter] = useState<NotifFilter>('all');
  const isBn = lang === 'bn';

  const videoMap = useMemo(() => {
    const map = new Map<string, (typeof videos)[number]>();
    videos.forEach((v) => map.set(v.videoId, v));
    return map;
  }, [videos]);

  const filtered = useMemo(() => {
    if (filter === 'uploads') {
      return notifications.filter((n) => n.type === 'upload' || n.type === 'live');
    }
    if (filter === 'activity') {
      return notifications.filter(
        (n) => n.type === 'subscribe' || n.type === 'like' || n.type === 'comment' || n.type === 'reply'
      );
    }
    return notifications;
  }, [filter, notifications]);

  if (!open) return null;

  return (
    <>
      <div
        className="fixed inset-0 z-40 bg-black/35 sm:bg-black/20 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-label={tr('notifications')}
        className="fixed z-50 left-2 right-2 top-[60px] sm:left-1/2 sm:right-auto sm:-translate-x-1/2 sm:w-full sm:max-w-[440px] md:left-auto md:right-4 md:translate-x-0 md:top-[56px] md:max-w-[420px] max-h-[calc(100dvh-84px)] rounded-2xl bg-white dark:bg-[#181818] border border-neutral-200 dark:border-neutral-800 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="font-bold text-[15px] truncate">{tr('notifications')}</h2>
            {unreadNotifications > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold tabular-nums leading-none">
                {unreadNotifications > 99 ? '99+' : unreadNotifications}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {browserNotifPermission !== 'unsupported' && (
              <button
                type="button"
                onClick={() => void requestBrowserNotifications()}
                title={
                  browserNotifPermission === 'granted' && browserNotifEnabled
                    ? isBn
                      ? 'ব্রাউজার নোটিফিকেশন চালু আছে'
                      : 'Push alerts on'
                    : isBn
                      ? 'ব্রাউজার নোটিফিকেশন চালু করুন'
                      : 'Enable push alerts'
                }
                className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-[11px] font-semibold cursor-pointer transition-colors ${
                  browserNotifPermission === 'granted' && browserNotifEnabled
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                    : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-700'
                }`}
              >
                {browserNotifPermission === 'granted' && browserNotifEnabled ? (
                  <BellRing className="w-3 h-3" />
                ) : (
                  <BellOff className="w-3 h-3" />
                )}
                <span>
                  {browserNotifPermission === 'granted' && browserNotifEnabled
                    ? isBn
                      ? 'চালু'
                      : 'On'
                    : isBn
                      ? 'পুশ'
                      : 'Push'}
                </span>
              </button>
            )}
            {unreadNotifications > 0 && (
              <button
                type="button"
                onClick={() => void markAllNotificationsRead()}
                title={tr('markAllRead')}
                className="inline-flex items-center gap-1 h-7 px-2 rounded-full text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer transition-colors"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span className="hidden xs:inline">{isBn ? 'সব পড়া' : 'Read all'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-center cursor-pointer"
              aria-label={tr('close')}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* YouTube-style Filter Chips */}
        <div className="px-3.5 py-2 border-b border-neutral-100 dark:border-neutral-800/80 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
          {([
            { id: 'all', label: isBn ? 'সব' : 'All' },
            { id: 'uploads', label: isBn ? 'আপলোড ও লাইভ' : 'Uploads & Live' },
            { id: 'activity', label: isBn ? 'সাবস্ক্রাইব ও রিঅ্যাকশন' : 'Activity' },
          ] as const).map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => setFilter(chip.id)}
              className={`h-7 px-3 rounded-full text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                filter === chip.id
                  ? 'bg-neutral-950 dark:bg-white text-white dark:text-neutral-950'
                  : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-700'
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>

        {/* List */}
        <div className="flex-1 overflow-y-auto divide-y divide-neutral-100 dark:divide-neutral-800/70">
          {filtered.length === 0 ? (
            <div className="py-12 px-6 text-center space-y-2">
              <div className="w-12 h-12 rounded-full bg-neutral-100 dark:bg-neutral-800 text-neutral-400 mx-auto flex items-center justify-center">
                <Bell className="w-6 h-6" />
              </div>
              <p className="text-sm font-semibold text-neutral-700 dark:text-neutral-200">
                {tr('noNotifications')}
              </p>
              <p className="text-xs text-neutral-500">
                {isBn
                  ? 'সাবস্ক্রাইব করা চ্যানেল নতুন ভিডিও আপলোড করলে বা কেউ সাবস্ক্রাইব করলে এখানে রিয়েল-টাইম নোটিফিকেশন আসবে।'
                  : 'Real-time alerts appear here when subscribed channels upload or someone subscribes to you.'}
              </p>
            </div>
          ) : (
            filtered.map((n) => {
              const videoId = extractVideoIdFromLink(n.link);
              const linkedVideo = videoId ? videoMap.get(videoId) : undefined;
              const { Icon, cls } = getTypeBadge(n.type);
              const liveMeta = linkedVideo
                ? resolveChannelMeta(linkedVideo.ownerUid, {
                    name: linkedVideo.channelName,
                    avatarUrl: linkedVideo.channelAvatar,
                  })
                : null;
              const avatarUrl = liveMeta?.avatarUrl || linkedVideo?.channelAvatar || '';
              const avatarLetter = (liveMeta?.name || linkedVideo?.channelName || n.title || 'T').trim().charAt(0).toUpperCase();

              return (
                <div
                  key={n.notifId}
                  className={`group flex items-start gap-2.5 px-3 py-3 transition-colors ${
                    !n.read
                      ? 'bg-rose-50/55 dark:bg-rose-950/20 hover:bg-rose-50 dark:hover:bg-rose-950/30'
                      : 'hover:bg-neutral-50 dark:hover:bg-neutral-800/50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (!n.read) void markNotificationRead(n.notifId);
                      onClose();
                      onNavigate(n.link || '/');
                    }}
                    className="flex-1 min-w-0 flex items-start gap-2.5 text-left cursor-pointer"
                  >
                    {/* Unread indicator dot */}
                    <span className="mt-4 w-2 h-2 shrink-0 flex items-center justify-center">
                      {!n.read && <span className="w-2 h-2 rounded-full bg-rose-600" />}
                    </span>

                    {/* Avatar + type badge */}
                    <div className="relative w-10 h-10 shrink-0">
                      {avatarUrl ? (
                        <img
                          src={avatarUrl}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="w-10 h-10 rounded-full object-cover bg-neutral-200 dark:bg-neutral-800"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-full bg-neutral-200 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200 font-bold text-sm flex items-center justify-center">
                          {avatarLetter}
                        </div>
                      )}
                      <span
                        className={`absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full ring-2 ring-white dark:ring-[#181818] flex items-center justify-center ${cls}`}
                      >
                        <Icon className="w-2.5 h-2.5" />
                      </span>
                    </div>

                    {/* Text */}
                    <div className="flex-1 min-w-0 space-y-1">
                      <p
                        className={`text-[13px] leading-snug line-clamp-2 ${
                          !n.read
                            ? 'font-semibold text-neutral-950 dark:text-white'
                            : 'font-normal text-neutral-700 dark:text-neutral-300'
                        }`}
                      >
                        {n.title}
                      </p>
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                        {formatRelativeTime(n.createdAtMs, lang)}
                        {n.type === 'upload' && linkedVideo?.isShort ? ' · Shorts' : ''}
                      </p>
                    </div>

                    {/* Video thumbnail preview (YouTube-style right column) */}
                    {linkedVideo?.thumbnailUrl && (
                      <div className="w-16 aspect-video rounded-md overflow-hidden bg-neutral-900 shrink-0 mt-0.5">
                        <img
                          src={linkedVideo.thumbnailUrl}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </div>
                    )}
                  </button>

                  {/* Remove single notification */}
                  <button
                    type="button"
                    onClick={() => void deleteNotification(n.notifId)}
                    title={isBn ? 'মুছে ফেলুন' : 'Dismiss'}
                    aria-label={isBn ? 'মুছে ফেলুন' : 'Dismiss notification'}
                    className="w-7 h-7 rounded-full hover:bg-neutral-200/80 dark:hover:bg-neutral-700 flex items-center justify-center text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 shrink-0 cursor-pointer mt-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </>
  );
};
