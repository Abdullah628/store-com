'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { Product } from '@/lib/types';
import { fmtPrice } from '@/lib/format';
import SmartImage from '@/components/shared/SmartImage';

/**
 * Auto-rotating package-product display for the middle of the PromoStrip.
 * Shows the store's "package" products (WC grouped products) one after
 * another with a soft crossfade — image + name + price, linking to each.
 * Pauses on hover; respects reduced motion.
 */
const INTERVAL_MS = 3500;

export default function PromoPackageRotator({ products }: { products: Product[] }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused || products.length <= 1) return;
    const reduce =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce) return;
    const id = setInterval(
      () => setIndex((i) => (i + 1) % products.length),
      INTERVAL_MS,
    );
    return () => clearInterval(id);
  }, [paused, products.length]);

  if (products.length === 0) return null;

  const active = products[index];

  return (
    // Image fills the WHOLE card (edge-to-edge, no padding). Name + price
    // + dots sit on top of a soft gradient so there's no empty space.
    <div
      className="relative aspect-[4/3] w-full overflow-hidden rounded-card bg-ink-100"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      {products.map((p, i) => {
        const img = p.images[0];
        return (
          <Link
            key={p.id}
            href={`/products/${p.slug}`}
            aria-hidden={i !== index}
            tabIndex={i === index ? 0 : -1}
            className={`absolute inset-0 transition-opacity duration-700 ${
              i === index ? 'opacity-100' : 'pointer-events-none opacity-0'
            }`}
          >
            {img ? (
              <SmartImage
                src={img.src}
                alt={img.alt || p.name}
                sizes="(max-width:1024px) 100vw, 33vw"
                priority={i === 0}
              />
            ) : null}
          </Link>
        );
      })}

      {/* Gradient + active package name / price overlaid at the bottom */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 via-black/30 to-transparent p-4 pt-10">
        <Link
          href={`/products/${active.slug}`}
          className="pointer-events-auto block truncate text-sm font-bold text-white drop-shadow"
        >
          {active.name}
        </Link>
        <div className="text-sm font-semibold text-white/90 drop-shadow">
          {fmtPrice(active.salePrice || active.price)}
        </div>
      </div>

      {/* Dots overlaid top-centre */}
      {products.length > 1 && (
        <div className="absolute inset-x-0 top-3 z-10 flex items-center justify-center gap-1.5">
          {products.map((p, i) => (
            <button
              key={p.id}
              type="button"
              aria-label={`Show package ${i + 1}`}
              onClick={() => setIndex(i)}
              className={`h-1.5 rounded-full shadow transition-all ${
                i === index ? 'w-5 bg-white' : 'w-1.5 bg-white/50'
              }`}
            />
          ))}
        </div>
      )}
    </div>
  );
}
