import { fmtPrice } from '@/lib/format';
import type { Product } from '@/lib/types';

/**
 * Standard product price display used on every card.
 * Order: the CUT (regular) price first — struck through — then the actual
 * (sale) price in bold. When there's no discount, only the price shows.
 */
export default function ProductPrice({
  product,
  className = '',
  size = 'sm',
}: {
  product: Pick<Product, 'price' | 'regularPrice' | 'salePrice' | 'onSale'>;
  className?: string;
  size?: 'sm' | 'md';
}) {
  const actual = product.salePrice || product.price;
  const hasCut =
    product.onSale &&
    product.regularPrice &&
    Number(product.regularPrice) > Number(actual);

  const cutCls = size === 'md' ? 'text-sm' : 'text-xs';
  const nowCls = size === 'md' ? 'text-base' : 'text-sm';

  return (
    <span className={`flex items-baseline gap-1.5 whitespace-nowrap ${className}`}>
      {/* ink-500, not ink-400: struck-through text still has to be
          readable, and ink-400 on white is 2.52:1 — a third of the
          required contrast. ink-500 is 5.02:1 and still clearly the
          quieter of the two prices. */}
      {hasCut && (
        <span className={`${cutCls} text-ink-500 line-through`}>
          {fmtPrice(product.regularPrice)}
        </span>
      )}
      <span className={`${nowCls} font-bold text-ink-900`}>
        {fmtPrice(actual)}
      </span>
    </span>
  );
}
