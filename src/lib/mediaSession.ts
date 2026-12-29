interface WebKitVideoElement extends HTMLVideoElement {
  webkitSupportsPresentationMode?: (mode: string) => boolean;
  webkitSetPresentationMode?: (mode: string) => void;
  webkitPresentationMode?: string;
}

export interface MediaSessionMeta {
  title: string;
  artist?: string;
  artworkUrl?: string;
}

export async function toggleVideoPiP(videoEl: HTMLVideoElement | null): Promise<boolean> {
  if (!videoEl) return false;
  try {
    if (document.pictureInPictureElement === videoEl) {
      await document.exitPictureInPicture();
      return false;
    }
    if (typeof videoEl.requestPictureInPicture === 'function' && document.pictureInPictureEnabled) {
      await videoEl.requestPictureInPicture();
      return true;
    }
    const wk = videoEl as WebKitVideoElement;
    if (typeof wk.webkitSupportsPresentationMode === 'function' && wk.webkitSupportsPresentationMode('picture-in-picture')) {
      const nextMode = wk.webkitPresentationMode === 'picture-in-picture' ? 'inline' : 'picture-in-picture';
      wk.webkitSetPresentationMode?.(nextMode);
      return nextMode === 'picture-in-picture';
    }
  } catch {
    // PiP blocked or unsupported in current browser context
  }
  return false;
}

export function attachMediaSession(
  videoEl: HTMLVideoElement | null,
  meta: MediaSessionMeta
): () => void {
  if (!videoEl || typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
    return () => {};
  }

  const ms = navigator.mediaSession;
  try {
    const absoluteArt =
      meta.artworkUrl && /^https?:\/\//i.test(meta.artworkUrl)
        ? meta.artworkUrl
        : meta.artworkUrl
          ? new URL(meta.artworkUrl, window.location.origin).href
          : undefined;

    ms.metadata = new MediaMetadata({
      title: meta.title || 'TWING BOX Video',
      artist: meta.artist || 'TWING BOX',
      album: 'TWING BOX',
      artwork: absoluteArt ? [{ src: absoluteArt, sizes: '512x512', type: 'image/jpeg' }] : [],
    });
  } catch {
    // Ignore MediaMetadata errors on older browsers
  }

  const setHandler = (
    action: MediaSessionAction | 'enterpictureinpicture',
    handler: MediaSessionActionHandler | null
  ) => {
    try {
      ms.setActionHandler(action as MediaSessionAction, handler);
    } catch {
      // Unsupported action in this browser (e.g., enterpictureinpicture)
    }
  };

  setHandler('play', () => {
    void videoEl.play().catch(() => {});
  });
  setHandler('pause', () => {
    videoEl.pause();
  });
  setHandler('seekbackward', (details) => {
    const offset = details.seekOffset || 10;
    videoEl.currentTime = Math.max(0, videoEl.currentTime - offset);
  });
  setHandler('seekforward', (details) => {
    const offset = details.seekOffset || 10;
    const dur = Number.isFinite(videoEl.duration) ? videoEl.duration : videoEl.currentTime + offset;
    videoEl.currentTime = Math.min(dur, videoEl.currentTime + offset);
  });
  setHandler('enterpictureinpicture', () => {
    void toggleVideoPiP(videoEl);
  });

  const syncPlayState = () => {
    try {
      ms.playbackState = videoEl.paused ? 'paused' : 'playing';
    } catch {
      // ignore
    }
  };
  videoEl.addEventListener('play', syncPlayState);
  videoEl.addEventListener('pause', syncPlayState);
  videoEl.addEventListener('ended', syncPlayState);
  syncPlayState();

  return () => {
    videoEl.removeEventListener('play', syncPlayState);
    videoEl.removeEventListener('pause', syncPlayState);
    videoEl.removeEventListener('ended', syncPlayState);
    setHandler('play', null);
    setHandler('pause', null);
    setHandler('seekbackward', null);
    setHandler('seekforward', null);
    setHandler('enterpictureinpicture', null);
  };
}
