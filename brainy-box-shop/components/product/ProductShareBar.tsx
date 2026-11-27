'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useUiT } from '@/lib/useLang';

/**
 * Share icons for the product page, shown on the right of the breadcrumb
 * row: Facebook, Pinterest, X, Instagram (copies the link) and a copy-link
 * button, plus a "Need Help ?" link from `sm` up.
 */
export default function ProductShareBar({
  productUrl,
  productName,
}: {
  productUrl: string;
  productName: string;
}) {
  const t = useUiT();
  const [absoluteUrl, setAbsoluteUrl] = useState(productUrl);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (/^https?:\/\//i.test(productUrl)) {
      setAbsoluteUrl(productUrl);
      return;
    }

    const fallbackPath = window.location.pathname;
    const candidate = (productUrl || '').trim() || fallbackPath;
    try {
      setAbsoluteUrl(new URL(candidate, window.location.origin).toString());
    } catch {
      setAbsoluteUrl(new URL(fallbackPath, window.location.origin).toString());
    }
  }, [productUrl]);

  const encoded = encodeURIComponent(productName);
  const encodedUrl = encodeURIComponent(absoluteUrl);

  async function handleInstagramShare() {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(absoluteUrl);
      }
    } catch {
      // Ignore clipboard failures; opening Instagram still happens.
    }
  }

  async function handleCopyLink() {
    try {
      await navigator.clipboard.writeText(absoluteUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard blocked (e.g. insecure context) — no-op.
    }
  }

  return (
    <div className="flex items-center gap-1.5 sm:gap-2.5">
      <span className="hidden text-sm text-ink-700 sm:inline">{t('share')}</span>
      <ShareIcon
        href={`https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`}
        label="Facebook"
        path="M22 12a10 10 0 1 0-11.6 9.88V15h-2.5v-3h2.5V9.6c0-2.5 1.5-3.85 3.7-3.85 1.07 0 2.2.19 2.2.19v2.43h-1.24c-1.22 0-1.6.76-1.6 1.54V12h2.73l-.44 3H13.4v6.88A10 10 0 0 0 22 12Z"
      />
      <ShareIcon
        href={`https://pinterest.com/pin/create/button/?url=${encodedUrl}&description=${encoded}`}
        label="Pinterest"
        path="M12 2C6.48 2 2 6.48 2 12c0 4.13 2.51 7.68 6.09 9.21-.08-.78-.16-1.99.03-2.85.18-.78 1.17-4.97 1.17-4.97s-.3-.6-.3-1.49c0-1.39.81-2.43 1.81-2.43.85 0 1.27.64 1.27 1.41 0 .86-.55 2.14-.83 3.33-.24.99.5 1.8 1.48 1.8 1.78 0 3.14-1.88 3.14-4.58 0-2.39-1.72-4.07-4.18-4.07-2.85 0-4.52 2.14-4.52 4.34 0 .86.33 1.79.74 2.29.08.1.09.18.07.28-.07.31-.24.99-.27 1.12-.04.18-.14.22-.32.13-1.2-.56-1.95-2.32-1.95-3.74 0-3.05 2.21-5.85 6.39-5.85 3.35 0 5.96 2.39 5.96 5.58 0 3.33-2.1 6.02-5.02 6.02-.98 0-1.9-.51-2.22-1.11l-.6 2.31c-.22.84-.81 1.9-1.21 2.55C9.62 21.83 10.79 22 12 22c5.52 0 10-4.48 10-10S17.52 2 12 2Z"
      />
      <ShareIcon
        href={`https://twitter.com/intent/tweet?url=${encodedUrl}&text=${encoded}`}
        label="X"
        path="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"
      />
      <ShareIcon
        href="https://www.instagram.com/"
        label="Instagram"
        onClick={handleInstagramShare}
        title="Opens Instagram and copies the product link to your clipboard"
        path="M7.75 2h8.5A5.75 5.75 0 0 1 22 7.75v8.5A5.75 5.75 0 0 1 16.25 22h-8.5A5.75 5.75 0 0 1 2 16.25v-8.5A5.75 5.75 0 0 1 7.75 2Zm0 1.8A3.95 3.95 0 0 0 3.8 7.75v8.5a3.95 3.95 0 0 0 3.95 3.95h8.5a3.95 3.95 0 0 0 3.95-3.95v-8.5a3.95 3.95 0 0 0-3.95-3.95h-8.5Zm4.25 3.6a4.6 4.6 0 1 1 0 9.2 4.6 4.6 0 0 1 0-9.2Zm0 1.8a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6Zm4.9-2.15a1.05 1.05 0 1 1 0 2.1 1.05 1.05 0 0 1 0-2.1Z"
      />
      {/* Copy link */}
      <button
        type="button"
        onClick={handleCopyLink}
        aria-label="Copy product link"
        title={copied ? 'Link copied!' : 'Copy product link'}
        className={`flex h-7 w-7 items-center justify-center rounded-full transition ${
          copied ? 'text-emerald-600' : 'text-ink-700 hover:text-ink-900'
        }`}
      >
        {copied ? (
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="m5 13 4 4L19 7" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M10 13a5 5 0 0 0 7 0l1-1a5 5 0 0 0-7-7l-1 1" />
            <path d="M14 11a5 5 0 0 0-7 0l-1 1a5 5 0 0 0 7 7l1-1" />
          </svg>
        )}
      </button>
      <Link
        href="/contact"
        className="ml-1 hidden items-center gap-2 rounded-full border border-ink-200 px-3 py-1 text-xs font-medium text-ink-700 hover:border-ink-400 hover:text-ink-900 sm:inline-flex"
      >
        <svg viewBox="0 0 24 24" fill="none" className="h-3.5 w-3.5">
          <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.6" />
          <path d="M9 9a3 3 0 0 1 5.83 1c0 2-3 2-3 4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <circle cx="12" cy="17" r="0.9" fill="currentColor" />
        </svg>
        Need Help ?
      </Link>
    </div>
  );
}

function ShareIcon({
  href,
  label,
  path,
  title,
  onClick,
}: {
  href: string;
  label: string;
  path: string;
  title?: string;
  onClick?: () => void | Promise<void>;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Share on ${label}`}
      title={title}
      onClick={onClick}
      className="flex h-7 w-7 items-center justify-center rounded-full text-ink-700 hover:text-ink-900"
    >
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor">
        <path d={path} />
      </svg>
    </a>
  );
}
