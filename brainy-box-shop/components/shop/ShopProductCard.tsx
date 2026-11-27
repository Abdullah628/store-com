import Link from 'next/link';
import type { Product } from '@/lib/types';
import { fmtPrice, htmlExcerpt, discountPct } from '@/lib/format';
import ProductPrice from '@/components/shared/ProductPrice';
import { isNewArrival } from '@/components/shared/ProductBadges';
import SmartImage from '@/components/shared/SmartImage';
import DiscountRibbon from '@/components/shared/DiscountRibbon';
import ProductHoverActions from '@/components/shared/ProductHoverActions';
import WishlistButton from '@/components/shared/WishlistButton';
import { uiT } from '@/lib/ui-i18n';
import { slimProduct } from '@/lib/slimProduct';

/**
 * Shop-page product card. Renders in one of two layouts:
 *
 *   · variant: 'grid' (default) — square card, image on top, name +
 *     price stacked underneath. Badges + magnifier + Choose Options
 *     pill sit on top of the image.
 *
 *   · variant: 'list' — horizontal row, small image on the left,
 *     name + short description + price on the right. One product
 *     per row, full width. Used by the toolbar's list-view toggle.
 *
 * Badges + magnifier still apply in list mode, just rendered inline
 * with the title rather than overlaid on the image.
 */
export default function ShopProductCard({
  product,
  variant = 'grid',
  lang = 'en',
  imageAspect = 'square',
  priority = false,
  sizes = '(max-width:640px) 50vw, (max-width:1024px) 33vw, 25vw',
}: {
  product: Product;
  variant?: 'grid' | 'list';
  lang?: 'en' | 'bn';
  // 'square' (default, shop grid) or 'landscape' (4/3 — shorter cards for
  // tight sections like the home stage-packages row).
  imageAspect?: 'square' | 'landscape';
  /** First-row cards: load the photo immediately, at high priority. */
  priority?: boolean;
  /** Override when the grid isn't the default 2/3/4-column layout. */
  sizes?: string;
}) {
  if (variant === 'list') {
    return <ListVariant product={product} lang={lang} />;
  }
  return (
    <GridVariant
      product={product}
      lang={lang}
      imageAspect={imageAspect}
      priority={priority}
      sizes={sizes}
    />
  );
}

function GridVariant({
  product,
  lang,
  imageAspect = 'square',
  priority,
  sizes,
}: {
  product: Product;
  lang: 'en' | 'bn';
  imageAspect?: 'square' | 'landscape';
  priority: boolean;
  sizes: string;
}) {
  const t = uiT(lang);
  const img = product.images[0];
  const off = discountPct(product.regularPrice, product.salePrice);
  // Only variable products (colour / size / etc.) have options to choose.
  const hasOptions =
    product.type === 'variable' || (product.variationIds?.length ?? 0) > 0;
  // The wishlist/cart buttons are Client Components: whatever they receive
  // is serialised into the page, so they get the card-sized product.
  const clientProduct = slimProduct(product);
  return (
    <Link
      href={`/products/${product.slug}`}
      data-product-card
      className="group block"
    >
      <div className="relative overflow-hidden rounded-card border-[0.5px] border-ink-200 bg-ink-100 shadow-sm transition group-hover:shadow-md">
        <div
          className={`relative w-full overflow-hidden ${
            imageAspect === 'landscape' ? 'aspect-[4/3]' : 'aspect-square'
          }`}
        >
          {img ? (
            <SmartImage
              src={img.src}
              alt={img.alt || product.name}
              sizes={sizes}
              priority={priority}
              className="transition group-hover:scale-[1.03]"
            />
          ) : (
            <NoImage label={t('noImage')} />
          )}
        </div>

        {/* Discount corner ribbon */}
        <DiscountRibbon off={off} />

        {/* Real sales badges: Hot = top seller THIS month (fire);
            Best Seller = all-time best (award); New = new arrival.
            Placed on the RIGHT, below the wishlist heart, so the discount
            ribbon (top-left) stays fully visible. */}
        <div className="absolute right-3 top-12 flex flex-col items-end gap-2">
          {product.isBestSeller && (
            <SalesBadge tone="gold" label="Best Seller" icon={<AwardIcon />} />
          )}
          {product.isHot && (
            <SalesBadge tone="fire" label="Hot" icon={<FireIcon />} />
          )}
          {isNewArrival(product) && (
            <SalesBadge tone="new" label="New" icon={<SparkIcon />} />
          )}
        </div>

        <WishlistButton product={clientProduct} />

        {/* "Choose Options" only for products that actually HAVE options
            (variable products — colour / size / etc.). */}
        {hasOptions && (
          <span className="absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-xs font-semibold text-ink-900 shadow-sm transition group-hover:opacity-0">
            {t('chooseOptions')}
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#1D7C93] text-white">
              <ArrowRightIcon />
            </span>
          </span>
        )}

        <ProductHoverActions product={clientProduct} />
      </div>

      <div className="mt-3">
        <h3 className="line-clamp-1 text-sm font-medium text-ink-900 group-hover:text-ink-700">
          {product.name}
        </h3>
        <div className="mt-1 flex items-center justify-between gap-2">
          <ProductPrice product={product} />
          {product.stockStatus === 'outofstock' && (
            <span className="shrink-0 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700 ring-1 ring-rose-200">
              {t('stockOut')}
            </span>
          )}
        </div>
      </div>
    </Link>
  );
}

