import type { AppLanguage, VideoCategory } from '../types/media';

export interface CategoryMeta {
  slug: VideoCategory;
  nameBn: string;
  nameEn: string;
}

export const VIDEO_CATEGORIES: CategoryMeta[] = [
  { slug: 'entertainment', nameBn: 'বিনোদন', nameEn: 'Entertainment' },
  { slug: 'music', nameBn: 'মিউজিক', nameEn: 'Music' },
  { slug: 'education', nameBn: 'শিক্ষা', nameEn: 'Education' },
  { slug: 'tutorials', nameBn: 'টিউটোরিয়াল', nameEn: 'Tutorials' },
  { slug: 'gaming', nameBn: 'গেমিং', nameEn: 'Gaming' },
  { slug: 'vlog', nameBn: 'ব্লগ', nameEn: 'Vlog' },
  { slug: 'technology', nameBn: 'টেকনোলজি', nameEn: 'Technology' },
  { slug: 'sports', nameBn: 'স্পোর্টস', nameEn: 'Sports' },
  { slug: 'news', nameBn: 'সংবাদ', nameEn: 'News' },
  { slug: 'movies', nameBn: 'সিনেমা', nameEn: 'Movies' },
];

export function getCategoryLabel(slug: string, lang: AppLanguage): string {
  const found = VIDEO_CATEGORIES.find((c) => c.slug === slug);
  if (!found) return slug;
  return lang === 'bn' ? found.nameBn : found.nameEn;
}
