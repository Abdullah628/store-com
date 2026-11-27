'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { Product } from '@/lib/types';
import SmartImage from '@/components/shared/SmartImage';
import DiscountRibbon from '@/components/shared/DiscountRibbon';
import ProductPrice from '@/components/shared/ProductPrice';
import ProductBadges from '@/components/shared/ProductBadges';
import { CartIcon } from '@/components/shared/ProductHoverActions';
import { useAddToCart } from '@/lib/useAddToCart';
import { useUiT } from '@/lib/useLang';
import PrimaryCTA from '@/components/PrimaryCTA';

/**
 * The hero's right-hand card: an auto-advancing showcase of the
 * store's top products. Each slide shows the product image, name, and
 * price; "Shop Now" deep-links to that product's detail page (not the
 * generic /shop). Dots let the visitor jump between slides.
 *
 * Auto-advance pauses on hover/focus and respects
 * prefers-reduced-motion. Crossfade between slides keeps it calm
 * rather than jarring. Falls back to a single static illustration
 * when the store has no products yet.
 */
const INTERVAL_MS = 4500;

export default function HeroProductShowcase({
  products,
  fallback,
}: {
  products: Product[];
  fallback: React.ReactNode;
}) {
  const t = useUiT();
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  const slides = products.filter((p) => p.images?.[0]?.src).slice(0, 6);
  const count = slides.length;

  // Auto-advance.
  useEffect(() => {
    if (count <= 1 || paused) return;
    const reduce =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce) return;
    const id = setInterval(() => {
      setIndex((i) => (i + 1) % count);
    }, INTERVAL_MS);
    return () => clearInterval(id);
  }, [count, paused]);

  // No products → show the default illustration card unchanged.
  if (count === 0) {
    return (
      <article className="relative overflow-hidden rounded-card bg-[#EFE9E1]">
        <div className="relative aspect-[4/3]">{fallback}</div>
        <div className="flex items-end justify-between gap-4 px-6 pb-6 pt-2 sm:px-8 sm:pb-8">
          <div>
            <h2 className="text-xl font-semibold text-ink-900">Our products</h2>
          </div>
          <PrimaryCTA href="/shop" label={t('shopNow')} variant="on-card" />
        </div>
      </article>
    );
  }

  const active = slides[index];
  const { addToCart, outOfStock, isVariable, label } = useAddToCart(active);

  return (
    <article
      className="group relative overflow-hidden rounded-card bg-[#EFE9E1]"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
      aria-roledescription="carousel"
      aria-label="Top products"
    >
      {/* Image stack — all slides mounted, crossfaded by opacity so the
          transition is smooth and the card never collapses height.
          Inset into its own rounded container so the product image has
          soft corners on all four sides. */}
      <div className="relative m-3 aspect-[4/3] overflow-hidden rounded-[28px] bg-white sm:m-4 sm:rounded-[32px]">
        {slides.map((p, i) => (
          <Link
            key={p.id}
            href={`/products/${p.slug}`}
            aria-hidden={i !== index}
            tabIndex={i === index ? 0 : -1}
            className={`absolute inset-0 transition-opacity duration-700 ${
              i === index ? 'opacity-100' : 'pointer-events-none opacity-0'
            }`}
          >
            <SmartImage
              src={p.images[0].src}
              alt={p.images[0].alt || p.name}
              sizes="(max-width:640px) 88vw, (max-width:1024px) 60vw, 33vw"
              fit="contain"
              priority={i === 0}
              quality={i === 0 ? 80 : 65}
            />
            <DiscountRibbon product={p} />
          </Link>
        ))}

        {/* Real product tags (Hot / Best Seller / New) — on the RIGHT so
            the discount ribbon (top-left) stays fully visible. */}
        <div className="pointer-events-none absolute right-3 top-3 z-10">
          <ProductBadges product={active} />
        </div>

        {/* Dots */}
        {count > 1 && (
          <div className="absolute inset-x-0 bottom-2 flex items-center justify-center gap-1.5">
            {slides.map((p, i) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setIndex(i)}
                aria-label={`Show product ${i + 1} of ${count}`}
                aria-current={i === index}
                className={`h-1.5 rounded-full transition-all ${
                  i === index ? 'w-5 bg-ink-900' : 'w-1.5 bg-ink-900/30'
                }`}
              />
            ))}
          </div>
        )}
      </div>

      {/* Name on its own line; below it price (left) and buttons (right)
          share a justify-between row. */}
      <div className="px-6 pb-6 pt-2 sm:px-8 sm:pb-8">
        <Link
          href={`/products/${active.slug}`}
          className="block truncate text-lg font-semibold text-ink-900 hover:text-ink-700 sm:text-xl"
        >
          {active.name}
        </Link>
        <div className="mt-2 flex items-center justify-between gap-2">
          {/* Cut price first, then the actual price (shared display). */}
          <ProductPrice product={active} className="min-w-0" />
          {/* Add to Cart + Shop Now — shrink-0 so the button group keeps its
              size and the price yields space instead of reflowing. */}
          <div className="flex shrink-0 items-center gap-1.5">
            {/* Cart quick-add only for simple products — variable products
                go to the detail page via Shop Now, so no confusing
                disabled cart icon for them. */}
            {!isVariable && (
              <button
                type="button"
                onClick={addToCart}
                disabled={outOfStock}
                aria-label={label}
                title={label}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#1D7C93] text-white shadow-sm transition hover:bg-[#17697d] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <CartIcon className="h-3.5 w-3.5" />
              </button>
            )}
            <PrimaryCTA
              href={`/products/${active.slug}`}
              label={isVariable ? t('chooseOptionsShort') : t('shopNow')}
              variant="on-card"
              size="sm"
            />
          </div>
        </div>
      </div>
    </article>
  );
}
