import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  ListPartsCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import fs from 'node:fs';
import { pipeline } from 'node:stream/promises';

export type R2MediaKind = 'video' | 'thumbnail' | 'avatar' | 'banner' | 'subtitle' | 'postImage';

const FOLDER_BY_KIND: Record<R2MediaKind, string> = {
  video: 'videos',
  thumbnail: 'thumbnails',
  avatar: 'avatars',
  banner: 'banners',
  subtitle: 'subtitles',
  postImage: 'posts',
};

const ALLOWED_EXTENSIONS: Record<R2MediaKind, Record<string, string>> = {
  video: {
    'video/mp4': 'mp4',
    'video/x-m4v': 'm4v',
    'video/webm': 'webm',
    'video/quicktime': 'mov',
    'video/ogg': 'ogv',
    'video/x-matroska': 'mkv',
    'video/matroska': 'mkv',
    'video/x-msvideo': 'avi',
    'video/avi': 'avi',
    'video/msvideo': 'avi',
    'video/x-flv': 'flv',
    'video/x-f4v': 'f4v',
    'video/x-ms-wmv': 'wmv',
    'video/x-ms-asf': 'asf',
    'video/x-ms-vob': 'vob',
    'video/3gpp': '3gp',
    'video/3gpp2': '3g2',
    'video/mp2t': 'ts',
    'video/mpeg': 'mpeg',
    'video/x-mpeg': 'mpeg',
    'video/divx': 'divx',
  },
  thumbnail: {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
  },
  avatar: {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
  },
  banner: {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
  },
  postImage: {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
  },
  subtitle: {
    'text/vtt': 'vtt',
    'text/vtt; charset=utf-8': 'vtt',
  },
};

const VIDEO_EXT_TO_MIME: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  qt: 'video/quicktime',
  ogv: 'video/ogg',
  ogg: 'video/ogg',
  mkv: 'video/x-matroska',
  avi: 'video/x-msvideo',
  flv: 'video/x-flv',
  f4v: 'video/x-f4v',
  wmv: 'video/x-ms-wmv',
  asf: 'video/x-ms-asf',
  vob: 'video/x-ms-vob',
  '3gp': 'video/3gpp',
  '3g2': 'video/3gpp2',
  ts: 'video/mp2t',
  mts: 'video/mp2t',
  m2ts: 'video/mp2t',
  mpeg: 'video/mpeg',
  mpg: 'video/mpeg',
  divx: 'video/divx',
  rm: 'video/x-pn-realvideo',
  rmvb: 'video/x-pn-realvideo',
  hevc: 'video/mp4',
  h265: 'video/mp4',
  h264: 'video/mp4',
};

function sanitizePublicBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    return u.toString().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export interface R2Config {
  configured: boolean;
  accountId: string;
  bucketName: string;
  publicBaseUrl: string;
  client: S3Client | null;
}

