import { VIDEO_CATEGORIES, getCategoryLabel } from './categories';
import type { AppLanguage, Channel, VideoCategory, VideoRecord } from '../types/media';

export interface LocationOption {
  value: string;
  labelBn: string;
  labelEn: string;
  keywords: string[];
  count?: number;
}

export interface TagOption {
  tag: string;
  count: number;
  source: 'video' | 'category' | 'trending';
}

export const POPULAR_LOCATIONS: LocationOption[] = [
  { value: 'Dhaka, Bangladesh', labelBn: 'ঢাকা, বাংলাদেশ', labelEn: 'Dhaka, Bangladesh', keywords: ['dhaka', 'ঢাকা', 'bangladesh', 'bd', 'বাংলাদেশ', 'mirpur', 'uttara', 'dhanmondi', 'gulshan'] },
  { value: 'Chattogram, Bangladesh', labelBn: 'চট্টগ্রাম, বাংলাদেশ', labelEn: 'Chattogram, Bangladesh', keywords: ['chattogram', 'chittagong', 'ctg', 'চট্টগ্রাম', 'চিটাগাং', 'bangladesh', 'bd'] },
  { value: 'Sylhet, Bangladesh', labelBn: 'সিলেট, বাংলাদেশ', labelEn: 'Sylhet, Bangladesh', keywords: ['sylhet', 'সিলেট', 'bangladesh', 'bd', 'jaflong', 'sreemangal'] },
  { value: 'Cox\'s Bazar, Bangladesh', labelBn: 'কক্সবাজার, বাংলাদেশ', labelEn: "Cox's Bazar, Bangladesh", keywords: ['cox', 'coxs bazar', 'কক্সবাজার', 'sea beach', 'saint martin', 'সেন্টমার্টিন', 'bangladesh'] },
  { value: 'Rajshahi, Bangladesh', labelBn: 'রাজশাহী, বাংলাদেশ', labelEn: 'Rajshahi, Bangladesh', keywords: ['rajshahi', 'রাজশাহী', 'bangladesh', 'bd'] },
  { value: 'Khulna, Bangladesh', labelBn: 'খুলনা, বাংলাদেশ', labelEn: 'Khulna, Bangladesh', keywords: ['khulna', 'খুলনা', 'sundarban', 'সুন্দরবন', 'bangladesh', 'bd'] },
  { value: 'Barishal, Bangladesh', labelBn: 'বরিশাল, বাংলাদেশ', labelEn: 'Barishal, Bangladesh', keywords: ['barishal', 'barisal', 'বরিশাল', 'kuakata', 'কুয়াকাটা', 'bangladesh', 'bd'] },
  { value: 'Rangpur, Bangladesh', labelBn: 'রংপুর, বাংলাদেশ', labelEn: 'Rangpur, Bangladesh', keywords: ['rangpur', 'রংপুর', 'bangladesh', 'bd'] },
  { value: 'Mymensingh, Bangladesh', labelBn: 'ময়মনসিংহ, বাংলাদেশ', labelEn: 'Mymensingh, Bangladesh', keywords: ['mymensingh', 'ময়মনসিংহ', 'ময়মনসিংহ', 'bangladesh', 'bd'] },
  { value: 'Gazipur, Bangladesh', labelBn: 'গাজীপুর, বাংলাদেশ', labelEn: 'Gazipur, Bangladesh', keywords: ['gazipur', 'গাজীপুর', 'tongi', 'টঙ্গী', 'bangladesh', 'bd'] },
  { value: 'Narayanganj, Bangladesh', labelBn: 'নারায়ণগঞ্জ, বাংলাদেশ', labelEn: 'Narayanganj, Bangladesh', keywords: ['narayanganj', 'নারায়ণগঞ্জ', 'নারায়ণগঞ্জ', 'bangladesh', 'bd'] },
  { value: 'Cumilla, Bangladesh', labelBn: 'কুমিল্লা, বাংলাদেশ', labelEn: 'Cumilla, Bangladesh', keywords: ['cumilla', 'comilla', 'কুমিল্লা', 'bangladesh', 'bd'] },
  { value: 'Bogura, Bangladesh', labelBn: 'বগুড়া, বাংলাদেশ', labelEn: 'Bogura, Bangladesh', keywords: ['bogura', 'bogra', 'বগুড়া', 'বগুড়া', 'bangladesh', 'bd'] },
  { value: 'Jashore, Bangladesh', labelBn: 'যশোর, বাংলাদেশ', labelEn: 'Jashore, Bangladesh', keywords: ['jashore', 'jessore', 'যশোর', 'bangladesh', 'bd'] },
  { value: 'Tangail, Bangladesh', labelBn: 'টাঙ্গাইল, বাংলাদেশ', labelEn: 'Tangail, Bangladesh', keywords: ['tangail', 'টাঙ্গাইল', 'bangladesh', 'bd'] },
  { value: 'Noakhali, Bangladesh', labelBn: 'নোয়াখালী, বাংলাদেশ', labelEn: 'Noakhali, Bangladesh', keywords: ['noakhali', 'নোয়াখালী', 'নোয়াখালী', 'bangladesh', 'bd'] },
  { value: 'Feni, Bangladesh', labelBn: 'ফেনী, বাংলাদেশ', labelEn: 'Feni, Bangladesh', keywords: ['feni', 'ফেনী', 'bangladesh', 'bd'] },
  { value: 'Brahmanbaria, Bangladesh', labelBn: 'ব্রাহ্মণবাড়িয়া, বাংলাদেশ', labelEn: 'Brahmanbaria, Bangladesh', keywords: ['brahmanbaria', 'ব্রাহ্মণবাড়িয়া', 'ব্রাহ্মণবাড়িয়া', 'bangladesh'] },
  { value: 'Kushtia, Bangladesh', labelBn: 'কুষ্টিয়া, বাংলাদেশ', labelEn: 'Kushtia, Bangladesh', keywords: ['kushtia', 'কুষ্টিয়া', 'কুষ্টিয়া', 'bangladesh'] },
  { value: 'Dinajpur, Bangladesh', labelBn: 'দিনাজপুর, বাংলাদেশ', labelEn: 'Dinajpur, Bangladesh', keywords: ['dinajpur', 'দিনাজপুর', 'bangladesh'] },
  { value: 'Faridpur, Bangladesh', labelBn: 'ফরিদপুর, বাংলাদেশ', labelEn: 'Faridpur, Bangladesh', keywords: ['faridpur', 'ফরিদপুর', 'bangladesh'] },
  { value: 'Savar, Dhaka', labelBn: 'সাভার, ঢাকা', labelEn: 'Savar, Dhaka', keywords: ['savar', 'সাভার', 'dhaka', 'ঢাকা'] },
  { value: 'Bangladesh', labelBn: 'বাংলাদেশ', labelEn: 'Bangladesh', keywords: ['bangladesh', 'bd', 'বাংলাদেশ'] },
  { value: 'Kolkata, India', labelBn: 'কলকাতা, ভারত', labelEn: 'Kolkata, India', keywords: ['kolkata', 'calcutta', 'কলকাতা', 'india', 'ভারত', 'west bengal'] },
  { value: 'West Bengal, India', labelBn: 'পশ্চিমবঙ্গ, ভারত', labelEn: 'West Bengal, India', keywords: ['west bengal', 'পশ্চিমবঙ্গ', 'india', 'ভারত', 'bengal'] },
  { value: 'Delhi, India', labelBn: 'দিল্লি, ভারত', labelEn: 'Delhi, India', keywords: ['delhi', 'new delhi', 'দিল্লি', 'india', 'ভারত'] },
  { value: 'Mumbai, India', labelBn: 'মুম্বাই, ভারত', labelEn: 'Mumbai, India', keywords: ['mumbai', 'মুম্বাই', 'india', 'ভারত'] },
  { value: 'Dubai, UAE', labelBn: 'দুবাই, ইউএই', labelEn: 'Dubai, UAE', keywords: ['dubai', 'দুবাই', 'uae', 'emirates'] },
  { value: 'Riyadh, Saudi Arabia', labelBn: 'রিয়াদ, সৌদি আরব', labelEn: 'Riyadh, Saudi Arabia', keywords: ['riyadh', 'saudi', 'saudi arabia', 'সৌদি', 'সৌদি আরব', 'makkah', 'madinah'] },
  { value: 'Kuala Lumpur, Malaysia', labelBn: 'কুয়ালালামপুর, মালয়েশিয়া', labelEn: 'Kuala Lumpur, Malaysia', keywords: ['kuala lumpur', 'malaysia', 'মালয়েশিয়া', 'মালয়েশিয়া', 'kl'] },
  { value: 'Singapore', labelBn: 'সিঙ্গাপুর', labelEn: 'Singapore', keywords: ['singapore', 'সিঙ্গাপুর'] },
  { value: 'London, UK', labelBn: 'লন্ডন, যুক্তরাজ্য', labelEn: 'London, UK', keywords: ['london', 'uk', 'united kingdom', 'লন্ডন', 'england'] },
  { value: 'New York, USA', labelBn: 'নিউ ইয়র্ক, যুক্তরাষ্ট্র', labelEn: 'New York, USA', keywords: ['new york', 'nyc', 'usa', 'america', 'নিউ ইয়র্ক', 'আমেরিকা'] },
  { value: 'Toronto, Canada', labelBn: 'টরন্টো, কানাডা', labelEn: 'Toronto, Canada', keywords: ['toronto', 'canada', 'টরন্টো', 'কানাডা'] },
  { value: 'Tokyo, Japan', labelBn: 'টোকিও, জাপান', labelEn: 'Tokyo, Japan', keywords: ['tokyo', 'japan', 'টোকিও', 'জাপান'] },
  { value: 'Qatar', labelBn: 'কাতার', labelEn: 'Qatar', keywords: ['qatar', 'doha', 'কাতার', 'দোহা'] },
];

