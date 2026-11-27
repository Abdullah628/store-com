import type { BlogPost } from '@/lib/types';

/**
 * Centered article header — category chip, big title, "Mar 23, 2026 .
 * Steve N." meta line. Sits above the hero image.
 */
export default function BlogPostHeader({ post }: { post: BlogPost }) {
  const date = post.publishedAt
    ? new Date(post.publishedAt).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : '';
  return (
    <header className="text-center">
      {post.category && (
        <span className="inline-flex items-center rounded-full bg-ink-100 px-4 py-1 text-xs font-semibold text-ink-800">
          {post.category}
        </span>
      )}
      <h1 className="mx-auto mt-4 max-w-3xl text-2xl font-bold leading-tight text-ink-900 sm:text-3xl">
        {post.title}
      </h1>
      {(date || post.author?.name) && (
        <p className="mt-3 text-xs text-ink-500">
          {[date, post.author?.name].filter(Boolean).join(' . ')}
        </p>
      )}
    </header>
  );
}
