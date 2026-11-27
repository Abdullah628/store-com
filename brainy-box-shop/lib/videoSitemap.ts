import type { SitemapVideo } from './types';
import { parseVideoUrl } from './videoUrl';

/** A `<video:video>` entry as Next.js expects it in sitemap.ts. */
export interface SitemapVideoEntry {
  title: string;
  thumbnail_loc: string;
  description: string;
  content_loc?: string;
  player_loc?: string;
  duration?: number;
  publication_date?: string;
  family_friendly: 'yes';
  live: 'no';
}

/** Absolute URL for a crawler — it has no page to resolve relatives against. */
export function absoluteUrl(origin: string, src?: string): string {
  if (!src) return '';
  if (/^https?:\/\//i.test(src)) return src;
  return `${origin}${src.startsWith('/') ? '' : '/'}${src}`;
}

/**
 * Turns a product's videos into sitemap entries. Google requires a title,
 * thumbnail and description plus a playable location, so anything missing
 * one is dropped rather than emitted as invalid markup.
 */
export function toSitemapVideos(
  videos: SitemapVideo[] | undefined,
  origin: string,
): SitemapVideoEntry[] {
  return (videos || [])
    .map((v): SitemapVideoEntry | null => {
      const parsed = parseVideoUrl(v.url);
      const thumbnail = absoluteUrl(origin, v.thumbnailUrl) || parsed.thumbnailUrl;
      const player = parsed.embedUrl;
      const content = parsed.contentUrl ? absoluteUrl(origin, parsed.contentUrl) : '';
      if (!v.title || !thumbnail || (!player && !content)) return null;
      const publication = v.uploadDate ? new Date(v.uploadDate) : null;
      return {
        title: v.title,
        thumbnail_loc: thumbnail,
        description: v.description || v.title,
        ...(content ? { content_loc: content } : {}),
        ...(player ? { player_loc: player } : {}),
        ...(v.durationSeconds ? { duration: v.durationSeconds } : {}),
        ...(publication && !Number.isNaN(publication.getTime())
          ? { publication_date: publication.toISOString() }
          : {}),
        family_friendly: 'yes',
        live: 'no',
      };
    })
    .filter((v): v is SitemapVideoEntry => v !== null);
}
