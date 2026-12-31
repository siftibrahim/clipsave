import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  BarChart2,
  Bell,
  Camera,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  Clock,
  FileUp,
  Film,
  Globe,
  Heart,
  ImagePlus,
  Loader2,
  LogOut,
  MessageCircle,
  Moon,
  MoreVertical,
  Pencil,
  PlaySquare,
  Plus,
  Radio,
  Search,
  Share2,
  ShieldAlert,
  ShieldCheck,
  SmilePlus,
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
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { ChannelSupportChatModal } from '../components/ChannelSupportChatModal';
import { NotificationCenter } from '../components/NotificationCenter';
import { VerificationGate } from '../components/VerificationGate';
import { VideoCard } from '../components/VideoCard';
import { mapChannelDoc, mapVideoDoc, tsToMs, useApp } from '../context/AppContext';
import { VIDEO_CATEGORIES } from '../lib/categories';
import { BOOTSTRAPPED_ADMIN_EMAIL, db } from '../lib/firebase';
import { cleanPublicHandle, formatCompactNumber, formatRelativeTime } from '../lib/format';
import { compressImageForUpload } from '../lib/imageCompress';
import { uploadMediaFile } from '../lib/storage';
import { applyChannelSeo } from '../lib/seo';
import { fetchServerChannelSubStats } from '../lib/socialApi';
import {
  fetchMyChannelApplication,
  submitChannelApplication,
  type ChannelApplicationDocType,
  type ChannelApplicationItem,
} from '../lib/adminApi';
import { EMOJI_REACTIONS, getReactionEmoji, parsePostReaction } from '../lib/reactions';
import type { Channel, CommunityPost, NotifyMode, PostReactionType, VideoCategory, VideoRecord } from '../types/media';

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
    isFirebaseAdmin,
    superAdminSession,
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
    unreadNotifications,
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
  const [postReactions, setPostReactions] = useState<Record<string, PostReactionType | null>>({});
  const [postEmojiOpenId, setPostEmojiOpenId] = useState<string | null>(null);
  const postReactBusyRef = useRef<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<ChannelTab>('home');

  // Channel header controls (visible on all devices)
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [mobileSearchText, setMobileSearchText] = useState('');
  const [notifOpen, setNotifOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [bannerLoaded, setBannerLoaded] = useState(false);
  const [verifyExpanded, setVerifyExpanded] = useState(true);

  // Edit / Create channel state
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editHandle, setEditHandle] = useState('');
  const [handleCheck, setHandleCheck] = useState<{
    status: 'idle' | 'checking' | 'available' | 'taken' | 'reserved' | 'invalid';
    normalized: string;
  }>({ status: 'idle', normalized: '' });
  const [editBio, setEditBio] = useState('');
  const [editCategory, setEditCategory] = useState<VideoCategory | ''>('');
  const [creatingChannel, setCreatingChannel] = useState(false);
  const [channelApp, setChannelApp] = useState<ChannelApplicationItem | null>(null);
  const [appLoading, setAppLoading] = useState(false);
  const [appBusy, setAppBusy] = useState(false);
  const [appError, setAppError] = useState('');
  const [legalName, setLegalName] = useState('');
  const [docType, setDocType] = useState<ChannelApplicationDocType>('nid');
  const [docNumber, setDocNumber] = useState('');
  const [docFrontDataUrl, setDocFrontDataUrl] = useState('');
  const [docBackDataUrl, setDocBackDataUrl] = useState('');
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

  useEffect(() => {
    if (channel && (channel.verified || !isOwner)) {
      applyChannelSeo(channel);
    }
  }, [channel, isOwner]);
  const isSuperAdminOwner = Boolean(
    isOwner &&
    user &&
    isAdmin &&
    (
      Boolean(superAdminSession && superAdminSession.expiresAt > Date.now()) ||
      (
        isFirebaseAdmin &&
        user.emailVerified &&
        (user.email || '').toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()
      )
    )
  );
  const isVerifiedOwner = Boolean(
    isOwner &&
    channel &&
    user &&
    (
      (user.emailVerified && (phoneVerified || channel.ownerVerified || channel.verified)) ||
      isChannelVerified(channel.uid)
    )
  );
  const showVerifiedBadge = Boolean(
    channel && (channel.verified || channel.ownerVerified || isChannelVerified(channel.uid) || isVerifiedOwner)
  );
  const needsVerification = Boolean(isOwner && !isAdmin && user && (!user.emailVerified || !phoneVerified));
  const subEntry = subscriptions.find((s) => s.channelUid === channelUid);

  const [privateBlocked, setPrivateBlocked] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [unreadSupport, setUnreadSupport] = useState(0);

  useEffect(() => {
    if (!isVerifiedOwner || !channel?.uid || !user?.emailVerified) {
      setUnreadSupport(0);
      return;
    }
    const unsub = onSnapshot(
      doc(db, 'supportChats', channel.uid),
      (snap) => {
        if (!snap.exists()) {
          setUnreadSupport(0);
          return;
        }
        setUnreadSupport(Number(snap.data().unreadByChannel || 0));
      },
      () => {
        setUnreadSupport(0);
      },
    );
    return () => unsub();
  }, [isVerifiedOwner, channel?.uid, user?.emailVerified]);

  useEffect(() => {
    if (!isOwner || !user || channel) return;
    let active = true;
    setAppLoading(true);
    fetchMyChannelApplication()
      .then((res) => {
        if (!active) return;
        const app = res.application || null;
        setChannelApp(app);
        if (app) {
          setEditName((prev) => prev || app.channelName);
          setEditHandle((prev) => prev || app.channelHandle);
          setEditBio((prev) => prev || app.channelDescription);
          setLegalName((prev) => prev || app.legalName);
          setDocType(app.docType);
          setDocNumber((prev) => prev || app.docNumber);
        }
      })
      .catch(() => {
        // non-blocking
      })
      .finally(() => {
        if (active) setAppLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isOwner, user, channel, phoneVerified]);

  const readDocImage = (file: File | undefined, side: 'front' | 'back') => {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setAppError(lang === 'bn' ? 'শুধু JPG, PNG অথবা WebP ছবি আপলোড করুন।' : 'Only JPG, PNG, or WebP images are allowed.');
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      setAppError(lang === 'bn' ? 'ছবির সাইজ সর্বোচ্চ ৩ MB হতে হবে।' : 'Image size must be 3 MB or less.');
      return;
    }
    setAppError('');
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (side === 'front') setDocFrontDataUrl(result);
      else setDocBackDataUrl(result);
    };
    reader.readAsDataURL(file);
  };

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

        // Always merge server verified status when Firestore record is missing, blocked, or unverified (including for the owner!)
        if (!resolvedChannel || !resolvedChannel.verified) {
          try {
            const resp = await fetch(`/api/public/channels/${encodeURIComponent(channelUid)}?t=${Date.now()}`, {
              cache: 'no-store',
            });
            if (resp.ok) {
              const data = (await resp.json()) as { channel?: Record<string, unknown> };
              if (data.channel) {
                const c = data.channel;
                if (resolvedChannel) {
                  resolvedChannel = {
                    ...resolvedChannel,
                    category: resolvedChannel.category || (c.category ? (String(c.category) as VideoCategory) : undefined),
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
                    category: c.category ? (String(c.category) as VideoCategory) : undefined,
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
                handle: cleanPublicHandle(latest.channelHandle, channelUid),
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
          setEditHandle(cleanPublicHandle(resolvedChannel.handle, channelUid));
          setEditBio(resolvedChannel.description);
          setEditCategory(resolvedChannel.category || '');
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

  // Load current user's 1-per-post reaction from Firestore so post likes never revert
  useEffect(() => {
    if (!user?.uid || posts.length === 0) {
      setPostReactions({});
      return;
    }
    let alive = true;
    void Promise.all(
      posts.map(async (p) => {
        try {
          const s = await getDoc(doc(db, 'communityPosts', p.postId, 'likes', user.uid));
          return [p.postId, s.exists() ? parsePostReaction(s.data().reaction) : null] as const;
        } catch {
          return [p.postId, null] as const;
        }
      })
    ).then((entries) => {
      if (!alive) return;
      const map: Record<string, PostReactionType | null> = {};
      entries.forEach(([id, r]) => {
        map[id] = r;
      });
      setPostReactions(map);
    });
    return () => { alive = false; };
  }, [posts.length, user?.uid]);

  const effectiveChannelVideos = useMemo(() => {
    if (!channel) return channelVideos;
    return channelVideos.map((v) =>
      v.ownerUid === channel.uid
        ? {
            ...v,
            channelName: channel.name || v.channelName,
            channelHandle: channel.handle || v.channelHandle,
            channelAvatar: channel.avatarUrl || v.channelAvatar,
          }
        : v
    );
  }, [channel, channelVideos]);
  const regularVideos = useMemo(() => effectiveChannelVideos.filter((v) => !v.isShort), [effectiveChannelVideos]);
  const shortVideos = useMemo(() => effectiveChannelVideos.filter((v) => v.isShort), [effectiveChannelVideos]);
  const forYouVideos = useMemo(() => effectiveChannelVideos.slice(0, 12), [effectiveChannelVideos]);
  const chLive = useMemo(() => liveStreams.filter((s) => s.ownerUid === channelUid), [channelUid, liveStreams]);
  const chPlaylists = useMemo(() => playlists.filter((p) => p.ownerUid === channelUid), [channelUid, playlists]);

  const normalizeEditHandle = (raw: string) =>
    raw
      .trim()
      .replace(/^@+/, '')
      .toLowerCase()
      .replace(/[^a-z0-9_\-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32);

  useEffect(() => {
    const isApplyView = !channel && isOwner;
    if (!user || (!editing && !isApplyView)) {
      setHandleCheck({ status: 'idle', normalized: '' });
      return;
    }
    const normalized = normalizeEditHandle(editHandle);
    const currentOwned = channel?.handle ? normalizeEditHandle(channel.handle) : '';
    if (!editHandle.trim()) {
      setHandleCheck({ status: 'idle', normalized: '' });
      return;
    }
    if (normalized.length < 2) {
      setHandleCheck({ status: 'invalid', normalized });
      return;
    }
    if (currentOwned && normalized === currentOwned) {
      setHandleCheck({ status: 'available', normalized });
      return;
    }
    let cancelled = false;
    setHandleCheck({ status: 'checking', normalized });
    const timer = window.setTimeout(async () => {
      try {
        const [apiRes, lockSnap] = await Promise.all([
          fetch(
            `/api/channels/handle-availability?handle=${encodeURIComponent(normalized)}&excludeUid=${encodeURIComponent(user.uid)}`
          )
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null),
          getDoc(doc(db, 'channelHandles', normalized)).catch(() => null),
        ]);
        if (cancelled) return;
        if (lockSnap?.exists()) {
          const ownerId = String((lockSnap.data() as { uid?: string }).uid || '');
          if (ownerId && ownerId !== user.uid) {
            setHandleCheck({ status: 'taken', normalized });
            return;
          }
        }
        if (apiRes && apiRes.available === false) {
          setHandleCheck({
            status: apiRes.reason === 'reserved' ? 'reserved' : apiRes.reason === 'invalid' ? 'invalid' : 'taken',
            normalized,
          });
          return;
        }
        setHandleCheck({ status: 'available', normalized });
      } catch {
        if (!cancelled) setHandleCheck({ status: 'idle', normalized });
      }
    }, 320);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [channel, editHandle, editing, isOwner, user]);

  const handleSaveChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = editName.trim();
    const cleanHandle = normalizeEditHandle(editHandle);
    if (cleanHandle.length < 2) {
      notify(
        lang === 'bn'
          ? 'ইউজারনেম কমপক্ষে ২ অক্ষরের হতে হবে (ইংরেজি অক্ষর, সংখ্যা, - বা _)।'
          : 'Username must be at least 2 characters (letters, numbers, - or _).',
        'error'
      );
      return;
    }
    if (handleCheck.status === 'taken' || handleCheck.status === 'reserved') {
      notify(
        lang === 'bn'
          ? `ইউজারনেম "@${cleanHandle}" ব্যবহারযোগ্য নয়। অন্য একটি ইউজারনেম দিন।`
          : `Username "@${cleanHandle}" is not available. Please choose another.`,
        'error'
      );
      return;
    }
    const ok = await updateMyChannel({
      name: cleanName,
      handle: cleanHandle,
      description: editBio,
      category: editCategory || undefined,
    });
    if (!ok) return;
    setEditHandle(cleanHandle);
    setChannel((prev) =>
      prev
        ? {
            ...prev,
            name: cleanName || prev.name,
            handle: cleanHandle || prev.handle,
            description: editBio,
            category: editCategory || undefined,
          }
        : prev
    );
    setChannelVideos((prev) =>
      prev.map((v) =>
        v.ownerUid === channelUid
          ? {
              ...v,
              channelName: cleanName || v.channelName,
              channelHandle: cleanHandle || v.channelHandle,
            }
          : v
      )
    );
    setEditing(false);
  };

  const handleAssetUpload = async (file: File, kind: 'avatar' | 'banner') => {
    setUploadingAsset(true);
    try {
      const optimized = await compressImageForUpload(
        file,
        kind === 'banner'
          ? { maxWidth: 1600, maxHeight: 900, quality: 0.78 }
          : { maxWidth: 400, maxHeight: 400, quality: 0.82 }
      );
      const up = await uploadMediaFile(optimized, kind, optimized.name);
      if (kind === 'banner') setBannerLoaded(false);
      await updateMyChannel(kind === 'avatar' ? { avatarUrl: up.url } : { bannerUrl: up.url });
      setChannel((prev) => (prev ? { ...prev, [kind === 'avatar' ? 'avatarUrl' : 'bannerUrl']: up.url } : prev));
      if (kind === 'avatar') {
        setChannelVideos((prev) =>
          prev.map((v) => (v.ownerUid === channelUid ? { ...v, channelAvatar: up.url } : v))
        );
      }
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

  const handleReactPost = async (post: CommunityPost, kind: PostReactionType) => {
    setPostEmojiOpenId(null);
    if (!user) { openAuthModal(); return; }
    if (!user.emailVerified) {
      notify(lang === 'bn' ? 'রিয়েক্ট করার আগে ইমেইল ভেরিফাই করুন।' : 'Please verify your email before reacting.', 'info');
      return;
    }
    if (postReactBusyRef.current.has(post.postId)) return;
    postReactBusyRef.current.add(post.postId);

    const prevReaction = postReactions[post.postId] ?? null;
    const prevLikes = post.likesCount;
    const isSame = prevReaction === kind;
    const nextReaction: PostReactionType | null = isSame ? null : kind;
    const nextLikes = isSame ? Math.max(0, prevLikes - 1) : (prevReaction ? prevLikes : prevLikes + 1);

    setPostReactions((prev) => ({ ...prev, [post.postId]: nextReaction }));
    setPosts((prev) => prev.map((p) => (p.postId === post.postId ? { ...p, likesCount: nextLikes } : p)));

    try {
      const pRef = doc(db, 'communityPosts', post.postId);
      const lRef = doc(db, 'communityPosts', post.postId, 'likes', user.uid);
      const txRes = await runTransaction(db, async (tx) => {
        const [pSnap, lSnap] = await Promise.all([tx.get(pRef), tx.get(lRef)]);
        if (!pSnap.exists()) throw new Error('Post not found');
        const curLikes = Math.max(0, Math.round(Number(pSnap.data().likesCount || 0) || 0));
        const srvReaction = lSnap.exists() ? parsePostReaction(lSnap.data().reaction) : null;

        if (srvReaction === kind) {
          const updatedLikes = Math.max(0, curLikes - 1);
          tx.delete(lRef);
          tx.update(pRef, { likesCount: updatedLikes });
          return { reaction: null as PostReactionType | null, likesCount: updatedLikes };
        }
        const updatedLikes = srvReaction ? curLikes : curLikes + 1;
        tx.set(lRef, { uid: user.uid, reaction: kind, likedAt: serverTimestamp() });
        tx.update(pRef, { likesCount: updatedLikes });
        return { reaction: kind, likesCount: updatedLikes };
      });
      setPostReactions((prev) => ({ ...prev, [post.postId]: txRes.reaction }));
      setPosts((prev) => prev.map((p) => (p.postId === post.postId ? { ...p, likesCount: txRes.likesCount } : p)));
    } catch (err) {
      console.warn('Community post reaction failed:', err);
      setPostReactions((prev) => ({ ...prev, [post.postId]: prevReaction }));
      setPosts((prev) => prev.map((p) => (p.postId === post.postId ? { ...p, likesCount: prevLikes } : p)));
      notify(lang === 'bn' ? 'রিয়েক্ট আপডেট করা যায়নি।' : 'Could not update reaction.', 'error');
    } finally {
      postReactBusyRef.current.delete(post.postId);
    }
  };

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto pb-8 bg-white dark:bg-[#0F0F0F] animate-pulse">
        <div className="h-14 px-4 flex items-center justify-between">
          <div className="w-8 h-8 rounded-full bg-neutral-200 dark:bg-neutral-800" />
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-full bg-neutral-200 dark:bg-neutral-800" />
            <div className="w-8 h-8 rounded-full bg-neutral-200 dark:bg-neutral-800" />
          </div>
        </div>
        <div className="px-4 sm:px-6 pt-1">
          <div className="h-28 sm:h-44 md:h-52 rounded-xl sm:rounded-2xl bg-neutral-200 dark:bg-neutral-800" />
        </div>
        <div className="px-4 sm:px-6 pt-4 flex items-center gap-4">
          <div className="w-[72px] h-[72px] sm:w-24 sm:h-24 rounded-full bg-neutral-200 dark:bg-neutral-800 shrink-0" />
          <div className="flex-1 space-y-2.5">
            <div className="h-5 w-44 rounded-lg bg-neutral-200 dark:bg-neutral-800" />
            <div className="h-3.5 w-32 rounded-lg bg-neutral-200 dark:bg-neutral-800" />
            <div className="h-3 w-52 rounded-lg bg-neutral-200 dark:bg-neutral-800" />
          </div>
        </div>
        <div className="px-4 sm:px-6 pt-5 flex gap-3">
          <div className="h-9 w-28 rounded-full bg-neutral-200 dark:bg-neutral-800" />
          <div className="h-9 w-24 rounded-full bg-neutral-200 dark:bg-neutral-800" />
        </div>
        <div className="px-4 sm:px-6 pt-6 space-y-4">
          <div className="aspect-video rounded-xl bg-neutral-200 dark:bg-neutral-800" />
          <div className="aspect-video rounded-xl bg-neutral-200 dark:bg-neutral-800" />
        </div>
      </div>
    );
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
      const docTypeLabel = (dt: ChannelApplicationDocType) => {
        if (dt === 'passport') return lang === 'bn' ? 'পাসপোর্ট' : 'Passport';
        if (dt === 'driving_license') return lang === 'bn' ? 'ড্রাইভিং লাইসেন্স' : 'Driving License';
        return lang === 'bn' ? 'জাতীয় পরিচয়পত্র (NID)' : 'National ID (NID)';
      };

      const handleActivateApprovedChannel = async () => {
        if (!channelApp && !isAdmin) return;
        const chName = (channelApp?.channelName || editName || viewerName).trim();
        const chHandle = (channelApp?.channelHandle || editHandle || `${viewerName}-${user.uid.slice(0, 4)}`).trim();
        const chDesc = (channelApp?.channelDescription || editBio || '').trim();
        setCreatingChannel(true);
        try {
          await updateMyChannel({ name: chName, handle: chHandle, description: chDesc });
          setChannel({
            uid: user.uid,
            name: chName,
            handle: chHandle,
            description: chDesc,
            avatarUrl: viewerAvatar,
            bannerUrl: '',
            subscribersCount: 0,
            videosCount: 0,
            verified: false,
            ownerVerified: true,
            accountType: 'channel_owner',
            suspended: false,
          });
          notify(lang === 'bn' ? 'আপনার চ্যানেল চালু হয়েছে!' : 'Your channel is now active!', 'success');
        } catch (err) {
          notify(err instanceof Error ? err.message : 'Failed to activate channel', 'error');
        } finally {
          setCreatingChannel(false);
        }
      };

      const handleSubmitApplication = async (e: React.FormEvent) => {
        e.preventDefault();
        setAppError('');
        const chName = editName.trim();
        const chHandle = editHandle.trim().toLowerCase().replace(/[^a-z0-9_\-]/g, '');
        if (chName.length < 2) {
          setAppError(lang === 'bn' ? 'চ্যানেলের নাম কমপক্ষে ২ অক্ষরের লিখুন।' : 'Channel name must be at least 2 characters.');
          return;
        }
        if (chHandle.length < 2) {
          setAppError(lang === 'bn' ? 'সঠিক ইংরেজি হ্যান্ডেল লিখুন (যেমন: my_channel)।' : 'Enter a valid handle (letters/numbers).');
          return;
        }
        if (legalName.trim().length < 2) {
          setAppError(lang === 'bn' ? 'ডকুমেন্ট অনুযায়ী আপনার পূর্ণ নাম লিখুন।' : 'Enter your full legal name.');
          return;
        }
        if (docNumber.trim().length < 4) {
          setAppError(lang === 'bn' ? 'সঠিক ডকুমেন্ট / NID নাম্বার লিখুন।' : 'Enter a valid document number.');
          return;
        }
        if (!docFrontDataUrl) {
          setAppError(lang === 'bn' ? 'ডকুমেন্টের সামনের ছবি আপলোড করুন।' : 'Please upload the front photo of your document.');
          return;
        }
        setAppBusy(true);
        try {
          const res = await submitChannelApplication({
            channelName: chName,
            channelHandle: chHandle,
            channelDescription: editBio.trim(),
            legalName: legalName.trim(),
            docType,
            docNumber: docNumber.trim(),
            docFrontDataUrl,
            docBackDataUrl: docBackDataUrl || undefined,
          });
          setChannelApp(res.application);
          setDocFrontDataUrl('');
          setDocBackDataUrl('');
          notify(
            lang === 'bn'
              ? 'চ্যানেল আবেদন জমা হয়েছে! অ্যাডমিন যাচাই করে অনুমোদন দেবেন।'
              : 'Channel application submitted for review.',
            'success'
          );
        } catch (err) {
          setAppError(err instanceof Error ? err.message : 'Failed to submit application');
        } finally {
          setAppBusy(false);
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

          {needsVerification && (
            <div className="space-y-3">
              <div className="rounded-2xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/20 p-4 text-xs text-amber-800 dark:text-amber-200 leading-relaxed">
                {lang === 'bn'
                  ? 'আপনি বর্তমানে শুধুমাত্র দর্শক হিসেবে লগইন আছেন। নতুন চ্যানেল খুলতে হলে ধাপ ১: জিমেইল ভেরিফাই, ধাপ ২: মোবাইল নাম্বার OTP ভেরিফাই, এবং ধাপ ৩: প্রয়োজনীয় ডকুমেন্ট (NID/পাসপোর্ট/ড্রাইভিং লাইসেন্স) জমা দিয়ে অনুমোদন নিতে হবে।'
                  : 'You are signed in as a viewer. To open a channel: (1) verify Gmail, (2) verify mobile number via OTP, and (3) submit identity documents for review.'}
              </div>
              <VerificationGate />
            </div>
          )}

          {!needsVerification && appLoading && (
            <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] p-6 text-center text-xs text-neutral-500">
              {tr('loading')}
            </div>
          )}

          {!needsVerification && !appLoading && isAdmin && (
            <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/60 dark:bg-emerald-950/20 p-5 space-y-3">
              <h2 className="text-base font-bold text-emerald-900 dark:text-emerald-200">
                {lang === 'bn' ? 'অ্যাডমিন চ্যানেল চালু করুন' : 'Activate Admin Channel'}
              </h2>
              <button
                type="button"
                disabled={creatingChannel}
                onClick={() => void handleActivateApprovedChannel()}
                className="h-10 px-5 rounded-full bg-emerald-600 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
              >
                {creatingChannel ? tr('loading') : lang === 'bn' ? 'চ্যানেল চালু করুন' : 'Activate Channel'}
              </button>
            </div>
          )}

          {!needsVerification && !appLoading && !isAdmin && channelApp?.status === 'pending' && (
            <div className="rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-white dark:bg-[#141414] p-5 space-y-3">
              <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400">
                <Clock className="w-5 h-5" />
                <h2 className="text-base font-bold">
                  {lang === 'bn' ? 'আপনার চ্যানেল আবেদন পর্যালোচনাধীন' : 'Application Under Review'}
                </h2>
              </div>
              <p className="text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed">
                {lang === 'bn'
                  ? 'আপনার জিমেইল, মোবাইল নাম্বার এবং ডকুমেন্ট সফলভাবে জমা হয়েছে। অ্যাডমিন যাচাই করে অনুমোদন দিলেই আপনার চ্যানেল চালু করতে পারবেন।'
                  : 'Your Gmail, mobile number, and identity documents have been received. Once reviewed and approved by an admin, you can activate your channel.'}
              </p>
              <div className="rounded-xl bg-neutral-50 dark:bg-neutral-900 p-3.5 text-xs space-y-1">
                <div><span className="text-neutral-500">{lang === 'bn' ? 'চ্যানেল:' : 'Channel:'}</span> <strong>{channelApp.channelName}</strong> (@{channelApp.channelHandle})</div>
                <div><span className="text-neutral-500">{lang === 'bn' ? 'আইনি নাম:' : 'Legal Name:'}</span> {channelApp.legalName}</div>
                <div><span className="text-neutral-500">{docTypeLabel(channelApp.docType)}:</span> <span className="font-mono">{channelApp.docNumber}</span></div>
              </div>
            </div>
          )}

          {!needsVerification && !appLoading && !isAdmin && channelApp?.status === 'approved' && (
            <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/20 p-5 space-y-3">
              <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="w-5 h-5" />
                <h2 className="text-base font-bold">
                  {lang === 'bn' ? 'অভিনন্দন! আপনার চ্যানেল অনুমোদিত হয়েছে' : 'Your Channel Is Approved!'}
                </h2>
              </div>
              <p className="text-xs text-emerald-900/80 dark:text-emerald-200/80">
                {lang === 'bn'
                  ? `এখন "${channelApp.channelName}" (@${channelApp.channelHandle}) চালু করে ভিডিও আপলোড শুরু করুন।`
                  : `Activate "${channelApp.channelName}" (@${channelApp.channelHandle}) to start uploading videos.`}
              </p>
              <button
                type="button"
                disabled={creatingChannel}
                onClick={() => void handleActivateApprovedChannel()}
                className="h-10 px-6 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
              >
                {creatingChannel ? tr('loading') : lang === 'bn' ? 'চ্যানেল চালু করুন' : 'Activate Channel'}
              </button>
            </div>
          )}

          {!needsVerification && !appLoading && !isAdmin && (!channelApp || channelApp.status === 'rejected') && (
            <form onSubmit={handleSubmitApplication} className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] p-5 space-y-4">
              <div className="space-y-1">
                <h2 className="text-base font-bold">
                  {lang === 'bn' ? 'চ্যানেল খোলার আবেদন (ডকুমেন্ট ভেরিফিকেশন)' : 'Apply for a Channel'}
                </h2>
                <p className="text-xs text-neutral-500">
                  {lang === 'bn'
                    ? 'আপনার জিমেইল ও মোবাইল OTP ভেরিফাইড হয়েছে। এখন চ্যানেলের তথ্য ও পরিচয়পত্র জমা দিন—অ্যাডমিন যাচাই করে অনুমোদন দেবেন।'
                    : 'Your Gmail and mobile OTP are verified. Submit your channel info and identity document for admin approval.'}
                </p>
              </div>

              {channelApp?.status === 'rejected' && (
                <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 p-3 text-xs text-rose-700 dark:text-rose-300">
                  <strong>{lang === 'bn' ? 'আগের আবেদন বাতিল হয়েছে:' : 'Previous application rejected:'}</strong>{' '}
                  {channelApp.reviewNote || (lang === 'bn' ? 'সঠিক তথ্য ও পরিষ্কার ডকুমেন্টের ছবি দিয়ে আবার জমা দিন।' : 'Please resubmit with clear documents.')}
                </div>
              )}

              {appError && (
                <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 p-3 text-xs text-rose-700 dark:text-rose-300">
                  {appError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                    {lang === 'bn' ? 'চ্যানেলের নাম *' : 'Channel Name *'}
                  </label>
                  <input
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    placeholder={lang === 'bn' ? 'যেমন: আমার ভ্লগ' : 'e.g. My Studio'}
                    className="w-full h-10 px-3 rounded-xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-sm outline-none focus:ring-2 focus:ring-rose-500"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                    {lang === 'bn' ? 'ইউজারনেম / হ্যান্ডেল (ইউনিক আইডি) *' : 'Username / Handle (Unique ID) *'}
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-neutral-400 font-semibold">@</span>
                    <input
                      value={editHandle}
                      onChange={(e) => setEditHandle(e.target.value.replace(/\s+/g, '-'))}
                      placeholder="my_channel"
                      className="w-full h-10 pl-7 pr-3 rounded-xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-sm outline-none focus:ring-2 focus:ring-rose-500"
                    />
                  </div>
                  {handleCheck.status === 'checking' && (
                    <p className="text-[11px] text-neutral-500">{lang === 'bn' ? 'চেক করা হচ্ছে...' : 'Checking availability...'}</p>
                  )}
                  {handleCheck.status === 'available' && (
                    <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                      {lang === 'bn' ? `✓ @${handleCheck.normalized} ব্যবহারযোগ্য` : `✓ @${handleCheck.normalized} is available`}
                    </p>
                  )}
                  {handleCheck.status === 'taken' && (
                    <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">
                      {lang === 'bn' ? `✕ @${handleCheck.normalized} আগেই অন্য চ্যানেলে ব্যবহৃত` : `✕ @${handleCheck.normalized} is already taken`}
                    </p>
                  )}
                  {handleCheck.status === 'reserved' && (
                    <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">
                      {lang === 'bn' ? `✕ @${handleCheck.normalized} সংরক্ষিত নাম` : `✕ @${handleCheck.normalized} is reserved`}
                    </p>
                  )}
                  {handleCheck.status === 'invalid' && (
                    <p className="text-[11px] text-amber-600 dark:text-amber-400 font-medium">
                      {lang === 'bn' ? 'কমপক্ষে ২টি ইংরেজি অক্ষর/সংখ্যা দিন' : 'Use at least 2 letters/numbers'}
                    </p>
                  )}
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                  {lang === 'bn' ? 'চ্যানেল বিবরণ (ঐচ্ছিক)' : 'Channel Description (optional)'}
                </label>
                <textarea
                  value={editBio}
                  onChange={(e) => setEditBio(e.target.value)}
                  rows={2}
                  placeholder={tr('channelBio')}
                  className="w-full p-3 rounded-xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-sm resize-none outline-none focus:ring-2 focus:ring-rose-500"
                />
              </div>

              <div className="pt-2 border-t border-neutral-200 dark:border-neutral-800 space-y-3">
                <div className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                  {lang === 'bn' ? 'পরিচয়পত্র (KYC ডকুমেন্ট)' : 'Identity Document'}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                      {lang === 'bn' ? 'ডকুমেন্ট অনুযায়ী পূর্ণ নাম *' : 'Full Legal Name *'}
                    </label>
                    <input
                      value={legalName}
                      onChange={(e) => setLegalName(e.target.value)}
                      placeholder={lang === 'bn' ? 'আপনার আসল নাম' : 'Your full name'}
                      className="w-full h-10 px-3 rounded-xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-sm outline-none focus:ring-2 focus:ring-rose-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                      {lang === 'bn' ? 'ডকুমেন্টের ধরন *' : 'Document Type *'}
                    </label>
                    <select
                      value={docType}
                      onChange={(e) => setDocType(e.target.value as ChannelApplicationDocType)}
                      className="w-full h-10 px-3 rounded-xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-sm outline-none focus:ring-2 focus:ring-rose-500"
                    >
                      <option value="nid">{lang === 'bn' ? 'জাতীয় পরিচয়পত্র (NID)' : 'National ID (NID)'}</option>
                      <option value="passport">{lang === 'bn' ? 'পাসপোর্ট' : 'Passport'}</option>
                      <option value="driving_license">{lang === 'bn' ? 'ড্রাইভিং লাইসেন্স' : 'Driving License'}</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                    {lang === 'bn' ? 'ডকুমেন্ট নাম্বার *' : 'Document Number *'}
                  </label>
                  <input
                    value={docNumber}
                    onChange={(e) => setDocNumber(e.target.value)}
                    placeholder={lang === 'bn' ? 'যেমন: 1995XXXXXXXXX' : 'Document number'}
                    className="w-full h-10 px-3 rounded-xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-sm font-mono outline-none focus:ring-2 focus:ring-rose-500"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="rounded-xl border border-dashed border-neutral-300 dark:border-neutral-700 p-3 flex flex-col items-center justify-center gap-2 text-center cursor-pointer hover:bg-neutral-50 dark:hover:bg-neutral-900/60">
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={(e) => readDocImage(e.target.files?.[0], 'front')}
                    />
                    {docFrontDataUrl ? (
                      <img src={docFrontDataUrl} alt="Document front" className="max-h-28 rounded-lg object-contain" />
                    ) : (
                      <>
                        <FileUp className="w-5 h-5 text-neutral-500" />
                        <span className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                          {lang === 'bn' ? 'সামনের ছবি আপলোড করুন *' : 'Upload Front Photo *'}
                        </span>
                        <span className="text-[11px] text-neutral-400">JPG / PNG / WebP · Max 3MB</span>
                      </>
                    )}
                  </label>

                  <label className="rounded-xl border border-dashed border-neutral-300 dark:border-neutral-700 p-3 flex flex-col items-center justify-center gap-2 text-center cursor-pointer hover:bg-neutral-50 dark:hover:bg-neutral-900/60">
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={(e) => readDocImage(e.target.files?.[0], 'back')}
                    />
                    {docBackDataUrl ? (
                      <img src={docBackDataUrl} alt="Document back" className="max-h-28 rounded-lg object-contain" />
                    ) : (
                      <>
                        <FileUp className="w-5 h-5 text-neutral-500" />
                        <span className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                          {lang === 'bn' ? 'পেছনের ছবি (ঐচ্ছিক)' : 'Upload Back Photo (optional)'}
                        </span>
                        <span className="text-[11px] text-neutral-400">JPG / PNG / WebP · Max 3MB</span>
                      </>
                    )}
                  </label>
                </div>

                <p className="text-[11px] text-neutral-500 leading-relaxed">
                  {lang === 'bn'
                    ? 'আপনার ডকুমেন্ট সম্পূর্ণ গোপন ও সুরক্ষিত রাখা হয় এবং শুধুমাত্র যাচাইয়ের কাজে ব্যবহৃত হয়।'
                    : 'Your identity documents are stored privately and visible only to authorized reviewers.'}
                </p>
              </div>

              <button
                type="submit"
                disabled={appBusy}
                className="h-10 px-6 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-60 inline-flex items-center gap-2"
              >
                {appBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{appBusy ? tr('loading') : lang === 'bn' ? 'আবেদন জমা দিন' : 'Submit Application'}</span>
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
    <div className="w-full max-w-[1280px] mx-auto pb-8 bg-white dark:bg-[#0F0F0F] md:px-4 overflow-x-clip">
      {/* Native-Style Channel Top Bar (<-  Bell  Search  More) — mobile only, desktop uses AppShell YouTube header */}
      <div className="sticky top-0 z-30 h-14 px-2 sm:px-4 bg-white/95 dark:bg-[#0F0F0F]/95 backdrop-blur-sm flex md:hidden items-center justify-between gap-2">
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
                onClick={() => {
                  if (!user) {
                    openAuthModal();
                    return;
                  }
                  setMenuOpen(false);
                  setNotifOpen((v) => !v);
                }}
                className="relative w-10 h-10 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-center text-neutral-950 dark:text-white cursor-pointer"
                aria-label={tr('notifications')}
              >
                <Bell className="w-5 h-5 stroke-[2]" />
                {user && unreadNotifications > 0 && (
                  <span className="absolute top-1.5 right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {unreadNotifications > 99 ? '99+' : unreadNotifications}
                  </span>
                )}
              </button>
              {user && (
                <NotificationCenter
                  open={notifOpen}
                  onClose={() => setNotifOpen(false)}
                  onNavigate={onNavigate}
                />
              )}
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
                    {isSuperAdminOwner && (
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          onNavigate('/admin');
                        }}
                        className="w-full px-4 py-2.5 flex items-center gap-3 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-left text-neutral-900 dark:text-neutral-100 font-semibold cursor-pointer border-t border-neutral-100 dark:border-neutral-800"
                      >
                        <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        <span className="flex-1 truncate">
                          {lang === 'bn' ? 'সুপার অ্যাডমিন প্যানেল' : 'Super Admin Panel'}
                        </span>
                      </button>
                    )}
                    {isVerifiedOwner && (
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          setSupportOpen(true);
                        }}
                        className={`w-full px-4 py-2.5 flex items-center gap-3 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-left text-[#0084FF] font-medium cursor-pointer ${
                          isSuperAdminOwner ? '' : 'border-t border-neutral-100 dark:border-neutral-800'
                        }`}
                      >
                        <MessageCircle className="w-4 h-4 shrink-0" />
                        <span className="flex-1 truncate">{lang === 'bn' ? 'সাপোর্ট' : 'Support'}</span>
                        {unreadSupport > 0 && (
                          <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                            {unreadSupport}
                          </span>
                        )}
                      </button>
                    )}
                    {isOwner && (
                      <button
                        type="button"
                        onClick={async () => {
                          setMenuOpen(false);
                          await signOutUser();
                          onNavigate('/');
                        }}
                        className={`w-full px-4 py-2.5 flex items-center gap-3 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-left text-rose-600 cursor-pointer ${
                          isVerifiedOwner || isSuperAdminOwner ? '' : 'border-t border-neutral-100 dark:border-neutral-800'
                        }`}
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

      {/* Inset Rounded Banner — NO default stock photo; matches a brand new YouTube channel */}
      {(channel.bannerUrl || isOwner) && (
        <div className="px-4 sm:px-6 pt-1 md:pt-3">
          <div className="relative h-28 sm:h-44 md:h-52 rounded-xl sm:rounded-2xl overflow-hidden border border-neutral-200/80 dark:border-neutral-800 bg-neutral-100 dark:bg-neutral-900">
            {channel.bannerUrl ? (
              <img
                src={channel.bannerUrl}
                alt={channel.name}
                loading="eager"
                decoding="async"
                fetchPriority="high"
                onLoad={() => setBannerLoaded(true)}
                onError={() => setBannerLoaded(true)}
                className={`w-full h-full object-cover transition-opacity duration-300 ${
                  bannerLoaded ? 'opacity-100' : 'opacity-0'
                }`}
              />
            ) : (
              isOwner && (
                <button
                  type="button"
                  disabled={uploadingAsset}
                  onClick={() => bannerRef.current?.click()}
                  className="w-full h-full flex flex-col items-center justify-center gap-1.5 text-neutral-500 dark:text-neutral-400 hover:bg-neutral-200/60 dark:hover:bg-neutral-800/60 cursor-pointer transition"
                >
                  <Camera className="w-5 h-5" />
                  <span className="text-xs font-semibold">{tr('uploadBanner')}</span>
                </button>
              )
            )}
            {isOwner && (
              <>
                {channel.bannerUrl && (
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
                )}
                <input ref={bannerRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleAssetUpload(f, 'banner'); }} />
              </>
            )}
          </div>
        </div>
      )}

      {/* Clean Side-by-Side Avatar + Identity Section */}
      <div className="px-4 sm:px-6 pt-4">
        <div className="flex items-start gap-3.5 sm:gap-5">
          <div className="relative w-[72px] h-[72px] sm:w-24 sm:h-24 shrink-0">
            <div className="w-full h-full rounded-full overflow-hidden bg-neutral-200 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200 text-2xl sm:text-3xl font-bold flex items-center justify-center ring-1 ring-neutral-200/80 dark:ring-neutral-800">
              {channel.avatarUrl ? (
                <img src={channel.avatarUrl} alt={channel.name} className="w-full h-full object-cover" />
              ) : (
                channel.name.charAt(0).toUpperCase()
              )}
            </div>
            {isOwner && (
              <button
                type="button"
                disabled={uploadingAsset}
                onClick={() => avatarRef.current?.click()}
                className="absolute bottom-0 right-0 w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-neutral-900/85 hover:bg-neutral-950 text-white border-2 border-white dark:border-[#0F0F0F] flex items-center justify-center cursor-pointer transition shadow-sm"
                aria-label={tr('uploadAvatar')}
                title={tr('uploadAvatar')}
              >
                <Camera className="w-3.5 h-3.5" />
              </button>
            )}
            <input ref={avatarRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleAssetUpload(f, 'avatar'); }} />
          </div>

          <div className="min-w-0 flex-1 pt-0.5 space-y-1.5">
            <h1 className="text-[22px] sm:text-3xl font-extrabold leading-[1.15] tracking-tight text-neutral-950 dark:text-white flex items-center gap-1.5">
              <span className="line-clamp-2">{channel.name}</span>
              {showVerifiedBadge && <BadgeCheck className="w-5 h-5 text-sky-500 shrink-0" />}
            </h1>
            <div className="flex items-center flex-wrap gap-x-2.5 gap-y-1 text-[13px] text-neutral-700 dark:text-neutral-300 font-medium">
              {cleanPublicHandle(channel.handle, channel.uid) ? (
                <span className="truncate">@{cleanPublicHandle(channel.handle, channel.uid)}</span>
              ) : isOwner ? (
                <button
                  type="button"
                  onClick={() => setEditing(true)}
                  className="text-rose-600 dark:text-rose-400 hover:underline cursor-pointer text-[12.5px]"
                >
                  {lang === 'bn' ? '@ইউজারনেম সেট করুন' : 'Set @username'}
                </button>
              ) : null}
              <span className="inline-flex items-center gap-1 tabular-nums text-neutral-600 dark:text-neutral-400">
                <Users className="w-3.5 h-3.5" />
                {formatCompactNumber(
                  channel.source === 'server_directory'
                    ? serverSubCount || channel.subscribersCount
                    : Math.max(0, channel.subscribersCount)
                )}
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
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={async () => {
                  const res = await toggleSubscribe({ uid: channel.uid, name: channel.name, avatarUrl: channel.avatarUrl });
                  if (res) {
                    setServerSubCount(res.subscribersCount);
                    setChannel((prev) =>
                      prev ? { ...prev, subscribersCount: res.subscribersCount } : prev
                    );
                  } else {
                    const stats = await fetchServerChannelSubStats(channel.uid);
                    setServerSubCount(stats.subscribersCount);
                  }
                }}
                className={`flex-1 min-w-0 whitespace-nowrap truncate h-10 px-4 rounded-full text-[13.5px] font-semibold cursor-pointer transition-colors ${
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
                  className="h-10 px-3 rounded-full bg-neutral-100 dark:bg-neutral-800 text-xs font-semibold cursor-pointer max-w-[140px] shrink-0"
                  aria-label={tr('notifications')}
                >
                  <option value="all">{lang === 'bn' ? 'বেল: সব' : 'Bell: All'}</option>
                  <option value="personalized">{lang === 'bn' ? 'বেল: নির্বাচিত' : 'Bell: Smart'}</option>
                  <option value="none">{lang === 'bn' ? 'বেল: বন্ধ' : 'Bell: Off'}</option>
                </select>
              )}
            </div>
            <button
              type="button"
              onClick={() => setTab('posts')}
              className="w-full h-10 px-4 rounded-full bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-950 dark:text-white text-[13.5px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <UsersRound className="w-4 h-4 shrink-0" />
              <span className="truncate">{tr('tabCommunity')}</span>
            </button>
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
            <div className="space-y-1">
              <label className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                {lang === 'bn' ? 'চ্যানেলের নাম' : 'Channel Name'}
              </label>
              <input value={editName} onChange={(e) => setEditName(e.target.value)} required placeholder={tr('channelName')} className="w-full h-10 px-3 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-sm outline-none focus:ring-2 focus:ring-rose-500" />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                {lang === 'bn' ? 'ইউজারনেম / হ্যান্ডেল (ইউনিক আইডি)' : 'Username / Handle (Unique ID)'}
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-neutral-400 font-semibold">@</span>
                <input
                  value={editHandle}
                  onChange={(e) => setEditHandle(e.target.value.replace(/\s+/g, '-'))}
                  required
                  placeholder={tr('channelHandle')}
                  className="w-full h-10 pl-7 pr-3 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-sm font-medium outline-none focus:ring-2 focus:ring-rose-500"
                />
              </div>
              {handleCheck.status === 'checking' && (
                <p className="text-[11px] text-neutral-500">{lang === 'bn' ? 'চেক করা হচ্ছে...' : 'Checking availability...'}</p>
              )}
              {handleCheck.status === 'available' && (
                <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                  {lang === 'bn' ? `✓ @${handleCheck.normalized} আপনার ইউনিক চ্যানেল আইডি হিসেবে ব্যবহারযোগ্য` : `✓ @${handleCheck.normalized} is available as your unique channel ID`}
                </p>
              )}
              {handleCheck.status === 'taken' && (
                <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">
                  {lang === 'bn' ? `✕ @${handleCheck.normalized} আগেই অন্য একটি চ্যানেলে ব্যবহৃত হয়েছে` : `✕ @${handleCheck.normalized} is already taken by another channel`}
                </p>
              )}
              {handleCheck.status === 'reserved' && (
                <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">
                  {lang === 'bn' ? `✕ @${handleCheck.normalized} সংরক্ষিত নাম, অন্য একটি দিন` : `✕ @${handleCheck.normalized} is reserved, choose another`}
                </p>
              )}
              {handleCheck.status === 'invalid' && (
                <p className="text-[11px] text-amber-600 dark:text-amber-400 font-medium">
                  {lang === 'bn' ? 'কমপক্ষে ২টি ইংরেজি অক্ষর, সংখ্যা, - বা _ দিন' : 'Use at least 2 letters, numbers, - or _'}
                </p>
              )}
              <p className="text-[11px] text-neutral-500">
                {lang === 'bn'
                  ? 'এই ইউজারনেমটি একটি চ্যানেলের ইউনিক আইডি — অন্য কোনো চ্যানেল একই ইউজারনেম নিতে পারবে না।'
                  : 'This username works as your unique channel ID — no other channel can claim it.'}
              </p>
            </div>
            <textarea value={editBio} onChange={(e) => setEditBio(e.target.value)} rows={3} placeholder={tr('channelBio')} className="w-full p-3 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-sm resize-none outline-none focus:ring-2 focus:ring-rose-500" />
            <select
              value={editCategory}
              onChange={(e) => setEditCategory(e.target.value as VideoCategory | '')}
              className="w-full h-10 px-3 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-sm outline-none focus:ring-2 focus:ring-rose-500"
              aria-label={lang === 'bn' ? 'চ্যানেলের ক্যাটাগরি' : 'Channel category'}
            >
              <option value="">{lang === 'bn' ? 'চ্যানেলের ক্যাটাগরি নির্বাচন করুন' : 'Select channel category'}</option>
              {VIDEO_CATEGORIES.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {lang === 'bn' ? c.nameBn : c.nameEn}
                </option>
              ))}
            </select>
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
                <button
                  type="submit"
                  disabled={handleCheck.status === 'checking' || handleCheck.status === 'taken' || handleCheck.status === 'reserved' || handleCheck.status === 'invalid'}
                  className="h-9 px-4 rounded-xl bg-rose-600 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
                >
                  {tr('saveChanges')}
                </button>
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
                        verified={showVerifiedBadge}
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
                <VideoCard key={v.videoId} video={v} verified={showVerifiedBadge} onOpen={(vid) => onNavigate(`/watch/${encodeURIComponent(vid.videoId)}`)} />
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
                      <span className="font-semibold text-neutral-900 dark:text-white">{channel.name || post.channelName}</span>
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
                    <div className="relative inline-flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          const cur = postReactions[post.postId];
                          void handleReactPost(post, cur || 'love');
                        }}
                        className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-xs font-semibold cursor-pointer transition ${
                          postReactions[post.postId]
                            ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-600'
                            : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 hover:text-rose-600'
                        }`}
                      >
                        {getReactionEmoji(postReactions[post.postId]) ? (
                          <span className="text-sm leading-none">{getReactionEmoji(postReactions[post.postId])}</span>
                        ) : (
                          <Heart className="w-3.5 h-3.5" />
                        )}
                        {post.likesCount}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPostEmojiOpenId((cur) => (cur === post.postId ? null : post.postId))}
                        aria-label={lang === 'bn' ? 'ইমোজি রিয়েক্ট' : 'React with emoji'}
                        className="w-8 h-8 rounded-full bg-neutral-100 dark:bg-neutral-800 text-neutral-500 hover:text-rose-600 inline-flex items-center justify-center cursor-pointer"
                      >
                        <SmilePlus className="w-3.5 h-3.5" />
                      </button>
                      {postEmojiOpenId === post.postId && (
                        <div className="absolute left-0 -top-11 z-30 flex items-center gap-1 rounded-full bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 shadow-lg px-2 py-1">
                          {EMOJI_REACTIONS.map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => void handleReactPost(post, opt.id)}
                              title={lang === 'bn' ? opt.labelBn : opt.labelEn}
                              className={`w-7 h-7 rounded-full flex items-center justify-center text-base hover:scale-125 transition cursor-pointer ${
                                postReactions[post.postId] === opt.id ? 'bg-rose-100 dark:bg-rose-900/50 scale-110' : ''
                              }`}
                            >
                              {opt.emoji}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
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

      {supportOpen && isVerifiedOwner && channel && user && (
        <ChannelSupportChatModal
          channel={channel}
          userUid={user.uid}
          lang={lang}
          canAccess={isVerifiedOwner}
          onClose={() => setSupportOpen(false)}
        />
      )}
    </div>
  );
};
