/**
 * Full-bleed hero banner for the Shop By Age landing page. Uses the
 * WooCommerce category image as the background and overlays the age
 * name (left-aligned in the display font) + a short description
 * beneath it.
 *
 * Falls back to a soft cream panel + the age name centred if the
 * merchant hasn't uploaded a category image yet.
 */
import { htmlExcerpt } from '@/lib/format';
import SmartImage from '@/components/shared/SmartImage';

export default function AgeHeroBanner({
  name,
  description,
  image,
  fallbackSubtitle,
  subtitleOverride,
}: {
  name: string;
  description: string;
  image: { src: string; alt: string } | null;
  fallbackSubtitle?: string;
  subtitleOverride?: string;
}) {
  // Priority: portal per-age subtitle → WC category description (HTML,
  // stripped + clamped) → the merchant's page-wide fallback line.
  const subtitle =
    subtitleOverride ||
    htmlExcerpt(description, 180) ||
    fallbackSubtitle ||
    `Explore adorable toys designed to inspire learning, creativity and joyful play every day.`;

  return (
    <section className="mx-auto mt-6 max-w-page px-6">
      <article className="relative overflow-hidden rounded-card bg-[#E8E5DF]">
        <div className="relative aspect-[3.2/1] min-h-[260px]">
          {image?.src ? (
            <SmartImage
              src={image.src}
              alt={image.alt || name}
              sizes="100vw"
              priority
            />
          ) : (
            <div className="absolute inset-0 bg-gradient-to-r from-[#F4ECDA] to-[#CDE5D5]" />
          )}

          {/* Soft left-side gradient so the white title stays readable
              even on busy product photos. Stays out of the way on the
              right side where the imagery usually lives. */}
          <div className="absolute inset-0 bg-gradient-to-r from-black/35 via-black/10 to-transparent" />

          <div className="absolute inset-0 flex flex-col justify-center px-8 sm:px-14 lg:px-20">
            <h1 className="max-w-md font-display text-4xl leading-tight text-white drop-shadow sm:text-5xl lg:text-6xl">
              {name}
            </h1>
            <p className="mt-3 max-w-md text-sm leading-relaxed text-white/90 drop-shadow sm:text-base">
              {subtitle}
            </p>
          </div>
        </div>
      </article>
    </section>
  );
}
