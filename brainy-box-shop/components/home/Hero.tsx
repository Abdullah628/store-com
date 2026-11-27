'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { TenantInfo } from '@/lib/types';
import SmartImage from '@/components/shared/SmartImage';

// `isPublished` from '@/lib/tenant' is intentionally NOT imported here —
// that module also exports server-only helpers built on next/headers, and
// importing anything from it (even a pure function) pulls the whole
// module into this Client Component's bundle, which Next.js rejects.
// `tenant.published` is the same discriminant `isPublished` checks, so we
// narrow inline instead.

/**
 * Single full-bleed photo hero: a glass badge tag, one headline, a short
 * body line, a primary "Choose age" pill (anchors to the ShopByAge
 * section below) plus a desktop-only ghost second button, and two trust
 * badges.
 *
 * On phones it's a tall card with the copy centred over the bottom of the
 * photo (full-width pill); from `sm` up the copy sits on the left and the
 * slide dots move into the card's bottom-left corner. Each slide can
 * carry its own phone photo (`mobileImageUrl` for slide 1, `mobileImage`
 * on every additional slide); a slide without one shows its desktop photo
 * on phones too.
 *
 * The background auto-advances through a slide list when more than one
 * photo is configured — `imageUrl` (the original single-image field, kept
 * for backward compatibility) is always slide 1, and the `images` repeater
 * adds slides 2+. A merchant who's only ever set the one field gets
 * exactly the old static hero; adding more photos turns it into a slider,
 * with the SAME heading/body/buttons throughout (never per-slide copy —
 * keeps every slide legible and the merchant doesn't have to write extra
 * copy per photo).
 *
 * Tenant override: hero copy comes from `tenant.tagline + heroBannerUrl`.
 * When unset (typical fresh tenant) we render the Brainybox-default copy
 * so an empty storefront still feels alive.
 */
interface HeroContent {
  eyebrow?: string;
  title?: string;
  subtitle?: string;
  body?: string;
  ctaLabel?: string;
  ctaHref?: string;
  ctaLabel2?: string;
  ctaHref2?: string;
  trustBadge1?: string;
  trustBadge2?: string;
  imageUrl?: string;
  mobileImageUrl?: string;
  images?: { image?: string; mobileImage?: string }[];
}

const SLIDE_MS = 5000;
const STARTS_WITH_EMOJI = /^\p{Extended_Pictographic}/u;

