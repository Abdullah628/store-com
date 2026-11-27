'use client';

import { useState } from 'react';
import Link from 'next/link';

export type FooterLink = { label: string; href?: string };
export type FooterSection = { title: string; links: FooterLink[] };

/**
 * Footer link groups. Rendered as side-by-side columns on desktop and as
 * tap-to-expand accordions on mobile (each section's title is a button that
 * toggles its links). A link with no `href` renders as plain text (e.g. an
 * address line under "Contact").
 */
export default function SiteFooterNav({ sections }: { sections: FooterSection[] }) {
  return (
    <div className="grid grid-cols-1 gap-x-8 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6">
      {sections.map((section) => (
        <FooterColumn key={section.title} section={section} />
      ))}
    </div>
  );
}

function FooterColumn({ section }: { section: FooterSection }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="border-b border-ink-200 py-1 md:border-0 md:py-0">
      {/* Header — a toggle button on mobile, a static heading on md+. */}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 py-3 text-left md:pointer-events-none md:py-0"
      >
        <span className="text-[13px] font-semibold text-ink-900">{section.title}</span>
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={`h-4 w-4 text-ink-500 transition-transform duration-300 md:hidden ${
            open ? 'rotate-180' : ''
          }`}
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {/* Links — collapsible on mobile (grid-rows height animation), always
          visible on md+. */}
      <div
        className={`grid transition-all duration-300 ease-out md:!grid-rows-[1fr] md:!opacity-100 ${
          open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
        }`}
      >
        <div className="overflow-hidden md:overflow-visible">
          <ul className="space-y-1.5 pb-3 pt-1 text-xs text-ink-500 md:mt-2 md:pb-0">
            {section.links.map((l, i) => (
              <li key={`${l.label}-${i}`}>
                {l.href ? (
                  <Link href={l.href} className="transition-colors hover:text-ink-900">
                    {l.label}
                  </Link>
                ) : (
                  <span>{l.label}</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
