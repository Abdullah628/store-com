'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { Product } from '@/lib/types';
import { fmtPrice, discountPct } from '@/lib/format';
import { useCart } from '@/lib/cart';
import { flyToCart } from '@/lib/flyToCart';
import SmartImage from '@/components/shared/SmartImage';
import WishlistButton from '@/components/shared/WishlistButton';

/**
 * New Arrivals card — the "floating overlay bar" design:
 *
 *   ┌───────────────────────────┐
 *   │ 8% OFF            ♡        │   ← discount badge + wishlist heart
 *   │                           │
 *   │        product image      │
 *   │                           │
 *   │  ┌─────────────────────┐  │
 *   │  │▣ Name        🛒 Shop│  │   ← floating bar: thumb+name+price / actions
 *   │  │  ৳ price             │  │
 *   │  └─────────────────────┘  │
 *   └───────────────────────────┘
 *
 * The whole card links to the product; the cart icon adds to cart, and
 * "Shop" navigates to the product page.
 */
export default function NewArrivalCard({ product }: { product: Product }) {
  const img = product.images[0];
  const off = discountPct(product.regularPrice, product.salePrice) ?? 0;
  const price = product.salePrice || product.price;
  const cart = useCart();
  const router = useRouter();

  function addToCart(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    flyToCart(e.currentTarget as HTMLElement, img?.src);
    cart.addItem(
      {
        productId: product.id,
        slug: product.slug,
        name: product.name,
        imageSrc: img?.src,
        imageAlt: img?.alt || product.name,
        unitPrice: Number(price) || 0,
        variantLabel: '',
        category: product.categories?.[0]?.name,
        qty: 1,
      },
      { openDrawer: false },
    );
  }

  return (
    <Link
      href={`/products/${product.slug}`}
      data-product-card
      className="group relative block overflow-hidden rounded-2xl bg-ink-100"
    >
      {/* Product image fills the card */}
      <div className="relative aspect-square w-full overflow-hidden">
        {img ? (
          <SmartImage
            src={img.src}
            alt={img.alt || product.name}
            sizes="(max-width:640px) 50vw, (max-width:1024px) 33vw, 25vw"
            className="transition duration-300 group-hover:scale-[1.04]"
          />
        ) : (
          <div className="flex h-full items-center justify-center text-xs text-ink-500">
            No image
          </div>
        )}
      </div>

      {/* Discount badge — top-left, angled ribbon look */}
      {off > 0 && (
        <span className="absolute left-0 top-3 rounded-r-md bg-[#1D7C93] px-2.5 py-1 text-[11px] font-bold text-white shadow-sm">
          {off}% OFF
        </span>
      )}

      {/* Wishlist heart — top-right */}
      <WishlistButton product={product} />

      {/* Floating overlay bar. The card itself can be as narrow as ~46% of
          a phone viewport (ProductCarousel's mobile card width), so the
          compact styling below is the DEFAULT (mobile-first) and `sm:`
          restores the fuller desktop treatment once there's real room:
            · thumbnail hides on mobile — no room for it once the card is
              phone-narrow, name+price need the space more.
            · gap/padding/icon sizes step down a notch on mobile.
            · "Shop" label hides on mobile, leaving just an icon-sized
              pill so it doesn't force a second row / overflow. */}
      <div className="pointer-events-none absolute inset-x-1.5 bottom-1.5 sm:inset-x-2.5 sm:bottom-2.5">
        <div className="pointer-events-auto flex items-center gap-1 rounded-xl bg-white/95 p-1.5 shadow-lg ring-1 ring-black/5 backdrop-blur sm:gap-2 sm:rounded-2xl sm:p-2">
          {/* Tiny thumbnail — dropped on mobile */}
          <span className="relative hidden h-9 w-9 shrink-0 overflow-hidden rounded-lg bg-ink-100 sm:block">
            {img ? (
              <SmartImage src={img.src} alt="" sizes="36px" fit="contain" />
            ) : null}
          </span>

          {/* Name + price */}
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[11px] font-semibold leading-tight text-ink-900 sm:text-[13px]">
              {product.name}
            </span>
            <span className="mt-0.5 flex items-center gap-1 sm:gap-1.5">
              <span className="text-[11px] font-bold text-ink-900 sm:text-[13px]">
                {fmtPrice(price)}
              </span>
              {off > 0 && product.regularPrice && (
                <span className="hidden text-[11px] text-ink-500 line-through sm:inline">
                  {fmtPrice(product.regularPrice)}
                </span>
              )}
            </span>
          </span>

          {/* Add to cart (icon) */}
          <button
            type="button"
            onClick={addToCart}
            aria-label="Add to cart"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#1D7C93] text-white transition hover:bg-[#17697d] sm:h-8 sm:w-8"
          >
            <CartIcon />
          </button>

          {/* Shop → product page. Label collapses to just the pill's
              padding on mobile so it doesn't wrap/overflow. */}
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              router.push(`/products/${product.slug}`);
            }}
            aria-label="Shop"
            className="shrink-0 rounded-full bg-ink-900 px-2 py-1.5 text-[11px] font-semibold text-white transition hover:bg-ink-800 sm:px-3 sm:text-xs"
          >
            <span className="hidden sm:inline">Shop</span>
            <ArrowIcon className="sm:hidden" />
          </button>
        </div>
      </div>
    </Link>
  );
}

function CartIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className="h-4 w-4"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3 4h2l2.4 12.4a1 1 0 0 0 1 .8h8.4a1 1 0 0 0 1-.8L20 8H6" />
      <circle cx="9" cy="20" r="1.2" />
      <circle cx="17" cy="20" r="1.2" />
    </svg>
  );
}

// Compact stand-in for the "Shop" label on mobile, where the pill only
// has room for an icon.
function ArrowIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={`h-3.5 w-3.5 ${className || ''}`}
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}
