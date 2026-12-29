import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Globe,
  ListVideo,
  Lock,
  Play,
  Plus,
  Share2,
  Trash2,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatDuration } from '../lib/format';
import { applyPlaylistSeo } from '../lib/seo';
import type { Playlist } from '../types/media';

interface PlaylistsPageProps {
  playlistId?: string;
  onNavigate: (to: string) => void;
}

export const PlaylistsPage: React.FC<PlaylistsPageProps> = ({ playlistId, onNavigate }) => {
  const {
    user,
    playlists,
    videos,
    createPlaylist,
    updatePlaylist,
    deletePlaylist,
    removeVideoFromPlaylist,
    openAuthModal,
    notify,
    tr,
    lang,
  } = useApp();

  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<'public' | 'private'>('public');

  const activePlaylist = useMemo(
    () => (playlistId ? playlists.find((p) => p.playlistId === playlistId) || null : null),
    [playlistId, playlists]
  );

  useEffect(() => {
    if (playlistId && activePlaylist) {
      applyPlaylistSeo(activePlaylist);
    }
  }, [activePlaylist, playlistId]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    await createPlaylist(title, description, visibility);
    setTitle('');
    setDescription('');
    setCreating(false);
  };

  const moveVideo = async (pl: Playlist, idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= pl.videoIds.length) return;
    const next = [...pl.videoIds];
    [next[idx], next[target]] = [next[target], next[idx]];
    await updatePlaylist(pl.playlistId, { videoIds: next });
  };

  if (playlistId && activePlaylist) {
    const isOwner = user?.uid === activePlaylist.ownerUid;
    const byId = new Map(videos.map((v) => [v.videoId, v]));
    const items = activePlaylist.videoIds.map((id) => byId.get(id)).filter((v): v is NonNullable<typeof v> => Boolean(v));

    return (
      <div className="max-w-5xl mx-auto px-3 sm:px-6 py-6 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs text-neutral-500">
              {activePlaylist.visibility === 'private' ? <Lock className="w-3.5 h-3.5" /> : <Globe className="w-3.5 h-3.5" />}
              <span className="capitalize">{activePlaylist.visibility}</span>
              <span>· {items.length} {tr('videos')}</span>
            </div>
            <h1 className="text-2xl font-bold">{activePlaylist.title}</h1>
            {activePlaylist.description && <p className="text-sm text-neutral-500">{activePlaylist.description}</p>}
          </div>

          <div className="flex items-center gap-2">
            {items.length > 0 && (
              <button
                type="button"
                onClick={() => onNavigate(`/watch/${encodeURIComponent(items[0].videoId)}`)}
                className="h-10 px-5 rounded-full bg-rose-600 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                <Play className="w-4 h-4" fill="currentColor" />
                {tr('watchAll')}
              </button>
            )}
            <button
              type="button"
              onClick={async () => {
                const url = `${window.location.origin}/playlist/${encodeURIComponent(activePlaylist.playlistId)}`;
                await navigator.clipboard.writeText(url).catch(() => {});
                notify(tr('copiedLink'), 'success');
              }}
              className="h-10 px-4 rounded-full bg-neutral-100 dark:bg-neutral-800 text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Share2 className="w-4 h-4" />
              {tr('share')}
            </button>
            {isOwner && (
              <button
                type="button"
                onClick={async () => {
                  await deletePlaylist(activePlaylist.playlistId);
                  onNavigate('/playlists');
                }}
                className="h-10 w-10 rounded-full bg-rose-50 dark:bg-rose-950/30 text-rose-600 flex items-center justify-center cursor-pointer"
                title={tr('delete')}
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {items.length === 0 ? (
          <div className="py-16 text-center text-sm text-neutral-500 border border-dashed border-neutral-300 dark:border-neutral-800 rounded-2xl">
            {tr('noVideosYet')}
          </div>
        ) : (
          <div className="space-y-2">
            {items.map((v, idx) => (
              <div
                key={v.videoId}
                className="flex items-center gap-3 p-2.5 rounded-2xl border border-neutral-200 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-900"
              >
                <span className="w-6 text-center text-xs font-mono text-neutral-400">{idx + 1}</span>
                <button
                  type="button"
                  onClick={() => onNavigate(`/watch/${encodeURIComponent(v.videoId)}`)}
                  className="relative w-32 aspect-video rounded-lg overflow-hidden bg-neutral-200 dark:bg-neutral-800 shrink-0 cursor-pointer"
                >
                  {v.thumbnailUrl && <img src={v.thumbnailUrl} alt={v.title} className="w-full h-full object-cover" />}
                  <span className="absolute bottom-1 right-1 bg-black/80 text-white text-[10px] font-mono px-1 rounded">
                    {formatDuration(v.durationSec)}
                  </span>
                </button>
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => onNavigate(`/watch/${encodeURIComponent(v.videoId)}`)}
                    className="font-semibold text-sm line-clamp-1 hover:text-rose-600 cursor-pointer text-left"
                  >
                    {v.title}
                  </button>
                  <p className="text-xs text-neutral-500">{v.channelName}</p>
                </div>
                {isOwner && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button type="button" onClick={() => void moveVideo(activePlaylist, idx, -1)} disabled={idx === 0} className="w-8 h-8 rounded-full hover:bg-neutral-200 dark:hover:bg-neutral-800 disabled:opacity-30 flex items-center justify-center cursor-pointer">
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button type="button" onClick={() => void moveVideo(activePlaylist, idx, 1)} disabled={idx === items.length - 1} className="w-8 h-8 rounded-full hover:bg-neutral-200 dark:hover:bg-neutral-800 disabled:opacity-30 flex items-center justify-center cursor-pointer">
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button type="button" onClick={() => void removeVideoFromPlaylist(activePlaylist.playlistId, v.videoId)} className="w-8 h-8 rounded-full hover:bg-rose-100 dark:hover:bg-rose-950/40 text-rose-600 flex items-center justify-center cursor-pointer">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-6 py-6 space-y-6">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <ListVideo className="w-6 h-6 text-rose-600" />
          {tr('playlistsTitle')}
        </h1>
        <button
          type="button"
          onClick={() => (user ? setCreating((v) => !v) : openAuthModal())}
          className="h-10 px-5 rounded-full bg-rose-600 text-white text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          {tr('createPlaylist')}
        </button>
      </div>

      {creating && (
        <form onSubmit={handleCreate} className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#141414] p-5 space-y-3 max-w-lg">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={tr('playlistName')}
            required
            maxLength={100}
            className="w-full h-10 px-3 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-sm"
          />
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={tr('descPlaceholder')}
            rows={2}
            maxLength={500}
            className="w-full p-3 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-sm resize-none"
          />
          <div className="flex items-center gap-2 text-xs">
            <button type="button" onClick={() => setVisibility('public')} className={`h-9 px-4 rounded-lg border cursor-pointer ${visibility === 'public' ? 'border-rose-600 text-rose-600 font-semibold' : 'border-neutral-300 dark:border-neutral-700'}`}>
              {lang === 'bn' ? 'পাবলিক' : 'Public'}
            </button>
            <button type="button" onClick={() => setVisibility('private')} className={`h-9 px-4 rounded-lg border cursor-pointer ${visibility === 'private' ? 'border-rose-600 text-rose-600 font-semibold' : 'border-neutral-300 dark:border-neutral-700'}`}>
              {lang === 'bn' ? 'প্রাইভেট' : 'Private'}
            </button>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCreating(false)} className="h-9 px-3 rounded-lg text-sm cursor-pointer">{tr('cancel')}</button>
            <button type="submit" className="h-9 px-4 rounded-lg bg-rose-600 text-white text-sm font-semibold cursor-pointer">{tr('createPlaylist')}</button>
          </div>
        </form>
      )}

      {playlists.length === 0 ? (
        <div className="py-16 text-center text-sm text-neutral-500 border border-dashed border-neutral-300 dark:border-neutral-800 rounded-2xl">
          {tr('noPlaylistsYet')}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {playlists.map((pl) => (
            <button
              key={pl.playlistId}
              type="button"
              onClick={() => onNavigate(`/playlist/${encodeURIComponent(pl.playlistId)}`)}
              className="text-left rounded-2xl overflow-hidden border border-neutral-200 dark:border-neutral-800 hover:border-rose-500 transition cursor-pointer"
            >
              <div className="relative aspect-video bg-neutral-200 dark:bg-neutral-800 flex items-center justify-center">
                {pl.thumbnailUrl ? <img src={pl.thumbnailUrl} alt={pl.title} className="w-full h-full object-cover" /> : <ListVideo className="w-10 h-10 text-neutral-400" />}
                <span className="absolute bottom-2 right-2 rounded-md bg-black/80 text-white text-[11px] font-semibold px-2 py-0.5">
                  {pl.videoIds.length} {tr('videos')}
                </span>
              </div>
              <div className="p-3.5 space-y-1">
                <p className="font-semibold text-sm line-clamp-1">{pl.title}</p>
                <p className="text-xs text-neutral-500 flex items-center gap-1 capitalize">
                  {pl.visibility === 'private' ? <Lock className="w-3 h-3" /> : <Globe className="w-3 h-3" />}
                  {pl.visibility}
                </p>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
