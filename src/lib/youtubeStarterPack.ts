import type { VideoCategory, VideoRecord } from '../types/media';
import {
  LIVE_YT_CHANNEL_PREFIX,
  LIVE_YT_VIDEO_PREFIX,
  getYouTubeEmbedUrl,
  getYouTubeThumbnailUrl,
} from './youtube';

export interface StarterYouTubeEmbed {
  id: string;
  title: string;
  description: string;
  category: VideoCategory;
  isShort?: boolean;
}

/**
 * Verified embeddable videos (HTTP 200 via oEmbed) organized across all TWING BOX categories.
 * Native TWING BOX uploads always rank ahead of these embeds.
 */
export const STARTER_YOUTUBE_EMBEDS: StarterYouTubeEmbed[] = [
  // Entertainment — Bangla Natok & Comedy
  {
    id: 'lN0rYj1yKk8',
    title: 'Tin Bekarer Kormoshala | EP 1-7 | Mosharraf Karim, Faruk Ahmed, AKM Hasan',
    description: 'Popular Bangla comedy drama series featuring Mosharraf Karim, Faruk Ahmed, and AKM Hasan.',
    category: 'entertainment',
  },
  {
    id: 'ieR11hHfFDY',
    title: 'সবাই মেম্বার | Sobai Member | Bangla Comedy Natok',
    description: 'Full Bangla comedy natok episode for non-stop laughs and entertainment.',
    category: 'entertainment',
  },
  {
    id: 'gWcUppXoOsA',
    title: 'কালা ঘর | সেরা বাংলা কমেডি নাটক',
    description: 'Classic Bangla comedy drama full episode.',
    category: 'entertainment',
  },
  {
    id: '0JAzNO_2sSQ',
    title: 'Pinik Man 4 | Mosharraf Karim | Bangla Natok',
    description: 'Bangla comedy natok starring Mosharraf Karim.',
    category: 'entertainment',
  },
  {
    id: 'hY7m5jjJ9mM',
    title: 'Funny Cat Compilation | Laugh Out Loud',
    description: 'Hilarious moments and adorable clips with funny cats.',
    category: 'entertainment',
  },

  // Sports — Bangladesh Cricket & Extreme Sports
  {
    id: '10VbfHz1W1Q',
    title: 'Highlights | South Africa vs Bangladesh | 1st T20I',
    description: 'Match highlights from the 1st T20I between South Africa and Bangladesh.',
    category: 'sports',
  },
  {
    id: 'yXouMrB1qTQ',
    title: 'Highlights | South Africa vs Bangladesh | 2nd T20I',
    description: 'Match highlights from the 2nd T20I between South Africa and Bangladesh.',
    category: 'sports',
  },
  {
    id: 'IYhta_eyywY',
    title: 'Highlights | South Africa vs Bangladesh | 3rd T20I',
    description: 'Match highlights from the 3rd T20I between South Africa and Bangladesh.',
    category: 'sports',
  },
  {
    id: 'bTqVqk7FSmY',
    title: 'View From A Blue Moon (4K Ultra HD)',
    description: 'Stunning 4K surfing cinematography following John John Florence.',
    category: 'sports',
  },

  // Music — Bangla & Global
  {
    id: 'mT9Z0nYP70I',
    title: 'Mothura | Coke Studio Bangla | Ankan x Nandita',
    description: 'Official studio performance featuring Ankan and Nandita.',
    category: 'music',
  },
  {
    id: 'F64dv5jNdpI',
    title: 'Patar Bashori - পাতার বাঁশরী | Ishaan & Sunidhi',
    description: 'Melodious Bangla fusion track with official lyrics.',
    category: 'music',
  },
  {
    id: '2OEL4P1Rz04',
    title: 'The Hidden Valley: Ambient Relaxing Music',
    description: 'Peaceful instrumental music for study, focus, and relaxation.',
    category: 'music',
  },
  {
    id: '4xDzrJKXOOY',
    title: 'Synthwave Radio - Beats to Chill & Game To',
    description: 'Continuous retro synthwave beats for relaxing, coding, or gaming.',
    category: 'music',
  },
  {
    id: '9bZkp7q19f0',
    title: 'PSY - GANGNAM STYLE Official Music Video',
    description: 'Global pop hit music video by PSY.',
    category: 'music',
  },

  // Movies — Open-Source Short Films & Trailers
  {
    id: 'aqz-KE-bpKQ',
    title: 'Big Buck Bunny 60fps 4K - Animated Short Film',
    description: 'Award-winning open-source 3D animated comedy short film in 4K 60fps.',
    category: 'movies',
  },
  {
    id: 'eRsGyueVLvQ',
    title: 'Sintel - Fantasy Animated Short Film',
    description: 'Emotional open-source fantasy adventure short film about a young warrior and a baby dragon.',
    category: 'movies',
  },
  {
    id: 'R6MlUcmOul8',
    title: 'Tears of Steel - Sci-Fi VFX Short Film',
    description: 'Futuristic live-action and VFX short film set in Amsterdam.',
    category: 'movies',
  },
  {
    id: 'u1VCP3O8wG0',
    title: 'The Wolverine | Official Trailer 1 [HD]',
    description: 'Official HD theatrical trailer for The Wolverine.',
    category: 'movies',
  },

  // Education — Science & Talks
  {
    id: 'mScpHTIi-kM',
    title: 'Once You Understand Game Theory, You Understand the World',
    description: 'Deep dive into cooperation, competition, and the Prisoner’s Dilemma.',
    category: 'education',
  },
  {
    id: 'arj7oStGLkU',
    title: 'Inside the Mind of a Master Procrastinator | Tim Urban',
    description: 'Entertaining and insightful talk about why we put things off.',
    category: 'education',
  },
  {
    id: 'iCvmsMzlF7o',
    title: 'The Power of Vulnerability | Brené Brown',
    description: 'Popular talk exploring human connection, empathy, and courage.',
    category: 'education',
  },
  {
    id: 'UyyjU8fzEYU',
    title: 'My Stroke of Insight | Jill Bolte Taylor',
    description: 'Remarkable personal story from a neuroanatomist about how the human brain works.',
    category: 'education',
  },

  // Tutorials — Programming & Web Development
  {
    id: 'rfscVS0vtbw',
    title: 'Learn Python - Full Course for Beginners',
    description: 'Complete beginner-friendly Python programming course covering core concepts.',
    category: 'tutorials',
  },
  {
    id: 'PkZNo7MFNFg',
    title: 'Learn JavaScript - Full Course for Beginners',
    description: 'Step-by-step JavaScript programming course from basics to practical skills.',
    category: 'tutorials',
  },
  {
    id: 'pQN-pnXPaVg',
    title: 'HTML Full Course - Build a Website Tutorial',
    description: 'Learn HTML fundamentals and build your first web pages from scratch.',
    category: 'tutorials',
  },
  {
    id: 'x7X9w_GIm1s',
    title: 'Python in 100 Seconds',
    description: 'Fast, clear visual overview of the Python programming language.',
    category: 'tutorials',
  },
  {
    id: 'Tn6-PIqc4UM',
    title: 'React in 100 Seconds',
    description: 'Quick, punchy breakdown of how React works for modern web apps.',
    category: 'tutorials',
  },

  // Technology — AI & Deep Learning
  {
    id: 'aircAruvnKk',
    title: 'But What Is a Neural Network? | Deep Learning Chapter 1',
    description: 'Clear visual introduction to how neural networks learn and recognize patterns.',
    category: 'technology',
  },
  {
    id: 'zjkBMFhNj_g',
    title: 'Intro to Large Language Models',
    description: 'Accessible 1-hour introduction to how modern AI language models work.',
    category: 'technology',
  },
  {
    id: 'kCc8FmEb1nY',
    title: 'Let’s Build GPT: From Scratch, in Code',
    description: 'Hands-on technical walkthrough building a Transformer language model.',
    category: 'technology',
  },

  // Gaming
  {
    id: 'QdBZY2fkU-0',
    title: 'Grand Theft Auto VI Trailer 1',
    description: 'Official reveal trailer for Grand Theft Auto VI.',
    category: 'gaming',
  },
  {
    id: 'MmB9b5njVbA',
    title: 'Official Minecraft Trailer',
    description: 'Classic official trailer for Minecraft.',
    category: 'gaming',
  },

  // Vlog & Travel
  {
    id: 'LXb3EKWsInQ',
    title: 'Costa Rica in 4K 60fps HDR (Ultra HD)',
    description: 'Breathtaking 4K HDR wildlife and tropical nature journey across Costa Rica.',
    category: 'vlog',
  },

  // News — Global Live Streams
  {
    id: 'gCNeDWCI0vo',
    title: 'Al Jazeera English | Live News',
    description: '24/7 international news coverage and live reports.',
    category: 'news',
  },
  {
    id: 'pykpO5kQJ98',
    title: 'Euronews English Live',
    description: 'Live European and world news broadcast.',
    category: 'news',
  },
];

