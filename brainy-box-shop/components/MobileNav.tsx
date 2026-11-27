'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import LanguageToggle from './LanguageToggle';

/**
 * Mobile navigation drawer. On <lg the desktop nav + search are
 * hidden, leaving the visitor with no way to navigate — this restores
 * it: a hamburger button that opens a slide-in panel with all primary
 * links + a search field.
 *
 * Closes on route change, Escape, or backdrop tap; locks body scroll
 * while open. Real <Link>s keep the nav crawlable for SEO.
 */
export default function MobileNav({
  ageParents,
  currentLang,
}: {
  ageParents: { slug: string; name: string }[];
  currentLang: 'en' | 'bn';
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  // Close on navigation.
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  // Body scroll lock + Escape.
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="lg:hidden">
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open menu"
        aria-expanded={open}
        className="flex h-11 w-11 items-center justify-center rounded-full text-ink-800 hover:bg-ink-100"
      >
        <svg viewBox="0 0 24 24" fill="none" className="h-6 w-6">
          <path
            d="M4 7h16M4 12h16M4 17h16"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      </button>

      {open && (
        <div className="fixed inset-0 z-50">
          <button
            type="button"
            aria-label="Close menu"
            onClick={() => setOpen(false)}
            className="absolute inset-0 cursor-default bg-black/50"
          />
          <nav
            aria-label="Mobile"
            className="absolute inset-y-0 left-0 flex w-[82%] max-w-xs flex-col overflow-y-auto bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-ink-100 px-5 py-4">
              <span className="text-sm font-bold uppercase tracking-wider text-ink-500">
                Menu
              </span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close menu"
                className="flex h-11 w-11 items-center justify-center rounded-full text-ink-700 hover:bg-ink-100"
              >
                <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5">
                  <path d="m6 6 12 12M18 6 6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                </svg>
              </button>
            </div>

            {/* Search */}
            <form action="/search" method="get" role="search" className="px-5 pt-4">
              <label htmlFor="m-search" className="sr-only">
                Search products
              </label>
              <input
                id="m-search"
                name="q"
                type="search"
                placeholder="What are you looking for?"
                autoComplete="off"
                className="h-11 w-full rounded-full border border-ink-200 bg-white px-4 text-base placeholder:text-ink-500 focus:border-ink-400 focus:outline-none"
              />
            </form>

            <ul className="flex flex-col gap-1 px-3 py-4 text-base text-ink-800">
              <Item href="/shop" label="Shop" />
              <li>
                <details className="group">
                  <summary className="flex cursor-pointer list-none items-center justify-between rounded-xl px-4 py-3 hover:bg-ink-50">
                    Shop By Age
                    <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4 transition group-open:rotate-180">
                      <path d="m6 9 6 6 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                    </svg>
                  </summary>
                  <ul className="ml-3 border-l border-ink-100 pl-3">
                    {(ageParents.length
                      ? ageParents
                      : [{ slug: '', name: 'Browse all' }]
                    ).map((a) => (
                      <Item
                        key={a.slug || 'all'}
                        href={a.slug ? `/shop-by-age/${a.slug}` : '/shop'}
                        label={a.name}
                        small
                      />
                    ))}
                  </ul>
                </details>
              </li>
              <Item href="/gifting" label="Gifting" />
              <Item href="/account" label="My Account" />
              <li>
                <details className="group">
                  <summary className="flex cursor-pointer list-none items-center justify-between rounded-xl px-4 py-3 hover:bg-ink-50">
                    Get to Know Us
                    <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4 transition group-open:rotate-180">
                      <path d="m6 9 6 6 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                    </svg>
                  </summary>
                  <ul className="ml-3 border-l border-ink-100 pl-3">
                    <Item href="/about" label="About us" small />
                    <Item href="/contact" label="Contact" small />
                    <Item href="/blog" label="Blog" small />
                  </ul>
                </details>
              </li>
            </ul>

            <div className="mt-auto border-t border-ink-100 px-5 py-4">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-500">
                Language
              </p>
              <LanguageToggle current={currentLang} />
            </div>
          </nav>
        </div>
      )}
    </div>
  );
}

function Item({
  href,
  label,
  small,
}: {
  href: string;
  label: string;
  small?: boolean;
}) {
  return (
    <li>
      <Link
        href={href}
        className={`block rounded-xl px-4 py-3 hover:bg-ink-50 ${small ? 'text-sm text-ink-600' : ''}`}
      >
        {label}
      </Link>
    </li>
  );
}
