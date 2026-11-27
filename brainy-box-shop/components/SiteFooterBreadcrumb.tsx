'use client';

import { Fragment } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

/**
 * Breadcrumb path track shown at the top of the footer — reflects where the
 * visitor is. "Home / Shop / Crawling Tunnel". Each ancestor segment links
 * back up; the current (last) segment is plain text. Hidden on the home page
 * (nothing to show but "Home").
 */
export default function SiteFooterBreadcrumb() {
  const pathname = usePathname() || '/';

  const segments = pathname.split('/').filter(Boolean);
  if (segments.length === 0) return null; // home — no trail

  const crumbs = [
    { label: 'Home', href: '/' },
    ...segments.map((seg, i) => ({
      label: prettify(decodeURIComponent(seg)),
      href: '/' + segments.slice(0, i + 1).join('/'),
    })),
  ];

  return (
    <nav
      aria-label="Breadcrumb"
      className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-ink-200 py-3 text-xs text-ink-500"
    >
      {crumbs.map((c, i) => {
        const isLast = i === crumbs.length - 1;
        return (
          <Fragment key={c.href}>
            {i > 0 && (
              <span aria-hidden className="text-ink-300">
                /
              </span>
            )}
            {isLast ? (
              <span className="font-medium text-ink-700">{c.label}</span>
            ) : (
              <Link href={c.href} className="transition-colors hover:text-ink-900">
                {c.label}
              </Link>
            )}
          </Fragment>
        );
      })}
    </nav>
  );
}

// "return-refund" → "Return Refund", "shop" → "Shop".
function prettify(slug: string): string {
  return slug
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}
