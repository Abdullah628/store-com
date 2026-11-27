import PrimaryCTA from '@/components/PrimaryCTA';
import SmartImage from '@/components/shared/SmartImage';

/**
 * Gifting hero — single wide rounded card with two side-by-side
 * illustrations (toys basket left, baby bassinet right) and the
 * pitch overlaid in the middle. Mirrors the Figma exactly.
 *
 * Phase 1 uses inline SVG illustrations so any tenant renders the
 * same shot. Phase 2 will let merchants upload a hero photo per
 * collection through Storefront Settings.
 */
interface GiftHeroContent {
  title?: string;
  subtitle?: string;
  ctaLabel?: string;
  ctaHref?: string;
  imageUrl?: string;
}

export default function GiftHero({ content }: { content?: GiftHeroContent }) {
  const title = content?.title;
  const subtitle = content?.subtitle;
  const ctaLabel = content?.ctaLabel || 'Buy Our Packages';
  const ctaHref = content?.ctaHref || '/shop';
  const imageUrl = content?.imageUrl;

  return (
    <section className="mx-auto mt-6 max-w-page px-6">
      <article className="relative overflow-hidden rounded-card bg-[#E8E5DF]">
        <div className="relative aspect-[2.4/1] min-h-[420px]">
          {imageUrl ? (
            <>
              <SmartImage
                src={imageUrl}
                alt={title || 'Give the Gift of Creative Learning'}
                sizes="100vw"
                priority
              />
              {/* Subtle dim overlay so the white text reads */}
              <span aria-hidden className="absolute inset-0 bg-black/[0.18]" />
            </>
          ) : (
            <HeroIllustration />
          )}
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-5 px-6 text-center">
            <h1 className="font-display text-4xl leading-tight text-white drop-shadow sm:text-5xl lg:text-6xl">
              {title ? (
                title
              ) : (
                <>
                  Give the Gift of
                  <br />
                  Creative Learning
                </>
              )}
            </h1>
            <p className="max-w-md text-sm leading-relaxed text-white/90 drop-shadow">
              {subtitle ||
                'Surprise your loved ones with meaningful, sensory-driven, and eco-friendly gifts. Inspire creativity, curiosity, and joy with our thoughtfully designed play kits and books.'}
            </p>
            <PrimaryCTA href={ctaHref} label={ctaLabel} variant="on-card" />
          </div>
        </div>
      </article>
    </section>
  );
}

