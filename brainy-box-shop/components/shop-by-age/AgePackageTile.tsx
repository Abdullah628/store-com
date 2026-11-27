import Link from 'next/link';
import SmartImage from '@/components/shared/SmartImage';
import type { AgePackageEntry } from '@/lib/types';
import { fmtPrice, discountPct } from '@/lib/format';

/**
 * Big colored combo-package card matching the old Brainybox "Shop By
 * Age" landing tile design (referenced in the screenshot the merchant
 * sent). Each tile shows:
 *
 *   · gradient panel with the age range (e.g. "0-3 Month") as the
 *     headline + subtitle (the WC product name / "Newborn Discovery")
 *   · top-right discount badge with strike-through original price +
 *     bold sale price + "LIMITED OFFER" ribbon
 *   · large hero image of the product on the left + 4-6 small
 *     accessory thumbnails arranged around it
 *   · "Out of Stock" red tag in the top-left when applicable
 *   · the whole tile is one link to the combo product's detail page
 *
 * Phase 1 sources the hero image from product.images[0] and the
 * accessory thumbnails from product.images[1..]. Phase 2 will
 * surface a dedicated "package contents" field for the merchant to
 * curate which thumbnails to show.
 *
 * When no combo product exists for a child category (merchant hasn't
 * published one yet), we render a "Coming Soon" placeholder that
 * still links to the filtered shop so visitors can see individual
 * items in that bucket.
 */

const PALETTES = [
  // Cycle: deep teal, deep green, deep blue, deep maroon — matches
  // the original Brainybox color palette in the reference design.
  {
    bg: 'linear-gradient(135deg, #1F6E5F 0%, #2EAA88 100%)',
    accent: '#FFE066',
  },
  {
    bg: 'linear-gradient(135deg, #166B3B 0%, #2FB371 100%)',
    accent: '#FFE066',
  },
  {
    bg: 'linear-gradient(135deg, #1F4C7A 0%, #3F8FCB 100%)',
    accent: '#FFE066',
  },
  {
    bg: 'linear-gradient(135deg, #7A2329 0%, #C2493F 100%)',
    accent: '#FFE066',
  },
];

export default function AgePackageTile({
  entry,
  index,
}: {
  entry: AgePackageEntry;
  index: number;
}) {
  const palette = PALETTES[index % PALETTES.length];
  const { category, product } = entry;
  const isOutOfStock = product?.stockStatus && product.stockStatus !== 'instock';
  const heroImage = product?.images?.[0] || category.image || null;
  const accessoryImages = product?.images?.slice(1, 6) || [];

  // Pricing — works for sale + regular combos
  const sale = product?.salePrice || product?.price || '';
  const regular = product?.regularPrice || '';
  const off = discountPct(regular, sale);

  // Card body
  const inner = (
    <article
      className="relative aspect-square w-full overflow-hidden rounded-card text-white shadow-md"
      style={{ background: palette.bg }}
    >
      {/* Out of stock ribbon */}
      {isOutOfStock && (
        <span className="absolute left-3 top-3 z-20 inline-flex items-center rounded-md bg-rose-600 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white shadow">
          Out of Stock
        </span>
      )}

      {/* Top headline + subtitle */}
      <header className="px-6 pt-6 text-center">
        <h3 className="text-2xl font-bold leading-tight drop-shadow sm:text-3xl">
          {category.name}
        </h3>
        {product?.name && (
          <p className="mt-1 text-sm font-medium text-white/90">
            {product.name}
          </p>
        )}
      </header>

      {/* Discount tag (top-right) */}
      {off ? (
        <span
          className="absolute right-3 top-12 z-20 flex h-24 w-20 rotate-3 flex-col items-center justify-center rounded-md p-1 text-center shadow-md"
          style={{ background: palette.accent, color: '#1a1a1a' }}
        >
          <span className="text-xs font-bold">{off}% OFF</span>
          {regular && (
            <span className="text-[10px] font-medium line-through opacity-70">
              {fmtPrice(regular)}
            </span>
          )}
          <span className="text-sm font-extrabold">{fmtPrice(sale)}</span>
          <span className="mt-0.5 inline-flex w-full items-center justify-center rounded-sm bg-rose-600 px-1 text-[7px] font-bold uppercase tracking-wider text-white">
            Limited Offer
          </span>
        </span>
      ) : sale ? (
        <span
          className="absolute right-3 top-12 z-20 inline-flex items-center rounded-md px-2 py-1 text-sm font-extrabold shadow"
          style={{ background: palette.accent, color: '#1a1a1a' }}
        >
          {fmtPrice(sale)}
        </span>
      ) : null}

      {/* Hero image + accessory thumbs */}
      <div className="relative mt-4 flex h-[55%] items-center justify-center px-6">
        {heroImage ? (
          <div className="relative h-full max-w-[60%] flex-1 drop-shadow-lg">
            <SmartImage
              src={heroImage.src}
              alt={heroImage.alt || category.name}
              fit="contain"
              sizes="(max-width:640px) 60vw, 30vw"
            />
          </div>
        ) : (
          <PackagePlaceholder />
        )}

        {/* Accessory thumbnails — 5 dotted around the right side */}
        {accessoryImages.length > 0 && (
          <div className="absolute right-2 top-0 flex h-full flex-col justify-around">
            {accessoryImages.map((img) => (
              <span
                key={img.id}
                className="relative block h-10 w-10 overflow-hidden rounded-md border-2 border-white/80 bg-white/90 shadow-md sm:h-12 sm:w-12"
              >
                <SmartImage
                  src={img.src}
                  alt={img.alt || ''}
                  fit="contain"
                  sizes="48px"
                />
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Bottom-right box / brainybox watermark — kept simple */}
      <footer className="absolute inset-x-0 bottom-3 text-center">
        <span className="text-[10px] font-medium uppercase tracking-wider text-white/70">
          brainybox
        </span>
      </footer>
    </article>
  );

  if (!product) {
    // No combo yet — link to filtered shop so the visitor can still
    // browse individual items in this bucket.
    return (
      <Link
        href={`/shop?categories=${encodeURIComponent(category.slug)}`}
        className="group block"
      >
        {inner}
      </Link>
    );
  }

  return (
    <Link href={`/products/${product.slug}`} className="group block">
      {inner}
    </Link>
  );
}

function PackagePlaceholder() {
  return (
    <svg
      viewBox="0 0 200 200"
      className="h-full w-2/3"
      aria-hidden
    >
      <path
        d="M40 60 L100 30 L160 60 L100 90 Z"
        fill="rgba(255,255,255,0.85)"
      />
      <path d="M40 60 L40 150 L100 180 L100 90 Z" fill="rgba(255,255,255,0.7)" />
      <path d="M160 60 L160 150 L100 180 L100 90 Z" fill="rgba(255,255,255,0.5)" />
    </svg>
  );
}
