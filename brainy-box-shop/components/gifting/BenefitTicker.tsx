import Link from 'next/link';
import { ReactNode } from 'react';
import SmartImage from '@/components/shared/SmartImage';

/**
 * Horizontal scrolling benefit strip — terracotta band with icon-led
 * values separated by "Shop" chips. The marquee animates via a CSS
 * keyframe; we render the content twice so the loop is seamless.
 *
 * All content is merchant-editable from the portal Gifting page editor
 * (the `ticker` section): the item labels + icons, and the Shop chip
 * label/link. Falls back to the built-in items/icons when nothing is set.
 *
 * Reduced-motion: the marquee respects prefers-reduced-motion via the
 * CSS `@media (prefers-reduced-motion)` rule on `.bb-marquee`.
 */

interface TickerContent {
  shopLabel?: string;
  shopHref?: string;
  items?: { label?: string; iconUrl?: string }[];
}

// Built-in defaults (used when the merchant hasn't configured the strip).
const DEFAULT_ITEMS: { icon: ReactNode; label: string }[] = [
  { icon: <SunIcon />, label: 'Made with the premium' },
  { icon: <HeartIcon />, label: 'The love is real' },
  { icon: <ShieldIcon />, label: 'Built for safety' },
];

export default function BenefitTicker({ content }: { content?: TickerContent }) {
  const shopLabel = content?.shopLabel || 'Shop';
  const shopHref = content?.shopHref || '/shop';

  // Merchant items (with optional uploaded icons) OR the built-in set.
  const items: { icon: ReactNode; label: string }[] = content?.items?.length
    ? content.items.map((it, i) => ({
        label: it.label || DEFAULT_ITEMS[i]?.label || '',
        icon: it.iconUrl ? (
          <span className="relative inline-flex h-4 w-4 overflow-hidden">
            <SmartImage src={it.iconUrl} alt="" sizes="16px" />
          </span>
        ) : (
          DEFAULT_ITEMS[i]?.icon ?? <SunIcon />
        ),
      }))
    : DEFAULT_ITEMS;

  // Render the items twice; the keyframe translates by 50%, so the
  // visible row appears to scroll without a jump at the seam.
  const sequence = [...items, ...items];

  return (
    <section className="mt-16 overflow-hidden bg-[#C95A3A] py-4 text-white">
      <div className="relative">
        <ul className="bb-marquee flex w-max items-center gap-10 whitespace-nowrap">
          {sequence.map((item, i) => (
            <li key={i} className="flex items-center gap-6">
              <span className="inline-flex items-center gap-3 text-sm font-semibold">
                {item.icon}
                {item.label}
              </span>
              <Link
                href={shopHref}
                className="inline-flex h-8 items-center gap-2 rounded-full bg-white px-4 text-xs font-semibold text-ink-900 hover:bg-ink-100"
              >
                {shopLabel}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function SunIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.5 4.5l1.5 1.5M18 18l1.5 1.5M19.5 4.5L18 6M6 18l-1.5 1.5" strokeLinecap="round" />
    </svg>
  );
}
function HeartIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4">
      <path
        d="M12 20s-7-4.35-9-8.5C1.2 8 4 4 8 5c1.6.4 3 1.5 4 3 1-1.5 2.4-2.6 4-3 4-1 6.8 3 5 6.5-2 4.15-9 8.5-9 8.5Z"
        strokeLinejoin="round"
      />
    </svg>
  );
}
function ShieldIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4">
      <path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6l-8-3Z" strokeLinejoin="round" />
    </svg>
  );
}