// Deterministic baseline timestamp so ordering stays stable across re-renders
const STARTER_BASE_MS = 1766000000000;

function toStarterVideoRecord(item: StarterYouTubeEmbed, index: number): VideoRecord {
  const ts = STARTER_BASE_MS - index * 3600_000;
  return {
    videoId: `${LIVE_YT_VIDEO_PREFIX}${item.id}`,
    ownerUid: `${LIVE_YT_CHANNEL_PREFIX}${item.id}`,
    channelName: 'TWING BOX',
    title: item.title,
    description: item.description,
    category: item.category,
    tags: [item.category],
    videoFileId: `yt_${item.id}`,
    videoUrl: getYouTubeEmbedUrl(item.id),
    thumbnailUrl: getYouTubeThumbnailUrl(item.id),
    isShort: Boolean(item.isShort),
    durationSec: 0,
    fileSizeBytes: 0,
    mimeType: 'video/mp4',
    visibility: 'public',
    allowDownload: false,
    views: 0,
    likesCount: 0,
    dislikesCount: 0,
    commentsCount: 0,
    sourceType: 'youtube',
    externalVideoId: item.id,
    source: 'server_directory',
    createdAtMs: ts,
    updatedAtMs: ts,
  };
}

export function getStarterPackVideoRecords(
  category?: VideoCategory | 'all',
  query?: string
): VideoRecord[] {
  const qNorm = String(query || '').trim().toLowerCase();
  const qTokens = qNorm ? qNorm.split(/\s+/).filter(Boolean) : [];
  return STARTER_YOUTUBE_EMBEDS.map(toStarterVideoRecord).filter((v) => {
    if (category && category !== 'all' && v.category !== category) return false;
    if (qTokens.length > 0) {
      const hay = `${v.title} ${v.description} ${v.category}`.toLowerCase();
      return qTokens.every((t) => hay.includes(t));
    }
    return true;
  });
}

export function findStarterPackVideoByYtId(ytId: string): VideoRecord | null {
  const idx = STARTER_YOUTUBE_EMBEDS.findIndex((item) => item.id === ytId);
  if (idx < 0) return null;
  return toStarterVideoRecord(STARTER_YOUTUBE_EMBEDS[idx], idx);
}

