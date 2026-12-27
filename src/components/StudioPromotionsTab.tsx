import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Pause,
  Play,
  ShieldCheck,
  TrendingUp,
  Users,
  Video,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatRelativeTime } from '../lib/format';
import {
  createPromotion,
  fetchMyPromotions,
  fetchPromotionConfig,
  PROMOTION_PACKAGES,
  type PromotionCampaign,
  type PromotionGoal,
  type PromotionPackage,
  type PromotionPackageId,
  type PromotionPaymentConfig,
  type PromotionPaymentMethod,
  toggleMyPromotion,
} from '../lib/promotionsApi';
import type { VideoRecord } from '../types/media';

interface Props {
  myVideos: VideoRecord[];
  channelName: string;
}

const STATUS_STYLE: Record<PromotionCampaign['status'], { label: string; labelBn: string; cls: string }> = {
  pending: {
    label: 'Pending Review',
    labelBn: 'রিভিউ পেন্ডিং',
    cls: 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40',
  },
  active: {
    label: 'Active',
    labelBn: 'চালু',
    cls: 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40',
  },
  paused: {
    label: 'Paused',
    labelBn: 'বিরতিতে',
    cls: 'text-neutral-700 dark:text-neutral-300 bg-neutral-100 dark:bg-neutral-800',
  },
  completed: {
    label: 'Completed',
    labelBn: 'সম্পন্ন',
    cls: 'text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/40',
  },
  rejected: {
    label: 'Rejected',
    labelBn: 'বাতিল',
    cls: 'text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40',
  },
};

