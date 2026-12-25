import React, { useEffect, useState } from 'react';
import { Bookmark, Film, History, ListVideo, PauseCircle, PlayCircle, Trash2, UploadCloud, UserCircle2, Video } from 'lucide-react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { mapVideoDoc, useApp } from '../context/AppContext';
import { db } from '../lib/firebase';
import { formatDuration, formatRelativeTime } from '../lib/format';
import type { VideoRecord } from '../types/media';

interface LibraryPageProps {
  initialTab?: string;
  onOpenVideoId: (videoId: string) => void;
  onNavigate: (to: string) => void;
}

export const LibraryPage: React.FC<LibraryPageProps> = ({
  initialTab = 'saved',
  onOpenVideoId,
  onNavigate,
}) => {
  const {
    lang,
    tr,
    user,
    profile,
    savedVideos,
    watchHistory,
    clearWatchHistory,
    toggleHistoryPaused,
    deleteVideoRecord,
    openAuthModal,
  } = useApp();

  const [tab, setTab] = useState<'saved' | 'history' | 'mine'>(
    initialTab === 'history' ? 'history' : initialTab === 'mine' ? 'mine' : 'saved'
  );
  const [myVideos, setMyVideos] = useState<VideoRecord[]>([]);

  useEffect(() => {
    if (initialTab === 'history' || initialTab === 'saved' || initialTab === 'mine') {
      setTab(initialTab);
    }
  }, [initialTab]);

  useEffect(() => {
    if (!user) { setMyVideos([]); return; }
    let cancelled = false;
    getDocs(query(collection(db, 'videos'), where('ownerUid', '==', user.uid), limit(60)))
      .then((snap) => {
        if (cancelled) return;
        setMyVideos(
          snap.docs
            .map((d) => mapVideoDoc(d.id, d.data() as Record<string, unknown>))
            .sort((a, b) => b.createdAtMs - a.createdAtMs)
        );
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [user]);

  if (!user) {
    return (
      <div className="max-w-lg mx-auto px-4 py-20 text-center space-y-4">
        <Bookmark className="w-12 h-12 text-neutral-400 mx-auto" />
        <h1 className="text-xl font-bold">{tr('libraryTitle')}</h1>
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

  return (
    <div className="max-w-[1400px] mx-auto px-3 sm:px-6 pt-4 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl sm:text-2xl font-bold">{tr('libraryTitle')}</h1>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('/playlists')}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-neutral-100 dark:bg-neutral-800 text-xs font-semibold cursor-pointer"
          >
            <ListVideo className="w-3.5 h-3.5" />
            {tr('navPlaylists')}
          </button>
          {tab === 'history' && (
            <>
              <button
                type="button"
                onClick={() => void toggleHistoryPaused()}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-neutral-100 dark:bg-neutral-800 text-xs font-semibold cursor-pointer"
              >
                {profile?.historyPaused ? <PlayCircle className="w-3.5 h-3.5 text-emerald-600" /> : <PauseCircle className="w-3.5 h-3.5" />}
                {profile?.historyPaused ? tr('resumeHistory') : tr('pauseHistory')}
              </button>
              {watchHistory.length > 0 && (
                <button
                  type="button"
                  onClick={() => void clearWatchHistory()}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{tr('clearHistory')}</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 border-b border-neutral-200 dark:border-neutral-800 pb-2 overflow-x-auto no-scrollbar">
        {[
          { id: 'saved' as const, label: tr('navSaved'), icon: Bookmark, count: savedVideos.length },
          { id: 'history' as const, label: tr('navHistory'), icon: History, count: watchHistory.length },
          { id: 'mine' as const, label: tr('navMyVideos'), icon: Video, count: myVideos.length },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-2 h-9 px-4 rounded-full text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                active ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900' : 'bg-neutral-100 dark:bg-neutral-800'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
              <span className="font-mono text-xs opacity-75 tabular-nums">{item.count}</span>
            </button>
          );
        })}
      </div>

      {tab === 'saved' && (
        savedVideos.length === 0 ? (
          <p className="py-14 text-center text-sm text-neutral-500">{tr('noSavedVideos')}</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {savedVideos.map((s) => (
              <button key={s.videoId} type="button" onClick={() => onOpenVideoId(s.videoId)} className="text-left group space-y-2 cursor-pointer">
                <div className="relative aspect-video rounded-xl overflow-hidden bg-neutral-200 dark:bg-neutral-800">
                  {s.thumbnailUrl ? <img src={s.thumbnailUrl} alt={s.title} className="w-full h-full object-cover" /> : <div className="w-full h-full flex items-center justify-center text-neutral-400"><Film className="w-7 h-7" /></div>}
                  <span className="absolute bottom-1.5 right-1.5 rounded bg-black/80 px-1.5 py-0.5 font-mono text-[10px] text-white tabular-nums">{formatDuration(s.durationSec)}</span>
                </div>
                <p className="text-sm font-semibold line-clamp-2 group-hover:text-rose-600">{s.title}</p>
                <p className="text-xs text-neutral-500 truncate">{s.channelName} · {formatRelativeTime(s.savedAtMs, lang)}</p>
              </button>
            ))}
          </div>
        )
      )}

      {tab === 'history' && (
        watchHistory.length === 0 ? (
          <p className="py-14 text-center text-sm text-neutral-500">{tr('noWatchHistory')}</p>
        ) : (
          <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
            {watchHistory.map((h) => (
              <button key={h.videoId} type="button" onClick={() => onOpenVideoId(h.videoId)} className="w-full py-3 flex items-center gap-3 text-left hover:bg-neutral-50 dark:hover:bg-neutral-800/40 rounded-xl px-2 cursor-pointer">
                <div className="relative w-36 aspect-video rounded-lg overflow-hidden bg-neutral-200 dark:bg-neutral-800 shrink-0">
                  {h.thumbnailUrl ? <img src={h.thumbnailUrl} alt={h.title} className="w-full h-full object-cover" /> : <div className="w-full h-full flex items-center justify-center text-neutral-400"><Film className="w-6 h-6" /></div>}
                  <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1 py-0.5 font-mono text-[10px] text-white tabular-nums">{formatDuration(h.durationSec)}</span>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold line-clamp-2">{h.title}</p>
                  <p className="mt-1 text-xs text-neutral-500 truncate">{h.channelName} · {formatRelativeTime(h.watchedAtMs, lang)}</p>
                </div>
              </button>
            ))}
          </div>
        )
      )}

      {tab === 'mine' && (
        myVideos.length === 0 ? (
          <div className="py-14 text-center space-y-3">
            <p className="text-sm text-neutral-500">{tr('noMyVideos')}</p>
            <button type="button" onClick={() => onNavigate('/upload')} className="inline-flex items-center gap-1.5 h-10 px-5 rounded-full bg-rose-600 text-white text-sm font-semibold cursor-pointer">
              <UploadCloud className="w-4 h-4" />
              <span>{tr('upload')}</span>
            </button>
          </div>
        ) : (
          <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
            {myVideos.map((v) => (
              <div key={v.videoId} className="py-3 flex items-center gap-3">
                <button type="button" onClick={() => onOpenVideoId(v.videoId)} className="relative w-36 aspect-video rounded-lg overflow-hidden bg-neutral-200 dark:bg-neutral-800 shrink-0 cursor-pointer">
                  {v.thumbnailUrl ? <img src={v.thumbnailUrl} alt={v.title} className="w-full h-full object-cover" /> : <div className="w-full h-full flex items-center justify-center text-neutral-400"><Film className="w-6 h-6" /></div>}
                  <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1 py-0.5 font-mono text-[10px] text-white tabular-nums">{formatDuration(v.durationSec)}</span>
                </button>
                <div className="min-w-0 flex-1">
                  <button type="button" onClick={() => onOpenVideoId(v.videoId)} className="text-left text-sm font-semibold line-clamp-2 hover:text-rose-600 cursor-pointer">{v.title}</button>
                  <p className="mt-1 text-xs text-neutral-500 capitalize">{v.visibility} · {v.views} {tr('views')} · {formatRelativeTime(v.createdAtMs, lang)}</p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await deleteVideoRecord(v);
                    setMyVideos((prev) => prev.filter((item) => item.videoId !== v.videoId));
                  }}
                  className="h-9 px-3 rounded-full bg-neutral-100 dark:bg-neutral-800 hover:bg-rose-600 hover:text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{tr('delete')}</span>
                </button>
              </div>
            ))}
          </div>
        )
      )}
    </div>
  );
};
