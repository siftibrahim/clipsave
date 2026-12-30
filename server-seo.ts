import type { Express, Request } from 'express';

interface SeoSubsystemOptions {
  firebaseProjectId: string;
  firebaseDatabaseId: string;
  siteName?: string;
}

type FirestoreField = {
  stringValue?: string;
  booleanValue?: boolean;
  integerValue?: string;
  doubleValue?: number;
  timestampValue?: string;
  arrayValue?: { values?: FirestoreField[] };
};

type FirestoreDoc = {
  name?: string;
  fields?: Record<string, FirestoreField>;
  updateTime?: string;
};

interface SitemapShardEntry {
  xml: string;
  lastmod: string;
  count: number;
}

interface OriginSitemapSnapshot {
  indexXml: string;
  staticXml: string;
  videos: SitemapShardEntry[];
  channels: SitemapShardEntry[];
  playlists: SitemapShardEntry[];
  live: SitemapShardEntry[];
  expiresAt: number;
}

const SHARD_SIZE = 1000;
const QUERY_BATCH_SIZE = 500;
const MAX_DOCS_PER_COLLECTION = 25000;
const SITEMAP_TTL_MS = 10 * 60 * 1000;

function escapeXml(input: string): string {
  return String(input || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeHtml(input: string): string {
  return String(input || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
}

function cleanText(input: string, maxLen: number): string {
  return String(input || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function toAbsUrl(rawUrl: string, origin: string): string {
  const clean = String(rawUrl || '').trim();
  if (!clean) return '';
  if (/^https?:\/\//i.test(clean)) return clean;
  if (clean.startsWith('/')) return `${origin}${clean}`;
  return '';
}

function docIdFromName(name?: string): string {
  if (!name) return '';
  const idx = name.lastIndexOf('/');
  return idx >= 0 ? name.slice(idx + 1) : name;
}

function readString(fields: Record<string, FirestoreField> | undefined, key: string): string {
  return fields?.[key]?.stringValue ? String(fields[key].stringValue) : '';
}

function readBool(fields: Record<string, FirestoreField> | undefined, key: string): boolean {
  return fields?.[key]?.booleanValue === true;
}

function readNumber(fields: Record<string, FirestoreField> | undefined, key: string): number {
  const f = fields?.[key];
  if (!f) return 0;
  if (typeof f.integerValue === 'string') {
    const n = Number(f.integerValue);
    return Number.isFinite(n) ? n : 0;
  }
  if (typeof f.doubleValue === 'number' && Number.isFinite(f.doubleValue)) {
    return f.doubleValue;
  }
  return 0;
}

function readStringArray(fields: Record<string, FirestoreField> | undefined, key: string): string[] {
  const values = fields?.[key]?.arrayValue?.values;
  if (!Array.isArray(values)) return [];
  return values
    .map((v) => (typeof v?.stringValue === 'string' ? v.stringValue.trim() : ''))
    .filter(Boolean);
}

function readDateIso(fields: Record<string, FirestoreField> | undefined, key: string, fallback?: string): string {
  const f = fields?.[key];
  if (f?.timestampValue) {
    const ms = Date.parse(f.timestampValue);
    if (Number.isFinite(ms)) return new Date(ms).toISOString();
  }
  const num = readNumber(fields, `${key}Ms`) || readNumber(fields, key);
  if (num > 1_000_000_000_000) {
    return new Date(num).toISOString();
  }
  if (fallback) {
    const ms = Date.parse(fallback);
    if (Number.isFinite(ms)) return new Date(ms).toISOString();
  }
  return new Date().toISOString();
}

function formatIsoDuration(sec: number): string | undefined {
  const s = Math.max(0, Math.floor(sec));
  if (!Number.isFinite(s) || s <= 0) return undefined;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  return `PT${h > 0 ? `${h}H` : ''}${m > 0 ? `${m}M` : ''}${rem > 0 || (h === 0 && m === 0) ? `${rem}S` : ''}`;
}

function maxIso(a: string, b: string): string {
  if (!a) return b;
  if (!b) return a;
  return Date.parse(b) > Date.parse(a) ? b : a;
}

function wrapUrlset(entries: string[], extraNamespaces = ''): string {
  const ns = extraNamespaces ? `\n        ${extraNamespaces}` : '';
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"${ns}>\n${entries.join('\n')}\n</urlset>\n`;
}

function chunkArray<T>(items: T[], size: number): T[][] {
  if (items.length === 0) return [];
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

function buildUrlEntry(entry: {
  loc: string;
  lastmod?: string;
  changefreq?: string;
  priority?: string;
  extraXml?: string;
}): string {
  const parts = [
    `<loc>${escapeXml(entry.loc)}</loc>`,
    entry.lastmod ? `<lastmod>${escapeXml(entry.lastmod)}</lastmod>` : '',
    entry.changefreq ? `<changefreq>${escapeXml(entry.changefreq)}</changefreq>` : '',
    entry.priority ? `<priority>${escapeXml(entry.priority)}</priority>` : '',
    entry.extraXml || '',
  ].filter(Boolean);
  return `  <url>\n    ${parts.join('\n    ')}\n  </url>`;
}

export function resolveSiteOrigin(req: Request): string {
  const envUrl = String(process.env.SITE_URL || process.env.APP_URL || '').trim();
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || '')
    .split(',')[0]
    .trim();
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https')
    .split(',')[0]
    .trim();

  // Prefer the canonical www.twingbox.com domain whenever running on twingbox.com
  if (host && !/localhost|127\.0\.0\.1|0\.0\.0\.0/i.test(host)) {
    const cleanHost = /^twingbox\.com$/i.test(host) ? 'www.twingbox.com' : host;
    return `${proto === 'http' ? 'http' : 'https'}://${cleanHost}`;
  }
  if (envUrl && /^https?:\/\//i.test(envUrl)) {
    return envUrl
      .replace(/\/+$/, '')
      .replace(/^https?:\/\/twingbox\.com(?=$|\/)/i, 'https://www.twingbox.com');
  }
  return 'https://www.twingbox.com';
}

interface PageSeoMeta {
  title: string;
  description: string;
  canonicalUrl: string;
  robots?: string;
  type?: string;
  image?: string;
  imageAlt?: string;
  videoUrl?: string;
  videoMime?: string;
  jsonLd?: Record<string, unknown> | Record<string, unknown>[];
}

export function injectPageSeo(html: string, meta: PageSeoMeta): string {
  const safeTitle = escapeHtml(cleanText(meta.title, 140));
  const safeDesc = escapeHtml(cleanText(meta.description, 260));
  const safeUrl = escapeHtml(meta.canonicalUrl);
  const safeRobots = escapeHtml(meta.robots || 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1');
  const safeType = escapeHtml(meta.type || 'website');
  const safeImage = meta.image ? escapeHtml(meta.image) : '';
  const safeImageAlt = meta.imageAlt ? escapeHtml(cleanText(meta.imageAlt, 140)) : safeTitle;

  let out = html
    .replace(/<title>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`)
    .replace(/<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i, `<meta name="description" content="${safeDesc}" />`)
    .replace(/<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/i, `<meta name="robots" content="${safeRobots}" />`)
    .replace(/<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i, `<link rel="canonical" href="${safeUrl}" />`)
    .replace(/<meta\s+property="og:type"\s+content="[^"]*"\s*\/?>/i, `<meta property="og:type" content="${safeType}" />`)
    .replace(/<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i, `<meta property="og:url" content="${safeUrl}" />`)
    .replace(/<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i, `<meta property="og:title" content="${safeTitle}" />`)
    .replace(/<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i, `<meta property="og:description" content="${safeDesc}" />`)
    .replace(/<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i, `<meta name="twitter:title" content="${safeTitle}" />`)
    .replace(/<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i, `<meta name="twitter:description" content="${safeDesc}" />`);

  if (safeImage) {
    if (/<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i.test(out)) {
      out = out.replace(/<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i, `<meta property="og:image" content="${safeImage}" />`);
    }
    if (/<meta\s+property="og:image:alt"\s+content="[^"]*"\s*\/?>/i.test(out)) {
      out = out.replace(/<meta\s+property="og:image:alt"\s+content="[^"]*"\s*\/?>/i, `<meta property="og:image:alt" content="${safeImageAlt}" />`);
    }
    if (/<meta\s+name="twitter:image"\s+content="[^"]*"\s*\/?>/i.test(out)) {
      out = out.replace(/<meta\s+name="twitter:image"\s+content="[^"]*"\s*\/?>/i, `<meta name="twitter:image" content="${safeImage}" />`);
    }
  }

  const extras: string[] = [];
  if (meta.videoUrl) {
    const safeVid = escapeHtml(meta.videoUrl);
    extras.push(`<meta property="og:video" content="${safeVid}" />`);
    extras.push(`<meta property="og:video:secure_url" content="${safeVid}" />`);
    if (meta.videoMime) {
      extras.push(`<meta property="og:video:type" content="${escapeHtml(meta.videoMime)}" />`);
    }
  }
  if (meta.jsonLd) {
    const payload = Array.isArray(meta.jsonLd)
      ? { '@context': 'https://schema.org', '@graph': meta.jsonLd }
      : { '@context': 'https://schema.org', ...meta.jsonLd };
    extras.push(`<script id="twingbox-page-jsonld" type="application/ld+json">${safeJsonLd(payload)}</script>`);
  }

  if (extras.length > 0) {
    out = out.replace('</head>', `    ${extras.join('\n    ')}\n  </head>`);
  }
  return out;
}

export function createSeoSubsystem(options: SeoSubsystemOptions) {
  const { firebaseProjectId, firebaseDatabaseId, siteName = 'TWING BOX' } = options;
  const dbSegment =
    firebaseDatabaseId === '(default)' ? '(default)' : encodeURIComponent(firebaseDatabaseId);
  const snapshots = new Map<string, OriginSitemapSnapshot>();
  const inflight = new Map<string, Promise<OriginSitemapSnapshot>>();

  async function fetchPublicDocFields(
    col: 'videos' | 'channels' | 'playlists' | 'liveStreams',
    docId: string
  ): Promise<{ fields: Record<string, FirestoreField>; updateTime?: string } | null> {
    if (!firebaseProjectId || !/^[a-zA-Z0-9_-]{1,128}$/.test(docId)) return null;
    try {
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${dbSegment}/documents/${col}/${encodeURIComponent(docId)}`;
      const resp = await fetch(url, { signal: AbortSignal.timeout(2500) });
      if (!resp.ok) return null;
      const json = (await resp.json()) as FirestoreDoc;
      if (!json.fields) return null;
      return { fields: json.fields, updateTime: json.updateTime };
    } catch {
      return null;
    }
  }

  /**
   * Cursor-paginated Firestore REST query ordered by __name__ (no composite index needed).
   * Automatically fetches all public documents up to MAX_DOCS_PER_COLLECTION.
   */
  async function fetchAllPublicDocs(
    collectionId: string,
    fieldPath: string,
    op: 'EQUAL' | 'IN',
    value: { stringValue?: string; booleanValue?: boolean; arrayValue?: { values: { stringValue: string }[] } }
  ): Promise<FirestoreDoc[]> {
    if (!firebaseProjectId) return [];
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${dbSegment}/documents:runQuery`;
    const all: FirestoreDoc[] = [];
    let lastDocName = '';

    try {
      while (all.length < MAX_DOCS_PER_COLLECTION) {
        const remaining = MAX_DOCS_PER_COLLECTION - all.length;
        const limit = Math.min(QUERY_BATCH_SIZE, remaining);
        const structuredQuery: Record<string, unknown> = {
          from: [{ collectionId }],
          where: {
            fieldFilter: {
              field: { fieldPath },
              op,
              value,
            },
          },
          orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
          limit,
        };
        if (lastDocName) {
          structuredQuery.startAt = {
            values: [{ referenceValue: lastDocName }],
            before: false,
          };
        }

        const resp = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ structuredQuery }),
          signal: AbortSignal.timeout(6000),
        });
        if (!resp.ok) break;
        const rows = (await resp.json()) as Array<{ document?: FirestoreDoc }>;
        if (!Array.isArray(rows)) break;
        const batch = rows.map((r) => r.document).filter((d): d is FirestoreDoc => Boolean(d && d.fields && d.name));
        if (batch.length === 0) break;

        all.push(...batch);
        const nextCursor = batch[batch.length - 1].name || '';
        if (!nextCursor || nextCursor === lastDocName || batch.length < limit) break;
        lastDocName = nextCursor;
      }
    } catch {
      // Return whatever batches succeeded so sitemaps never fail hard
    }

    return all;
  }

  async function buildSnapshot(origin: string): Promise<OriginSitemapSnapshot> {
    const nowIso = new Date().toISOString();

    // Static core pages shard
    const staticEntries = [
      buildUrlEntry({ loc: `${origin}/`, lastmod: nowIso, changefreq: 'hourly', priority: '1.0' }),
      buildUrlEntry({ loc: `${origin}/shorts`, lastmod: nowIso, changefreq: 'hourly', priority: '0.9' }),
      buildUrlEntry({ loc: `${origin}/live`, lastmod: nowIso, changefreq: 'hourly', priority: '0.8' }),
      buildUrlEntry({ loc: `${origin}/playlists`, lastmod: nowIso, changefreq: 'daily', priority: '0.7' }),
      buildUrlEntry({ loc: `${origin}/privacy`, lastmod: nowIso, changefreq: 'monthly', priority: '0.4' }),
    ];
    const staticXml = wrapUrlset(staticEntries);

    // Parallel cursor-paginated queries across all public collections
    const [videoDocs, channelDocs, playlistDocs, liveDocs] = await Promise.all([
      fetchAllPublicDocs('videos', 'visibility', 'EQUAL', { stringValue: 'public' }),
      fetchAllPublicDocs('channels', 'verified', 'EQUAL', { booleanValue: true }),
      fetchAllPublicDocs('playlists', 'visibility', 'EQUAL', { stringValue: 'public' }),
      fetchAllPublicDocs(
        'liveStreams',
        'status',
        'IN',
        { arrayValue: { values: [{ stringValue: 'live' }, { stringValue: 'scheduled' }] } }
      ),
    ]);

    // 1. Videos & Shorts shards (strictly excludes YouTube embeds & soft-deleted items)
    const videoItems: Array<{ xml: string; lastmod: string }> = [];
    for (const doc of videoDocs) {
      const id = docIdFromName(doc.name);
      const f = doc.fields;
      if (!id || !f) continue;
      if (readBool(f, 'softDeleted')) continue;

      const extYtId = readString(f, 'externalVideoId');
      const isYt =
        readString(f, 'sourceType') === 'youtube' ||
        id.startsWith('yt_') ||
        Boolean(extYtId);
      if (isYt) continue;

      const isShort = readBool(f, 'isShort');
      const title = cleanText(readString(f, 'title') || `${siteName} Video`, 100);
      const rawDesc = readString(f, 'description');
      const channelName = cleanText(readString(f, 'channelName') || siteName, 80);
      const ownerUid = readString(f, 'ownerUid');
      const desc = cleanText(rawDesc || `Watch ${title} by ${channelName} on ${siteName}.`, 2000);
      const thumbUrl = toAbsUrl(readString(f, 'thumbnailUrl'), origin) || `${origin}/pwa-512x512.png`;
      const rawVideoUrl = toAbsUrl(readString(f, 'videoUrl'), origin);
      const durationSec = Math.floor(readNumber(f, 'durationSec'));
      const views = Math.max(0, Math.floor(readNumber(f, 'views')));
      const category = cleanText(readString(f, 'category'), 60);
      const tags = readStringArray(f, 'tags').slice(0, 12);
      const pubDate = readDateIso(f, 'createdAt', doc.updateTime);
      const lastmod = readDateIso(f, 'updatedAt', doc.updateTime);
      const ageRestricted = readBool(f, 'ageRestricted');

      const loc = isShort
        ? `${origin}/shorts?id=${encodeURIComponent(id)}`
        : `${origin}/watch/${encodeURIComponent(id)}`;

      const vParts = [
        `<video:thumbnail_loc>${escapeXml(thumbUrl)}</video:thumbnail_loc>`,
        `<video:title>${escapeXml(title)}</video:title>`,
        `<video:description>${escapeXml(desc)}</video:description>`,
        rawVideoUrl ? `<video:content_loc>${escapeXml(rawVideoUrl)}</video:content_loc>` : '',
        durationSec > 0 && durationSec <= 28800 ? `<video:duration>${durationSec}</video:duration>` : '',
        views > 0 ? `<video:view_count>${views}</video:view_count>` : '',
        `<video:publication_date>${escapeXml(pubDate)}</video:publication_date>`,
        `<video:family_friendly>${ageRestricted ? 'no' : 'yes'}</video:family_friendly>`,
        category ? `<video:category>${escapeXml(category)}</video:category>` : '',
        ownerUid
          ? `<video:uploader info="${escapeXml(`${origin}/channel/${encodeURIComponent(ownerUid)}`)}">${escapeXml(channelName)}</video:uploader>`
          : `<video:uploader>${escapeXml(channelName)}</video:uploader>`,
        ...tags.map((t) => `<video:tag>${escapeXml(cleanText(t, 40))}</video:tag>`),
      ].filter(Boolean);

      videoItems.push({
        lastmod,
        xml: buildUrlEntry({
          loc,
          lastmod,
          changefreq: 'weekly',
          priority: isShort ? '0.8' : '0.9',
          extraXml: `<video:video>\n      ${vParts.join('\n      ')}\n    </video:video>`,
        }),
      });
    }

    const videoShards: SitemapShardEntry[] = chunkArray(videoItems, SHARD_SIZE).map((chunk) => ({
      count: chunk.length,
      lastmod: chunk.reduce((acc, it) => maxIso(acc, it.lastmod), ''),
      xml: wrapUrlset(
        chunk.map((c) => c.xml),
        'xmlns:video="http://www.google.com/schemas/sitemap-video/1.1"'
      ),
    }));

    // 2. Verified Channels shards
    const channelItems: Array<{ xml: string; lastmod: string }> = [];
    for (const doc of channelDocs) {
      const uid = docIdFromName(doc.name);
      const f = doc.fields;
      if (!uid || !f) continue;
      if (readBool(f, 'suspended')) continue;
      const name = cleanText(readString(f, 'name') || `${siteName} Channel`, 100);
      const img = toAbsUrl(readString(f, 'avatarUrl') || readString(f, 'bannerUrl'), origin);
      const lastmod = readDateIso(f, 'updatedAt', doc.updateTime);
      const extraXml = img
        ? `<image:image><image:loc>${escapeXml(img)}</image:loc><image:title>${escapeXml(name)}</image:title></image:image>`
        : '';
      channelItems.push({
        lastmod,
        xml: buildUrlEntry({
          loc: `${origin}/channel/${encodeURIComponent(uid)}`,
          lastmod,
          changefreq: 'daily',
          priority: '0.8',
          extraXml,
        }),
      });
    }

    const channelShards: SitemapShardEntry[] = chunkArray(channelItems, SHARD_SIZE).map((chunk) => ({
      count: chunk.length,
      lastmod: chunk.reduce((acc, it) => maxIso(acc, it.lastmod), ''),
      xml: wrapUrlset(
        chunk.map((c) => c.xml),
        'xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"'
      ),
    }));

    // 3. Public Playlists shards
    const playlistItems: Array<{ xml: string; lastmod: string }> = [];
    for (const doc of playlistDocs) {
      const id = docIdFromName(doc.name);
      const f = doc.fields;
      if (!id || !f) continue;
      const lastmod = readDateIso(f, 'updatedAt', doc.updateTime);
      playlistItems.push({
        lastmod,
        xml: buildUrlEntry({
          loc: `${origin}/playlist/${encodeURIComponent(id)}`,
          lastmod,
          changefreq: 'weekly',
          priority: '0.6',
        }),
      });
    }

    const playlistShards: SitemapShardEntry[] = chunkArray(playlistItems, SHARD_SIZE).map((chunk) => ({
      count: chunk.length,
      lastmod: chunk.reduce((acc, it) => maxIso(acc, it.lastmod), ''),
      xml: wrapUrlset(chunk.map((c) => c.xml)),
    }));

    // 4. Live Streams shards
    const liveItems: Array<{ xml: string; lastmod: string }> = [];
    for (const doc of liveDocs) {
      const id = docIdFromName(doc.name);
      const f = doc.fields;
      if (!id || !f) continue;
      const lastmod = readDateIso(f, 'updatedAt', doc.updateTime);
      liveItems.push({
        lastmod,
        xml: buildUrlEntry({
          loc: `${origin}/live/${encodeURIComponent(id)}`,
          lastmod,
          changefreq: 'always',
          priority: '0.8',
        }),
      });
    }

    const liveShards: SitemapShardEntry[] = chunkArray(liveItems, SHARD_SIZE).map((chunk) => ({
      count: chunk.length,
      lastmod: chunk.reduce((acc, it) => maxIso(acc, it.lastmod), ''),
      xml: wrapUrlset(chunk.map((c) => c.xml)),
    }));

    // Build Master <sitemapindex> listing static + every active shard
    const indexEntries: string[] = [
      `  <sitemap>\n    <loc>${escapeXml(`${origin}/sitemap-static.xml`)}</loc>\n    <lastmod>${escapeXml(nowIso)}</lastmod>\n  </sitemap>`,
    ];

    videoShards.forEach((s, i) => {
      indexEntries.push(
        `  <sitemap>\n    <loc>${escapeXml(`${origin}/sitemap-videos-${i + 1}.xml`)}</loc>\n    <lastmod>${escapeXml(s.lastmod || nowIso)}</lastmod>\n  </sitemap>`
      );
    });
    channelShards.forEach((s, i) => {
      indexEntries.push(
        `  <sitemap>\n    <loc>${escapeXml(`${origin}/sitemap-channels-${i + 1}.xml`)}</loc>\n    <lastmod>${escapeXml(s.lastmod || nowIso)}</lastmod>\n  </sitemap>`
      );
    });
    playlistShards.forEach((s, i) => {
      indexEntries.push(
        `  <sitemap>\n    <loc>${escapeXml(`${origin}/sitemap-playlists-${i + 1}.xml`)}</loc>\n    <lastmod>${escapeXml(s.lastmod || nowIso)}</lastmod>\n  </sitemap>`
      );
    });
    liveShards.forEach((s, i) => {
      indexEntries.push(
        `  <sitemap>\n    <loc>${escapeXml(`${origin}/sitemap-live-${i + 1}.xml`)}</loc>\n    <lastmod>${escapeXml(s.lastmod || nowIso)}</lastmod>\n  </sitemap>`
      );
    });

    const indexXml = `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${indexEntries.join('\n')}\n</sitemapindex>\n`;

    return {
      indexXml,
      staticXml,
      videos: videoShards,
      channels: channelShards,
      playlists: playlistShards,
      live: liveShards,
      expiresAt: Date.now() + SITEMAP_TTL_MS,
    };
  }

  async function getSnapshot(origin: string): Promise<OriginSitemapSnapshot> {
    const cached = snapshots.get(origin);
    if (cached && cached.expiresAt > Date.now()) {
      return cached;
    }
    const existingPromise = inflight.get(origin);
    if (existingPromise) {
      return existingPromise;
    }
    const promise = buildSnapshot(origin)
      .then((snap) => {
        snapshots.set(origin, snap);
        return snap;
      })
      .finally(() => {
        inflight.delete(origin);
      });
    inflight.set(origin, promise);
    return promise;
  }

  function registerRoutes(app: Express): void {
    app.get('/robots.txt', (req, res) => {
      const origin = resolveSiteOrigin(req);
      const body = [
        'User-agent: *',
        'Allow: /',
        'Allow: /watch/',
        'Allow: /shorts',
        'Allow: /channel/',
        'Allow: /live',
        'Allow: /playlists',
        'Allow: /playlist/',
        'Allow: /privacy',
        'Disallow: /admin',
        'Disallow: /studio',
        'Disallow: /upload',
        'Disallow: /library',
        'Disallow: /subscriptions',
        'Disallow: /api/',
        'Disallow: /search',
        '',
        `Sitemap: ${origin}/sitemap.xml`,
        '',
      ].join('\n');
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.send(body);
    });

    // Master Multi-Sitemap Index (single URL to submit in Google Search Console)
    app.get('/sitemap.xml', async (req, res) => {
      const origin = resolveSiteOrigin(req);
      try {
        const snap = await getSnapshot(origin);
        res.setHeader('Content-Type', 'application/xml; charset=utf-8');
        res.setHeader('Cache-Control', 'public, max-age=600, s-maxage=1800');
        res.send(snap.indexXml);
      } catch {
        const fallback = `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <sitemap><loc>${escapeXml(`${origin}/sitemap-static.xml`)}</loc></sitemap>\n</sitemapindex>\n`;
        res.setHeader('Content-Type', 'application/xml; charset=utf-8');
        res.send(fallback);
      }
    });

    // Static core pages shard
    app.get('/sitemap-static.xml', async (req, res) => {
      const origin = resolveSiteOrigin(req);
      const snap = await getSnapshot(origin);
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=600, s-maxage=1800');
      res.send(snap.staticXml);
    });

    // Dynamic paginated shards: videos, channels, playlists, live
    const registerShardRoute = (
      type: 'videos' | 'channels' | 'playlists' | 'live',
      extraNamespaces = ''
    ) => {
      app.get(new RegExp(`^/sitemap-${type}-(\\d+)\\.xml$`), async (req, res) => {
        const pageNum = Number(req.params[0]);
        if (!Number.isInteger(pageNum) || pageNum < 1 || pageNum > 100) {
          res.status(404).type('text/plain').send('Sitemap shard not found');
          return;
        }
        const origin = resolveSiteOrigin(req);
        try {
          const snap = await getSnapshot(origin);
          const list = snap[type];
          const shard = list[pageNum - 1];
          if (!shard) {
            if (pageNum === 1 && list.length === 0) {
              res.setHeader('Content-Type', 'application/xml; charset=utf-8');
              res.setHeader('Cache-Control', 'public, max-age=600, s-maxage=1800');
              res.send(wrapUrlset([], extraNamespaces));
              return;
            }
            res.status(404).type('text/plain').send('Sitemap shard not found');
            return;
          }
          res.setHeader('Content-Type', 'application/xml; charset=utf-8');
          res.setHeader('Cache-Control', 'public, max-age=600, s-maxage=1800');
          res.send(shard.xml);
        } catch {
          res.status(503).type('text/plain').send('Sitemap temporarily unavailable');
        }
      });
    };

    registerShardRoute('videos', 'xmlns:video="http://www.google.com/schemas/sitemap-video/1.1"');
    registerShardRoute('channels', 'xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"');
    registerShardRoute('playlists');
    registerShardRoute('live');
  }

  async function renderSsrHtml(req: Request, baseHtml: string): Promise<string> {
    const origin = resolveSiteOrigin(req);
    const reqPath = req.path || '/';
    const defaultImage = `${origin}/pwa-512x512.png`;

    // Private/internal routes must never be indexed
    if (
      reqPath.startsWith('/admin') ||
      reqPath.startsWith('/studio') ||
      reqPath.startsWith('/upload') ||
      reqPath.startsWith('/library') ||
      reqPath.startsWith('/subscriptions')
    ) {
      return injectPageSeo(baseHtml, {
        title: `${siteName} – Account`,
        description: `Manage your ${siteName} account, uploads, and subscriptions.`,
        canonicalUrl: `${origin}${reqPath}`,
        robots: 'noindex, nofollow',
        image: defaultImage,
      });
    }

    // Search results: noindex, follow (standard YouTube/Google SEO practice)
    if (reqPath === '/search' || reqPath.startsWith('/search/')) {
      const q = cleanText(String(req.query.q || ''), 80);
      return injectPageSeo(baseHtml, {
        title: q ? `${q} – Search | ${siteName}` : `Search Videos & Channels | ${siteName}`,
        description: q
          ? `Search results for "${q}" on ${siteName}. Watch videos, Shorts, and channels.`
          : `Search videos, Shorts, music, tutorials, and channels on ${siteName}.`,
        canonicalUrl: `${origin}/search${q ? `?q=${encodeURIComponent(q)}` : ''}`,
        robots: 'noindex, follow',
        image: defaultImage,
      });
    }

    const watchMatch = /^\/watch\/([^/]+)/.exec(reqPath);
    const channelMatch = /^\/channel\/([^/]+)/.exec(reqPath);
    const playlistMatch = /^\/playlist\/([^/]+)/.exec(reqPath);
    const liveMatch = /^\/live\/([^/]+)/.exec(reqPath);
    const shortId = reqPath === '/shorts' && typeof req.query.id === 'string' ? req.query.id : '';
    const targetVideoId = watchMatch ? decodeURIComponent(watchMatch[1]) : shortId;

    // 1. Video / Short Watch Page
    if (targetVideoId && /^[a-zA-Z0-9_-]{1,128}$/.test(targetVideoId)) {
      const doc = await fetchPublicDocFields('videos', targetVideoId);
      if (doc) {
        const f = doc.fields;
        const vis = readString(f, 'visibility');
        if (vis === 'public' || vis === 'unlisted') {
          const extYtId = readString(f, 'externalVideoId');
          const isYt =
            readString(f, 'sourceType') === 'youtube' ||
            targetVideoId.startsWith('yt_') ||
            Boolean(extYtId);
          if (isYt) {
            return injectPageSeo(baseHtml, {
              title: `${siteName} – Video Unavailable`,
              description: `This video is no longer available on ${siteName}.`,
              canonicalUrl: `${origin}/`,
              robots: 'noindex, nofollow',
              image: defaultImage,
            });
          }

          const vTitle = cleanText(readString(f, 'title') || `${siteName} Video`, 120);
          const vChannel = cleanText(readString(f, 'channelName') || siteName, 80);
          const vOwner = readString(f, 'ownerUid');
          const vDesc = cleanText(
            readString(f, 'description') || `Watch "${vTitle}" by ${vChannel} on ${siteName}.`,
            240
          );
          const vThumb = toAbsUrl(readString(f, 'thumbnailUrl'), origin) || defaultImage;
          const vUrl = toAbsUrl(readString(f, 'videoUrl'), origin);
          const vMime = readString(f, 'mimeType') || 'video/mp4';
          const isShort = Boolean(shortId) || readBool(f, 'isShort');
          const canonical = isShort
            ? `${origin}/shorts?id=${encodeURIComponent(targetVideoId)}`
            : `${origin}/watch/${encodeURIComponent(targetVideoId)}`;
          const durationIso = formatIsoDuration(readNumber(f, 'durationSec'));
          const views = Math.max(0, Math.floor(readNumber(f, 'views')));
          const likes = Math.max(0, Math.floor(readNumber(f, 'likesCount')));
          const category = cleanText(readString(f, 'category'), 60);
          const tags = readStringArray(f, 'tags').slice(0, 12);
          const uploadDate = readDateIso(f, 'createdAt', doc.updateTime);
          const ageRestricted = readBool(f, 'ageRestricted');

          const videoLd: Record<string, unknown> = {
            '@type': 'VideoObject',
            name: vTitle,
            description: vDesc,
            thumbnailUrl: [vThumb],
            uploadDate,
            isFamilyFriendly: !ageRestricted,
            publisher: {
              '@type': 'Organization',
              name: siteName,
              logo: { '@type': 'ImageObject', url: defaultImage },
            },
            author: {
              '@type': 'Person',
              name: vChannel,
              ...(vOwner ? { url: `${origin}/channel/${encodeURIComponent(vOwner)}` } : {}),
            },
            interactionStatistic: [
              {
                '@type': 'InteractionCounter',
                interactionType: { '@type': 'WatchAction' },
                userInteractionCount: views,
              },
              {
                '@type': 'InteractionCounter',
                interactionType: { '@type': 'LikeAction' },
                userInteractionCount: likes,
              },
            ],
            ...(durationIso ? { duration: durationIso } : {}),
            ...(category ? { genre: category } : {}),
            ...(tags.length > 0 ? { keywords: tags.join(', ') } : {}),
            ...(vUrl ? { contentUrl: vUrl, embedUrl: canonical } : { embedUrl: canonical }),
          };

          const breadcrumbLd: Record<string, unknown> = {
            '@type': 'BreadcrumbList',
            itemListElement: [
              { '@type': 'ListItem', position: 1, name: siteName, item: `${origin}/` },
              {
                '@type': 'ListItem',
                position: 2,
                name: isShort ? 'Shorts' : category ? category.charAt(0).toUpperCase() + category.slice(1) : 'Videos',
                item: isShort ? `${origin}/shorts` : `${origin}/`,
              },
              { '@type': 'ListItem', position: 3, name: vTitle, item: canonical },
            ],
          };

          return injectPageSeo(baseHtml, {
            title: `${vTitle} – ${vChannel} | ${siteName}`,
            description: vDesc,
            canonicalUrl: canonical,
            robots: vis === 'unlisted' ? 'noindex, follow' : 'index, follow, max-image-preview:large, max-video-preview:-1',
            type: 'video.other',
            image: vThumb,
            imageAlt: vTitle,
            videoUrl: vUrl || undefined,
            videoMime: vUrl ? vMime : undefined,
            jsonLd: [videoLd, breadcrumbLd],
          });
        }
      }
    }

    // 2. Channel Page
    if (channelMatch) {
      const chUid = decodeURIComponent(channelMatch[1]);
      if (/^[a-zA-Z0-9_-]{1,128}$/.test(chUid)) {
        const doc = await fetchPublicDocFields('channels', chUid);
        if (doc && readBool(doc.fields, 'verified')) {
          const f = doc.fields;
          const cName = cleanText(readString(f, 'name') || `${siteName} Channel`, 100);
          const cHandle = cleanText(readString(f, 'handle'), 60);
          const cDesc = cleanText(
            readString(f, 'description') || `Watch videos, Shorts, and updates from ${cName} on ${siteName}.`,
            240
          );
          const cImg = toAbsUrl(readString(f, 'bannerUrl') || readString(f, 'avatarUrl'), origin) || defaultImage;
          const cAvatar = toAbsUrl(readString(f, 'avatarUrl'), origin) || cImg;
          const subs = Math.max(0, Math.floor(readNumber(f, 'subscribersCount')));
          const canonical = `${origin}/channel/${encodeURIComponent(chUid)}`;

          const profileLd: Record<string, unknown> = {
            '@type': 'ProfilePage',
            name: cName,
            url: canonical,
            description: cDesc,
            mainEntity: {
              '@type': 'Person',
              name: cName,
              ...(cHandle ? { alternateName: cHandle } : {}),
              description: cDesc,
              image: cAvatar,
              url: canonical,
              interactionStatistic: {
                '@type': 'InteractionCounter',
                interactionType: { '@type': 'FollowAction' },
                userInteractionCount: subs,
              },
            },
          };

          const breadcrumbLd: Record<string, unknown> = {
            '@type': 'BreadcrumbList',
            itemListElement: [
              { '@type': 'ListItem', position: 1, name: siteName, item: `${origin}/` },
              { '@type': 'ListItem', position: 2, name: cName, item: canonical },
            ],
          };

          return injectPageSeo(baseHtml, {
            title: `${cName}${cHandle ? ` (${cHandle})` : ''} – ${siteName}`,
            description: cDesc,
            canonicalUrl: canonical,
            type: 'profile',
            image: cImg,
            imageAlt: cName,
            jsonLd: [profileLd, breadcrumbLd],
          });
        }
      }
    }

    // 3. Playlist Page
    if (playlistMatch) {
      const plId = decodeURIComponent(playlistMatch[1]);
      if (/^[a-zA-Z0-9_-]{1,128}$/.test(plId)) {
        const doc = await fetchPublicDocFields('playlists', plId);
        if (doc && readString(doc.fields, 'visibility') === 'public') {
          const f = doc.fields;
          const pTitle = cleanText(readString(f, 'title') || `${siteName} Playlist`, 120);
          const pDesc = cleanText(
            readString(f, 'description') || `Watch the "${pTitle}" playlist on ${siteName}.`,
            240
          );
          const pImg = toAbsUrl(readString(f, 'thumbnailUrl'), origin) || defaultImage;
          const canonical = `${origin}/playlist/${encodeURIComponent(plId)}`;
          const count = readStringArray(f, 'videoIds').length;

          return injectPageSeo(baseHtml, {
            title: `${pTitle} – Playlist | ${siteName}`,
            description: pDesc,
            canonicalUrl: canonical,
            type: 'website',
            image: pImg,
            jsonLd: {
              '@type': 'CollectionPage',
              name: pTitle,
              description: pDesc,
              url: canonical,
              mainEntity: {
                '@type': 'ItemList',
                numberOfItems: count,
              },
            },
          });
        }
      }
    }

    // 4. Live Stream Page
    if (liveMatch) {
      const streamId = decodeURIComponent(liveMatch[1]);
      if (/^[a-zA-Z0-9_-]{1,128}$/.test(streamId)) {
        const doc = await fetchPublicDocFields('liveStreams', streamId);
        if (doc) {
          const f = doc.fields;
          const lTitle = cleanText(readString(f, 'title') || `${siteName} Live`, 120);
          const lChannel = cleanText(readString(f, 'channelName') || siteName, 80);
          const lDesc = cleanText(
            readString(f, 'description') || `Watch ${lTitle} live from ${lChannel} on ${siteName}.`,
            240
          );
          const lThumb = toAbsUrl(readString(f, 'thumbnailUrl'), origin) || defaultImage;
          const status = readString(f, 'status');
          const canonical = `${origin}/live/${encodeURIComponent(streamId)}`;
          const startDate = readString(f, 'scheduledFor') || readDateIso(f, 'createdAt', doc.updateTime);

          return injectPageSeo(baseHtml, {
            title: `${lTitle} – Live | ${siteName}`,
            description: lDesc,
            canonicalUrl: canonical,
            type: 'video.other',
            image: lThumb,
            jsonLd: {
              '@type': 'VideoObject',
              name: lTitle,
              description: lDesc,
              thumbnailUrl: [lThumb],
              uploadDate: readDateIso(f, 'createdAt', doc.updateTime),
              publication: {
                '@type': 'BroadcastEvent',
                isLiveBroadcast: status === 'live',
                startDate,
              },
              author: { '@type': 'Person', name: lChannel },
            },
          });
        }
      }
    }

    // 5. Public hub pages
    if (reqPath === '/shorts' || reqPath.startsWith('/shorts/')) {
      return injectPageSeo(baseHtml, {
        title: `Shorts – Quick Vertical Videos | ${siteName}`,
        description: `Swipe through trending short videos, entertainment clips, music, and creator highlights on ${siteName} Shorts.`,
        canonicalUrl: `${origin}/shorts`,
        image: defaultImage,
      });
    }
    if (reqPath === '/live' || reqPath.startsWith('/live/')) {
      return injectPageSeo(baseHtml, {
        title: `Live Streams & Broadcasts | ${siteName}`,
        description: `Watch live video streams, join real-time chat, and discover upcoming creator broadcasts on ${siteName}.`,
        canonicalUrl: `${origin}/live`,
        image: defaultImage,
      });
    }
    if (reqPath === '/playlists' || reqPath.startsWith('/playlists/')) {
      return injectPageSeo(baseHtml, {
        title: `Playlists & Collections | ${siteName}`,
        description: `Browse curated public video playlists and collections created on ${siteName}.`,
        canonicalUrl: `${origin}/playlists`,
        image: defaultImage,
      });
    }
    if (reqPath === '/privacy' || reqPath === '/privacy-policy') {
      return injectPageSeo(baseHtml, {
        title: `Privacy Policy | ${siteName}`,
        description: `Read the ${siteName} Privacy Policy to learn how we collect, use, and protect your account, uploaded content, and viewing data.`,
        canonicalUrl: `${origin}/privacy`,
        image: defaultImage,
      });
    }

    // Default homepage
    return injectPageSeo(baseHtml, {
      title: `${siteName} – Watch, Upload & Stream Videos & Shorts`,
      description: `Watch, upload, subscribe, comment, and stream videos, Shorts, and live broadcasts on ${siteName} — Bangladesh's fast bilingual video platform.`,
      canonicalUrl: `${origin}/`,
      image: defaultImage,
    });
  }

  return {
    registerRoutes,
    renderSsrHtml,
  };
}