export const CATEGORY_TAG_SUGGESTIONS: Record<VideoCategory, { bn: string[]; en: string[] }> = {
  entertainment: {
    bn: ['বিনোদন', 'কমেডি', 'ফানি', 'ভাইরাল', 'নাটক', 'বাংলা_ভিডিও', 'শর্টস', 'ট্রেন্ডিং'],
    en: ['entertainment', 'viral', 'comedy', 'funny', 'trending', 'shorts', 'bangla', 'clips'],
  },
  music: {
    bn: ['বাংলা_গান', 'মিউজিক', 'নতুন_গান', 'কভার_সং', 'ইসলামিক_গজল', 'বাউল_গান', 'লিরিক্স', 'ভাইরাল_গান'],
    en: ['music', 'banglasong', 'newsong', 'cover', 'lyrics', 'acoustic', 'gojol', 'lofi'],
  },
  education: {
    bn: ['শিক্ষা', 'ইংরেজি_শেখা', 'অনলাইন_ক্লাস', 'টিপস', 'পরীক্ষার_প্রস্তুতি', 'সাধারণ_জ্ঞান', 'বাংলা'],
    en: ['education', 'learning', 'study', 'tips', 'science', 'english', 'lesson', 'knowledge'],
  },
  tutorials: {
    bn: ['টিউটোরিয়াল', 'কিভাবে_করবেন', 'টিপস_এন্ড_ট্রিক্স', 'মোবাইল_টিপস', 'এডিটিং', 'টেক_বাংলা', 'গাইড'],
    en: ['tutorial', 'howto', 'guide', 'tips', 'editing', 'tricks', 'beginner', 'stepbystep'],
  },
  gaming: {
    bn: ['গেমিং', 'ফ্রি_ফায়ার', 'পাবজি', 'লাইভ_গেমিং', 'গেমপ্লে', 'হাইলাইটস', 'বাংলা_গেমার'],
    en: ['gaming', 'gameplay', 'freefire', 'pubg', 'livestream', 'highlights', 'esports', 'gamer'],
  },
  vlog: {
    bn: ['ব্লগ', 'ডেইলি_ব্লগ', 'ট্রাভেল', 'ফুড_ব্লগ', 'বাংলাদেশ', 'ভ্রমণ', 'লাইফস্টাইল'],
    en: ['vlog', 'dailyvlog', 'travel', 'foodvlog', 'bangladesh', 'lifestyle', 'adventure', 'tour'],
  },
  technology: {
    bn: ['টেকনোলজি', 'মোবাইল_রিভিউ', 'অ্যাপ_রিভিউ', 'টিপস', 'গ্যাজেট', 'বাংলা_টেক', 'সফটওয়্যার'],
    en: ['technology', 'tech', 'review', 'smartphone', 'gadget', 'android', 'ai', 'apps'],
  },
  sports: {
    bn: ['স্পোর্টস', 'ক্রিকেট', 'ফুটবল', 'হাইলাইটস', 'বাংলাদেশ_ক্রিকেট', 'ম্যাচ', 'খেলাধুলা'],
    en: ['sports', 'cricket', 'football', 'highlights', 'bdcricket', 'match', 'goals', 'live'],
  },
  news: {
    bn: ['সংবাদ', 'আজকের_খবর', 'ব্রেকিং_নিউজ', 'বাংলাদেশ', 'লাইভ_নিউজ', 'আপডেট', 'তাজা_খবর'],
    en: ['news', 'breakingnews', 'bangladesh', 'todaynews', 'update', 'headlines', 'live', 'report'],
  },
  movies: {
    bn: ['সিনেমা', 'মুভি_রিভিউ', 'ট্রেইলার', 'বাংলা_সিনেমা', 'শর্ট_ফিল্ম', 'নাটক', 'মুভি_ক্লিপ'],
    en: ['movies', 'cinema', 'trailer', 'review', 'shortfilm', 'banglamovie', 'natok', 'drama'],
  },
};

