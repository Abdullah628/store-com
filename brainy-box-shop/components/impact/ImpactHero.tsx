import PrimaryCTA from '@/components/PrimaryCTA';
import SmartImage from '@/components/shared/SmartImage';

/**
 * Impact page hero — a wide rounded banner with an uploaded background
 * photo, a soft dark overlay, a centered headline + lead, and the
 * signature CTA pill. All content is editable from the portal.
 */
interface ImpactHeroContent {
  title?: string;
  subtitle?: string;
  ctaLabel?: string;
  ctaHref?: string;
  imageUrl?: string;
}

export default function ImpactHero({
  content,
}: {
  content?: ImpactHeroContent;
}) {
  const title = content?.title || 'Our Impact to make a positive change';
  const subtitle =
    content?.subtitle ||
    'We believe in creating products that make a difference—not just for your family, but for the world';
  const ctaLabel = content?.ctaLabel || 'Get Started Now';
  const ctaHref = content?.ctaHref || '/shop';
  const imageUrl = content?.imageUrl;

  return (
    <section className="mx-auto mt-6 max-w-page px-6">
      <article className="relative overflow-hidden rounded-card bg-[#E8E5DF]">
        <div className="relative aspect-[3/1] min-h-[300px]">
          {imageUrl ? (
            <SmartImage src={imageUrl} alt={title} sizes="100vw" priority />
          ) : (
            <span aria-hidden className="absolute inset-0 bg-[#E8E5DF]" />
          )}
          <div className="absolute inset-0 bg-black/35" />
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-5 px-6 text-center">
            <h1 className="font-display text-4xl leading-tight text-white drop-shadow sm:text-5xl lg:text-6xl">
              {title}
            </h1>
            {subtitle && (
              <p className="max-w-2xl text-sm leading-relaxed text-white/90 drop-shadow">
                {subtitle}
              </p>
            )}
            <PrimaryCTA href={ctaHref} label={ctaLabel} variant="on-card" />
          </div>
        </div>
      </article>
    </section>
  );
}
