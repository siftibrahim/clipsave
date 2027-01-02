import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  getRedirectResult,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import {
  auth,
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import { cleanPublicHandle, sanitizeHandle } from '../lib/format';
import { t, type TranslationKey } from '../lib/i18n';
import { evaluatePasswordStrength } from '../lib/passwordPolicy';
import { deleteStoredFile } from '../lib/storage';
import { isYouTubeEmbedVideo } from '../lib/youtube';
import {
  removeVideoFromDirectory,
  syncCurrentUserToDirectory,
  syncVideoToDirectory,
} from '../lib/adminApi';
import { parseVideoReaction } from '../lib/reactions';
import {
  toggleServerSubscription,
  updateServerSubscriptionNotifyMode,
} from '../lib/socialApi';
import {
  computeViralScore,
  fetchSeenAnnouncements,
  fetchViralStats,
  saveSeenAnnouncement,
  trackViralEvent,
  type ViralStatsMap,
} from '../lib/viralApi';
import type {
  AppLanguage,
  AppTheme,
  Channel,
  LiveStream,
  NotificationItem,
  NotifyMode,
  Playlist,
  ReportItem,
  SavedVideoItem,
  SiteSettingsItem,
  SubscriptionEntry,
  SuperAdminSession,
  UserProfile,
  VideoCategory,
  VideoReactionType,
  VideoRecord,
  VideoVisibility,
  WatchHistoryItem,
} from '../types/media';

interface ToastMsg {
  id: number;
  text: string;
  tone: 'info' | 'success' | 'error';
}

interface AppContextValue {
  lang: AppLanguage;
  setLang: (l: AppLanguage) => void;
  theme: AppTheme;
  setTheme: (th: AppTheme) => void;
  tr: (k: TranslationKey) => string;

  authReady: boolean;
  user: User | null;
  profile: UserProfile | null;
  myChannel: Channel | null;
  isAdmin: boolean;
  isFirebaseAdmin: boolean;
  superAdminSession: SuperAdminSession | null;
  superAdminRedirectPending: boolean;
  consumeSuperAdminRedirect: () => void;
  phoneVerified: boolean;
  maskedPhone: string | null;
  refreshPhoneStatus: () => Promise<void>;
  sendOtp: (phone: string, purpose: 'verify' | 'super_admin_login') => Promise<{ maskedPhone: string; expiresInSec: number }>;
  verifyOtp: (phone: string, otp: string, purpose: 'verify' | 'super_admin_login') => Promise<{ role?: string; maskedPhone: string }>;
  updateSuperAdminSession: (session: SuperAdminSession) => void;
  signOutSuperAdmin: () => Promise<void>;
  authModalOpen: boolean;
  openAuthModal: () => void;
  closeAuthModal: () => void;
  signInGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  startLoginWithPassword: (
    identifier: string,
    password: string
  ) => Promise<{
    mode: 'super_admin_otp' | 'user_otp';
    challengeId?: string;
    needsPhoneBind: boolean;
    maskedPhone?: string;
    expiresInSec: number;
  }>;
  sendLoginBindOtp: (challengeId: string, phone: string) => Promise<{ maskedPhone: string; expiresInSec: number }>;
  resendLoginOtp: (challengeId: string) => Promise<{ maskedPhone: string; expiresInSec: number }>;
  completeLoginWithOtp: (challengeId: string, otp: string, password: string) => Promise<void>;
  registerWithEmail: (
    channelName: string,
    phone: string,
    email: string,
    password: string
  ) => Promise<{ maskedPhone: string; otpSent: boolean; otpWarning?: string; phone: string }>;
  resetPassword: (email: string) => Promise<void>;
  resendVerification: () => Promise<void>;
  refreshCurrentUser: () => Promise<void>;
  signOutUser: () => Promise<void>;
  toggleHistoryPaused: () => Promise<void>;
  updateMyChannel: (patch: Partial<Pick<Channel, 'name' | 'handle' | 'description' | 'category' | 'avatarUrl' | 'bannerUrl'>>) => Promise<boolean>;

  settings: SiteSettingsItem;
  updateSettings: (patch: Partial<SiteSettingsItem>) => Promise<void>;

  videos: VideoRecord[];
  allVideos: VideoRecord[];
  videosLoading: boolean;
  refreshVideos: () => Promise<void>;
  patchVideoCounts: (
    videoId: string,
    patch: Partial<Pick<VideoRecord, 'views' | 'likesCount' | 'dislikesCount' | 'commentsCount'>>
  ) => void;
  deleteVideoRecord: (video: VideoRecord) => Promise<void>;
  updateVideoMetadata: (
    videoId: string,
    patch: Partial<
      Pick<
        VideoRecord,
        | 'title'
        | 'description'
        | 'category'
        | 'tags'
        | 'visibility'
        | 'allowDownload'
        | 'isShort'
        | 'scheduledAt'
        | 'pinnedCommentId'
        | 'thumbnailUrl'
        | 'thumbnailFileId'
        | 'location'
        | 'madeForKids'
      >
    >,
    fallbackVideo?: VideoRecord
  ) => Promise<void>;

  savedVideos: SavedVideoItem[];
  isSaved: (videoId: string) => boolean;
  toggleSave: (video: VideoRecord) => Promise<void>;

  watchHistory: WatchHistoryItem[];
  recordWatch: (video: VideoRecord, progressSec?: number) => Promise<void>;
  clearWatchHistory: () => Promise<void>;

  subscriptions: SubscriptionEntry[];
  isSubscribed: (channelUid: string) => boolean;
  toggleSubscribe: (channel: { uid: string; name: string; avatarUrl?: string }) => Promise<{ subscribed: boolean; subscribersCount: number } | null>;
  updateSubscriptionNotifyMode: (channelUid: string, mode: NotifyMode) => Promise<void>;
  verifiedChannelUids: Set<string>;
  isChannelVerified: (uid: string) => boolean;
  resolveChannelMeta: (
    uid: string,
    fallback?: { name?: string; handle?: string; avatarUrl?: string; bannerUrl?: string; description?: string; category?: string }
  ) => { name: string; handle: string; avatarUrl: string; bannerUrl: string; description: string; category: string };
  superAdminUids: string[];
  seenAnnouncementIds: string[];
  markAnnouncementSeen: (videoId: string) => void;
  viralStats: ViralStatsMap;
  refreshViralStats: () => Promise<void>;
  getViralScore: (video: VideoRecord) => number;

  notifications: NotificationItem[];
  unreadNotifications: number;
  markNotificationRead: (notifId: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  deleteNotification: (notifId: string) => Promise<void>;
  getVideoReaction: (videoId: string) => VideoReactionType | null;
  ensureVideoReactionLoaded: (videoId: string) => void;
  setLocalVideoReaction: (videoId: string, reaction: VideoReactionType | null) => void;
  browserNotifPermission: NotificationPermission | 'unsupported';
  browserNotifEnabled: boolean;
  requestBrowserNotifications: () => Promise<void>;
  pushNotification: (
    targetUid: string,
    item: Omit<NotificationItem, 'notifId' | 'read' | 'createdAtMs'> & { dedupeKey?: string }
  ) => Promise<void>;

  miniPlayer: { video: VideoRecord; startAtSec: number } | null;
  openMiniPlayer: (video: VideoRecord, startAtSec?: number) => void;
  closeMiniPlayer: () => void;
  activeWatchRef: React.MutableRefObject<{ video: VideoRecord; currentTime: number; playing: boolean } | null>;

  playlists: Playlist[];
  refreshPlaylists: () => Promise<void>;
  createPlaylist: (title: string, description?: string, visibility?: 'public' | 'private', initialVideoId?: string) => Promise<Playlist | null>;
  updatePlaylist: (playlistId: string, patch: Partial<Pick<Playlist, 'title' | 'description' | 'visibility' | 'videoIds' | 'thumbnailUrl'>>) => Promise<void>;
  deletePlaylist: (playlistId: string) => Promise<void>;
  addVideoToPlaylist: (playlistId: string, video: VideoRecord) => Promise<void>;
  removeVideoFromPlaylist: (playlistId: string, videoId: string) => Promise<void>;

  liveStreams: LiveStream[];
  refreshLiveStreams: () => Promise<void>;

  submitReport: (
    targetType: ReportItem['targetType'],
    targetId: string,
    targetTitle: string,
    reason: string,
    details: string
  ) => Promise<void>;

  notify: (text: string, tone?: 'info' | 'success' | 'error') => void;
}

const DEFAULT_SETTINGS: SiteSettingsItem = {
  siteName: 'TWING BOX',
  seoTitle: 'TWING BOX – Video Upload & Streaming Platform',
  seoDescription: 'Upload, stream, subscribe, comment, and share videos with built-in storage.',
  defaultLanguage: 'en',
  maintenanceMode: false,
  platformCommissionPct: 15,
  registrationEnabled: true,
  uploadEnabled: true,
  shortsEnabled: true,
  liveEnabled: true,
  commentsEnabled: true,
  communityEnabled: true,
  adsEnabled: true,
  monetizationEnabled: true,
  newChannelsEnabled: true,
  publicSharingEnabled: true,
  youtubeEmbedsEnabled: false,
  temporaryShutdown: false,
  emergencyLockdown: false,
};

const AppContext = createContext<AppContextValue | null>(null);

export function tsToMs(val: unknown): number {
  if (!val) return Date.now();
  if (typeof (val as Timestamp).toMillis === 'function') {
    return (val as Timestamp).toMillis();
  }
  if (typeof val === 'number') return val;
  return Date.now();
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function mapVideoDoc(id: string, data: Record<string, unknown>): VideoRecord {
  const vis: VideoVisibility =
    data.visibility === 'private' ? 'private' : data.visibility === 'unlisted' ? 'unlisted' : 'public';
  return {
    videoId: String(data.videoId || id),
    ownerUid: String(data.ownerUid || ''),
    channelName: String(data.channelName || 'Creator'),
    channelHandle: data.channelHandle ? String(data.channelHandle) : undefined,
    channelAvatar: data.channelAvatar ? String(data.channelAvatar) : undefined,
    title: String(data.title || 'Untitled'),
    description: String(data.description || ''),
    category: (String(data.category || 'entertainment') as VideoCategory),
    tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
    videoFileId: String(data.videoFileId || ''),
    videoUrl: String(data.videoUrl || ''),
    thumbnailFileId: data.thumbnailFileId ? String(data.thumbnailFileId) : undefined,
    thumbnailUrl: String(data.thumbnailUrl || ''),
    subtitleFileId: data.subtitleFileId ? String(data.subtitleFileId) : undefined,
    subtitleUrl: data.subtitleUrl ? String(data.subtitleUrl) : undefined,
    isShort: Boolean(data.isShort),
    scheduledAt: data.scheduledAt ? String(data.scheduledAt) : undefined,
    durationSec: Number(data.durationSec || 0),
    fileSizeBytes: Number(data.fileSizeBytes || 0),
    mimeType: (String(data.mimeType || 'video/mp4') as VideoRecord['mimeType']),
    visibility: vis,
    allowDownload: Boolean(data.allowDownload),
    views: Number(data.views || 0),
    watchSeconds: Number(data.watchSeconds || 0),
    likesCount: Number(data.likesCount || 0),
    dislikesCount: Number(data.dislikesCount || 0),
    commentsCount: Number(data.commentsCount || 0),
    pinnedCommentId: data.pinnedCommentId ? String(data.pinnedCommentId) : undefined,
    ageRestricted: Boolean(data.ageRestricted),
    contentWarning: data.contentWarning ? String(data.contentWarning) : undefined,
    safetyVerdict:
      data.safetyVerdict === 'age_restricted' ||
      data.safetyVerdict === 'review' ||
      data.safetyVerdict === 'block'
        ? data.safetyVerdict
        : data.safetyVerdict === 'safe'
          ? 'safe'
          : undefined,
    safetyScore: Number.isFinite(Number(data.safetyScore)) ? Number(data.safetyScore) : undefined,
    filterPreset: data.filterPreset ? String(data.filterPreset) : undefined,
    location: data.location ? String(data.location) : undefined,
    madeForKids: typeof data.madeForKids === 'boolean' ? data.madeForKids : undefined,
    overlayText: data.overlayText ? String(data.overlayText) : undefined,
    sourceType: data.sourceType === 'youtube' ? 'youtube' : data.sourceType === 'native' ? 'native' : undefined,
    externalVideoId: data.externalVideoId ? String(data.externalVideoId) : undefined,
    createdAtMs: tsToMs(data.createdAt),
    updatedAtMs: tsToMs(data.updatedAt),
  };
}

export function mapChannelDoc(id: string, data: Record<string, unknown>): Channel {
  return {
    uid: String(data.uid || id),
    name: String(data.name || 'Creator'),
    handle: String(data.handle || 'creator'),
    description: String(data.description || ''),
    category: data.category ? (String(data.category) as VideoCategory) : undefined,
    avatarUrl: data.avatarUrl ? String(data.avatarUrl) : undefined,
    bannerUrl: data.bannerUrl ? String(data.bannerUrl) : undefined,
    subscribersCount: Number(data.subscribersCount || 0),
    videosCount: Number(data.videosCount || 0),
    verified: Boolean(data.verified),
    suspended: Boolean(data.suspended),
    createdAt: tsToMs(data.createdAt),
    updatedAt: tsToMs(data.updatedAt),
  };
}

export function mapPlaylistDoc(id: string, data: Record<string, unknown>): Playlist {
  return {
    playlistId: String(data.playlistId || id),
    ownerUid: String(data.ownerUid || ''),
    title: String(data.title || 'Untitled playlist'),
    description: String(data.description || ''),
    visibility: data.visibility === 'private' ? 'private' : 'public',
    videoIds: Array.isArray(data.videoIds) ? data.videoIds.map(String) : [],
    thumbnailUrl: data.thumbnailUrl ? String(data.thumbnailUrl) : undefined,
    createdAtMs: tsToMs(data.createdAt),
    updatedAtMs: tsToMs(data.updatedAt),
  };
}

export function mapLiveStreamDoc(id: string, data: Record<string, unknown>): LiveStream {
  return {
    streamId: String(data.streamId || id),
    ownerUid: String(data.ownerUid || ''),
    channelName: String(data.channelName || 'Creator'),
    channelAvatar: data.channelAvatar ? String(data.channelAvatar) : undefined,
    title: String(data.title || 'Live stream'),
    description: String(data.description || ''),
    thumbnailUrl: data.thumbnailUrl ? String(data.thumbnailUrl) : undefined,
    status: data.status === 'scheduled' ? 'scheduled' : data.status === 'ended' ? 'ended' : 'live',
    scheduledFor: data.scheduledFor ? String(data.scheduledFor) : undefined,
    viewersCount: Number(data.viewersCount || 0),
    likesCount: Number(data.likesCount || 0),
    createdAtMs: tsToMs(data.createdAt),
    updatedAtMs: tsToMs(data.updatedAt),
  };
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<AppLanguage>(() => {
    try {
      const saved = localStorage.getItem('cs_lang_v2');
      return saved === 'bn' ? 'bn' : 'en';
    } catch {
      return 'en';
    }
  });
  const [theme, setThemeState] = useState<AppTheme>(() => {
    try {
      const saved = localStorage.getItem('cs_theme');
      return saved === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [myChannel, setMyChannel] = useState<Channel | null>(null);
  const [isFirebaseAdmin, setIsFirebaseAdmin] = useState(false);
  const [superAdminSession, setSuperAdminSession] = useState<SuperAdminSession | null>(null);
  const [superAdminRedirectPending, setSuperAdminRedirectPending] = useState(false);
  const [phoneVerified, setPhoneVerified] = useState(false);
  const [maskedPhone, setMaskedPhone] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const pendingRegistrationRef = useRef<{ channelName: string } | null>(null);
  const authSeqRef = useRef(0);
  const autoChannelCreatedRef = useRef<Set<string>>(new Set());
  const [superAdminUids, setSuperAdminUids] = useState<string[]>([]);
  const [seenAnnouncementIds, setSeenAnnouncementIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('cs_seen_announcements');
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  });
  const markAnnouncementSeen = useCallback(
    (videoId: string) => {
      if (!videoId) return;
      setSeenAnnouncementIds((prev) => {
        if (prev.includes(videoId)) return prev;
        const next = [...prev.slice(-199), videoId];
        try {
          localStorage.setItem('cs_seen_announcements', JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
      if (auth.currentUser) {
        void saveSeenAnnouncement(videoId);
      }
    },
    []
  );
  const [viralStats, setViralStats] = useState<ViralStatsMap>({});
  const refreshViralStats = useCallback(async () => {
    const map = await fetchViralStats();
    setViralStats(map);
  }, []);
  const getViralScore = useCallback(
    (video: VideoRecord) => computeViralScore(video, viralStats[video.videoId]),
    [viralStats]
  );
  const VERIFIED_CACHE_KEY = 'cs_verified_channels_v1';
  const [verifiedChannelUids, setVerifiedChannelUids] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem(VERIFIED_CACHE_KEY);
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) return new Set(arr.filter((x): x is string => typeof x === 'string' && x.length > 0));
      }
    } catch {
      // ignore storage errors
    }
    return new Set();
  });
  const CHANNEL_PROFILES_CACHE_KEY = 'cs_channel_profiles_v1';
  const [channelProfiles, setChannelProfiles] = useState<
    Record<string, { name?: string; handle?: string; avatarUrl?: string; bannerUrl?: string; description?: string; category?: string }>
  >(() => {
    try {
      const raw = localStorage.getItem(CHANNEL_PROFILES_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return {};
  });
  const isChannelVerified = useCallback(
    (uid: string) => Boolean(uid && (verifiedChannelUids.has(uid) || (myChannel?.uid === uid && myChannel.verified))),
    [myChannel, verifiedChannelUids]
  );
  const resolveChannelMeta = useCallback(
    (
      uid: string,
      fallback?: { name?: string; handle?: string; avatarUrl?: string; bannerUrl?: string; description?: string; category?: string }
    ) => {
      const own = uid && myChannel?.uid === uid ? myChannel : null;
      const live = uid ? channelProfiles[uid] : undefined;
      return {
        name: own?.name || live?.name || fallback?.name || 'Creator',
        handle:
          cleanPublicHandle(own?.handle, uid) ||
          cleanPublicHandle(live?.handle, uid) ||
          cleanPublicHandle(fallback?.handle, uid),
        avatarUrl: own ? (own.avatarUrl || '') : (live && 'avatarUrl' in live ? (live.avatarUrl || '') : (fallback?.avatarUrl || '')),
        bannerUrl: own ? (own.bannerUrl || '') : (live && 'bannerUrl' in live ? (live.bannerUrl || '') : (fallback?.bannerUrl || '')),
        description: own ? (own.description || '') : (live && 'description' in live ? (live.description || '') : (fallback?.description || '')),
        category: own ? (own.category || '') : (live && 'category' in live ? (live.category || '') : (fallback?.category || '')),
      };
    },
    [channelProfiles, myChannel]
  );

  const isAdmin = useMemo(
    () => isFirebaseAdmin || Boolean(superAdminSession && superAdminSession.expiresAt > Date.now()),
    [isFirebaseAdmin, superAdminSession]
  );

  const consumeSuperAdminRedirect = useCallback(() => {
    setSuperAdminRedirectPending(false);
  }, []);

  const [settings, setSettings] = useState<SiteSettingsItem>(DEFAULT_SETTINGS);
  const [videos, setVideos] = useState<VideoRecord[]>([]);
  const [videosLoading, setVideosLoading] = useState(true);

  const [savedVideos, setSavedVideos] = useState<SavedVideoItem[]>([]);
  const [watchHistory, setWatchHistory] = useState<WatchHistoryItem[]>([]);
  const [subscriptions, setSubscriptions] = useState<SubscriptionEntry[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [myReactions, setMyReactions] = useState<Record<string, VideoReactionType>>({});
  const reactionLoadedRef = useRef<Set<string>>(new Set());
  const subBusyRef = useRef<Set<string>>(new Set());
  const [miniPlayer, setMiniPlayer] = useState<{ video: VideoRecord; startAtSec: number } | null>(null);
  const activeWatchRef = useRef<{ video: VideoRecord; currentTime: number; playing: boolean } | null>(null);
  const [browserNotifPermission, setBrowserNotifPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );
  const [browserNotifEnabled, setBrowserNotifEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('cs_browser_notif') === '1';
    } catch {
      return false;
    }
  });
  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const notifInitializedRef = useRef(false);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [liveStreams, setLiveStreams] = useState<LiveStream[]>([]);
  const [toasts, setToasts] = useState<ToastMsg[]>([]);

  const notify = useCallback((text: string, tone: 'info' | 'success' | 'error' = 'info') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-2), { id, text, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 3400);
  }, []);

  const openMiniPlayer = useCallback((video: VideoRecord, startAtSec = 0) => {
    setMiniPlayer({ video, startAtSec: Math.max(0, Math.floor(startAtSec || 0)) });
  }, []);

  const closeMiniPlayer = useCallback(() => {
    setMiniPlayer(null);
  }, []);

  const requestBrowserNotifications = useCallback(async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      notify(lang === 'bn' ? 'এই ব্রাউজারে পুশ নোটিফিকেশন সমর্থিত নয়।' : 'Browser notifications are not supported here.', 'error');
      return;
    }
    if (Notification.permission === 'granted') {
      const next = !browserNotifEnabled;
      setBrowserNotifEnabled(next);
      try { localStorage.setItem('cs_browser_notif', next ? '1' : '0'); } catch {}
      notify(
        next
          ? lang === 'bn' ? 'ব্রাউজার নোটিফিকেশন চালু হয়েছে।' : 'Browser notifications enabled.'
          : lang === 'bn' ? 'ব্রাউজার নোটিফিকেশন বন্ধ হয়েছে।' : 'Browser notifications muted.',
        'success'
      );
      return;
    }
    const perm = await Notification.requestPermission().catch(() => 'denied' as NotificationPermission);
    setBrowserNotifPermission(perm);
    if (perm === 'granted') {
      setBrowserNotifEnabled(true);
      try { localStorage.setItem('cs_browser_notif', '1'); } catch {}
      notify(lang === 'bn' ? 'ব্রাউজার নোটিফিকেশন চালু হয়েছে!' : 'Browser notifications enabled!', 'success');
    } else {
      setBrowserNotifEnabled(false);
      notify(lang === 'bn' ? 'ব্রাউজার সেটিংস থেকে নোটিফিকেশন অনুমতি দিন।' : 'Allow notifications in browser settings.', 'error');
    }
  }, [browserNotifEnabled, lang, notify]);

  const tr = useCallback((k: TranslationKey) => t(lang, k), [lang]);
  const openAuthModal = useCallback(() => setAuthModalOpen(true), []);
  const closeAuthModal = useCallback(() => setAuthModalOpen(false), []);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    try { localStorage.setItem('cs_theme', theme); } catch {}
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = lang;
    try { localStorage.setItem('cs_lang_v2', lang); } catch {}
  }, [lang]);

  const setLang = useCallback(
    (next: AppLanguage) => {
      setLangState(next);
      if (user) {
        updateDoc(doc(db, 'users', user.uid), {
          language: next,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
    },
    [user]
  );

  const setTheme = useCallback(
    (next: AppTheme) => {
      setThemeState(next);
      if (user) {
        updateDoc(doc(db, 'users', user.uid), {
          theme: next,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
    },
    [user]
  );

  // Real-time site settings via Firestore onSnapshot + live server public-config sync
  useEffect(() => {
    const unsubSettings = onSnapshot(
      doc(db, 'settings', 'site'),
      (snap) => {
        if (!snap.exists()) return;
        const d = snap.data() as Record<string, unknown>;
        setSettings((prev) => ({
          ...prev,
          siteName: String(d.siteName || 'TWING BOX').replace(/ClipSave/gi, 'TWING BOX'),
          seoTitle: String(d.seoTitle || DEFAULT_SETTINGS.seoTitle).replace(/ClipSave/gi, 'TWING BOX'),
          seoDescription: String(d.seoDescription || DEFAULT_SETTINGS.seoDescription),
          maintenanceMode: Boolean(d.maintenanceMode),
          platformCommissionPct: Number(d.platformCommissionPct ?? 15),
          logoUrl: d.logoUrl !== undefined ? String(d.logoUrl || '') : prev.logoUrl,
          faviconUrl: d.faviconUrl !== undefined ? String(d.faviconUrl || '') : prev.faviconUrl,
          homepageLayout:
            d.homepageLayout === 'compact' || d.homepageLayout === 'featured' ? d.homepageLayout : 'grid',
          defaultTheme: d.defaultTheme === 'dark' ? 'dark' : 'light',
          defaultLanguage: d.defaultLanguage === 'bn' ? 'bn' : 'en',
          uploadMaxMb: d.uploadMaxMb !== undefined ? Number(d.uploadMaxMb) : prev.uploadMaxMb,
          registrationEnabled: d.registrationEnabled !== undefined ? Boolean(d.registrationEnabled) : prev.registrationEnabled,
          uploadEnabled: d.uploadEnabled !== undefined ? Boolean(d.uploadEnabled) : prev.uploadEnabled,
          shortsEnabled: d.shortsEnabled !== undefined ? Boolean(d.shortsEnabled) : prev.shortsEnabled,
          liveEnabled: d.liveEnabled !== undefined ? Boolean(d.liveEnabled) : prev.liveEnabled,
          commentsEnabled: d.commentsEnabled !== undefined ? Boolean(d.commentsEnabled) : prev.commentsEnabled,
          communityEnabled: d.communityEnabled !== undefined ? Boolean(d.communityEnabled) : prev.communityEnabled,
          adsEnabled: d.adsEnabled !== undefined ? Boolean(d.adsEnabled) : prev.adsEnabled,
          monetizationEnabled: d.monetizationEnabled !== undefined ? Boolean(d.monetizationEnabled) : prev.monetizationEnabled,
          newChannelsEnabled: d.newChannelsEnabled !== undefined ? Boolean(d.newChannelsEnabled) : prev.newChannelsEnabled,
          publicSharingEnabled: d.publicSharingEnabled !== undefined ? Boolean(d.publicSharingEnabled) : prev.publicSharingEnabled,
          youtubeEmbedsEnabled: d.youtubeEmbedsEnabled !== undefined ? Boolean(d.youtubeEmbedsEnabled) : prev.youtubeEmbedsEnabled,
          temporaryShutdown: d.temporaryShutdown !== undefined ? Boolean(d.temporaryShutdown) : prev.temporaryShutdown,
          emergencyLockdown: d.emergencyLockdown !== undefined ? Boolean(d.emergencyLockdown) : prev.emergencyLockdown,
        }));
      },
      () => {}
    );

    const fetchPublicConfig = () => {
      fetch('/api/platform/public-config', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((cfg: { controls?: Record<string, boolean>; website?: Record<string, string>; monetization?: { platformCommissionPct?: number }; superAdminUids?: string[] } | null) => {
          if (!cfg) return;
          if (Array.isArray(cfg.superAdminUids)) {
            setSuperAdminUids((prev) => Array.from(new Set([...prev, ...cfg.superAdminUids!.filter(Boolean)])));
          }
          setSettings((prev) => ({
            ...prev,
            ...(cfg.controls || {}),
            siteName: cfg.website?.siteName ? String(cfg.website.siteName) : prev.siteName,
            seoTitle: cfg.website?.seoTitle ? String(cfg.website.seoTitle) : prev.seoTitle,
            seoDescription: cfg.website?.seoDescription !== undefined ? String(cfg.website.seoDescription) : prev.seoDescription,
            logoUrl: cfg.website?.logoUrl !== undefined ? String(cfg.website.logoUrl) : prev.logoUrl,
            faviconUrl: cfg.website?.faviconUrl !== undefined ? String(cfg.website.faviconUrl) : prev.faviconUrl,
            homepageLayout:
              cfg.website?.homepageLayout === 'compact' || cfg.website?.homepageLayout === 'featured' || cfg.website?.homepageLayout === 'grid'
                ? cfg.website.homepageLayout
                : prev.homepageLayout,
            defaultTheme:
              cfg.website?.defaultTheme === 'dark' || cfg.website?.defaultTheme === 'light'
                ? cfg.website.defaultTheme
                : prev.defaultTheme,
            defaultLanguage:
              cfg.website?.defaultLanguage === 'bn' || cfg.website?.defaultLanguage === 'en'
                ? cfg.website.defaultLanguage
                : prev.defaultLanguage,
            platformCommissionPct:
              typeof cfg.monetization?.platformCommissionPct === 'number'
                ? cfg.monetization.platformCommissionPct
                : prev.platformCommissionPct,
          }));
        })
        .catch(() => {});
    };

    fetchPublicConfig();
    const onFocus = () => fetchPublicConfig();
    const onVis = () => {
      if (document.visibilityState === 'visible') fetchPublicConfig();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVis);
    const pollId = window.setInterval(fetchPublicConfig, 30_000);

    return () => {
      unsubSettings();
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVis);
      window.clearInterval(pollId);
    };
  }, []);

  // Keep browser tab title, meta description, and favicon synced live with Super Admin settings
  useEffect(() => {
    if (window.location.pathname === '/') {
      const title = (settings.seoTitle || settings.siteName || 'TWING BOX').trim();
      if (title && document.title !== title) {
        document.title = title;
      }
      if (settings.seoDescription) {
        const meta = document.querySelector('meta[name="description"]');
        if (meta) meta.setAttribute('content', settings.seoDescription);
      }
    }
    if (settings.faviconUrl) {
      let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
      if (!link) {
        link = document.createElement('link');
        link.rel = 'icon';
        document.head.appendChild(link);
      }
      if (link.href !== settings.faviconUrl) {
        link.href = settings.faviconUrl;
      }
    }
  }, [settings.faviconUrl, settings.seoDescription, settings.seoTitle, settings.siteName]);

  useEffect(() => {

    const fsVerifiedRef = { current: new Set<string>() };
    const srvVerifiedRef = { current: new Set<string>() };

    const commitVerifiedUnion = () => {
      const merged = new Set<string>();
      fsVerifiedRef.current.forEach((u) => merged.add(u));
      srvVerifiedRef.current.forEach((u) => merged.add(u));
      // Only overwrite cache when we have at least one live source confirming data
      if (merged.size > 0 || navigator.onLine) {
        setVerifiedChannelUids((prev) => {
          const next = new Set<string>(navigator.onLine ? merged : prev);
          if (!navigator.onLine) {
            merged.forEach((u) => next.add(u));
          }
          if (next.size === 0 && prev.size > 0 && !navigator.onLine) return prev;
          try {
            localStorage.setItem(VERIFIED_CACHE_KEY, JSON.stringify(Array.from(next)));
          } catch {
            // ignore
          }
          return next;
        });
      }
    };

    const mergeChannelProfileBatch = (
      updates: Record<string, { name?: string; handle?: string; avatarUrl?: string; bannerUrl?: string; description?: string; category?: string }>
    ) => {
      const keys = Object.keys(updates);
      if (keys.length === 0) return;
      setChannelProfiles((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const uid of keys) {
          const incoming = updates[uid];
          const cur = prev[uid];
          const nextName = incoming.name !== undefined && incoming.name !== '' ? incoming.name : cur?.name;
          const nextHandle = incoming.handle !== undefined && incoming.handle !== '' ? incoming.handle : cur?.handle;
          const nextAvatar = incoming.avatarUrl !== undefined ? incoming.avatarUrl : cur?.avatarUrl;
          const nextBanner = incoming.bannerUrl !== undefined ? incoming.bannerUrl : cur?.bannerUrl;
          const nextDesc = incoming.description !== undefined ? incoming.description : cur?.description;
          const nextCat = incoming.category !== undefined ? incoming.category : cur?.category;
          if (
            !cur ||
            cur.name !== nextName ||
            cur.handle !== nextHandle ||
            cur.avatarUrl !== nextAvatar ||
            cur.bannerUrl !== nextBanner ||
            cur.description !== nextDesc ||
            cur.category !== nextCat
          ) {
            next[uid] = {
              name: nextName,
              handle: nextHandle,
              avatarUrl: nextAvatar,
              bannerUrl: nextBanner,
              description: nextDesc,
              category: nextCat,
            };
            changed = true;
          }
        }
        if (!changed) return prev;
        try {
          localStorage.setItem(CHANNEL_PROFILES_CACHE_KEY, JSON.stringify(next));
        } catch {
          // ignore quota errors
        }
        return next;
      });
    };

    let lastServerSyncMs = 0;
    const syncServerVerified = (force = false) => {
      const now = Date.now();
      if (!force && now - lastServerSyncMs < 12_000) return;
      lastServerSyncMs = now;
      fetch(`/api/public/channels?t=${now}`, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then(
          (
            data: {
              channels?: {
                uid?: string;
                name?: string;
                handle?: string;
                description?: string;
                category?: string;
                avatarUrl?: string;
                bannerUrl?: string;
                verified?: boolean;
                ownerVerified?: boolean;
              }[];
            } | null
          ) => {
            if (!data || !Array.isArray(data.channels)) return;
            const next = new Set<string>();
            const profileUpdates: Record<string, { name?: string; handle?: string; avatarUrl?: string; bannerUrl?: string; description?: string; category?: string }> = {};
            data.channels.forEach((c) => {
              if (!c.uid) return;
              const uid = String(c.uid);
              if (c.verified === true || c.ownerVerified === true) next.add(uid);
              profileUpdates[uid] = {
                name: c.name ? String(c.name) : undefined,
                handle: c.handle ? String(c.handle) : undefined,
                avatarUrl: c.avatarUrl !== undefined ? String(c.avatarUrl || '') : undefined,
                bannerUrl: c.bannerUrl !== undefined ? String(c.bannerUrl || '') : undefined,
                description: c.description !== undefined ? String(c.description || '') : undefined,
                category: c.category !== undefined ? String(c.category || '') : undefined,
              };
            });
            srvVerifiedRef.current = next;
            commitVerifiedUnion();
            mergeChannelProfileBatch(profileUpdates);
          }
        )
        .catch(() => {});
    };

    syncServerVerified(true);

    const onBackOnline = () => syncServerVerified(true);
    const onFocusSync = () => syncServerVerified(false);
    const onVisSync = () => {
      if (document.visibilityState === 'visible') syncServerVerified(false);
    };
    window.addEventListener('online', onBackOnline);
    window.addEventListener('focus', onFocusSync);
    document.addEventListener('visibilitychange', onVisSync);

    if (!authReady) {
      return () => {
        window.removeEventListener('online', onBackOnline);
        window.removeEventListener('focus', onFocusSync);
        document.removeEventListener('visibilitychange', onVisSync);
      };
    }

    // Real-time Firestore listener keeps verified badges AND channel logo/name/handle/category synced everywhere
    const unsubVerified = onSnapshot(
      query(collection(db, 'channels'), where('verified', '==', true), limit(200)),
      (snap) => {
        const next = new Set<string>();
        const profileUpdates: Record<string, { name?: string; handle?: string; avatarUrl?: string; bannerUrl?: string; description?: string; category?: string }> = {};
        snap.docs.forEach((d) => {
          if (!d.id) return;
          next.add(d.id);
          const data = d.data() as Record<string, unknown>;
          profileUpdates[d.id] = {
            name: data.name ? String(data.name) : undefined,
            handle: data.handle ? String(data.handle) : undefined,
            avatarUrl: data.avatarUrl !== undefined ? String(data.avatarUrl || '') : undefined,
            bannerUrl: data.bannerUrl !== undefined ? String(data.bannerUrl || '') : undefined,
            description: data.description !== undefined ? String(data.description || '') : undefined,
            category: data.category !== undefined ? String(data.category || '') : undefined,
          };
        });
        fsVerifiedRef.current = next;
        commitVerifiedUnion();
        mergeChannelProfileBatch(profileUpdates);
      },
      () => {
        // Keep cached/server verified badges if Firestore is temporarily offline
      }
    );

    return () => {
      unsubVerified();
      window.removeEventListener('online', onBackOnline);
      window.removeEventListener('focus', onFocusSync);
      document.removeEventListener('visibilitychange', onVisSync);
    };
  }, [authReady]);

  const dedupeVideos = useCallback((list: VideoRecord[]): VideoRecord[] => {
    const seenIds = new Set<string>();
    const seenFileIds = new Set<string>();
    const out: VideoRecord[] = [];
    for (const v of list) {
      if (!v.videoId || seenIds.has(v.videoId)) continue;
      if (v.videoFileId && seenFileIds.has(v.videoFileId)) continue;
      seenIds.add(v.videoId);
      if (v.videoFileId) seenFileIds.add(v.videoFileId);
      out.push(v);
    }
    return out;
  }, []);

  const patchVideoCounts = useCallback(
    (
      videoId: string,
      patch: Partial<Pick<VideoRecord, 'views' | 'likesCount' | 'dislikesCount' | 'commentsCount'>>
    ) => {
      setVideos((prev) =>
        prev.map((v) => (v.videoId === videoId ? { ...v, ...patch } : v))
      );
    },
    []
  );

  const refreshVideos = useCallback(async () => {
    setVideosLoading((prev) => (prev ? prev : false));
    setVideos((current) => {
      if (current.length === 0) setVideosLoading(true);
      return current;
    });
    try {
      const q = query(
        collection(db, 'videos'),
        where('visibility', '==', 'public'),
        orderBy('createdAt', 'desc'),
        limit(80)
      );
      const snap = await getDocs(q);
      setVideos(
        dedupeVideos(
          snap.docs
            .map((d) => mapVideoDoc(d.id, d.data() as Record<string, unknown>))
            .filter((v) => v.visibility === 'public' && !v.softDeleted)
        )
      );
    } catch {
      try {
        const q2 = query(collection(db, 'videos'), where('visibility', '==', 'public'), limit(80));
        const snap2 = await getDocs(q2);
        const list = dedupeVideos(
          snap2.docs
            .map((d) => mapVideoDoc(d.id, d.data() as Record<string, unknown>))
            .filter((v) => v.visibility === 'public' && !v.softDeleted)
            .sort((a, b) => b.createdAtMs - a.createdAtMs)
        );
        setVideos(list);
      } catch (err) {
        console.error('Could not load videos:', err);
        setVideos([]);
      }
    } finally {
      setVideosLoading(false);
    }
  }, [dedupeVideos]);

  const refreshLiveStreams = useCallback(async () => {
    try {
      const snap = await getDocs(query(collection(db, 'liveStreams'), where('status', 'in', ['live', 'scheduled', 'ended']), limit(40)));
      setLiveStreams(
        snap.docs
          .map((d) => mapLiveStreamDoc(d.id, d.data() as Record<string, unknown>))
          .sort((a, b) => {
            const rank = (s: LiveStream['status']) => (s === 'live' ? 0 : s === 'scheduled' ? 1 : 2);
            return rank(a.status) - rank(b.status) || b.createdAtMs - a.createdAtMs;
          })
      );
    } catch {
      setLiveStreams([]);
    }
  }, []);

  const refreshPlaylists = useCallback(async () => {
    try {
      const publicSnap = await getDocs(query(collection(db, 'playlists'), where('visibility', '==', 'public'), limit(60)));
      const map = new Map<string, Playlist>();
      publicSnap.docs.forEach((d) => {
        const p = mapPlaylistDoc(d.id, d.data() as Record<string, unknown>);
        map.set(p.playlistId, p);
      });
      if (auth.currentUser) {
        const ownSnap = await getDocs(query(collection(db, 'playlists'), where('ownerUid', '==', auth.currentUser.uid), limit(60))).catch(() => null);
        ownSnap?.docs.forEach((d) => {
          const p = mapPlaylistDoc(d.id, d.data() as Record<string, unknown>);
          map.set(p.playlistId, p);
        });
      }
      setPlaylists(Array.from(map.values()).sort((a, b) => b.updatedAtMs - a.updatedAtMs));
    } catch {
      setPlaylists([]);
    }
  }, []);

  // Real-time public videos feed listener so views, likes, comments & new uploads sync live across all devices
  useEffect(() => {
    void refreshVideos();
    void refreshViralStats();
    void refreshLiveStreams();
    void refreshPlaylists();

    let unsubFallback: (() => void) | null = null;
    const mapAndSet = (docs: { id: string; data: () => unknown }[]) => {
      const list = dedupeVideos(
        docs
          .map((d) => mapVideoDoc(d.id, d.data() as Record<string, unknown>))
          .filter((v) => v.visibility === 'public' && !v.softDeleted)
          .sort((a, b) => b.createdAtMs - a.createdAtMs)
      );
      setVideos(list);
      setVideosLoading(false);
    };

    const qOrdered = query(
      collection(db, 'videos'),
      where('visibility', '==', 'public'),
      orderBy('createdAt', 'desc'),
      limit(80)
    );
    const unsubOrdered = onSnapshot(
      qOrdered,
      (snap) => mapAndSet(snap.docs),
      () => {
        if (unsubFallback) return;
        unsubFallback = onSnapshot(
          query(collection(db, 'videos'), where('visibility', '==', 'public'), limit(80)),
          (snap2) => mapAndSet(snap2.docs),
          () => {}
        );
      }
    );

    return () => {
      unsubOrdered();
      if (unsubFallback) unsubFallback();
    };
  }, [dedupeVideos, refreshVideos, refreshViralStats, refreshLiveStreams, refreshPlaylists]);

  // Reset per-user reaction cache when account changes (Firestore is the single source of truth)
  useEffect(() => {
    reactionLoadedRef.current.clear();
    setMyReactions({});
  }, [user?.uid]);

  // Real-time Firestore listener for subscriptions so subscribe/unsubscribe never flickers or reverts
  useEffect(() => {
    if (!user?.uid) {
      setSubscriptions([]);
      return;
    }
    const qSubs = query(collection(db, 'users', user.uid, 'subscriptions'), limit(200));
    const unsub = onSnapshot(
      qSubs,
      (snap) => {
        setSubscriptions((prev) => {
          const nextMap = new Map<string, SubscriptionEntry>();
          snap.docs.forEach((d) => {
            const x = d.data() as Record<string, unknown>;
            const nm: NotifyMode =
              x.notifyMode === 'none' ? 'none' : x.notifyMode === 'personalized' ? 'personalized' : 'all';
            const channelUid = String(x.channelUid || d.id);
            nextMap.set(channelUid, {
              channelUid,
              channelName: String(x.channelName || ''),
              channelAvatar: x.channelAvatar ? String(x.channelAvatar) : undefined,
              notifyMode: nm,
              subscribedAtMs: tsToMs(x.subscribedAt),
            });
          });
          // Preserve in-flight optimistic states for channels currently committing a transaction
          subBusyRef.current.forEach((busyUid) => {
            const existingOptimistic = prev.find((s) => s.channelUid === busyUid);
            if (existingOptimistic) nextMap.set(busyUid, existingOptimistic);
            else nextMap.delete(busyUid);
          });
          return Array.from(nextMap.values()).sort((a, b) => b.subscribedAtMs - a.subscribedAtMs);
        });
      },
      () => {
        // Keep current state if listener temporarily disconnects
      }
    );
    return unsub;
  }, [user?.uid]);

  const setLocalVideoReaction = useCallback(
    (videoId: string, next: VideoReactionType | null) => {
      if (!videoId) return;
      reactionLoadedRef.current.add(videoId);
      setMyReactions((prev) => {
        if ((prev[videoId] ?? null) === next) return prev;
        const updated = { ...prev };
        if (next) updated[videoId] = next;
        else delete updated[videoId];
        return updated;
      });
    },
    []
  );

  const getVideoReaction = useCallback(
    (videoId: string): VideoReactionType | null => myReactions[videoId] ?? null,
    [myReactions]
  );

  const ensureVideoReactionLoaded = useCallback(
    (videoId: string) => {
      if (!user || !videoId || reactionLoadedRef.current.has(videoId)) return;
      reactionLoadedRef.current.add(videoId);
      getDoc(doc(db, 'videos', videoId, 'likes', user.uid))
        .then((snap) => {
          if (!snap.exists()) {
            setLocalVideoReaction(videoId, null);
          } else {
            setLocalVideoReaction(videoId, parseVideoReaction(snap.data().reaction));
          }
        })
        .catch(() => {
          reactionLoadedRef.current.delete(videoId);
        });
    },
    [setLocalVideoReaction, user]
  );

  const pushNotification = useCallback(
    async (
      targetUid: string,
      item: Omit<NotificationItem, 'notifId' | 'read' | 'createdAtMs'> & { dedupeKey?: string }
    ) => {
      if (!user || !user.emailVerified || !targetUid || targetUid === user.uid) return;
      const safeLinkSlug = item.link.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 48);
      const safeActor = user.uid.replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 40);
      const customKey = item.dedupeKey ? item.dedupeKey.replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 96) : '';
      const notifId = customKey
        ? `ntf_${customKey}`
        : item.type === 'subscribe'
          ? `ntf_sub_${safeActor}`
          : item.type === 'like' && safeLinkSlug
            ? `ntf_like_${safeLinkSlug}_${safeActor}`
            : item.type === 'upload' && safeLinkSlug
              ? `ntf_upl_${safeLinkSlug}`
              : makeId('ntf');
      try {
        const notifRef = doc(db, 'users', targetUid, 'notifications', notifId);
        await setDoc(notifRef, {
          notifId,
          type: item.type,
          title: item.title.slice(0, 140),
          link: item.link.startsWith('/') ? item.link.slice(0, 300) : '/',
          read: false,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        console.warn('Notification write failed:', targetUid, err);
      }
    },
    [user]
  );

  // Real-time notifications listener + in-app toast & browser push alerts (with unordered fallback)
  useEffect(() => {
    if (!user) {
      setNotifications([]);
      seenNotifIdsRef.current.clear();
      notifInitializedRef.current = false;
      return;
    }
    notifInitializedRef.current = false;
    seenNotifIdsRef.current.clear();

    const handleSnap = (docs: { id: string; data: () => unknown }[]) => {
      const items: NotificationItem[] = docs
        .map((d) => {
          const x = d.data() as Record<string, unknown>;
          return {
            notifId: String(x.notifId || d.id),
            type: String(x.type || 'system') as NotificationItem['type'],
            title: String(x.title || ''),
            link: String(x.link || '/'),
            read: Boolean(x.read),
            createdAtMs: tsToMs(x.createdAt),
          };
        })
        .sort((a, b) => b.createdAtMs - a.createdAtMs)
        .slice(0, 50);
      setNotifications(items);

      if (!notifInitializedRef.current) {
        items.forEach((n) => seenNotifIdsRef.current.add(n.notifId));
        notifInitializedRef.current = true;
        return;
      }

      const freshUnread = items.filter((n) => !n.read && !seenNotifIdsRef.current.has(n.notifId));
      items.forEach((n) => seenNotifIdsRef.current.add(n.notifId));

      if (freshUnread.length > 0) {
        const latest = freshUnread[0];
        // Live in-app toast alert so connected subscribers see uploads/subs instantly
        notify(latest.title, 'info');

        if (
          typeof window !== 'undefined' &&
          'Notification' in window &&
          Notification.permission === 'granted' &&
          browserNotifEnabled
        ) {
          try {
            const notif = new Notification('TWING BOX', {
              body: latest.title,
              icon: '/icon.svg',
              tag: latest.notifId,
            });
            notif.onclick = () => {
              window.focus();
              window.dispatchEvent(new CustomEvent('twingbox:navigate', { detail: latest.link || '/' }));
              notif.close();
            };
          } catch {
            // ignore unsupported Notification constructor on certain mobile webviews
          }
        }
      }
    };

    let unsubFallback: (() => void) | null = null;
    const q = query(collection(db, 'users', user.uid, 'notifications'), orderBy('createdAt', 'desc'), limit(50));
    const unsub = onSnapshot(
      q,
      (snap) => handleSnap(snap.docs),
      () => {
        if (unsubFallback) return;
        unsubFallback = onSnapshot(
          query(collection(db, 'users', user.uid, 'notifications'), limit(50)),
          (snap2) => handleSnap(snap2.docs),
          (err) => console.warn('Notifications listener error:', err)
        );
      }
    );
    return () => {
      unsub();
      if (unsubFallback) unsubFallback();
    };
  }, [user, browserNotifEnabled, notify]);

  const unreadNotifications = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const markNotificationRead = useCallback(
    async (notifId: string) => {
      if (!user || !notifId) return;
      setNotifications((prev) => prev.map((n) => (n.notifId === notifId ? { ...n, read: true } : n)));
      await updateDoc(doc(db, 'users', user.uid, 'notifications', notifId), { read: true }).catch(() => {});
    },
    [user]
  );

  const deleteNotification = useCallback(
    async (notifId: string) => {
      if (!user || !notifId) return;
      setNotifications((prev) => prev.filter((n) => n.notifId !== notifId));
      await deleteDoc(doc(db, 'users', user.uid, 'notifications', notifId)).catch(() => {});
    },
    [user]
  );

  const markAllNotificationsRead = useCallback(async () => {
    if (!user || unreadNotifications === 0) return;
    const unread = notifications.filter((n) => !n.read).slice(0, 40);
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    const batch = writeBatch(db);
    unread.forEach((n) => {
      batch.update(doc(db, 'users', user.uid, 'notifications', n.notifId), { read: true });
    });
    await batch.commit().catch(() => {});
  }, [notifications, unreadNotifications, user]);

  // Auth listener + profile/channel hydration
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      const seq = ++authSeqRef.current;
      setUser(fbUser);
      if (!fbUser) {
        lastDirSyncKeyRef.current = '';
        setProfile(null);
        setMyChannel(null);
        setIsFirebaseAdmin(false);
        setPhoneVerified(false);
        setMaskedPhone(null);
        setSavedVideos([]);
        setWatchHistory([]);
        setSubscriptions([]);
        setNotifications([]);
        setAuthReady(true);
        void refreshPlaylists();
        return;
      }

      const emailAdmin =
        fbUser.emailVerified && (fbUser.email || '').toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL;
      let allowAdmin = emailAdmin;
      if (!allowAdmin && fbUser.emailVerified) {
        try {
          const adminSnap = await getDoc(doc(db, 'admins', fbUser.uid));
          if (authSeqRef.current !== seq) return;
          if (adminSnap.exists()) allowAdmin = true;
        } catch {
          // ignore
        }
      }
      if (authSeqRef.current !== seq) return;
      setIsFirebaseAdmin(allowAdmin);
      if (emailAdmin) {
        setSuperAdminUids((prev) => (prev.includes(fbUser.uid) ? prev : [...prev, fbUser.uid]));
      }

      // Fetch server-verified mobile number status
      fbUser
        .getIdToken()
        .then((tok) =>
          fetch('/api/auth/phone-status', { headers: { Authorization: `Bearer ${tok}` } })
        )
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { phoneVerified?: boolean; maskedPhone?: string | null } | null) => {
          if (authSeqRef.current !== seq) return;
          setPhoneVerified(Boolean(d?.phoneVerified));
          setMaskedPhone(d?.maskedPhone || null);
        })
        .catch(() => {
          if (authSeqRef.current !== seq) return;
          setPhoneVerified(false);
          setMaskedPhone(null);
        });

      try {
        if (pendingRegistrationRef.current) {
          // registerWithEmail will create users/{uid} and channels/{uid} with exact channel name
          return;
        }
        const userRef = doc(db, 'users', fbUser.uid);
        const userSnap = await getDoc(userRef);
        if (authSeqRef.current !== seq) return;
        const displayName = (fbUser.displayName || fbUser.email?.split('@')[0] || 'Viewer').slice(0, 80);
        const photoURL = (fbUser.photoURL || '').slice(0, 500);
        const isGoogleProvider = fbUser.providerData.some((p) => p.providerId === 'google.com');

        if (!userSnap.exists()) {
          await setDoc(userRef, {
            uid: fbUser.uid,
            displayName,
            photoURL,
            role: 'user',
            language: lang,
            theme,
            historyPaused: false,
            suspended: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }).catch(() => {});
          if (authSeqRef.current !== seq) return;
          setProfile({
            uid: fbUser.uid,
            displayName,
            photoURL,
            role: allowAdmin ? 'admin' : 'user',
            language: lang,
            theme,
            historyPaused: false,
            suspended: false,
          });
        } else {
          const d = userSnap.data() as Record<string, unknown>;
          setProfile({
            uid: fbUser.uid,
            displayName: String(d.displayName || displayName),
            photoURL: d.photoURL ? String(d.photoURL) : photoURL,
            role: allowAdmin || d.role === 'admin' ? 'admin' : 'user',
            language: d.language === 'bn' ? 'bn' : 'en',
            theme: d.theme === 'dark' ? 'dark' : 'light',
            historyPaused: Boolean(d.historyPaused),
            suspended: Boolean(d.suspended),
          });
        }
        void fetchSeenAnnouncements().then((remoteSeen) => {
          if (authSeqRef.current !== seq || remoteSeen.length === 0) return;
          setSeenAnnouncementIds((prev) => {
            const merged = Array.from(new Set([...prev, ...remoteSeen])).slice(-200);
            try {
              localStorage.setItem('cs_seen_announcements', JSON.stringify(merged));
            } catch {
              // ignore
            }
            return merged;
          });
        });

        const chRef = doc(db, 'channels', fbUser.uid);
        const chSnap = await getDoc(chRef);
        if (authSeqRef.current !== seq) return;
        let resolvedMyChannel: Channel | null = null;
        if (!chSnap.exists()) {
          if (isGoogleProvider) {
            // Regular Google sign-ins stay viewers until they verify mobile & create a channel
            setMyChannel(null);
          } else {
            const handle = sanitizeHandle(`${displayName}-${fbUser.uid.slice(0, 4)}`);
            await setDoc(chRef, {
              uid: fbUser.uid,
              name: displayName,
              handle,
              description: '',
              avatarUrl: photoURL,
              bannerUrl: '',
              subscribersCount: 0,
              videosCount: 0,
              verified: false,
              suspended: false,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            }).catch(() => {});
            if (authSeqRef.current !== seq) return;
            resolvedMyChannel = {
              uid: fbUser.uid,
              name: displayName,
              handle,
              description: '',
              avatarUrl: photoURL,
              bannerUrl: '',
              subscribersCount: 0,
              videosCount: 0,
              verified: false,
              suspended: false,
            };
            setMyChannel(resolvedMyChannel);
          }
        } else {
          resolvedMyChannel = mapChannelDoc(chSnap.id, chSnap.data() as Record<string, unknown>);
          setMyChannel(resolvedMyChannel);
        }

        // Non-blocking sync to server directory so Super Admin always sees live users & channels
        void syncCurrentUserToDirectory({
          displayName: userSnap.exists()
            ? String((userSnap.data() as Record<string, unknown>).displayName || displayName)
            : displayName,
          photoURL: userSnap.exists()
            ? String((userSnap.data() as Record<string, unknown>).photoURL || photoURL)
            : photoURL,
          language: lang,
          theme,
          ...(resolvedMyChannel
            ? {
                createChannel: true,
                channelName: resolvedMyChannel.name,
                channelHandle: resolvedMyChannel.handle,
                channelDescription: resolvedMyChannel.description || '',
                channelAvatarUrl: resolvedMyChannel.avatarUrl || photoURL,
                channelBannerUrl: resolvedMyChannel.bannerUrl || '',
                subscribersCount: resolvedMyChannel.subscribersCount || 0,
                videosCount: resolvedMyChannel.videosCount || 0,
              }
            : { createChannel: false }),
        });

        const [savedSnap, histSnap] = await Promise.all([
          getDocs(query(collection(db, 'users', fbUser.uid, 'savedVideos'), limit(100))).catch(() => null),
          getDocs(query(collection(db, 'users', fbUser.uid, 'watchHistory'), limit(60))).catch(() => null),
        ]);
        if (authSeqRef.current !== seq) return;

        if (savedSnap) {
          setSavedVideos(
            savedSnap.docs
              .map((d) => {
                const x = d.data() as Record<string, unknown>;
                return {
                  videoId: String(x.videoId || d.id),
                  ownerUid: String(x.ownerUid || ''),
                  title: String(x.title || ''),
                  thumbnailUrl: String(x.thumbnailUrl || ''),
                  channelName: String(x.channelName || ''),
                  durationSec: Number(x.durationSec || 0),
                  allowDownload: Boolean(x.allowDownload),
                  videoUrl: String(x.videoUrl || ''),
                  savedAtMs: tsToMs(x.savedAt),
                };
              })
              .sort((a, b) => b.savedAtMs - a.savedAtMs)
          );
        }

        if (histSnap) {
          setWatchHistory(
            histSnap.docs
              .map((d) => {
                const x = d.data() as Record<string, unknown>;
                return {
                  videoId: String(x.videoId || d.id),
                  ownerUid: String(x.ownerUid || ''),
                  title: String(x.title || ''),
                  thumbnailUrl: String(x.thumbnailUrl || ''),
                  channelName: String(x.channelName || ''),
                  durationSec: Number(x.durationSec || 0),
                  progressSec: Number(x.progressSec || 0),
                  watchedAtMs: tsToMs(x.watchedAt),
                };
              })
              .sort((a, b) => b.watchedAtMs - a.watchedAtMs)
          );
        }

        void refreshPlaylists();
      } catch (err) {
        console.error('Auth hydration error:', err);
      } finally {
        if (authSeqRef.current === seq) {
          setAuthReady(true);
        }
      }
    });
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-create channel the moment a user completes full verification (email + mobile OTP) or is an admin
  useEffect(() => {
    if (!authReady || !user || myChannel) return;
    const fullyVerified = Boolean(isFirebaseAdmin || (user.emailVerified && phoneVerified));
    if (!fullyVerified) return;
    if (autoChannelCreatedRef.current.has(user.uid)) return;
    autoChannelCreatedRef.current.add(user.uid);

    const chName = (profile?.displayName || user.displayName || user.email?.split('@')[0] || 'Creator').slice(0, 80);
    const chHandle = sanitizeHandle(`${chName}-${user.uid.slice(0, 4)}`);
    const avatarUrl = (profile?.photoURL || user.photoURL || '').slice(0, 500);

    const createAutoChannel = async () => {
      const chRef = doc(db, 'channels', user.uid);
      const existingSnap = await getDoc(chRef).catch(() => null);
      if (existingSnap && existingSnap.exists()) {
        setMyChannel(mapChannelDoc(existingSnap.id, existingSnap.data() as Record<string, unknown>));
        return;
      }
      await setDoc(chRef, {
        uid: user.uid,
        name: chName,
        handle: chHandle,
        description: '',
        avatarUrl,
        bannerUrl: '',
        subscribersCount: 0,
        videosCount: 0,
        verified: false,
        suspended: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
      setMyChannel({
        uid: user.uid,
        name: chName,
        handle: chHandle,
        description: '',
        avatarUrl,
        bannerUrl: '',
        subscribersCount: 0,
        videosCount: 0,
        verified: false,
        suspended: false,
      });
      void syncCurrentUserToDirectory({
        displayName: chName,
        photoURL: avatarUrl,
        language: lang,
        theme,
        createChannel: true,
        channelName: chName,
        channelHandle: chHandle,
        channelAvatarUrl: avatarUrl,
      });
    };

    void createAutoChannel();
  }, [authReady, isFirebaseAdmin, lang, myChannel, phoneVerified, profile?.displayName, profile?.photoURL, theme, user]);

  // Automatically push real Firestore profile/channel & verification status into server directory once per change
  const lastDirSyncKeyRef = useRef<string>('');
  useEffect(() => {
    if (!user) return;
    const syncKey = `${user.uid}|${profile?.displayName || ''}|${myChannel?.name || ''}|${myChannel?.handle || ''}|${user.emailVerified}|${phoneVerified}|${myChannel?.subscribersCount || 0}|${myChannel?.videosCount || 0}`;
    if (lastDirSyncKeyRef.current === syncKey) return;
    lastDirSyncKeyRef.current = syncKey;
    void syncCurrentUserToDirectory({
      displayName: profile?.displayName || myChannel?.name || user.displayName || undefined,
      photoURL: profile?.photoURL || user.photoURL || undefined,
      language: lang,
      theme,
      ...(myChannel
        ? {
            createChannel: true,
            channelName: myChannel.name,
            channelHandle: myChannel.handle,
            channelDescription: myChannel.description || '',
            channelAvatarUrl: myChannel.avatarUrl || '',
            channelBannerUrl: myChannel.bannerUrl || '',
            subscribersCount: myChannel.subscribersCount || 0,
            videosCount: myChannel.videosCount || 0,
          }
        : { createChannel: false }),
    });
  }, [user, profile?.displayName, profile?.photoURL, myChannel, phoneVerified, lang, theme]);

  useEffect(() => {
    void getRedirectResult(auth)
      .then((res) => {
        if (res?.user) {
          setAuthModalOpen(false);
          notify(lang === 'bn' ? 'সফলভাবে সাইন ইন হয়েছে' : 'Signed in successfully', 'success');
        }
      })
      .catch((err) => {
        const code = (err as { code?: string })?.code || '';
        const host = typeof window !== 'undefined' ? window.location.hostname : '';
        if (code === 'auth/unauthorized-domain') {
          notify(
            lang === 'bn'
              ? `এই ডোমেইন (${host}) Firebase Authorized domains-এ যোগ করা নেই।`
              : `Add "${host}" to Firebase Authorized domains to enable Google Sign-In.`,
            'error'
          );
        }
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const signInGoogle = useCallback(async () => {
    try {
      await signInWithPopup(auth, googleProvider);
      setAuthModalOpen(false);
      notify(lang === 'bn' ? 'সফলভাবে সাইন ইন হয়েছে' : 'Signed in successfully', 'success');
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      const rawMsg = err instanceof Error ? err.message : '';
      const host = typeof window !== 'undefined' ? window.location.hostname : '';

      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment' ||
        rawMsg.includes('popup-blocked')
      ) {
        const authDomain = String(auth.config?.authDomain || '').toLowerCase();
        const sameOriginAuth = Boolean(host && authDomain && host.toLowerCase() === authDomain);
        if (sameOriginAuth) {
          try {
            await signInWithRedirect(auth, googleProvider);
            return;
          } catch (redirErr) {
            const msg =
              redirErr instanceof Error ? redirErr.message : 'Could not start Google redirect sign-in.';
            notify(msg, 'error');
            throw new Error(msg);
          }
        }
        const msg =
          lang === 'bn'
            ? 'ব্রাউজার Google পপ-আপ ব্লক করেছে। Chrome-এর Settings → Site settings → Pop-ups and redirects → Allow করে আবার চেষ্টা করুন, অথবা ইমেইল/ফোন OTP দিয়ে লগইন করুন।'
            : 'Your browser blocked the Google sign-in popup. Allow pop-ups in browser settings and try again, or sign in with Email / Phone OTP.';
        notify(msg, 'error');
        throw new Error(msg);
      }

      if (code === 'auth/unauthorized-domain' || rawMsg.includes('unauthorized-domain')) {
        const msg =
          lang === 'bn'
            ? `এই ডোমেইনটি (${host}) Firebase Console → Authentication → Settings → Authorized domains-এ যোগ করা নেই। যোগ করলেই Google লগইন চালু হবে।`
            : `This domain (${host}) is not listed in Firebase Console → Authentication → Settings → Authorized domains.`;
        notify(msg, 'error');
        throw new Error(msg);
      }

      if (code === 'auth/operation-not-allowed' || rawMsg.includes('operation-not-allowed')) {
        const msg =
          lang === 'bn'
            ? 'Firebase Console-এ Google Sign-In চালু করা হয়নি।'
            : 'Google Sign-In is not enabled in Firebase Console.';
        notify(msg, 'error');
        throw new Error(msg);
      }

      if (code === 'auth/popup-closed-by-user' || rawMsg.includes('popup-closed-by-user')) {
        const msg =
          lang === 'bn'
            ? 'Google লগইন উইন্ডো বন্ধ হয়ে গেছে। আবার চেষ্টা করুন।'
            : 'Google sign-in window was closed. Please try again.';
        notify(msg, 'info');
        throw new Error(msg);
      }

      if (code === 'auth/internal-error' || rawMsg.includes('DB_TIMEOUT')) {
        try {
          await setPersistence(auth, browserLocalPersistence);
          await signInWithPopup(auth, googleProvider);
          setAuthModalOpen(false);
          notify(lang === 'bn' ? 'সফলভাবে সাইন ইন হয়েছে' : 'Signed in successfully', 'success');
          return;
        } catch {
          const msg =
            lang === 'bn'
              ? 'ব্রাউজার স্টোরেজ (IndexedDB) ধীর হওয়ায় লগইন টাইমআউট হয়েছে। অতিরিক্ত ট্যাব বন্ধ করে পেজ রিফ্রেশ করুন অথবা ব্রাউজারের ক্যাশ/সাইট ডেটা ক্লিয়ার করে আবার চেষ্টা করুন।'
              : 'Browser storage timed out (DB_TIMEOUT). Close extra tabs, refresh the page, or clear site data and try again.';
          notify(msg, 'error');
          throw new Error(msg);
        }
      }

      if (code === 'auth/network-request-failed' || rawMsg.includes('network-request-failed')) {
        const msg =
          lang === 'bn'
            ? 'নেটওয়ার্ক সমস্যার কারণে Google লগইন সম্পন্ন হয়নি। ইন্টারনেট সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।'
            : 'Network error during Google sign-in. Please check your connection and try again.';
        notify(msg, 'error');
        throw new Error(msg);
      }

      if (code === 'auth/web-storage-unsupported' || rawMsg.includes('web-storage-unsupported')) {
        const msg =
          lang === 'bn'
            ? 'ব্রাউজারের কুকি/স্টোরেজ বন্ধ রয়েছে। Chrome Settings-এ Cookies চালু করে আবার চেষ্টা করুন।'
            : 'Browser cookies or storage are disabled. Please enable cookies and try again.';
        notify(msg, 'error');
        throw new Error(msg);
      }

      const msg = rawMsg || (lang === 'bn' ? 'Google লগইন সম্পন্ন হয়নি।' : 'Google sign-in failed.');
      notify(msg, 'error');
      throw new Error(msg);
    }
  }, [lang, notify]);

  const signInWithEmail = useCallback(
    async (email: string, password: string) => {
      await signInWithEmailAndPassword(auth, email.trim(), password);
      setAuthModalOpen(false);
      notify(lang === 'bn' ? 'সফলভাবে সাইন ইন হয়েছে' : 'Signed in successfully', 'success');
    },
    [lang, notify]
  );

  const startLoginWithPassword = useCallback(async (identifier: string, password: string) => {
    const resp = await fetch('/api/auth/login/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: identifier.trim(), password }),
    });
    const data = (await resp.json().catch(() => ({}))) as {
      ok?: boolean;
      mode?: 'super_admin_otp' | 'user_otp';
      challengeId?: string;
      needsPhoneBind?: boolean;
      maskedPhone?: string;
      expiresInSec?: number;
      error?: string;
    };
    if (!resp.ok || !data.ok) {
      throw new Error(data.error || 'Could not start login verification.');
    }
    if (data.mode === 'super_admin_otp') {
      return {
        mode: 'super_admin_otp' as const,
        needsPhoneBind: false,
        maskedPhone: data.maskedPhone,
        expiresInSec: data.expiresInSec || 300,
      };
    }
    if (!data.challengeId) {
      throw new Error(data.error || 'Could not start login verification.');
    }
    return {
      mode: 'user_otp' as const,
      challengeId: data.challengeId,
      needsPhoneBind: Boolean(data.needsPhoneBind),
      maskedPhone: data.maskedPhone,
      expiresInSec: data.expiresInSec || 300,
    };
  }, []);

  const sendLoginBindOtp = useCallback(async (challengeId: string, phone: string) => {
    const resp = await fetch('/api/auth/login/bind-otp-send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ challengeId, phone: phone.trim() }),
    });
    const data = (await resp.json().catch(() => ({}))) as {
      ok?: boolean;
      maskedPhone?: string;
      expiresInSec?: number;
      error?: string;
    };
    if (!resp.ok || !data.ok) {
      throw new Error(data.error || 'Could not send OTP.');
    }
    return {
      maskedPhone: data.maskedPhone || phone,
      expiresInSec: data.expiresInSec || 300,
    };
  }, []);

  const resendLoginOtp = useCallback(async (challengeId: string) => {
    const resp = await fetch('/api/auth/login/resend', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ challengeId }),
    });
    const data = (await resp.json().catch(() => ({}))) as {
      ok?: boolean;
      maskedPhone?: string;
      expiresInSec?: number;
      error?: string;
    };
    if (!resp.ok || !data.ok) {
      throw new Error(data.error || 'Could not resend OTP.');
    }
    return {
      maskedPhone: data.maskedPhone || '',
      expiresInSec: data.expiresInSec || 300,
    };
  }, []);

  const completeLoginWithOtp = useCallback(
    async (challengeId: string, otp: string, password: string) => {
      const resp = await fetch('/api/auth/login/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ challengeId, otp: otp.trim() }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        email?: string;
        maskedPhone?: string;
        phoneVerified?: boolean;
        error?: string;
      };
      if (!resp.ok || !data.ok || !data.email) {
        throw new Error(data.error || 'Invalid OTP code.');
      }
      await signInWithEmailAndPassword(auth, data.email, password);
      setPhoneVerified(true);
      setMaskedPhone(data.maskedPhone || null);
      setAuthModalOpen(false);
      notify(lang === 'bn' ? 'সফলভাবে সাইন ইন হয়েছে' : 'Signed in successfully', 'success');
    },
    [lang, notify]
  );

  const registerWithEmail = useCallback(
    async (channelName: string, phone: string, email: string, password: string) => {
      const cleanChannelName = channelName.trim().slice(0, 80);
      const cleanPhone = phone.trim();
      const cleanEmail = email.trim().toLowerCase();

      if (cleanChannelName.length < 2) {
        throw new Error(
          lang === 'bn' ? 'কমপক্ষে ২ অক্ষরের চ্যানেলের নাম লিখুন।' : 'Channel name must be at least 2 characters.'
        );
      }
      const strength = evaluatePasswordStrength(password, {
        email: cleanEmail,
        phone: cleanPhone,
        channelName: cleanChannelName,
      });
      if (!strength.strong) {
        throw new Error(
          lang === 'bn'
            ? 'নরমাল বা সহজ পাসওয়ার্ড গ্রহণযোগ্য নয়। বড় হাতের, ছোট হাতের, সংখ্যা ও বিশেষ চিহ্নসহ শক্তিশালী পাসওয়ার্ড দিন।'
            : 'Weak passwords are not allowed. Use uppercase, lowercase, numbers, and a symbol (8+ chars).'
        );
      }

      // Pre-check uniqueness (1 mobile number & 1 email = 1 account) before creating Firebase Auth account
      const checkResp = await fetch('/api/auth/register/check-availability', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: cleanPhone, email: cleanEmail }),
      });
      const checkData = (await checkResp.json().catch(() => ({}))) as {
        ok?: boolean;
        field?: 'phone' | 'email';
        error?: string;
      };
      if (!checkResp.ok || !checkData.ok) {
        if (checkData.field === 'phone') {
          throw new Error(
            lang === 'bn'
              ? 'এই মোবাইল নাম্বার দিয়ে ইতিমধ্যেই একটি অ্যাকাউন্ট তৈরি করা আছে। একটি নাম্বার দিয়ে কেবল একটি অ্যাকাউন্ট করা যাবে।'
              : checkData.error || 'This mobile number is already linked to another account.'
          );
        }
        if (checkData.field === 'email') {
          throw new Error(
            lang === 'bn'
              ? 'এই ইমেইল দিয়ে ইতিমধ্যেই একটি অ্যাকাউন্ট তৈরি করা আছে। একটি ইমেইল দিয়ে কেবল একটি অ্যাকাউন্ট করা যাবে।'
              : checkData.error || 'This email address is already linked to another account.'
          );
        }
        throw new Error(checkData.error || 'Registration details are unavailable.');
      }

      pendingRegistrationRef.current = { channelName: cleanChannelName };
      try {
        const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        const uid = cred.user.uid;

        // Bind mobile number & check uniqueness on server before finalizing profile
        const idToken = await cred.user.getIdToken();
        const bindResp = await fetch('/api/auth/register/bind-phone', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            phone: cleanPhone,
            channelName: cleanChannelName,
            channelHandle: sanitizeHandle(cleanChannelName),
          }),
        });
        const bindData = (await bindResp.json().catch(() => ({}))) as {
          ok?: boolean;
          maskedPhone?: string;
          otpSent?: boolean;
          otpWarning?: string;
          error?: string;
        };
        if (!bindResp.ok || !bindData.ok) {
          if (bindResp.status === 409 || bindResp.status === 400) {
            await cred.user.delete().catch(() => {});
          }
          throw new Error(bindData.error || 'Could not link mobile number to account.');
        }

        await updateProfile(cred.user, { displayName: cleanChannelName }).catch(() => {});

        const handle = sanitizeHandle(cleanChannelName);
        await Promise.all([
          setDoc(doc(db, 'users', uid), {
            uid,
            displayName: cleanChannelName,
            photoURL: '',
            role: 'user',
            language: lang,
            theme,
            historyPaused: false,
            suspended: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }).catch(() => {}),
          setDoc(doc(db, 'channels', uid), {
            uid,
            name: cleanChannelName,
            handle,
            description: '',
            avatarUrl: '',
            bannerUrl: '',
            subscribersCount: 0,
            videosCount: 0,
            verified: false,
            suspended: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }).catch(() => {}),
        ]);

        setProfile({
          uid,
          displayName: cleanChannelName,
          photoURL: '',
          role: 'user',
          language: lang,
          theme,
          historyPaused: false,
          suspended: false,
        });
        setMyChannel({
          uid,
          name: cleanChannelName,
          handle,
          description: '',
          avatarUrl: '',
          bannerUrl: '',
          subscribersCount: 0,
          videosCount: 0,
          verified: false,
          suspended: false,
        });
        setPhoneVerified(false);
        setMaskedPhone(bindData.maskedPhone || null);
        void syncCurrentUserToDirectory({
          displayName: cleanChannelName,
          language: lang,
          theme,
          channelName: cleanChannelName,
          channelHandle: handle,
          channelDescription: '',
          subscribersCount: 0,
          videosCount: 0,
        });

        await sendEmailVerification(cred.user, { url: 'https://www.twingbox.com/' }).catch(() => {});
        notify(
          lang === 'bn'
            ? `"${cleanChannelName}" চ্যানেল তৈরি হয়েছে! এখন মোবাইল ওটিপি ও ইমেইল ভেরিফাই করুন।`
            : `Channel "${cleanChannelName}" created! Please verify your mobile OTP and email.`,
          'success'
        );

        return {
          maskedPhone: bindData.maskedPhone || cleanPhone,
          otpSent: Boolean(bindData.otpSent),
          otpWarning: bindData.otpWarning,
          phone: cleanPhone,
        };
      } finally {
        pendingRegistrationRef.current = null;
      }
    },
    [lang, notify, theme]
  );

  const resetPassword = useCallback(
    async (email: string) => {
      await sendPasswordResetEmail(auth, email.trim(), { url: 'https://www.twingbox.com/' });
      notify(
        lang === 'bn' ? 'পাসওয়ার্ড রিসেট লিংক ইমেইলে পাঠানো হয়েছে।' : 'Password reset email sent.',
        'success'
      );
    },
    [lang, notify]
  );

  const resendVerification = useCallback(async () => {
    if (!auth.currentUser) return;
    await sendEmailVerification(auth.currentUser, { url: 'https://www.twingbox.com/' });
    notify(
      lang === 'bn' ? 'ভেরিফিকেশন ইমেইল পাঠানো হয়েছে।' : 'Verification email sent!',
      'success'
    );
  }, [lang, notify]);

  const refreshCurrentUser = useCallback(async () => {
    if (!auth.currentUser) return;
    await auth.currentUser.reload();
    setUser(auth.currentUser);
    if (auth.currentUser.emailVerified) {
      void syncCurrentUserToDirectory({
        displayName: profile?.displayName || auth.currentUser.displayName || undefined,
        channelName: myChannel?.name,
        channelHandle: myChannel?.handle,
        subscribersCount: myChannel?.subscribersCount,
        videosCount: myChannel?.videosCount,
      });
      notify(lang === 'bn' ? 'ইমেইল ভেরিফায়েড!' : 'Email verified!', 'success');
    } else {
      notify(lang === 'bn' ? 'এখনো ভেরিফাই হয়নি।' : 'Email is not verified yet.', 'info');
    }
  }, [lang, myChannel?.handle, myChannel?.name, myChannel?.subscribersCount, myChannel?.videosCount, notify, profile?.displayName]);

  const refreshPhoneStatus = useCallback(async () => {
    if (!auth.currentUser) {
      setPhoneVerified(false);
      setMaskedPhone(null);
      return;
    }
    const tok = await auth.currentUser.getIdToken();
    const r = await fetch('/api/auth/phone-status', { headers: { Authorization: `Bearer ${tok}` } });
    if (r.ok) {
      const d = (await r.json()) as { phoneVerified?: boolean; maskedPhone?: string | null };
      setPhoneVerified(Boolean(d.phoneVerified));
      setMaskedPhone(d.maskedPhone || null);
    }
  }, []);

  const sendOtp = useCallback(
    async (phone: string, purpose: 'verify' | 'super_admin_login') => {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (purpose === 'verify') {
        if (!auth.currentUser) throw new Error(tr('signInRequired'));
        headers.Authorization = `Bearer ${await auth.currentUser.getIdToken()}`;
      }
      const resp = await fetch('/api/auth/otp/send', {
        method: 'POST',
        headers,
        body: JSON.stringify({ phone, purpose }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        maskedPhone?: string;
        expiresInSec?: number;
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Failed to send OTP.');
      }
      return {
        maskedPhone: data.maskedPhone || phone,
        expiresInSec: data.expiresInSec || 300,
      };
    },
    [tr]
  );

  const verifyOtp = useCallback(
    async (phone: string, otp: string, purpose: 'verify' | 'super_admin_login') => {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (purpose === 'verify') {
        if (!auth.currentUser) throw new Error(tr('signInRequired'));
        headers.Authorization = `Bearer ${await auth.currentUser.getIdToken()}`;
      }
      const resp = await fetch('/api/auth/otp/verify', {
        method: 'POST',
        headers,
        body: JSON.stringify({ phone, otp, purpose }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        role?: string;
        token?: string;
        maskedPhone?: string;
        expiresAt?: number;
        phoneVerified?: boolean;
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Invalid OTP code.');
      }

      if (purpose === 'super_admin_login' && data.token && data.expiresAt) {
        setSuperAdminSession({
          token: data.token,
          maskedPhone: data.maskedPhone || phone,
          expiresAt: data.expiresAt,
        });
        setSuperAdminRedirectPending(true);
        setAuthModalOpen(false);
        notify(
          lang === 'bn' ? 'সুপার অ্যাডমিন হিসেবে প্রবেশ সম্পন্ন!' : 'Signed in as Super Admin!',
          'success'
        );
        return { role: 'super_admin', maskedPhone: data.maskedPhone || phone };
      }

      setPhoneVerified(true);
      setMaskedPhone(data.maskedPhone || null);
      void syncCurrentUserToDirectory({
        displayName: profile?.displayName || auth.currentUser?.displayName || undefined,
        channelName: myChannel?.name,
        channelHandle: myChannel?.handle,
        subscribersCount: myChannel?.subscribersCount,
        videosCount: myChannel?.videosCount,
      });
      notify(
        lang === 'bn' ? 'মোবাইল নাম্বার ভেরিফাই সম্পন্ন!' : 'Mobile number verified!',
        'success'
      );
      return { maskedPhone: data.maskedPhone || phone };
    },
    [lang, myChannel?.handle, myChannel?.name, myChannel?.subscribersCount, myChannel?.videosCount, notify, profile?.displayName, tr]
  );

  const updateSuperAdminSession = useCallback((nextSession: SuperAdminSession) => {
    setSuperAdminSession(nextSession);
  }, []);

  const signOutSuperAdmin = useCallback(async () => {
    const token = superAdminSession?.token;
    setSuperAdminSession(null);
    if (token) {
      await fetch('/api/admin/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
    notify(lang === 'bn' ? 'অ্যাডমিন সেশন শেষ হয়েছে' : 'Admin session ended', 'info');
  }, [lang, notify, superAdminSession?.token]);

  const signOutUser = useCallback(async () => {
    const adminToken = superAdminSession?.token || '';
    // Synchronously invalidate any in-flight auth hydration & clear UI immediately
    authSeqRef.current += 1;
    lastDirSyncKeyRef.current = '';
    pendingRegistrationRef.current = null;
    setUser(null);
    setProfile(null);
    setMyChannel(null);
    setIsFirebaseAdmin(false);
    setPhoneVerified(false);
    setMaskedPhone(null);
    setSavedVideos([]);
    setWatchHistory([]);
    setSubscriptions([]);
    setNotifications([]);
    setAuthModalOpen(false);
    setSuperAdminSession(null);

    if (adminToken) {
      void fetch('/api/admin/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      }).catch(() => {});
    }
    await signOut(auth).catch(() => {});
    void refreshPlaylists();
    notify(lang === 'bn' ? 'সাইন আউট সম্পন্ন' : 'Signed out', 'info');
  }, [lang, notify, refreshPlaylists, superAdminSession?.token]);

  const toggleHistoryPaused = useCallback(async () => {
    if (!user || !profile) return;
    const next = !profile.historyPaused;
    await updateDoc(doc(db, 'users', user.uid), {
      historyPaused: next,
      updatedAt: serverTimestamp(),
    });
    setProfile((prev) => (prev ? { ...prev, historyPaused: next } : null));
    notify(
      next
        ? lang === 'bn' ? 'ওয়াচ হিস্ট্রি পজ করা হয়েছে' : 'Watch history paused'
        : lang === 'bn' ? 'ওয়াচ হিস্ট্রি চালু করা হয়েছে' : 'Watch history resumed',
      'info'
    );
  }, [lang, notify, profile, user]);

  const updateMyChannel = useCallback(
    async (patch: Partial<Pick<Channel, 'name' | 'handle' | 'description' | 'category' | 'avatarUrl' | 'bannerUrl'>>): Promise<boolean> => {
      if (!user) return false;
      const fallbackName = (profile?.displayName || user.displayName || user.email?.split('@')[0] || 'Creator').slice(0, 80);
      const resolvedCategory = patch.category !== undefined ? patch.category : myChannel?.category;
      const normalizeStrictHandle = (raw: string): string =>
        raw
          .trim()
          .replace(/^@+/, '')
          .toLowerCase()
          .replace(/[^a-z0-9_\-]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 32);

      const explicitHandle = patch.handle !== undefined;
      const nextHandle = explicitHandle
        ? normalizeStrictHandle(patch.handle || '')
        : normalizeStrictHandle(myChannel?.handle || '') || sanitizeHandle(`${fallbackName}-${user.uid.slice(0, 4)}`);

      if (!nextHandle || nextHandle.length < 2) {
        notify(
          lang === 'bn'
            ? 'ইউজারনেম কমপক্ষে ২ অক্ষরের হতে হবে (ইংরেজি অক্ষর, সংখ্যা, - বা _)।'
            : 'Username must be at least 2 characters (letters, numbers, - or _).',
          'error'
        );
        return false;
      }

      const prevHandle = myChannel?.handle ? normalizeStrictHandle(myChannel.handle) : '';
      const handleChanged = Boolean(nextHandle && nextHandle !== prevHandle);

      // Check server directory & pending channel applications for duplicate usernames
      if (!myChannel || explicitHandle) {
        try {
          const checkRes = await fetch(
            `/api/channels/handle-availability?handle=${encodeURIComponent(nextHandle)}&excludeUid=${encodeURIComponent(user.uid)}`
          );
          if (checkRes.ok) {
            const checkData = (await checkRes.json()) as { available?: boolean; reason?: string };
            if (checkData.available === false) {
              if (checkData.reason === 'reserved') {
                notify(
                  lang === 'bn'
                    ? `ইউজারনেম "@${nextHandle}" সংরক্ষিত (reserved)। অন্য একটি ইউজারনেম দিন।`
                    : `Username "@${nextHandle}" is reserved. Please choose another.`,
                  'error'
                );
              } else {
                notify(
                  lang === 'bn'
                    ? `ইউজারনেম "@${nextHandle}" ইতিমধ্যে অন্য একটি চ্যানেলে ব্যবহৃত হয়েছে। প্রতিটি চ্যানেলের ইউজারনেম আলাদা হতে হবে।`
                    : `Username "@${nextHandle}" is already taken by another channel. Please choose a unique username.`,
                  'error'
                );
              }
              return false;
            }
          }
        } catch {
          // Proceed to Firestore transaction check (server-side fallback)
        }
      }

      const next = {
        name: (patch.name ?? myChannel?.name ?? fallbackName).trim().slice(0, 80) || 'Creator',
        handle: nextHandle,
        description: (patch.description ?? myChannel?.description ?? '').trim().slice(0, 500),
        avatarUrl: (patch.avatarUrl ?? myChannel?.avatarUrl ?? '').slice(0, 500),
        bannerUrl: (patch.bannerUrl ?? myChannel?.bannerUrl ?? '').slice(0, 500),
        ...(resolvedCategory ? { category: resolvedCategory } : {}),
      };
      try {
        await runTransaction(db, async (tx) => {
          const handleRef = doc(db, 'channelHandles', next.handle);
          const channelRef = doc(db, 'channels', user.uid);
          const oldHandleRef = prevHandle && handleChanged ? doc(db, 'channelHandles', prevHandle) : null;

          // Firestore requires ALL reads (tx.get) to execute before ANY writes (tx.set/update/delete)
          const existingHandleSnap = await tx.get(handleRef);
          const existingChannelSnap = await tx.get(channelRef);
          const oldHandleSnap = oldHandleRef ? await tx.get(oldHandleRef) : null;

          if (existingHandleSnap.exists()) {
            const holderUid = String((existingHandleSnap.data() as { uid?: string }).uid || '');
            if (holderUid && holderUid !== user.uid) {
              throw new Error('HANDLE_TAKEN');
            }
          }

          if (!existingHandleSnap.exists() && (!existingChannelSnap.exists() || handleChanged || explicitHandle)) {
            tx.set(handleRef, {
              handle: next.handle,
              uid: user.uid,
              updatedAt: serverTimestamp(),
            });
          } else if (existingHandleSnap.exists() && (handleChanged || explicitHandle)) {
            tx.set(handleRef, {
              handle: next.handle,
              uid: user.uid,
              updatedAt: serverTimestamp(),
            });
          }

          if (existingChannelSnap.exists()) {
            tx.update(channelRef, {
              ...next,
              updatedAt: serverTimestamp(),
            });
          } else {
            tx.set(channelRef, {
              uid: user.uid,
              ...next,
              subscribersCount: 0,
              videosCount: 0,
              verified: false,
              suspended: false,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }

          if (oldHandleRef && oldHandleSnap?.exists() && (oldHandleSnap.data() as { uid?: string }).uid === user.uid) {
            tx.delete(oldHandleRef);
          }
        });

        if (myChannel) {
          setMyChannel((prev) => (prev ? { ...prev, ...next } : null));
        } else {
          setMyChannel({
            uid: user.uid,
            ...next,
            subscribersCount: 0,
            videosCount: 0,
            verified: false,
            suspended: false,
          });
        }

        // Update live channelProfiles cache immediately so every screen updates at 0ms
        setChannelProfiles((prev) => {
          const updated = {
            ...prev,
            [user.uid]: {
              name: next.name,
              handle: next.handle,
              avatarUrl: next.avatarUrl,
              bannerUrl: next.bannerUrl,
              description: next.description,
              category: resolvedCategory || '',
            },
          };
          try {
            localStorage.setItem(CHANNEL_PROFILES_CACHE_KEY, JSON.stringify(updated));
          } catch {
            // ignore
          }
          return updated;
        });

        // Propagate updated channel logo, name, and handle instantly in local UI state
        setVideos((prev) =>
          prev.map((v) =>
            v.ownerUid === user.uid
              ? {
                  ...v,
                  channelName: next.name,
                  channelHandle: next.handle,
                  channelAvatar: next.avatarUrl,
                }
              : v
          )
        );
        setLiveStreams((prev) =>
          prev.map((s) =>
            s.ownerUid === user.uid
              ? {
                  ...s,
                  channelName: next.name,
                  channelAvatar: next.avatarUrl,
                }
              : s
          )
        );
        setSavedVideos((prev) =>
          prev.map((s) => (s.ownerUid === user.uid ? { ...s, channelName: next.name } : s))
        );
        setWatchHistory((prev) =>
          prev.map((w) => (w.ownerUid === user.uid ? { ...w, channelName: next.name } : w))
        );
        setSubscriptions((prev) =>
          prev.map((s) =>
            s.channelUid === user.uid ? { ...s, channelName: next.name, channelAvatar: next.avatarUrl } : s
          )
        );
        if (patch.name !== undefined || patch.avatarUrl !== undefined) {
          setProfile((prev) =>
            prev
              ? {
                  ...prev,
                  displayName: patch.name !== undefined ? next.name : prev.displayName,
                  photoURL: patch.avatarUrl !== undefined ? next.avatarUrl : prev.photoURL,
                }
              : prev
          );
          updateDoc(doc(db, 'users', user.uid), {
            ...(patch.name !== undefined ? { displayName: next.name } : {}),
            ...(patch.avatarUrl !== undefined ? { photoURL: next.avatarUrl } : {}),
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }

        // Batch-propagate updated logo/name/handle to all Firestore videos, liveStreams & communityPosts owned by this creator
        if (patch.name !== undefined || patch.handle !== undefined || patch.avatarUrl !== undefined) {
          getDocs(query(collection(db, 'videos'), where('ownerUid', '==', user.uid)))
            .then(async (snap) => {
              if (snap.empty) return;
              const docs = snap.docs;
              for (let i = 0; i < docs.length; i += 400) {
                const chunk = docs.slice(i, i + 400);
                const batch = writeBatch(db);
                chunk.forEach((d) => {
                  batch.update(d.ref, {
                    channelName: next.name,
                    channelHandle: next.handle,
                    channelAvatar: next.avatarUrl,
                    updatedAt: serverTimestamp(),
                  });
                });
                try {
                  await batch.commit();
                } catch (batchErr) {
                  console.warn('Channel video batch sync failed, retrying per document:', batchErr);
                  await Promise.allSettled(
                    chunk.map((d) =>
                      updateDoc(d.ref, {
                        channelName: next.name,
                        channelHandle: next.handle,
                        channelAvatar: next.avatarUrl,
                        updatedAt: serverTimestamp(),
                      })
                    )
                  );
                }
              }
            })
            .catch((err) => console.warn('Could not sync videos with channel update:', err));

          getDocs(query(collection(db, 'liveStreams'), where('ownerUid', '==', user.uid)))
            .then((snap) => {
              if (snap.empty) return;
              void Promise.allSettled(
                snap.docs.map((d) =>
                  updateDoc(d.ref, {
                    channelName: next.name,
                    channelAvatar: next.avatarUrl,
                    updatedAt: serverTimestamp(),
                  })
                )
              );
            })
            .catch(() => {});

          getDocs(query(collection(db, 'communityPosts'), where('ownerUid', '==', user.uid)))
            .then((snap) => {
              if (snap.empty) return;
              void Promise.allSettled(
                snap.docs.map((d) =>
                  updateDoc(d.ref, {
                    channelName: next.name,
                    channelAvatar: next.avatarUrl,
                  })
                )
              );
            })
            .catch(() => {});
        }

        void syncCurrentUserToDirectory({
          displayName: patch.name !== undefined ? next.name : (profile?.displayName || next.name),
          photoURL: patch.avatarUrl !== undefined ? next.avatarUrl : (profile?.photoURL || next.avatarUrl),
          createChannel: true,
          channelName: next.name,
          channelHandle: next.handle,
          channelDescription: next.description,
          channelCategory: resolvedCategory || '',
          channelAvatarUrl: next.avatarUrl,
          channelBannerUrl: next.bannerUrl,
          subscribersCount: myChannel?.subscribersCount || 0,
          videosCount: myChannel?.videosCount || 0,
        });
        notify(tr('savedSuccess'), 'success');
        return true;
      } catch (err) {
        if (err instanceof Error && err.message === 'HANDLE_TAKEN') {
          notify(
            lang === 'bn'
              ? `ইউজারনেম "@${nextHandle}" ইতিমধ্যে অন্য একটি চ্যানেলে ব্যবহৃত হয়েছে। অন্য একটি ইউজারনেম দিন।`
              : `Username "@${nextHandle}" is already taken by another channel. Please choose another.`,
            'error'
          );
          return false;
        }
        handleFirestoreError(err, myChannel ? OperationType.UPDATE : OperationType.CREATE, `channels/${user.uid}`);
        return false;
      }
    },
    [lang, myChannel, notify, profile, tr, user]
  );

  const updateSettings = useCallback(
    async (patch: Partial<SiteSettingsItem>) => {
      const next: SiteSettingsItem = { ...settings, ...patch };
      // Always update local state immediately so OTP-only Super Admin updates reflect live
      setSettings(next);
      if (!isFirebaseAdmin) return;
      const payload: Record<string, unknown> = {
        siteName: next.siteName.slice(0, 80),
        seoTitle: next.seoTitle.slice(0, 120),
        seoDescription: next.seoDescription.slice(0, 240),
        maintenanceMode: Boolean(next.maintenanceMode),
        platformCommissionPct: Math.min(90, Math.max(0, Number(next.platformCommissionPct ?? 15))),
        updatedAt: serverTimestamp(),
      };
      if (next.logoUrl !== undefined) payload.logoUrl = String(next.logoUrl).slice(0, 500);
      if (next.faviconUrl !== undefined) payload.faviconUrl = String(next.faviconUrl).slice(0, 500);
      if (next.homepageLayout) payload.homepageLayout = next.homepageLayout;
      if (next.defaultTheme) payload.defaultTheme = next.defaultTheme;
      if (next.defaultLanguage) payload.defaultLanguage = next.defaultLanguage;
      if (next.uploadMaxMb !== undefined) payload.uploadMaxMb = Math.max(10, Math.min(4096, Number(next.uploadMaxMb)));
      const boolKeys: (keyof SiteSettingsItem)[] = [
        'registrationEnabled',
        'uploadEnabled',
        'shortsEnabled',
        'liveEnabled',
        'commentsEnabled',
        'communityEnabled',
        'adsEnabled',
        'monetizationEnabled',
        'newChannelsEnabled',
        'publicSharingEnabled',
        'youtubeEmbedsEnabled',
        'temporaryShutdown',
        'emergencyLockdown',
      ];
      for (const k of boolKeys) {
        if (next[k] !== undefined) payload[k] = Boolean(next[k]);
      }
      await setDoc(doc(db, 'settings', 'site'), payload, { merge: true }).catch(() => {});
      notify(tr('savedSuccess'), 'success');
    },
    [isFirebaseAdmin, notify, settings, tr]
  );

  const updateVideoMetadata = useCallback(
    async (
      videoId: string,
      patch: Partial<
        Pick<
          VideoRecord,
          | 'title'
          | 'description'
          | 'category'
          | 'tags'
          | 'visibility'
          | 'allowDownload'
          | 'isShort'
          | 'scheduledAt'
          | 'pinnedCommentId'
          | 'thumbnailUrl'
          | 'thumbnailFileId'
          | 'location'
          | 'madeForKids'
        >
      >,
      fallbackVideo?: VideoRecord
    ) => {
      if (!user) {
        throw new Error(lang === 'bn' ? 'এডিট করার আগে সাইন ইন করুন।' : 'Please sign in to edit videos.');
      }
      if (!user.emailVerified && !isAdmin) {
        const msg =
          lang === 'bn'
            ? 'ভিডিও এডিট করার আগে আপনার ইমেইল ভেরিফাই করুন।'
            : 'Please verify your email before editing videos.';
        notify(msg, 'info');
        throw new Error(msg);
      }
      const cur = videos.find((v) => v.videoId === videoId) || fallbackVideo;
      if (cur && cur.ownerUid !== user.uid && !isAdmin) {
        const msg =
          lang === 'bn'
            ? 'শুধুমাত্র ভিডিওর মালিক বা এডমিন এটি এডিট করতে পারবেন।'
            : 'Only the video owner or an admin can edit this video.';
        notify(msg, 'error');
        throw new Error(msg);
      }

      const cleanPatch: Record<string, unknown> = {};
      if (patch.title !== undefined) {
        const cleanTitle = String(patch.title || '').trim().slice(0, 140);
        if (!cleanTitle) {
          throw new Error(lang === 'bn' ? 'ভিডিওর টাইটেল খালি রাখা যাবে না।' : 'Video title cannot be empty.');
        }
        cleanPatch.title = cleanTitle;
      }
      if (patch.description !== undefined) {
        cleanPatch.description = String(patch.description || '').slice(0, 3000);
      }
      if (patch.category !== undefined) {
        cleanPatch.category = patch.category;
      }
      if (patch.tags !== undefined) {
        cleanPatch.tags = (Array.isArray(patch.tags) ? patch.tags : [])
          .map((t) => String(t || '').trim().slice(0, 30))
          .filter(Boolean)
          .slice(0, 10);
      }
      if (patch.visibility !== undefined) {
        cleanPatch.visibility = patch.visibility;
      }
      if (patch.allowDownload !== undefined) {
        cleanPatch.allowDownload = Boolean(patch.allowDownload);
      }
      if (patch.isShort !== undefined) {
        cleanPatch.isShort = Boolean(patch.isShort);
      }
      if (patch.scheduledAt !== undefined) {
        cleanPatch.scheduledAt = String(patch.scheduledAt || '').slice(0, 40);
      }
      if (patch.pinnedCommentId !== undefined) {
        cleanPatch.pinnedCommentId = String(patch.pinnedCommentId || '').slice(0, 128);
      }
      if (patch.thumbnailUrl !== undefined) {
        cleanPatch.thumbnailUrl = String(patch.thumbnailUrl || '').slice(0, 500);
      }
      if (patch.thumbnailFileId !== undefined) {
        cleanPatch.thumbnailFileId = String(patch.thumbnailFileId || '').slice(0, 64);
      }
      if (patch.location !== undefined) {
        cleanPatch.location = String(patch.location || '').trim().slice(0, 100);
      }
      if (patch.madeForKids !== undefined) {
        cleanPatch.madeForKids = Boolean(patch.madeForKids);
      }

      const ref = doc(db, 'videos', videoId);
      try {
        await updateDoc(ref, {
          ...cleanPatch,
          updatedAt: serverTimestamp(),
        });
      } catch (firstErr) {
        const code =
          typeof firstErr === 'object' && firstErr && 'code' in firstErr
            ? String((firstErr as { code?: unknown }).code || '')
            : '';
        if (code === 'permission-denied') {
          await user.getIdToken(true).catch(() => {});
          await updateDoc(ref, {
            ...cleanPatch,
            updatedAt: serverTimestamp(),
          });
        } else {
          throw firstErr;
        }
      }

      setVideos((prev) =>
        prev.map((v) =>
          v.videoId === videoId
            ? { ...v, ...(cleanPatch as Partial<VideoRecord>), updatedAtMs: Date.now() }
            : v
        )
      );
      if (cur) {
        void syncVideoToDirectory({
          ...cur,
          ...(cleanPatch as Partial<VideoRecord>),
          videoId,
          publishAction:
            cleanPatch.visibility && cleanPatch.visibility !== cur.visibility
              ? cleanPatch.visibility === 'public'
                ? 'published'
                : 'visibility_changed'
              : 'updated',
          createdAt: undefined,
          updatedAt: undefined,
        });
      }
      notify(tr('savedSuccess'), 'success');
    },
    [isAdmin, lang, notify, tr, user, videos]
  );

  const deleteVideoRecord = useCallback(
    async (video: VideoRecord) => {
      if (!user) return;
      if (video.ownerUid !== user.uid && !isAdmin) {
        notify('Only the video owner or an admin can delete this video.', 'error');
        return;
      }
      try {
        await deleteDoc(doc(db, 'videos', video.videoId));
        if (video.videoFileId) await deleteStoredFile('video', video.videoFileId).catch(() => {});
        if (video.thumbnailFileId) await deleteStoredFile('thumbnail', video.thumbnailFileId).catch(() => {});
        if (video.subtitleFileId) await deleteStoredFile('subtitle', video.subtitleFileId).catch(() => {});
        void removeVideoFromDirectory(video.videoId);
        if (video.ownerUid === user.uid && myChannel) {
          await updateDoc(doc(db, 'channels', user.uid), {
            videosCount: Math.max(0, (myChannel.videosCount || 1) - 1),
            updatedAt: serverTimestamp(),
          }).catch(() => {});
          setMyChannel((prev) =>
            prev ? { ...prev, videosCount: Math.max(0, prev.videosCount - 1) } : null
          );
        }
        setVideos((prev) => prev.filter((v) => v.videoId !== video.videoId));
        setSavedVideos((prev) => prev.filter((s) => s.videoId !== video.videoId));
        notify(tr('videoDeleted'), 'success');
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Failed to delete video.', 'error');
      }
    },
    [isAdmin, myChannel, notify, tr, user]
  );

  const isSaved = useCallback(
    (videoId: string) => savedVideos.some((s) => s.videoId === videoId),
    [savedVideos]
  );

  const toggleSave = useCallback(
    async (video: VideoRecord) => {
      if (!user) {
        setAuthModalOpen(true);
        return;
      }
      const ref = doc(db, 'users', user.uid, 'savedVideos', video.videoId);
      const already = savedVideos.some((s) => s.videoId === video.videoId);
      try {
        if (already) {
          await deleteDoc(ref);
          setSavedVideos((prev) => prev.filter((s) => s.videoId !== video.videoId));
          notify(lang === 'bn' ? 'সেভ তালিকা থেকে সরানো হয়েছে' : 'Removed from Saved', 'info');
        } else {
          const payload: SavedVideoItem = {
            videoId: video.videoId,
            ownerUid: video.ownerUid,
            title: video.title.slice(0, 140),
            thumbnailUrl: video.thumbnailUrl.slice(0, 500),
            channelName: video.channelName.slice(0, 80),
            durationSec: Math.max(0, Math.round(video.durationSec || 0)),
            allowDownload: Boolean(video.allowDownload),
            videoUrl: video.videoUrl.slice(0, 500),
            savedAtMs: Date.now(),
          };
          await setDoc(ref, {
            videoId: payload.videoId,
            ownerUid: payload.ownerUid,
            title: payload.title,
            thumbnailUrl: payload.thumbnailUrl,
            channelName: payload.channelName,
            durationSec: payload.durationSec,
            allowDownload: payload.allowDownload,
            videoUrl: payload.videoUrl,
            savedAt: serverTimestamp(),
          });
          setSavedVideos((prev) => [payload, ...prev.filter((s) => s.videoId !== video.videoId)]);
          trackViralEvent(video.videoId, 'save');
          notify(lang === 'bn' ? 'ভিডিও সেভ হয়েছে' : 'Saved to Library', 'success');
        }
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Unable to update saved list.', 'error');
      }
    },
    [lang, notify, savedVideos, user]
  );

  const recordWatch = useCallback(
    async (video: VideoRecord, progressSec = 0) => {
      if (!user || !user.emailVerified || profile?.historyPaused) return;
      const entry: WatchHistoryItem = {
        videoId: video.videoId,
        ownerUid: video.ownerUid,
        title: video.title.slice(0, 140),
        thumbnailUrl: video.thumbnailUrl.slice(0, 500),
        channelName: video.channelName.slice(0, 80),
        durationSec: Math.max(0, Math.round(video.durationSec || 0)),
        progressSec: Math.max(0, Math.round(progressSec)),
        watchedAtMs: Date.now(),
      };
      try {
        await setDoc(doc(db, 'users', user.uid, 'watchHistory', video.videoId), {
          videoId: entry.videoId,
          ownerUid: entry.ownerUid,
          title: entry.title,
          thumbnailUrl: entry.thumbnailUrl,
          channelName: entry.channelName,
          durationSec: entry.durationSec,
          progressSec: entry.progressSec,
          watchedAt: serverTimestamp(),
        });
        setWatchHistory((prev) => [entry, ...prev.filter((h) => h.videoId !== video.videoId)].slice(0, 60));
      } catch {
        // non-blocking
      }
    },
    [profile?.historyPaused, user]
  );

  const clearWatchHistory = useCallback(async () => {
    if (!user) return;
    try {
      const batch = writeBatch(db);
      for (const h of watchHistory.slice(0, 50)) {
        batch.delete(doc(db, 'users', user.uid, 'watchHistory', h.videoId));
      }
      await batch.commit();
      setWatchHistory([]);
      notify(lang === 'bn' ? 'ইতিহাস মুছে ফেলা হয়েছে' : 'Watch history cleared', 'success');
    } catch {
      notify('Unable to clear history.', 'error');
    }
  }, [lang, notify, user, watchHistory]);

  const isSubscribed = useCallback(
    (channelUid: string) => subscriptions.some((s) => s.channelUid === channelUid),
    [subscriptions]
  );

  const toggleSubscribe = useCallback(
    async (channel: { uid: string; name: string; avatarUrl?: string }): Promise<{ subscribed: boolean; subscribersCount: number } | null> => {
      if (!user) {
        setAuthModalOpen(true);
        return null;
      }
      if (channel.uid === user.uid) {
        notify(lang === 'bn' ? 'নিজের চ্যানেল সাবস্ক্রাইব করা যাবে না' : 'You cannot subscribe to your own channel', 'info');
        return null;
      }
      if (!user.emailVerified) {
        notify(tr('verifyEmailBanner'), 'info');
        return null;
      }
      // Strict per-channel in-flight lock so double-taps never race or flicker
      if (subBusyRef.current.has(channel.uid)) return null;
      subBusyRef.current.add(channel.uid);

      const rawAvatar = (channel.avatarUrl || '').trim().slice(0, 500);
      const safeAvatar = /^(?:\/api\/media\/|https?:\/\/|\/src\/assets\/)/.test(rawAvatar) ? rawAvatar : '';
      const safeName = (channel.name || 'Creator').trim().slice(0, 80) || 'Creator';

      const currentlySubscribed = subscriptions.some((s) => s.channelUid === channel.uid);
      const nextSubscribed = !currentlySubscribed;
      const prevSubscriptions = subscriptions;

      // Instant optimistic UI update (protected by subBusyRef while DB commits)
      if (nextSubscribed) {
        const entry: SubscriptionEntry = {
          channelUid: channel.uid,
          channelName: safeName,
          channelAvatar: safeAvatar || undefined,
          notifyMode: 'all',
          subscribedAtMs: Date.now(),
        };
        setSubscriptions((prev) => [entry, ...prev.filter((s) => s.channelUid !== channel.uid)]);
      } else {
        setSubscriptions((prev) => prev.filter((s) => s.channelUid !== channel.uid));
      }

      const subDocRef = doc(db, 'channels', channel.uid, 'subscribers', user.uid);
      const userSubRef = doc(db, 'users', user.uid, 'subscriptions', channel.uid);
      const chRef = doc(db, 'channels', channel.uid);

      const commitSubTx = async (includeChannelCount: boolean) => {
        return runTransaction(db, async (tx) => {
          const reads = includeChannelCount
            ? Promise.all([tx.get(userSubRef), tx.get(subDocRef), tx.get(chRef)])
            : Promise.all([tx.get(userSubRef), tx.get(subDocRef), Promise.resolve(null)]);
          const [userSubSnap, subDocSnap, chSnap] = await reads;

          const baseCount = chSnap && chSnap.exists()
            ? Math.max(0, Math.round(Number(chSnap.data().subscribersCount || 0) || 0))
            : 0;
          const alreadySubbed = userSubSnap.exists() || subDocSnap.exists();

          if (nextSubscribed) {
            if (!userSubSnap.exists()) {
              tx.set(userSubRef, {
                channelUid: channel.uid,
                channelName: safeName,
                channelAvatar: safeAvatar,
                notifyMode: 'all',
                subscribedAt: serverTimestamp(),
              });
            }
            if (!subDocSnap.exists()) {
              tx.set(subDocRef, { subUid: user.uid, subscribedAt: serverTimestamp() });
              if (chSnap && chSnap.exists()) {
                tx.update(chRef, {
                  subscribersCount: baseCount + 1,
                  updatedAt: serverTimestamp(),
                });
              }
            }
            return {
              subscribed: true,
              subscribersCount: alreadySubbed ? baseCount : baseCount + 1,
            };
          } else {
            if (userSubSnap.exists()) tx.delete(userSubRef);
            if (subDocSnap.exists()) {
              tx.delete(subDocRef);
              if (chSnap && chSnap.exists() && baseCount > 0) {
                tx.update(chRef, {
                  subscribersCount: Math.max(0, baseCount - 1),
                  updatedAt: serverTimestamp(),
                });
              }
            }
            return {
              subscribed: false,
              subscribersCount: subDocSnap.exists() ? Math.max(0, baseCount - 1) : baseCount,
            };
          }
        });
      };

      try {
        let txResult: { subscribed: boolean; subscribersCount: number };
        try {
          txResult = await commitSubTx(true);
        } catch (firstErr) {
          const code =
            typeof firstErr === 'object' && firstErr && 'code' in firstErr
              ? String((firstErr as { code?: unknown }).code || '')
              : '';
          if (code === 'permission-denied') {
            // Unverified/private channel doc may be unreadable to viewers; retry atomically on subscriber docs
            await user.getIdToken(true).catch(() => {});
            txResult = await commitSubTx(false);
          } else {
            throw firstErr;
          }
        }

        if (txResult.subscribed) {
          void pushNotification(channel.uid, {
            type: 'subscribe',
            title: `${myChannel?.name || user.displayName || 'Someone'} subscribed to your channel`,
            link: `/channel/${user.uid}`,
          });
          notify(lang === 'bn' ? 'সাবস্ক্রাইব সম্পন্ন!' : 'Subscribed!', 'success');
        } else {
          notify(lang === 'bn' ? 'আনসাবস্ক্রাইব করা হয়েছে' : 'Unsubscribed', 'info');
        }

        // Best-effort mirror to server social store
        void toggleServerSubscription({
          channelUid: channel.uid,
          channelName: safeName,
          channelAvatar: safeAvatar,
          desiredSubscribed: txResult.subscribed,
        }).catch(() => {});

        return txResult;
      } catch (err) {
        setSubscriptions(prevSubscriptions);
        notify(
          lang === 'bn'
            ? 'সাবস্ক্রাইব আপডেট করা যায়নি, আবার চেষ্টা করুন।'
            : 'Could not update subscription. Please try again.',
          'error'
        );
        console.warn('Subscribe failed:', err);
        return null;
      } finally {
        subBusyRef.current.delete(channel.uid);
      }
    },
    [lang, myChannel?.name, notify, pushNotification, subscriptions, tr, user]
  );

  const updateSubscriptionNotifyMode = useCallback(
    async (channelUid: string, mode: NotifyMode) => {
      if (!user) return;
      setSubscriptions((prev) =>
        prev.map((s) => (s.channelUid === channelUid ? { ...s, notifyMode: mode } : s))
      );
      await updateServerSubscriptionNotifyMode(channelUid, mode);
      void updateDoc(doc(db, 'users', user.uid, 'subscriptions', channelUid), {
        notifyMode: mode,
      }).catch(() => {});
      notify(tr('savedSuccess'), 'info');
    },
    [notify, tr, user]
  );

  const createPlaylist = useCallback(
    async (
      title: string,
      description = '',
      visibility: 'public' | 'private' = 'public',
      initialVideoId?: string
    ): Promise<Playlist | null> => {
      if (!user) {
        setAuthModalOpen(true);
        return null;
      }
      if (!user.emailVerified) {
        notify(tr('verifyEmailBanner'), 'info');
        return null;
      }
      const cleanTitle = title.trim().slice(0, 100);
      if (!cleanTitle) return null;
      const playlistId = makeId('pl');
      const videoIds = initialVideoId ? [initialVideoId] : [];
      const firstThumb = initialVideoId ? videos.find((v) => v.videoId === initialVideoId)?.thumbnailUrl || '' : '';
      await setDoc(doc(db, 'playlists', playlistId), {
        playlistId,
        ownerUid: user.uid,
        title: cleanTitle,
        description: description.trim().slice(0, 500),
        visibility,
        videoIds,
        thumbnailUrl: firstThumb,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      const created: Playlist = {
        playlistId,
        ownerUid: user.uid,
        title: cleanTitle,
        description: description.trim().slice(0, 500),
        visibility,
        videoIds,
        thumbnailUrl: firstThumb,
        createdAtMs: Date.now(),
        updatedAtMs: Date.now(),
      };
      setPlaylists((prev) => [created, ...prev]);
      notify(lang === 'bn' ? 'প্লেলিস্ট তৈরি হয়েছে' : 'Playlist created', 'success');
      return created;
    },
    [lang, notify, tr, user, videos]
  );

  const updatePlaylist = useCallback(
    async (
      playlistId: string,
      patch: Partial<Pick<Playlist, 'title' | 'description' | 'visibility' | 'videoIds' | 'thumbnailUrl'>>
    ) => {
      if (!user) return;
      await updateDoc(doc(db, 'playlists', playlistId), {
        ...patch,
        updatedAt: serverTimestamp(),
      });
      setPlaylists((prev) =>
        prev.map((p) => (p.playlistId === playlistId ? { ...p, ...patch, updatedAtMs: Date.now() } : p))
      );
    },
    [user]
  );

  const deletePlaylist = useCallback(
    async (playlistId: string) => {
      if (!user) return;
      await deleteDoc(doc(db, 'playlists', playlistId));
      setPlaylists((prev) => prev.filter((p) => p.playlistId !== playlistId));
      notify(lang === 'bn' ? 'প্লেলিস্ট মুছে ফেলা হয়েছে' : 'Playlist deleted', 'info');
    },
    [lang, notify, user]
  );

  const addVideoToPlaylist = useCallback(
    async (playlistId: string, video: VideoRecord) => {
      const target = playlists.find((p) => p.playlistId === playlistId);
      if (!target || target.videoIds.includes(video.videoId)) return;
      const nextIds = [...target.videoIds, video.videoId].slice(0, 100);
      await updatePlaylist(playlistId, {
        videoIds: nextIds,
        thumbnailUrl: target.thumbnailUrl || video.thumbnailUrl,
      });
      notify(lang === 'bn' ? 'প্লেলিস্টে যোগ হয়েছে' : 'Added to playlist', 'success');
    },
    [lang, notify, playlists, updatePlaylist]
  );

  const removeVideoFromPlaylist = useCallback(
    async (playlistId: string, videoId: string) => {
      const target = playlists.find((p) => p.playlistId === playlistId);
      if (!target) return;
      const nextIds = target.videoIds.filter((id) => id !== videoId);
      await updatePlaylist(playlistId, { videoIds: nextIds });
      notify(lang === 'bn' ? 'প্লেলিস্ট থেকে সরানো হয়েছে' : 'Removed from playlist', 'info');
    },
    [lang, notify, playlists, updatePlaylist]
  );

  const submitReport = useCallback(
    async (
      targetType: ReportItem['targetType'],
      targetId: string,
      targetTitle: string,
      reason: string,
      details: string
    ) => {
      if (!user) {
        setAuthModalOpen(true);
        return;
      }
      if (!user.emailVerified) {
        notify(tr('verifyEmailBanner'), 'info');
        return;
      }
      const reportId = makeId('rpt');
      await setDoc(doc(db, 'reports', reportId), {
        reportId,
        reporterUid: user.uid,
        targetType,
        targetId: targetId.slice(0, 128),
        targetTitle: targetTitle.slice(0, 200),
        reason: reason.slice(0, 100),
        details: details.slice(0, 500),
        status: 'open',
        createdAt: serverTimestamp(),
      });
      notify(lang === 'bn' ? 'রিপোর্ট জমা হয়েছে। ধন্যবাদ!' : 'Report submitted for review.', 'success');
    },
    [lang, notify, tr, user]
  );

  // Overlay live channel logo, name & handle onto every video and live stream everywhere
  const enrichedVideos = useMemo(
    () =>
      videos.map((v) => {
        const meta = resolveChannelMeta(v.ownerUid, {
          name: v.channelName,
          handle: v.channelHandle,
          avatarUrl: v.channelAvatar,
        });
        if (
          meta.name === v.channelName &&
          meta.handle === (v.channelHandle || '') &&
          meta.avatarUrl === (v.channelAvatar || '')
        ) {
          return v;
        }
        return {
          ...v,
          channelName: meta.name,
          channelHandle: meta.handle || undefined,
          channelAvatar: meta.avatarUrl || undefined,
        };
      }),
    [resolveChannelMeta, videos]
  );

  const enrichedLiveStreams = useMemo(
    () =>
      liveStreams.map((s) => {
        const meta = resolveChannelMeta(s.ownerUid, {
          name: s.channelName,
          avatarUrl: s.channelAvatar,
        });
        if (meta.name === s.channelName && meta.avatarUrl === (s.channelAvatar || '')) {
          return s;
        }
        return {
          ...s,
          channelName: meta.name,
          channelAvatar: meta.avatarUrl || undefined,
        };
      }),
    [liveStreams, resolveChannelMeta]
  );

  // One-shot background self-heal: permanently fix older Firestore video docs whose logo/name/handle lag behind myChannel
  const healedChannelSigRef = useRef<string>('');
  useEffect(() => {
    if (!user || !user.emailVerified || !myChannel || videos.length === 0) return;
    const sig = `${user.uid}|${myChannel.name}|${myChannel.handle}|${myChannel.avatarUrl || ''}`;
    if (healedChannelSigRef.current === sig) return;
    const stale = videos.filter(
      (v) =>
        v.ownerUid === user.uid &&
        (v.channelName !== myChannel.name ||
          (v.channelHandle || '') !== (myChannel.handle || '') ||
          (v.channelAvatar || '') !== (myChannel.avatarUrl || ''))
    );
    if (stale.length === 0) return;
    healedChannelSigRef.current = sig;
    void Promise.allSettled(
      stale.map((v) =>
        updateDoc(doc(db, 'videos', v.videoId), {
          channelName: myChannel.name,
          channelHandle: myChannel.handle,
          channelAvatar: myChannel.avatarUrl || '',
          updatedAt: serverTimestamp(),
        })
      )
    );
  }, [myChannel, user, videos]);

  return (
    <AppContext.Provider
      value={{
        lang,
        setLang,
        theme,
        setTheme,
        tr,
        authReady,
        user,
        profile,
        myChannel,
        isAdmin,
        isFirebaseAdmin,
        superAdminSession,
        superAdminRedirectPending,
        consumeSuperAdminRedirect,
        phoneVerified,
        maskedPhone,
        refreshPhoneStatus,
        sendOtp,
        verifyOtp,
        updateSuperAdminSession,
        signOutSuperAdmin,
        authModalOpen,
        openAuthModal,
        closeAuthModal,
        signInGoogle,
        signInWithEmail,
        startLoginWithPassword,
        sendLoginBindOtp,
        resendLoginOtp,
        completeLoginWithOtp,
        registerWithEmail,
        resetPassword,
        resendVerification,
        refreshCurrentUser,
        signOutUser,
        toggleHistoryPaused,
        updateMyChannel,
        settings,
        updateSettings,
        videos: settings.youtubeEmbedsEnabled === true
          ? enrichedVideos
          : enrichedVideos.filter((v) => !isYouTubeEmbedVideo(v)),
        allVideos: enrichedVideos,
        videosLoading,
        refreshVideos,
        patchVideoCounts,
        deleteVideoRecord,
        updateVideoMetadata,
        savedVideos,
        isSaved,
        toggleSave,
        watchHistory,
        recordWatch,
        clearWatchHistory,
        subscriptions,
        isSubscribed,
        toggleSubscribe,
        updateSubscriptionNotifyMode,
        verifiedChannelUids,
        isChannelVerified,
        resolveChannelMeta,
        superAdminUids,
        seenAnnouncementIds,
        markAnnouncementSeen,
        viralStats,
        refreshViralStats,
        getViralScore,
        notifications,
        unreadNotifications,
        markNotificationRead,
        markAllNotificationsRead,
        deleteNotification,
        getVideoReaction,
        ensureVideoReactionLoaded,
        setLocalVideoReaction,
        browserNotifPermission,
        browserNotifEnabled,
        requestBrowserNotifications,
        pushNotification,
        miniPlayer,
        openMiniPlayer,
        closeMiniPlayer,
        activeWatchRef,
        playlists,
        refreshPlaylists,
        createPlaylist,
        updatePlaylist,
        deletePlaylist,
        addVideoToPlaylist,
        removeVideoFromPlaylist,
        liveStreams: enrichedLiveStreams,
        refreshLiveStreams,
        submitReport,
        notify,
      }}
    >
      {children}
      {toasts.length > 0 && (
        <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-[90] flex flex-col items-center gap-2 pointer-events-none px-4">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`rounded-xl px-4 py-2.5 text-sm font-medium shadow-lg animate-cs-fade ${
                toast.tone === 'error'
                  ? 'bg-rose-600 text-white'
                  : toast.tone === 'success'
                    ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900'
                    : 'bg-neutral-800 text-white'
              }`}
            >
              {toast.text}
            </div>
          ))}
        </div>
      )}
    </AppContext.Provider>
  );
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
