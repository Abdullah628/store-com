import type { Product } from '@/lib/types';
import PrimaryCTA from '@/components/PrimaryCTA';
import PersistentProductCard from '@/components/shared/PersistentProductCard';

interface MostPopularContent {
  title?: string;
  subtitle?: string;
  ctaLabel?: string;
  ctaHref?: string;
}

/**
 * "The Most Popular Toys" — a grey band holding a static 2-column grid on
 * mobile (4 columns from lg up) of cards with a persistently-visible black
 * "Add to Cart" pill (an in-flow button, not a hover overlay — see
 * ProductHoverActions.tsx's touch-safety fix for why that matters). How
 * many products it holds is the page editor's "How many products" setting,
 * applied by the home page.
 */
export default function MostPopularToys({
  content,
  products,
  hideOutOfStock = true,
}: {
  content?: MostPopularContent;
  products: Product[];
  hideOutOfStock?: boolean;
}) {
  const title = content?.title || 'The Most Popular Toys';
  const subtitle = content?.subtitle || 'Most sold in the last 30 days';
  const ctaLabel = content?.ctaLabel || 'View all toys';
  const ctaHref = content?.ctaHref || '/shop?sort=best-selling';

  const list = hideOutOfStock
    ? products.filter((p) => p.stockStatus !== 'outofstock')
    : products;

  return (
    <section className="bg-[#F3F3F4]">
      <div className="mx-auto max-w-page px-6 py-10 text-center sm:py-[96px] lg:px-10">
        <h2 className="text-2xl font-bold leading-[1.28] text-black sm:text-4xl">
          {title}
        </h2>
        <p className="mx-auto mt-[13px] max-w-xs text-xs leading-[1.28] text-black sm:max-w-none sm:text-xl">
          {subtitle}
        </p>

        <div className="mt-9 grid grid-cols-2 gap-5 sm:mt-[84px] sm:gap-5 lg:grid-cols-4">
          {list.map((p) => (
            <PersistentProductCard key={p.id} product={p} />
          ))}
        </div>

        <div className="mt-9 flex justify-center sm:mt-12">
          <PrimaryCTA href={ctaHref} label={ctaLabel} variant="on-card" />
        </div>
      </div>
    </section>
  );
}
