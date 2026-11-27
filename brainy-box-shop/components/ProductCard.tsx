import Link from 'next/link';
import type { Product } from '@/lib/types';
import { discountPct } from '@/lib/format';
import ProductPrice from '@/components/shared/ProductPrice';
import ProductBadges from '@/components/shared/ProductBadges';
import SmartImage from '@/components/shared/SmartImage';
import DiscountRibbon from '@/components/shared/DiscountRibbon';
import ProductHoverActions from '@/components/shared/ProductHoverActions';
import WishlistButton from '@/components/shared/WishlistButton';
import { slimProduct } from '@/lib/slimProduct';

/**
 * Product card used on the home grid, category pages, and search
 * results. Server-rendered, no JS required to view. Click takes the
 * shopper to /products/[slug].
 */
export default function ProductCard({
  product,
  priority = false,
}: {
  product: Product;
  /** First-row cards: load the photo immediately, at high priority. */
  priority?: boolean;
}) {
  const img = product.images?.[0];
  const off = discountPct(product.regularPrice, product.salePrice);
  // The wishlist/cart buttons are Client Components: whatever they receive
  // is serialised into the page, so they get the card-sized product.
  const clientProduct = slimProduct(product);

  return (
    <Link
      href={`/products/${product.slug}`}
      className="group block overflow-hidden rounded-2xl border-[0.5px] border-ink-200 bg-white shadow-sm transition hover:border-brand-primary hover:shadow-md"
    >
      <div className="relative aspect-square overflow-hidden bg-slate-50">
        {img ? (
          <SmartImage
            src={img.src}
            alt={img.alt || product.name}
            sizes="(max-width:640px) 50vw, (max-width:1024px) 33vw, 25vw"
            priority={priority}
            className="transition group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full items-center justify-center text-xs text-slate-400">
            No image
          </div>
        )}
        <DiscountRibbon off={off} />
        {/* Real product tags on the RIGHT, below the wishlist heart. */}
        <div className="absolute right-2 top-11">
          <ProductBadges product={product} />
        </div>
        <WishlistButton product={clientProduct} />
        {product.stockStatus === 'outofstock' ? (
          <span className="absolute bottom-2 left-2 rounded-full bg-slate-900/80 px-2 py-0.5 text-[11px] font-medium text-white">
            Out of stock
          </span>
        ) : null}
        <ProductHoverActions product={clientProduct} />
      </div>
      <div className="p-3">
        <h3 className="line-clamp-2 min-h-[2.5rem] text-sm font-medium text-slate-900 group-hover:text-brand-primary">
          {product.name}
        </h3>
        <ProductPrice product={product} className="mt-2" size="md" />
      </div>
    </Link>
  );
}
