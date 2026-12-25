import React, { useState } from 'react';
import { X, Plus, Lock, Globe, Check } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { VideoRecord } from '../types/media';

interface SaveToPlaylistModalProps {
  video: VideoRecord;
  onClose: () => void;
}

export const SaveToPlaylistModal: React.FC<SaveToPlaylistModalProps> = ({ video, onClose }) => {
  const { user, playlists, createPlaylist, addVideoToPlaylist, removeVideoFromPlaylist, openAuthModal, tr, lang } = useApp();
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');
  const [visibility, setVisibility] = useState<'public' | 'private'>('public');

  const myPlaylists = playlists.filter((p) => p.ownerUid === user?.uid);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    await createPlaylist(title, '', visibility, video.videoId);
    setTitle('');
    setCreating(false);
  };

  return (
    <div className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#161616] border border-neutral-200 dark:border-neutral-800 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3.5 border-b border-neutral-200 dark:border-neutral-800">
          <h3 className="font-semibold text-sm">{tr('saveToPlaylist')}</h3>
          <button type="button" onClick={onClose} className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-neutral-100 dark:hover:bg-neutral-800">
            <X className="w-4 h-4" />
          </button>
        </div>

        {!user ? (
          <div className="p-5 text-center space-y-3">
            <p className="text-sm text-neutral-500">{tr('signInRequired')}</p>
            <button
              type="button"
              onClick={() => { onClose(); openAuthModal(); }}
              className="h-10 px-5 rounded-xl bg-rose-600 text-white text-sm font-semibold"
            >
              {tr('signIn')}
            </button>
          </div>
        ) : (
          <div className="p-4 space-y-3 max-h-[65vh] overflow-y-auto">
            {myPlaylists.length === 0 && !creating && (
              <p className="text-sm text-neutral-500 text-center py-3">{tr('noPlaylistsYet')}</p>
            )}

            <div className="space-y-1.5">
              {myPlaylists.map((pl) => {
                const included = pl.videoIds.includes(video.videoId);
                return (
                  <button
                    key={pl.playlistId}
                    type="button"
                    onClick={() =>
                      void (included ? removeVideoFromPlaylist(pl.playlistId, video.videoId) : addVideoToPlaylist(pl.playlistId, video))
                    }
                    className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl hover:bg-neutral-100 dark:hover:bg-neutral-800 text-left transition"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                          included ? 'bg-rose-600 border-rose-600 text-white' : 'border-neutral-300 dark:border-neutral-600'
                        }`}
                      >
                        {included && <Check className="w-3.5 h-3.5" />}
                      </span>
                      <span className="text-sm font-medium truncate">{pl.title}</span>
                    </div>
                    {pl.visibility === 'private' ? (
                      <Lock className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                    ) : (
                      <Globe className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>

            {creating ? (
              <form onSubmit={handleCreate} className="pt-2 border-t border-neutral-200 dark:border-neutral-800 space-y-2.5">
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={tr('playlistName')}
                  required
                  maxLength={100}
                  className="w-full h-10 px-3 rounded-xl bg-neutral-100 dark:bg-neutral-900 text-sm focus:outline-none focus:ring-2 focus:ring-rose-500"
                />
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setVisibility('public')}
                    className={`flex-1 h-9 rounded-lg border ${visibility === 'public' ? 'border-rose-600 text-rose-600 font-semibold' : 'border-neutral-200 dark:border-neutral-700'}`}
                  >
                    {lang === 'bn' ? 'পাবলিক' : 'Public'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setVisibility('private')}
                    className={`flex-1 h-9 rounded-lg border ${visibility === 'private' ? 'border-rose-600 text-rose-600 font-semibold' : 'border-neutral-200 dark:border-neutral-700'}`}
                  >
                    {lang === 'bn' ? 'প্রাইভেট' : 'Private'}
                  </button>
                </div>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setCreating(false)} className="h-9 px-3 rounded-lg text-xs font-medium hover:bg-neutral-100 dark:hover:bg-neutral-800">
                    {tr('cancel')}
                  </button>
                  <button type="submit" className="h-9 px-4 rounded-lg bg-rose-600 text-white text-xs font-semibold">
                    {tr('createPlaylist')}
                  </button>
                </div>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setCreating(true)}
                className="w-full h-10 rounded-xl border border-dashed border-neutral-300 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-800 text-sm font-medium flex items-center justify-center gap-2"
              >
                <Plus className="w-4 h-4" />
                {tr('createPlaylist')}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
