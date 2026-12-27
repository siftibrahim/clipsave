export interface VideoChapter {
  timeSec: number;
  label: string;
  rawTime: string;
}

const TIMESTAMP_LINE_RE = /^\s*(?:\[\s*)?(\d{1,2}:[0-5]\d(?::[0-5]\d)?)(?:\s*\])?\s*(?:[-–—|:]\s*)?(.*)$/;

export function parseTimestampSec(raw: string): number | null {
  const parts = raw.trim().split(':').map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 2) {
    const [m, s] = parts;
    if (s >= 60) return null;
    return m * 60 + s;
  }
  if (parts.length === 3) {
    const [h, m, s] = parts;
    if (m >= 60 || s >= 60) return null;
    return h * 3600 + m * 60 + s;
  }
  return null;
}

export function parseVideoChapters(description?: string, durationSec?: number): VideoChapter[] {
  if (!description) return [];
  const lines = description.split(/\r?\n/);
  const found: VideoChapter[] = [];
  const seen = new Set<number>();

  for (const line of lines) {
    const match = TIMESTAMP_LINE_RE.exec(line);
    if (!match) continue;
    const rawTime = match[1];
    const sec = parseTimestampSec(rawTime);
    if (sec === null) continue;
    if (durationSec && durationSec > 0 && sec >= durationSec) continue;
    if (seen.has(sec)) continue;
    const label = (match[2] || '').trim().slice(0, 80);
    if (!label) continue;
    seen.add(sec);
    found.push({ timeSec: sec, label, rawTime });
  }

  found.sort((a, b) => a.timeSec - b.timeSec);
  if (found.length < 2) return [];
  return found.slice(0, 40);
}

export function getActiveChapter(chapters: VideoChapter[], currentTime: number): VideoChapter | null {
  if (!chapters.length) return null;
  let active: VideoChapter | null = chapters[0].timeSec <= currentTime ? chapters[0] : null;
  for (const ch of chapters) {
    if (ch.timeSec <= currentTime) active = ch;
    else break;
  }
  return active;
}

export function formatChapterTime(sec: number): string {
  const total = Math.max(0, Math.floor(sec));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}
