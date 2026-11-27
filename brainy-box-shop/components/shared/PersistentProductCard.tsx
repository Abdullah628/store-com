'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { Product } from '@/lib/types';
import { fmtPrice } from '@/lib/format';
import { useCart } from '@/lib/cart';
import { flyToCart } from '@/lib/flyToCart';
import { useWishlist } from '@/lib/wishlist';
import { useUiT } from '@/lib/useLang';
import SmartImage from './SmartImage';

/**
 * A catalog-grid product card with a PERSISTENT (always-visible, not
 * hover-only) primary action: "Add to Cart" normally, or a red "Stock Out"
 * badge + "Add to Wishlist" once a product sells out. Unlike
 * ShopProductCard/ProductCard, this button is never gated behind
 * `:hover`/`:focus-within` — see ProductHoverActions.tsx's touch-safety
 * fix for why hover-only is a real problem on phones. Used by any section
 * that wants a clean grid without that overlay style (Most Popular Toys,
 * Thoughtfully Designed Toy Packages).
 *
 * The action button follows the same "black pill + white icon circle"
 * shape as PrimaryCTA (see globals.css's .btn-primary) rather than a
 * plain inline icon, and the price renders in the same teal accent as the
 * Testimonials stat row — both per the reference design for this card.
 */
export default function PersistentProductCard({ product }: { product: Product }) {
  const t = useUiT();
  const img = product.images[0];
  const price = product.salePrice || product.price;
  const outOfStock = product.stockStatus === 'outofstock';
  const cart = useCart();
  const { has, toggle } = useWishlist();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const inWishlist = mounted && has(product.id);

  function addToCart(e: React.MouseEvent<HTMLButtonElement>) {
    e.preventDefault();
    e.stopPropagation();
    flyToCart(e.currentTarget, img?.src);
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

  function wishlist(e: React.MouseEvent<HTMLButtonElement>) {
    e.preventDefault();
    e.stopPropagation();
    toggle(product);
  }

  return (
    <div className="flex flex-col rounded-[22px] bg-white p-[9px] text-left shadow-sm sm:rounded-card sm:p-4">
      <Link href={`/products/${product.slug}`} className="block">
        <div className="relative aspect-square w-full overflow-hidden rounded-[19px] bg-[#F2F2F2] sm:rounded-2xl">
          {img ? (
            <SmartImage
              src={img.src}
              alt={img.alt || product.name}
              sizes="(max-width:640px) 46vw, (max-width:1024px) 23vw, 18vw"
              // Product shots on the home page carry the same weight as
              // the ones on a product page — worth the few extra KB.
              quality={75}
            />
          ) : (
            <div className="flex h-full items-center justify-center text-xs text-ink-500">
              {t('noImage')}
            </div>
          )}
          {outOfStock && (
            // rose-600, not 500: white on rose-500 is 3.7:1, under the
            // 4.5:1 WCAG AA floor for text this size (Lighthouse flags it).
            // rose-600 is 4.7:1 and visually near-identical.
            <span className="absolute left-2 top-2 rounded-full bg-rose-600 px-2.5 py-1 text-[10px] font-bold text-white shadow-sm">
              {t('stockOut')}
            </span>
          )}
        </div>
        <div className="mt-3">
          <div className="flex items-baseline gap-1.5">
            <span className="text-xl font-bold text-[#197A90] sm:text-[28px]">
              {fmtPrice(price)}
            </span>
            {product.onSale && product.regularPrice && (
              <span className="text-xs font-bold text-ink-500 line-through sm:text-sm">
                {fmtPrice(product.regularPrice)}
              </span>
            )}
          </div>
          <p className="mt-1 truncate text-[11px] font-medium text-ink-700 sm:text-base">{product.name}</p>
        </div>
      </Link>

      {outOfStock ? (
        <button
          type="button"
          onClick={wishlist}
          aria-pressed={inWishlist}
          className={`mt-3 flex w-full items-center justify-between whitespace-nowrap rounded-full py-1 pl-3.5 pr-1 text-xs font-semibold transition sm:py-1.5 sm:pl-5 sm:pr-1.5 sm:text-sm ${
            inWishlist
              ? 'bg-rose-500 text-white hover:bg-rose-600'
              : 'bg-ink-900 text-white hover:bg-ink-800'
          }`}
        >
          {inWishlist ? 'In Wishlist' : 'Add to Wishlist'}
          <span
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white sm:h-9 sm:w-9 ${
              inWishlist ? 'text-rose-500' : 'text-ink-900'
            }`}
          >
            <HeartIcon filled={inWishlist} />
          </span>
        </button>
      ) : (
        <button
          type="button"
          onClick={addToCart}
          className="mt-3 flex w-full items-center justify-between whitespace-nowrap rounded-full bg-ink-900 py-1 pl-3.5 pr-1 text-xs font-semibold text-white transition hover:bg-ink-800 sm:py-1.5 sm:pl-5 sm:pr-1.5 sm:text-sm"
        >
          {t('addToCart')}
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-ink-900 sm:h-9 sm:w-9">
            <CartIcon />
          </span>
        </button>
      )}
    </div>
  );
}

function CartIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className="h-4 w-4"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M3 4h2l2.4 12.4a1 1 0 0 0 1 .8h8.4a1 1 0 0 0 1-.8L20 8H6" />
      <circle cx="9" cy="20" r="1.2" />
      <circle cx="17" cy="20" r="1.2" />
    </svg>
  );
}

function HeartIcon({ filled }: { filled: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-4 w-4 shrink-0"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="1.8"
      aria-hidden
    >
      <path
        d="M12 21s-7-4.35-9.5-9.21C1 8.5 3 4.5 7 4.5c2 0 3.5 1 5 3 1.5-2 3-3 5-3 4 0 6 4 4.5 7.29C19 16.65 12 21 12 21Z"
        strokeLinejoin="round"
      />
    </svg>
  );
}