export const RECENT_LOCATIONS_KEY = 'cs_recent_locations';
export const SEARCH_HISTORY_KEY = 'cs_search_history';

export function normalizeText(str: string): string {
  return String(str || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function getRecentLocations(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_LOCATIONS_KEY) || '[]');
    return Array.isArray(raw) ? raw.map(String).filter(Boolean).slice(0, 6) : [];
  } catch {
    return [];
  }
}

export function rememberLocation(loc: string): void {
  const clean = loc.trim().slice(0, 100);
  if (!clean) return;
  try {
    const prev = getRecentLocations();
    const next = [clean, ...prev.filter((item) => item.toLowerCase() !== clean.toLowerCase())].slice(0, 6);
    localStorage.setItem(RECENT_LOCATIONS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
}

export function getSearchHistory(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(SEARCH_HISTORY_KEY) || '[]');
    return Array.isArray(raw) ? raw.map(String).filter(Boolean).slice(0, 8) : [];
  } catch {
    return [];
  }
}

export function rememberSearchQuery(q: string): string[] {
  const clean = q.trim().replace(/\s+/g, ' ').slice(0, 100);
  if (!clean) return getSearchHistory();
  try {
    const prev = getSearchHistory();
    const next = [clean, ...prev.filter((item) => item.toLowerCase() !== clean.toLowerCase())].slice(0, 8);
    localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(next));
    return next;
  } catch {
    return [];
  }
}

export function removeSearchHistoryItem(q: string): string[] {
  try {
    const next = getSearchHistory().filter((item) => item.toLowerCase() !== q.toLowerCase());
    localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(next));
    return next;
  } catch {
    return [];
  }
}

export function clearSearchHistory(): void {
  try {
    localStorage.removeItem(SEARCH_HISTORY_KEY);
  } catch {
    // ignore
  }
}

/**
 * Returns ranked location suggestions merging real TWING BOX video locations,
 * recent user locations, and popular Bangladesh + global cities (BN + EN aware).
 */
