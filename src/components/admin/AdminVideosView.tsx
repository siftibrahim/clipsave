import React, { useEffect, useMemo, useState } from 'react';
import { collection, deleteDoc, doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { ArchiveRestore, ArrowRightLeft, Database, Eye, Globe, Link2, Loader2, MapPin, Pencil, Play, Plus, Power, Search, Smartphone, Sparkles, Trash2, EyeOff } from 'lucide-react';
import { db } from '../../lib/firebase';
import { formatBytes, formatDuration } from '../../lib/format';
import { deleteStoredFile } from '../../lib/storage';
import { adminApi, exportToCsv, syncVideoToDirectory } from '../../lib/adminApi';
import {
  extractYouTubeId,
  fetchYouTubeApiStatus,
  fetchYouTubeMeta,
  getVideoYouTubeId,
  getYouTubeEmbedUrl,
  getYouTubeThumbnailUrl,
  isYouTubeEmbedVideo,
} from '../../lib/youtube';
import { STARTER_YOUTUBE_EMBEDS } from '../../lib/youtubeStarterPack';
import type { Channel, ReportItem, UserProfile, VideoCategory, VideoRecord, VideoVisibility } from '../../types/media';
import {
  type AdminCommonProps,
  AdminModal,
  ConfirmDialog,
  EmptyState,
  formatDateTime,
  formatInt,
  logClientAudit,
  PaginationBar,
  SectionHeader,
  StatusText,
} from './adminUi';

const CATEGORIES: VideoCategory[] = [
  'entertainment',
  'music',
  'education',
  'tutorials',
  'gaming',
  'vlog',
  'technology',
  'sports',
  'news',
  'movies',
];

interface Props extends AdminCommonProps {
  videos: VideoRecord[];
  reports: ReportItem[];
  users?: UserProfile[];
  channels?: Channel[];
  onRefresh: () => void;
  youtubeEmbedsEnabled?: boolean;
  onToggleYoutubeEmbeds?: (next: boolean) => void;
  currentUserUid?: string;
  currentChannelName?: string;
  currentChannelHandle?: string;
  currentChannelAvatar?: string;
}

export const AdminVideosView: React.FC<Props> = ({
  lang,
  adminToken,
  isFirebaseAdmin,
  actorUid,
  actorLabel,
  actorRole,
  can,
  notify,
  videos,
  reports,
  users = [],
  channels = [],
  onRefresh,
  onAuditLogged,
  youtubeEmbedsEnabled = false,
  onToggleYoutubeEmbeds,
  currentUserUid,
  currentChannelName,
  currentChannelHandle,
  currentChannelAvatar,
}) => {
  const [search, setSearch] = useState('');
  const [visFilter, setVisFilter] = useState<'all' | 'public' | 'unlisted' | 'private' | 'removed'>('all');
  const [catFilter, setCatFilter] = useState<string>('all');
  const [page, setPage] = useState(1);
  const pageSize = 15;

  const [preview, setPreview] = useState<VideoRecord | null>(null);
  const [editing, setEditing] = useState<VideoRecord | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editCat, setEditCat] = useState<VideoCategory>('entertainment');
  const [editVis, setEditVis] = useState<VideoVisibility>('public');
  const [editNote, setEditNote] = useState('');
  const [busy, setBusy] = useState(false);

  const [permDelete, setPermDelete] = useState<VideoRecord | null>(null);
  const [originTarget, setOriginTarget] = useState<VideoRecord | null>(null);

  const [embedOpen, setEmbedOpen] = useState(false);
  const [embedUrlInput, setEmbedUrlInput] = useState('');
  const [embedId, setEmbedId] = useState('');
  const [embedTitle, setEmbedTitle] = useState('');
  const [embedDesc, setEmbedDesc] = useState('');
  const [embedChannel, setEmbedChannel] = useState('');
  const [embedThumb, setEmbedThumb] = useState('');
  const [embedCategory, setEmbedCategory] = useState<VideoCategory>('entertainment');
  const [embedVis, setEmbedVis] = useState<VideoVisibility>('public');
  const [embedIsShort, setEmbedIsShort] = useState(false);
  const [embedFetching, setEmbedFetching] = useState(false);
  const [embedSaving, setEmbedSaving] = useState(false);
  const [starterBusy, setStarterBusy] = useState(false);
  const [starterProgress, setStarterProgress] = useState<{ done: number; total: number } | null>(null);
  const [legacyBusy, setLegacyBusy] = useState(false);
  const [removeAllEmbedsOpen, setRemoveAllEmbedsOpen] = useState(false);
  const [ytApiConfigured, setYtApiConfigured] = useState<boolean | null>(null);

  const [transferOpen, setTransferOpen] = useState(false);
  const [transferIds, setTransferIds] = useState<string[]>([]);
  const [transferTargetUid, setTransferTargetUid] = useState('');
  const [transferChannelName, setTransferChannelName] = useState('');
  const [transferChannelHandle, setTransferChannelHandle] = useState('');
  const [transferChannelAvatar, setTransferChannelAvatar] = useState('');
  const [transferBusy, setTransferBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void fetchYouTubeApiStatus().then((st) => {
      if (active) setYtApiConfigured(st.configured);
    });
    return () => {
      active = false;
    };
  }, []);

  const embedVideos = useMemo(() => videos.filter((v) => isYouTubeEmbedVideo(v)), [videos]);

  const existingEmbedIds = useMemo(() => {
    const s = new Set<string>();
    for (const v of videos) {
      const id = getVideoYouTubeId(v);
      if (id) s.add(id);
    }
    return s;
  }, [videos]);

  const missingStarterEmbeds = useMemo(
    () => STARTER_YOUTUBE_EMBEDS.filter((item) => !existingEmbedIds.has(item.id)),
    [existingEmbedIds]
  );

  const bulkParsedIds = useMemo(() => {
    const tokens = embedUrlInput
      .split(/[\s,;]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    const seen = new Set<string>();
    const out: string[] = [];
    for (const tok of tokens) {
      const id = extractYouTubeId(tok);
      if (id && !seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
    return out;
  }, [embedUrlInput]);

  const canEdit = can('videos', 'edit');
  const canDelete = can('videos', 'delete');

  const reportCountMap = useMemo(() => {
    const m = new Map<string, number>();
    reports.forEach((r) => {
      if (r.targetType === 'video' && r.status === 'open') {
        m.set(r.targetId, (m.get(r.targetId) || 0) + 1);
      }
    });
    return m;
  }, [reports]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return videos.filter((v) => {
      if (v.isShort) return false;
      if (visFilter === 'removed' && !v.softDeleted) return false;
      if (visFilter !== 'all' && visFilter !== 'removed') {
        if (v.softDeleted || v.visibility !== visFilter) return false;
      }
      if (catFilter !== 'all' && v.category !== catFilter) return false;
      if (!q) return true;
      return (
        v.title.toLowerCase().includes(q) ||
        v.channelName.toLowerCase().includes(q) ||
        v.videoId.toLowerCase().includes(q)
      );
    });
  }, [videos, search, visFilter, catFilter]);

  const paged = useMemo(
    () => filtered.slice((page - 1) * pageSize, page * pageSize),
    [filtered, page]
  );

  const nativeVideos = useMemo(
    () => videos.filter((v) => !isYouTubeEmbedVideo(v) && !v.softDeleted),
    [videos]
  );

  const transferCandidates = useMemo(() => {
    const byUid = new Map<
      string,
      {
        uid: string;
        label: string;
        channelName: string;
        channelHandle: string;
        channelAvatar: string;
        hint: string;
      }
    >();
    for (const ch of channels) {
      if (!ch.uid) continue;
      byUid.set(ch.uid, {
        uid: ch.uid,
        label: `${ch.name} (@${ch.handle || 'channel'})`,
        channelName: ch.name || 'Creator',
        channelHandle: ch.handle || '',
        channelAvatar: ch.avatarUrl || '',
        hint: ch.uid,
      });
    }
    for (const u of users) {
      if (!u.uid) continue;
      const existing = byUid.get(u.uid);
      const contact = u.fullEmail || u.emailMasked || u.fullPhone || u.maskedPhone || '';
      if (existing) {
        if (contact) existing.label = `${existing.channelName} · ${contact}`;
        if (!existing.channelAvatar && u.photoURL) existing.channelAvatar = u.photoURL;
      } else {
        byUid.set(u.uid, {
          uid: u.uid,
          label: `${u.displayName || 'User'}${contact ? ` · ${contact}` : ''}`,
          channelName: u.displayName || 'Creator',
          channelHandle: '',
          channelAvatar: u.photoURL || '',
          hint: u.uid,
        });
      }
    }
    return Array.from(byUid.values());
  }, [channels, users]);

  const applyTargetCandidate = (uid: string) => {
    setTransferTargetUid(uid);
    const found = transferCandidates.find((c) => c.uid === uid);
    if (found) {
      setTransferChannelName((prev) => found.channelName || prev);
      setTransferChannelHandle(found.channelHandle || '');
      setTransferChannelAvatar(found.channelAvatar || '');
    }
  };

  const openTransferModal = (singleVideo?: VideoRecord) => {
    if (!canEdit || !isFirebaseAdmin) return;
    if (singleVideo) {
      setTransferIds([singleVideo.videoId]);
    } else {
      const ownedByCurrent = currentUserUid
        ? nativeVideos.filter((v) => v.ownerUid === currentUserUid)
        : [];
      const defaults = ownedByCurrent.length > 0 ? ownedByCurrent : nativeVideos;
      setTransferIds(defaults.map((v) => v.videoId));
    }
    if (!transferTargetUid) {
      const otherCandidate = transferCandidates.find((c) => c.uid !== currentUserUid);
      if (otherCandidate) {
        setTransferTargetUid(otherCandidate.uid);
        setTransferChannelName(otherCandidate.channelName);
        setTransferChannelHandle(otherCandidate.channelHandle);
        setTransferChannelAvatar(otherCandidate.channelAvatar);
      }
    }
    setTransferOpen(true);
  };

  const toggleTransferId = (videoId: string) => {
    setTransferIds((prev) =>
      prev.includes(videoId) ? prev.filter((id) => id !== videoId) : [...prev, videoId]
    );
  };

  const handleConfirmTransfer = async () => {
    if (!canEdit || !isFirebaseAdmin) return;
    const targetUid = transferTargetUid.trim();
    const targetName = transferChannelName.trim().slice(0, 80);
    const targetHandle = transferChannelHandle.trim().replace(/^@+/, '').slice(0, 40);
    const targetAvatar = transferChannelAvatar.trim().slice(0, 500);

    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(targetUid)) {
      notify(
        lang === 'bn'
          ? 'সঠিক টার্গেট চ্যানেল UID দিন বা তালিকা থেকে বেছে নিন।'
          : 'Please select a valid target owner or enter a valid UID.',
        'error'
      );
      return;
    }
    if (!targetName) {
      notify(
        lang === 'bn' ? 'চ্যানেলের নাম লিখুন।' : 'Please enter the target channel name.',
        'error'
      );
      return;
    }
    if (targetAvatar && !/^(\/api\/media\/|https?:\/\/|\/src\/assets\/)/.test(targetAvatar)) {
      notify(
        lang === 'bn'
          ? 'সঠিক Avatar URL দিন অথবা ঘরটি ফাঁকা রাখুন।'
          : 'Avatar URL must start with https:// or /api/media/, or leave it blank.',
        'error'
      );
      return;
    }

    const targets = videos.filter((v) => transferIds.includes(v.videoId));
    if (targets.length === 0) {
      notify(
        lang === 'bn' ? 'অন্তত একটি ভিডিও নির্বাচন করুন।' : 'Select at least one video to transfer.',
        'error'
      );
      return;
    }

    setTransferBusy(true);
    let moved = 0;
    let failed = 0;
    try {
      for (const v of targets) {
        const updatePayload: Record<string, any> = {
          ownerUid: targetUid,
          channelName: targetName,
          updatedAt: serverTimestamp(),
        };
        if (targetHandle || v.channelHandle !== undefined) {
          updatePayload.channelHandle = targetHandle;
        }
        if (targetAvatar || v.channelAvatar !== undefined) {
          updatePayload.channelAvatar = targetAvatar;
        }
        try {
          await updateDoc(doc(db, 'videos', v.videoId), updatePayload);
          moved += 1;
          try {
            await adminApi(`/api/admin/directory/videos/${encodeURIComponent(v.videoId)}`, {
              method: 'PATCH',
              token: adminToken,
              body: {
                ownerUid: targetUid,
                channelName: targetName,
                channelHandle: targetHandle,
                channelAvatar: targetAvatar,
              },
            });
          } catch {
            void syncVideoToDirectory({
              videoId: v.videoId,
              ownerUid: targetUid,
              channelName: targetName,
              channelHandle: targetHandle,
              channelAvatar: targetAvatar,
              title: v.title,
              category: v.category,
              visibility: v.visibility,
              publishAction: 'updated',
            });
          }
        } catch (err) {
          console.error('Ownership transfer failed:', v.videoId, err);
          failed += 1;
        }
      }

      if (moved > 0) {
        await logClientAudit({
          adminToken,
          isFirebaseAdmin,
          actorUid,
          actorRole,
          actorLabel,
          action: 'video.ownership_transfer',
          targetType: 'video',
          targetId: targets.length === 1 ? targets[0].videoId : `bulk_${moved}`,
          previousValue: Array.from(new Set(targets.map((v) => v.ownerUid))).join(','),
          newValue: `${targetName} (${targetUid}) · ${moved} video(s)`,
        });
      }

      if (failed === 0) {
        notify(
          lang === 'bn'
            ? `${moved}টি ভিডিও সফলভাবে "${targetName}" চ্যানেলে ট্রান্সফার করা হয়েছে।`
            : `Transferred ${moved} video(s) to "${targetName}".`,
          'success'
        );
        setTransferOpen(false);
      } else {
        notify(
          lang === 'bn'
            ? `${moved}টি ভিডিও ট্রান্সফার হয়েছে, ${failed}টি ব্যর্থ হয়েছে।`
            : `Transferred ${moved} video(s), ${failed} failed.`,
          moved > 0 ? 'info' : 'error'
        );
      }
      onRefresh();
      onAuditLogged?.();
    } finally {
      setTransferBusy(false);
    }
  };

  const openEdit = (v: VideoRecord) => {
    setEditing(v);
    setEditTitle(v.title);
    setEditDesc(v.description || '');
    setEditCat(v.category);
    setEditVis(v.visibility);
    setEditNote(v.moderationNote || '');
  };

  const handleSaveEdit = async () => {
    if (!editing || !canEdit) return;
    setBusy(true);
    try {
      await adminApi(`/api/admin/directory/videos/${encodeURIComponent(editing.videoId)}`, {
        method: 'PATCH',
        token: adminToken,
        body: {
          title: editTitle.trim().slice(0, 140) || editing.title,
          description: editDesc.trim().slice(0, 2000),
          category: editCat,
          visibility: editVis,
          moderationNote: editNote.trim().slice(0, 300),
        },
      });
      if (isFirebaseAdmin) {
        await updateDoc(doc(db, 'videos', editing.videoId), {
          title: editTitle.trim().slice(0, 140) || editing.title,
          description: editDesc.trim().slice(0, 2000),
          category: editCat,
          visibility: editVis,
          moderationNote: editNote.trim().slice(0, 300),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
      await logClientAudit({
        adminToken,
        isFirebaseAdmin,
        actorUid,
        actorRole,
        actorLabel,
        action: 'video.edit',
        targetType: 'video',
        targetId: editing.videoId,
        previousValue: `${editing.title} (${editing.visibility})`,
        newValue: `${editTitle.trim()} (${editVis})`,
      });
      notify('Video updated', 'success');
      setEditing(null);
      onRefresh();
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Save failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const toggleSoftDelete = async (v: VideoRecord) => {
    if (!canEdit) return;
    const next = !v.softDeleted;
    try {
      await adminApi(`/api/admin/directory/videos/${encodeURIComponent(v.videoId)}`, {
        method: 'PATCH',
        token: adminToken,
        body: {
          softDeleted: next,
          visibility: next ? 'private' : 'public',
        },
      });
      if (isFirebaseAdmin) {
        await updateDoc(doc(db, 'videos', v.videoId), {
          softDeleted: next,
          visibility: next ? 'private' : 'public',
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
      await logClientAudit({
        adminToken,
        isFirebaseAdmin,
        actorUid,
        actorRole,
        actorLabel,
        action: next ? 'video.soft_delete' : 'video.restore',
        targetType: 'video',
        targetId: v.videoId,
        previousValue: String(Boolean(v.softDeleted)),
        newValue: String(next),
      });
      notify(next ? 'Video moved to removed/private' : 'Video restored & published', 'success');
      onRefresh();
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Action failed', 'error');
    }
  };

  const togglePublish = async (v: VideoRecord) => {
    if (!canEdit) return;
    const next: VideoVisibility = v.visibility === 'public' ? 'private' : 'public';
    try {
      await adminApi(`/api/admin/directory/videos/${encodeURIComponent(v.videoId)}`, {
        method: 'PATCH',
        token: adminToken,
        body: { visibility: next },
      });
      if (isFirebaseAdmin) {
        await updateDoc(doc(db, 'videos', v.videoId), {
          visibility: next,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
      await logClientAudit({
        adminToken,
        isFirebaseAdmin,
        actorUid,
        actorRole,
        actorLabel,
        action: next === 'public' ? 'video.publish' : 'video.unpublish',
        targetType: 'video',
        targetId: v.videoId,
        newValue: next,
      });
      notify(next === 'public' ? 'Video published' : 'Video unpublished', 'success');
      onRefresh();
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Action failed', 'error');
    }
  };

  const handlePermanentDelete = async () => {
    if (!permDelete || !canDelete) return;
    setBusy(true);
    try {
      await adminApi(`/api/admin/directory/videos/${encodeURIComponent(permDelete.videoId)}`, {
        method: 'DELETE',
        token: adminToken,
      });
      if (isFirebaseAdmin) {
        await deleteDoc(doc(db, 'videos', permDelete.videoId)).catch(() => {});
      }
      if (permDelete.videoFileId) await deleteStoredFile('video', permDelete.videoFileId).catch(() => {});
      if (permDelete.thumbnailFileId) await deleteStoredFile('thumbnail', permDelete.thumbnailFileId).catch(() => {});
      if (permDelete.subtitleFileId) await deleteStoredFile('subtitle', permDelete.subtitleFileId).catch(() => {});
      await logClientAudit({
        adminToken,
        isFirebaseAdmin,
        actorUid,
        actorRole,
        actorLabel,
        action: 'video.permanent_delete',
        targetType: 'video',
        targetId: permDelete.videoId,
        previousValue: permDelete.title,
        newValue: 'permanently_deleted',
      });
      notify('Video permanently deleted', 'success');
      setPermDelete(null);
      onRefresh();
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleFetchEmbedMeta = async () => {
    const id = extractYouTubeId(embedUrlInput);
    if (!id) {
      notify(lang === 'bn' ? 'সঠিক YouTube লিংক দিন।' : 'Please enter a valid YouTube link or video ID.', 'error');
      return;
    }
    setEmbedId(id);
    setEmbedThumb(getYouTubeThumbnailUrl(id));
    setEmbedFetching(true);
    try {
      const meta = await fetchYouTubeMeta(id);
      if (meta) {
        if (meta.title && !embedTitle.trim()) setEmbedTitle(meta.title.slice(0, 140));
        if (meta.authorName && !embedChannel.trim()) setEmbedChannel(currentChannelName || meta.authorName.slice(0, 80));
        if (meta.thumbnailUrl) setEmbedThumb(meta.thumbnailUrl);
      }
      if (!embedChannel.trim() && currentChannelName) setEmbedChannel(currentChannelName);
      notify(lang === 'bn' ? 'ভিডিওর তথ্য লোড হয়েছে।' : 'Video details loaded.', 'success');
    } finally {
      setEmbedFetching(false);
    }
  };

  const handleSaveEmbed = async () => {
    if (!canEdit) return;
    if (!isFirebaseAdmin || !currentUserUid) {
      notify(
        lang === 'bn'
          ? 'ভিডিও অ্যাড করতে Google/Firebase অ্যাডমিন অ্যাকাউন্ট দিয়ে লগইন করুন।'
          : 'Please sign in with your Firebase admin account to add embedded videos.',
        'error'
      );
      return;
    }
    const id = extractYouTubeId(embedId || embedUrlInput);
    if (!id) {
      notify(lang === 'bn' ? 'সঠিক YouTube লিংক দিন।' : 'Please enter a valid YouTube URL.', 'error');
      return;
    }
    const finalTitle = embedTitle.trim().slice(0, 140);
    if (!finalTitle) {
      notify(lang === 'bn' ? 'ভিডিওর টাইটেল লিখুন।' : 'Please enter a video title.', 'error');
      return;
    }
    const finalChannel = (embedChannel.trim() || currentChannelName || 'TWING BOX').slice(0, 80);
    const videoId = `yt_${id}_${Date.now().toString(36)}`;
    const thumb = (embedThumb.trim() || getYouTubeThumbnailUrl(id)).slice(0, 500);
    const embedPlayUrl = getYouTubeEmbedUrl(id);
    setEmbedSaving(true);
    try {
      await setDoc(doc(collection(db, 'videos'), videoId), {
        videoId,
        ownerUid: currentUserUid,
        channelName: finalChannel,
        channelHandle: (currentChannelHandle || '').slice(0, 40),
        channelAvatar: (currentChannelAvatar || '').slice(0, 500),
        title: finalTitle,
        description: embedDesc.trim().slice(0, 3000),
        category: embedCategory,
        tags: [],
        videoFileId: `yt_${id}`,
        videoUrl: embedPlayUrl,
        thumbnailUrl: thumb,
        isShort: embedIsShort,
        durationSec: 0,
        fileSizeBytes: 0,
        mimeType: 'video/mp4',
        visibility: embedVis,
        allowDownload: false,
        views: 0,
        likesCount: 0,
        dislikesCount: 0,
        commentsCount: 0,
        sourceType: 'youtube',
        externalVideoId: id,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logClientAudit({
        adminToken,
        isFirebaseAdmin,
        actorUid,
        actorRole,
        actorLabel,
        action: 'video.embed_add',
        targetType: 'video',
        targetId: videoId,
        newValue: `${finalTitle} (embed:${id})`,
      });
      notify(lang === 'bn' ? 'ভিডিওটি সফলভাবে যোগ করা হয়েছে!' : 'Embedded video added!', 'success');
      setEmbedOpen(false);
      setEmbedUrlInput('');
      setEmbedId('');
      setEmbedTitle('');
      setEmbedDesc('');
      setEmbedThumb('');
      setEmbedChannel(currentChannelName || '');
      setEmbedIsShort(false);
      onRefresh();
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save embedded video', 'error');
    } finally {
      setEmbedSaving(false);
    }
  };

  const handleImportStarterPack = async () => {
    if (!canEdit || missingStarterEmbeds.length === 0) return;
    if (!isFirebaseAdmin || !currentUserUid) {
      notify(
        lang === 'bn'
          ? 'স্টার্টার প্যাক যোগ করতে Google/Firebase অ্যাডমিন অ্যাকাউন্ট দিয়ে লগইন করুন।'
          : 'Please sign in with your Firebase admin account to import the starter pack.',
        'error'
      );
      return;
    }
    const items = [...missingStarterEmbeds];
    const channelLabel = (currentChannelName || 'TWING BOX').slice(0, 80);
    const channelHandle = (currentChannelHandle || '').slice(0, 40);
    const channelAvatar = (currentChannelAvatar || '').slice(0, 500);
    setStarterBusy(true);
    setStarterProgress({ done: 0, total: items.length });
    let added = 0;
    let failed = 0;
    try {
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const videoId = `yt_${item.id}`;
        try {
          await setDoc(doc(collection(db, 'videos'), videoId), {
            videoId,
            ownerUid: currentUserUid,
            channelName: channelLabel,
            channelHandle,
            channelAvatar,
            title: item.title.slice(0, 140),
            description: item.description.slice(0, 3000),
            category: item.category,
            tags: [],
            videoFileId: `yt_${item.id}`,
            videoUrl: getYouTubeEmbedUrl(item.id),
            thumbnailUrl: getYouTubeThumbnailUrl(item.id),
            isShort: Boolean(item.isShort),
            durationSec: 0,
            fileSizeBytes: 0,
            mimeType: 'video/mp4',
            visibility: 'public',
            allowDownload: false,
            views: 0,
            likesCount: 0,
            dislikesCount: 0,
            commentsCount: 0,
            sourceType: 'youtube',
            externalVideoId: item.id,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          added += 1;
        } catch {
          failed += 1;
        }
        setStarterProgress({ done: i + 1, total: items.length });
      }
      await logClientAudit({
        adminToken,
        isFirebaseAdmin,
        actorUid,
        actorRole,
        actorLabel,
        action: 'video.embed_starter_import',
        targetType: 'video',
        targetId: 'starter_pack',
        newValue: `added:${added},failed:${failed}`,
      });
      if (added > 0) {
        notify(
          lang === 'bn'
            ? `${added}টি ভিডিও সফলভাবে TWING BOX-এ যোগ করা হয়েছে!`
            : `Imported ${added} curated video(s) into TWING BOX!`,
          'success'
        );
      } else {
        notify(
          lang === 'bn'
            ? 'কোনো ভিডিও যোগ করা যায়নি। আপনার অ্যাডমিন লগইন চেক করুন।'
            : 'No videos could be imported. Please verify your admin sign-in.',
          'error'
        );
      }
      onRefresh();
      onAuditLogged?.();
    } finally {
      setStarterBusy(false);
      setStarterProgress(null);
    }
  };

  const handleImportFromLegacyFirebase = async () => {
    if (!canEdit || legacyBusy) return;
    if (!isFirebaseAdmin || !currentUserUid) {
      notify(
        lang === 'bn'
          ? 'আগের ডাটাবেস থেকে রিস্টোর করতে আপনার Google অ্যাডমিন অ্যাকাউন্ট দিয়ে লগইন করুন।'
          : 'Please sign in with your Firebase admin account to restore legacy data.',
        'error'
      );
      return;
    }

    const legacyBase =
      'https://firestore.googleapis.com/v1/projects/empyrean-phoenix-nlk09/databases/ai-studio-997245cc-8305-4b66-acec-9e1992a3a972/documents';

    const readStr = (f: Record<string, any>, k: string, fallback = '') =>
      typeof f?.[k]?.stringValue === 'string' ? f[k].stringValue : fallback;
    const readBool = (f: Record<string, any>, k: string, fallback = false) =>
      typeof f?.[k]?.booleanValue === 'boolean' ? f[k].booleanValue : fallback;
    const readNum = (f: Record<string, any>, k: string, fallback = 0) => {
      const raw = f?.[k]?.integerValue ?? f?.[k]?.doubleValue;
      const n = Number(raw);
      return Number.isFinite(n) && n >= 0 ? n : fallback;
    };
    const readTags = (f: Record<string, any>): string[] => {
      const arr = f?.tags?.arrayValue?.values;
      if (!Array.isArray(arr)) return [];
      return arr
        .map((item: any) => (typeof item?.stringValue === 'string' ? item.stringValue.trim().slice(0, 30) : ''))
        .filter(Boolean)
        .slice(0, 10);
    };

    setLegacyBusy(true);
    let videosAdded = 0;
    let videosSkipped = 0;
    let videosFailed = 0;
    let settingsRestored = false;

    try {
      const queryRes = await fetch(`${legacyBase}:runQuery`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'videos' }],
            where: {
              fieldFilter: {
                field: { fieldPath: 'visibility' },
                op: 'EQUAL',
                value: { stringValue: 'public' },
              },
            },
            limit: 100,
          },
        }),
      });

      if (!queryRes.ok) {
        throw new Error(`Legacy database returned HTTP ${queryRes.status}`);
      }

      const queryRows = await queryRes.json();
      const docs: Array<{ fields?: Record<string, any> }> = Array.isArray(queryRows)
        ? queryRows.map((row: any) => row?.document).filter(Boolean)
        : [];

      const validCats = new Set<string>(CATEGORIES);

      for (const legacyDoc of docs) {
        const f = legacyDoc.fields || {};
        const videoId = readStr(f, 'videoId');
        const videoFileId = readStr(f, 'videoFileId');
        if (!videoId || !/^[a-zA-Z0-9_-]{1,128}$/.test(videoId) || !/^[a-zA-Z0-9_-]{8,64}$/.test(videoFileId)) {
          videosFailed += 1;
          continue;
        }

        const targetRef = doc(collection(db, 'videos'), videoId);
        const existingSnap = await getDoc(targetRef);
        if (existingSnap.exists()) {
          videosSkipped += 1;
          continue;
        }

        const rawVideoUrl = readStr(f, 'videoUrl');
        const videoUrl = rawVideoUrl.startsWith('/api/media/video/')
          ? `https://media.twingbox.com/videos/${videoFileId}.mp4`
          : rawVideoUrl;

        const thumbnailFileId = readStr(f, 'thumbnailFileId');
        const rawThumbUrl = readStr(f, 'thumbnailUrl');
        const thumbnailUrl =
          rawThumbUrl.startsWith('/api/media/thumbnail/') && thumbnailFileId
            ? `https://media.twingbox.com/thumbnails/${thumbnailFileId}.jpg`
            : rawThumbUrl;

        const rawCat = readStr(f, 'category', 'entertainment');
        const category = (validCats.has(rawCat) ? rawCat : 'entertainment') as VideoCategory;
        const rawMime = readStr(f, 'mimeType', 'video/mp4');
        const mimeType = /^video\/[a-zA-Z0-9.+-]+$/.test(rawMime) ? rawMime : 'video/mp4';
        const rawFilter = readStr(f, 'filterPreset', 'normal').slice(0, 32);

        const payload: Record<string, any> = {
          videoId,
          ownerUid: currentUserUid,
          channelName: (readStr(f, 'channelName') || currentChannelName || 'TWING NEWS').slice(0, 80),
          channelHandle: (readStr(f, 'channelHandle') || currentChannelHandle || '').slice(0, 40),
          channelAvatar: (readStr(f, 'channelAvatar') || currentChannelAvatar || '').slice(0, 500),
          title: (readStr(f, 'title') || 'Untitled Video').slice(0, 140),
          description: readStr(f, 'description').slice(0, 3000),
          category,
          tags: readTags(f),
          videoFileId,
          videoUrl: videoUrl.slice(0, 500),
          thumbnailFileId: thumbnailFileId.slice(0, 64),
          thumbnailUrl: thumbnailUrl.slice(0, 500),
          subtitleFileId: readStr(f, 'subtitleFileId').slice(0, 64),
          subtitleUrl: readStr(f, 'subtitleUrl').slice(0, 500),
          isShort: readBool(f, 'isShort', false),
          scheduledAt: readStr(f, 'scheduledAt').slice(0, 40),
          durationSec: Math.min(86400, readNum(f, 'durationSec', 0)),
          fileSizeBytes: Math.min(1099511627776, readNum(f, 'fileSizeBytes', 0)),
          mimeType,
          visibility: 'public',
          allowDownload: readBool(f, 'allowDownload', false),
          views: 0,
          likesCount: 0,
          dislikesCount: 0,
          commentsCount: 0,
          filterPreset: rawFilter,
          location: readStr(f, 'location').slice(0, 100),
          madeForKids: readBool(f, 'madeForKids', false),
          overlayText: readStr(f, 'overlayText').slice(0, 100),
          sourceType: 'native',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };

        try {
          await setDoc(targetRef, payload);
          videosAdded += 1;
        } catch (err) {
          console.error('Legacy video restore failed:', videoId, err);
          videosFailed += 1;
        }
      }

      // Restore settings/site only if missing in the new database
      try {
        const siteRef = doc(db, 'settings', 'site');
        const siteSnap = await getDoc(siteRef);
        if (!siteSnap.exists()) {
          const oldSiteRes = await fetch(`${legacyBase}/settings/site`);
          if (oldSiteRes.ok) {
            const oldSiteJson = await oldSiteRes.json();
            const sf = oldSiteJson?.fields || {};
            const layout = readStr(sf, 'homepageLayout', 'grid');
            const theme = readStr(sf, 'defaultTheme', 'light');
            const defLang = readStr(sf, 'defaultLanguage', 'en');
            await setDoc(siteRef, {
              siteName: (readStr(sf, 'siteName') || 'TWING BOX').slice(0, 80),
              seoTitle: readStr(sf, 'seoTitle', 'TWING BOX – Video Upload & Streaming Platform').slice(0, 120),
              seoDescription: readStr(sf, 'seoDescription', 'Upload, stream, subscribe, comment, and share videos.').slice(0, 240),
              maintenanceMode: readBool(sf, 'maintenanceMode', false),
              platformCommissionPct: Math.min(90, Math.max(0, readNum(sf, 'platformCommissionPct', 10))),
              logoUrl: readStr(sf, 'logoUrl').slice(0, 500),
              faviconUrl: readStr(sf, 'faviconUrl').slice(0, 500),
              homepageLayout: layout === 'compact' || layout === 'featured' ? layout : 'grid',
              defaultTheme: theme === 'dark' ? 'dark' : 'light',
              defaultLanguage: defLang === 'bn' ? 'bn' : 'en',
              registrationEnabled: readBool(sf, 'registrationEnabled', true),
              uploadEnabled: readBool(sf, 'uploadEnabled', true),
              shortsEnabled: readBool(sf, 'shortsEnabled', true),
              liveEnabled: readBool(sf, 'liveEnabled', true),
              commentsEnabled: readBool(sf, 'commentsEnabled', true),
              communityEnabled: readBool(sf, 'communityEnabled', true),
              adsEnabled: readBool(sf, 'adsEnabled', false),
              monetizationEnabled: readBool(sf, 'monetizationEnabled', true),
              newChannelsEnabled: readBool(sf, 'newChannelsEnabled', true),
              publicSharingEnabled: readBool(sf, 'publicSharingEnabled', true),
              youtubeEmbedsEnabled: readBool(sf, 'youtubeEmbedsEnabled', true),
              temporaryShutdown: readBool(sf, 'temporaryShutdown', false),
              emergencyLockdown: readBool(sf, 'emergencyLockdown', false),
              updatedAt: serverTimestamp(),
            });
            settingsRestored = true;
          }
        }
      } catch (err) {
        console.error('Legacy settings restore failed:', err);
      }

      await logClientAudit({
        adminToken,
        isFirebaseAdmin,
        actorUid,
        actorRole,
        actorLabel,
        action: 'data.legacy_firebase_restore',
        targetType: 'video',
        targetId: 'empyrean-phoenix-nlk09',
        newValue: `added:${videosAdded},skipped:${videosSkipped},failed:${videosFailed},settings:${settingsRestored}`,
      });

      if (videosAdded > 0 || settingsRestored) {
        notify(
          lang === 'bn'
            ? `রিস্টোর সম্পন্ন! নতুন ভিডিও যোগ: ${videosAdded}টি${settingsRestored ? ', সাইট সেটিংস রিস্টোর হয়েছে' : ''}${videosSkipped > 0 ? `, আগে থেকেই ছিল: ${videosSkipped}টি` : ''}${videosFailed > 0 ? `, ব্যর্থ: ${videosFailed}টি` : ''}`
            : `Restored ${videosAdded} video(s)${settingsRestored ? ' and site settings' : ''}${videosSkipped > 0 ? ` (${videosSkipped} already existed)` : ''}${videosFailed > 0 ? ` (${videosFailed} failed)` : ''}.`,
          'success'
        );
      } else if (videosSkipped > 0 && videosFailed === 0) {
        notify(
          lang === 'bn'
            ? `আগের সব ${videosSkipped}টি পাবলিক ভিডিও ইতিমধ্যেই বর্তমান ডাটাবেজে আছে!`
            : `All ${videosSkipped} public legacy videos are already in the current database.`,
          'info'
        );
      } else {
        notify(
          lang === 'bn'
            ? 'কোনো ভিডিও রিস্টোর করা যায়নি। আপনার অ্যাডমিন লগইন চেক করুন।'
            : 'Could not restore legacy videos. Please check your admin sign-in.',
          'error'
        );
      }

      onRefresh();
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Legacy restore failed', 'error');
    } finally {
      setLegacyBusy(false);
    }
  };

  const handleBulkSaveEmbeds = async () => {
    if (!canEdit || bulkParsedIds.length < 2) return;
    if (!isFirebaseAdmin || !currentUserUid) {
      notify(
        lang === 'bn'
          ? 'ভিডিও অ্যাড করতে Google/Firebase অ্যাডমিন অ্যাকাউন্ট দিয়ে লগইন করুন।'
          : 'Please sign in with your Firebase admin account to add embedded videos.',
        'error'
      );
      return;
    }
    const toAdd = bulkParsedIds.filter((id) => !existingEmbedIds.has(id));
    if (toAdd.length === 0) {
      notify(lang === 'bn' ? 'এই লিংকগুলো আগে থেকেই যোগ করা আছে।' : 'All pasted links are already added.', 'success');
      return;
    }
    const finalChannel = (embedChannel.trim() || currentChannelName || 'TWING BOX').slice(0, 80);
    setEmbedSaving(true);
    let added = 0;
    try {
      for (const id of toAdd) {
        const meta = await fetchYouTubeMeta(id);
        const title = (meta?.title || `Video ${id}`).slice(0, 140);
        const thumb = (meta?.thumbnailUrl || getYouTubeThumbnailUrl(id)).slice(0, 500);
        const videoId = `yt_${id}`;
        try {
          await setDoc(doc(collection(db, 'videos'), videoId), {
            videoId,
            ownerUid: currentUserUid,
            channelName: finalChannel,
            channelHandle: (currentChannelHandle || '').slice(0, 40),
            channelAvatar: (currentChannelAvatar || '').slice(0, 500),
            title,
            description: embedDesc.trim().slice(0, 3000),
            category: embedCategory,
            tags: [],
            videoFileId: `yt_${id}`,
            videoUrl: getYouTubeEmbedUrl(id),
            thumbnailUrl: thumb,
            isShort: embedIsShort,
            durationSec: 0,
            fileSizeBytes: 0,
            mimeType: 'video/mp4',
            visibility: embedVis,
            allowDownload: false,
            views: 0,
            likesCount: 0,
            dislikesCount: 0,
            commentsCount: 0,
            sourceType: 'youtube',
            externalVideoId: id,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          added += 1;
        } catch {
          // Skip individual failed item
        }
      }
      await logClientAudit({
        adminToken,
        isFirebaseAdmin,
        actorUid,
        actorRole,
        actorLabel,
        action: 'video.embed_bulk_add',
        targetType: 'video',
        targetId: 'bulk_embed',
        newValue: `added:${added}`,
      });
      notify(
        lang === 'bn'
          ? `${added}টি ভিডিও একসাথে যোগ করা হয়েছে!`
          : `Added ${added} embedded video(s)!`,
        'success'
      );
      setEmbedOpen(false);
      setEmbedUrlInput('');
      setEmbedId('');
      setEmbedTitle('');
      setEmbedDesc('');
      setEmbedThumb('');
      setEmbedIsShort(false);
      onRefresh();
      onAuditLogged?.();
    } finally {
      setEmbedSaving(false);
    }
  };

  const handleRemoveAllEmbeds = async () => {
    if (!canDelete || embedVideos.length === 0) return;
    if (!isFirebaseAdmin) {
      notify(
        lang === 'bn'
          ? 'Firestore থেকে সব ইউটিউব এমবেড স্থায়ীভাবে মুছতে অ্যাডমিন ইমেইল দিয়ে সাইন-ইন করুন।'
          : 'Sign in with your Firebase Admin email to permanently delete all YouTube embeds from Firestore.',
        'error'
      );
      return;
    }
    setBusy(true);
    let removed = 0;
    try {
      for (const v of embedVideos) {
        await adminApi(`/api/admin/directory/videos/${encodeURIComponent(v.videoId)}`, {
          method: 'DELETE',
          token: adminToken,
        }).catch(() => {});
        await deleteDoc(doc(db, 'videos', v.videoId));
        removed += 1;
      }
      await logClientAudit({
        adminToken,
        isFirebaseAdmin,
        actorUid,
        actorRole,
        actorLabel,
        action: 'video.embed_bulk_delete',
        targetType: 'video',
        targetId: 'all_embeds',
        newValue: `removed:${removed}`,
      });
      notify(
        lang === 'bn'
          ? `${removed}টি ইউটিউব এমবেড ভিডিও স্থায়ীভাবে মুছে ফেলা হয়েছে।`
          : `Permanently removed ${removed} YouTube embed video(s).`,
        'success'
      );
      setRemoveAllEmbedsOpen(false);
      onRefresh();
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Bulk remove failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <SectionHeader
        title={lang === 'bn' ? 'ভিডিও ব্যবস্থাপনা' : 'Video Management'}
        description="Preview, edit, publish/unpublish, add/toggle/remove curated embeds, or permanently remove videos."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {onToggleYoutubeEmbeds && canEdit && (
              <button
                type="button"
                onClick={() => onToggleYoutubeEmbeds(!youtubeEmbedsEnabled)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer transition-colors ${
                  youtubeEmbedsEnabled
                    ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                    : 'border-neutral-300 dark:border-neutral-700 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400'
                }`}
                title="Show or hide all embedded videos across TWING BOX"
              >
                <Power className="w-3.5 h-3.5" />
                {lang === 'bn'
                  ? `এমবেড: ${youtubeEmbedsEnabled ? 'চালু' : 'বন্ধ'} (${embedVideos.length})`
                  : `Embeds: ${youtubeEmbedsEnabled ? 'ON' : 'OFF'} (${embedVideos.length})`}
              </button>
            )}
            {canEdit && isFirebaseAdmin && (
              <button
                type="button"
                onClick={handleImportFromLegacyFirebase}
                disabled={legacyBusy}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-sky-300 dark:border-sky-700 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/50 cursor-pointer disabled:opacity-60"
                title="Import public videos and site settings from previous Firebase database"
              >
                {legacyBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Database className="w-3.5 h-3.5" />}
                {lang === 'bn'
                  ? legacyBusy
                    ? 'রিস্টোর হচ্ছে...'
                    : 'পুরোনো ডাটা রিস্টোর'
                  : legacyBusy
                    ? 'Restoring...'
                    : 'Restore Old Data'}
              </button>
            )}
            {canEdit && isFirebaseAdmin && videos.length > 0 && (
              <button
                type="button"
                onClick={() => openTransferModal()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-indigo-300 dark:border-indigo-700 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 cursor-pointer"
                title={lang === 'bn' ? 'এক ক্লিকে ভিডিওর মালিকানা অন্য চ্যানেলে নিন' : 'Transfer video ownership to another channel'}
              >
                <ArrowRightLeft className="w-3.5 h-3.5" />
                {lang === 'bn' ? 'মালিকানা ট্রান্সফার' : 'Transfer Ownership'}
              </button>
            )}
            {canEdit && (
              <button
                type="button"
                onClick={() => {
                  setEmbedChannel(currentChannelName || 'TWING BOX');
                  setEmbedOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-rose-600 hover:bg-rose-700 text-white cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {lang === 'bn' ? 'YouTube লিংক যোগ করুন' : 'Add YouTube Embed'}
              </button>
            )}
            {canDelete && embedVideos.length > 0 && (
              <button
                type="button"
                onClick={() => setRemoveAllEmbedsOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-rose-300 dark:border-rose-800 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {lang === 'bn' ? 'সব এমবেড মুছুন' : 'Remove All Embeds'}
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                exportToCsv(
                  'twingbox-videos.csv',
                  ['VideoID', 'Title', 'Channel', 'Category', 'Visibility', 'Views', 'Likes', 'SizeBytes', 'PublishIP', 'PublishLocation', 'PublishDevice'],
                  filtered.map((v) => [
                    v.videoId,
                    v.title,
                    v.channelName,
                    v.category,
                    v.softDeleted ? 'removed' : v.visibility,
                    v.views,
                    v.likesCount,
                    v.fileSizeBytes,
                    v.publishOrigin?.ip || '',
                    v.publishOrigin?.locationLabel || '',
                    v.publishOrigin ? `${v.publishOrigin.deviceType} · ${v.publishOrigin.os} · ${v.publishOrigin.browser}` : '',
                  ])
                )
              }
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800"
            >
              Export CSV
            </button>
          </div>
        }
      />

      {ytApiConfigured !== null && (
        <div
          className={`rounded-xl border px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 ${
            ytApiConfigured
              ? 'border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/25 text-emerald-800 dark:text-emerald-200'
              : 'border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/25 text-amber-800 dark:text-amber-200'
          }`}
        >
          <span>
            {ytApiConfigured
              ? lang === 'bn'
                ? 'লাইভ YouTube Embed API সংযুক্ত আছে — উপরের সুইচ চালু থাকলে সার্চ ও হোম পেজে সব এমবেড ভিডিও স্বয়ংক্রিয়ভাবে দেখাবে (নিজস্ব আপলোড সবার আগে)।'
                : 'Live YouTube Embed API is connected — when the switch above is ON, search and home feeds automatically include embeddable videos (native uploads always rank first).'
              : lang === 'bn'
                ? 'লাইভ সার্চের জন্য সার্ভারে (Render Environment Variables-এ) YOUTUBE_API_KEY যুক্ত করুন। এরপর উপরের সুইচ দিয়ে যেকোনো সময় চালু/বন্ধ করতে পারবেন।'
                : 'Set YOUTUBE_API_KEY in your server environment variables (Render / Secrets) to unlock unlimited live embedded video search and browsing.'}
          </span>
        </div>
      )}

      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search by title, channel, or video ID…"
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414]"
          />
        </div>
        <select
          value={visFilter}
          onChange={(e) => {
            setVisFilter(e.target.value as typeof visFilter);
            setPage(1);
          }}
          className="px-3 py-2 text-sm rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414]"
        >
          <option value="all">All statuses</option>
          <option value="public">Public</option>
          <option value="unlisted">Unlisted</option>
          <option value="private">Private</option>
          <option value="removed">Soft-deleted</option>
        </select>
        <select
          value={catFilter}
          onChange={(e) => {
            setCatFilter(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 text-sm rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] capitalize"
        >
          <option value="all">All categories</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c} className="capitalize">
              {c}
            </option>
          ))}
        </select>
      </div>

      {paged.length === 0 ? (
        <EmptyState title="No videos match your filter" />
      ) : (
        <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="border-b border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500">
              <tr>
                <th className="px-4 py-3 font-medium">Video</th>
                <th className="px-4 py-3 font-medium">Category</th>
                <th className="px-4 py-3 font-medium">Stats</th>
                <th className="px-4 py-3 font-medium">{lang === 'bn' ? 'পাবলিশ তথ্য (IP/লোকেশন)' : 'Publish Origin'}</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Reports</th>
                <th className="px-4 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
              {paged.map((v) => {
                const openRep = reportCountMap.get(v.videoId) || 0;
                return (
                  <tr key={v.videoId} className="hover:bg-neutral-50 dark:hover:bg-neutral-900/50">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3 min-w-[220px] max-w-sm">
                        <div className="w-16 h-10 rounded-md bg-neutral-200 dark:bg-neutral-800 overflow-hidden shrink-0">
                          {v.thumbnailUrl ? (
                            <img src={v.thumbnailUrl} alt="" className="w-full h-full object-cover" />
                          ) : null}
                        </div>
                        <div className="min-w-0">
                          <div className="font-medium truncate text-neutral-900 dark:text-neutral-100 flex items-center gap-1.5">
                            <span className="truncate">{v.title}</span>
                            {isYouTubeEmbedVideo(v) && (
                              <span className="shrink-0 px-1.5 py-0.5 rounded bg-neutral-200 dark:bg-neutral-800 text-[10px] font-semibold text-neutral-600 dark:text-neutral-300">
                                Embed
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-neutral-500 truncate font-mono">
                            {v.channelName} · {formatDuration(v.durationSec)} · {isYouTubeEmbedVideo(v) ? 'External' : formatBytes(v.fileSizeBytes)}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs capitalize text-neutral-600 dark:text-neutral-400">
                      {v.category}
                    </td>
                    <td className="px-4 py-3 text-xs font-mono tabular-nums text-neutral-600 dark:text-neutral-400">
                      {formatInt(v.views)} views · {formatInt(v.likesCount)} likes
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {v.publishOrigin ? (
                        <button
                          type="button"
                          onClick={() => setOriginTarget(v)}
                          className="text-left group space-y-0.5 hover:opacity-80 cursor-pointer"
                          title={lang === 'bn' ? 'সম্পূর্ণ IP, ডিভাইস ও লোকেশন দেখুন' : 'Inspect full IP, device & location'}
                        >
                          <div className="font-mono text-neutral-900 dark:text-neutral-100 flex items-center gap-1">
                            <Globe className="w-3 h-3 text-sky-500 shrink-0" />
                            <span>{v.publishOrigin.ip}</span>
                          </div>
                          <div className="text-[11px] text-neutral-500 truncate max-w-[180px] flex items-center gap-1">
                            <MapPin className="w-3 h-3 text-rose-500 shrink-0" />
                            <span className="truncate">{v.publishOrigin.locationLabel}</span>
                          </div>
                          <div className="text-[11px] text-neutral-400 truncate max-w-[180px] flex items-center gap-1">
                            <Smartphone className="w-3 h-3 shrink-0" />
                            <span className="truncate">{v.publishOrigin.deviceType} · {v.publishOrigin.os}</span>
                          </div>
                        </button>
                      ) : (
                        <span className="text-[11px] text-neutral-400">
                          {lang === 'bn' ? 'রেকর্ড নেই' : 'Not recorded'}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {v.softDeleted ? (
                        <StatusText label="Removed" tone="danger" />
                      ) : v.visibility === 'public' ? (
                        <StatusText label="Public" tone="success" />
                      ) : (
                        <StatusText label={v.visibility} tone="warning" />
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {openRep > 0 ? (
                        <StatusText label={`${openRep} open`} tone="danger" />
                      ) : (
                        <span className="text-xs text-neutral-400 font-mono">0</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => setOriginTarget(v)}
                          title={lang === 'bn' ? 'IP, ডিভাইস ও লোকেশন' : 'Publish Origin (IP, Device & Location)'}
                          className="p-1.5 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-800 text-sky-600"
                        >
                          <MapPin className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreview(v)}
                          title="Preview video"
                          className="p-1.5 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-800"
                        >
                          <Play className="w-4 h-4" />
                        </button>
                        {canEdit && (
                          <>
                            <button
                              type="button"
                              onClick={() => togglePublish(v)}
                              title={v.visibility === 'public' ? 'Unpublish' : 'Publish'}
                              className="p-1.5 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-800"
                            >
                              {v.visibility === 'public' ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                            </button>
                            {isFirebaseAdmin && (
                              <button
                                type="button"
                                onClick={() => openTransferModal(v)}
                                title={lang === 'bn' ? 'মালিকানা ট্রান্সফার' : 'Transfer ownership'}
                                className="p-1.5 rounded-lg hover:bg-indigo-100 dark:hover:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400"
                              >
                                <ArrowRightLeft className="w-4 h-4" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openEdit(v)}
                              title="Edit video"
                              className="p-1.5 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-800"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleSoftDelete(v)}
                              title={v.softDeleted ? 'Restore video' : 'Soft-delete video'}
                              className="p-1.5 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-800 text-amber-600"
                            >
                              <ArchiveRestore className="w-4 h-4" />
                            </button>
                          </>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => setPermDelete(v)}
                            title="Permanent delete"
                            className="p-1.5 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-950/40 text-rose-600"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <PaginationBar page={page} pageSize={pageSize} total={filtered.length} onPageChange={setPage} />

      <AdminModal
        open={Boolean(preview)}
        title={preview?.title || 'Preview'}
        subtitle={preview ? `${preview.channelName} · ${formatDateTime(preview.createdAtMs)}` : undefined}
        onClose={() => setPreview(null)}
      >
        {preview && (
          <div className="space-y-4">
            <div className="aspect-video w-full rounded-lg overflow-hidden bg-black">
              {isYouTubeEmbedVideo(preview) && getVideoYouTubeId(preview) ? (
                <iframe
                  src={getYouTubeEmbedUrl(getVideoYouTubeId(preview)!)}
                  title={preview.title}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                  className="w-full h-full border-0"
                />
              ) : (
                <video
                  src={preview.videoUrl}
                  poster={preview.thumbnailUrl || undefined}
                  controls
                  className="w-full h-full"
                />
              )}
            </div>
            <div className="text-xs font-mono text-neutral-500 flex flex-wrap gap-x-4 gap-y-1">
              <span>Views: {formatInt(preview.views)}</span>
              <span>Likes: {formatInt(preview.likesCount)}</span>
              <span>Comments: {formatInt(preview.commentsCount)}</span>
              <span>Size: {formatBytes(preview.fileSizeBytes)}</span>
              <span>ID: {preview.videoId}</span>
            </div>
            <p className="text-sm text-neutral-600 dark:text-neutral-400 whitespace-pre-wrap">
              {preview.description || 'No description.'}
            </p>
            {preview.publishOrigin && (
              <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/50 p-3 text-xs space-y-1">
                <div className="font-semibold text-neutral-800 dark:text-neutral-200 flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-rose-500" />
                  <span>{lang === 'bn' ? 'পাবলিশের তথ্য (শুধু সুপার অ্যাডমিন)' : 'Publish Origin (Super Admin Only)'}</span>
                </div>
                <div className="font-mono text-neutral-600 dark:text-neutral-300">
                  IP: {preview.publishOrigin.ip} ({preview.publishOrigin.ipType})
                </div>
                <div className="text-neutral-600 dark:text-neutral-300">
                  Location: {preview.publishOrigin.locationLabel}
                  {preview.publishOrigin.isp ? ` · ISP: ${preview.publishOrigin.isp}` : ''}
                </div>
                <div className="text-neutral-600 dark:text-neutral-300">
                  Device: {preview.publishOrigin.deviceType} · {preview.publishOrigin.os} · {preview.publishOrigin.browser}
                </div>
              </div>
            )}
          </div>
        )}
      </AdminModal>

      <AdminModal
        open={Boolean(originTarget)}
        title={lang === 'bn' ? 'পাবলিশের সম্পূর্ণ তথ্য (IP, ডিভাইস ও লোকেশন)' : 'Publish Origin Details'}
        subtitle={originTarget ? `${originTarget.title} · ${originTarget.channelName}` : undefined}
        maxWidthClass="max-w-xl"
        onClose={() => setOriginTarget(null)}
      >
        {originTarget && (
          <div className="space-y-4 text-sm">
            {!originTarget.publishOrigin ? (
              <p className="text-xs text-neutral-500">
                {lang === 'bn'
                  ? 'এই ভিডিওটি আপলোড/পাবলিশ করার সময় IP ও লোকেশন ট্র্যাকিং চালু ছিল না। নতুন করে পাবলিশ বা ভিজিবিলিটি পরিবর্তন করলে এখান থেকে দেখা যাবে।'
                  : 'No origin record was captured for this video yet. New uploads or publish status changes are logged automatically.'}
              </p>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-3 space-y-1">
                    <div className="text-neutral-500 font-medium">{lang === 'bn' ? 'IP অ্যাড্রেস' : 'IP Address'}</div>
                    <div className="font-mono text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                      {originTarget.publishOrigin.ip}
                    </div>
                    <div className="text-neutral-500 capitalize">
                      Type: {originTarget.publishOrigin.ipType} · Source: {originTarget.publishOrigin.source}
                    </div>
                  </div>
                  <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-3 space-y-1">
                    <div className="text-neutral-500 font-medium">{lang === 'bn' ? 'লোকেশন (অবস্থান)' : 'Location'}</div>
                    <div className="font-semibold text-neutral-900 dark:text-neutral-100">
                      {originTarget.publishOrigin.locationLabel}
                    </div>
                    <div className="text-neutral-500">
                      {[
                        originTarget.publishOrigin.postal ? `Postal: ${originTarget.publishOrigin.postal}` : '',
                        originTarget.publishOrigin.timezone || originTarget.publishOrigin.clientTimezone || '',
                      ]
                        .filter(Boolean)
                        .join(' · ') || '—'}
                    </div>
                  </div>
                  <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-3 space-y-1">
                    <div className="text-neutral-500 font-medium">{lang === 'bn' ? 'ডিভাইস ও ব্রাউজার' : 'Device & Browser'}</div>
                    <div className="font-semibold text-neutral-900 dark:text-neutral-100">
                      {originTarget.publishOrigin.deviceType} · {originTarget.publishOrigin.os}
                    </div>
                    <div className="text-neutral-500">
                      {originTarget.publishOrigin.browser}
                      {originTarget.publishOrigin.clientLanguage ? ` · ${originTarget.publishOrigin.clientLanguage}` : ''}
                    </div>
                  </div>
                  <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-3 space-y-1">
                    <div className="text-neutral-500 font-medium">{lang === 'bn' ? 'ISP / নেটওয়ার্ক ও সময়' : 'Network & Timestamp'}</div>
                    <div className="font-semibold text-neutral-900 dark:text-neutral-100 truncate">
                      {originTarget.publishOrigin.isp || '—'}
                    </div>
                    <div className="text-neutral-500 font-mono">
                      {formatDateTime(Date.parse(originTarget.publishOrigin.recordedAt) || 0)}
                    </div>
                  </div>
                </div>

                {(originTarget.publishOrigin.latitude !== null && originTarget.publishOrigin.longitude !== null) && (
                  <div className="text-xs font-mono text-neutral-500">
                    Coordinates: {originTarget.publishOrigin.latitude.toFixed(4)}, {originTarget.publishOrigin.longitude.toFixed(4)}
                  </div>
                )}

                <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-3 text-xs space-y-1">
                  <div className="text-neutral-500 font-medium">User-Agent</div>
                  <div className="font-mono break-all text-neutral-700 dark:text-neutral-300">
                    {originTarget.publishOrigin.userAgent}
                  </div>
                </div>

                {Array.isArray(originTarget.publishHistory) && originTarget.publishHistory.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
                      {lang === 'bn' ? `পাবলিশ হিস্ট্রি (${originTarget.publishHistory.length})` : `Publish History (${originTarget.publishHistory.length})`}
                    </h4>
                    <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                      {originTarget.publishHistory.map((h, idx) => (
                        <div
                          key={`${h.recordedAt}-${idx}`}
                          className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-2.5 text-xs space-y-0.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold capitalize text-neutral-900 dark:text-neutral-100">
                              {h.action.replace(/_/g, ' ')}
                            </span>
                            <span className="font-mono text-neutral-500">
                              {formatDateTime(Date.parse(h.recordedAt) || 0)}
                            </span>
                          </div>
                          <div className="font-mono text-neutral-600 dark:text-neutral-300">
                            {h.ip} · {h.locationLabel}
                          </div>
                          <div className="text-neutral-500">
                            {h.deviceType} · {h.os} · {h.browser}
                            {h.isp ? ` · ${h.isp}` : ''}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </AdminModal>

      <AdminModal
        open={Boolean(editing)}
        title="Edit Video Metadata"
        subtitle={editing?.videoId}
        maxWidthClass="max-w-lg"
        onClose={() => setEditing(null)}
      >
        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-neutral-500 mb-1">Title</label>
            <input
              type="text"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-neutral-500 mb-1">Description</label>
            <textarea
              rows={3}
              value={editDesc}
              onChange={(e) => setEditDesc(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-neutral-500 mb-1">Category</label>
              <select
                value={editCat}
                onChange={(e) => setEditCat(e.target.value as VideoCategory)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#141414] capitalize"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-500 mb-1">Visibility</label>
              <select
                value={editVis}
                onChange={(e) => setEditVis(e.target.value as VideoVisibility)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#141414]"
              >
                <option value="public">Public</option>
                <option value="unlisted">Unlisted</option>
                <option value="private">Private</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-neutral-500 mb-1">Moderation Note</label>
            <input
              type="text"
              value={editNote}
              onChange={(e) => setEditNote(e.target.value)}
              placeholder="Internal note or copyright strike memo"
              className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleSaveEdit}
              className="px-3.5 py-2 text-sm font-medium rounded-lg bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 disabled:opacity-50"
            >
              Save Video
            </button>
          </div>
        </div>
      </AdminModal>

      <ConfirmDialog
        open={Boolean(permDelete)}
        danger
        busy={busy}
        title="Permanently Delete Video"
        description={`This deletes "${permDelete?.title}" from Firestore and removes stored media files.`}
        requireText="DELETE"
        confirmLabel="Delete Forever"
        onCancel={() => setPermDelete(null)}
        onConfirm={() => void handlePermanentDelete()}
      />

      <AdminModal
        open={embedOpen}
        title={lang === 'bn' ? 'YouTube ভিডিও লিংক যোগ করুন' : 'Add YouTube Embed Video'}
        onClose={() => setEmbedOpen(false)}
      >
        <div className="space-y-3">
          <p className="text-xs text-neutral-500">
            {lang === 'bn'
              ? 'কোনো স্টোরেজ খরচ ছাড়াই অফিসিয়াল এমবেড প্লেয়ারে ভিডিও যুক্ত করুন। সেটিংস বা ওপরের সুইচ দিয়ে যেকোনো সময় বন্ধ বা সব একসাথে মুছে ফেলতে পারবেন। (আপনার নিজস্ব আপলোড করা ভিডিওগুলো সবসময় সবার আগে দেখাবে।)'
              : 'Add curated videos with zero R2 storage cost. Toggle all embeds ON/OFF or bulk-remove them anytime. Native TWING BOX uploads always rank first.'}
          </p>
          <div className="flex gap-2 items-start">
            <div className="relative flex-1">
              <Link2 className="w-4 h-4 text-neutral-400 absolute left-3 top-3" />
              <textarea
                rows={bulkParsedIds.length > 1 ? 3 : 2}
                value={embedUrlInput}
                onChange={(e) => {
                  const val = e.target.value;
                  setEmbedUrlInput(val);
                  const id = extractYouTubeId(val);
                  if (id) {
                    setEmbedId(id);
                    if (!embedThumb) setEmbedThumb(getYouTubeThumbnailUrl(id));
                  }
                }}
                placeholder={
                  lang === 'bn'
                    ? 'একটি বা একাধিক YouTube লিংক দিন (প্রতি লাইনে একটি করে)...'
                    : 'Paste one or multiple YouTube links (one per line)...'
                }
                className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent resize-y"
              />
            </div>
            {bulkParsedIds.length <= 1 && (
              <button
                type="button"
                disabled={embedFetching}
                onClick={() => void handleFetchEmbedMeta()}
                className="px-3 py-2 text-xs font-semibold rounded-lg bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 whitespace-nowrap disabled:opacity-50 cursor-pointer"
              >
                {embedFetching ? (lang === 'bn' ? 'লোড হচ্ছে...' : 'Loading…') : (lang === 'bn' ? 'তথ্য আনুন' : 'Fetch Info')}
              </button>
            )}
          </div>
          {bulkParsedIds.length > 1 && (
            <p className="text-xs font-medium text-indigo-600 dark:text-indigo-400">
              {lang === 'bn'
                ? `${bulkParsedIds.length}টি লিংক পাওয়া গেছে। নিচের বাটনে ক্লিক করে সবগুলো একসাথে পাবলিশ করুন।`
                : `Detected ${bulkParsedIds.length} links. Click below to fetch titles and publish them all at once.`}
            </p>
          )}
          {embedThumb && (
            <div className="aspect-video w-full max-w-xs rounded-lg overflow-hidden bg-black border border-neutral-200 dark:border-neutral-800">
              <img src={embedThumb} alt="" className="w-full h-full object-cover" />
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-neutral-500 mb-1">
              {lang === 'bn' ? 'ভিডিওর টাইটেল' : 'Title'}
            </label>
            <input
              type="text"
              value={embedTitle}
              onChange={(e) => setEmbedTitle(e.target.value)}
              maxLength={140}
              placeholder={lang === 'bn' ? 'ভিডিওর শিরোনাম লিখুন' : 'Enter video title'}
              className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-neutral-500 mb-1">
              {lang === 'bn' ? 'চ্যানেলের নাম (TwingBox-এ দেখাবে)' : 'Display Channel Name'}
            </label>
            <input
              type="text"
              value={embedChannel}
              onChange={(e) => setEmbedChannel(e.target.value)}
              maxLength={80}
              placeholder={currentChannelName || 'TWING BOX'}
              className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-neutral-500 mb-1">
              {lang === 'bn' ? 'বর্ণনা (ঐচ্ছিক)' : 'Description (optional)'}
            </label>
            <textarea
              rows={2}
              value={embedDesc}
              onChange={(e) => setEmbedDesc(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-neutral-500 mb-1">Category</label>
              <select
                value={embedCategory}
                onChange={(e) => setEmbedCategory(e.target.value as VideoCategory)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#141414]"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-500 mb-1">Visibility</label>
              <select
                value={embedVis}
                onChange={(e) => setEmbedVis(e.target.value as VideoVisibility)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#141414]"
              >
                <option value="public">Public</option>
                <option value="unlisted">Unlisted</option>
                <option value="private">Private</option>
              </select>
            </div>
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-neutral-700 dark:text-neutral-300 cursor-pointer">
            <input
              type="checkbox"
              checked={embedIsShort}
              onChange={(e) => setEmbedIsShort(e.target.checked)}
              className="rounded border-neutral-300"
            />
            {lang === 'bn' ? 'Shorts হিসেবে দেখাবে' : 'Show as Short'}
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEmbedOpen(false)}
              className="px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 cursor-pointer"
            >
              {lang === 'bn' ? 'বাতিল' : 'Cancel'}
            </button>
            <button
              type="button"
              disabled={embedSaving}
              onClick={() => void (bulkParsedIds.length > 1 ? handleBulkSaveEmbeds() : handleSaveEmbed())}
              className="px-4 py-2 text-sm font-semibold rounded-lg bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-50 cursor-pointer"
            >
              {embedSaving
                ? lang === 'bn'
                  ? 'সেভ হচ্ছে...'
                  : 'Saving…'
                : bulkParsedIds.length > 1
                  ? lang === 'bn'
                    ? `সবগুলো পাবলিশ করুন (${bulkParsedIds.length})`
                    : `Publish All (${bulkParsedIds.length})`
                  : lang === 'bn'
                    ? 'পাবলিশ করুন'
                    : 'Publish Embed'}
            </button>
          </div>
        </div>
      </AdminModal>

      <ConfirmDialog
        open={removeAllEmbedsOpen}
        danger
        busy={busy}
        title={lang === 'bn' ? 'সব এমবেড ভিডিও মুছে ফেলুন' : 'Remove All Embedded Videos'}
        description={
          lang === 'bn'
            ? `এতে মোট ${embedVideos.length}টি এমবেড ভিডিও চিরতরে মুছে যাবে। আপনার নিজস্ব আপলোড করা কোনো ভিডিও মুছবে না।`
            : `This permanently deletes all ${embedVideos.length} embedded videos. Native TWING BOX uploaded videos will not be affected.`
        }
        requireText="REMOVE"
        confirmLabel={lang === 'bn' ? 'সব এমবেড মুছুন' : 'Remove All'}
        onCancel={() => setRemoveAllEmbedsOpen(false)}
        onConfirm={() => void handleRemoveAllEmbeds()}
      />

      <AdminModal
        open={transferOpen}
        title={lang === 'bn' ? 'ভিডিও মালিকানা ট্রান্সফার' : 'Transfer Video Ownership'}
        subtitle={
          lang === 'bn'
            ? `${transferIds.length}টি ভিডিও নির্বাচিত`
            : `${transferIds.length} video(s) selected`
        }
        maxWidthClass="max-w-xl"
        onClose={() => {
          if (!transferBusy) setTransferOpen(false);
        }}
      >
        <div className="space-y-4">
          <p className="text-xs text-neutral-500">
            {lang === 'bn'
              ? 'শুধুমাত্র সুপার অ্যাডমিন ভিডিওর মালিকানা (ownerUid) ও চ্যানেলের নাম পরিবর্তন করতে পারবেন। ভিডিওর ফাইল, লিংক ও তৈরির তারিখ অপরিবর্তিত থাকবে।'
              : 'Only Super Admin can reassign video ownership. Video files, URLs, and creation timestamps stay locked.'}
          </p>

          {transferCandidates.length > 0 && (
            <div>
              <label className="block text-xs font-medium text-neutral-500 mb-1">
                {lang === 'bn' ? 'কোন চ্যানেল বা অ্যাকাউন্টে যাবে?' : 'Select Target Channel / Account'}
              </label>
              <select
                value={transferCandidates.some((c) => c.uid === transferTargetUid) ? transferTargetUid : ''}
                onChange={(e) => {
                  if (e.target.value) applyTargetCandidate(e.target.value);
                }}
                className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#141414]"
              >
                <option value="">
                  {lang === 'bn' ? '-- তালিকা থেকে বেছে নিন --' : '-- Choose from list --'}
                </option>
                {transferCandidates.map((c) => (
                  <option key={c.uid} value={c.uid}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-neutral-500 mb-1">
                {lang === 'bn' ? 'টার্গেট UID' : 'Target Owner UID'}
              </label>
              <input
                type="text"
                value={transferTargetUid}
                onChange={(e) => setTransferTargetUid(e.target.value)}
                placeholder="Firebase User UID"
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-500 mb-1">
                {lang === 'bn' ? 'চ্যানেলের নাম' : 'Channel Name'}
              </label>
              <input
                type="text"
                value={transferChannelName}
                onChange={(e) => setTransferChannelName(e.target.value)}
                placeholder="TWING NEWS"
                maxLength={80}
                className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-neutral-500 mb-1">
                {lang === 'bn' ? 'হ্যান্ডেল (ঐচ্ছিক)' : 'Channel Handle (Optional)'}
              </label>
              <input
                type="text"
                value={transferChannelHandle}
                onChange={(e) => setTransferChannelHandle(e.target.value)}
                placeholder="twingnews"
                maxLength={40}
                className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-500 mb-1">
                {lang === 'bn' ? 'অ্যাভাটার URL (ঐচ্ছিক)' : 'Channel Avatar URL (Optional)'}
              </label>
              <input
                type="text"
                value={transferChannelAvatar}
                onChange={(e) => setTransferChannelAvatar(e.target.value)}
                placeholder="https://..."
                maxLength={500}
                className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-neutral-500">
                {lang === 'bn' ? 'যে ভিডিওগুলো ট্রান্সফার হবে' : 'Videos to Transfer'}
              </label>
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setTransferIds(nativeVideos.map((v) => v.videoId))}
                  className="text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                >
                  {lang === 'bn' ? 'সব নিজস্ব ভিডিও' : 'Select All Native'}
                </button>
                <span className="text-neutral-300 dark:text-neutral-700">|</span>
                <button
                  type="button"
                  onClick={() => setTransferIds([])}
                  className="text-neutral-500 hover:underline cursor-pointer"
                >
                  {lang === 'bn' ? 'ক্লিয়ার' : 'Clear'}
                </button>
              </div>
            </div>
            <div className="max-h-52 overflow-y-auto rounded-lg border border-neutral-200 dark:border-neutral-800 divide-y divide-neutral-200 dark:divide-neutral-800">
              {videos.filter((v) => !v.softDeleted).map((v) => {
                const checked = transferIds.includes(v.videoId);
                return (
                  <label
                    key={v.videoId}
                    className="flex items-center gap-2.5 px-3 py-2 text-xs hover:bg-neutral-50 dark:hover:bg-neutral-900/50 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleTransferId(v.videoId)}
                      className="rounded border-neutral-300 dark:border-neutral-700"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="font-medium truncate text-neutral-900 dark:text-neutral-100">
                        {v.title}
                      </div>
                      <div className="text-[11px] font-mono text-neutral-500 truncate">
                        {v.channelName} · {v.ownerUid}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={transferBusy}
              onClick={() => setTransferOpen(false)}
              className="px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 cursor-pointer disabled:opacity-50"
            >
              {lang === 'bn' ? 'বাতিল' : 'Cancel'}
            </button>
            <button
              type="button"
              disabled={transferBusy || transferIds.length === 0 || !transferTargetUid.trim()}
              onClick={() => void handleConfirmTransfer()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50 cursor-pointer"
            >
              {transferBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowRightLeft className="w-4 h-4" />}
              {lang === 'bn'
                ? transferBusy
                  ? 'ট্রান্সফার হচ্ছে...'
                  : `ট্রান্সফার করুন (${transferIds.length})`
                : transferBusy
                  ? 'Transferring…'
                  : `Transfer (${transferIds.length})`}
            </button>
          </div>
        </div>
      </AdminModal>
    </div>
  );
};
