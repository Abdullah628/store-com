'use client';

import { ReactNode, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useUiT } from '@/lib/useLang';

/**
 * Mobile-only filter drawer. On <lg screens the shop sidebar is hidden
 * and replaced by a "Filters" button; tapping it slides a panel in from
 * the left holding the real filter form (passed as children).
 *
 * Closes on: backdrop tap, the close button, Escape, and whenever the
 * URL search params change — i.e. as soon as a filter is applied (the
 * FilterForm soft-navigates), so the shopper sees their results right
 * away. Hidden entirely on lg+ where the sidebar is shown inline.
 */
export default function MobileFilterDrawer({
  children,
  activeCount = 0,
}: {
  children: ReactNode;
  activeCount?: number;
}) {
  const [open, setOpen] = useState(false);
  const searchParams = useSearchParams();
  const key = searchParams.toString();
  const firstRender = useRef(true);
  const t = useUiT();

  // Close when the filters change (after the soft nav lands).
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    setOpen(false);
  }, [key]);

  // Escape to close + lock body scroll while open.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open]);

  return (
    <div className="lg:hidden">
      {/* Trigger */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-2 rounded-full border border-ink-300 bg-white px-4 py-2 text-sm font-semibold text-ink-900 shadow-sm hover:border-ink-400"
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4">
          <path
            d="M3 5h18M6 12h12M10 19h4"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
        {t('filters')}
        {activeCount > 0 && (
          <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-ink-900 px-1.5 text-[11px] font-bold text-white">
            {activeCount}
          </span>
        )}
      </button>

      {/* Drawer */}
      <div
        className={`fixed inset-0 z-50 ${open ? '' : 'pointer-events-none'}`}
        aria-hidden={!open}
      >
        {/* Backdrop */}
        <div
          onClick={() => setOpen(false)}
          className={`absolute inset-0 bg-black/40 transition-opacity duration-300 ${
            open ? 'opacity-100' : 'opacity-0'
          }`}
        />
        {/* Panel — slides in from the left */}
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Product filters"
          className={`absolute inset-y-0 left-0 flex w-[86%] max-w-sm flex-col bg-cream-50 shadow-2xl transition-transform duration-300 ${
            open ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          <div className="flex items-center justify-end border-b border-ink-100 px-3 py-2">
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close filters"
              className="flex h-8 w-8 items-center justify-center rounded-full text-ink-600 hover:bg-ink-100"
            >
              <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4">
                <path
                  d="M6 6l12 12M18 6L6 18"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </div>
          <div className="flex-1 overflow-y-auto px-4 pb-6">{children}</div>
        </div>
      </div>
    </div>
  );
}