export default function Hero({
  tenant,
  content,
}: {
  tenant: TenantInfo;
  content?: HeroContent;
}) {
  // Override priority (highest first):
  //   1. Merchant edit from the portal Pages editor (`content`)
  //   2. Tenant-wide tagline / hero banner set in storefront settings
  //   3. Hard-coded defaults
  // title and subtitle are independent lines now (not "both or neither" —
  // a single-line heading is the common case for this design).
  const heading =
    content?.title ||
    (tenant.published && tenant.tagline) ||
    'Wooden educational toys made in Bangladesh';
  const headingSecondLine = content?.subtitle || '';
  const badge = content?.eyebrow ?? '100% natural wooden toys';
  const body =
    content?.body ||
    'For children 0-5 years old · Chemical-free and environmentally friendly';
  const ctaLabel = content?.ctaLabel || 'Choose age';
  const ctaHref = content?.ctaHref || '#shop-by-age';
  const ctaLabel2 = content?.ctaLabel2 ?? 'Explore our packages';
  const ctaHref2 = content?.ctaHref2 || '#stage-packages';
  const trustBadge1 = content?.trustBadge1 ?? 'In Dhaka in 24 hours';
  const trustBadge2 = content?.trustBadge2 ?? 'Cash on Delivery';

  const primaryImage =
    content?.imageUrl || (tenant.published ? tenant.heroBannerUrl : '');
  // Every slide carries its own optional mobile photo. Unset means phones
  // get the desktop one — SmartImage only emits the <picture> art-direction
  // source when `mobileSrc` is present, so there's no separate fallback
  // path to maintain here. A slide with a mobile photo but no desktop one
  // is dropped rather than shown on phones only.
  const slides: { src: string; mobileSrc: string }[] = [
    { src: primaryImage, mobileSrc: content?.mobileImageUrl || '' },
    ...(content?.images || []).map((x) => ({
      src: x?.image || '',
      mobileSrc: x?.mobileImage || '',
    })),
  ].filter((slide) => Boolean(slide.src));

  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  // Slides 2+ don't exist, and nothing rotates, until the shopper first
  // engages with the page (a scroll, tap, key or pointer move). Three
  // things go wrong otherwise, all measured on throttled mobile:
  //
  //  · The extra slides sit in an opacity-0 layer that still covers the
  //    viewport, so the browser treats them as visible and downloads
  //    every one immediately — several full-width photos competing for
  //    bandwidth with the one being looked at.
  //  · Swapping a full-bleed photo produces a NEW largest paint. On a
  //    slow connection the rotation fires before the page settles, so LCP
  //    lands on a later slide instead of the first: Lighthouse measured
  //    25 s, blamed on "LCP image was lazily loaded".
  //  · A visitor who bounces in two seconds pays for photos they never
  //    see.
  //
  // Waiting for engagement means the first paint is one photo, the
  // preloaded one, and the carousel still runs for everyone who stays.
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (slides.length <= 1) return undefined;
    const start = () => setReady(true);
    const events = ['scroll', 'pointerdown', 'pointermove', 'touchstart', 'keydown', 'wheel'];
    for (const e of events) {
      window.addEventListener(e, start, { once: true, passive: true });
    }
    return () => {
      for (const e of events) window.removeEventListener(e, start);
    };
  }, [slides.length]);

  // Reset to slide 0 if the slide list shrinks (e.g. content changes) and
  // the current index would be out of range.
  useEffect(() => {
    if (active >= slides.length) setActive(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slides.length]);

  useEffect(() => {
    if (!ready || paused || slides.length <= 1) return;
    const reduce =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce) return;
    const id = setInterval(() => {
      setActive((a) => (a + 1) % slides.length);
    }, SLIDE_MS);
    return () => clearInterval(id);
  }, [ready, paused, slides.length]);

  return (
    <section className="mx-auto mt-4 max-w-page px-4 sm:mt-6 sm:px-6 lg:px-10">
      <article
        className="relative flex min-h-[539px] flex-col overflow-hidden rounded-2xl bg-[#D9E3E6] sm:min-h-[440px] sm:rounded-card lg:min-h-[560px]"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
      >
        {/* Background — crossfades between slides when there's more than
            one; a single static photo (or the default illustration) when
            there isn't. */}
        <div className="absolute inset-0">
          {slides.length > 0 ? (
            // Only the first slide is in the DOM until `ready` — see above.
            slides.slice(0, ready ? slides.length : 1).map((slide, i) => (
              <div
                key={`${slide.src}-${i}`}
                className={`absolute inset-0 transition-opacity duration-700 ease-out ${
                  i === active ? 'opacity-100' : 'pointer-events-none opacity-0'
                }`}
              >
                <SmartImage
                  src={slide.src}
                  mobileSrc={slide.mobileSrc || undefined}
                  mobileSizes="92vw"
                  alt=""
                  sizes="(max-width:1024px) 92vw, 1200px"
                  priority={i === 0}
                  // 75, not the 65 default: this is the biggest photo on
                  // the site and compression artefacts show up in skin
                  // tones and the soft background blur. Measured cost at
                  // phone width: 16 KB → 25 KB.
                  quality={75}
                />
              </div>
            ))
          ) : (
            <DefaultHeroImage />
          )}
        </div>
        {/* Bottom-up scrim on mobile (copy sits at the base of a tall card),
            left-to-right on larger screens where the card is wider than tall. */}
        <div className="absolute inset-0 bg-gradient-to-b from-transparent from-[27%] to-black/60 to-[83%] sm:hidden" />
        <div className="absolute inset-0 hidden bg-gradient-to-r from-black/[0.77] from-[5.5%] to-transparent to-[63%] sm:block" />

        <div className="relative z-10 flex max-w-xl flex-1 flex-col items-center justify-end px-5 pb-[52px] pt-24 text-center sm:max-w-[600px] sm:items-start sm:justify-center sm:gap-[35px] sm:p-10 sm:text-left lg:p-16">
          <div className="flex flex-col items-center gap-3 sm:items-start sm:gap-7">
            {badge && (
              <span className="inline-flex items-center gap-1 rounded-full bg-white/20 px-3 py-1 text-[10px] text-white backdrop-blur-sm sm:border-[0.6px] sm:border-white sm:bg-white/[0.22] sm:px-4 sm:text-sm">
                {!STARTS_WITH_EMOJI.test(badge) && <span aria-hidden>🌿</span>}
                {badge}
              </span>
            )}
            <h1 className="text-balance text-2xl font-semibold leading-[1.28] text-white drop-shadow-sm sm:max-w-[517px] sm:text-wrap sm:text-[32px] sm:font-medium sm:drop-shadow-md lg:text-[40px]">
              {heading}
              {headingSecondLine ? (
                <>
                  <br />
                  {headingSecondLine}
                </>
              ) : null}
            </h1>
            <p className="text-xs leading-[1.28] text-white/90 drop-shadow sm:max-w-[517px] sm:text-base sm:text-white lg:text-xl">
              {body}
            </p>
          </div>

          {/* Phones: one full-width pill. Wider screens: the white pill
              plus the ghost "Explore our packages" button. */}
          <Link
            href={ctaHref}
            className="mt-3 flex h-12 w-full items-center justify-between rounded-full bg-white pl-6 pr-[5px] text-base font-medium text-ink-700 shadow-sm transition active:scale-[0.99] sm:hidden"
          >
            {ctaLabel}
            <ArrowCircle className="h-[38px] w-[38px] bg-ink-700 text-white" />
          </Link>
          <div className="hidden flex-wrap items-center gap-7 sm:flex">
            <Link
              href={ctaHref}
              className="flex h-14 items-center gap-4 rounded-full bg-white pl-6 pr-2 text-base font-medium text-ink-700 transition hover:bg-ink-50"
            >
              {ctaLabel}
              <ArrowCircle className="h-10 w-10 bg-ink-700 text-white" />
            </Link>
            {ctaLabel2 && (
              <Link
                href={ctaHref2}
                className="flex h-14 items-center gap-4 rounded-full border border-white/30 bg-white/10 pl-6 pr-2 text-base font-medium text-white backdrop-blur-md transition hover:bg-white/20"
              >
                {ctaLabel2}
                <ArrowCircle className="h-10 w-10 bg-white/25 text-white" />
              </Link>
            )}
          </div>

          {(trustBadge1 || trustBadge2) && (
            <div className="mt-6 flex flex-wrap items-center justify-center gap-x-[18px] gap-y-2 text-[11px] text-white sm:mt-0 sm:justify-start sm:gap-x-[22px] sm:text-sm">
              {trustBadge1 && (
                <span className="inline-flex items-center gap-[7px] sm:gap-2">
                  <BoxIcon />
                  {trustBadge1}
                </span>
              )}
              {trustBadge2 && (
                <span className="inline-flex items-center gap-[7px] sm:gap-2">
                  <CashIcon />
                  {trustBadge2}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Slide dots — bottom-left inside the card from `sm` up, as in the
            design. Only shown once there's an actual slider (2+ photos). */}
        {slides.length > 1 && (
          <div className="absolute bottom-6 z-10 hidden items-center gap-[3px] sm:left-10 sm:flex lg:left-16">
            {slides.map((_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setActive(i)}
                aria-label={`Slide ${i + 1}`}
                aria-current={i === active}
                // The dot is 8px, but the BUTTON has to be at least
                // 24×24 — a 2.8mm target is the accessibility failure
                // Lighthouse flags, and it is genuinely hard to hit.
                className="flex h-6 w-6 items-center justify-center"
              >
                <span
                  className={`h-2 w-2 rounded-full transition-colors ${
                    i === active ? 'bg-[#197A90]' : 'bg-white/30'
                  }`}
                />
              </button>
            ))}
          </div>
        )}
      </article>

      {/* Phones keep the dots under the card, where they can't sit on top
          of the centred copy. */}
      {slides.length > 1 && (
        <div className="mt-1 flex items-center justify-center sm:hidden">
          {slides.map((_, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setActive(i)}
              aria-label={`Slide ${i + 1}`}
              aria-current={i === active}
              // Same 24×24 minimum as the in-card dots above; the visible
              // pill stays small, the tappable area doesn't.
              className="flex h-6 w-6 items-center justify-center"
            >
              <span
                className={`h-1.5 rounded-full transition-all ${
                  i === active ? 'w-5 bg-ink-900' : 'w-1.5 bg-ink-900/30'
                }`}
              />
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

// The design's button arrow: a filled circle with a chevron inside it.
function ArrowCircle({ className = '' }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={`flex shrink-0 items-center justify-center rounded-full ${className}`}
    >
      <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5">
        <path
          d="m9 6 6 6-6 6"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

// Delivery badge icon — a parcel, per the design's "Package" glyph.
function BoxIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-[18px] w-[18px] shrink-0 sm:h-5 sm:w-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M12 2.5 20.5 7v10L12 21.5 3.5 17V7z" />
      <path d="M3.5 7 12 11.5 20.5 7M12 11.5v10M7.75 4.75l8.5 4.5" />
    </svg>
  );
}

function CashIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-[18px] w-[18px] shrink-0 sm:h-5 sm:w-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <rect x="2" y="6" width="20" height="12" rx="2" />
      <circle cx="12" cy="12" r="3" />
      <path d="M6 6v.01M18 18v-.01" />
    </svg>
  );
}

/* Default hero visual — used until the tenant uploads their own hero
   image. Generic SVG illustration so a fresh tenant doesn't get a
   blank rectangle. */
function DefaultHeroImage() {
  return (
    <svg
      viewBox="0 0 600 480"
      className="absolute inset-0 h-full w-full"
      preserveAspectRatio="xMidYMid slice"
      role="img"
      aria-label="Child playing with wooden toys"
    >
      <rect width="600" height="480" fill="#D9E3E6" />
      {/* Floor circle */}
      <ellipse cx="300" cy="430" rx="200" ry="40" fill="#ffffff" opacity="0.6" />
      {/* Stylised toys */}
      <rect x="100" y="380" width="40" height="40" fill="#D69447" rx="6" />
      <rect x="150" y="370" width="50" height="50" fill="#A8C8B4" rx="6" />
      <circle cx="240" cy="395" r="22" fill="#C95A3A" />
      <rect x="280" y="370" width="45" height="50" fill="#9EC1D0" rx="6" />
      <circle cx="370" cy="400" r="18" fill="#D69447" />
      <rect x="420" y="380" width="40" height="40" fill="#A8C8B4" rx="6" />
    </svg>
  );
}
