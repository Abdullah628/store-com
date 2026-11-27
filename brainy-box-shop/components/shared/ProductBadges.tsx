import type { Product } from '@/lib/types';

/**
 * The real product tags shown on every product card: Hot (top seller this
 * month), Best Seller (all-time), and New Arrival (created recently).
 * White pill with a coloured, animated icon + text-on-hover — consistent
 * everywhere a product card renders.
 */
// "New Arrival" is computed SERVER-SIDE (see backend decorateSalesBadges)
// and delivered as the `isNew` flag. We read that flag directly here —
// NEVER call Date.now() in a component, or the server/client renders
// would disagree and hydration would fail.
export function isNewArrival(product: Pick<Product, 'isNew'>): boolean {
  return product.isNew === true;
}

export default function ProductBadges({
  product,
  className = '',
  expanded = false,
  align = 'right',
}: {
  product: Pick<Product, 'isHot' | 'isBestSeller' | 'isNew'>;
  className?: string;
  /** Always show the label (no hover needed) — for large images and touch. */
  expanded?: boolean;
  /** Which image corner the pills hug (the product page puts them left). */
  align?: 'left' | 'right';
}) {
  const badges: React.ReactNode[] = [];
  if (product.isBestSeller)
    badges.push(
      // #9A6410, not #C8861A: the label is 11px on white, and the lighter
      // gold came in at 3.05:1 against the 4.5:1 WCAG AA floor. This reads
      // as the same gold and measures 4.99:1.
      <Badge key="best" color="text-[#9A6410]" anim="animate-badge-shine" label="Best Seller" icon={<AwardIcon />} expanded={expanded} />,
    );
  if (product.isHot)
    badges.push(
      <Badge key="hot" color="text-[#C02F10]" anim="animate-badge-flicker" label="Hot" icon={<FireIcon />} expanded={expanded} />,
    );
  if (isNewArrival(product))
    badges.push(
      <Badge key="new" color="text-[#1D7C93]" anim="" label="New" icon={<SparkIcon />} expanded={expanded} />,
    );
  if (badges.length === 0) return null;
  return (
    <div
      className={`flex flex-col gap-1.5 ${
        align === 'left' ? 'items-start' : 'items-end'
      } ${className}`}
    >
      {badges}
    </div>
  );
}

function Badge({
  color,
  anim,
  label,
  icon,
  expanded,
}: {
  color: string;
  anim: string;
  label: string;
  icon: React.ReactNode;
  expanded: boolean;
}) {
  return (
    // Right-anchored: text first (reveals leftward on hover), icon pinned
    // at the right edge so the pill grows into the card, not off it.
    <span
      className={`inline-flex items-center rounded-full bg-white shadow-sm ring-1 ring-black/5 ${color}`}
    >
      <span
        className={
          expanded
            ? 'whitespace-nowrap pl-2.5 text-[11px] font-semibold'
            : 'max-w-0 overflow-hidden whitespace-nowrap text-[11px] font-semibold opacity-0 transition-all duration-300 group-hover:max-w-[90px] group-hover:pl-2.5 group-hover:opacity-100'
        }
      >
        {label}
      </span>
      <span className={`flex h-6 w-6 items-center justify-center ${anim}`}>
        {icon}
      </span>
    </span>
  );
}

function FireIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className="h-3 w-3">
      <path d="M12 2c1 3-1 4-2 6-1 1.7-.5 3.3.6 4.2.5-1 1.2-1.7 1.4-2.7.9 1.3 1.9 2.4 1.9 4 0 1.5-.8 2.8-2 3.5 2.6-.3 5-2.4 5-5.5 0-3.8-3-5.6-3.6-8.3C12.9 5 12 3.6 12 2Zm-3.2 9.5C7.7 12.7 7 14 7 15.5 7 18.5 9.4 21 12.5 21c-1.6-.8-2.5-2.2-2.5-3.8 0-1.4.7-2.4-1.2-5.7Z" />
    </svg>
  );
}

function AwardIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" className="h-3 w-3">
      <circle cx="12" cy="9" r="5" stroke="currentColor" strokeWidth="1.8" />
      <path d="m9 13.5-1.5 7L12 18l4.5 2.5L15 13.5" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="m10 9 1.5 1.5L14.5 7.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function SparkIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className="h-3 w-3">
      <path d="M12 2l1.6 4.8L18 8l-4.4 1.2L12 14l-1.6-4.8L6 8l4.4-1.2L12 2Z" />
    </svg>
  );
}
