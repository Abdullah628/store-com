'use client';

import { useEffect, useState } from 'react';

/**
 * Full-screen image zoom lightbox — the shared one used across the
 * storefront (product gallery + any zoomable content-page image).
 *
 *   · pinch-zoom works natively on touch (touch-action: pinch-zoom)
 *   · double-click / double-tap toggles 1× ↔ 2×
 *   · +/− controls step the scale on desktop
 *   · Escape or a click on the backdrop closes it; body scroll is locked
 *
 * Callers pass an already-resolved `src` (absolute or same-origin path —
 * no next/image optimizer here, so it works for /api/uploads images too).
 */
export default function ImageLightbox({
  src,
  alt,
  onClose,
}: {
  src: string;
  alt: string;
  onClose: () => void;
}) {
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/85 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Close"
        className="absolute right-4 top-4 flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
      >
        <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5">
          <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </button>
      {/* Zoom controls (desktop) */}
      <div
        className="absolute bottom-6 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2"
        onClick={(e) => e.stopPropagation()}
      >
        <ZoomCtrl label="−" onClick={() => setScale((s) => Math.max(1, s - 0.5))} />
        <span className="min-w-[3rem] rounded-full bg-white/15 px-3 py-1 text-center text-xs font-semibold text-white">
          {Math.round(scale * 100)}%
        </span>
        <ZoomCtrl label="+" onClick={() => setScale((s) => Math.min(4, s + 0.5))} />
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={alt}
        onClick={(e) => {
          e.stopPropagation();
          setScale((s) => (s === 1 ? 2 : 1)); // double-tap/click toggles zoom
        }}
        style={{ transform: `scale(${scale})`, touchAction: 'pinch-zoom' }}
        className="max-h-[88vh] max-w-[92vw] cursor-zoom-in select-none object-contain transition-transform duration-200"
        draggable={false}
      />
    </div>
  );
}

function ZoomCtrl({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-9 w-9 items-center justify-center rounded-full bg-white/15 text-lg font-bold text-white hover:bg-white/25"
    >
      {label}
    </button>
  );
}
