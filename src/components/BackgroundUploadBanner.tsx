import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Film,
  Loader2,
  Play,
  RotateCcw,
  ShieldCheck,
  UploadCloud,
  WifiOff,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useUploadManager } from '../context/UploadContext';
import { formatBytes } from '../lib/format';

interface StudioUploadsPanelProps {
  onNavigate: (to: string) => void;
}

/**
 * YouTube Studio–style inline upload queue.
 * Rendered ONLY inside /studio — never floats over Home, Watch, or other pages.
 */
export const StudioUploadsPanel: React.FC<StudioUploadsPanelProps> = ({ onNavigate }) => {
  const { lang } = useApp();
  const { jobs, retryUpload, cancelUpload, dismissJob } = useUploadManager();
  const [brokenThumbs, setBrokenThumbs] = React.useState<Record<string, boolean>>({});
  const isBn = lang === 'bn';

  if (jobs.length === 0) return null;

  return (
    <section
      className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] overflow-hidden"
      aria-live="polite"
    >
      <div className="px-4 py-3 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-2 bg-neutral-50/70 dark:bg-neutral-900/40">
        <div className="flex items-center gap-2 min-w-0">
          <UploadCloud className="w-4 h-4 text-rose-600 shrink-0" />
          <h2 className="text-sm font-bold truncate">
            {isBn ? 'আপলোড কিউ (স্টুডিও)' : 'Studio Upload Queue'}
          </h2>
          <span className="px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-[11px] font-mono font-bold tabular-nums shrink-0">
            {jobs.length}
          </span>
        </div>
        <p className="text-[11px] text-neutral-500 hidden sm:block truncate">
          {isBn
            ? 'অন্য পেজে গেলেও বা ভিডিও দেখলেও আপলোড চলতে থাকবে'
            : 'Keeps running while you scroll, watch, or switch apps'}
        </p>
      </div>

      <div className="divide-y divide-neutral-100 dark:divide-neutral-800/80">
        {jobs.map((job) => {
          const isPaused = job.status === 'paused';
          const isActive = job.status === 'uploading' || isPaused || job.status === 'processing';
          const isDone = job.status === 'done';
          const isError = job.status === 'error';
          const speedLabel = !isPaused && job.speedBps > 0 ? `${formatBytes(job.speedBps)}/s` : '';
          const etaLabel =
            !isPaused && job.etaSec && job.etaSec > 0
              ? job.etaSec >= 60
                ? `~${Math.ceil(job.etaSec / 60)}m`
                : `~${job.etaSec}s`
              : '';

          return (
            <div key={job.id} className="p-3.5 sm:p-4 flex items-start gap-3">
              {/* Thumbnail preview */}
              <div className="relative w-20 sm:w-24 aspect-video rounded-xl overflow-hidden bg-neutral-900 shrink-0 flex items-center justify-center">
                {job.thumbPreviewUrl && !brokenThumbs[job.thumbPreviewUrl] ? (
                  <img
                    src={job.thumbPreviewUrl}
                    alt=""
                    onError={() =>
                      setBrokenThumbs((prev) =>
                        prev[job.thumbPreviewUrl] ? prev : { ...prev, [job.thumbPreviewUrl]: true }
                      )
                    }
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <Film className="w-5 h-5 text-white/70" />
                )}
                {isActive && !isPaused && (
                  <div className="absolute inset-0 bg-black/45 flex items-center justify-center">
                    <Loader2 className="w-4 h-4 text-white animate-spin" />
                  </div>
                )}
                {isPaused && (
                  <div className="absolute inset-0 bg-amber-600/80 flex items-center justify-center">
                    <WifiOff className="w-4 h-4 text-white" />
                  </div>
                )}
                {isDone && (
                  <div className="absolute inset-0 bg-emerald-600/80 flex items-center justify-center">
                    <CheckCircle2 className="w-5 h-5 text-white" />
                  </div>
                )}
                {isError && (
                  <div className="absolute inset-0 bg-rose-600/80 flex items-center justify-center">
                    <AlertCircle className="w-5 h-5 text-white" />
                  </div>
                )}
              </div>

              {/* Details & Progress */}
              <div className="flex-1 min-w-0 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-neutral-900 dark:text-white truncate">
                    {job.title}
                  </p>
                  {isActive && (
                    <span
                      className={`font-mono text-xs font-bold tabular-nums shrink-0 ${
                        isPaused
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {job.progressPct}%
                    </span>
                  )}
                </div>

                {isActive ? (
                  <>
                    <div className="h-2 rounded-full bg-neutral-200 dark:bg-white/10 overflow-hidden">
                      <div
                        className={`h-full transition-all duration-200 ${
                          isPaused ? 'bg-amber-500' : 'bg-rose-600'
                        }`}
                        style={{ width: `${job.progressPct}%` }}
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[11px] text-neutral-500 dark:text-neutral-400 font-mono tabular-nums">
                      <span className="font-sans truncate">
                        {job.status === 'processing'
                          ? job.stage
                          : `${formatBytes(job.loadedBytes)} / ${formatBytes(job.totalBytes)}`}
                      </span>
                      <span className="shrink-0">
                        {speedLabel}
                        {etaLabel ? ` · ${etaLabel}` : ''}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[10.5px]">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-medium ${
                          job.safetyCheck.state === 'pass'
                            ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                            : job.safetyCheck.state === 'block'
                              ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
                              : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300'
                        }`}
                      >
                        <ShieldCheck className="w-3 h-3" />
                        {isBn ? 'সেফটি: ' : 'Safety: '}
                        {job.safetyCheck.note}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-medium ${
                          job.copyrightCheck.state === 'pass'
                            ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                            : job.copyrightCheck.state === 'block'
                              ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
                              : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300'
                        }`}
                      >
                        {isBn ? 'কপিরাইট: ' : 'Copyright: '}
                        {job.copyrightCheck.note}
                      </span>
                    </div>
                    {job.statusNote ? (
                      <p className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
                        {job.statusNote}
                      </p>
                    ) : job.warning ? (
                      <p className="text-[11px] text-amber-600 dark:text-amber-400">
                        {isBn ? 'সার্ভার রিলে চলছে — দ্রুত আপলোডে R2 CORS চালু করুন' : job.warning}
                      </p>
                    ) : null}
                  </>
                ) : isDone ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    <p className="text-xs text-emerald-600 dark:text-emerald-400 font-semibold">
                      {job.stage}
                    </p>
                    {job.videoId && (
                      <button
                        type="button"
                        onClick={() => {
                          const target = job.isShort
                            ? `/shorts?id=${encodeURIComponent(job.videoId!)}`
                            : `/watch/${encodeURIComponent(job.videoId!)}`;
                          dismissJob(job.id);
                          onNavigate(target);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 text-xs font-bold shrink-0 cursor-pointer hover:opacity-90"
                      >
                        <Play className="w-3 h-3" fill="currentColor" />
                        {isBn ? 'ভিডিও দেখুন' : 'Watch'}
                      </button>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-rose-600 dark:text-rose-400 leading-snug">
                    {job.error || job.stage}
                  </p>
                )}
              </div>

              {/* Actions */}
              <div className="flex items-center gap-1 shrink-0">
                {isError && job.canRetry && (
                  <button
                    type="button"
                    onClick={() => retryUpload(job.id)}
                    title={isBn ? 'আবার চেষ্টা করুন' : 'Retry upload'}
                    aria-label="Retry upload"
                    className="w-8 h-8 rounded-full bg-rose-600 hover:bg-rose-700 text-white flex items-center justify-center cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => (isActive ? cancelUpload(job.id) : dismissJob(job.id))}
                  title={isActive ? (isBn ? 'বাতিল করুন' : 'Cancel upload') : isBn ? 'সরিয়ে দিন' : 'Dismiss'}
                  aria-label={isActive ? 'Cancel upload' : 'Dismiss'}
                  className="w-8 h-8 rounded-full hover:bg-neutral-100 dark:hover:bg-white/10 text-neutral-500 dark:text-neutral-400 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
