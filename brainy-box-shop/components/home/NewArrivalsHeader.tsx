import PrimaryCTA from '@/components/PrimaryCTA';

interface NewArrivalsContent {
  title?: string;
  subtitle?: string;
  ctaLabel?: string;
  ctaHref?: string;
}

/**
 * "New Arrivals Product" title block. Centered title + Explore Now
 * CTA, with the 6 playful labelled shapes scattered around it at the
 * desktop breakpoint. The shapes are decorative — they collapse on
 * mobile via PlayfulShapes' hidden lg:block rule.
 *
 * Title + CTA come from the home page's `newArrivals` section in
 * the portal Pages editor; falls back to defaults when not set.
 */
export default function NewArrivalsHeader({
  content,
}: {
  content?: NewArrivalsContent;
}) {
  const title = content?.title || 'New Arrivals Product';
  const ctaLabel = content?.ctaLabel || 'Explore now';
  const ctaHref = content?.ctaHref || '/shop?sort=newest';
  return (
    <section className="mx-auto mt-24 max-w-page px-6">
      <div className="flex flex-col items-center justify-center gap-4 py-6 text-center">
        {/* Decorative star / shapes intentionally removed for a cleaner
            New Arrivals header. */}
        {/* <PlayfulShapes /> */}
        <h2 className="section-title text-center">{title}</h2>
        <PrimaryCTA href={ctaHref} label={ctaLabel} />
      </div>
    </section>
  );
}