export const StudioPromotionsTab: React.FC<Props> = ({ myVideos, channelName }) => {
  const { notify, lang } = useApp();
  const bn = lang === 'bn';

  const publicVideos = useMemo(
    () => myVideos.filter((v) => v.visibility === 'public'),
    [myVideos]
  );

  const [config, setConfig] = useState<PromotionPaymentConfig>({
    enabled: true,
    bkashNumber: '',
    nagadNumber: '',
    rocketNumber: '',
    updatedAtMs: 0,
  });
  const [packages, setPackages] = useState<PromotionPackage[]>(PROMOTION_PACKAGES);
  const [campaigns, setCampaigns] = useState<PromotionCampaign[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const [goal, setGoal] = useState<PromotionGoal>('video_views');
  const [targetVideoId, setTargetVideoId] = useState('');
  const [packageId, setPackageId] = useState<PromotionPackageId>('starter');
  const [paymentMethod, setPaymentMethod] = useState<PromotionPaymentMethod>('bkash');
  const [senderPhone, setSenderPhone] = useState('');
  const [trxId, setTrxId] = useState('');

  useEffect(() => {
    if (!targetVideoId && publicVideos.length > 0) {
      setTargetVideoId(publicVideos[0].videoId);
    }
  }, [publicVideos, targetVideoId]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([
      fetchPromotionConfig().catch(() => null),
      fetchMyPromotions().catch(() => [] as PromotionCampaign[]),
    ])
      .then(([cfgRes, list]) => {
        if (!active) return;
        if (cfgRes) {
          setConfig(cfgRes.config);
          if (Array.isArray(cfgRes.packages) && cfgRes.packages.length > 0) {
            setPackages(cfgRes.packages);
          }
        }
        setCampaigns(list);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const selectedPkg = useMemo(
    () => packages.find((p) => p.id === packageId) || packages[0],
    [packages, packageId]
  );

  const receiverNumber =
    paymentMethod === 'bkash'
      ? config.bkashNumber
      : paymentMethod === 'nagad'
        ? config.nagadNumber
        : config.rocketNumber;

  const copyNumber = async (num: string) => {
    if (!num) return;
    try {
      await navigator.clipboard.writeText(num);
      notify(bn ? 'নাম্বার কপি হয়েছে' : 'Number copied', 'success');
    } catch {
      notify(bn ? 'কপি করা যায়নি' : 'Could not copy number', 'error');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!config.enabled) {
      notify(bn ? 'প্রমোশন বর্তমানে বন্ধ আছে' : 'Promotions are temporarily paused.', 'info');
      return;
    }
    const chosenVideo = publicVideos.find((v) => v.videoId === targetVideoId);
    if (goal === 'video_views' && !chosenVideo) {
      notify(
        bn ? 'প্রমোট করার জন্য একটি পাবলিক ভিডিও সিলেক্ট করুন' : 'Select one of your public videos to promote.',
        'error'
      );
      return;
    }
    if (!senderPhone.trim() || !trxId.trim()) {
      notify(
        bn ? 'প্রেরকের নাম্বার ও ট্রানজেকশন আইডি (TrxID) লিখুন' : 'Enter sender mobile number and TrxID.',
        'error'
      );
      return;
    }

    setSubmitting(true);
    try {
      const created = await createPromotion({
        goal,
        targetVideoId: chosenVideo?.videoId || '',
        targetVideoTitle: chosenVideo?.title || `${channelName} (Channel Growth)`,
        channelName,
        packageId,
        paymentMethod,
        senderPhone: senderPhone.trim(),
        trxId: trxId.trim(),
      });
      setCampaigns((prev) => [created, ...prev]);
      setSenderPhone('');
      setTrxId('');
      notify(
        bn
          ? 'প্রমোশন রিকোয়েস্ট জমা হয়েছে। অ্যাডমিন যাচাই করে চালু করবেন।'
          : 'Promotion submitted for review. It will start once approved.',
        'success'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to submit promotion.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggle = async (promoId: string) => {
    setTogglingId(promoId);
    try {
      const updated = await toggleMyPromotion(promoId);
      setCampaigns((prev) => prev.map((c) => (c.promoId === promoId ? updated : c)));
      notify(
        updated.status === 'active'
          ? bn ? 'ক্যাম্পেইন চালু হয়েছে' : 'Campaign resumed'
          : bn ? 'ক্যাম্পেইন বিরতিতে রাখা হয়েছে' : 'Campaign paused',
        'success'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to update campaign.', 'error');
    } finally {
      setTogglingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#141414] p-4 flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
        <div className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
          <p className="font-semibold text-neutral-900 dark:text-neutral-100">
            {bn ? 'প্রাইভেট অর্গানিক বুস্ট (Studio-Only)' : 'Private Organic Boost (Studio-Only)'}
          </p>
          <p>
            {bn
              ? 'এটি শুধু আপনার স্টুডিওতেই দেখা যাবে। দর্শকরা কখনো কোনো Sponsored বা Promoted ব্যাজ দেখবেন না — আপনার ভিডিও ও চ্যানেল স্বাভাবিকভাবেই ফিডের উপরে পৌঁছাবে।'
              : 'Visible only inside your Studio. Viewers never see any Sponsored or Promoted label — your video and channel rise naturally in feed ranking.'}
          </p>
        </div>
      </div>

      {!config.enabled && (
        <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200 p-3.5 text-xs font-medium">
          {bn
            ? 'নতুন প্রমোশন গ্রহণ বর্তমানে সাময়িকভাবে বন্ধ রয়েছে।'
            : 'New promotions are currently paused by the administrator.'}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-7 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] p-5 space-y-5"
        >
          <h2 className="font-bold text-base flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-rose-600" />
            {bn ? 'নতুন প্রমোশন চালু করুন' : 'Launch a Promotion'}
          </h2>

          {/* Goal selection */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-neutral-500 uppercase tracking-wide">
              {bn ? 'লক্ষ্য নির্বাচন করুন' : 'Campaign Goal'}
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {([
                {
                  id: 'video_views' as const,
                  title: bn ? 'ভিডিও ভিউ ও রিচ' : 'Video Views & Reach',
                  desc: bn ? 'নির্দিষ্ট একটি ভিডিও বেশি দর্শকের কাছে পৌঁছাবে' : 'Boost a specific video into top organic feeds',
                  icon: Video,
                },
                {
                  id: 'subscribers' as const,
                  title: bn ? 'চ্যানেল সাবস্ক্রাইবার' : 'Channel Subscribers',
                  desc: bn ? 'আপনার চ্যানেল ও ভিডিও বেশি মানুষের সামনে যাবে' : 'Grow subscribers across your channel videos',
                  icon: Users,
                },
              ]).map((item) => {
                const Icon = item.icon;
                const active = goal === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setGoal(item.id)}
                    className={`p-3.5 rounded-xl border text-left transition cursor-pointer ${
                      active
                        ? 'border-rose-600 bg-rose-50/70 dark:bg-rose-950/25'
                        : 'border-neutral-200 dark:border-neutral-800 hover:border-neutral-300 dark:hover:border-neutral-700'
                    }`}
                  >
                    <div className="flex items-center gap-2 font-semibold text-sm">
                      <Icon className={`w-4 h-4 ${active ? 'text-rose-600' : 'text-neutral-500'}`} />
                      {item.title}
                    </div>
                    <p className="text-[11px] text-neutral-500 mt-1">{item.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Video selector */}
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-neutral-500 uppercase tracking-wide">
              {goal === 'video_views'
                ? bn ? 'পাবলিক ভিডিও নির্বাচন করুন' : 'Select Public Video'
                : bn ? 'ফিচার্ড ভিডিও (ঐচ্ছিক)' : 'Featured Video (Optional)'}
            </label>
            {publicVideos.length === 0 ? (
              <p className="text-xs text-amber-600 dark:text-amber-400">
                {bn
                  ? 'আপনার এখনো কোনো পাবলিক ভিডিও নেই। আগে একটি ভিডিও পাবলিক হিসেবে আপলোড করুন।'
                  : 'You do not have any public videos yet. Publish a video first to boost it.'}
              </p>
            ) : (
              <select
                value={targetVideoId}
                onChange={(e) => setTargetVideoId(e.target.value)}
                required={goal === 'video_views'}
                className="w-full h-10 px-3 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 text-sm"
              >
                {goal === 'subscribers' && (
                  <option value="">{bn ? 'সব পাবলিক ভিডিও জুড়ে বুস্ট করুন' : 'Boost across all my public videos'}</option>
                )}
                {publicVideos.map((v) => (
                  <option key={v.videoId} value={v.videoId}>
                    {v.title} ({v.views.toLocaleString()} views)
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Package selector */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-neutral-500 uppercase tracking-wide">
              {bn ? 'প্যাকেজ নির্বাচন করুন' : 'Select Package'}
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {packages.map((pkg) => {
                const active = packageId === pkg.id;
                return (
                  <button
                    key={pkg.id}
                    type="button"
                    onClick={() => setPackageId(pkg.id)}
                    className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                      active
                        ? 'border-rose-600 bg-rose-50/70 dark:bg-rose-950/25'
                        : 'border-neutral-200 dark:border-neutral-800 hover:border-neutral-300 dark:hover:border-neutral-700'
                    }`}
                  >
                    <p className="text-xs font-bold uppercase tracking-wide text-neutral-500">{pkg.label}</p>
                    <p className="text-lg font-bold font-mono tabular-nums mt-0.5">৳{pkg.amountBdt.toLocaleString()}</p>
                    <p className="text-[11px] text-neutral-500 font-mono">
                      {pkg.targetImpressions.toLocaleString()} {bn ? 'ইম্প্রেশন' : 'impr.'}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Payment instructions */}
          <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/60 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
                {bn ? 'ম্যানুয়াল পেমেন্ট (BDT)' : 'Manual Payment (BDT)'}
              </span>
              <span className="text-sm font-bold font-mono text-rose-600">
                ৳{selectedPkg?.amountBdt.toLocaleString()}
              </span>
            </div>

            <div className="flex gap-2">
              {(['bkash', 'nagad', 'rocket'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setPaymentMethod(m)}
                  className={`flex-1 h-9 rounded-lg text-xs font-bold uppercase cursor-pointer transition ${
                    paymentMethod === m
                      ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900'
                      : 'bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700'
                  }`}
                >
                  {m === 'bkash' ? 'bKash' : m === 'nagad' ? 'Nagad' : 'Rocket'}
                </button>
              ))}
            </div>

            <div className="flex items-center justify-between gap-2 rounded-lg bg-white dark:bg-[#141414] border border-neutral-200 dark:border-neutral-800 px-3 py-2 text-xs">
              {receiverNumber ? (
                <>
                  <div>
                    <span className="text-neutral-500">
                      {bn ? 'Send Money করুন:' : 'Send Money to:'}{' '}
                    </span>
                    <strong className="font-mono text-sm tracking-wide">{receiverNumber}</strong>
                  </div>
                  <button
                    type="button"
                    onClick={() => void copyNumber(receiverNumber)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-neutral-100 dark:bg-neutral-800 font-semibold cursor-pointer"
                  >
                    <Copy className="w-3 h-3" /> {bn ? 'কপি' : 'Copy'}
                  </button>
                </>
              ) : (
                <span className="text-amber-600 dark:text-amber-400">
                  {bn
                    ? 'অ্যাডমিন এখনো এই মেথডের নাম্বার যোগ করেননি।'
                    : 'Payment number not configured by admin yet.'}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="tel"
                required
                value={senderPhone}
                onChange={(e) => setSenderPhone(e.target.value)}
                placeholder={bn ? 'যে নাম্বার থেকে টাকা পাঠিয়েছেন (01...)' : 'Sender phone (01XXXXXXXXX)'}
                className="h-10 px-3 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-[#141414] text-sm font-mono"
              />
              <input
                type="text"
                required
                value={trxId}
                onChange={(e) => setTrxId(e.target.value.toUpperCase())}
                placeholder={bn ? 'Transaction ID (TrxID)' : 'Transaction ID (TrxID)'}
                maxLength={32}
                className="h-10 px-3 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-[#141414] text-sm font-mono uppercase"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting || !config.enabled || (goal === 'video_views' && publicVideos.length === 0)}
            className="w-full h-11 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold transition cursor-pointer disabled:opacity-50"
          >
            {submitting
              ? bn ? 'জমা দেওয়া হচ্ছে...' : 'Submitting...'
              : bn ? `প্রমোশন রিকোয়েস্ট জমা দিন (৳${selectedPkg?.amountBdt.toLocaleString()})` : `Submit Promotion Request (৳${selectedPkg?.amountBdt.toLocaleString()})`}
          </button>
        </form>

        {/* My Campaigns list */}
        <div className="lg:col-span-5 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-base">
              {bn ? 'আমার ক্যাম্পেইনসমূহ' : 'My Campaigns'}
            </h2>
            <span className="text-xs font-mono text-neutral-500">{campaigns.length}</span>
          </div>

          {loading ? (
            <p className="text-xs text-neutral-500 py-8 text-center">
              {bn ? 'লোড হচ্ছে...' : 'Loading...'}
            </p>
          ) : campaigns.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <CheckCircle2 className="w-8 h-8 text-neutral-300 dark:text-neutral-700 mx-auto" />
              <p className="text-xs text-neutral-500">
                {bn
                  ? 'এখনো কোনো প্রমোশন ক্যাম্পেইন নেই।'
                  : 'No promotion campaigns submitted yet.'}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {campaigns.map((c) => {
                const st = STATUS_STYLE[c.status];
                const pct =
                  c.targetImpressions > 0
                    ? Math.min(100, Math.round((c.deliveredImpressions / c.targetImpressions) * 100))
                    : 0;
                return (
                  <div
                    key={c.promoId}
                    className="rounded-xl border border-neutral-200 dark:border-neutral-800 p-3.5 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold truncate">{c.targetVideoTitle}</p>
                        <p className="text-[11px] text-neutral-500">
                          {c.goal === 'subscribers'
                            ? bn ? 'সাবস্ক্রাইবার' : 'Subscribers'
                            : bn ? 'ভিডিও ভিউ' : 'Video Views'}
                          {' · '}
                          <span className="uppercase">{c.packageId}</span> · ৳{c.amountBdt.toLocaleString()} ·{' '}
                          {formatRelativeTime(c.createdAtMs, lang)}
                        </p>
                      </div>
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${st.cls}`}>
                        {bn ? st.labelBn : st.label}
                      </span>
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px] font-mono tabular-nums text-neutral-600 dark:text-neutral-400">
                        <span>
                          {c.deliveredImpressions.toLocaleString()} / {c.targetImpressions.toLocaleString()}{' '}
                          {bn ? 'ইম্প্রেশন' : 'impr.'}
                        </span>
                        <span>{pct}%</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-neutral-200 dark:bg-neutral-800 overflow-hidden">
                        <div
                          className={`h-full transition-all ${c.status === 'completed' ? 'bg-sky-500' : 'bg-rose-600'}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-neutral-500 pt-0.5">
                      <span className="font-mono tabular-nums">
                        {c.clicks.toLocaleString()} {bn ? 'ক্লিক' : 'clicks'}
                        {c.goal === 'subscribers' ? ` · +${c.subsGained} ${bn ? 'সাব' : 'subs'}` : ''}
                      </span>
                      <span className="font-mono">TrxID: {c.trxId}</span>
                    </div>

                    {c.adminNote && (
                      <p className="text-[11px] text-neutral-600 dark:text-neutral-300 bg-neutral-50 dark:bg-neutral-900 rounded-lg px-2.5 py-1.5">
                        {bn ? 'নোট:' : 'Note:'} {c.adminNote}
                      </p>
                    )}

                    {(c.status === 'active' || c.status === 'paused') && (
                      <div className="flex justify-end pt-1">
                        <button
                          type="button"
                          disabled={togglingId === c.promoId}
                          onClick={() => void handleToggle(c.promoId)}
                          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-neutral-100 dark:bg-neutral-800 text-xs font-semibold cursor-pointer disabled:opacity-50"
                        >
                          {c.status === 'active' ? (
                            <>
                              <Pause className="w-3.5 h-3.5" /> {bn ? 'বিরতি দিন' : 'Pause'}
                            </>
                          ) : (
                            <>
                              <Play className="w-3.5 h-3.5" /> {bn ? 'পুনরায় চালু' : 'Resume'}
                            </>
                          )}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
