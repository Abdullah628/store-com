/**
 * One place that understands the video URLs merchants paste in: a hosted
 * link (YouTube / Vimeo / TikTok) or a direct file (.mp4 / .webm / .mov).
 *
 * Used by the player components AND by the SEO layer — Google's video
 * markup needs an embed or content URL plus a thumbnail, and a video with
 * no thumbnail is dropped from video search, so we derive YouTube's
 * automatically.
 */
export type VideoKind = 'youtube' | 'vimeo' | 'tiktok' | 'file' | 'unknown';

export interface ParsedVideo {
  kind: VideoKind;
  id: string;
  /** Player URL for an <iframe>; empty for direct files. */
  embedUrl: string;
  /** Direct media URL for a <video> element; empty for hosted platforms. */
  contentUrl: string;
  /** Still frame we can derive without the merchant uploading one. */
  thumbnailUrl: string;
}

const FILE_RE = /\.(mp4|webm|mov|m4v)(\?.*)?$/i;

export function parseVideoUrl(raw: string): ParsedVideo {
  const url = String(raw || '').trim();
  const empty: ParsedVideo = { kind: 'unknown', id: '', embedUrl: '', contentUrl: '', thumbnailUrl: '' };
  if (!url) return empty;

  if (FILE_RE.test(url)) {
    return { kind: 'file', id: '', embedUrl: '', contentUrl: url, thumbnailUrl: '' };
  }

  let u: URL;
  try {
    u = new URL(url);
  } catch {
    // Not absolute — treat a local upload path as a direct file.
    return FILE_RE.test(url) || url.startsWith('/')
      ? { ...empty, kind: 'file', contentUrl: url }
      : empty;
  }

  const host = u.hostname.replace(/^www\./i, '');

  if (host === 'youtu.be') {
    const id = u.pathname.replace(/^\//, '').split('/')[0];
    return youtube(id);
  }
  if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
    const id =
      u.searchParams.get('v') ||
      (u.pathname.startsWith('/shorts/') ? u.pathname.split('/')[2] : '') ||
      (u.pathname.startsWith('/embed/') ? u.pathname.split('/')[2] : '');
    if (id) return youtube(id);
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const id = u.pathname.replace(/^\/(video\/)?/, '').split('/')[0];
    if (id) {
      return {
        kind: 'vimeo',
        id,
        embedUrl: `https://player.vimeo.com/video/${id}`,
        contentUrl: '',
        // Vimeo thumbnails need an API call; the merchant's own poster
        // image covers this case.
        thumbnailUrl: '',
      };
    }
  }
  if (host === 'tiktok.com') {
    const id = u.pathname.split('/video/')[1]?.split(/[/?]/)[0] || '';
    return {
      kind: 'tiktok',
      id,
      embedUrl: id ? `https://www.tiktok.com/embed/v2/${id}` : url,
      contentUrl: '',
      thumbnailUrl: '',
    };
  }

  return { ...empty, kind: 'unknown', embedUrl: url };
}

function youtube(id: string): ParsedVideo {
  return {
    kind: 'youtube',
    id,
    embedUrl: `https://www.youtube.com/embed/${id}`,
    contentUrl: '',
    thumbnailUrl: id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : '',
  };
}

/** Adds player params (autoplay etc.) to an embed URL. */
export function withPlayerParams(embedUrl: string, params: Record<string, string>): string {
  if (!embedUrl) return '';
  const query = new URLSearchParams(params).toString();
  if (!query) return embedUrl;
  return embedUrl.includes('?') ? `${embedUrl}&${query}` : `${embedUrl}?${query}`;
}

/** Seconds → ISO 8601 duration ("PT1M30S"), which is what schema.org wants. */
export function isoDuration(seconds: number): string {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  if (!total) return '';
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `PT${h ? `${h}H` : ''}${m ? `${m}M` : ''}${s ? `${s}S` : ''}`;
}
