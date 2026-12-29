import React, { useMemo } from 'react';
import { TvMinimalPlay, UserCircle2 } from 'lucide-react';
import { VideoCard } from '../components/VideoCard';
import { useApp } from '../context/AppContext';
import type { VideoRecord } from '../types/media';

interface SubscriptionsPageProps {
  onOpenVideo: (video: VideoRecord) => void;
  onNavigate: (to: string) => void;
}

export const SubscriptionsPage: React.FC<SubscriptionsPageProps> = ({
  onOpenVideo,
  onNavigate,
}) => {
  const { tr, user, subscriptions, videos, openAuthModal, isChannelVerified, resolveChannelMeta } = useApp();

  const subbedUids = useMemo(
    () => new Set(subscriptions.map((s) => s.channelUid)),
    [subscriptions]
  );

  const feed = useMemo(
    () => videos.filter((v) => subbedUids.has(v.ownerUid)),
    [subbedUids, videos]
  );

  if (!user) {
    return (
      <div className="max-w-lg mx-auto px-4 py-20 text-center space-y-4">
        <TvMinimalPlay className="w-12 h-12 text-neutral-400 mx-auto" />
        <h1 className="text-xl font-bold">{tr('subsTitle')}</h1>
        <p className="text-sm text-neutral-600 dark:text-neutral-400">{tr('signInRequired')}</p>
        <button
          type="button"
          onClick={openAuthModal}
          className="inline-flex items-center gap-2 h-10 px-5 rounded-full bg-rose-600 text-white text-sm font-semibold cursor-pointer"
        >
          <UserCircle2 className="w-4 h-4" />
          <span>{tr('signIn')}</span>
        </button>
      </div>
    );
  }

  if (subscriptions.length === 0) {
    return (
      <div className="max-w-lg mx-auto px-4 py-20 text-center space-y-3">
        <TvMinimalPlay className="w-12 h-12 text-neutral-400 mx-auto" />
        <h1 className="text-xl font-bold">{tr('subsEmptyTitle')}</h1>
        <p className="text-sm text-neutral-600 dark:text-neutral-400">{tr('subsEmptyDesc')}</p>
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="h-10 px-5 rounded-full bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 text-sm font-semibold cursor-pointer"
        >
          {tr('navHome')}
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-[1600px] mx-auto px-3 sm:px-6 pt-4 space-y-6">
      <h1 className="text-xl sm:text-2xl font-bold text-neutral-900 dark:text-white">
        {tr('subsTitle')}
      </h1>

      {/* Subscribed Channels Avatar Strip */}
      <div className="flex items-center gap-4 overflow-x-auto no-scrollbar pb-2">
        {subscriptions.map((sub) => {
          const meta = resolveChannelMeta(sub.channelUid, {
            name: sub.channelName,
            avatarUrl: sub.channelAvatar,
          });
          const name = meta.name || sub.channelName;
          const avatar = meta.avatarUrl || sub.channelAvatar || '';
          return (
            <button
              key={sub.channelUid}
              type="button"
              onClick={() => onNavigate(`/channel/${encodeURIComponent(sub.channelUid)}`)}
              className="flex flex-col items-center gap-1.5 shrink-0 w-16 cursor-pointer group"
            >
              <div className="w-14 h-14 rounded-full overflow-hidden bg-neutral-200 dark:bg-neutral-800 ring-2 ring-transparent group-hover:ring-rose-500 transition-all">
                {avatar ? (
                  <img src={avatar} alt={name} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full bg-rose-600 text-white text-lg font-bold flex items-center justify-center">
                    {name.charAt(0).toUpperCase()}
                  </div>
                )}
              </div>
              <span className="text-[11px] text-neutral-700 dark:text-neutral-300 truncate w-full text-center">
                {name}
              </span>
            </button>
          );
        })}
      </div>

      {feed.length === 0 ? (
        <p className="text-sm text-neutral-500 py-10 text-center">{tr('noChannelVideos')}</p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-4 gap-y-7">
          {feed.map((v) => (
            <VideoCard
              key={v.videoId}
              video={v}
              verified={isChannelVerified(v.ownerUid)}
              onOpen={onOpenVideo}
              onOpenChannel={(uid) => onNavigate(`/channel/${encodeURIComponent(uid)}`)}
            />
          ))}
        </div>
      )}
    </div>
  );
};
