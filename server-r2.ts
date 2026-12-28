import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import fs from 'node:fs';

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
    'video/webm': 'webm',
    'video/quicktime': 'mov',
    'video/ogg': 'ogv',
    'video/x-m4v': 'mp4',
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

    // Fallback check by safe filename extension (mobile browsers sometimes omit Blob.type)
    const lowerName = String(rawFilename || '').toLowerCase();
    if (kind === 'video') {
      if (lowerName.endsWith('.mp4') || lowerName.endsWith('.m4v')) return { mimeType: 'video/mp4', ext: 'mp4' };
      if (lowerName.endsWith('.webm')) return { mimeType: 'video/webm', ext: 'webm' };
      if (lowerName.endsWith('.mov')) return { mimeType: 'video/quicktime', ext: 'mov' };
      if (lowerName.endsWith('.ogv') || lowerName.endsWith('.ogg')) return { mimeType: 'video/ogg', ext: 'ogv' };
    } else if (kind === 'subtitle') {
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

  const deleteObject = async (objectKey: string): Promise<void> => {
    if (!client || !objectKey) return;
    await client.send(
      new DeleteObjectCommand({
        Bucket: bucketName,
        Key: objectKey,
      })
    );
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
    headObject,
    putObjectFromFile,
    deleteObject,
  };
}
