import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  DollarSign,
  Film,
  ImagePlus,
  LayoutDashboard,
  Loader2,
  Pencil,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  collection,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  doc,
  where,
} from 'firebase/firestore';
import { mapVideoDoc, tsToMs, useApp } from '../context/AppContext';
import { db } from '../lib/firebase';
import { formatRelativeTime } from '../lib/format';
import { deleteStoredFile, uploadMediaFile } from '../lib/storage';
import {
  type ChannelMonetizationStatus,
  DEFAULT_MONETIZATION_POLICY,
  fetchChannelMonetizationStatus,
} from '../lib/trustApi';
import { StudioUploadsPanel } from '../components/BackgroundUploadBanner';
import { StudioPromotionsTab } from '../components/StudioPromotionsTab';
import { StudioAnalyticsTab } from '../components/studio/StudioAnalyticsTab';
import { VideoEditModal } from '../components/VideoEditModal';
import { useUploadManager } from '../context/UploadContext';
import { compressImageForUpload } from '../lib/imageCompress';
import type { PayoutRequest, VideoRecord } from '../types/media';

interface StudioPageProps {
  onNavigate: (to: string) => void;
}

type StudioTab = 'overview' | 'content' | 'monetization' | 'promotions';

function getInitialStudioTab(): StudioTab {
  try {
    const t = new URLSearchParams(window.location.search).get('tab');
    if (t === 'content' || t === 'monetization' || t === 'promotions' || t === 'overview') return t;
  } catch {
    // ignore
  }
  return 'overview';
}

