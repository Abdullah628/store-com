import SmartImage from '@/components/shared/SmartImage';
import AutoScrollRow from '@/components/shared/AutoScrollRow';

/**
 * Centered title above a row of delivery photos that drifts past
 * endlessly — the SAME marquee the testimonials use (AutoScrollRow /
 * bb-marquee in globals.css), so the two "social proof" bands of the home
 * page move alike. It pauses on hover, tap and keyboard focus, and with
 * reduced motion it degrades to a plain scrollable row.
 *
 * The photos are merchant-managed from the home page editor; with none
 * set we fall back to placeholder tiles (static — there's nothing to
 * scroll through).
 *
 * Server component on purpose: the old version drove the scroll from
 * useEffect + setInterval, which meant shipping this whole section's
 * logic to the browser. The marquee is pure CSS.
 */
interface StatsContent {
  title?: string;
  images?: { image?: string }[];
}

const FALLBACK_TONES = ['#F3E1CD', '#E5D2B6', '#F0DEC2', '#D7DECB'];

export default function StatsRow({ content }: { content?: StatsContent }) {
  const title = content?.title || 'Trusted by Thousands of Families Nationwide';
  const images = (content?.images || [])
    .map((x) => x?.image)
    .filter((src): src is string => Boolean(src));

  return (
    <section className="mx-auto max-w-page px-6 py-10 sm:py-[96px]">
      <h2 className="text-center text-2xl font-semibold text-ink-900 sm:text-4xl">{title}</h2>

      {images.length > 0 ? (
        <AutoScrollRow
          className="mt-8 sm:mt-10"
          items={images}
          // Photos carry no links or buttons, so the repeated copies that
          // make the loop seamless are safe to hide from screen readers.
          decorativeCopies
          minPerLoop={6}
          secondsPerItem={6}
          renderItem={(src) => (
            <span className="relative block aspect-square w-[46vw] overflow-hidden rounded-card bg-ink-100 sm:w-[260px]">
              <SmartImage
                src={src}
                alt="Delivered package"
                sizes="(max-width:640px) 46vw, 260px"
                quality={75}
              />
            </span>
          )}
        />
      ) : (
        <div className="mt-10 grid grid-cols-2 gap-4 sm:grid-cols-4">
          {FALLBACK_TONES.map((tone, i) => (
            <span
              key={i}
              className="block aspect-square overflow-hidden rounded-card"
              style={{ backgroundColor: tone }}
              aria-hidden
            >
              <PlayingChildGlyph />
            </span>
          ))}
        </div>
      )}
    </section>
  );
}

function PlayingChildGlyph() {
  return (
    <svg viewBox="0 0 200 200" className="h-full w-full">
      <ellipse cx="100" cy="150" rx="60" ry="14" fill="#000" opacity="0.06" />
      <circle cx="80" cy="80" r="22" fill="#F0CDB8" />
      <rect x="58" y="100" width="42" height="56" rx="18" fill="#9EC1D0" />
      <rect x="110" y="120" width="40" height="40" rx="6" fill="#C95A3A" />
      <rect x="140" y="115" width="36" height="36" rx="6" fill="#D69447" />
    </svg>
  );
}
