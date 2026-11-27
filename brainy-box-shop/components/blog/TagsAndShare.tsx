/**
 * Bottom-of-article row. Category chip on the left (acts as a "Tags"
 * pill), social share icons on the right. Matches Figma exactly.
 *
 * Share URLs use share intents that work without a third-party widget
 * library — the visitor's logged-in social app handles the actual
 * post. Encoding the URL + title keeps the previews tidy.
 */
export default function TagsAndShare({
  postUrl,
  postTitle,
  category,
}: {
  postUrl: string;
  postTitle: string;
  category: string;
}) {
  const url = encodeURIComponent(postUrl);
  const text = encodeURIComponent(postTitle);
  return (
    <div className="mt-10 flex flex-wrap items-center justify-between gap-4 border-t border-ink-100 pt-6">
      <div className="flex items-center gap-2 text-sm text-ink-700">
        <span className="font-semibold">Tags</span>
        {category && (
          <a
            href={`/blog?category=${encodeURIComponent(category)}`}
            className="rounded-full bg-ink-100 px-3 py-1 text-xs font-semibold text-ink-700 hover:text-ink-900"
          >
            {category}
          </a>
        )}
      </div>

      <div className="flex items-center gap-3 text-sm text-ink-700">
        <span className="font-semibold">Share</span>
        <ShareIcon
          href={`https://www.facebook.com/sharer/sharer.php?u=${url}`}
          label="Share on Facebook"
          path="M22 12a10 10 0 1 0-11.6 9.88V15h-2.5v-3h2.5V9.6c0-2.5 1.5-3.85 3.7-3.85 1.07 0 2.2.19 2.2.19v2.43h-1.24c-1.22 0-1.6.76-1.6 1.54V12h2.73l-.44 3H13.4v6.88A10 10 0 0 0 22 12Z"
        />
        <ShareIcon
          href={`https://pinterest.com/pin/create/button/?url=${url}&description=${text}`}
          label="Share on Pinterest"
          path="M12 2C6.48 2 2 6.48 2 12c0 4.13 2.51 7.68 6.09 9.21-.08-.78-.16-1.99.03-2.85.18-.78 1.17-4.97 1.17-4.97s-.3-.6-.3-1.49c0-1.39.81-2.43 1.81-2.43.85 0 1.27.64 1.27 1.41 0 .86-.55 2.14-.83 3.33-.24.99.5 1.8 1.48 1.8 1.78 0 3.14-1.88 3.14-4.58 0-2.39-1.72-4.07-4.18-4.07-2.85 0-4.52 2.14-4.52 4.34 0 .86.33 1.79.74 2.29.08.1.09.18.07.28-.07.31-.24.99-.27 1.12-.04.18-.14.22-.32.13-1.2-.56-1.95-2.32-1.95-3.74 0-3.05 2.21-5.85 6.39-5.85 3.35 0 5.96 2.39 5.96 5.58 0 3.33-2.1 6.02-5.02 6.02-.98 0-1.9-.51-2.22-1.11l-.6 2.31c-.22.84-.81 1.9-1.21 2.55C9.62 21.83 10.79 22 12 22c5.52 0 10-4.48 10-10S17.52 2 12 2Z"
        />
        <ShareIcon
          href={`https://twitter.com/intent/tweet?url=${url}&text=${text}`}
          label="Share on X"
          path="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"
        />
      </div>
    </div>
  );
}

function ShareIcon({
  href,
  label,
  path,
}: {
  href: string;
  label: string;
  path: string;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label}
      className="flex h-7 w-7 items-center justify-center rounded-full text-ink-700 hover:text-ink-900"
    >
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden>
        <path d={path} />
      </svg>
    </a>
  );
}
