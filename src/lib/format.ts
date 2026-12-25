import type { AppLanguage } from '../types/media';

export function formatDuration(seconds?: number): string {
  const sec = Math.max(0, Math.floor(Number(seconds || 0)));
  if (!sec) return '0:00';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatViews(count?: number, lang: AppLanguage = 'bn'): string {
  const n = Math.max(0, Number(count || 0));
  if (n >= 1_000_000) {
    const val = (n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1);
    return lang === 'bn' ? `${val}M ভিউ` : `${val}M views`;
  }
  if (n >= 1_000) {
    const val = (n / 1_000).toFixed(n >= 10_000 ? 0 : 1);
    return lang === 'bn' ? `${val}K ভিউ` : `${val}K views`;
  }
  return lang === 'bn' ? `${n} ভিউ` : `${n} view${n === 1 ? '' : 's'}`;
}

export function formatCompactNumber(count?: number): string {
  const n = Math.max(0, Number(count || 0));
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1)}K`;
  return String(n);
}

export function formatBytes(bytes?: number): string {
  const b = Math.max(0, Number(bytes || 0));
  if (b >= 1024 * 1024 * 1024) return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
  if (b >= 1024) return `${Math.round(b / 1024)} KB`;
  return `${b} B`;
}

export function formatRelativeTime(ms?: number, lang: AppLanguage = 'bn'): string {
  if (!ms) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return lang === 'bn' ? 'এইমাত্র' : 'Just now';
  const min = Math.floor(diffSec / 60);
  if (min < 60) return lang === 'bn' ? `${min} মিনিট আগে` : `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return lang === 'bn' ? `${hr} ঘণ্টা আগে` : `${hr}h ago`;
  const day = Math.floor(hr / 24);
  if (day < 30) return lang === 'bn' ? `${day} দিন আগে` : `${day}d ago`;
  const mo = Math.floor(day / 30);
  if (mo < 12) return lang === 'bn' ? `${mo} মাস আগে` : `${mo}mo ago`;
  const yr = Math.floor(mo / 12);
  return lang === 'bn' ? `${yr} বছর আগে` : `${yr}y ago`;
}

export function sanitizeHandle(raw: string): string {
  const clean = raw
    .toLowerCase()
    .replace(/[^a-z0-9_\-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return clean.length >= 2 ? clean : `creator-${Math.random().toString(36).slice(2, 7)}`;
}

export function makeSafeDocId(prefix: string): string {
  const rand = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  return `${prefix}_${rand}`;
}
