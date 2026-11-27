'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useUiT } from '@/lib/useLang';

// Fades the clipped edge to transparent instead of painting a colour over
// it, so it works on any card background.
const FADE = 'linear-gradient(to bottom, #000 60%, transparent)';

/**
 * Clamps long content to `collapsedHeight` with a "Show more" toggle.
 * The full content is always in the server-rendered HTML — it is only
 * clipped with CSS, never unmounted — so search engines index all of it.
 */
export default function ReadMore({
  children,
  collapsedHeight = 280,
}: {
  children: React.ReactNode;
  collapsedHeight?: number;
}) {
  const t = useUiT();
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [overflows, setOverflows] = useState(true);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setOverflows(el.scrollHeight > collapsedHeight + 40);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [collapsedHeight]);

  const clamped = overflows && !open;

  function toggle() {
    if (open) ref.current?.scrollIntoView({ block: 'nearest' });
    setOpen((o) => !o);
  }

  return (
    <div>
      <div
        id={id}
        ref={ref}
        className="overflow-hidden"
        style={
          clamped
            ? { maxHeight: collapsedHeight, WebkitMaskImage: FADE, maskImage: FADE }
            : undefined
        }
      >
        {children}
      </div>
      {overflows && (
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          aria-controls={id}
          className="mx-auto mt-3 flex items-center gap-1.5 rounded-full border border-ink-200 bg-white px-5 py-2 text-sm font-semibold text-ink-800 transition hover:border-ink-400"
        >
          {open ? t('showLess') : t('showMore')}
          <svg
            viewBox="0 0 24 24"
            className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`}
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>
      )}
    </div>
  );
}
