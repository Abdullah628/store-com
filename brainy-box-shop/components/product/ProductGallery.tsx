'use client';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { ProductImage } from '@/lib/types';
import SmartImage from '@/components/shared/SmartImage';
import ImageLightbox from '@/components/shared/ImageLightbox';
import { assetSrc } from '@/lib/assetUrl';
import { parseVideoUrl, withPlayerParams } from '@/lib/videoUrl';
import {
  subscribeSelectedColor,
  getSelectedColor,
  getServerSelectedColor,
  imageFileKey,
} from '@/lib/selectedColor';

/**
 * Product media gallery: a vertical thumbnail strip + a large primary
 * stage. Image items are ZOOMABLE — hover to magnify around the cursor
 * on desktop, click/tap to open a full-screen lightbox (pinch-zoom on
 * touch). If the product has a video it appears as the 2nd item (after
 * the featured image) with a play badge; selecting it swaps the stage to
 * an inline player. Switching items is instant client-side state.
 */

type GalleryItem =
  | { kind: 'image'; image: ProductImage }
  | { kind: 'video'; url: string; poster?: string };


export default function ProductGallery({
  images,
  videoUrl,
  productName,
  overlay,
  colorImages,
}: {
  images: ProductImage[];
  videoUrl?: string;
  productName: string;
  /** Which photo each colour shows, as { "Sky Blue": "file.jpg" }. */
  colorImages?: Record<string, string>;
  /** Absolutely-positioned extras (wishlist heart, sales badges) drawn on
   *  top of the main stage, the same way the shop cards overlay them. */
  overlay?: React.ReactNode;
}) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [lightbox, setLightbox] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [isActiveVideoFinished, setIsActiveVideoFinished] = useState(true);
  // Once the shopper swipes / taps an arrow, dot or thumbnail, stop the
  // slideshow so it doesn't move away from what they chose to look at.
  const [userNavigated, setUserNavigated] = useState(false);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const suppressTapRef = useRef(false);
  // Cursor position for the hover-magnifier (0..100 %).
  const [zoom, setZoom] = useState<{ x: number; y: number } | null>(null);

  // Build the ordered item list: featured image first, then the video
  // (if any), then the remaining images.
  const trimmedVideo = (videoUrl || '').trim();
  const items = useMemo<GalleryItem[]>(() => {
    const orderedItems: GalleryItem[] = [];
    images.forEach((image, i) => {
      orderedItems.push({ kind: 'image', image });
      // Slot the video right after the first (featured) image.
      if (i === 0 && trimmedVideo) {
        orderedItems.push({ kind: 'video', url: trimmedVideo, poster: images[0]?.src });
      }
    });
    // Product with a video but no images: still show the video.
    if (images.length === 0 && trimmedVideo) {
      orderedItems.push({ kind: 'video', url: trimmedVideo });
    }
    return orderedItems;
  }, [images, trimmedVideo]);

  if (items.length === 0) {
    return (
      <div className="flex aspect-square w-full items-center justify-center rounded-card border border-dashed border-ink-200 bg-ink-50 text-sm text-ink-500">
        No image
      </div>
    );
  }

  const active = items[activeIndex] || items[0];
  const activeImage = active.kind === 'image' ? active.image : null;
  // Strip the fit/pos hash and normalise upload URLs for the zoom layers.
  const cleanSrc = activeImage ? assetSrc(activeImage.src.split('#')[0]) : '';

  useEffect(() => {
    if (active.kind === 'video') {
      setIsActiveVideoFinished(false);
      return;
    }
    setIsActiveVideoFinished(true);
  }, [active.kind, activeIndex]);

  // The slideshow waits for the shopper. Left to itself it used to drift
  // onto the video after 4 s and start it playing, which on a product
  // with a hosted clip meant every single page view downloaded the whole
  // file — 10.3 MB on the Driving Toy — plus its full-size poster, before
  // anyone had touched anything. On mobile data that is somebody's money.
  const [engaged, setEngaged] = useState(false);
  useEffect(() => {
    const start = () => setEngaged(true);
    const events = ['scroll', 'pointerdown', 'pointermove', 'touchstart', 'keydown', 'wheel'];
    for (const e of events) window.addEventListener(e, start, { once: true, passive: true });
    return () => {
      for (const e of events) window.removeEventListener(e, start);
    };
  }, []);

  const shouldAutoAdvance =
    engaged &&
    items.length > 1 &&
    !isHovered &&
    !userNavigated &&
    !(active.kind === 'video' && !isActiveVideoFinished);

  useEffect(() => {
    if (!shouldAutoAdvance) return;
    const timer = window.setTimeout(() => {
      setActiveIndex((prev) => (prev + 1) % items.length);
    }, 4000);

    return () => {
      window.clearTimeout(timer);
    };
  }, [activeIndex, items.length, shouldAutoAdvance]);

  // Picking a colour in the buy box swaps the stage to that colour's
  // photo. Treated as a deliberate choice, so the slideshow stops rather
  // than sliding away from what the shopper just asked to see.
  const selectedColor = useSyncExternalStore(
    subscribeSelectedColor,
    getSelectedColor,
    getServerSelectedColor,
  );
  useEffect(() => {
    if (!selectedColor || !colorImages) return;
    const file = imageFileKey(colorImages[selectedColor] || '');
    if (!file) return;
    const index = items.findIndex(
      (item) => item.kind === 'image' && imageFileKey(item.image.src) === file,
    );
    if (index >= 0) {
      setUserNavigated(true);
      setActiveIndex(index);
    }
  }, [selectedColor, colorImages, items]);

  const selectItem = (i: number) => {
    setUserNavigated(true);
    setActiveIndex(i);
  };

  const goToNext = () => {
    setUserNavigated(true);
    setActiveIndex((prev) => (prev + 1) % items.length);
  };

  const goToPrev = () => {
    setUserNavigated(true);
    setActiveIndex((prev) => (prev - 1 + items.length) % items.length);
  };

  const onStageTouchStart: React.TouchEventHandler<HTMLDivElement> = (e) => {
    const t = e.changedTouches[0];
    if (!t) return;
    touchStartRef.current = { x: t.clientX, y: t.clientY };
    suppressTapRef.current = false;
  };

  const onStageTouchEnd: React.TouchEventHandler<HTMLDivElement> = (e) => {
    const start = touchStartRef.current;
    const t = e.changedTouches[0];
    touchStartRef.current = null;
    if (!start || !t || items.length < 2) return;

    const deltaX = t.clientX - start.x;
    const deltaY = t.clientY - start.y;
    const horizontalSwipe = Math.abs(deltaX) > 40 && Math.abs(deltaX) > Math.abs(deltaY);
    if (!horizontalSwipe) return;

    suppressTapRef.current = true;
    if (deltaX < 0) {
      goToNext();
      return;
    }
    goToPrev();
  };

  return (
    <>
      <div
        className="flex flex-col gap-2 sm:gap-3 md:flex-row-reverse md:items-start md:gap-4"
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => {
          setIsHovered(false);
          setZoom(null);
        }}
      >
        {/* Stage column — the main image/video, its share row (video only),
            and the mobile slide dots all live here so they line up UNDER
            the stage and never spill into the thumbnail column's width. */}
        <div className="flex min-w-0 flex-1 flex-col gap-2 sm:gap-3">
          {/* Main stage */}
          {active.kind === 'video' ? (
            <div
              className="relative h-[300px] w-full touch-pan-y overflow-hidden rounded-card bg-black sm:h-[400px] lg:h-[520px]"
              onTouchStart={onStageTouchStart}
              onTouchEnd={onStageTouchEnd}
            >
              <VideoStage
                url={active.url}
                title={productName}
                poster={active.poster || images[0]?.src}
                // Plays by itself only when the shopper picked the video
                // (thumbnail, arrow or swipe). Arriving here because the
                // slideshow drifted shows the poster with a play button
                // instead, and downloads nothing until it's pressed.
                autoPlay={userNavigated}
                onVideoEnded={() => setIsActiveVideoFinished(true)}
              />
              {overlay}
              {items.length > 1 && <StageArrows onPrev={goToPrev} onNext={goToNext} />}
            </div>
          ) : (
            // Image — hover to magnify, click to open the lightbox.
            <div
              className="group relative h-[300px] w-full cursor-zoom-in touch-pan-y overflow-hidden rounded-card bg-ink-100 sm:h-[400px] lg:h-[520px]"
              onTouchStart={onStageTouchStart}
              onTouchEnd={onStageTouchEnd}
              onMouseMove={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setZoom({
                  x: ((e.clientX - r.left) / r.width) * 100,
                  y: ((e.clientY - r.top) / r.height) * 100,
                });
              }}
              onMouseLeave={() => setZoom(null)}
            >
              {/* The click target is a real <button> covering the photo,
                  not role="button" on this wrapper. The wrapper also
                  holds the badges and the "Zoom" hint, and an element's
                  accessible name has to contain its own visible text —
                  naming the whole thing "Zoom image" while it reads
                  "Best Seller Zoom" is the label/name mismatch
                  Lighthouse flags, and it breaks voice control. */}
              <button
                type="button"
                aria-label="Zoom image"
                className="absolute inset-0 z-[1] cursor-zoom-in"
                onClick={() => {
                  if (suppressTapRef.current) {
                    suppressTapRef.current = false;
                    return;
                  }
                  setLightbox(true);
                }}
              />
              <SmartImage
                src={activeImage!.src}
                alt={activeImage!.alt || productName}
                sizes="(max-width:768px) 100vw, 55vw"
                fit="contain"
                priority
              />
              {/* Magnified overlay follows the cursor (desktop hover only). */}
              {zoom && (
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-0 hidden bg-white bg-contain bg-no-repeat md:block"
                  style={{
                    backgroundImage: `url(${cleanSrc})`,
                    backgroundSize: '200%',
                    backgroundPosition: `${zoom.x}% ${zoom.y}%`,
                  }}
                />
              )}
              {/* Zoom hint */}
              <span className="pointer-events-none absolute bottom-3 right-3 z-10 flex items-center gap-1 rounded-full bg-black/55 px-2.5 py-1 text-[11px] font-medium text-white opacity-0 transition group-hover:opacity-100">
                <ZoomIcon /> Zoom
              </span>
              {overlay}
              {items.length > 1 && <StageArrows onPrev={goToPrev} onNext={goToNext} />}
            </div>
          )}

          {/* Share — sits BELOW the video, aligned to the right. Hidden on
              phones: the auto-advancing gallery toggles between image and
              video, and this extra row made the Buy Now button below jump. */}
          {active.kind === 'video' && (
            <div className="hidden justify-end sm:flex">
              <ShareVideoRow url={active.url} title={productName} />
            </div>
          )}

          {/* Slide dots — mobile only, so the stage reads as a swipeable
              slider. One dot per media item; the active one is wider. */}
          {items.length > 1 && (
            <div className="flex items-center justify-center gap-1.5 md:hidden">
              {items.map((_, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => selectItem(i)}
                  aria-label={`Go to item ${i + 1}`}
                  aria-current={i === activeIndex}
                  // The dot is 6px; the button around it is 24×24, the
                  // minimum a finger can reliably hit.
                  className="flex h-6 w-6 items-center justify-center"
                >
                  <span
                    className={`h-1.5 rounded-full transition-all ${
                      i === activeIndex ? 'w-5 bg-ink-900' : 'w-1.5 bg-ink-300'
                    }`}
                  />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Thumbnails — sm+ only; phones swipe the stage and use the dots,
            which keeps the Buy Now button on the first screen. */}
        <div className="-mx-1 hidden shrink-0 gap-2 overflow-x-auto px-1 pb-1 pt-1 snap-x snap-mandatory sm:flex md:mx-0 md:w-20 md:flex-col md:gap-3 md:overflow-visible md:px-0 md:pb-0 md:pt-0">
          {items.slice(0, 7).map((item, i) => {
            const isActive = i === activeIndex;
            return (
              <button
                key={i}
                type="button"
                onClick={() => selectItem(i)}
                aria-label={
                  item.kind === 'video'
                    ? 'Show product video'
                    : `Show image ${i + 1} of ${items.length}`
                }
                aria-current={isActive}
                className={`group relative aspect-square w-12 shrink-0 snap-start overflow-hidden rounded-card border-2 bg-ink-100 transition sm:w-14 md:w-full ${
                  isActive ? 'border-ink-900' : 'border-transparent hover:border-ink-300'
                }`}
              >
                {item.kind === 'image' ? (
                  <SmartImage
                    src={item.image.src}
                    alt={item.image.alt || productName}
                    sizes="80px"
                    fit="contain"
                  />
                ) : (
                  <>
                    {item.poster ? (
                      <SmartImage src={item.poster} alt="" sizes="80px" fit="cover" />
                    ) : (
                      <span className="absolute inset-0 bg-ink-900" />
                    )}
                    <span className="absolute inset-0 flex items-center justify-center bg-black/30">
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white/90 text-ink-900">
                        <PlayIcon />
                      </span>
                    </span>
                  </>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {lightbox && activeImage && (
        <ImageLightbox
          src={cleanSrc}
          alt={activeImage.alt || productName}
          onClose={() => setLightbox(false)}
        />
      )}
    </>
  );
}

/**
 * The <video poster> URL, routed through next/image so the browser gets a
 * ~40 KB WebP/AVIF instead of the original upload. `<video>` takes a plain
 * URL, not a srcset, so this builds the optimiser URL by hand — same
 * endpoint next/image would use, one width, at a quality in the
 * `images.qualities` allowlist.
 *
 * Uploads served from our own /api path bypass the optimiser for the same
 * reason SmartImage does (the Next server can't fetch them from its own
 * origin), so those are passed through untouched.
 */
function optimisedPoster(src: string): string {
  const url = assetSrc(src.split('#')[0]);
  if (!url || url.startsWith('/api/uploads/')) return url;
  return `/_next/image?url=${encodeURIComponent(url)}&w=828&q=75`;
}

/* The video stage — an embedded iframe for YouTube/Vimeo, a native
   <video> player for a direct file URL. A Share button sits top-right. */
function VideoStage({
  url,
  title,
  poster,
  autoPlay = false,
  onVideoEnded,
}: {
  url: string;
  title: string;
  /** Still frame shown before playback — also what crawlers and social
   *  previews use for the clip. */
  poster?: string;
  /** Only true when the shopper chose the video themselves. */
  autoPlay?: boolean;
  onVideoEnded?: () => void;
}) {
  const parsed = parseVideoUrl(url);
  if (parsed.embedUrl) {
    return (
      <iframe
        src={withPlayerParams(parsed.embedUrl, autoPlay ? { autoplay: '1', mute: '1' } : {})}
        title={`${title} — product video`}
        className="absolute inset-0 h-full w-full"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
        allowFullScreen
      />
    );
  }
  return (
    <video
      src={assetSrc(url)}
      title={`${title} — product video`}
      // Through the image optimiser: the raw product photo behind this
      // poster is an 850 KB PNG, and the browser fetches a poster at HIGH
      // priority — it was competing with the page's own images.
      poster={poster ? optimisedPoster(poster) : undefined}
      controls
      playsInline
      autoPlay={autoPlay}
      muted
      // Nothing but the poster until the shopper presses play; the file
      // itself is only worth fetching once they've asked for it.
      preload={autoPlay ? 'metadata' : 'none'}
      onEnded={onVideoEnded}
      className="absolute inset-0 h-full w-full bg-black object-contain"
    />
  );
}

/* A single, transparent Share button shown BELOW the video (right-aligned).
   Tapping it opens the device's native share sheet (Web Share API); on
   browsers without it, it falls back to copying the link. Shares the
   original YouTube/Vimeo link, or the hosted file's absolute URL. */
function ShareVideoRow({ url, title }: { url: string; title: string }) {
  const [copied, setCopied] = useState(false);

  // Resolve the shareable URL on the client (hosted files → absolute URL).
  const [shareUrl, setShareUrl] = useState(url);
  useEffect(() => {
    const embed = parseVideoUrl(url).embedUrl;
    if (!embed && typeof window !== 'undefined') {
      setShareUrl(new URL(assetSrc(url), window.location.origin).href);
    } else {
      setShareUrl(url);
    }
  }, [url]);

  async function share() {
    const nav = typeof navigator !== 'undefined' ? navigator : undefined;
    // Native device share sheet — the shopper chooses where to share.
    if (nav && typeof nav.share === 'function') {
      try {
        await nav.share({ title: `${title} — video`, url: shareUrl });
        return;
      } catch {
        /* cancelled or unsupported — fall through to copy */
      }
    }
    // Fallback: copy the link with a brief confirmation.
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard blocked — ignore */
    }
  }

  return (
    <button
      type="button"
      onClick={share}
      aria-label="Share this video"
      className="inline-flex items-center gap-1.5 rounded-full border border-ink-200 bg-transparent px-3.5 py-1.5 text-xs font-semibold text-ink-700 transition hover:border-ink-300 hover:text-ink-900"
    >
      <ShareGlyph /> {copied ? 'Link copied!' : 'Share'}
    </button>
  );
}

function ShareGlyph() {
  return (
    <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="18" cy="5" r="3" />
      <circle cx="6" cy="12" r="3" />
      <circle cx="18" cy="19" r="3" />
      <path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4" />
    </svg>
  );
}

// Prev / next buttons over the stage. Needed on top of swipe: a swipe that
// lands inside a YouTube/Vimeo iframe never reaches this page.
function StageArrows({ onPrev, onNext }: { onPrev: () => void; onNext: () => void }) {
  const base =
    'absolute top-1/2 z-20 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-ink-800 shadow-md ring-1 ring-black/5 transition hover:bg-white';
  return (
    <>
      <button
        type="button"
        aria-label="Previous image"
        onClick={(e) => {
          e.stopPropagation();
          onPrev();
        }}
        className={`${base} left-2`}
      >
        <ChevronIcon className="h-5 w-5 rotate-180" />
      </button>
      <button
        type="button"
        aria-label="Next image"
        onClick={(e) => {
          e.stopPropagation();
          onNext();
        }}
        className={`${base} right-2`}
      >
        <ChevronIcon className="h-5 w-5" />
      </button>
    </>
  );
}

function ChevronIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m9 6 6 6-6 6" />
    </svg>
  );
}

function PlayIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-3 w-3" fill="currentColor">
      <path d="M8 5v14l11-7z" />
    </svg>
  );
}

function ZoomIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" className="h-3.5 w-3.5" stroke="currentColor" strokeWidth="2">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3-3M11 8v6M8 11h6" strokeLinecap="round" />
    </svg>
  );
}
