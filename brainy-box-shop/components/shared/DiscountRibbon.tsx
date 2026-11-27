import type { Product } from '@/lib/types';
import { discountPct } from '@/lib/format';

const RIBBON_COLOR = '#197C91';

/**
 * Compact discount flag, e.g. "20% OFF". A small pennant tag pinned to
 * the top-left (default) edge of a product image — deliberately tiny so
 * it never covers the product or its text. Teal brand colour.
 *
 * Drop it inside any `relative` image container. Renders nothing when
 * the product isn't discounted. Accepts either a `product` (computes
 * the % from regular vs sale price) or an explicit `off` value.
 */
export default function DiscountRibbon({
  product,
  off,
  corner = 'left',
  size = 'md',
}: {
  product?: Product;
  off?: number | null;
  corner?: 'left' | 'right';
  size?: 'sm' | 'md';
}) {
  const pct =
    off ?? (product ? discountPct(product.regularPrice, product.salePrice) : 0);
  if (!pct || pct <= 0) return null;

  const isLeft = corner === 'left';
  const pad =
    size === 'sm'
      ? isLeft
        ? 'pl-1.5 pr-2.5 py-[2px] text-[9px]'
        : 'pl-2.5 pr-1.5 py-[2px] text-[9px]'
      : isLeft
        ? 'pl-2 pr-3 py-0.5 text-[10px]'
        : 'pl-3 pr-2 py-0.5 text-[10px]';
  const notch = size === 'sm' ? 6 : 7;

  // Pennant shape — a flat edge against the image side and a V-notch
  // on the inner end so it reads as a little ribbon/flag.
  const clip = isLeft
    ? `polygon(0 0, 100% 0, calc(100% - ${notch}px) 50%, 100% 100%, 0 100%)`
    : `polygon(0 0, 100% 0, 100% 100%, 0 100%, ${notch}px 50%)`;

  return (
    <span
      className={`absolute top-2.5 z-10 inline-flex items-center font-bold uppercase tracking-wide text-white shadow-sm ${pad} ${
        isLeft ? 'left-0' : 'right-0'
      }`}
      style={{ backgroundColor: RIBBON_COLOR, clipPath: clip }}
    >
      {pct}% OFF
    </span>
  );
}
