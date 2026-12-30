import type { Channel, LiveStream, Playlist, VideoRecord } from '../types/media';

const SITE_NAME = 'TWING BOX';
const PAGE_JSONLD_ID = 'twingbox-page-jsonld';

function getCanonicalOrigin(): string {
  if (typeof window === 'undefined') return 'https://www.twingbox.com';
  return /^twingbox\.com$/i.test(window.location.hostname)
    ? 'https://www.twingbox.com'
    : window.location.origin;
}

export interface ClientSeoOptions {
  title: string;
  description: string;
  path?: string;
  robots?: string;
  type?: string;
  image?: string;
  jsonLd?: Record<string, unknown> | Record<string, unknown>[];
}

function cleanText(input: string, maxLen: number): string {
  return String(input || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function upsertMeta(attr: 'name' | 'property', key: string, content: string): void {
  if (typeof document === 'undefined') return;
  let el = document.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  if (el.getAttribute('content') !== content) {
    el.setAttribute('content', content);
  }
}

function upsertCanonical(href: string): void {
  if (typeof document === 'undefined') return;
  let el = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!el) {
    el = document.createElement('link');
    el.rel = 'canonical';
    document.head.appendChild(el);
  }
  if (el.getAttribute('href') !== href) {
    el.setAttribute('href', href);
  }
}

function upsertPageJsonLd(data?: Record<string, unknown> | Record<string, unknown>[]): void {
  if (typeof document === 'undefined') return;
  const existing = document.getElementById(PAGE_JSONLD_ID);
  if (!data) {
    if (existing) existing.remove();
    return;
  }
  const payload = Array.isArray(data)
    ? { '@context': 'https://schema.org', '@graph': data }
    : { '@context': 'https://schema.org', ...data };
  const text = JSON.stringify(payload);
  if (existing) {
    if (existing.textContent !== text) existing.textContent = text;
    return;
  }
  const script = document.createElement('script');
  script.id = PAGE_JSONLD_ID;
  script.type = 'application/ld+json';
  script.textContent = text;
  document.head.appendChild(script);
}

export function formatIsoDuration(sec: number): string | undefined {
  const s = Math.max(0, Math.floor(sec));
  if (!Number.isFinite(s) || s <= 0) return undefined;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  return `PT${h > 0 ? `${h}H` : ''}${m > 0 ? `${m}M` : ''}${rem > 0 || (h === 0 && m === 0) ? `${rem}S` : ''}`;
}

function toAbsoluteUrl(raw?: string): string {
  if (typeof window === 'undefined') return '';
  const origin = getCanonicalOrigin();
  const clean = String(raw || '').trim();
  if (!clean) return `${origin}/pwa-512x512.png`;
  if (/^https?:\/\//i.test(clean)) return clean;
  if (clean.startsWith('/')) return `${origin}${clean}`;
  return `${origin}/pwa-512x512.png`;
}

export function applyPageSeo(opts: ClientSeoOptions): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const origin = getCanonicalOrigin();
  const title = cleanText(opts.title, 140) || SITE_NAME;
  const description = cleanText(opts.description, 240);
  const canonical = opts.path
    ? opts.path.startsWith('http')
      ? opts.path
      : `${origin}${opts.path.startsWith('/') ? opts.path : `/${opts.path}`}`
    : `${origin}${window.location.pathname}`;
  const image = toAbsoluteUrl(opts.image);
  const robots = opts.robots || 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1';
  const ogType = opts.type || 'website';

  if (document.title !== title) document.title = title;
  upsertMeta('name', 'description', description);
  upsertMeta('name', 'robots', robots);
  upsertCanonical(canonical);

  upsertMeta('property', 'og:type', ogType);
  upsertMeta('property', 'og:url', canonical);
  upsertMeta('property', 'og:title', title);
  upsertMeta('property', 'og:description', description);
  upsertMeta('property', 'og:image', image);

  upsertMeta('name', 'twitter:title', title);
  upsertMeta('name', 'twitter:description', description);
  upsertMeta('name', 'twitter:image', image);

  upsertPageJsonLd(opts.jsonLd);
}

export function applyVideoSeo(video: VideoRecord, isShort = false): void {
  if (typeof window === 'undefined') return;
  const origin = getCanonicalOrigin();
  const title = cleanText(video.title || `${SITE_NAME} Video`, 120);
  const channelName = cleanText(video.channelName || SITE_NAME, 80);
  const description = cleanText(
    video.description || `Watch "${title}" by ${channelName} on ${SITE_NAME}.`,
    240
  );
  const path = isShort
    ? `/shorts?id=${encodeURIComponent(video.videoId)}`
    : `/watch/${encodeURIComponent(video.videoId)}`;
  const canonical = `${origin}${path}`;
  const thumb = toAbsoluteUrl(video.thumbnailUrl);
  const durationIso = formatIsoDuration(video.durationSec);
  const isYt = video.sourceType === 'youtube' && Boolean(video.externalVideoId);
  const uploadDate = video.createdAtMs > 0 ? new Date(video.createdAtMs).toISOString() : new Date().toISOString();
  const robots =
    video.visibility === 'private'
      ? 'noindex, nofollow'
      : video.visibility === 'unlisted'
        ? 'noindex, follow'
        : 'index, follow, max-image-preview:large, max-video-preview:-1';

  const videoLd: Record<string, unknown> = {
    '@type': 'VideoObject',
    name: title,
    description,
    thumbnailUrl: [thumb],
    uploadDate,
    isFamilyFriendly: !video.ageRestricted,
    publisher: {
      '@type': 'Organization',
      name: SITE_NAME,
      logo: { '@type': 'ImageObject', url: `${origin}/pwa-512x512.png` },
    },
    author: {
      '@type': 'Person',
      name: channelName,
      url: `${origin}/channel/${encodeURIComponent(video.ownerUid)}`,
    },
    interactionStatistic: [
      {
        '@type': 'InteractionCounter',
        interactionType: { '@type': 'WatchAction' },
        userInteractionCount: Math.max(0, Math.floor(video.views || 0)),
      },
      {
        '@type': 'InteractionCounter',
        interactionType: { '@type': 'LikeAction' },
        userInteractionCount: Math.max(0, Math.floor(video.likesCount || 0)),
      },
    ],
    ...(durationIso ? { duration: durationIso } : {}),
    ...(video.category ? { genre: video.category } : {}),
    ...(video.tags?.length ? { keywords: video.tags.slice(0, 12).join(', ') } : {}),
    ...(isYt
      ? { embedUrl: `https://www.youtube.com/embed/${video.externalVideoId}` }
      : video.videoUrl
        ? { contentUrl: toAbsoluteUrl(video.videoUrl), embedUrl: canonical }
        : { embedUrl: canonical }),
  };

  const breadcrumbLd: Record<string, unknown> = {
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: SITE_NAME, item: `${origin}/` },
      {
        '@type': 'ListItem',
        position: 2,
        name: isShort ? 'Shorts' : video.category ? video.category.charAt(0).toUpperCase() + video.category.slice(1) : 'Videos',
        item: isShort ? `${origin}/shorts` : `${origin}/`,
      },
      { '@type': 'ListItem', position: 3, name: title, item: canonical },
    ],
  };

  applyPageSeo({
    title: `${title} – ${channelName} | ${SITE_NAME}`,
    description,
    path,
    robots,
    type: 'video.other',
    image: thumb,
    jsonLd: [videoLd, breadcrumbLd],
  });
}

