import PrimaryCTA from '@/components/PrimaryCTA';
import SmartImage from '@/components/shared/SmartImage';
import PromoPackageRotator from '@/components/home/PromoPackageRotator';
import type { Product } from '@/lib/types';

/**
 * Three-column promo row, merchant-editable from the home editor:
 *   1. Left:   copy + a "See All Products" CTA
 *   2. Center: the store's package products rotating one after another
 *              (falls back to an uploaded image / collage when none)
 *   3. Right:  a sub-feature heading + body + CTA
 */
interface PromoStripContent {
  leftBody?: string;
  leftCtaLabel?: string;
  leftCtaHref?: string;
  image?: string;
  rightTitle?: string;
  rightBody?: string;
  rightCtaLabel?: string;
  rightCtaHref?: string;
}

export default function PromoStrip({
  content,
  packages = [],
}: {
  content?: PromoStripContent;
  packages?: Product[];
}) {
  const leftBody =
    content?.leftBody ||
    'Give your child the right baby toys at the right time. BrainyBox packages are designed to support growth, learning, and creativity through meaningful, screen-free play.';
  const leftCtaLabel = content?.leftCtaLabel || 'See All Products';
  const leftCtaHref = content?.leftCtaHref || '/shop';
  const image = content?.image;
  const rightTitle = content?.rightTitle || 'Newborn Discovery';
  const rightBody =
    content?.rightBody ||
    'A gentle introduction to sensory play, promoting early vision, touch, and auditory exploration for newborns.';
  const rightCtaLabel = content?.rightCtaLabel || 'Learn More';
  const rightCtaHref = content?.rightCtaHref || '/categories?age=0-12-months';

  return (
    <section className="mx-auto mt-24 max-w-page px-6">
      <div className="grid items-center gap-10 lg:grid-cols-3">
        <div>
          <p className="whitespace-pre-line text-sm leading-relaxed text-ink-600">
            {leftBody}
          </p>
          <div className="mt-6">
            <PrimaryCTA href={leftCtaHref} label={leftCtaLabel} />
          </div>
        </div>

        {packages.length > 0 ? (
          // Rotating package products (preferred middle content).
          <PromoPackageRotator products={packages} />
        ) : (
          <div className="overflow-hidden rounded-card bg-ink-100 p-6">
            {image ? (
              <div className="relative aspect-[4/3] w-full">
                <SmartImage
                  src={image}
                  alt={rightTitle}
                  sizes="(max-width:1024px) 100vw, 33vw"
                  fit="contain"
                />
              </div>
            ) : (
              <PromoCollage />
            )}
          </div>
        )}

        <div>
          <h3 className="text-2xl font-bold text-ink-900">{rightTitle}</h3>
          <p className="mt-3 max-w-sm whitespace-pre-line text-sm leading-relaxed text-ink-500">
            {rightBody}
          </p>
          <div className="mt-6">
            <PrimaryCTA href={rightCtaHref} label={rightCtaLabel} variant="on-card" />
          </div>
        </div>
      </div>
    </section>
  );
}

function PromoCollage() {
  // Stylised illustration in lieu of a real photo collage. Once a
  // tenant uploads real imagery we replace this with their stack.
  return (
    <svg
      viewBox="0 0 360 280"
      className="mx-auto h-full w-full"
      role="img"
      aria-label="Collection of toys"
    >
      {/* Baby silhouette top-left */}
      <circle cx="100" cy="60" r="22" fill="#F3D7DC" />
      <rect x="80" y="76" width="40" height="44" rx="14" fill="#9EC1D0" />
      {/* Wooden play gym */}
      <path d="M150 60 L160 130 L260 130 L270 60 Z" stroke="#B58A56" strokeWidth="3" fill="none" />
      <circle cx="200" cy="100" r="6" fill="#C95A3A" />
      <circle cx="220" cy="105" r="6" fill="#D69447" />
      {/* Book lower-left */}
      <rect x="50" y="160" width="80" height="50" rx="6" fill="#0F0F0F" />
      <rect x="58" y="170" width="64" height="32" rx="3" fill="#fff" />
      <text x="90" y="190" textAnchor="middle" fontSize="10" fill="#0F0F0F" fontWeight="600">
        ABC
      </text>
      {/* Hand */}
      <ellipse cx="130" cy="170" rx="18" ry="10" fill="#F0CDB8" />
      {/* Box at bottom */}
      <rect x="160" y="170" width="120" height="80" rx="10" fill="#F0E1CB" />
      <path d="M160 180 L220 200 L280 180" stroke="#B58A56" strokeWidth="2" fill="none" />
      {/* Little wooden block */}
      <rect x="280" y="170" width="30" height="40" rx="4" fill="#E5E5E5" />
    </svg>
  );
}
