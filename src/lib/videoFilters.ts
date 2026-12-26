export type VideoFilterId =
  | 'normal'
  | 'bw'
  | 'vivid'
  | 'warm'
  | 'cool'
  | 'vintage'
  | 'dramatic'
  | 'cinematic'
  | 'fade'
  | 'sepia';

export interface VideoFilterPreset {
  id: VideoFilterId;
  labelEn: string;
  labelBn: string;
  /** Tailwind CSS filter classes applied to <video> and thumbnail preview */
  className: string;
  /** Canvas ctx.filter string for baking thumbnail previews */
  canvasFilter: string;
}

export const VIDEO_FILTER_PRESETS: VideoFilterPreset[] = [
  { id: 'normal', labelEn: 'Normal', labelBn: 'স্বাভাবিক', className: '', canvasFilter: 'none' },
  {
    id: 'bw',
    labelEn: 'B&W',
    labelBn: 'সাদা-কালো',
    className: 'grayscale contrast-110',
    canvasFilter: 'grayscale(100%) contrast(110%)',
  },
  {
    id: 'vivid',
    labelEn: 'Vivid',
    labelBn: 'উজ্জ্বল',
    className: 'saturate-150 contrast-110',
    canvasFilter: 'saturate(150%) contrast(110%)',
  },
  {
    id: 'warm',
    labelEn: 'Warm',
    labelBn: 'উষ্ণ',
    className: 'sepia-[0.25] saturate-125 brightness-105',
    canvasFilter: 'sepia(25%) saturate(125%) brightness(105%)',
  },
  {
    id: 'cool',
    labelEn: 'Cool',
    labelBn: 'শীতল',
    className: 'hue-rotate-[-12deg] saturate-110 brightness-105',
    canvasFilter: 'hue-rotate(-12deg) saturate(110%) brightness(105%)',
  },
  {
    id: 'vintage',
    labelEn: 'Vintage',
    labelBn: 'ভিনটেজ',
    className: 'sepia-[0.45] contrast-95 brightness-95',
    canvasFilter: 'sepia(45%) contrast(95%) brightness(95%)',
  },
  {
    id: 'dramatic',
    labelEn: 'Dramatic',
    labelBn: 'ড্রামাটিক',
    className: 'contrast-125 saturate-90 brightness-95',
    canvasFilter: 'contrast(125%) saturate(90%) brightness(95%)',
  },
  {
    id: 'cinematic',
    labelEn: 'Cinema',
    labelBn: 'সিনেমা',
    className: 'contrast-115 saturate-110 sepia-[0.15]',
    canvasFilter: 'contrast(115%) saturate(110%) sepia(15%)',
  },
  {
    id: 'fade',
    labelEn: 'Fade',
    labelBn: 'হালকা',
    className: 'contrast-90 brightness-110 saturate-85',
    canvasFilter: 'contrast(90%) brightness(110%) saturate(85%)',
  },
  {
    id: 'sepia',
    labelEn: 'Sepia',
    labelBn: 'সেপিয়া',
    className: 'sepia contrast-105',
    canvasFilter: 'sepia(100%) contrast(105%)',
  },
];

export function getVideoFilterPreset(id?: string): VideoFilterPreset {
  return VIDEO_FILTER_PRESETS.find((p) => p.id === id) || VIDEO_FILTER_PRESETS[0];
}

export function getVideoFilterClass(id?: string): string {
  return getVideoFilterPreset(id).className;
}

/** Bake a selected filter preset into a JPEG blob so thumbnails match the filtered video! */
export async function applyFilterToBlob(blob: Blob, filterId?: string): Promise<Blob> {
  const preset = getVideoFilterPreset(filterId);
  if (preset.id === 'normal') return blob;
  try {
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return blob;
    }
    ctx.filter = preset.canvasFilter;
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const out = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.85));
    return out || blob;
  } catch {
    return blob;
  }
}