export function getLocationSuggestions(
  query: string,
  videos: VideoRecord[],
  lang: AppLanguage,
  maxItems = 8
): LocationOption[] {
  const q = normalizeText(query);
  const counts = new Map<string, number>();
  videos.forEach((v) => {
    const loc = (v.location || '').trim();
    if (!loc) return;
    const key = loc.toLowerCase();
    counts.set(key, (counts.get(key) || 0) + 1);
  });

  const byKey = new Map<string, LocationOption>();

  // 1. Real locations from uploaded videos first (highest signal)
  videos.forEach((v) => {
    const loc = (v.location || '').trim();
    if (!loc) return;
    const key = loc.toLowerCase();
    if (byKey.has(key)) return;
    const matchPreset = POPULAR_LOCATIONS.find(
      (p) => p.value.toLowerCase() === key || p.labelBn.toLowerCase() === key
    );
    byKey.set(key, {
      value: matchPreset ? (lang === 'bn' ? matchPreset.labelBn : matchPreset.value) : loc,
      labelBn: matchPreset ? matchPreset.labelBn : loc,
      labelEn: matchPreset ? matchPreset.labelEn : loc,
      keywords: [key, ...(matchPreset?.keywords || [])],
      count: counts.get(key) || 1,
    });
  });

  // 2. Curated Bangladesh & global cities
  POPULAR_LOCATIONS.forEach((preset) => {
    const key = preset.value.toLowerCase();
    const bnKey = preset.labelBn.toLowerCase();
    if (byKey.has(key) || byKey.has(bnKey)) return;
    byKey.set(key, {
      ...preset,
      value: lang === 'bn' ? preset.labelBn : preset.value,
      count: counts.get(key) || counts.get(bnKey) || 0,
    });
  });

  const all = Array.from(byKey.values());
  if (!q) {
    const recent = getRecentLocations();
    const recentItems: LocationOption[] = recent.map((r) => {
      const matched = all.find(
        (opt) =>
          opt.value.toLowerCase() === r.toLowerCase() ||
          opt.labelBn.toLowerCase() === r.toLowerCase() ||
          opt.labelEn.toLowerCase() === r.toLowerCase()
      );
      return (
        matched || {
          value: r,
          labelBn: r,
          labelEn: r,
          keywords: [r.toLowerCase()],
          count: counts.get(r.toLowerCase()) || 0,
        }
      );
    });
    const seen = new Set<string>(recentItems.map((i) => i.value.toLowerCase()));
    const rest = all
      .filter((i) => !seen.has(i.value.toLowerCase()))
      .sort((a, b) => (b.count || 0) - (a.count || 0));
    return [...recentItems, ...rest].slice(0, maxItems);
  }

  return all
    .map((opt) => {
      const primary = (lang === 'bn' ? opt.labelBn : opt.labelEn).toLowerCase();
      const secondary = (lang === 'bn' ? opt.labelEn : opt.labelBn).toLowerCase();
      let score = 0;
      if (primary === q || secondary === q || opt.value.toLowerCase() === q) score = 120;
      else if (primary.startsWith(q) || secondary.startsWith(q)) score = 90;
      else if (opt.keywords.some((k) => k.startsWith(q))) score = 70;
      else if (primary.includes(q) || secondary.includes(q)) score = 50;
      else if (opt.keywords.some((k) => k.includes(q))) score = 35;
      if (score > 0 && (opt.count || 0) > 0) score += Math.min(20, (opt.count || 0) * 3);
      return { opt, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, maxItems)
    .map((item) => item.opt);
}

/**
 * Returns ranked tag suggestions combining real TWING BOX video tags,
 * category-specific tags, and title keyword tags.
 */
export function getTagSuggestions(options: {
  query?: string;
  category?: VideoCategory;
  title?: string;
  videos: VideoRecord[];
  lang: AppLanguage;
  exclude?: string[];
  maxItems?: number;
}): TagOption[] {
  const { query = '', category, title = '', videos, lang, exclude = [], maxItems = 12 } = options;
  const q = normalizeText(query).replace(/^#/, '');
  const excludeSet = new Set(exclude.map((t) => normalizeText(t).replace(/^#/, '')));

  const map = new Map<string, TagOption>();

  // 1. Real tags from uploaded videos
  videos.forEach((v) => {
    v.tags.forEach((raw) => {
      const clean = raw.trim().replace(/^#/, '');
      if (!clean) return;
      const key = clean.toLowerCase();
      if (excludeSet.has(key)) return;
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(key, { tag: clean, count: 1, source: 'video' });
      }
    });
  });

  // 2. Category-specific curated tags
  if (category && CATEGORY_TAG_SUGGESTIONS[category]) {
    const catTags = CATEGORY_TAG_SUGGESTIONS[category];
    const ordered = lang === 'bn' ? [...catTags.bn, ...catTags.en] : [...catTags.en, ...catTags.bn];
    ordered.forEach((raw) => {
      const key = raw.toLowerCase();
      if (excludeSet.has(key) || map.has(key)) return;
      map.set(key, { tag: raw, count: 0, source: 'category' });
    });
  } else {
    // Include top popular tags across all categories
    Object.values(CATEGORY_TAG_SUGGESTIONS).forEach((catTags) => {
      const picks = lang === 'bn' ? catTags.bn.slice(0, 2) : catTags.en.slice(0, 2);
      picks.forEach((raw) => {
        const key = raw.toLowerCase();
        if (excludeSet.has(key) || map.has(key)) return;
        map.set(key, { tag: raw, count: 0, source: 'trending' });
      });
    });
  }

  // 3. Keywords extracted from title (for UploadPage smart tag suggestions!)
  if (title.trim()) {
    const stopWords = new Set([
      'the', 'and', 'for', 'with', 'this', 'that', 'from', 'your', 'you', 'how', 'are', 'was',
      'একটা', 'একটি', 'আর', 'এবং', 'করে', 'করতে', 'আমি', 'তুমি', 'থেকে', 'জন্য', 'সাথে', 'এই', 'সেই', 'কিভাবে',
    ]);
    title
      .split(/[\s,।|!?/\\()[\]{}:;"']+/g)
      .map((w) => w.trim().replace(/^#/, ''))
      .filter((w) => w.length >= 3 && w.length <= 24 && !stopWords.has(w.toLowerCase()))
      .slice(0, 6)
      .forEach((word) => {
        const key = word.toLowerCase();
        if (excludeSet.has(key) || map.has(key)) return;
        map.set(key, { tag: word, count: 0, source: 'category' });
      });
  }

  const all = Array.from(map.values());
  if (!q) {
    return all
      .sort((a, b) => {
        if (a.source === 'video' && b.source !== 'video') return b.count > 0 ? 1 : -1;
        if (b.source === 'video' && a.source !== 'video') return a.count > 0 ? -1 : 1;
        if (a.source === 'category' && b.source === 'trending') return -1;
        if (b.source === 'category' && a.source === 'trending') return 1;
        return b.count - a.count;
      })
      .slice(0, maxItems);
  }

  return all
    .map((opt) => {
      const lower = opt.tag.toLowerCase();
      let score = 0;
      if (lower === q) score = 120;
      else if (lower.startsWith(q)) score = 90;
      else if (lower.includes(q)) score = 60;
      if (score > 0 && opt.count > 0) score += Math.min(20, opt.count * 2);
      return { opt, score };
    })
    .filter((i) => i.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, maxItems)
    .map((i) => i.opt);
}

export interface SearchFilterSuggestion {
  id: string;
  label: string;
  sublabel: string;
  kind: 'type' | 'category' | 'location' | 'tag' | 'sort';
  url: string;
}

/**
 * Generates auto-filter suggestions from the user's live search query.
 * E.g. typing "short" -> Shorts filter, typing "ঢাকা" -> Dhaka location filter,
 * typing "গান" -> Music category filter, typing "#vlog" -> #vlog tag filter.
 */
export function getAutoFilterSuggestions(
  query: string,
  videos: VideoRecord[],
  lang: AppLanguage
): SearchFilterSuggestion[] {
  const q = normalizeText(query);
  if (!q) return [];
  const isBn = lang === 'bn';
  const suggestions: SearchFilterSuggestion[] = [];

  // Type hints
  if (/^(short|shorts|reel|reels|শর্ট|শর্টস|রিল)/.test(q)) {
    suggestions.push({
      id: 'type-shorts',
      label: isBn ? 'শুধু শর্টস ভিডিও' : 'Only Shorts',
      sublabel: isBn ? 'টাইপ ফিল্টার' : 'Type filter',
      kind: 'type',
      url: '/search?type=shorts',
    });
  } else if (/^(live|লাইভ|stream|স্ট্রিম)/.test(q)) {
    suggestions.push({
      id: 'type-live',
      label: isBn ? 'লাইভ স্ট্রিম দেখুন' : 'Browse Live streams',
      sublabel: isBn ? 'লাইভ ফিল্টার' : 'Live filter',
      kind: 'type',
      url: '/live',
    });
  } else if (/^(channel|চ্যানেল|creator|ক্রিয়েটর)/.test(q)) {
    suggestions.push({
      id: 'type-channels',
      label: isBn ? 'শুধু চ্যানেল খুঁজুন' : 'Only Channels',
      sublabel: isBn ? 'টাইপ ফিল্টার' : 'Type filter',
      kind: 'type',
      url: '/search?type=channels',
    });
  }

  // Sort hints
  if (/trending|viral|popular|জনপ্রিয়|ভাইরাল|ট্রেন্ডিং/.test(q)) {
    suggestions.push({
      id: 'sort-views',
      label: isBn ? 'সর্বোচ্চ ভিউ অনুযায়ী' : 'Most viewed videos',
      sublabel: isBn ? 'সর্ট ফিল্টার' : 'Sort filter',
      kind: 'sort',
      url: '/search?sort=views',
    });
  } else if (/new|latest|today|নতুন|আজকের|সর্বশেষ/.test(q)) {
    suggestions.push({
      id: 'sort-latest',
      label: isBn ? 'আজকের নতুন ভিডিও' : 'Uploaded today',
      sublabel: isBn ? 'সময় ফিল্টার' : 'Date filter',
      kind: 'sort',
      url: '/search?date=day&sort=latest',
    });
  }

  // Category auto-match (both BN & EN)
  VIDEO_CATEGORIES.forEach((cat) => {
    const en = cat.nameEn.toLowerCase();
    const bn = cat.nameBn.toLowerCase();
    const slug = cat.slug.toLowerCase();
    if (en.includes(q) || bn.includes(q) || slug.includes(q) || q.includes(en) || q.includes(bn)) {
      suggestions.push({
        id: `cat-${cat.slug}`,
        label: isBn ? `ক্যাটাগরি: ${cat.nameBn}` : `Category: ${cat.nameEn}`,
        sublabel: isBn ? 'অটো ফিল্টার' : 'Auto filter',
        kind: 'category',
        url: `/search?cat=${encodeURIComponent(cat.slug)}`,
      });
    }
  });

  // Location auto-match
  const locs = getLocationSuggestions(q, videos, lang, 2);
  locs.forEach((loc) => {
    suggestions.push({
      id: `loc-${loc.value}`,
      label: isBn ? loc.labelBn : loc.labelEn,
      sublabel:
        loc.count && loc.count > 0
          ? isBn
            ? `লোকেশন · ${loc.count}টি ভিডিও`
            : `Location · ${loc.count} videos`
          : isBn
            ? 'লোকেশন ফিল্টার'
            : 'Location filter',
      kind: 'location',
      url: `/search?location=${encodeURIComponent(loc.value)}`,
    });
  });

  // Exact/prefix hashtag suggestion
  if (q.startsWith('#') && q.length > 1) {
    const clean = q.slice(1);
    suggestions.unshift({
      id: `tag-direct-${clean}`,
      label: `#${clean}`,
      sublabel: isBn ? 'ট্যাগ ফিল্টার' : 'Tag filter',
      kind: 'tag',
      url: `/search?tag=${encodeURIComponent(clean)}`,
    });
  }

  // Matching video tags & years (e.g. "নিউ নাটক", "নিউ গান", "2026", "২০২৭")
  const normQ = normalizeUnicode(q);
  if (normQ.length >= 2) {
    const tagCounts = new Map<string, number>();
    videos.forEach((v) => {
      v.tags.forEach((t) => {
        const clean = t.trim().replace(/^#/, '');
        if (!clean) return;
        const normTag = normalizeUnicode(clean);
        if (normTag.includes(normQ) || normQ.includes(normTag) || fuzzyTokenScore(normQ, normTag) >= 0.72) {
          tagCounts.set(clean, (tagCounts.get(clean) || 0) + 1);
        }
      });
    });
    Array.from(tagCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .forEach(([tag, count]) => {
        const id = `tag-match-${normalizeUnicode(tag)}`;
        if (!suggestions.some((s) => s.id === id)) {
          suggestions.push({
            id,
            label: `#${tag}`,
            sublabel: isBn ? `ট্যাগ · ${count}টি ভিডিও` : `Tag · ${count} video${count === 1 ? '' : 's'}`,
            kind: 'tag',
            url: `/search?tag=${encodeURIComponent(tag)}`,
          });
        }
      });

    if (/^(?:19|20)\d{2}$/.test(normQ)) {
      const yearHits = videos.filter((v) =>
        normalizeUnicode(`${v.title} ${v.description} ${v.tags.join(' ')}`).includes(normQ)
      ).length;
      if (yearHits > 0) {
        suggestions.unshift({
          id: `year-${normQ}`,
          label: isBn ? `${normQ} সালের ভিডিও (${yearHits}টি)` : `Videos from ${normQ} (${yearHits})`,
          sublabel: isBn ? 'সাল অনুযায়ী সার্চ' : 'Year match',
          kind: 'tag',
          url: `/search?q=${encodeURIComponent(normQ)}`,
        });
      }
    }
  }

  return suggestions.slice(0, 6);
}

const COMPACT_STRIP_RE = /[\s\-_@#.,:;!?()[\]{}"'\/\\|]+/g;
const TOKEN_SPLIT_RE = /[\s\-_@#.,:;!?()[\]{}"'\/\\|।]+/g;
const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

function normalizeBnDigits(raw: string): string {
  return raw.replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)));
}

const BILINGUAL_SYNONYMS: string[][] = [
  ['new', 'নতুন', 'নিউ', 'latest', 'সর্বশেষ'],
  ['video', 'videos', 'ভিডিও'],
  ['natok', 'natak', 'drama', 'নাটক'],
  ['song', 'songs', 'gan', 'gaan', 'music', 'গান', 'মিউজিক'],
  ['waz', 'waj', 'waaz', 'mahfil', 'bayan', 'ওয়াজ', 'ওয়াজ', 'মাহফিল', 'বয়ান', 'বয়ান'],
  ['news', 'khobor', 'নিউজ', 'খবর', 'সংবাদ'],
  ['funny', 'comedy', 'hasir', 'কমেডি', 'হাসির', 'ফানি'],
  ['vlog', 'ভ্লগ'],
  ['short', 'shorts', 'reel', 'reels', 'শর্ট', 'শর্টস', 'রিল'],
  ['movie', 'movies', 'film', 'cinema', 'সিনেমা', 'মুভি', 'ছবি'],
  ['game', 'gaming', 'গেম', 'গেমিং'],
  ['sport', 'sports', 'cricket', 'football', 'খেলা', 'ক্রিকেট', 'ফুটবল'],
  ['live', 'লাইভ'],
];

const SYNONYM_LOOKUP = new Map<string, string[]>();
for (const group of BILINGUAL_SYNONYMS) {
  for (const term of group) {
    SYNONYM_LOOKUP.set(term, group);
  }
}

function expandSearchToken(tok: string): string[] {
  const syn = SYNONYM_LOOKUP.get(tok);
  return syn ? syn : [tok];
}

function normalizeUnicode(raw: string): string {
  return normalizeBnDigits(String(raw || '').normalize('NFC'))
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function compactText(raw: string): string {
  return normalizeUnicode(raw).replace(COMPACT_STRIP_RE, '');
}

function tokenizeUnicode(raw: string): string[] {
  return normalizeUnicode(raw)
    .split(TOKEN_SPLIT_RE)
    .map((t) => t.trim())
    .filter(Boolean);
}

/**
 * Bounded Damerau-Levenshtein distance supporting adjacent character transpositions
 * (e.g. "nwes" <-> "news" has distance 1) and deletions/insertions ("twng" <-> "twing" = 1).
 */
function damerauLevenshtein(a: string, b: string, maxDist = 2): number {
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > maxDist) return maxDist + 1;
  if (la === 0) return lb;
  if (lb === 0) return la;

  const dp: number[][] = Array.from({ length: la + 1 }, () => new Array<number>(lb + 1).fill(0));
  for (let i = 0; i <= la; i += 1) dp[i][0] = i;
  for (let j = 0; j <= lb; j += 1) dp[0][j] = j;

  for (let i = 1; i <= la; i += 1) {
    let rowMin = maxDist + 1;
    for (let j = 1; j <= lb; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
  }
  return dp[la][lb];
}

function allowedTypoDistance(len: number): number {
  if (len <= 2) return 0;
  if (len <= 5) return 1;
  return 2;
}

function fuzzyTokenScore(qTok: string, targetTok: string): number {
  if (!qTok || !targetTok) return 0;
  if (targetTok === qTok) return 1.0;
  if (targetTok.startsWith(qTok)) return qTok.length >= 2 ? 0.88 : 0.65;
  if (targetTok.includes(qTok) && qTok.length >= 3) return 0.72;
  if (qTok.startsWith(targetTok) && targetTok.length >= 3 && qTok.length - targetTok.length <= 2) return 0.7;

  const maxDist = allowedTypoDistance(Math.max(qTok.length, targetTok.length));
  if (maxDist > 0) {
    const dist = damerauLevenshtein(qTok, targetTok, maxDist);
    if (dist === 1) return 0.76;
    if (dist === 2 && qTok.length >= 5) return 0.56;
  }
  return 0;
}

function fuzzyBestTokenScore(qTok: string, targetTokens: string[]): number {
  let best = 0;
  for (let i = 0; i < targetTokens.length; i += 1) {
    const s = fuzzyTokenScore(qTok, targetTokens[i]);
    if (s > best) best = s;
    if (best === 1) break;
  }
  return best;
}

/**
 * Scores a channel match across name, handle, description, and category (BN + EN)
 * with whitespace-collapse ("twingnews" -> "TWING NEWS"), partial prefix, and typo tolerance.
 */
export function scoreChannelMatch(channel: Channel, rawQuery: string): number {
  const q = normalizeUnicode(rawQuery).replace(/^@/, '');
  if (!q || q.startsWith('#')) return 0;

  const qCompact = compactText(q);
  const qTokens = tokenizeUnicode(q);

  const name = normalizeUnicode(channel.name);
  const handle = normalizeUnicode(channel.handle).replace(/^@/, '');
  const nameCompact = compactText(name);
  const handleCompact = compactText(handle);
  const desc = normalizeUnicode(channel.description);
  const catEn = channel.category ? normalizeUnicode(getCategoryLabel(channel.category, 'en')) : '';
  const catBn = channel.category ? normalizeUnicode(getCategoryLabel(channel.category, 'bn')) : '';

  if (name === q || handle === q || (qCompact.length >= 3 && (nameCompact === qCompact || handleCompact === qCompact))) {
    return 140;
  }
  if (name.startsWith(q) || handle.startsWith(q) || (qCompact.length >= 3 && (nameCompact.startsWith(qCompact) || handleCompact.startsWith(qCompact)))) {
    return 110;
  }
  if (name.includes(q) || handle.includes(q) || (qCompact.length >= 3 && (nameCompact.includes(qCompact) || handleCompact.includes(qCompact)))) {
    return 85;
  }

  // Compacted typo distance (handles "twingnwes", "twngnews", "twingnew")
  if (qCompact.length >= 4 && nameCompact.length >= 4) {
    const maxDist = Math.min(2, Math.max(1, Math.floor(Math.max(qCompact.length, nameCompact.length) / 5)));
    const dName = damerauLevenshtein(qCompact, nameCompact, maxDist);
    if (dName <= maxDist) {
      return 92 - dName * 14;
    }
    if (handleCompact.length >= 4) {
      const dHandle = damerauLevenshtein(qCompact, handleCompact, maxDist);
      if (dHandle <= maxDist) {
        return 86 - dHandle * 14;
      }
    }
  }

  // Token-level fuzzy match (handles "Twing Nwes", "Twng News", "Twing New")
  const primaryTokens = [...tokenizeUnicode(name), ...tokenizeUnicode(handle)];
  if (qTokens.length > 0 && primaryTokens.length > 0) {
    let sum = 0;
    let matched = 0;
    for (const tok of qTokens) {
      const s = fuzzyBestTokenScore(tok, primaryTokens);
      if (s > 0) {
        matched += 1;
        sum += s;
      }
    }
    if (matched === qTokens.length) {
      return Math.round(45 + (sum / qTokens.length) * 48);
    }
    if (matched > 0 && qTokens.length >= 2 && matched / qTokens.length >= 0.5) {
      const avg = sum / qTokens.length;
      if (avg >= 0.42) return Math.round(28 + avg * 30);
    }
  }

  if (desc.includes(q) || catEn.includes(q) || catBn.includes(q)) return 26;

  // Fallback fuzzy check against description / category tokens
  const secondaryTokens = [...tokenizeUnicode(desc), ...tokenizeUnicode(catEn), ...tokenizeUnicode(catBn)];
  if (qTokens.length > 0 && secondaryTokens.length > 0) {
    let matched = 0;
    for (const tok of qTokens) {
      if (tok.length >= 3 && fuzzyBestTokenScore(tok, secondaryTokens) >= 0.72) {
        matched += 1;
      }
    }
    if (matched === qTokens.length) return 20;
  }

  return 0;
}

/**
 * Scores a video match across title, description, tags, channel name/handle,
 * category (BN & EN), and location with fuzzy typo tolerance and partial matching.
 */
export function scoreVideoMatch(
  video: VideoRecord,
  rawQuery: string,
  channelOverride?: { name?: string; handle?: string }
): number {
  const q = normalizeUnicode(rawQuery);
  if (!q) return 1;

  if (q.startsWith('#') && q.length > 1) {
    const needle = q.slice(1);
    const exactTag = video.tags.some((t) => normalizeUnicode(t).replace(/^#/, '') === needle);
    if (exactTag) return 120;
    const partialTag = video.tags.some((t) => {
      const clean = normalizeUnicode(t).replace(/^#/, '');
      return clean.includes(needle) || fuzzyTokenScore(needle, clean) >= 0.75;
    });
    if (partialTag) return 80;
    return normalizeUnicode(`${video.title} ${video.description}`).includes(q) ? 55 : 0;
  }

  const chName = channelOverride?.name || video.channelName || '';
  const chHandle = channelOverride?.handle || video.channelHandle || '';
  const titleNorm = normalizeUnicode(video.title);
  const titleCompact = compactText(titleNorm);
  const qCompact = compactText(q);
  const qTokens = tokenizeUnicode(q);

  const hay = normalizeUnicode(
    [
      video.title,
      video.description,
      chName,
      chHandle,
      video.category,
      getCategoryLabel(video.category, 'en'),
      getCategoryLabel(video.category, 'bn'),
      video.location || '',
      video.tags.join(' '),
    ].join(' ')
  );

  let score = 0;
  if (titleNorm === q) score = 140;
  else if (titleNorm.startsWith(q)) score = 115;
  else if (titleNorm.includes(q)) score = 95;
  else if (qCompact.length >= 4 && titleCompact.includes(qCompact)) score = 88;
  else if (hay.includes(q)) score = 70;
  else if (qCompact.length >= 4 && compactText(`${chName} ${chHandle}`).includes(qCompact)) score = 68;

  if (score > 0) {
    // Boost videos whose channel name also matches strongly
    if (normalizeUnicode(chName).includes(q)) score += 12;
    return score;
  }

  // Fuzzy token matching across video fields
  const titleTokens = tokenizeUnicode(titleNorm);
  const metaTokens = [
    ...tokenizeUnicode(chName),
    ...tokenizeUnicode(chHandle),
    ...tokenizeUnicode(video.tags.join(' ')),
    ...tokenizeUnicode(getCategoryLabel(video.category, 'en')),
    ...tokenizeUnicode(getCategoryLabel(video.category, 'bn')),
    ...tokenizeUnicode(video.location || ''),
    ...tokenizeUnicode(video.description.slice(0, 400)),
  ];
  const allTokens = [...titleTokens, ...metaTokens];

  if (qTokens.length === 0 || allTokens.length === 0) return 0;

  let matchedCount = 0;
  let weightedSum = 0;
  for (const tok of qTokens) {
    const candidates = expandSearchToken(tok);
    let best = 0;
    for (const c of candidates) {
      const tScore = fuzzyBestTokenScore(c, titleTokens);
      const mScore = tScore < 1 ? fuzzyBestTokenScore(c, metaTokens) : 0;
      const s = Math.max(tScore, mScore * 0.88);
      if (s > best) best = s;
      if (best === 1) break;
    }
    if (best >= 0.56) {
      matchedCount += 1;
      weightedSum += best;
    }
  }

  if (matchedCount === qTokens.length) {
    return Math.round(35 + (weightedSum / qTokens.length) * 45);
  }
  if (qTokens.length >= 2 && matchedCount / qTokens.length >= 0.65) {
    return Math.round(22 + (weightedSum / qTokens.length) * 28);
  }
  return 0;
}

/**
 * Matches a video against a free-text query across title, description,
 * channel name/handle, category (BN & EN), tags, and location.
 * Supports multi-word matching, partial matching, Bengali/English, and typo tolerance.
 */
export function videoMatchesQuery(
  video: VideoRecord,
  rawQuery: string,
  channelOverride?: { name?: string; handle?: string }
): boolean {
  return scoreVideoMatch(video, rawQuery, channelOverride) > 0;
}

export function channelMatchesQuery(channel: Channel, rawQuery: string): number {
  return scoreChannelMatch(channel, rawQuery);
}

export function locationMatchesFilter(videoLocation: string | undefined, filterLocation: string): boolean {
  const filter = normalizeText(filterLocation);
  if (!filter) return true;
  const actual = normalizeText(videoLocation || '');
  if (!actual) return false;
  if (actual.includes(filter) || filter.includes(actual)) return true;
  // Cross-match BN/EN preset aliases (e.g., "ঢাকা" matches "Dhaka, Bangladesh")
  const matchedPreset = POPULAR_LOCATIONS.find(
    (p) =>
      p.value.toLowerCase().includes(filter) ||
      p.labelBn.toLowerCase().includes(filter) ||
      p.keywords.some((k) => k === filter || filter.includes(k))
  );
  if (!matchedPreset) return false;
  return matchedPreset.keywords.some((k) => actual.includes(k));
}

export function buildSearchUrl(params: {
  q?: string;
  type?: string;
  cat?: string;
  location?: string;
  tag?: string;
  date?: string;
  dur?: string;
  sort?: string;
}): string {
  const sp = new URLSearchParams();
  if (params.q?.trim()) sp.set('q', params.q.trim());
  if (params.type && params.type !== 'all') sp.set('type', params.type);
  if (params.cat && params.cat !== 'all') sp.set('cat', params.cat);
  if (params.location?.trim()) sp.set('location', params.location.trim());
  if (params.tag?.trim()) sp.set('tag', params.tag.trim().replace(/^#/, ''));
  if (params.date && params.date !== 'any') sp.set('date', params.date);
  if (params.dur && params.dur !== 'any') sp.set('dur', params.dur);
  if (params.sort && params.sort !== 'relevance') sp.set('sort', params.sort);
  const qs = sp.toString();
  return qs ? `/search?${qs}` : '/search';
}
