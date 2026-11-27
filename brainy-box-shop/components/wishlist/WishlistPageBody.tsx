'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { fmtPrice } from '@/lib/format';
import { useWishlist, type WishlistItem } from '@/lib/wishlist';
import { useCart } from '@/lib/cart';
import SmartImage from '@/components/shared/SmartImage';

export default function WishlistPageBody() {
  const { items, remove, clear } = useWishlist();

  return (
    <section className="mx-auto max-w-page px-6 py-10">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl text-ink-900 sm:text-4xl">
            My Wishlist
          </h1>
          <p className="mt-1 text-sm text-ink-500">
            {items.length > 0
              ? `${items.length} item${items.length > 1 ? 's' : ''} saved`
              : 'Save products to find them here later.'}
          </p>
        </div>
        {items.length > 0 && (
          <button
            type="button"
            onClick={clear}
            className="text-sm font-semibold text-ink-500 hover:text-rose-600"
          >
            Clear all
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <div className="mt-10 rounded-card border border-dashed border-ink-200 bg-white py-16 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-rose-50 text-rose-400">
            <svg viewBox="0 0 24 24" fill="none" className="h-7 w-7">
              <path
                d="M12 21s-7-4.35-9.5-9.21C1 8.5 3 4.5 7 4.5c2 0 3.5 1 5 3 1.5-2 3-3 5-3 4 0 6 4 4.5 7.29C19 16.65 12 21 12 21Z"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          <p className="mt-4 text-sm text-ink-600">
            Your wishlist is empty.
          </p>
          <Link
            href="/shop"
            className="mt-5 inline-flex items-center gap-2 rounded-full bg-ink-900 px-6 py-2.5 text-sm font-semibold text-white hover:bg-ink-700"
          >
            Browse products
          </Link>
        </div>
      ) : (
        <div className="mt-8 grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 lg:grid-cols-4">
          {items.map((item) => (
            <WishlistCard key={item.id} item={item} onRemove={() => remove(item.id)} />
          ))}
        </div>
      )}
    </section>
  );
}

function WishlistCard({
  item,
  onRemove,
}: {
  item: WishlistItem;
  onRemove: () => void;
}) {
  const { addItem } = useCart();
  const router = useRouter();
  const outOfStock = item.stockStatus === 'outofstock';
  const isVariable = item.type === 'variable';

  function addToCart() {
    if (outOfStock) return;
    if (isVariable) {
      router.push(`/products/${item.slug}`);
      return;
    }
    addItem(
      {
        productId: item.id,
        slug: item.slug,
        name: item.name,
        imageSrc: item.imageSrc,
        imageAlt: item.imageAlt,
        unitPrice: Number(item.salePrice || item.price) || 0,
      },
      { openDrawer: true },
    );
  }

  return (
    <div className="group relative">
      <Link href={`/products/${item.slug}`} className="block">
        <div className="relative aspect-square overflow-hidden rounded-card bg-ink-100">
          {item.imageSrc ? (
            <SmartImage
              src={item.imageSrc}
              alt={item.imageAlt || item.name}
              sizes="(max-width:640px) 50vw, 25vw"
              className="transition group-hover:scale-[1.03]"
            />
          ) : (
            <div className="flex h-full items-center justify-center text-xs text-ink-500">
              No image
            </div>
          )}
        </div>
        <h3 className="mt-3 line-clamp-1 text-sm font-medium text-ink-900">
          {item.name}
        </h3>
        <p className="mt-1 text-xs font-semibold text-ink-700">
          {fmtPrice(item.salePrice || item.price)}
        </p>
      </Link>

      {/* Remove (X) */}
      <button
        type="button"
        onClick={onRemove}
        aria-label="Remove from wishlist"
        className="absolute right-2 top-2 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-white/90 text-ink-500 shadow-sm backdrop-blur transition hover:text-rose-600"
      >
        <svg viewBox="0 0 24 24" fill="none" className="h-3.5 w-3.5">
          <path
            d="M6 6l12 12M18 6L6 18"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      </button>

      <button
        type="button"
        onClick={addToCart}
        disabled={outOfStock}
        className="mt-2 w-full rounded-full bg-[#1D7C93] px-3 py-2 text-xs font-semibold text-white transition hover:bg-[#17697d] disabled:opacity-50"
      >
        {outOfStock ? 'Sold out' : isVariable ? 'Choose options' : 'Add to Cart'}
      </button>
    </div>
  );
}
