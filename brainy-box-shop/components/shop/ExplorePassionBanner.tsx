import PrimaryCTA from '@/components/PrimaryCTA';
import SmartImage from '@/components/shared/SmartImage';

/**
 * Wide rounded banner at the bottom of the Shop page. Editable from the
 * Shop page editor: eyebrow, title (two lines), CTA, and an uploaded
 * background image. Falls back to the playroom SVG illustration when no
 * image is set.
 */
interface BannerContent {
  eyebrow?: string;
  title?: string;
  image?: string;
  ctaLabel?: string;
  ctaHref?: string;
}

export default function ExplorePassionBanner({
  content,
}: {
  content?: BannerContent;
}) {
  const eyebrow = content?.eyebrow ?? 'New in Store';
  const titleLines = (content?.title || 'Explore with Passion,\nGrow with Happiness')
    .split('\n')
    .filter(Boolean);
  const image = content?.image;
  const ctaLabel = content?.ctaLabel || 'Shop Now';
  const ctaHref = content?.ctaHref || '/shop';

  // Light text reads better over a real photo; the SVG illustration is
  // pale so dark text fits it.
  const textColor = image ? 'text-white' : 'text-ink-900';

  return (
    <section className="mx-auto mt-16 max-w-page px-6">
      <article className="relative overflow-hidden rounded-card bg-[#F4ECDA]">
        <div className="relative aspect-[3.2/1] min-h-[260px] w-full">
          {image ? (
            <>
              <SmartImage src={image} alt={titleLines.join(' ')} sizes="100vw" />
              <div className="absolute inset-0 bg-black/30" />
            </>
          ) : (
            <PlayroomIllustration />
          )}
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-5 px-6 text-center">
            {eyebrow && (
              <span className={`text-xs font-medium ${image ? 'text-white/90' : 'text-ink-700'}`}>
                {eyebrow}
              </span>
            )}
            <h2
              className={`font-display text-3xl leading-tight drop-shadow sm:text-4xl lg:text-5xl ${textColor}`}
            >
              {titleLines.map((line, i) => (
                <span key={i}>
                  {line}
                  {i < titleLines.length - 1 && <br />}
                </span>
              ))}
            </h2>
            <PrimaryCTA href={ctaHref} label={ctaLabel} variant="on-card" />
          </div>
        </div>
      </article>
    </section>
  );
}

function PlayroomIllustration() {
  return (
    <svg
      viewBox="0 0 1200 380"
      preserveAspectRatio="xMidYMid slice"
      className="absolute inset-0 h-full w-full"
      role="img"
      aria-label="A playroom with stuffed animals and toys"
    >
      <rect width="1200" height="380" fill="#F4ECDA" />
      {/* Floor */}
      <rect y="300" width="1200" height="80" fill="#E8DCC1" />
      {/* Left: white crib */}
      <rect x="40" y="120" width="160" height="180" rx="10" fill="#fff" stroke="#D6CAB1" />
      <rect x="60" y="140" width="120" height="120" fill="#F8F0E2" />
      {/* Stuffed bunny on chair */}
      <ellipse cx="260" cy="290" rx="50" ry="18" fill="#000" opacity="0.05" />
      <circle cx="260" cy="240" r="34" fill="#E5E5E5" />
      <ellipse cx="246" cy="200" rx="8" ry="22" fill="#E5E5E5" />
      <ellipse cx="274" cy="200" rx="8" ry="22" fill="#E5E5E5" />
      <circle cx="252" cy="232" r="3" fill="#0F0F0F" />
      <circle cx="268" cy="232" r="3" fill="#0F0F0F" />
      <path d="M252 250c4 4 12 4 16 0" stroke="#0F0F0F" strokeWidth="2" strokeLinecap="round" fill="none" />
      {/* Right: large dog plush */}
      <ellipse cx="980" cy="290" rx="160" ry="22" fill="#000" opacity="0.05" />
      <ellipse cx="980" cy="240" rx="100" ry="60" fill="#D6BB8A" />
      <circle cx="980" cy="170" r="60" fill="#D6BB8A" />
      <ellipse cx="940" cy="140" rx="20" ry="30" fill="#A9885B" />
      <ellipse cx="1020" cy="140" rx="20" ry="30" fill="#A9885B" />
      <circle cx="965" cy="170" r="5" fill="#0F0F0F" />
      <circle cx="995" cy="170" r="5" fill="#0F0F0F" />
      <ellipse cx="980" cy="190" rx="8" ry="5" fill="#0F0F0F" />
      {/* Elephant */}
      <ellipse cx="800" cy="290" rx="60" ry="14" fill="#000" opacity="0.05" />
      <circle cx="800" cy="240" r="34" fill="#CFD6D8" />
      <ellipse cx="800" cy="265" rx="22" ry="16" fill="#CFD6D8" />
      <path d="M780 270c-10 10-10 30 5 30" stroke="#CFD6D8" strokeWidth="10" strokeLinecap="round" fill="none" />
      <circle cx="790" cy="232" r="3" fill="#0F0F0F" />
      <circle cx="810" cy="232" r="3" fill="#0F0F0F" />
      {/* Center: building blocks */}
      <g>
        <rect x="430" y="280" width="30" height="30" fill="#D69447" />
        <rect x="460" y="280" width="30" height="30" fill="#A8C8B4" />
        <rect x="490" y="280" width="30" height="30" fill="#C95A3A" />
        <rect x="445" y="250" width="30" height="30" fill="#9EC1D0" />
        <rect x="475" y="250" width="30" height="30" fill="#D69447" />
      </g>
      {/* Train */}
      <g transform="translate(550 270)">
        <rect width="40" height="22" fill="#C95A3A" rx="3" />
        <rect x="42" width="35" height="22" fill="#D69447" rx="3" />
        <rect x="79" width="35" height="22" fill="#A8C8B4" rx="3" />
        <circle cx="10" cy="26" r="5" fill="#0F0F0F" />
        <circle cx="30" cy="26" r="5" fill="#0F0F0F" />
        <circle cx="50" cy="26" r="5" fill="#0F0F0F" />
        <circle cx="70" cy="26" r="5" fill="#0F0F0F" />
        <circle cx="90" cy="26" r="5" fill="#0F0F0F" />
        <circle cx="110" cy="26" r="5" fill="#0F0F0F" />
      </g>
      {/* Shape sorter on the right */}
      <g transform="translate(720 250)">
        <rect width="50" height="50" fill="#A8C8B4" rx="6" />
        <circle cx="13" cy="13" r="5" fill="#fff" />
        <polygon points="35,5 45,20 25,20" fill="#fff" />
        <rect x="6" y="32" width="14" height="14" fill="#fff" />
        <polygon points="30,28 45,28 38,46" fill="#fff" />
      </g>
    </svg>
  );
}
