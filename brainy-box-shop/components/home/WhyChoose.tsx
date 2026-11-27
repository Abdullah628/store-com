import PrimaryCTA from '@/components/PrimaryCTA';
import SmartImage from '@/components/shared/SmartImage';

/**
 * Three pillars — a round photo with a numbered star badge on its top-left
 * corner, a heading, and a short description. Editable from the home page
 * editor; the star takes each pillar's badge colour and the photo falls
 * back to the stock shot for that slot.
 */
interface Pillar {
  title?: string;
  body?: string;
  image?: string;
  badgeColor?: string;
}

interface WhyChooseContent {
  title?: string;
  subtitle?: string;
  pillars?: Pillar[];
  ctaLabel?: string;
  ctaHref?: string;
}

const DEFAULT_PILLARS: Pillar[] = [
  {
    badgeColor: '#C95A3A',
    title: 'Research-Backed Play',
    body: 'Carefully curated toys that support cognitive, motor, and social development through purposeful play.',
  },
  {
    badgeColor: '#D69447',
    title: '100% Safe & Eco-Friendly',
    body: 'Made with non-toxic, eco-friendly materials that meet high safety standards for everyday play.',
  },
  {
    badgeColor: '#A8C8B4',
    title: 'Scientifically Designed',
    body: 'Every toy is selected to support age-appropriate cognitive, motor, and social-emotional development.',
  },
];

// Stock photo per slot (public/home), used until the merchant uploads
// their own. Cycles if more than three pillars are configured.
const SLOT_PHOTOS = ['/home/why-1.webp', '/home/why-2.webp', '/home/why-3.webp'];

export default function WhyChoose({
  content,
}: {
  content?: WhyChooseContent;
}) {
  const title = content?.title || 'Why Choose BrainyBox?';
  const subtitle =
    content?.subtitle || 'Toys that grow with your child, delivered to your door.';
  const pillars =
    content?.pillars && content.pillars.length ? content.pillars : DEFAULT_PILLARS;
  const ctaLabel = content?.ctaLabel || 'Learn More About Us';
  const ctaHref = content?.ctaHref || '/about';

  return (
    <section className="mx-auto max-w-page px-4 py-10 text-center sm:px-6 sm:py-[96px]">
      <h2 className="text-2xl font-semibold text-ink-700 sm:text-4xl sm:text-ink-900">
        {title}
      </h2>
      <p className="mx-auto mt-4 max-w-[270px] text-sm font-medium text-ink-500 sm:mt-2 sm:max-w-none sm:text-base">
        {subtitle}
      </p>

      <div className="mt-10 grid grid-cols-3 gap-3 sm:mt-12 sm:gap-12">
        {pillars.map((p, i) => {
          const color = p.badgeColor || '#C95A3A';
          return (
            <div key={`${p.title}-${i}`} className="flex flex-col items-center">
              <span className="relative block">
                <span className="block h-[107px] w-[107px] overflow-hidden rounded-full bg-ink-100 sm:h-[224px] sm:w-[224px]">
                  <span className="relative block h-full w-full">
                    <SmartImage
                      src={p.image || SLOT_PHOTOS[i % SLOT_PHOTOS.length]}
                      alt={p.title || `Pillar ${i + 1}`}
                      sizes="(max-width:640px) 107px, 224px"
                      quality={75}
                    />
                  </span>
                </span>
                {/* Numbered star, overlapping the circle's top-left. */}
                <span className="absolute -top-2 left-0 flex h-12 w-12 items-center justify-center sm:left-2 sm:h-14 sm:w-14">
                  <StarShape className="absolute inset-0 h-full w-full drop-shadow-sm" color={color} />
                  <span className="relative text-[10px] font-bold text-white sm:text-sm">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                </span>
              </span>
              <h3 className="mt-4 text-[11px] font-semibold leading-snug text-ink-900 sm:mt-6 sm:text-base sm:font-bold">
                {p.title}
              </h3>
              <p className="mt-2 max-w-[320px] text-[10px] leading-snug text-ink-500 sm:text-sm">
                {p.body}
              </p>
            </div>
          );
        })}
      </div>

      <div className="mt-10 flex justify-center">
        <PrimaryCTA href={ctaHref} label={ctaLabel} />
      </div>
    </section>
  );
}

// The design's soft 5-point star that carries each pillar's number.
function StarShape({ className = '', color }: { className?: string; color: string }) {
  return (
    <svg viewBox="0 0 56 56" className={className} aria-hidden>
      <path
        d="M28 2.24 34.72 16.8H50.4L38.08 28l6.72 16.8L28 35.84 11.2 44.8 17.92 28 5.6 16.8h15.68L28 2.24Z"
        fill={color}
      />
    </svg>
  );
}