function HeroIllustration() {
  return (
    <svg
      viewBox="0 0 1200 500"
      preserveAspectRatio="xMidYMid slice"
      className="absolute inset-0 h-full w-full"
      role="img"
      aria-label="Toys basket and a baby bassinet"
    >
      <rect width="1200" height="500" fill="#E8E5DF" />
      {/* Floor band */}
      <rect y="400" width="1200" height="100" fill="#D8D2C8" />

      {/* Left: woven basket of toys */}
      <g transform="translate(80 120)">
        {/* basket weave */}
        <path
          d="M0 100 Q20 240 80 250 L320 250 Q380 240 400 100 Z"
          fill="#B57B47"
        />
        <path
          d="M0 100 Q20 240 80 250 L320 250 Q380 240 400 100 Z"
          fill="url(#weave)"
          opacity="0.4"
        />
        <defs>
          <pattern id="weave" width="10" height="10" patternUnits="userSpaceOnUse">
            <path d="M0 5 L10 5" stroke="#8C5A2F" strokeWidth="1" />
            <path d="M5 0 L5 10" stroke="#8C5A2F" strokeWidth="1" />
          </pattern>
        </defs>
        {/* basket rim */}
        <ellipse cx="200" cy="100" rx="200" ry="22" fill="#A86F40" />
        <ellipse cx="200" cy="100" rx="170" ry="14" fill="#5A3B22" />

        {/* Plushies poking out */}
        <circle cx="60" cy="50" r="40" fill="#E8D7A5" />
        <circle cx="50" cy="30" r="12" fill="#E8D7A5" />
        <circle cx="70" cy="30" r="12" fill="#E8D7A5" />
        <circle cx="55" cy="48" r="4" fill="#0F0F0F" />
        <circle cx="65" cy="48" r="4" fill="#0F0F0F" />
        <path d="M55 65q5 5 10 0" stroke="#0F0F0F" strokeWidth="2" fill="none" strokeLinecap="round" />

        <ellipse cx="140" cy="35" rx="34" ry="42" fill="#A89C8C" />
        <ellipse cx="125" cy="5" rx="9" ry="20" fill="#A89C8C" />
        <ellipse cx="155" cy="5" rx="9" ry="20" fill="#A89C8C" />
        <circle cx="132" cy="35" r="3" fill="#0F0F0F" />
        <circle cx="148" cy="35" r="3" fill="#0F0F0F" />

        <circle cx="230" cy="45" r="38" fill="#D69447" />
        <circle cx="220" cy="32" r="3" fill="#0F0F0F" />
        <circle cx="240" cy="32" r="3" fill="#0F0F0F" />
        <path d="M220 55q10 6 20 0" stroke="#0F0F0F" strokeWidth="2" fill="none" strokeLinecap="round" />

        <circle cx="320" cy="48" r="32" fill="#F2A5B5" />
      </g>

      {/* Building blocks at basket base */}
      <g transform="translate(70 360)">
        <rect width="30" height="30" fill="#D24332" />
        <rect x="32" width="30" height="30" fill="#5E9BB8" />
        <rect x="64" width="30" height="30" fill="#F5C547" />
        <rect x="20" y="-30" width="30" height="30" fill="#7EAD8C" />
        <rect x="52" y="-30" width="30" height="30" fill="#9E8FBF" />
        <rect x="100" width="30" height="30" fill="#D69447" />
        <rect x="132" width="30" height="30" fill="#A8C8B4" />
      </g>

      {/* Wooden ladder leaning on basket */}
      <g transform="translate(40 200)" stroke="#8B5A2B" strokeWidth="3" fill="none">
        <line x1="0" y1="0" x2="20" y2="180" />
        <line x1="40" y1="0" x2="60" y2="180" />
        <line x1="6" y1="40" x2="46" y2="40" />
        <line x1="10" y1="80" x2="50" y2="80" />
        <line x1="14" y1="120" x2="54" y2="120" />
      </g>

      {/* Pull-along duck on floor */}
      <g transform="translate(260 410)">
        <ellipse cx="35" cy="0" rx="35" ry="14" fill="#F5C547" />
        <circle cx="60" cy="-10" r="14" fill="#F5C547" />
        <path d="M70 -10 l10 0 l-4 6 z" fill="#D69447" />
        <circle cx="62" cy="-12" r="2" fill="#0F0F0F" />
        <circle cx="15" cy="8" r="6" fill="#0F0F0F" />
        <circle cx="50" cy="8" r="6" fill="#0F0F0F" />
      </g>

      {/* Right: white bassinet */}
      <g transform="translate(700 110)">
        {/* canopy */}
        <ellipse cx="200" cy="0" rx="200" ry="30" fill="#FFFFFF" />
        <rect x="0" y="0" width="400" height="160" rx="20" fill="#FFFFFF" />
        <rect x="20" y="20" width="360" height="120" rx="14" fill="#F0EBE2" />
        {/* baby (head + blanket bump) */}
        <ellipse cx="210" cy="60" rx="40" ry="34" fill="#F4D4B0" />
        <ellipse cx="195" cy="45" rx="22" ry="14" fill="#9EC1D0" />
        <ellipse cx="220" cy="55" rx="6" ry="4" fill="#0F0F0F" />
        <ellipse cx="200" cy="55" rx="6" ry="4" fill="#0F0F0F" />
        <path d="M198 70 q12 8 24 0" stroke="#C95A3A" strokeWidth="2" fill="none" strokeLinecap="round" />
        <rect x="40" y="80" width="320" height="60" rx="14" fill="#9EC1D0" />
        {/* legs / rockers */}
        <rect x="40" y="160" width="20" height="120" fill="#C9A581" />
        <rect x="340" y="160" width="20" height="120" fill="#C9A581" />
        <path
          d="M0 280 Q200 320 400 280"
          stroke="#8B5A2B"
          strokeWidth="14"
          fill="none"
          strokeLinecap="round"
        />
      </g>

      {/* Subtle dim overlay so the white text reads */}
      <rect width="1200" height="500" fill="black" opacity="0.18" />
    </svg>
  );
}
