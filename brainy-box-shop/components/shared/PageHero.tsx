import { ReactNode } from 'react';

/**
 * Wide rounded page banner used at the top of secondary pages
 * (About, Contact, eventually Blog index, Policies). Single image /
 * illustration fills the card, a soft dark overlay + centered
 * title + subtitle sit on top. Same rounded-card radius as the
 * rest of the design system so it feels native everywhere.
 *
 * Pass `background` as any ReactNode — a tenant-uploaded <img>,
 * an inline SVG illustration, or a `<picture>` with responsive
 * sources. The wrapper applies object-cover + absolute positioning
 * so callers don't have to think about it.
 */
export default function PageHero({
  title,
  subtitle,
  background,
  className = '',
  overlayOpacity = 0.3,
}: {
  title: string;
  subtitle?: string;
  background?: ReactNode;
  className?: string;
  overlayOpacity?: number;
}) {
  return (
    <section className={`mx-auto mt-6 max-w-page px-6 ${className}`}>
      <article className="relative overflow-hidden rounded-card bg-[#E8E5DF]">
        {/* The 3:1 shape only applies from `lg`: a min-height on an
            aspect-ratio box is carried over to its width (260px tall →
            780px wide), which pushed the banner off narrower screens.
            Below `lg` the banner is min 260px tall and grows with its text. */}
        <div className="relative flex min-h-[260px] flex-col items-center justify-center lg:aspect-[3/1]">
          {background && (
            <div className="absolute inset-0 [&>*]:h-full [&>*]:w-full [&>*]:object-cover">
              {background}
            </div>
          )}
          {/* Dim overlay so white text reads on any photo */}
          <div
            className="absolute inset-0"
            style={{ background: `rgba(0,0,0,${overlayOpacity})` }}
          />
          <div className="relative flex w-full flex-col items-center justify-center gap-3 px-6 py-10 text-center">
            <h1 className="font-display text-4xl leading-tight text-white drop-shadow sm:text-5xl lg:text-6xl">
              {title}
            </h1>
            {subtitle && (
              <p className="max-w-2xl text-sm leading-relaxed text-white/90 drop-shadow">
                {subtitle}
              </p>
            )}
          </div>
        </div>
      </article>
    </section>
  );
}