function ListVariant({ product, lang }: { product: Product; lang: 'en' | 'bn' }) {
  const t = uiT(lang);
  const img = product.images[0];
  const excerpt = htmlExcerpt(product.shortDescription, 220);
  const clientProduct = slimProduct(product);
  return (
    <Link
      href={`/products/${product.slug}`}
      className="group flex items-center gap-5 rounded-card border border-ink-100 bg-white p-4 transition hover:border-ink-300"
    >
      {/* Small horizontal thumb */}
      <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-card bg-ink-100 sm:h-28 sm:w-28">
        {img ? (
          <SmartImage
            src={img.src}
            alt={img.alt || product.name}
            sizes="112px"
            className="transition group-hover:scale-[1.04]"
          />
        ) : (
          <NoImage />
        )}
        <DiscountRibbon product={product} size="sm" />
      </div>

      {/* Title + badges + excerpt */}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          {product.isBestSeller && (
            <Badge tone="gold">
              <AwardIcon /> Best Seller
            </Badge>
          )}
          {product.isHot && (
            <Badge tone="fire">
              <FireIcon /> Hot
            </Badge>
          )}
        </div>
        <h3 className="mt-1 line-clamp-1 text-base font-semibold text-ink-900 group-hover:text-ink-700">
          {product.name}
        </h3>
        {excerpt && (
          <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-ink-500">
            {excerpt}
          </p>
        )}
      </div>

      {/* Price + actions on the far right */}
      <div className="flex shrink-0 flex-col items-end gap-2">
        <p className="text-base font-bold text-ink-900">
          {fmtPrice(product.salePrice || product.price)}
        </p>
        {product.stockStatus === 'outofstock' && (
          <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700 ring-1 ring-rose-200">
            {t('stockOut')}
          </span>
        )}
        <ProductHoverActions product={clientProduct} variant="inline" />
      </div>
    </Link>
  );
}

/* ─────────── shared bits ─────────── */

function Badge({
  children,
  tone,
}: {
  children: React.ReactNode;
  tone: 'sage' | 'sky' | 'gold' | 'fire';
}) {
  const bg = {
    sage: 'bg-[#A8C8B4]',
    sky: 'bg-[#5E9BB8]',
    gold: 'bg-gradient-to-r from-[#E0A52B] to-[#C8861A]', // award / best
    fire: 'bg-gradient-to-r from-[#F2682E] to-[#E0431F]', // hot
  }[tone];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold text-white shadow-sm ${bg}`}
    >
      {children}
    </span>
  );
}

// Sales badge for the grid: a WHITE pill with a coloured, animated icon
// (fire flickers, award shimmers). Shows ONLY the icon by default (a neat
// circle) and expands to "icon + label" when the card is hovered. The
// `group-hover` here keys off the card root's `group` class.
function SalesBadge({
  tone,
  icon,
  label,
}: {
  tone: 'gold' | 'fire' | 'new';
  icon: React.ReactNode;
  label: string;
}) {
  // White background; the tone only colours the icon + text + the
  // continuous animation applied to the icon.
  const color = {
    gold: 'text-[#C8861A]',
    fire: 'text-[#E0431F]',
    new: 'text-[#1D7C93]',
  }[tone];
  const anim = {
    gold: 'animate-badge-shine',
    fire: 'animate-badge-flicker',
    new: '',
  }[tone];
  return (
    // Right-anchored: text is FIRST (reveals leftward on hover), icon
    // stays pinned at the right edge — so the pill grows into the card,
    // never off the right side.
    <span
      className={`inline-flex items-center rounded-full bg-white shadow-sm ring-1 ring-black/5 ${color}`}
    >
      <span className="max-w-0 overflow-hidden whitespace-nowrap text-[11px] font-semibold opacity-0 transition-all duration-300 group-hover:max-w-[90px] group-hover:pl-2.5 group-hover:opacity-100">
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

function SparkIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className="h-3 w-3">
      <path d="M12 2l1.6 4.8L18 8l-4.4 1.2L12 14l-1.6-4.8L6 8l4.4-1.2L12 2Z" />
    </svg>
  );
}

function AwardIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" className="h-3 w-3">
      <circle cx="12" cy="9" r="5" stroke="currentColor" strokeWidth="1.8" />
      <path
        d="m9 13.5-1.5 7L12 18l4.5 2.5L15 13.5"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path d="m10 9 1.5 1.5L14.5 7.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function NoImage({ label = 'No image' }: { label?: string }) {
  return (
    <div className="flex h-full items-center justify-center text-xs text-ink-500">
      {label}
    </div>
  );
}

function MagnifierIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" className="h-3.5 w-3.5 text-ink-700">
      <circle cx="11" cy="11" r="6" stroke="currentColor" strokeWidth="1.6" />
      <path d="m20 20-3-3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function ArrowRightIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" className="h-3.5 w-3.5">
      <path
        d="m9 6 6 6-6 6"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}