export const StudioPage: React.FC<StudioPageProps> = ({ onNavigate }) => {
  const { user, myChannel, settings, updateVideoMetadata, deleteVideoRecord, openAuthModal, notify, tr, lang } = useApp();
  const { activeJobsCount } = useUploadManager();
  const [tab, setTab] = useState<StudioTab>(getInitialStudioTab);
  const [myVideos, setMyVideos] = useState<VideoRecord[]>([]);
  const [payouts, setPayouts] = useState<PayoutRequest[]>([]);
  const [editingVideo, setEditingVideo] = useState<VideoRecord | null>(null);
  const [uploadingThumbId, setUploadingThumbId] = useState<string | null>(null);
  const pendingThumbVideoRef = useRef<VideoRecord | null>(null);
  const [confirmDeleteVideo, setConfirmDeleteVideo] = useState<VideoRecord | null>(null);
  const [deletingVideo, setDeletingVideo] = useState(false);
  const thumbFileInputRef = useRef<HTMLInputElement | null>(null);

  const [amountUsd, setAmountUsd] = useState('');
  const [method, setMethod] = useState('Bank transfer');
  const [accountNote, setAccountNote] = useState('');
  const [submittingPayout, setSubmittingPayout] = useState(false);
  const [monoStatus, setMonoStatus] = useState<ChannelMonetizationStatus | null>(null);

  const openQuickThumbPicker = (video: VideoRecord) => {
    pendingThumbVideoRef.current = video;
    thumbFileInputRef.current?.click();
  };

  const handleReplaceThumbnail = async (video: VideoRecord, file: File) => {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      notify(lang === 'bn' ? 'শুধুমাত্র JPG, PNG অথবা WebP ছবি আপলোড করুন।' : 'Please upload a JPG, PNG, or WebP image.', 'error');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      notify(lang === 'bn' ? 'থাম্বনেইল ছবির সাইজ ৮ MB এর কম হতে হবে।' : 'Thumbnail image must be 8 MB or smaller.', 'error');
      return;
    }
    setUploadingThumbId(video.videoId);
    let uploaded: { fileId: string; url: string } | null = null;
    try {
      const oldThumbId = video.thumbnailFileId;
      let fileToUpload: Blob = file;
      try {
        fileToUpload = await compressImageForUpload(file, {
          maxWidth: 1280,
          maxHeight: 1280,
          quality: 0.86,
        });
      } catch {
        fileToUpload = file;
      }
      uploaded = await uploadMediaFile(fileToUpload, 'thumbnail', file.name || 'thumbnail.jpg');
      await updateVideoMetadata(
        video.videoId,
        {
          thumbnailFileId: uploaded.fileId,
          thumbnailUrl: uploaded.url,
        },
        video
      );
      setMyVideos((prev) =>
        prev.map((x) =>
          x.videoId === video.videoId
            ? { ...x, thumbnailFileId: uploaded!.fileId, thumbnailUrl: uploaded!.url }
            : x
        )
      );
      if (oldThumbId && oldThumbId !== uploaded.fileId) {
        void deleteStoredFile('thumbnail', oldThumbId).catch(() => {});
      }
    } catch (err) {
      if (uploaded?.fileId && uploaded.fileId !== video.thumbnailFileId) {
        void deleteStoredFile('thumbnail', uploaded.fileId).catch(() => {});
      }
      notify(err instanceof Error ? err.message : 'Thumbnail upload failed.', 'error');
    } finally {
      setUploadingThumbId(null);
      pendingThumbVideoRef.current = null;
    }
  };

  useEffect(() => {
    if (!user) return;
    void fetchChannelMonetizationStatus(user.uid).then((st) => {
      if (st) setMonoStatus(st);
    });
    const unsubscribeVideos = onSnapshot(
      query(collection(db, 'videos'), where('ownerUid', '==', user.uid), limit(100)),
      (snap) => {
        setMyVideos(
          snap.docs
            .map((d) => mapVideoDoc(d.id, d.data() as Record<string, unknown>))
            .sort((a, b) => b.views - a.views)
        );
      },
      () => {}
    );

    getDocs(query(collection(db, 'payoutRequests'), where('ownerUid', '==', user.uid), limit(40)))
      .then((snap) => {
        setPayouts(
          snap.docs
            .map((d) => {
              const x = d.data() as Record<string, unknown>;
              return {
                requestId: String(x.requestId || d.id),
                ownerUid: String(x.ownerUid || ''),
                channelName: String(x.channelName || ''),
                amountUsd: Number(x.amountUsd || 0),
                method: String(x.method || ''),
                accountNote: x.accountNote ? String(x.accountNote) : undefined,
                status: (x.status === 'approved' ? 'approved' : x.status === 'rejected' ? 'rejected' : 'pending') as PayoutRequest['status'],
                createdAtMs: tsToMs(x.createdAt),
                updatedAtMs: tsToMs(x.updatedAt),
              };
            })
            .sort((a, b) => b.createdAtMs - a.createdAtMs)
        );
      })
      .catch(() => {});

    return () => {
      unsubscribeVideos();
    };
  }, [user]);

  const stats = useMemo(() => {
    const totalViews = myVideos.reduce((acc, v) => acc + v.views, 0);
    const totalBytes = myVideos.reduce((acc, v) => acc + v.fileSizeBytes, 0);
    return { totalViews, totalBytes };
  }, [myVideos]);

  if (!user) {
    return (
      <div className="py-24 text-center space-y-4">
        <LayoutDashboard className="w-12 h-12 text-rose-600 mx-auto" />
        <h1 className="text-xl font-bold">{tr('studioTitle')}</h1>
        <p className="text-sm text-neutral-500">{tr('signInRequired')}</p>
        <button type="button" onClick={openAuthModal} className="h-10 px-6 rounded-full bg-rose-600 text-white text-sm font-semibold cursor-pointer">
          {tr('signIn')}
        </button>
      </div>
    );
  }

  const policy = monoStatus?.policy || DEFAULT_MONETIZATION_POLICY;
  const eligibleSubs = myChannel?.subscribersCount ?? 0;
  const watchHours = monoStatus?.watchHours ?? 0;
  const shortsViews = monoStatus?.shortsViews ?? 0;
  const qualifiedViews = monoStatus?.qualifiedViews ?? stats.totalViews;
  const publicVideosCount = myVideos.filter((v) => v.visibility === 'public').length;
  const accountAgeDays = myChannel?.createdAt
    ? Math.max(0, Math.floor((Date.now() - myChannel.createdAt) / 86_400_000))
    : 0;
  const totalStrikes = monoStatus?.strikes.total ?? 0;

  const metricCurrent = (key: string): number => {
    if (key === 'subscribers') return eligibleSubs;
    if (key === 'watchHours') return watchHours;
    if (key === 'videos') return publicVideosCount;
    if (key === 'qualifiedViews') return qualifiedViews;
    if (key === 'shortsViews') return shortsViews;
    if (key === 'accountAgeDays') return accountAgeDays;
    return 0;
  };

  const eligibilityChecks: { label: string; current: number; target: number; passed: boolean; unit?: string }[] = [
    {
      label: lang === 'bn' ? 'সাবস্ক্রাইবার' : 'Subscribers',
      current: eligibleSubs,
      target: policy.minSubscribers,
      passed: eligibleSubs >= policy.minSubscribers,
    },
    {
      label: lang === 'bn' ? 'ওয়াচ আওয়ার (ঘণ্টা)' : 'Public Watch Hours',
      current: watchHours,
      target: policy.minWatchHours,
      passed: watchHours >= policy.minWatchHours,
      unit: lang === 'bn' ? 'ঘণ্টা' : 'hrs',
    },
    ...(policy.minVideos > 0
      ? [
          {
            label: lang === 'bn' ? 'পাবলিক ভিডিও' : 'Public Videos',
            current: publicVideosCount,
            target: policy.minVideos,
            passed: publicVideosCount >= policy.minVideos,
          },
        ]
      : []),
    ...(policy.minShortsViewsEnabled && policy.minShortsViews > 0
      ? [
          {
            label: lang === 'bn' ? 'শর্টস ভিউ' : 'Shorts Views',
            current: shortsViews,
            target: policy.minShortsViews,
            passed: shortsViews >= policy.minShortsViews,
          },
        ]
      : []),
    ...(policy.minAccountAgeDays > 0
      ? [
          {
            label: lang === 'bn' ? 'চ্যানেলের বয়স (দিন)' : 'Channel Age (days)',
            current: accountAgeDays,
            target: policy.minAccountAgeDays,
            passed: accountAgeDays >= policy.minAccountAgeDays,
            unit: lang === 'bn' ? 'দিন' : 'days',
          },
        ]
      : []),
    ...policy.customRules
      .filter((r) => r.enabled)
      .map((r) => {
        const cur = metricCurrent(r.metricKey);
        return {
          label: r.title,
          current: cur,
          target: r.targetValue,
          passed: r.metricKey === 'custom_manual' ? false : cur >= r.targetValue,
          unit: r.unitLabel,
        };
      }),
  ];

  const strikesOk = !policy.requireZeroStrikes || totalStrikes === 0;
  const eligible =
    policy.enabled && strikesOk && eligibilityChecks.every((c) => c.passed);

  const handleRequestPayout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user.emailVerified) { notify(tr('verifyEmailBanner'), 'info'); return; }
    const amount = Number(amountUsd);
    if (!Number.isFinite(amount) || amount <= 0) return;
    setSubmittingPayout(true);
    try {
      const requestId = `pay-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      await setDoc(doc(db, 'payoutRequests', requestId), {
        requestId,
        ownerUid: user.uid,
        channelName: (myChannel?.name || user.displayName || 'Creator').slice(0, 80),
        amountUsd: amount,
        method: method.slice(0, 60),
        accountNote: accountNote.slice(0, 200),
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setPayouts((prev) => [
        {
          requestId,
          ownerUid: user.uid,
          channelName: myChannel?.name || 'Creator',
          amountUsd: amount,
          method,
          accountNote,
          status: 'pending',
          createdAtMs: Date.now(),
          updatedAtMs: Date.now(),
        },
        ...prev,
      ]);
      setAmountUsd('');
      setAccountNote('');
      notify(lang === 'bn' ? 'পেআউট অনুরোধ জমা হয়েছে' : 'Payout request submitted', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to submit request.', 'error');
    } finally {
      setSubmittingPayout(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-6 py-6 space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <LayoutDashboard className="w-6 h-6 text-rose-600" />
          {tr('studioTitle')}
        </h1>
        <button type="button" onClick={() => onNavigate('/upload')} className="h-10 px-5 rounded-full bg-rose-600 text-white text-sm font-semibold cursor-pointer">
          {tr('upload')}
        </button>
      </div>

      <div className="flex gap-2 border-b border-neutral-200 dark:border-neutral-800 pb-2 overflow-x-auto no-scrollbar">
        {([
          { id: 'overview', label: 'Analytics', icon: BarChart3 },
          { id: 'content', label: 'Content', icon: Film },
          { id: 'monetization', label: 'Monetization', icon: DollarSign },
          { id: 'promotions', label: 'Promotions', icon: TrendingUp },
        ] as const).map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-1.5 h-9 px-4 rounded-full text-sm font-semibold whitespace-nowrap cursor-pointer ${
                tab === item.id ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900' : 'bg-neutral-100 dark:bg-neutral-800'
              }`}
            >
              <Icon className="w-4 h-4" />
              {item.label}
              {item.id === 'content' && activeJobsCount > 0 && (
                <span className="ml-0.5 px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold tabular-nums leading-none">
                  {activeJobsCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Inline YouTube Studio–style upload queue (never floats over other pages) */}
      <StudioUploadsPanel onNavigate={onNavigate} />

      {tab === 'overview' && (
        <StudioAnalyticsTab
          ownerUid={user.uid}
          videos={myVideos}
          subscribersCount={myChannel?.subscribersCount ?? 0}
          serverWatchHours={watchHours}
          totalBytes={stats.totalBytes}
          lang={lang}
          onNavigate={onNavigate}
        />
      )}

      {tab === 'content' && (
        <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] overflow-hidden">
          <input
            ref={thumbFileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              const target = pendingThumbVideoRef.current;
              if (f && target) {
                void handleReplaceThumbnail(target, f);
              }
            }}
          />

          {myVideos.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <Film className="w-10 h-10 text-neutral-400 mx-auto" />
              <p className="text-sm text-neutral-500">
                {lang === 'bn' ? 'এখনো কোনো ভিডিও আপলোড করা হয়নি।' : 'No videos uploaded yet.'}
              </p>
              <button
                type="button"
                onClick={() => onNavigate('/upload')}
                className="h-9 px-5 rounded-full bg-rose-600 text-white text-xs font-semibold cursor-pointer"
              >
                {tr('upload')}
              </button>
            </div>
          ) : (
            <>
              {/* Mobile card layout so Edit / Thumbnail / Delete are always reachable */}
              <div className="md:hidden divide-y divide-neutral-100 dark:divide-neutral-800">
                {myVideos.map((v) => {
                  const isThumbBusy = uploadingThumbId === v.videoId;
                  return (
                    <div key={v.videoId} className="p-3.5 space-y-3">
                      <div className="flex gap-3">
                        <button
                          type="button"
                          disabled={isThumbBusy}
                          onClick={() => openQuickThumbPicker(v)}
                          title={lang === 'bn' ? 'থাম্বনেইল পরিবর্তন করুন' : 'Change thumbnail'}
                          className="relative w-28 aspect-video rounded-lg overflow-hidden bg-neutral-200 dark:bg-neutral-800 shrink-0 cursor-pointer disabled:opacity-60"
                        >
                          {v.thumbnailUrl ? (
                            <img src={v.thumbnailUrl} alt={v.title} className="w-full h-full object-cover" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-neutral-400">
                              <Film className="w-5 h-5" />
                            </div>
                          )}
                          {isThumbBusy && (
                            <span className="absolute inset-0 bg-black/55 flex items-center justify-center text-white">
                              <Loader2 className="w-4 h-4 animate-spin" />
                            </span>
                          )}
                        </button>
                        <div className="min-w-0 flex-1 space-y-1">
                          <button
                            type="button"
                            onClick={() =>
                              onNavigate(
                                v.isShort
                                  ? `/shorts?id=${encodeURIComponent(v.videoId)}`
                                  : `/watch/${encodeURIComponent(v.videoId)}`
                              )
                            }
                            className="text-left font-semibold text-sm line-clamp-2 leading-snug hover:text-rose-600 cursor-pointer"
                          >
                            {v.title}
                          </button>
                          <p className="text-[11px] text-neutral-500 flex items-center gap-1.5 flex-wrap">
                            <span className="capitalize font-semibold">{v.visibility}</span>
                            <span>·</span>
                            <span>{v.views} {lang === 'bn' ? 'ভিউ' : 'views'}</span>
                            <span>·</span>
                            <span>{formatRelativeTime(v.createdAtMs, lang)}</span>
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingVideo(v)}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-xl bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 text-xs font-semibold cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>{lang === 'bn' ? 'এডিট করুন' : 'Edit'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={isThumbBusy}
                          onClick={() => openQuickThumbPicker(v)}
                          className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-xl border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-xs font-semibold cursor-pointer disabled:opacity-60"
                        >
                          {isThumbBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <ImagePlus className="w-3.5 h-3.5 text-rose-600" />
                          )}
                          <span>{lang === 'bn' ? 'থাম্বনেইল' : 'Thumb'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteVideo(v)}
                          title={tr('delete')}
                          className="h-9 w-9 rounded-xl bg-rose-50 dark:bg-rose-950/30 text-rose-600 inline-flex items-center justify-center shrink-0 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop table layout */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-sm text-left min-w-[720px]">
                  <thead className="border-b border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500 uppercase">
                    <tr>
                      <th className="p-3.5">{lang === 'bn' ? 'থাম্বনেইল' : 'Thumbnail'}</th>
                      <th className="p-3.5">{lang === 'bn' ? 'ভিডিও' : 'Video'}</th>
                      <th className="p-3.5">{lang === 'bn' ? 'দৃশ্যমানতা' : 'Visibility'}</th>
                      <th className="p-3.5">{lang === 'bn' ? 'ভিউ' : 'Views'}</th>
                      <th className="p-3.5">{lang === 'bn' ? 'আপলোড' : 'Uploaded'}</th>
                      <th className="p-3.5 text-right">{lang === 'bn' ? 'অ্যাকশন' : 'Actions'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                    {myVideos.map((v) => {
                      const isThumbBusy = uploadingThumbId === v.videoId;
                      return (
                        <tr key={v.videoId}>
                          <td className="p-3.5">
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={isThumbBusy}
                                onClick={() => openQuickThumbPicker(v)}
                                title={lang === 'bn' ? 'থাম্বনেইল পরিবর্তন করুন' : 'Change thumbnail'}
                                className="relative w-24 aspect-video rounded-lg overflow-hidden bg-neutral-200 dark:bg-neutral-800 shrink-0 cursor-pointer group disabled:opacity-60"
                              >
                                {v.thumbnailUrl ? (
                                  <img src={v.thumbnailUrl} alt={v.title} className="w-full h-full object-cover" />
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center text-neutral-400">
                                    <Film className="w-5 h-5" />
                                  </div>
                                )}
                                <span className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white">
                                  {isThumbBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImagePlus className="w-4 h-4" />}
                                </span>
                              </button>
                              <button
                                type="button"
                                disabled={isThumbBusy}
                                onClick={() => openQuickThumbPicker(v)}
                                className="inline-flex items-center gap-1 h-7 px-2 rounded-lg border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-[11px] font-semibold whitespace-nowrap cursor-pointer disabled:opacity-60"
                              >
                                {isThumbBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <ImagePlus className="w-3 h-3 text-rose-600" />}
                                <span>{v.thumbnailUrl ? (lang === 'bn' ? 'বদলান' : 'Change') : (lang === 'bn' ? 'আপলোড' : 'Upload')}</span>
                              </button>
                            </div>
                          </td>
                          <td className="p-3.5 max-w-xs">
                            <button
                              type="button"
                              onClick={() =>
                                onNavigate(
                                  v.isShort
                                    ? `/shorts?id=${encodeURIComponent(v.videoId)}`
                                    : `/watch/${encodeURIComponent(v.videoId)}`
                                )
                              }
                              className="text-left block max-w-full cursor-pointer group"
                            >
                              <p className="font-semibold truncate group-hover:text-rose-600">{v.title}</p>
                              {v.description && (
                                <p className="text-xs text-neutral-500 truncate mt-0.5">{v.description}</p>
                              )}
                            </button>
                          </td>
                          <td className="p-3.5">
                            <span className="capitalize text-xs font-semibold">{v.visibility}</span>
                          </td>
                          <td className="p-3.5 font-mono text-xs">{v.views}</td>
                          <td className="p-3.5 text-xs text-neutral-500 whitespace-nowrap">{formatRelativeTime(v.createdAtMs, lang)}</td>
                          <td className="p-3.5 text-right space-x-2 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setEditingVideo(v)}
                              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-xs font-semibold cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                              <span>{tr('edit')}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteVideo(v)}
                              title={tr('delete')}
                              className="h-8 px-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/30 text-rose-600 inline-flex items-center cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {tab === 'monetization' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] p-5 space-y-4">
            <h2 className="font-bold">
              {lang === 'bn' ? 'মনিটাইজেশন যোগ্যতা (Partner Eligibility)' : 'Partner Eligibility'}
            </h2>
            <p className="text-xs text-neutral-500">
              {lang === 'bn'
                ? `প্ল্যাটফর্ম কমিশন: ${policy.platformCommissionPct}% · প্রতি ভিউ কাউন্ট হতে কমপক্ষে ${policy.minViewSeconds} সেকেন্ড ভিডিও দেখতে হবে।`
                : `Platform commission: ${policy.platformCommissionPct}% · Minimum ${policy.minViewSeconds}s real watch time required per view.`}
            </p>

            {!policy.enabled && (
              <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200 p-3 text-xs font-medium">
                {lang === 'bn'
                  ? 'সুপার এডমিন বর্তমানে মনিটাইজেশন প্রোগ্রাম সাময়িকভাবে বন্ধ রেখেছেন।'
                  : 'Monetization program is currently paused by Super Admin.'}
              </div>
            )}

            {policy.requireZeroStrikes && totalStrikes > 0 && (
              <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 p-3 text-xs font-medium">
                {lang === 'bn'
                  ? `সতর্কতা: আপনার চ্যানেলে ${totalStrikes}টি স্ট্রাইক রয়েছে (কপিরাইট: ${monoStatus?.strikes.copyrightStrikes ?? 0}, নিরাপত্তা: ${monoStatus?.strikes.safetyStrikes ?? 0})। স্ট্রাইক মুক্ত না হলে মনিটাইজেশন চালু হবে না।`
                  : `Warning: Your channel has ${totalStrikes} active strike(s) (Copyright: ${monoStatus?.strikes.copyrightStrikes ?? 0}, Safety: ${monoStatus?.strikes.safetyStrikes ?? 0}).`}
              </div>
            )}

            <div className="space-y-3 text-sm">
              {eligibilityChecks.map((check) => {
                const pct =
                  check.target > 0
                    ? Math.min(100, Math.round((check.current / check.target) * 100))
                    : 100;
                return (
                  <div key={check.label}>
                    <div className="flex justify-between text-xs mb-1 gap-2">
                      <span className="truncate font-medium">
                        {check.label} ({check.current.toLocaleString()} / {check.target.toLocaleString()}
                        {check.unit ? ` ${check.unit}` : ''})
                      </span>
                      <span className={`font-mono shrink-0 ${check.passed ? 'text-emerald-600 font-bold' : ''}`}>
                        {pct}%
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-neutral-200 dark:bg-neutral-800 overflow-hidden">
                      <div
                        className={`h-full transition-all ${check.passed ? 'bg-emerald-500' : 'bg-rose-600'}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}

              {policy.requireZeroStrikes && (
                <div className="flex items-center justify-between text-xs pt-1 border-t border-neutral-100 dark:border-neutral-800">
                  <span className="font-medium">
                    {lang === 'bn' ? 'কপিরাইট ও সেফটি স্ট্রাইক মুক্ত' : 'Zero Active Strikes'}
                  </span>
                  <span className={`font-semibold ${strikesOk ? 'text-emerald-600' : 'text-rose-600'}`}>
                    {strikesOk
                      ? lang === 'bn'
                        ? 'সফল (০ স্ট্রাইক)'
                        : 'Passed (0)'
                      : `${totalStrikes} strike(s)`}
                  </span>
                </div>
              )}
            </div>

            <p className={`text-xs font-semibold ${eligible ? 'text-emerald-600' : 'text-neutral-500'}`}>
              {eligible
                ? lang === 'bn'
                  ? 'অভিনন্দন! আপনার চ্যানেল TWING BOX মনিটাইজেশনের সব শর্ত পূরণ করেছে।'
                  : 'Congratulations! Your channel meets all monetization requirements.'
                : lang === 'bn'
                  ? 'সব শর্ত পূরণ করতে নিয়মিত মৌলিক ভিডিও আপলোড করুন।'
                  : 'Keep uploading original content to meet all monetization requirements.'}
            </p>
            <p className="text-[11px] text-neutral-400">
              Commission rate ref: {settings.platformCommissionPct}% · Policy controlled dynamically by Super Admin.
            </p>
          </div>

          <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] p-5 space-y-4">
            <h2 className="font-bold">Withdrawal Requests</h2>
            <form onSubmit={handleRequestPayout} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  required
                  value={amountUsd}
                  onChange={(e) => setAmountUsd(e.target.value)}
                  placeholder="Amount (USD)"
                  className="h-10 px-3 rounded-xl bg-neutral-100 dark:bg-neutral-900 text-sm"
                />
                <select value={method} onChange={(e) => setMethod(e.target.value)} className="h-10 px-3 rounded-xl bg-neutral-100 dark:bg-neutral-900 text-sm">
                  <option>Bank transfer</option>
                  <option>bKash</option>
                  <option>Nagad</option>
                  <option>Payoneer</option>
                </select>
              </div>
              <input
                type="text"
                value={accountNote}
                onChange={(e) => setAccountNote(e.target.value)}
                placeholder="Account reference note (avoid sensitive passwords)"
                maxLength={200}
                className="w-full h-10 px-3 rounded-xl bg-neutral-100 dark:bg-neutral-900 text-sm"
              />
              <button type="submit" disabled={submittingPayout} className="h-10 px-5 rounded-xl bg-rose-600 text-white text-sm font-semibold cursor-pointer disabled:opacity-60">
                Submit request
              </button>
            </form>

            <div className="divide-y divide-neutral-100 dark:divide-neutral-800 pt-2">
              {payouts.length === 0 ? (
                <p className="text-xs text-neutral-500">No payout requests yet.</p>
              ) : (
                payouts.map((p) => (
                  <div key={p.requestId} className="py-2.5 flex items-center justify-between text-xs">
                    <div>
                      <p className="font-semibold">${p.amountUsd.toFixed(2)} · {p.method}</p>
                      <p className="text-neutral-500">{formatRelativeTime(p.createdAtMs, lang)}</p>
                    </div>
                    <span className={`uppercase font-bold ${p.status === 'approved' ? 'text-emerald-600' : p.status === 'rejected' ? 'text-rose-600' : 'text-amber-600'}`}>
                      {p.status}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'promotions' && (
        <StudioPromotionsTab
          myVideos={myVideos}
          channelName={myChannel?.name || user.displayName || 'Creator'}
        />
      )}

      {confirmDeleteVideo && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#1a1a1a] border border-neutral-200 dark:border-neutral-800 p-5 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <h2 className="font-bold text-base">Delete video?</h2>
                <p className="text-xs text-neutral-500">
                  This will permanently remove <span className="font-semibold text-neutral-800 dark:text-neutral-200">{confirmDeleteVideo.title}</span> from TWING BOX. This cannot be undone.
                </p>
              </div>
              <button
                type="button"
                onClick={() => !deletingVideo && setConfirmDeleteVideo(null)}
                className="p-1 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deletingVideo}
                onClick={() => setConfirmDeleteVideo(null)}
                className="h-9 px-4 rounded-xl bg-neutral-100 dark:bg-neutral-800 text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingVideo}
                onClick={async () => {
                  setDeletingVideo(true);
                  try {
                    await deleteVideoRecord(confirmDeleteVideo);
                    setMyVideos((prev) => prev.filter((x) => x.videoId !== confirmDeleteVideo.videoId));
                    setConfirmDeleteVideo(null);
                  } finally {
                    setDeletingVideo(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {deletingVideo ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                <span>Delete permanently</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {editingVideo && (
        <VideoEditModal
          video={editingVideo}
          onClose={() => setEditingVideo(null)}
          onSaved={(updated) => {
            setMyVideos((prev) =>
              prev.map((x) => (x.videoId === updated.videoId ? updated : x))
            );
          }}
        />
      )}
    </div>
  );
};
