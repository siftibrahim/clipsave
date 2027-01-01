import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);

export interface VideoRendition {
  label: string;
  height: number;
  src: string;
  sizeBytes: number;
  objectKey?: string;
  localPath?: string;
}

export interface VideoQualityManifest {
  fileId: string;
  status: 'ready' | 'processing' | 'failed' | 'unavailable';
  originalSizeBytes: number;
  optimizedSizeBytes: number;
  savedPct: number;
  sourceWidth: number;
  sourceHeight: number;
  sourceShortEdge: number;
  updatedAt: string;
  renditions: VideoRendition[];
  error?: string;
}

interface ProbeResult {
  width: number;
  height: number;
  durationSec: number;
  videoCodec: string;
  hasAudio: boolean;
  fps: number;
}

interface R2Like {
  isConfigured: () => boolean;
  getPublicUrl: (objectKey: string) => string | null;
  putObjectFromFile: (params: { objectKey: string; filePath: string; mimeType: string }) => Promise<void>;
  downloadObjectToFile: (params: { objectKey: string; destPath: string }) => Promise<boolean>;
  getJsonObject: <T = unknown>(objectKey: string) => Promise<T | null>;
  putJsonObject: (objectKey: string, data: unknown) => Promise<void>;
}

interface OptimizeManifestEntry {
  fileId: string;
  kind: string;
  ext: string;
  mimeType: string;
  sizeBytes: number;
  storage?: 'local' | 'r2';
  objectKey?: string;
  publicUrl?: string;
}

const QUALITY_TIERS: { height: number; crf: number; maxrate: string; bufsize: string; audioBitrate: string }[] = [
  { height: 144, crf: 32, maxrate: '220k', bufsize: '440k', audioBitrate: '48k' },
  { height: 240, crf: 30, maxrate: '400k', bufsize: '800k', audioBitrate: '64k' },
  { height: 360, crf: 29, maxrate: '750k', bufsize: '1500k', audioBitrate: '80k' },
  { height: 480, crf: 28, maxrate: '1300k', bufsize: '2600k', audioBitrate: '96k' },
  { height: 720, crf: 27, maxrate: '2500k', bufsize: '5000k', audioBitrate: '128k' },
  { height: 1080, crf: 26, maxrate: '4500k', bufsize: '9000k', audioBitrate: '128k' },
];

const MAX_SOURCE_BYTES = 600 * 1024 * 1024; // 600 MB cap for automatic smart compression
const META_PREFIX = '_meta/qualities/';

function getBinaryCandidates(envKey: string, systemPaths: string[], npmFallback: () => string | null): string[] {
  const list: string[] = [];
  const fromEnv = String(process.env[envKey] || '').trim();
  if (fromEnv && fs.existsSync(fromEnv)) list.push(fromEnv);
  for (const candidate of systemPaths) {
    if (candidate.startsWith('/') ? fs.existsSync(candidate) : true) {
      if (!list.includes(candidate)) list.push(candidate);
    }
  }
  try {
    const bundled = npmFallback();
    if (bundled && fs.existsSync(bundled) && !list.includes(bundled)) {
      list.push(bundled);
    }
  } catch {
    // ignore optional npm binary resolution errors
  }
  return list;
}

async function resolveWorkingBinary(candidates: string[]): Promise<string | null> {
  for (const bin of candidates) {
    try {
      await execFileAsync(bin, ['-version'], { timeout: 5000 });
      return bin;
    } catch {
      // try next candidate
    }
  }
  return null;
}