export function applyChannelSeo(channel: Channel): void {
  if (typeof window === 'undefined') return;
  const origin = getCanonicalOrigin();
  const name = cleanText(channel.name || `${SITE_NAME} Channel`, 100);
  const handle = cleanText(channel.handle || '', 60);
  const description = cleanText(
    channel.description || `Watch videos, Shorts, and updates from ${name} on ${SITE_NAME}.`,
    240
  );
  const path = `/channel/${encodeURIComponent(channel.uid)}`;
  const canonical = `${origin}${path}`;
  const image = toAbsoluteUrl(channel.bannerUrl || channel.avatarUrl);
  const avatar = toAbsoluteUrl(channel.avatarUrl || channel.bannerUrl);

  applyPageSeo({
    title: `${name}${handle ? ` (${handle})` : ''} – ${SITE_NAME}`,
    description,
    path,
    type: 'profile',
    image,
    jsonLd: [
      {
        '@type': 'ProfilePage',
        name,
        url: canonical,
        description,
        mainEntity: {
          '@type': 'Person',
          name,
          ...(handle ? { alternateName: handle } : {}),
          description,
          image: avatar,
          url: canonical,
          interactionStatistic: {
            '@type': 'InteractionCounter',
            interactionType: { '@type': 'FollowAction' },
            userInteractionCount: Math.max(0, Math.floor(channel.subscribersCount || 0)),
          },
        },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: SITE_NAME, item: `${origin}/` },
          { '@type': 'ListItem', position: 2, name, item: canonical },
        ],
      },
    ],
  });
}

export function applyLiveSeo(stream: LiveStream): void {
  if (typeof window === 'undefined') return;
  const title = cleanText(stream.title || `${SITE_NAME} Live`, 120);
  const channelName = cleanText(stream.channelName || SITE_NAME, 80);
  const description = cleanText(
    stream.description || `Watch ${title} live from ${channelName} on ${SITE_NAME}.`,
    240
  );
  const path = `/live/${encodeURIComponent(stream.streamId)}`;
  const thumb = toAbsoluteUrl(stream.thumbnailUrl);
  const uploadDate = stream.createdAtMs > 0 ? new Date(stream.createdAtMs).toISOString() : new Date().toISOString();

  applyPageSeo({
    title: `${title} – Live | ${SITE_NAME}`,
    description,
    path,
    type: 'video.other',
    image: thumb,
    jsonLd: {
      '@type': 'VideoObject',
      name: title,
      description,
      thumbnailUrl: [thumb],
      uploadDate,
      publication: {
        '@type': 'BroadcastEvent',
        isLiveBroadcast: stream.status === 'live',
        startDate: stream.scheduledFor || uploadDate,
      },
      author: { '@type': 'Person', name: channelName },
    },
  });
}

export function applyPlaylistSeo(playlist: Playlist): void {
  if (typeof window === 'undefined') return;
  const origin = getCanonicalOrigin();
  const title = cleanText(playlist.title || `${SITE_NAME} Playlist`, 120);
  const description = cleanText(
    playlist.description || `Watch the "${title}" playlist on ${SITE_NAME}.`,
    240
  );
  const path = `/playlist/${encodeURIComponent(playlist.playlistId)}`;
  const robots = playlist.visibility === 'private' ? 'noindex, nofollow' : 'index, follow';

  applyPageSeo({
    title: `${title} – Playlist | ${SITE_NAME}`,
    description,
    path,
    robots,
    image: toAbsoluteUrl(playlist.thumbnailUrl),
    jsonLd: {
      '@type': 'CollectionPage',
      name: title,
      description,
      url: `${origin}${path}`,
      mainEntity: {
        '@type': 'ItemList',
        numberOfItems: playlist.videoIds?.length || 0,
      },
    },
  });
}
