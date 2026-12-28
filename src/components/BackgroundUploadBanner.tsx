import React from 'react';
import { AlertCircle, CheckCircle2, Film, Loader2, Play, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useUploadManager } from '../context/UploadContext';
import { formatBytes } from '../lib/format';

interface BackgroundUploadBannerProps {
  currentPath: string;
  onNavigate: (to: string) => void;
}

export const BackgroundUploadBanner: React.FC<BackgroundUploadBannerProps> = ({
  currentPath,
  onNavigate,
}) => {
  const { lang } = useApp();
  const { jobs, cancelUpload, dismissJob } = useUploadManager();
  const isBn = lang === 'bn';

  if (jobs.length === 0) return null;

  // Hide on /admin to keep the admin console uncluttered unless a job is actively uploading
  const visibleJobs = currentPath.startsWith('/admin')
    ? jobs.filter((j) => j.status === 'uploading' || j.status === 'processing')
    : jobs.slice(0, 2);

  if (visibleJobs.length === 0) return null;

  return (
    <div
      className="fixed top-[62px] right-3 left-3 sm:left-auto sm:w-[344px] z-40 flex flex-col gap-2 pointer-events-none"
      aria-live="polite"
    >
      {visibleJobs.map((job) => {
        const isActive = job.status === 'uploading' || job.status === 'processing';
        const isDone = job.status === 'done';
        const isError = job.status === 'error';
        const speedLabel = job.speedBps > 0 ? `${formatBytes(job.speedBps)}/s` : '';
        const etaLabel =
          job.etaSec && job.etaSec > 0
            ? job.etaSec >= 60
              ? `~${Math.ceil(job.etaSec / 60)}m`
              : `~${job.etaSec}s`
            : '';

        return (
          <div
            key={job.id}
            className="pointer-events-auto rounded-2xl bg-white/95 dark:bg-[#17171a]/95 backdrop-blur-md border border-neutral-200 dark:border-white/10 shadow-xl p-3 flex items-center gap-3 animate-cs-fade"
          >
            {/* Mini thumbnail */}
            <div className="relative w-12 h-12 rounded-xl overflow-hidden bg-neutral-900 shrink-0 flex items-center justify-center">
              {job.thumbPreviewUrl ? (
                <img src={job.thumbPreviewUrl} alt="" className="w-full h-full object-cover" />
              ) : (
                <Film className="w-5 h-5 text-white/70" />
              )}
              {isActive && (
                <div className="absolute inset-0 bg-black/45 flex items-center justify-center">
                  <Loader2 className="w-4 h-4 text-white animate-spin" />
                </div>
              )}
              {isDone && (
                <div className="absolute inset-0 bg-emerald-600/75 flex items-center justify-center">
                  <CheckCircle2 className="w-5 h-5 text-white" />
                </div>
              )}
              {isError && (
                <div className="absolute inset-0 bg-rose-600/80 flex items-center justify-center">
                  <AlertCircle className="w-5 h-5 text-white" />
                </div>
              )}
            </div>

            {/* Info & Progress */}
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-neutral-900 dark:text-white truncate">{job.title}</p>
                {isActive && (
                  <span className="font-mono text-[11px] font-bold text-rose-600 dark:text-rose-400 tabular-nums shrink-0">
                    {job.progressPct}%
                  </span>
                )}
              </div>

              {isActive ? (
                <>
                  <div className="mt-1.5 h-1.5 rounded-full bg-neutral-200 dark:bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-rose-600 transition-all duration-150"
                      style={{ width: `${job.progressPct}%` }}
                    />
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-1 text-[10px] text-neutral-500 dark:text-neutral-400 font-mono tabular-nums">
                    <span className="truncate font-sans">
                      {job.status === 'processing'
                        ? job.stage
                        : `${formatBytes(job.loadedBytes)} / ${formatBytes(job.totalBytes)}`}
                    </span>
                    <span className="shrink-0 ml-1 inline-flex items-center gap-1">
                      {speedLabel && <span>{speedLabel}</span>}
                      {etaLabel && <span className="text-neutral-400">· {etaLabel}</span>}
                    </span>
                  </div>
                  {job.warning && (
                    <p className="mt-0.5 text-[10px] text-amber-600 dark:text-amber-400 truncate">
                      {isBn ? 'সার্ভার রিলে চলছে — দ্রুত আপলোডে R2 CORS চালু করুন' : job.warning}
                    </p>
                  )}
                </>
              ) : isDone ? (
                <div className="mt-1 flex items-center justify-between gap-2">
                  <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium truncate">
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
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 text-[10px] font-bold shrink-0 cursor-pointer hover:opacity-90"
                    >
                      <Play className="w-2.5 h-2.5" fill="currentColor" />
                      {isBn ? 'দেখুন' : 'Watch'}
                    </button>
                  )}
                </div>
              ) : (
                <p className="mt-0.5 text-[11px] text-rose-600 dark:text-rose-400 line-clamp-2 leading-snug">
                  {job.error || job.stage}
                </p>
              )}
            </div>

            {/* Cancel / Dismiss button */}
            <button
              type="button"
              onClick={() => (isActive ? cancelUpload(job.id) : dismissJob(job.id))}
              title={isActive ? (isBn ? 'বাতিল করুন' : 'Cancel upload') : isBn ? 'বন্ধ করুন' : 'Dismiss'}
              aria-label={isActive ? 'Cancel upload' : 'Dismiss'}
              className="w-7 h-7 rounded-full hover:bg-neutral-100 dark:hover:bg-white/10 text-neutral-500 dark:text-neutral-400 flex items-center justify-center shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
