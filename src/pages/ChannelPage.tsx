import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BadgeCheck,
  Bell,
  Camera,
  Heart,
  ImagePlus,
  Loader2,
  LogOut,
  Plus,
  Radio,
  Trash2,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import defaultBanner from '../assets/images/channel_banner_art_1798189639962.jpg';
import { VerificationGate } from '../components/VerificationGate';
import { VideoCard } from '../components/VideoCard';
import { mapChannelDoc, mapVideoDoc, tsToMs, useApp } from '../context/AppContext';
import { db } from '../lib/firebase';
import { formatRelativeTime } from '../lib/format';
import { uploadMediaFile } from '../lib/storage';
import type { Channel, CommunityPost, NotifyMode, VideoRecord } from '../types/media';

interface ChannelPageProps {
  channelUid: string;
  onNavigate: (to: string) => void;
}

type ChannelTab = 'videos' | 'shorts' | 'live' | 'playlists' | 'community' | 'about';

export const ChannelPage: React.FC<ChannelPageProps> = ({ channelUid, onNavigate }) => {
  const {
    user,
    isAdmin,
    phoneVerified,
    subscriptions,
    isSubscribed,
    toggleSubscribe,
    updateSubscriptionNotifyMode,
    updateMyChannel,
    signOutUser,
    playlists,
    liveStreams,
    openAuthModal,
    notify,
    tr,
    lang,
  } = useApp();

  const [channel, setChannel] = useState<Channel | null>(null);
  const [channelVideos, setChannelVideos] = useState<VideoRecord[]>([]);
  const [posts, setPosts] = useState<CommunityPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<ChannelTab>('videos');

  // Edit channel state
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editHandle, setEditHandle] = useState('');
  const [editBio, setEditBio] = useState('');
  const [uploadingAsset, setUploadingAsset] = useState(false);
  const avatarRef = useRef<HTMLInputElement | null>(null);
  const bannerRef = useRef<HTMLInputElement | null>(null);

  // Community post composer
  const [postText, setPostText] = useState('');
  const [postImage, setPostImage] = useState<File | null>(null);
  const [pollEnabled, setPollEnabled] = useState(false);
  const [pollInputs, setPollInputs] = useState(['', '']);
  const [posting, setPosting] = useState(false);

  const isOwner = Boolean(user && user.uid === channelUid);
  const subEntry = subscriptions.find((s) => s.channelUid === channelUid);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([
      getDoc(doc(db, 'channels', channelUid)),
      getDocs(query(collection(db, 'videos'), where('ownerUid', '==', channelUid))),
      getDocs(query(collection(db, 'communityPosts'), where('ownerUid', '==', channelUid))).catch(() => null),
    ])
      .then(([chSnap, vSnap, pSnap]) => {
        if (!active) return;
        if (chSnap.exists()) {
          const ch = mapChannelDoc(chSnap.id, chSnap.data() as Record<string, unknown>);
          setChannel(ch);
          setEditName(ch.name);
          setEditHandle(ch.handle);
          setEditBio(ch.description);
        } else {
          setChannel(null);
        }
        const loadedVideos = vSnap.docs
          .map((d) => mapVideoDoc(d.id, d.data() as Record<string, unknown>))
          .filter((v) => v.visibility === 'public' || isOwner || isAdmin)
          .sort((a, b) => b.createdAtMs - a.createdAtMs);
        setChannelVideos(loadedVideos);

        const loadedPosts: CommunityPost[] = (pSnap?.docs || [])
          .map((d) => {
            const x = d.data() as Record<string, unknown>;
            return {
              postId: String(x.postId || d.id),
              ownerUid: String(x.ownerUid || ''),
              channelName: String(x.channelName || ''),
              channelAvatar: x.channelAvatar ? String(x.channelAvatar) : undefined,
              text: String(x.text || ''),
              imageUrl: x.imageUrl ? String(x.imageUrl) : undefined,
              pollOptions: Array.isArray(x.pollOptions) ? x.pollOptions.map(String) : undefined,
              pollCounts: Array.isArray(x.pollCounts) ? x.pollCounts.map(Number) : undefined,
              likesCount: Number(x.likesCount || 0),
              createdAtMs: tsToMs(x.createdAt),
            };
          })
          .sort((a, b) => b.createdAtMs - a.createdAtMs);
        setPosts(loadedPosts);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [channelUid, isAdmin, isOwner]);

  const regularVideos = useMemo(() => channelVideos.filter((v) => !v.isShort), [channelVideos]);
  const shortVideos = useMemo(() => channelVideos.filter((v) => v.isShort), [channelVideos]);
  const chLive = useMemo(() => liveStreams.filter((s) => s.ownerUid === channelUid), [channelUid, liveStreams]);
  const chPlaylists = useMemo(() => playlists.filter((p) => p.ownerUid === channelUid), [channelUid, playlists]);

  const handleSaveChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateMyChannel({ name: editName, handle: editHandle, description: editBio });
    setChannel((prev) => (prev ? { ...prev, name: editName, handle: editHandle, description: editBio } : prev));
    setEditing(false);
  };

  const handleAssetUpload = async (file: File, kind: 'avatar' | 'banner') => {
    setUploadingAsset(true);
    try {
      const up = await uploadMediaFile(file, kind, file.name);
      await updateMyChannel(kind === 'avatar' ? { avatarUrl: up.url } : { bannerUrl: up.url });
      setChannel((prev) => (prev ? { ...prev, [kind === 'avatar' ? 'avatarUrl' : 'bannerUrl']: up.url } : prev));
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Upload failed.', 'error');
    } finally {
      setUploadingAsset(false);
    }
  };

  const handleCreatePost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !channel || !postText.trim()) return;
    if (!isAdmin && (!user.emailVerified || !phoneVerified)) {
      notify(tr('creatorVerifyDesc'), 'info');
      return;
    }
    setPosting(true);
    try {
      let imageUrl = '';
      if (postImage) {
        const up = await uploadMediaFile(postImage, 'postImage', postImage.name);
        imageUrl = up.url;
      }
      const cleanPolls = pollEnabled ? pollInputs.map((s) => s.trim()).filter(Boolean).slice(0, 6) : [];
      const postId = `post-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const payload: Record<string, unknown> = {
        postId,
        ownerUid: user.uid,
        channelName: channel.name.slice(0, 80),
        channelAvatar: (channel.avatarUrl || '').slice(0, 500),
        text: postText.trim().slice(0, 2000),
        imageUrl,
        likesCount: 0,
        createdAt: serverTimestamp(),
      };
      if (cleanPolls.length >= 2) {
        payload.pollOptions = cleanPolls;
        payload.pollCounts = cleanPolls.map(() => 0);
      }
      await setDoc(doc(db, 'communityPosts', postId), payload);
      setPosts((prev) => [
        {
          postId,
          ownerUid: user.uid,
          channelName: channel.name,
          channelAvatar: channel.avatarUrl,
          text: postText.trim(),
          imageUrl: imageUrl || undefined,
          pollOptions: cleanPolls.length >= 2 ? cleanPolls : undefined,
          pollCounts: cleanPolls.length >= 2 ? cleanPolls.map(() => 0) : undefined,
          likesCount: 0,
          createdAtMs: Date.now(),
        },
        ...prev,
      ]);
      setPostText('');
      setPostImage(null);
      setPollEnabled(false);
      setPollInputs(['', '']);
      notify(tr('savedSuccess'), 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to post.', 'error');
    } finally {
      setPosting(false);
    }
  };

  const handleVotePoll = async (post: CommunityPost, idx: number) => {
    if (!user) { openAuthModal(); return; }
    if (!user.emailVerified) { notify(tr('verifyEmailBanner'), 'info'); return; }
    if (!post.pollCounts) return;
    const nextCounts = post.pollCounts.map((c, i) => (i === idx ? c + 1 : c));
    await updateDoc(doc(db, 'communityPosts', post.postId), { pollCounts: nextCounts }).catch(() => {});
    setPosts((prev) => prev.map((p) => (p.postId === post.postId ? { ...p, pollCounts: nextCounts } : p)));
  };

  if (loading) {
    return <div className="p-10 text-center text-sm text-neutral-500">{tr('loading')}</div>;
  }

  if (!channel) {
    return <div className="p-16 text-center text-sm text-neutral-500">{tr('channelNotFound')}</div>;
  }

  return (
    <div className="max-w-6xl mx-auto pb-12">
      {/* Banner */}
      <div className="relative h-36 sm:h-52 md:h-60 bg-neutral-200 dark:bg-neutral-800 md:rounded-b-2xl overflow-hidden">
        <img src={channel.bannerUrl || defaultBanner} alt={channel.name} className="w-full h-full object-cover" />
        {isOwner && (
          <>
            <button
              type="button"
              disabled={uploadingAsset}
              onClick={() => bannerRef.current?.click()}
              className="absolute bottom-3 right-3 h-9 px-3 rounded-full bg-black/65 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" />
              {tr('uploadBanner')}
            </button>
            <input ref={bannerRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleAssetUpload(f, 'banner'); }} />
          </>
        )}
      </div>

      {/* Header */}
      <div className="px-4 sm:px-6 pt-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <div className="relative w-20 h-20 sm:w-24 sm:h-24 rounded-full overflow-hidden bg-rose-600 text-white text-2xl font-bold flex items-center justify-center shrink-0 ring-4 ring-white dark:ring-[#0F0F0F] -mt-8">
            {channel.avatarUrl ? <img src={channel.avatarUrl} alt={channel.name} className="w-full h-full object-cover" /> : channel.name.charAt(0).toUpperCase()}
            {isOwner && (
              <button
                type="button"
                disabled={uploadingAsset}
                onClick={() => avatarRef.current?.click()}
                className="absolute inset-0 bg-black/40 opacity-0 hover:opacity-100 flex items-center justify-center text-white cursor-pointer transition"
              >
                <Camera className="w-5 h-5" />
              </button>
            )}
            <input ref={avatarRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleAssetUpload(f, 'avatar'); }} />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold flex items-center gap-1.5 truncate">
              {channel.name}
              {channel.verified && <BadgeCheck className="w-5 h-5 text-sky-500 shrink-0" />}
            </h1>
            <p className="text-xs sm:text-sm text-neutral-500">
              @{channel.handle} · {channel.subscribersCount} {tr('subscribers')} · {channelVideos.length} {tr('videos')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {isOwner ? (
            <>
              <button type="button" onClick={() => setEditing((v) => !v)} className="h-9 px-4 rounded-full bg-neutral-100 dark:bg-neutral-800 text-xs sm:text-sm font-semibold cursor-pointer">
                {tr('editChannel')}
              </button>
              <button type="button" onClick={() => onNavigate('/studio')} className="h-9 px-4 rounded-full bg-rose-600 text-white text-xs sm:text-sm font-semibold cursor-pointer">
                {tr('navStudio')}
              </button>
              <button type="button" onClick={() => void signOutUser()} className="w-9 h-9 rounded-full bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center cursor-pointer" title={tr('signOut')}>
                <LogOut className="w-4 h-4" />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => void toggleSubscribe({ uid: channel.uid, name: channel.name, avatarUrl: channel.avatarUrl })}
                className={`h-9 px-5 rounded-full text-sm font-semibold cursor-pointer ${
                  isSubscribed(channel.uid) ? 'bg-neutral-200 dark:bg-neutral-800' : 'bg-neutral-950 dark:bg-white text-white dark:text-neutral-950'
                }`}
              >
                {isSubscribed(channel.uid) ? tr('subscribed') : tr('subscribe')}
              </button>
              {isSubscribed(channel.uid) && (
                <select
                  value={subEntry?.notifyMode || 'all'}
                  onChange={(e) => void updateSubscriptionNotifyMode(channel.uid, e.target.value as NotifyMode)}
                  className="h-9 px-3 rounded-full bg-neutral-100 dark:bg-neutral-800 text-xs font-semibold cursor-pointer"
                  aria-label={tr('notifications')}
                >
                  <option value="all">Bell: All</option>
                  <option value="personalized">Bell: Personalized</option>
                  <option value="none">Bell: Off</option>
                </select>
              )}
            </>
          )}
        </div>
      </div>

      {isOwner && !isAdmin && (
        <div className="px-4 sm:px-6 mt-4">
          <VerificationGate />
        </div>
      )}

      {editing && isOwner && (
        <form onSubmit={handleSaveChannel} className="mx-4 sm:mx-6 mt-5 p-5 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#141414] space-y-3 max-w-xl">
          <input value={editName} onChange={(e) => setEditName(e.target.value)} required placeholder={tr('channelName')} className="w-full h-10 px-3 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-sm" />
          <input value={editHandle} onChange={(e) => setEditHandle(e.target.value)} required placeholder={tr('channelHandle')} className="w-full h-10 px-3 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-sm" />
          <textarea value={editBio} onChange={(e) => setEditBio(e.target.value)} rows={3} placeholder={tr('channelBio')} className="w-full p-3 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-sm resize-none" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setEditing(false)} className="h-9 px-3 text-sm cursor-pointer">{tr('cancel')}</button>
            <button type="submit" className="h-9 px-4 rounded-xl bg-rose-600 text-white text-sm font-semibold cursor-pointer">{tr('saveChanges')}</button>
          </div>
        </form>
      )}

      {/* Channel Tabs */}
      <div className="mt-6 px-4 sm:px-6 border-b border-neutral-200 dark:border-neutral-800 flex items-center gap-6 overflow-x-auto no-scrollbar">
        {([
          { id: 'videos', label: tr('tabVideos') },
          { id: 'shorts', label: tr('tabShorts') },
          { id: 'live', label: tr('tabLive') },
          { id: 'playlists', label: tr('tabPlaylists') },
          { id: 'community', label: tr('tabCommunity') },
          { id: 'about', label: tr('tabAbout') },
        ] as const).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`py-3 text-sm font-semibold border-b-2 whitespace-nowrap cursor-pointer transition ${
              tab === item.id ? 'border-rose-600 text-rose-600' : 'border-transparent text-neutral-500 hover:text-neutral-900 dark:hover:text-white'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Tab Body */}
      <div className="px-4 sm:px-6 py-6">
        {tab === 'videos' && (
          regularVideos.length === 0 ? (
            <p className="text-sm text-neutral-500 py-10 text-center">{tr('noChannelVideos')}</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {regularVideos.map((v) => (
                <VideoCard key={v.videoId} video={v} verified={channel.verified} onOpen={(vid) => onNavigate(`/watch/${encodeURIComponent(vid.videoId)}`)} />
              ))}
            </div>
          )
        )}

        {tab === 'shorts' && (
          shortVideos.length === 0 ? (
            <p className="text-sm text-neutral-500 py-10 text-center">{tr('noShortsYet')}</p>
          ) : (
            <div className="flex flex-wrap gap-4">
              {shortVideos.map((s) => (
                <VideoCard key={s.videoId} video={s} variant="short" onOpen={(vid) => onNavigate(`/shorts?id=${encodeURIComponent(vid.videoId)}`)} />
              ))}
            </div>
          )
        )}

        {tab === 'live' && (
          chLive.length === 0 ? (
            <p className="text-sm text-neutral-500 py-10 text-center">{tr('noLiveStreams')}</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {chLive.map((s) => (
                <button key={s.streamId} type="button" onClick={() => onNavigate(`/live/${encodeURIComponent(s.streamId)}`)} className="p-4 rounded-2xl border border-neutral-200 dark:border-neutral-800 text-left space-y-1 cursor-pointer">
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase text-rose-600"><Radio className="w-3 h-3" /> {s.status}</span>
                  <p className="font-semibold text-sm">{s.title}</p>
                </button>
              ))}
            </div>
          )
        )}

        {tab === 'playlists' && (
          chPlaylists.length === 0 ? (
            <p className="text-sm text-neutral-500 py-10 text-center">{tr('noPlaylistsYet')}</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {chPlaylists.map((pl) => (
                <button key={pl.playlistId} type="button" onClick={() => onNavigate(`/playlist/${encodeURIComponent(pl.playlistId)}`)} className="p-4 rounded-2xl border border-neutral-200 dark:border-neutral-800 text-left cursor-pointer">
                  <p className="font-semibold text-sm">{pl.title}</p>
                  <p className="text-xs text-neutral-500 mt-1">{pl.videoIds.length} {tr('videos')}</p>
                </button>
              ))}
            </div>
          )
        )}

        {tab === 'community' && (
          <div className="max-w-2xl space-y-5">
            {isOwner && (
              <form onSubmit={handleCreatePost} className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#141414] p-4 space-y-3">
                <textarea
                  value={postText}
                  onChange={(e) => setPostText(e.target.value)}
                  rows={3}
                  required
                  maxLength={2000}
                  placeholder={lang === 'bn' ? 'দর্শকদের সাথে আপডেট শেয়ার করুন...' : 'Share an update with your subscribers...'}
                  className="w-full p-3 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-sm resize-none"
                />
                {pollEnabled && (
                  <div className="space-y-2">
                    {pollInputs.map((val, i) => (
                      <input
                        key={i}
                        value={val}
                        onChange={(e) => setPollInputs((prev) => prev.map((x, idx) => (idx === i ? e.target.value : x)))}
                        placeholder={`Option ${i + 1}`}
                        className="w-full h-9 px-3 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-xs"
                      />
                    ))}
                    {pollInputs.length < 4 && (
                      <button type="button" onClick={() => setPollInputs((prev) => [...prev, ''])} className="text-xs text-rose-600 font-semibold inline-flex items-center gap-1 cursor-pointer">
                        <Plus className="w-3.5 h-3.5" /> Add option
                      </button>
                    )}
                  </div>
                )}
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 text-xs">
                    <label className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-neutral-200 dark:bg-neutral-800 cursor-pointer font-medium">
                      <ImagePlus className="w-3.5 h-3.5" />
                      <span>{postImage ? postImage.name : 'Image'}</span>
                      <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) setPostImage(f); }} />
                    </label>
                    <button type="button" onClick={() => setPollEnabled((v) => !v)} className={`h-8 px-3 rounded-lg font-medium cursor-pointer ${pollEnabled ? 'bg-rose-600 text-white' : 'bg-neutral-200 dark:bg-neutral-800'}`}>
                      Poll
                    </button>
                  </div>
                  <button type="submit" disabled={posting} className="h-9 px-5 rounded-full bg-rose-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60">
                    {posting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    {tr('createPost')}
                  </button>
                </div>
              </form>
            )}

            {posts.length === 0 ? (
              <p className="text-sm text-neutral-500 py-6">{lang === 'bn' ? 'এখনো কোনো কমিউনিটি পোস্ট নেই।' : 'No community posts yet.'}</p>
            ) : (
              posts.map((post) => {
                const totalVotes = (post.pollCounts || []).reduce((a, b) => a + b, 0);
                return (
                  <article key={post.postId} className="rounded-2xl border border-neutral-200 dark:border-neutral-800 p-4 space-y-3">
                    <div className="flex items-center justify-between text-xs text-neutral-500">
                      <span className="font-semibold text-neutral-900 dark:text-white">{post.channelName}</span>
                      <div className="flex items-center gap-2">
                        <span>{formatRelativeTime(post.createdAtMs, lang)}</span>
                        {(isOwner || isAdmin) && (
                          <button type="button" onClick={async () => { await deleteDoc(doc(db, 'communityPosts', post.postId)); setPosts((prev) => prev.filter((x) => x.postId !== post.postId)); }} className="hover:text-rose-600 cursor-pointer">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="text-sm whitespace-pre-wrap">{post.text}</p>
                    {post.imageUrl && <img src={post.imageUrl} alt="Post attachment" className="w-full rounded-xl max-h-96 object-cover" />}
                    {post.pollOptions && post.pollCounts && (
                      <div className="space-y-2 pt-1">
                        {post.pollOptions.map((opt, idx) => {
                          const count = post.pollCounts![idx] || 0;
                          const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
                          return (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => void handleVotePoll(post, idx)}
                              className="w-full relative overflow-hidden rounded-xl border border-neutral-200 dark:border-neutral-700 px-3 py-2 text-left text-xs font-medium cursor-pointer"
                            >
                              <div className="absolute inset-y-0 left-0 bg-rose-500/15" style={{ width: `${pct}%` }} />
                              <div className="relative flex justify-between">
                                <span>{opt}</span>
                                <span className="font-mono text-neutral-500">{pct}% ({count})</span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={async () => {
                        if (!user) { openAuthModal(); return; }
                        await updateDoc(doc(db, 'communityPosts', post.postId), { likesCount: increment(1) }).catch(() => {});
                        setPosts((prev) => prev.map((x) => (x.postId === post.postId ? { ...x, likesCount: x.likesCount + 1 } : x)));
                      }}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-500 hover:text-rose-600 cursor-pointer"
                    >
                      <Heart className="w-3.5 h-3.5" />
                      {post.likesCount}
                    </button>
                  </article>
                );
              })
            )}
          </div>
        )}

        {tab === 'about' && (
          <div className="max-w-xl space-y-4 text-sm">
            <p className="whitespace-pre-wrap leading-relaxed">{channel.description || tr('descPlaceholder')}</p>
            <div className="flex items-center gap-4 text-xs text-neutral-500 pt-2 border-t border-neutral-200 dark:border-neutral-800">
              <span className="inline-flex items-center gap-1"><Bell className="w-3.5 h-3.5" /> {channel.subscribersCount} {tr('subscribers')}</span>
              <span>{channelVideos.length} {tr('videos')}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