export function createR2Storage() {
  const accountId = String(process.env.R2_ACCOUNT_ID || '').trim();
  const accessKeyId = String(process.env.R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = String(process.env.R2_SECRET_ACCESS_KEY || '').trim();
  const bucketName = String(process.env.R2_BUCKET_NAME || '').trim();
  const publicBaseUrl = sanitizePublicBaseUrl(String(process.env.R2_PUBLIC_BASE_URL || ''));

  const validAccount = /^[a-zA-Z0-9_-]{8,64}$/.test(accountId);
  const validBucket = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucketName);
  const configured = Boolean(validAccount && validBucket && accessKeyId && secretAccessKey);

  const client = configured
    ? new S3Client({
        region: 'auto',
        endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
        credentials: {
          accessKeyId,
          secretAccessKey,
        },
        requestChecksumCalculation: 'WHEN_REQUIRED',
        responseChecksumValidation: 'WHEN_REQUIRED',
      })
    : null;

  const isConfigured = () => Boolean(configured && client);

  const hasPublicBaseUrl = () => Boolean(publicBaseUrl);

  const buildObjectKey = (kind: R2MediaKind, fileId: string, ext: string): string => {
    const folder = FOLDER_BY_KIND[kind];
    const safeExt = ext.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8) || 'bin';
    return `${folder}/${fileId}.${safeExt}`;
  };

  const resolveMimeAndExt = (
    kind: R2MediaKind,
    rawMime: string,
    rawFilename: string
  ): { mimeType: string; ext: string } | null => {
    const normMime = String(rawMime || '').toLowerCase().split(';')[0].trim();
    const map = ALLOWED_EXTENSIONS[kind];
    if (normMime && map[normMime]) {
      return {
        mimeType: kind === 'subtitle' ? 'text/vtt; charset=utf-8' : normMime,
        ext: map[normMime],
      };
    }

    const lowerName = String(rawFilename || '').toLowerCase().trim();
    const dotIdx = lowerName.lastIndexOf('.');
    const fileExt = dotIdx >= 0 ? lowerName.slice(dotIdx + 1).replace(/[^a-z0-9]/g, '') : '';

    if (kind === 'video') {
      // Allow known video extension even when mobile browser omits MIME type
      if (fileExt && VIDEO_EXT_TO_MIME[fileExt]) {
        return {
          mimeType: normMime.startsWith('video/') ? normMime : VIDEO_EXT_TO_MIME[fileExt],
          ext: fileExt === 'qt' ? 'mov' : fileExt,
        };
      }
      // Allow any valid video/* MIME type safely
      if (/^video\/[a-z0-9.+-]+$/.test(normMime)) {
        const safeExt = fileExt && /^[a-z0-9]{2,6}$/.test(fileExt) ? fileExt : 'mp4';
        const blocked = new Set(['html', 'htm', 'svg', 'js', 'mjs', 'cjs', 'php', 'exe', 'sh', 'bat', 'cmd', 'xml']);
        if (!blocked.has(safeExt)) {
          return { mimeType: normMime, ext: safeExt };
        }
      }
      return null;
    }

    if (kind === 'subtitle') {
      if (lowerName.endsWith('.vtt')) return { mimeType: 'text/vtt; charset=utf-8', ext: 'vtt' };
    } else {
      if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) return { mimeType: 'image/jpeg', ext: 'jpg' };
      if (lowerName.endsWith('.png')) return { mimeType: 'image/png', ext: 'png' };
      if (lowerName.endsWith('.webp')) return { mimeType: 'image/webp', ext: 'webp' };
    }
    return null;
  };

  const getPublicUrl = (objectKey: string): string | null => {
    if (!publicBaseUrl) return null;
    return `${publicBaseUrl}/${objectKey.split('/').map(encodeURIComponent).join('/')}`;
  };

  const createPresignedUploadUrl = async (params: {
    objectKey: string;
    mimeType: string;
    sizeBytes: number;
    expiresInSec?: number;
  }): Promise<string> => {
    if (!client) throw new Error('Cloudflare R2 is not configured.');
    // Keep presigned PUT minimal (Bucket, Key, ContentType) so browser XHR matches the exact signature without CORS/checksum rejections.
    const cmd = new PutObjectCommand({
      Bucket: bucketName,
      Key: params.objectKey,
      ContentType: params.mimeType,
    });
    return getSignedUrl(client, cmd, { expiresIn: params.expiresInSec ?? 1800 });
  };

  const createPresignedReadUrl = async (params: {
    objectKey: string;
    downloadFilename?: string;
    expiresInSec?: number;
  }): Promise<string> => {
    if (!client) throw new Error('Cloudflare R2 is not configured.');
    const cmd = new GetObjectCommand({
      Bucket: bucketName,
      Key: params.objectKey,
      ResponseContentDisposition: params.downloadFilename
        ? `attachment; filename="${params.downloadFilename}"`
        : undefined,
    });
    return getSignedUrl(client, cmd, { expiresIn: params.expiresInSec ?? 3600 });
  };

  const headObject = async (objectKey: string): Promise<{ sizeBytes: number; contentType: string } | null> => {
    if (!client) return null;
    try {
      const out = await client.send(
        new HeadObjectCommand({
          Bucket: bucketName,
          Key: objectKey,
        })
      );
      return {
        sizeBytes: Number(out.ContentLength || 0),
        contentType: String(out.ContentType || ''),
      };
    } catch {
      return null;
    }
  };

  const putObjectFromFile = async (params: {
    objectKey: string;
    filePath: string;
    mimeType: string;
  }): Promise<void> => {
    if (!client) throw new Error('Cloudflare R2 is not configured.');
    const stream = fs.createReadStream(params.filePath);
    await client.send(
      new PutObjectCommand({
        Bucket: bucketName,
        Key: params.objectKey,
        Body: stream,
        ContentType: params.mimeType,
        CacheControl: 'public, max-age=31536000, immutable',
      })
    );
  };

  const downloadObjectToFile = async (params: {
    objectKey: string;
    destPath: string;
  }): Promise<boolean> => {
    if (!client || !params.objectKey) return false;
    try {
      const out = await client.send(
        new GetObjectCommand({
          Bucket: bucketName,
          Key: params.objectKey,
        })
      );
      if (!out.Body) return false;
      const writable = fs.createWriteStream(params.destPath);
      await pipeline(out.Body as NodeJS.ReadableStream, writable);
      return true;
    } catch {
      try {
        if (fs.existsSync(params.destPath)) fs.unlinkSync(params.destPath);
      } catch {
        // ignore cleanup error
      }
      return false;
    }
  };

  const deleteObject = async (objectKey: string): Promise<void> => {
    if (!client || !objectKey) return;
    await client.send(
      new DeleteObjectCommand({
        Bucket: bucketName,
        Key: objectKey,
      })
    );
  };

  const createMultipartUpload = async (params: {
    objectKey: string;
    mimeType: string;
  }): Promise<string> => {
    if (!client) throw new Error('Cloudflare R2 is not configured.');
    const out = await client.send(
      new CreateMultipartUploadCommand({
        Bucket: bucketName,
        Key: params.objectKey,
        ContentType: params.mimeType,
        CacheControl: 'public, max-age=31536000, immutable',
      })
    );
    if (!out.UploadId) throw new Error('Cloudflare R2 did not return an uploadId.');
    return out.UploadId;
  };

  const createPresignedPartUrls = async (params: {
    objectKey: string;
    uploadId: string;
    partCount: number;
    expiresInSec?: number;
  }): Promise<{ partNumber: number; uploadUrl: string }[]> => {
    if (!client) throw new Error('Cloudflare R2 is not configured.');
    const expiresIn = params.expiresInSec ?? 3600;
    const jobs: Promise<{ partNumber: number; uploadUrl: string }>[] = [];
    for (let partNumber = 1; partNumber <= params.partCount; partNumber += 1) {
      const cmd = new UploadPartCommand({
        Bucket: bucketName,
        Key: params.objectKey,
        UploadId: params.uploadId,
        PartNumber: partNumber,
      });
      jobs.push(getSignedUrl(client, cmd, { expiresIn }).then((uploadUrl) => ({ partNumber, uploadUrl })));
    }
    return Promise.all(jobs);
  };

  const listUploadedParts = async (params: {
    objectKey: string;
    uploadId: string;
  }): Promise<{ PartNumber: number; ETag: string }[]> => {
    if (!client) throw new Error('Cloudflare R2 is not configured.');
    const collected: { PartNumber: number; ETag: string }[] = [];
    let partNumberMarker: string | undefined;
    for (let page = 0; page < 20; page += 1) {
      const out = await client.send(
        new ListPartsCommand({
          Bucket: bucketName,
          Key: params.objectKey,
          UploadId: params.uploadId,
          PartNumberMarker: partNumberMarker,
        })
      );
      for (const p of out.Parts || []) {
        if (p.PartNumber && p.ETag) {
          collected.push({ PartNumber: p.PartNumber, ETag: p.ETag });
        }
      }
      if (!out.IsTruncated || !out.NextPartNumberMarker) break;
      partNumberMarker = String(out.NextPartNumberMarker);
    }
    return collected.sort((a, b) => a.PartNumber - b.PartNumber);
  };

  const completeMultipartUpload = async (params: {
    objectKey: string;
    uploadId: string;
    parts: { PartNumber: number; ETag: string }[];
  }): Promise<void> => {
    if (!client) throw new Error('Cloudflare R2 is not configured.');
    const sorted = [...params.parts].sort((a, b) => a.PartNumber - b.PartNumber);
    await client.send(
      new CompleteMultipartUploadCommand({
        Bucket: bucketName,
        Key: params.objectKey,
        UploadId: params.uploadId,
        MultipartUpload: {
          Parts: sorted,
        },
      })
    );
  };

  const abortMultipartUpload = async (params: {
    objectKey: string;
    uploadId: string;
  }): Promise<void> => {
    if (!client || !params.objectKey || !params.uploadId) return;
    await client
      .send(
        new AbortMultipartUploadCommand({
          Bucket: bucketName,
          Key: params.objectKey,
          UploadId: params.uploadId,
        })
      )
      .catch(() => {});
  };

  const COMMON_EXTS_BY_KIND: Record<R2MediaKind, string[]> = {
    video: ['mp4', 'mov', 'webm', 'mkv', 'm4v', '3gp', 'avi', 'flv', 'wmv', 'ts', 'mpeg', 'ogv', 'ogg'],
    thumbnail: ['jpg', 'webp', 'png'],
    avatar: ['jpg', 'webp', 'png'],
    banner: ['jpg', 'webp', 'png'],
    postImage: ['jpg', 'webp', 'png'],
    subtitle: ['vtt'],
  };

  const findObjectByFileId = async (
    kind: R2MediaKind,
    fileId: string
  ): Promise<{ objectKey: string; ext: string; sizeBytes: number; contentType: string; lastModified?: string } | null> => {
    if (!client) return null;
    const folder = FOLDER_BY_KIND[kind];
    const prefix = `${folder}/${fileId}.`;

    // Primary fast lookup: single ListObjectsV2 call
    try {
      const out = await client.send(
        new ListObjectsV2Command({
          Bucket: bucketName,
          Prefix: prefix,
          MaxKeys: 5,
        })
      );
      const hit = (out.Contents || []).find((obj) => obj.Key && obj.Key.startsWith(prefix) && Number(obj.Size || 0) > 0);
      if (hit && hit.Key) {
        const ext = hit.Key.slice(prefix.length).toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp4';
        const resolved = resolveMimeAndExt(kind, '', `${fileId}.${ext}`);
        const head = await headObject(hit.Key);
        return {
          objectKey: hit.Key,
          ext,
          sizeBytes: head?.sizeBytes || Number(hit.Size || 0),
          contentType: head?.contentType || resolved?.mimeType || (kind === 'video' ? 'video/mp4' : 'application/octet-stream'),
          lastModified: hit.LastModified ? hit.LastModified.toISOString() : undefined,
        };
      }
    } catch {
      // Token may lack ListBucket permission; fall back to targeted HEAD checks below
    }

    // Fallback: targeted HEAD checks across common extensions
    const candidates = COMMON_EXTS_BY_KIND[kind];
    const results = await Promise.all(
      candidates.map(async (ext) => {
        const key = `${prefix}${ext}`;
        const meta = await headObject(key);
        if (!meta || meta.sizeBytes <= 0) return null;
        const resolved = resolveMimeAndExt(kind, meta.contentType, `${fileId}.${ext}`);
        return {
          objectKey: key,
          ext,
          sizeBytes: meta.sizeBytes,
          contentType: meta.contentType || resolved?.mimeType || (kind === 'video' ? 'video/mp4' : 'application/octet-stream'),
        };
      })
    );
    return results.find(Boolean) || null;
  };

  const getJsonObject = async <T = unknown>(objectKey: string): Promise<T | null> => {
    if (!client) return null;
    try {
      const out = await client.send(
        new GetObjectCommand({
          Bucket: bucketName,
          Key: objectKey,
        })
      );
      if (!out.Body) return null;
      const text = await out.Body.transformToString('utf8');
      if (!text) return null;
      return JSON.parse(text) as T;
    } catch {
      return null;
    }
  };

  const putJsonObject = async (objectKey: string, data: unknown): Promise<void> => {
    if (!client) return;
    const body = JSON.stringify(data);
    await client.send(
      new PutObjectCommand({
        Bucket: bucketName,
        Key: objectKey,
        Body: body,
        ContentType: 'application/json; charset=utf-8',
        CacheControl: 'no-store',
      })
    );
  };

  const listAllMediaObjects = async (): Promise<
    { kind: R2MediaKind; fileId: string; ext: string; objectKey: string; sizeBytes: number; lastModified?: string }[]
  > => {
    if (!client) return [];
    const entries: { kind: R2MediaKind; fileId: string; ext: string; objectKey: string; sizeBytes: number; lastModified?: string }[] = [];
    const kindList = Object.keys(FOLDER_BY_KIND) as R2MediaKind[];
    for (const kind of kindList) {
      const folder = FOLDER_BY_KIND[kind];
      let continuationToken: string | undefined;
      for (let page = 0; page < 10; page += 1) {
        try {
          const out = await client.send(
            new ListObjectsV2Command({
              Bucket: bucketName,
              Prefix: `${folder}/`,
              ContinuationToken: continuationToken,
              MaxKeys: 1000,
            })
          );
          for (const obj of out.Contents || []) {
            if (!obj.Key || !obj.Size) continue;
            const name = obj.Key.slice(folder.length + 1);
            const dot = name.lastIndexOf('.');
            if (dot <= 0) continue;
            const fileId = name.slice(0, dot);
            const ext = name.slice(dot + 1).toLowerCase();
            if (!/^[a-zA-Z0-9_-]{8,64}$/.test(fileId)) continue;
            entries.push({
              kind,
              fileId,
              ext,
              objectKey: obj.Key,
              sizeBytes: Number(obj.Size || 0),
              lastModified: obj.LastModified ? obj.LastModified.toISOString() : undefined,
            });
          }
          if (!out.IsTruncated || !out.NextContinuationToken) break;
          continuationToken = out.NextContinuationToken;
        } catch {
          break;
        }
      }
    }
    return entries;
  };

  return {
    isConfigured,
    hasPublicBaseUrl,
    getBucketName: () => (configured ? bucketName : ''),
    buildObjectKey,
    resolveMimeAndExt,
    getPublicUrl,
    createPresignedUploadUrl,
    createPresignedReadUrl,
    createMultipartUpload,
    createPresignedPartUrls,
    listUploadedParts,
    completeMultipartUpload,
    abortMultipartUpload,
    headObject,
    findObjectByFileId,
    getJsonObject,
    putJsonObject,
    listAllMediaObjects,
    putObjectFromFile,
    downloadObjectToFile,
    deleteObject,
  };
}
