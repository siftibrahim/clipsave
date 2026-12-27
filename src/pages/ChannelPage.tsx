import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  BarChart2,
  Bell,
  Camera,
  ChevronDown,
  ChevronUp,
  Film,
  Globe,
  Heart,
  ImagePlus,
  Loader2,
  LogOut,
  Moon,
  MoreVertical,
  Pencil,
  PlaySquare,
  Plus,
  Radio,
  Search,
  Share2,
  ShieldAlert,
  Sun,
  Trash2,
  Users,
  UsersRound,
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
import { formatCompactNumber, formatRelativeTime } from '../lib/format';
import { uploadMediaFile } from '../lib/storage';
import { fetchServerChannelSubStats } from '../lib/socialApi';
import type { Channel, CommunityPost, NotifyMode, VideoRecord } from '../types/media';

interface ChannelPageProps {
  channelUid: string;
  onNavigate: (to: string) => void;
}

type ChannelTab = 'home' | 'videos' | 'shorts' | 'posts' | 'live' | 'playlists' | 'about';

export const ChannelPage: React.FC<ChannelPageProps> = ({ channelUid, onNavigate }) => {
  const {
    user,
    profile,
    isAdmin,
    phoneVerified,
    subscriptions,
    isSubscribed,
    toggleSubscribe,
    isChannelVerified,
    updateSubscriptionNotifyMode,
    updateMyChannel,
    signOutUser,
    playlists,
    liveStreams,
    openAuthModal,
    notify,
    tr,
    lang,
    setLang,
    theme,
    setTheme,
  } = useApp();

  const [channel, setChannel] = useState<Channel | null>(null);
  const [serverSubCount, setServerSubCount] = useState(0);
  const [channelVideos, setChannelVideos] = useState<VideoRecord[]>([]);
  const [posts, setPosts] = useState<CommunityPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<ChannelTab>('home');

  // Mobile header controls
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [mobileSearchText, setMobileSearchText] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [verifyExpanded, setVerifyExpanded] = useState(true);

  // Edit / Create channel state
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editHandle, setEditHandle] = useState('');
  const [editBio, setEditBio] = useState('');
  const [creatingChannel, setCreatingChannel] = useState(false);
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
  const needsVerification = Boolean(isOwner && !isAdmin && user && (!user.emailVerified || !phoneVerified));
  const subEntry = subscriptions.find((s) => s.channelUid === channelUid);

  const [privateBlocked, setPrivateBlocked] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setPrivateBlocked(false);

    const load = async () => {
      try {
        let resolvedChannel: Channel | null = null;
        let deniedByRules = false;

        try {
          const chSnap = await getDoc(doc(db, 'channels', channelUid));
          if (chSnap.exists()) {
            resolvedChannel = mapChannelDoc(chSnap.id, chSnap.data() as Record<string, unknown>);
          }
        } catch {
          deniedByRules = true;
        }

        // Fall back to server verified-only public directory when Firestore blocks, record is missing, or owner verified via email+phone
        if ((!resolvedChannel || !resolvedChannel.verified) && ((!isOwner && !isAdmin) || deniedByRules || !resolvedChannel)) {
          try {
            const resp = await fetch(`/api/public/channels/${encodeURIComponent(channelUid)}`);
            if (resp.ok) {
              const data = (await resp.json()) as { channel?: Record<string, unknown> };
              if (data.channel) {
                const c = data.channel;
                if (resolvedChannel) {
                  resolvedChannel = {
                    ...resolvedChannel,
                    verified: Boolean(resolvedChannel.verified || c.verified),
                    ownerVerified: Boolean(c.ownerVerified || c.verified || resolvedChannel.verified),
                    accountType: 'channel_owner',
                  };
                } else {
                  resolvedChannel = {
                    uid: String(c.uid || channelUid),
                    name: String(c.name || 'Channel'),
                    handle: String(c.handle || ''),
                    description: String(c.description || ''),
                    avatarUrl: c.avatarUrl ? String(c.avatarUrl) : undefined,
                    bannerUrl: c.bannerUrl ? String(c.bannerUrl) : undefined,
                    subscribersCount: Number(c.subscribersCount || 0),
                    videosCount: Number(c.videosCount || 0),
                    verified: Boolean(c.verified),
                    ownerVerified: Boolean(c.ownerVerified || c.verified),
                    accountType: 'channel_owner',
                    source: 'server_directory',
                  };
                }
              }
            }
          } catch {
            // keep resolvedChannel as-is
          }
        }

        if (!active) return;

        // If another user views a creator who has public videos, keep channel & Subscribe button accessible
        const isPublicVerified = Boolean(resolvedChannel && (resolvedChannel.verified || resolvedChannel.ownerVerified));
        let prefetchedVSnap: Awaited<ReturnType<typeof getDocs>> | null = null;
        if (!isOwner && !isAdmin && (!resolvedChannel || !isPublicVerified)) {
          prefetchedVSnap = await getDocs(
            query(collection(db, 'videos'), where('ownerUid', '==', channelUid), where('visibility', '==', 'public'))
          ).catch(() => null);
          if (!active) return;
          const publicDocs = (prefetchedVSnap?.docs || [])
            .map((d) => mapVideoDoc(d.id, d.data() as Record<string, unknown>))
            .filter((v) => v.visibility === 'public' && !v.softDeleted)
            .sort((a, b) => b.createdAtMs - a.createdAtMs);

          if (publicDocs.length > 0) {
            const latest = publicDocs[0];
            if (!resolvedChannel) {
              resolvedChannel = {
                uid: channelUid,
                name: latest.channelName || 'Creator',
                handle: latest.channelHandle || `creator-${channelUid.slice(0, 6).toLowerCase()}`,
                description: '',
                avatarUrl: latest.channelAvatar || undefined,
                subscribersCount: 0,
                videosCount: publicDocs.length,
                verified: isChannelVerified(channelUid),
                ownerVerified: false,
                accountType: 'channel_owner',
              };
            }
          } else {
            if (!resolvedChannel) {
              if (deniedByRules) setPrivateBlocked(true);
            } else {
              setPrivateBlocked(true);
            }
            setChannel(null);
            setChannelVideos([]);
            setPosts([]);
            return;
          }
        }

        if (resolvedChannel) {
          setChannel(resolvedChannel);
          setEditName(resolvedChannel.name);
          setEditHandle(resolvedChannel.handle);
          setEditBio(resolvedChannel.description);
        } else {
          setChannel(null);
        }

        const [vSnap, pSnap, subStats] = await Promise.all([
          prefetchedVSnap
            ? Promise.resolve(prefetchedVSnap)
            : getDocs(
                isOwner || isAdmin
                  ? query(collection(db, 'videos'), where('ownerUid', '==', channelUid))
                  : query(collection(db, 'videos'), where('ownerUid', '==', channelUid), where('visibility', '==', 'public'))
              ).catch(() => null),
          getDocs(query(collection(db, 'communityPosts'), where('ownerUid', '==', channelUid))).catch(() => null),
          fetchServerChannelSubStats(channelUid),
        ]);
        if (active) setServerSubCount(subStats.subscribersCount);

        if (!active) return;

        const loadedVideos = (vSnap?.docs || [])
          .map((d) => mapVideoDoc(d.id, d.data() as Record<string, unknown>))
          .filter((v) => (isOwner || isAdmin) ? true : (v.visibility === 'public' && !v.softDeleted))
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
      } finally {
        if (active) setLoading(false);
      }
    };

    void load();
    return () => { active = false; };
  }, [channelUid, isAdmin, isChannelVerified, isOwner]);

  const regularVideos = useMemo(() => channelVideos.filter((v) => !v.isShort), [channelVideos]);
  const shortVideos = useMemo(() => channelVideos.filter((v) => v.isShort), [channelVideos]);
  const forYouVideos = useMemo(() => channelVideos.slice(0, 12), [channelVideos]);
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

  const handleShareChannel = async () => {
    setMenuOpen(false);
    const url = `${window.location.origin}/channel/${encodeURIComponent(channelUid)}`;
    try {
      await navigator.clipboard.writeText(url);
      notify(tr('copiedLink'), 'success');
    } catch {
      notify(url, 'info');
    }
  };

  const handleBack = () => {
    if (window.history.length > 1) {
      window.history.back();
    } else {
      onNavigate('/');
    }
  };

  const handleMobileSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = mobileSearchText.trim();
    if (!q) return;
    setMobileSearchOpen(false);
    onNavigate(`/search?q=${encodeURIComponent(q)}`);
  };

  const handleCreatePost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !channel || !postText.trim()) return;
    if (!isAdmin && (!user.emailVerified || !phoneVerified)) {
      setVerifyExpanded(true);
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

  if (privateBlocked) {
    return (
      <div className="max-w-lg mx-auto px-6 py-20 text-center space-y-3">
        <div className="w-12 h-12 mx-auto rounded-2xl bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center text-neutral-500">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-bold text-neutral-900 dark:text-white">
          {lang === 'bn' ? 'প্রাইভেট বা ভেরিফাই না করা অ্যাকাউন্ট' : 'Private or Unverified Channel'}
        </h2>
        <p className="text-sm text-neutral-500 dark:text-neutral-400">
          {lang === 'bn'
            ? 'এই অ্যাকাউন্ট/চ্যানেলটি প্রাইভেট বা এখনো ভেরিফাই করা হয়নি। শুধুমাত্র মালিক এবং ভেরিফাইড চ্যানেলই সবার জন্য উন্মুক্ত থাকে।'
            : 'This account or channel is private or has not been verified yet. Only verified channel owners are publicly visible.'}
        </p>
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="mt-2 h-9 px-5 rounded-full bg-neutral-950 dark:bg-white text-white dark:text-neutral-950 text-xs font-semibold cursor-pointer"
        >
          {lang === 'bn' ? 'হোমে ফিরে যান' : 'Back to Home'}
        </button>
      </div>
    );
  }

  if (!channel) {
    if (isOwner && user) {
      const viewerName = profile?.displayName || user.displayName || user.email?.split('@')[0] || (lang === 'bn' ? 'দর্শক' : 'Viewer');
      const viewerAvatar = profile?.photoURL || user.photoURL || '';
      const handleCreateChannel = async (e: React.FormEvent) => {
        e.preventDefault();
        const chName = editName.trim() || viewerName;
        const chHandle = editHandle.trim() || `${viewerName}-${user.uid.slice(0, 4)}`;
        setCreatingChannel(true);
        try {
          await updateMyChannel({ name: chName, handle: chHandle, description: editBio.trim() });
          setChannel({
            uid: user.uid,
            name: chName,
            handle: chHandle,
            description: editBio.trim(),
            avatarUrl: viewerAvatar,
            bannerUrl: '',
            subscribersCount: 0,
            videosCount: 0,
            verified: false,
            suspended: false,
          });
        } finally {
          setCreatingChannel(false);
        }
      };

      return (
        <div className="max-w-2xl mx-auto px-4 sm:px-6 py-8 space-y-6">
          <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] p-5 flex items-center gap-4">
            <div className="w-16 h-16 rounded-full overflow-hidden bg-rose-600 text-white text-2xl font-bold flex items-center justify-center shrink-0">
              {viewerAvatar ? (
                <img src={viewerAvatar} alt={viewerName} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
              ) : (
                viewerName.charAt(0).toUpperCase()
              )}
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <h1 className="text-xl font-bold truncate">{viewerName}</h1>
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300">
                {lang === 'bn' ? 'দর্শক অ্যাকাউন্ট (Viewer)' : 'Viewer Account'}
              </span>
            </div>
            <button
              type="button"
              onClick={async () => {
                await signOutUser();
                onNavigate('/');
              }}
              className="shrink-0 h-9 px-3.5 rounded-full text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{tr('signOut')}</span>
            </button>
          </div>

          {needsVerification && <VerificationGate />}

          {!needsVerification && (
            <form onSubmit={handleCreateChannel} className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] p-5 space-y-3">
              <h2 className="text-base font-bold">
                {lang === 'bn' ? 'নিজের চ্যানেল তৈরি করুন' : 'Create your channel'}
              </h2>
              <p className="text-xs text-neutral-500">
                {lang === 'bn'
                  ? 'আপনার অ্যাকাউন্ট ভেরিফাইড হয়েছে। ভিডিও আপলোড করতে চাইলে এখন চ্যানেল তৈরি করুন।'
                  : 'Your account is verified. Create a channel to start publishing videos.'}
              </p>
              <input
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                placeholder={viewerName}
                className="w-full h-10 px-3 rounded-xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-sm outline-none focus:ring-2 focus:ring-rose-500"
              />
              <input
                value={editHandle}
                onChange={(e) => setEditHandle(e.target.value)}
                placeholder={tr('channelHandle')}
                className="w-full h-10 px-3 rounded-xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-sm outline-none focus:ring-2 focus:ring-rose-500"
              />
              <textarea
                value={editBio}
                onChange={(e) => setEditBio(e.target.value)}
                rows={2}
                placeholder={tr('channelBio')}
                className="w-full p-3 rounded-xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-sm resize-none outline-none focus:ring-2 focus:ring-rose-500"
              />
              <button
                type="submit"
                disabled={creatingChannel}
                className="h-10 px-5 rounded-full bg-rose-600 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
              >
                {creatingChannel ? tr('loading') : lang === 'bn' ? 'চ্যানেল তৈরি করুন' : 'Create Channel'}
              </button>
            </form>
          )}
        </div>
      );
    }
    return <div className="p-16 text-center text-sm text-neutral-500">{tr('channelNotFound')}</div>;
  }

  const bioText = channel.description?.trim() || (lang === 'bn' ? `${channel.name}-এ স্বাগতম!` : `Welcome to ${channel.name}!`);

  return (
    <div className="max-w-5xl mx-auto pb-8 bg-white dark:bg-[#0F0F0F]">
      {/* Mobile Native-Style Channel Top Bar (<-  Search  More) */}
      <div className="md:hidden sticky top-0 z-30 h-13 px-2 bg-white/95 dark:bg-[#0F0F0F]/95 backdrop-blur-sm flex items-center justify-between gap-2">
        {mobileSearchOpen ? (
          <form onSubmit={handleMobileSearchSubmit} className="flex items-center gap-2 w-full px-1">
            <button
              type="button"
              onClick={() => setMobileSearchOpen(false)}
              className="w-10 h-10 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-center shrink-0 cursor-pointer"
              aria-label={tr('close')}
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <input
              type="text"
              autoFocus
              value={mobileSearchText}
              onChange={(e) => setMobileSearchText(e.target.value)}
              placeholder={tr('searchPlaceholder')}
              className="flex-1 h-9 px-4 rounded-full bg-neutral-100 dark:bg-neutral-800 text-sm outline-none focus:ring-2 focus:ring-rose-500"
            />
            <button
              type="submit"
              className="w-10 h-10 rounded-full bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center shrink-0 cursor-pointer"
              aria-label={tr('searchBtn')}
            >
              <Search className="w-4 h-4" />
            </button>
          </form>
        ) : (
          <>
            <button
              type="button"
              onClick={handleBack}
              className="w-10 h-10 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-center text-neutral-950 dark:text-white cursor-pointer"
              aria-label={lang === 'bn' ? 'পেছনে যান' : 'Go back'}
            >
              <ArrowLeft className="w-6 h-6 stroke-[2]" />
            </button>

            <div className="flex items-center gap-1 relative">
              <button
                type="button"
                onClick={() => setMobileSearchOpen(true)}
                className="w-10 h-10 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-center text-neutral-950 dark:text-white cursor-pointer"
                aria-label={tr('searchBtn')}
              >
                <Search className="w-5 h-5 stroke-[2]" />
              </button>
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                className="w-10 h-10 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-center text-neutral-950 dark:text-white cursor-pointer"
                aria-label="More options"
              >
                <MoreVertical className="w-5 h-5 stroke-[2]" />
              </button>

              {menuOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} />
                  <div className="absolute right-0 top-11 z-50 w-52 rounded-2xl bg-white dark:bg-[#1A1A1A] border border-neutral-200 dark:border-neutral-800 shadow-xl py-1.5 text-sm overflow-hidden">
                    <button
                      type="button"
                      onClick={() => void handleShareChannel()}
                      className="w-full px-4 py-2.5 flex items-center gap-3 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-left cursor-pointer"
                    >
                      <Share2 className="w-4 h-4" />
                      <span>{tr('share')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setLang(lang === 'bn' ? 'en' : 'bn');
                        setMenuOpen(false);
                      }}
                      className="w-full px-4 py-2.5 flex items-center gap-3 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-left cursor-pointer"
                    >
                      <Globe className="w-4 h-4" />
                      <span>{lang === 'bn' ? 'English' : 'বাংলা'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setTheme(theme === 'dark' ? 'light' : 'dark');
                        setMenuOpen(false);
                      }}
                      className="w-full px-4 py-2.5 flex items-center gap-3 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-left cursor-pointer"
                    >
                      {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                      <span>{theme === 'dark' ? tr('lightMode') : tr('darkMode')}</span>
                    </button>
                    {isOwner && (
                      <button
                        type="button"
                        onClick={async () => {
                          setMenuOpen(false);
                          await signOutUser();
                          onNavigate('/');
                        }}
                        className="w-full px-4 py-2.5 flex items-center gap-3 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-left text-rose-600 cursor-pointer border-t border-neutral-100 dark:border-neutral-800"
                      >
                        <LogOut className="w-4 h-4" />
                        <span>{tr('signOut')}</span>
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          </>
        )}
      </div>

      {/* Inset Rounded Banner */}
      <div className="px-4 sm:px-6 pt-1 md:pt-5">
        <div className="relative h-28 sm:h-44 md:h-52 rounded-xl sm:rounded-2xl overflow-hidden bg-neutral-200 dark:bg-neutral-800">
          <img src={channel.bannerUrl || defaultBanner} alt={channel.name} className="w-full h-full object-cover" />
          {isOwner && (
            <>
              <button
                type="button"
                disabled={uploadingAsset}
                onClick={() => bannerRef.current?.click()}
                className="w-8 h-8 rounded-full bg-black/55 hover:bg-black/75 text-white inline-flex items-center justify-center cursor-pointer transition absolute bottom-2 right-2"
                aria-label={tr('uploadBanner')}
                title={tr('uploadBanner')}
              >
                <Camera className="w-4 h-4" />
              </button>
              <input ref={bannerRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleAssetUpload(f, 'banner'); }} />
            </>
          )}
        </div>
      </div>

      {/* Clean Side-by-Side Avatar + Identity Section */}
      <div className="px-4 sm:px-6 pt-4">
        <div className="flex items-start gap-3.5 sm:gap-5">
          <div className="relative w-[72px] h-[72px] sm:w-24 sm:h-24 rounded-full overflow-hidden bg-rose-600 text-white text-2xl sm:text-3xl font-bold flex items-center justify-center shrink-0 ring-1 ring-neutral-200/80 dark:ring-neutral-800">
            {channel.avatarUrl ? (
              <img src={channel.avatarUrl} alt={channel.name} className="w-full h-full object-cover" />
            ) : (
              channel.name.charAt(0).toUpperCase()
            )}
            {isOwner && (
              <button
                type="button"
                disabled={uploadingAsset}
                onClick={() => avatarRef.current?.click()}
                className="absolute inset-0 bg-black/40 opacity-0 hover:opacity-100 flex items-center justify-center text-white cursor-pointer transition"
                aria-label={tr('uploadAvatar')}
              >
                <Camera className="w-5 h-5" />
              </button>
            )}
            <input ref={avatarRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleAssetUpload(f, 'avatar'); }} />
          </div>

          <div className="min-w-0 flex-1 pt-0.5 space-y-1.5">
            <h1 className="text-[22px] sm:text-3xl font-extrabold leading-[1.15] tracking-tight text-neutral-950 dark:text-white flex items-center gap-1.5">
              <span className="line-clamp-2">{channel.name}</span>
              {channel.verified && <BadgeCheck className="w-5 h-5 text-sky-500 shrink-0" />}
            </h1>
            <div className="flex items-center flex-wrap gap-x-2.5 gap-y-1 text-[13px] text-neutral-700 dark:text-neutral-300 font-medium">
              <span className="truncate">@{channel.handle}</span>
              <span className="inline-flex items-center gap-1 tabular-nums text-neutral-600 dark:text-neutral-400">
                <Users className="w-3.5 h-3.5" />
                {formatCompactNumber(Math.max(channel.subscribersCount, serverSubCount))}
              </span>
              <span className="inline-flex items-center gap-1 tabular-nums text-neutral-600 dark:text-neutral-400">
                <PlaySquare className="w-3.5 h-3.5" />
                {formatCompactNumber(channelVideos.length)}
              </span>
            </div>
          </div>
        </div>

        {/* Concise Description Preview with inline ...more */}
        <button
          type="button"
          onClick={() => setTab('about')}
          className="mt-3 w-full text-left flex items-baseline gap-1 text-[13.5px] text-neutral-600 dark:text-neutral-400 leading-snug cursor-pointer"
        >
          <span className="truncate">{bioText}</span>
          <span className="font-semibold text-neutral-950 dark:text-white shrink-0">
            {lang === 'bn' ? '...আরও' : '...more'}
          </span>
        </button>

        {/* Action Buttons matching reference (2-col pills + full-width Community pill) */}
        {isOwner ? (
          <div className="mt-4 space-y-2.5 sm:max-w-lg">
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => onNavigate('/studio')}
                className="h-10 px-4 rounded-full bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-950 dark:text-white text-[13.5px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <BarChart2 className="w-4 h-4 shrink-0" />
                <span className="truncate">{lang === 'bn' ? 'অ্যানালিটিক্স' : 'Analytics'}</span>
              </button>
              <button
                type="button"
                onClick={() => setEditing((v) => !v)}
                className="h-10 px-4 rounded-full bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-950 dark:text-white text-[13.5px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <Pencil className="w-4 h-4 shrink-0" />
                <span className="truncate">{tr('editChannel')}</span>
              </button>
            </div>
            <button
              type="button"
              onClick={() => setTab('posts')}
              className="w-full h-10 px-4 rounded-full bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-950 dark:text-white text-[13.5px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <UsersRound className="w-4 h-4 shrink-0" />
              <span>{tr('tabCommunity')}</span>
            </button>
          </div>
        ) : (
          <div className="mt-4 space-y-2.5 sm:max-w-lg">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={async () => {
                  const res = await toggleSubscribe({ uid: channel.uid, name: channel.name, avatarUrl: channel.avatarUrl });
                  if (res) {
                    setServerSubCount(res.subscribersCount);
                  } else {
                    const stats = await fetchServerChannelSubStats(channel.uid);
                    setServerSubCount(stats.subscribersCount);
                  }
                }}
                className={`flex-1 shrink-0 whitespace-nowrap h-10 px-5 rounded-full text-[13.5px] font-semibold cursor-pointer transition-colors ${
                  isSubscribed(channel.uid)
                    ? 'bg-neutral-100 dark:bg-neutral-800 text-neutral-950 dark:text-white'
                    : 'bg-neutral-950 dark:bg-white text-white dark:text-neutral-950'
                }`}
              >
                {isSubscribed(channel.uid) ? tr('subscribed') : tr('subscribe')}
              </button>
              {isSubscribed(channel.uid) && (
                <select
                  value={subEntry?.notifyMode || 'all'}
                  onChange={(e) => void updateSubscriptionNotifyMode(channel.uid, e.target.value as NotifyMode)}
                  className="h-10 px-3 rounded-full bg-neutral-100 dark:bg-neutral-800 text-xs font-semibold cursor-pointer"
                  aria-label={tr('notifications')}
                >
                  <option value="all">{lang === 'bn' ? 'বেল: সব' : 'Bell: All'}</option>
                  <option value="personalized">{lang === 'bn' ? 'বেল: নির্বাচিত' : 'Bell: Personalized'}</option>
                  <option value="none">{lang === 'bn' ? 'বেল: বন্ধ' : 'Bell: Off'}</option>
                </select>
              )}
              <button
                type="button"
                onClick={() => setTab('posts')}
                className="h-10 px-4 rounded-full bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-[13.5px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors shrink-0"
              >
                <UsersRound className="w-4 h-4" />
                <span>{tr('tabCommunity')}</span>
              </button>
            </div>
          </div>
        )}

        {/* Compact Collapsible Verification Strip (keeps channel page super clean by default) */}
        {needsVerification && (
          <div className="mt-3 sm:max-w-lg">
            {!verifyExpanded ? (
              <button
                type="button"
                onClick={() => setVerifyExpanded(true)}
                className="w-full h-10 px-3.5 rounded-full bg-amber-50 dark:bg-amber-950/35 border border-amber-200/90 dark:border-amber-800/60 text-amber-900 dark:text-amber-200 flex items-center justify-between gap-2 text-xs font-semibold cursor-pointer"
              >
                <span className="inline-flex items-center gap-2 min-w-0 truncate">
                  <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0" />
                  <span className="truncate">
                    {lang === 'bn' ? 'ইমেইল ও মোবাইল ভেরিফিকেশন বাকি' : 'Verify email & mobile to publish'}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300 shrink-0">
                  {lang === 'bn' ? 'ভেরিফাই' : 'Verify'}
                  <ChevronDown className="w-4 h-4" />
                </span>
              </button>
            ) : (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => setVerifyExpanded(false)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 dark:text-amber-300 cursor-pointer"
                >
                  <ChevronUp className="w-4 h-4" />
                  {lang === 'bn' ? 'ভেরিফিকেশন লুকান' : 'Hide verification'}
                </button>
                <VerificationGate />
              </div>
            )}
          </div>
        )}

        {/* Inline Channel Editor */}
        {editing && isOwner && (
          <form onSubmit={handleSaveChannel} className="mt-4 p-4 sm:p-5 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#141414] space-y-3 max-w-xl">
            <input value={editName} onChange={(e) => setEditName(e.target.value)} required placeholder={tr('channelName')} className="w-full h-10 px-3 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-sm outline-none focus:ring-2 focus:ring-rose-500" />
            <input value={editHandle} onChange={(e) => setEditHandle(e.target.value)} required placeholder={tr('channelHandle')} className="w-full h-10 px-3 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-sm outline-none focus:ring-2 focus:ring-rose-500" />
            <textarea value={editBio} onChange={(e) => setEditBio(e.target.value)} rows={3} placeholder={tr('channelBio')} className="w-full p-3 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-sm resize-none outline-none focus:ring-2 focus:ring-rose-500" />
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={async () => {
                  await signOutUser();
                  onNavigate('/');
                }}
                className="h-9 px-3 rounded-xl text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                {tr('signOut')}
              </button>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => setEditing(false)} className="h-9 px-3 text-sm cursor-pointer">{tr('cancel')}</button>
                <button type="submit" className="h-9 px-4 rounded-xl bg-rose-600 text-white text-sm font-semibold cursor-pointer">{tr('saveChanges')}</button>
              </div>
            </div>
          </form>
        )}
      </div>

      {/* Clean Underline Tabs matching reference (Home, Videos, Shorts, Posts, Live, Playlists, About) */}
      <div className="mt-4 px-4 sm:px-6 border-b border-neutral-200/80 dark:border-neutral-800 flex items-center gap-6 overflow-x-auto no-scrollbar">
        {([
          { id: 'home', label: lang === 'bn' ? 'হোম' : 'Home' },
          { id: 'videos', label: tr('tabVideos') },
          { id: 'shorts', label: tr('tabShorts') },
          { id: 'posts', label: lang === 'bn' ? 'পোস্ট' : 'Posts' },
          { id: 'live', label: tr('tabLive') },
          { id: 'playlists', label: tr('tabPlaylists') },
          { id: 'about', label: tr('tabAbout') },
        ] as const).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`py-2.5 text-[15px] font-semibold border-b-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              tab === item.id
                ? 'border-neutral-950 dark:border-white text-neutral-950 dark:text-white'
                : 'border-transparent text-neutral-500 hover:text-neutral-900 dark:hover:text-white'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Tab Body */}
      <div className="px-4 sm:px-6 py-5">
        {tab === 'home' && (
          forYouVideos.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-neutral-200 dark:border-neutral-800 px-5 py-10 text-center space-y-3">
              <p className="text-sm text-neutral-500">{tr('noChannelVideos')}</p>
              {isOwner && (
                <button
                  type="button"
                  onClick={() => onNavigate('/upload')}
                  className="h-9 px-5 rounded-full bg-neutral-950 dark:bg-white text-white dark:text-neutral-950 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  {tr('upload')}
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-6">
              <section className="space-y-3">
                <h2 className="text-[19px] font-extrabold tracking-tight text-neutral-950 dark:text-white">
                  {lang === 'bn' ? 'আপনার জন্য' : 'For you'}
                </h2>
                <div className="flex gap-3 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0 pb-1">
                  {forYouVideos.map((v) => (
                    <button
                      key={v.videoId}
                      type="button"
                      onClick={() => onNavigate(v.isShort ? `/shorts?id=${encodeURIComponent(v.videoId)}` : `/watch/${encodeURIComponent(v.videoId)}`)}
                      className="w-[52vw] max-w-[230px] sm:w-56 shrink-0 text-left group cursor-pointer"
                    >
                      <div className={`relative rounded-xl overflow-hidden bg-neutral-200 dark:bg-neutral-800 ${v.isShort ? 'aspect-[4/5]' : 'aspect-video'}`}>
                        {v.thumbnailUrl ? (
                          <img
                            src={v.thumbnailUrl}
                            alt={v.title}
                            loading="lazy"
                            className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-neutral-400">
                            <Film className="w-7 h-7" />
                          </div>
                        )}
                      </div>
                      <p className="mt-2 text-[13.5px] font-semibold leading-snug line-clamp-2 text-neutral-950 dark:text-neutral-100">
                        {v.title}
                      </p>
                    </button>
                  ))}
                </div>
              </section>

              {regularVideos.length > 0 && (
                <section className="space-y-3">
                  <h2 className="text-[17px] font-bold tracking-tight text-neutral-950 dark:text-white">
                    {tr('tabVideos')}
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 -mx-4 sm:mx-0">
                    {regularVideos.slice(0, 6).map((v) => (
                      <VideoCard
                        key={v.videoId}
                        video={v}
                        verified={channel.verified}
                        onOpen={(vid) => onNavigate(`/watch/${encodeURIComponent(vid.videoId)}`)}
                      />
                    ))}
                  </div>
                </section>
              )}
            </div>
          )
        )}

        {tab === 'videos' && (
          regularVideos.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-neutral-200 dark:border-neutral-800 px-4 py-8 text-center text-sm text-neutral-500">
              {tr('noChannelVideos')}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 -mx-4 sm:mx-0">
              {regularVideos.map((v) => (
                <VideoCard key={v.videoId} video={v} verified={channel.verified} onOpen={(vid) => onNavigate(`/watch/${encodeURIComponent(vid.videoId)}`)} />
              ))}
            </div>
          )
        )}

        {tab === 'shorts' && (
          shortVideos.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-neutral-200 dark:border-neutral-800 px-4 py-8 text-center text-sm text-neutral-500">
              {tr('noShortsYet')}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {shortVideos.map((s) => (
                <VideoCard key={s.videoId} video={s} variant="short" onOpen={(vid) => onNavigate(`/shorts?id=${encodeURIComponent(vid.videoId)}`)} />
              ))}
            </div>
          )
        )}

        {tab === 'live' && (
          chLive.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-neutral-200 dark:border-neutral-800 px-4 py-8 text-center text-sm text-neutral-500">
              {tr('noLiveStreams')}
            </div>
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
            <div className="rounded-2xl border border-dashed border-neutral-200 dark:border-neutral-800 px-4 py-8 text-center text-sm text-neutral-500">
              {tr('noPlaylistsYet')}
            </div>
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

        {tab === 'posts' && (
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
                  className="w-full p-3 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-sm resize-none outline-none focus:ring-2 focus:ring-rose-500"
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
                      <span className="truncate max-w-[140px]">{postImage ? postImage.name : (lang === 'bn' ? 'ছবি' : 'Image')}</span>
                      <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) setPostImage(f); }} />
                    </label>
                    <button type="button" onClick={() => setPollEnabled((v) => !v)} className={`h-8 px-3 rounded-lg font-medium cursor-pointer ${pollEnabled ? 'bg-rose-600 text-white' : 'bg-neutral-200 dark:bg-neutral-800'}`}>
                      {lang === 'bn' ? 'পোল' : 'Poll'}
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
              <div className="rounded-2xl border border-dashed border-neutral-200 dark:border-neutral-800 px-4 py-8 text-center text-sm text-neutral-500">
                {lang === 'bn' ? 'এখনো কোনো কমিউনিটি পোস্ট নেই।' : 'No community posts yet.'}
              </div>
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
            <p className="whitespace-pre-wrap leading-relaxed text-neutral-800 dark:text-neutral-200">
              {channel.description || bioText}
            </p>
            <div className="flex items-center gap-4 text-xs text-neutral-500 pt-3 border-t border-neutral-200 dark:border-neutral-800">
              <span className="inline-flex items-center gap-1.5"><Bell className="w-3.5 h-3.5" /> {formatCompactNumber(channel.subscribersCount)} {tr('subscribers')}</span>
              <span className="inline-flex items-center gap-1.5"><PlaySquare className="w-3.5 h-3.5" /> {channelVideos.length} {tr('videos')}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