export function createVideoOptimizer(opts: {
  r2Storage: R2Like;
  mediaVideoDir: string;
  getEntry: (fileId: string) => OptimizeManifestEntry | undefined;
  onPrimaryOptimized?: (fileId: string, newSizeBytes: number) => void;
}) {
  const { r2Storage, mediaVideoDir, getEntry, onPrimaryOptimized } = opts;

  const ffmpegCandidates = getBinaryCandidates('FFMPEG_PATH', ['/usr/bin/ffmpeg', '/usr/local/bin/ffmpeg', 'ffmpeg'], () => {
    const mod = require('ffmpeg-static') as string | { default?: string } | null;
    if (typeof mod === 'string') return mod;
    return mod?.default || null;
  });
  const ffprobeCandidates = getBinaryCandidates('FFPROBE_PATH', ['/usr/bin/ffprobe', '/usr/local/bin/ffprobe', 'ffprobe'], () => {
    const mod = require('ffprobe-static') as { path?: string; default?: { path?: string } } | null;
    return mod?.path || mod?.default?.path || null;
  });

  let ffmpegBin: string | null = ffmpegCandidates[0] || null;
  let ffprobeBin: string | null = ffprobeCandidates[0] || null;

  let binariesReadyPromise: Promise<boolean> | null = null;
  const ensureBinaries = (): Promise<boolean> => {
    if (!binariesReadyPromise) {
      binariesReadyPromise = Promise.all([
        resolveWorkingBinary(ffmpegCandidates),
        resolveWorkingBinary(ffprobeCandidates),
      ]).then(([foundFfmpeg, foundFfprobe]) => {
        ffmpegBin = foundFfmpeg;
        ffprobeBin = foundFfprobe;
        const ok = Boolean(foundFfmpeg && foundFfprobe);
        if (!ok) {
          console.warn('[video-optimize] ffmpeg/ffprobe not available in this runtime; skipping background transcoding.');
        } else {
          console.log(`[video-optimize] ready (ffmpeg=${foundFfmpeg}, ffprobe=${foundFfprobe})`);
        }
        return ok;
      });
    }
    return binariesReadyPromise;
  };

  const memoryCache = new Map<string, VideoQualityManifest>();
  const queuedIds = new Set<string>();
  const queue: string[] = [];
  let running = false;

  const metaObjectKey = (fileId: string) => `${META_PREFIX}${fileId}.json`;
  const localMetaPath = (fileId: string) => path.resolve(mediaVideoDir, `${fileId}.qualities.json`);
  const localRenditionPath = (fileId: string, height: number) => path.resolve(mediaVideoDir, `${fileId}_q${height}.mp4`);
  const r2RenditionKey = (fileId: string, height: number) => `videos/${fileId}/q_${height}.mp4`;

  const saveMeta = async (meta: VideoQualityManifest): Promise<void> => {
    memoryCache.set(meta.fileId, meta);
    if (r2Storage.isConfigured()) {
      await r2Storage.putJsonObject(metaObjectKey(meta.fileId), meta).catch(() => {});
    } else {
      try {
        fs.mkdirSync(mediaVideoDir, { recursive: true });
        fs.writeFileSync(localMetaPath(meta.fileId), JSON.stringify(meta));
      } catch {
        // ignore local write failure
      }
    }
  };

  const loadMeta = async (fileId: string): Promise<VideoQualityManifest | null> => {
    const cached = memoryCache.get(fileId);
    if (cached) return cached;

    if (r2Storage.isConfigured()) {
      const remote = await r2Storage.getJsonObject<VideoQualityManifest>(metaObjectKey(fileId));
      if (remote && remote.fileId === fileId) {
        memoryCache.set(fileId, remote);
        return remote;
      }
    } else {
      const lp = localMetaPath(fileId);
      if (fs.existsSync(lp)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(lp, 'utf8')) as VideoQualityManifest;
          if (parsed && parsed.fileId === fileId) {
            memoryCache.set(fileId, parsed);
            return parsed;
          }
        } catch {
          // ignore corrupted metadata
        }
      }
    }
    return null;
  };

  const probeVideo = async (filePath: string): Promise<ProbeResult | null> => {
    if (!ffprobeBin) return null;
    try {
      const { stdout } = await execFileAsync(
        ffprobeBin,
        ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', filePath],
        { timeout: 25_000, maxBuffer: 4 * 1024 * 1024 }
      );
      const parsed = JSON.parse(stdout) as {
        streams?: {
          codec_type?: string;
          codec_name?: string;
          width?: number;
          height?: number;
          avg_frame_rate?: string;
          r_frame_rate?: string;
        }[];
        format?: { duration?: string };
      };
      const vStream = (parsed.streams || []).find((s) => s.codec_type === 'video');
      if (!vStream) return null;
      const aStream = (parsed.streams || []).find((s) => s.codec_type === 'audio');
      const parseFps = (raw?: string): number => {
        if (!raw) return 0;
        const parts = String(raw).split('/');
        if (parts.length === 2) {
          const n = Number(parts[0]);
          const d = Number(parts[1]);
          if (Number.isFinite(n) && Number.isFinite(d) && d > 0) return n / d;
        }
        const single = Number(raw);
        return Number.isFinite(single) ? single : 0;
      };
      const detectedFps = parseFps(vStream.avg_frame_rate) || parseFps(vStream.r_frame_rate) || 30;
      return {
        width: Number(vStream.width || 0),
        height: Number(vStream.height || 0),
        durationSec: Number(parsed.format?.duration || 0) || 0,
        videoCodec: String(vStream.codec_name || '').toLowerCase(),
        hasAudio: Boolean(aStream),
        fps: detectedFps,
      };
    } catch {
      return null;
    }
  };

  const computeSmartPrimaryPlan = (probe: ProbeResult, originalSizeBytes: number) => {
    const shortEdge = Math.min(probe.width, probe.height);
    const dur = Math.max(1, probe.durationSec || 0);
    const MB = 1024 * 1024;
    const targetBytes =
      originalSizeBytes <= 8 * MB
        ? Math.max(1.5 * MB, originalSizeBytes * 0.7)
        : Math.min(18 * MB, Math.max(4 * MB, originalSizeBytes * 0.25));

    const audioKbps = targetBytes <= 10 * MB || dur > 300 ? 64 : 96;
    const totalBudgetKbps = (targetBytes * 8) / 1000 / dur;
    const rawVideoKbps = Math.floor(totalBudgetKbps - (probe.hasAudio ? audioKbps : 0));

    // Quality floor so very long videos stay clear and watchable instead of blurry
    const videoKbps = Math.max(220, Math.min(1800, Number.isFinite(rawVideoKbps) ? rawVideoKbps : 900));
    const maxShortEdge =
      videoKbps >= 900 ? 720 : videoKbps >= 450 ? 480 : 360;
    const primaryCap = Math.min(shortEdge, maxShortEdge);
    const crf = originalSizeBytes > 20 * MB ? 28 : 27;
    const capFps = probe.fps > 31;
    const vf = `${buildScaleFilter(probe.width, probe.height, primaryCap)}${capFps ? ',fps=30' : ''}`;

    return {
      primaryCap,
      vf,
      crf,
      maxrateKbps: videoKbps,
      bufsizeKbps: videoKbps * 2,
      audioKbps,
    };
  };

  const buildScaleFilter = (width: number, height: number, targetShortEdge: number): string => {
    // Keep exact aspect ratio for both landscape (16:9) and portrait (9:16) videos with even pixel dimensions
    if (width >= height) {
      return `scale=-2:${targetShortEdge}`;
    }
    return `scale=${targetShortEdge}:-2`;
  };

  const runFfmpeg = async (args: string[], timeoutMs = 600_000): Promise<void> => {
    if (!ffmpegBin) throw new Error('ffmpeg unavailable');
    await execFileAsync(ffmpegBin, ['-y', '-hide_banner', '-loglevel', 'error', ...args], {
      timeout: timeoutMs,
      maxBuffer: 2 * 1024 * 1024,
    });
  };

  const processFile = async (fileId: string): Promise<void> => {
    const okBins = await ensureBinaries();
    const entry = getEntry(fileId);
    if (!entry || entry.kind !== 'video') return;

    if (!okBins) {
      memoryCache.set(fileId, {
        fileId,
        status: 'unavailable',
        originalSizeBytes: entry.sizeBytes,
        optimizedSizeBytes: entry.sizeBytes,
        savedPct: 0,
        sourceWidth: 0,
        sourceHeight: 0,
        sourceShortEdge: 0,
        updatedAt: new Date().toISOString(),
        renditions: [],
      });
      return;
    }

    if (entry.sizeBytes > MAX_SOURCE_BYTES) {
      return;
    }

    const workDir = fs.mkdtempSync(path.join(os.tmpdir(), `twingbox-opt-${fileId.slice(0, 12)}-`));
    const inputPath = path.join(workDir, `input.${entry.ext || 'mp4'}`);

    try {
      const processingMeta: VideoQualityManifest = {
        fileId,
        status: 'processing',
        originalSizeBytes: entry.sizeBytes,
        optimizedSizeBytes: entry.sizeBytes,
        savedPct: 0,
        sourceWidth: 0,
        sourceHeight: 0,
        sourceShortEdge: 0,
        updatedAt: new Date().toISOString(),
        renditions: [],
      };
      memoryCache.set(fileId, processingMeta);

      // 1. Acquire source video
      if (entry.storage === 'r2' && entry.objectKey) {
        const downloaded = await r2Storage.downloadObjectToFile({
          objectKey: entry.objectKey,
          destPath: inputPath,
        });
        if (!downloaded || !fs.existsSync(inputPath)) {
          throw new Error('Could not download source video from R2.');
        }
      } else {
        const localSrc = path.resolve(mediaVideoDir, `${entry.fileId}.${entry.ext}`);
        if (!fs.existsSync(localSrc)) {
          throw new Error('Local source video missing.');
        }
        fs.copyFileSync(localSrc, inputPath);
      }

      const originalSize = fs.statSync(inputPath).size;
      const probe = await probeVideo(inputPath);
      if (!probe || probe.width <= 0 || probe.height <= 0) {
        throw new Error('Could not probe video stream.');
      }

      const shortEdge = Math.min(probe.width, probe.height);
      const isPortrait = probe.height > probe.width;

      // 2. Smart full-duration adaptive compression (targets ~1-18 MB while keeping crisp quality and ZERO cuts)
      let optimizedSize = originalSize;
      const plan = computeSmartPrimaryPlan(probe, originalSize);
      const optimizedPath = path.join(workDir, 'primary_opt.mp4');
      const primaryAudioArgs = probe.hasAudio
        ? ['-c:a', 'aac', '-b:a', `${plan.audioKbps}k`, '-ac', '2', '-ar', '44100']
        : ['-an'];

      await runFfmpeg([
        '-i',
        inputPath,
        '-vf',
        plan.vf,
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        String(plan.crf),
        '-maxrate',
        `${plan.maxrateKbps}k`,
        '-bufsize',
        `${plan.bufsizeKbps}k`,
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart',
        ...primaryAudioArgs,
        optimizedPath,
      ]);

      const optStat = fs.existsSync(optimizedPath) ? fs.statSync(optimizedPath).size : 0;
      const needsFormatUpgrade = entry.ext.toLowerCase() !== 'mp4' || probe.videoCodec !== 'h264';

      if (optStat > 0 && (optStat < originalSize * 0.95 || (needsFormatUpgrade && optStat <= originalSize))) {
        if (entry.storage === 'r2' && entry.objectKey) {
          await r2Storage.putObjectFromFile({
            objectKey: entry.objectKey,
            filePath: optimizedPath,
            mimeType: 'video/mp4',
          });
        } else {
          const localDest = path.resolve(mediaVideoDir, `${entry.fileId}.${entry.ext}`);
          fs.copyFileSync(optimizedPath, localDest);
        }
        optimizedSize = optStat;
        onPrimaryOptimized?.(fileId, optimizedSize);
      }

      // Free primary_opt.mp4 before creating renditions to keep temp disk usage low
      fs.rmSync(optimizedPath, { force: true });

      const savedPct = originalSize > 0 ? Math.max(0, Math.round(((originalSize - optimizedSize) / originalSize) * 100)) : 0;

      // 3. Build real multi-quality renditions from TRUE source (inputPath) so 720p/1080p stay crisp (never upscaled)
      const targetTiers = QUALITY_TIERS.filter((tier) => tier.height <= shortEdge);
      const renditions: VideoRendition[] = [];

      const buildProgressMeta = (status: 'processing' | 'ready'): VideoQualityManifest => ({
        fileId,
        status,
        originalSizeBytes: originalSize,
        optimizedSizeBytes: optimizedSize,
        savedPct,
        sourceWidth: probe.width,
        sourceHeight: probe.height,
        sourceShortEdge: shortEdge,
        updatedAt: new Date().toISOString(),
        renditions: [...renditions].sort((a, b) => a.height - b.height),
      });

      for (const tier of targetTiers) {
        const outPath = path.join(workDir, `q_${tier.height}.mp4`);
        const audioArgs = probe.hasAudio ? ['-c:a', 'aac', '-b:a', tier.audioBitrate, '-ac', '2', '-ar', '44100'] : ['-an'];

        try {
          await runFfmpeg([
            '-i',
            inputPath,
            '-vf',
            buildScaleFilter(probe.width, probe.height, tier.height),
            '-c:v',
            'libx264',
            '-preset',
            'veryfast',
            '-crf',
            String(tier.crf),
            '-maxrate',
            tier.maxrate,
            '-bufsize',
            tier.bufsize,
            '-pix_fmt',
            'yuv420p',
            '-movflags',
            '+faststart',
            ...audioArgs,
            outPath,
          ]);

          if (!fs.existsSync(outPath)) continue;
          const sizeBytes = fs.statSync(outPath).size;
          if (sizeBytes <= 0) continue;

          // Only skip a near-primary rendition if it is heavier than primary AND we already have >= 2 options coming
          if (tier.height >= shortEdge - 40 && sizeBytes >= optimizedSize * 1.05 && renditions.length >= 1) {
            continue;
          }

          const label = `${tier.height}p`;
          let publicSrc = `/api/media/video/${encodeURIComponent(fileId)}/q/${tier.height}`;
          let objKey: string | undefined;
          let locPath: string | undefined;

          if (entry.storage === 'r2') {
            objKey = r2RenditionKey(fileId, tier.height);
            await r2Storage.putObjectFromFile({
              objectKey: objKey,
              filePath: outPath,
              mimeType: 'video/mp4',
            });
            const pub = r2Storage.getPublicUrl(objKey);
            if (pub) publicSrc = pub;
          } else {
            fs.mkdirSync(mediaVideoDir, { recursive: true });
            locPath = localRenditionPath(fileId, tier.height);
            fs.copyFileSync(outPath, locPath);
          }

          renditions.push({
            label,
            height: tier.height,
            src: publicSrc,
            sizeBytes,
            objectKey: objKey,
            localPath: locPath,
          });

          // Publish progress immediately so lower tiers (240p/360p) become selectable while HD tiers encode
          memoryCache.set(fileId, buildProgressMeta('processing'));
        } catch (tierErr) {
          console.warn(
            `[video-optimize] ${fileId} tier ${tier.height}p skipped:`,
            tierErr instanceof Error ? tierErr.message : String(tierErr)
          );
        } finally {
          fs.rmSync(outPath, { force: true });
        }
      }

      // Always include the optimized primary resolution as the top selectable option if distinct
      const topIncluded = renditions.some((r) => Math.abs(r.height - shortEdge) <= 40);
      if (!topIncluded && shortEdge > 0) {
        const primaryUrl =
          (entry.storage === 'r2' && entry.objectKey ? r2Storage.getPublicUrl(entry.objectKey) : null) ||
          `/api/media/video/${encodeURIComponent(fileId)}`;
        const exactLabelHeight = Math.min(shortEdge, isPortrait ? probe.width : probe.height);
        renditions.push({
          label: `${exactLabelHeight}p`,
          height: shortEdge,
          src: primaryUrl,
          sizeBytes: optimizedSize,
        });
      }

      renditions.sort((a, b) => a.height - b.height);
      const finalMeta = buildProgressMeta('ready');
      await saveMeta(finalMeta);
      console.log(
        `[video-optimize] ${fileId} ready: ${Math.round(originalSize / 1024)}KB -> ${Math.round(
          optimizedSize / 1024
        )}KB (-${savedPct}%), renditions=[${renditions.map((r) => r.label).join(',')}]`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err || 'Optimization failed');
      console.warn(`[video-optimize] ${fileId} failed:`, msg);
      const failMeta: VideoQualityManifest = {
        fileId,
        status: 'failed',
        originalSizeBytes: entry.sizeBytes,
        optimizedSizeBytes: entry.sizeBytes,
        savedPct: 0,
        sourceWidth: 0,
        sourceHeight: 0,
        sourceShortEdge: 0,
        updatedAt: new Date().toISOString(),
        renditions: [],
        error: msg.slice(0, 180),
      };
      memoryCache.set(fileId, failMeta);
    } finally {
      try {
        fs.rmSync(workDir, { recursive: true, force: true });
      } catch {
        // ignore temp cleanup errors
      }
    }
  };

  const pumpQueue = async (): Promise<void> => {
    if (running) return;
    running = true;
    try {
      while (queue.length > 0) {
        const nextId = queue.shift()!;
        try {
          await processFile(nextId);
        } finally {
          queuedIds.delete(nextId);
        }
      }
    } finally {
      running = false;
    }
  };

  const enqueue = (fileId: string): boolean => {
    if (!fileId || queuedIds.has(fileId)) return false;
    const entry = getEntry(fileId);
    if (!entry || entry.kind !== 'video') return false;
    const existing = memoryCache.get(fileId);
    if (existing && (existing.status === 'ready' || existing.status === 'unavailable' || existing.status === 'processing')) {
      return false;
    }
    queuedIds.add(fileId);
    queue.push(fileId);
    void pumpQueue();
    return true;
  };

  const getQualities = async (
    fileId: string,
    autoStartIfMissing = true,
    retryFailed = false
  ): Promise<VideoQualityManifest | null> => {
    const entry = getEntry(fileId);
    if (!entry || entry.kind !== 'video') return null;

    const existing = await loadMeta(fileId);
    if (existing) {
      if (existing.status === 'failed' && autoStartIfMissing) {
        const lastMs = Date.parse(existing.updatedAt || '') || 0;
        const cooldownMs = retryFailed ? 15_000 : 120_000;
        if (Date.now() - lastMs >= cooldownMs && (await ensureBinaries())) {
          enqueue(fileId);
          return { ...existing, status: 'processing' };
        }
      }
      return existing;
    }

    const okBins = await ensureBinaries();
    if (!okBins) {
      return {
        fileId,
        status: 'unavailable',
        originalSizeBytes: entry.sizeBytes,
        optimizedSizeBytes: entry.sizeBytes,
        savedPct: 0,
        sourceWidth: 0,
        sourceHeight: 0,
        sourceShortEdge: 0,
        updatedAt: new Date().toISOString(),
        renditions: [],
      };
    }

    if (autoStartIfMissing) {
      enqueue(fileId);
    }
    return {
      fileId,
      status: queuedIds.has(fileId) ? 'processing' : 'unavailable',
      originalSizeBytes: entry.sizeBytes,
      optimizedSizeBytes: entry.sizeBytes,
      savedPct: 0,
      sourceWidth: 0,
      sourceHeight: 0,
      sourceShortEdge: 0,
      updatedAt: new Date().toISOString(),
      renditions: [],
    };
  };

  const getRenditionObject = async (
    fileId: string,
    height: number
  ): Promise<{ objectKey?: string; localPath?: string; publicUrl?: string } | null> => {
    const meta = await loadMeta(fileId);
    const hit = meta?.renditions.find((r) => r.height === height);
    if (hit) {
      const publicUrl =
        hit.objectKey && r2Storage.isConfigured() ? r2Storage.getPublicUrl(hit.objectKey) || undefined : undefined;
      return { objectKey: hit.objectKey, localPath: hit.localPath, publicUrl };
    }
    // Direct fallback check on local disk
    const lp = localRenditionPath(fileId, height);
    if (fs.existsSync(lp)) {
      return { localPath: lp };
    }
    return null;
  };

  return {
    enqueue,
    getQualities,
    getRenditionObject,
    isAvailable: ensureBinaries,
  };
}
