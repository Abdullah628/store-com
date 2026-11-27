import Link from 'next/link';
import type { BlogPost } from '@/lib/types';
import SmartImage from '@/components/shared/SmartImage';

/**
 * Single article tile on the blog index grid. Rounded image with the
 * category chip in the top-left corner, title underneath, and a
 * date · author meta line beneath the title.
 *
 * Date format matches the Figma ("Mar 23, 2026"). Falls back to "—"
 * when publishedAt is missing (shouldn't happen for published posts,
 * but defensive).
 */
export default function ArticleCard({ post }: { post: BlogPost }) {
  const meta = formatMeta(post.publishedAt, post.author.name);
  return (
    <article>
      <Link
        href={`/blog/${post.slug}`}
        className="group block overflow-hidden rounded-card border border-ink-100 bg-white"
      >
        <div className="relative aspect-[4/3] overflow-hidden bg-ink-100">
          {post.heroImageUrl ? (
            <SmartImage
              src={post.heroImageUrl}
              alt={post.title}
              sizes="(max-width:640px) 100vw, (max-width:1024px) 50vw, 33vw"
              className="transition group-hover:scale-[1.03]"
            />
          ) : (
            <PlaceholderHero />
          )}
          {post.category && (
            <span className="absolute left-3 top-3 inline-flex items-center rounded-full bg-white/90 px-3 py-1 text-xs font-semibold text-ink-900 shadow-sm backdrop-blur">
              {post.category}
            </span>
          )}
        </div>
      </Link>
      <Link
        href={`/blog/${post.slug}`}
        className="mt-4 block text-base font-semibold text-ink-900 hover:text-ink-700"
      >
        {post.title}
      </Link>
      {meta && <p className="mt-1 text-xs text-ink-500">{meta}</p>}
    </article>
  );
}

function formatMeta(publishedAt: string | null, author: string): string {
  const parts: string[] = [];
  if (publishedAt) {
    try {
      parts.push(
        new Date(publishedAt).toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        }),
      );
    } catch {
      // ignore — bad date string
    }
  }
  if (author) parts.push(author);
  return parts.join(' . ');
}

function PlaceholderHero() {
  return (
    <svg viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice" className="h-full w-full" aria-hidden>
      <rect width="400" height="300" fill="#F4ECDA" />
      <circle cx="200" cy="170" r="70" fill="#E8D7A5" />
      <circle cx="180" cy="160" r="6" fill="#0F0F0F" />
      <circle cx="220" cy="160" r="6" fill="#0F0F0F" />
      <path d="M180 190 q20 14 40 0" stroke="#0F0F0F" strokeWidth="3" fill="none" strokeLinecap="round" />
    </svg>
  );
}
