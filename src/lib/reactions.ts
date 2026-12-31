export type PostReactionType = 'like' | 'love' | 'laugh' | 'wow' | 'sad' | 'fire';
export type VideoReactionType = PostReactionType | 'dislike';

export interface EmojiReactionOption {
  id: PostReactionType;
  emoji: string;
  labelBn: string;
  labelEn: string;
  colorClass: string;
}

export const EMOJI_REACTIONS: EmojiReactionOption[] = [
  { id: 'love', emoji: '❤️', labelBn: 'লাভ', labelEn: 'Love', colorClass: 'text-rose-500' },
  { id: 'like', emoji: '👍', labelBn: 'লাইক', labelEn: 'Like', colorClass: 'text-sky-400' },
  { id: 'laugh', emoji: '😂', labelBn: 'হাসি', labelEn: 'Haha', colorClass: 'text-amber-300' },
  { id: 'wow', emoji: '😮', labelBn: 'ওয়াও', labelEn: 'Wow', colorClass: 'text-amber-400' },
  { id: 'sad', emoji: '😢', labelBn: 'দুঃখ', labelEn: 'Sad', colorClass: 'text-blue-300' },
  { id: 'fire', emoji: '🔥', labelBn: 'দারুণ', labelEn: 'Fire', colorClass: 'text-orange-400' },
];

const POSITIVE_SET = new Set<string>(['like', 'love', 'laugh', 'wow', 'sad', 'fire']);

export function isPositiveReaction(r: VideoReactionType | null | undefined): boolean {
  return Boolean(r && POSITIVE_SET.has(r));
}

export function getReactionOption(r: VideoReactionType | null | undefined): EmojiReactionOption | null {
  if (!r || r === 'dislike') return null;
  return EMOJI_REACTIONS.find((opt) => opt.id === r) || null;
}

export function getReactionEmoji(r: VideoReactionType | null | undefined): string | null {
  const opt = getReactionOption(r);
  return opt ? opt.emoji : null;
}

export function parseVideoReaction(raw: unknown): VideoReactionType {
  if (typeof raw === 'string') {
    if (raw === 'dislike') return 'dislike';
    if (POSITIVE_SET.has(raw)) return raw as PostReactionType;
  }
  return 'like';
}

export function parsePostReaction(raw: unknown): PostReactionType {
  if (typeof raw === 'string' && POSITIVE_SET.has(raw)) {
    return raw as PostReactionType;
  }
  return 'love';
}
