import Image from 'next/image';
import type { TenantInfo } from '@/lib/types';
import { assetSrc } from '@/lib/assetUrl';

/**
 * Brand logo. Two paths:
 *
 *   1. If the tenant uploaded a `logoUrl`, render it through next/image
 *      so it's served as WebP/AVIF at the right size with width/height
 *      reserved (no layout shift). The logo sits in the header on every
 *      page, so optimising it lifts the score site-wide.
 *
 *   2. Otherwise, render a colourful per-letter wordmark of the
 *      tenant's name in the Brainybox playful style.
 */
const HUES = ['#2C8FE0', '#4FA630', '#E8A82B', '#46A1A1', '#D85C2E'];

export default function BrandLogo({ tenant }: { tenant: TenantInfo }) {
  if (tenant.logoUrl) {
    const src = assetSrc(tenant.logoUrl);
    return (
      // Nominal 200×56 reserves space + keeps a srcset; CSS scales it to
      // 40px tall with the real aspect ratio (w-auto).
      <Image
        src={src}
        alt={tenant.name}
        width={200}
        height={56}
        // Not `priority` — a preload here competes with the hero LCP
        // image. The logo is tiny + in the immediately-visible header, so
        // it loads fast without stealing the preload slot.
        loading="eager"
        // The logo renders 40px tall (~143px wide), so `sizes` describes
        // THAT, not the nominal 200px — at 200px a 2x screen asked for the
        // 640w candidate and downloaded ~12 KB of logo on the critical
        // path. A wordmark is flat colour, so q=65 is visually identical
        // to the default 75 and trims a little more. (65 — not 60 — because
        // next.config's `images.qualities` allowlist is exhaustive: a value
        // outside it makes next/image return 400 and the logo disappears.)
        sizes="150px"
        quality={65}
        // Logo comes from our server (/api/uploads/branding/…). Bypass the
        // optimizer — it can't fetch /api/uploads from the Next origin on
        // live (see SmartImage for the full explanation). The browser loads
        // it directly via nginx.
        unoptimized={src.startsWith('/api/uploads/')}
        className="h-10 w-auto object-contain"
      />
    );
  }
  const name = (tenant.name || 'brainybox').toLowerCase();
  return (
    <span
      className="font-display text-3xl leading-none tracking-tight sm:text-4xl"
      aria-label={tenant.name}
    >
      {[...name].map((ch, i) => {
        if (ch === ' ') return <span key={i}>&nbsp;</span>;
        return (
          <span key={i} style={{ color: HUES[i % HUES.length] }}>
            {ch}
          </span>
        );
      })}
    </span>
  );
}
