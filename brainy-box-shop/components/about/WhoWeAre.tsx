import SmartImage from '@/components/shared/SmartImage';

/**
 * Two-column "Who We Are?" section. Left: heading + body (editable rich
 * text). Right: a circular image (uploaded, or the plush-toy
 * illustration fallback) with floating playful shape tags.
 */
interface WhoWeAreContent {
  title?: string;
  body?: string;
  imageUrl?: string;
}

export default function WhoWeAre({ content }: { content?: WhoWeAreContent }) {
  const title = content?.title || 'Who We Are ?';
  const body = content?.body;
  const imageUrl = content?.imageUrl;

  return (
    <section className="mx-auto mt-20 max-w-page px-6">
      <div className="grid gap-10 lg:grid-cols-2 lg:items-center">
        <div>
          <h2 className="text-2xl font-bold text-ink-900 sm:text-3xl">{title}</h2>
          {body ? (
            <div
              className="bb-richtext mt-5 space-y-4 text-sm leading-relaxed text-ink-700"
              dangerouslySetInnerHTML={{ __html: body }}
            />
          ) : (
            <div className="mt-5 space-y-4 text-sm leading-relaxed text-ink-700">
              <p>
                At BrainyBox, we&apos;re on a mission to give babies the smartest,
                safest, and most engaging start in life. Our eco-friendly, toxin-free
                subscription boxes are designed by child development experts and
                handcrafted with love by skilled artisans — many of them mothers
                themselves.
              </p>
              <p>
                Each box is carefully curated to match your baby&apos;s sensory
                milestones, ensuring they grow, explore, and learn without screen
                time or toxic materials. Join us in creating a smarter, safer, and
                more joyful childhood for your little one!
              </p>
            </div>
          )}
        </div>

        <div className="relative">
          <div className="relative mx-auto aspect-square w-[80%] overflow-hidden rounded-full bg-[#E8DCC1]">
            {imageUrl ? (
              <SmartImage
                src={imageUrl}
                alt={title}
                sizes="(max-width:1024px) 80vw, 40vw"
              />
            ) : (
              <PlushFriendsIllustration />
            )}
          </div>

          {/* Floating decorative shapes — varied glyphs, low opacity so
              they stay subtle around the image. */}
          <ShapeGlyph
            className="absolute left-1/4 top-2 h-14 w-14"
            color="#9EC1D0"
            kind="star"
          />
          <ShapeGlyph
            className="absolute right-2 top-1/4 h-12 w-12"
            color="#D69447"
            kind="hexagon"
          />
          <ShapeGlyph
            className="absolute bottom-6 right-1/4 h-12 w-12"
            color="#A8C8B4"
            kind="circle"
          />
          <ShapeGlyph
            className="absolute bottom-2 left-1/3 h-14 w-14"
            color="#C95A3A"
            kind="triangle"
          />
        </div>
      </div>
    </section>
  );
}

// Decorative geometric glyph (star / circle / hexagon / triangle) at low
// opacity. Matches the shapes used on the impact page so the visual
// identity carries across pages.
function ShapeGlyph({
  className,
  color,
  kind,
}: {
  className?: string;
  color: string;
  kind: 'star' | 'circle' | 'hexagon' | 'triangle';
}) {
  const path =
    kind === 'hexagon'
      ? 'M50 4 L91 27 L91 73 L50 96 L9 73 L9 27 Z'
      : kind === 'triangle'
        ? 'M50 6 L94 90 L6 90 Z'
        : 'M50 4 L61 38 L96 38 L67 59 L78 94 L50 72 L22 94 L33 59 L4 38 L39 38 Z';
  return (
    <span aria-hidden className={`pointer-events-none opacity-25 ${className || ''}`}>
      <svg viewBox="0 0 100 100" className="h-full w-full">
        {kind === 'circle' ? (
          <circle cx="50" cy="50" r="46" fill={color} />
        ) : (
          <path d={path} fill={color} />
        )}
      </svg>
    </span>
  );
}

function PlushFriendsIllustration() {
  return (
    <svg viewBox="0 0 400 400" preserveAspectRatio="xMidYMid slice" className="h-full w-full" role="img" aria-label="Two plush toys sitting together with blocks">
      <rect width="400" height="400" fill="#E8DCC1" />
      {/* floor stripe */}
      <rect y="310" width="400" height="90" fill="#D8C8A6" />
      {/* Left: bear plush */}
      <g transform="translate(80 130)">
        <ellipse cx="80" cy="200" rx="100" ry="14" fill="#000" opacity="0.12" />
        <ellipse cx="80" cy="120" rx="80" ry="74" fill="#A89C8C" />
        <circle cx="80" cy="40" r="56" fill="#A89C8C" />
        <circle cx="36" cy="0" r="20" fill="#A89C8C" />
        <circle cx="124" cy="0" r="20" fill="#A89C8C" />
        <circle cx="60" cy="38" r="6" fill="#0F0F0F" />
        <circle cx="100" cy="38" r="6" fill="#0F0F0F" />
        <ellipse cx="80" cy="58" rx="9" ry="6" fill="#0F0F0F" />
        <path d="M60 70 q20 14 40 0" stroke="#0F0F0F" strokeWidth="2.4" fill="none" strokeLinecap="round" />
        {/* belly badge */}
        <circle cx="80" cy="130" r="22" fill="#D69447" />
        <text x="80" y="135" textAnchor="middle" fontSize="12" fontFamily="sans-serif" fontWeight="bold" fill="#fff">B</text>
      </g>
      {/* Right: reindeer plush with red scarf */}
      <g transform="translate(220 140)">
        <ellipse cx="80" cy="190" rx="100" ry="14" fill="#000" opacity="0.12" />
        <ellipse cx="80" cy="110" rx="76" ry="72" fill="#F0EBE2" />
        <circle cx="80" cy="30" r="54" fill="#F0EBE2" />
        {/* antlers */}
        <path d="M50 -20 q-12 -20 -28 -16 q12 0 18 -10" stroke="#8B5A2B" strokeWidth="4" fill="none" strokeLinecap="round" />
        <path d="M110 -20 q12 -20 28 -16 q-12 0 -18 -10" stroke="#8B5A2B" strokeWidth="4" fill="none" strokeLinecap="round" />
        {/* ears */}
        <ellipse cx="46" cy="-2" rx="12" ry="20" fill="#F0EBE2" transform="rotate(-20 46 -2)" />
        <ellipse cx="114" cy="-2" rx="12" ry="20" fill="#F0EBE2" transform="rotate(20 114 -2)" />
        {/* face */}
        <circle cx="60" cy="30" r="5" fill="#0F0F0F" />
        <circle cx="100" cy="30" r="5" fill="#0F0F0F" />
        <ellipse cx="80" cy="60" rx="14" ry="10" fill="#C95A3A" />
        <circle cx="80" cy="58" r="6" fill="#C95A3A" />
        {/* scarf */}
        <rect x="20" y="86" width="120" height="14" fill="#D24332" />
        <rect x="20" y="92" width="20" height="22" fill="#D24332" />
      </g>
      {/* Toy blocks at base */}
      <g transform="translate(150 310)">
        <rect width="22" height="22" fill="#D24332" />
        <rect x="24" width="22" height="22" fill="#F5C547" />
        <rect x="48" width="22" height="22" fill="#5E9BB8" />
        <rect x="72" width="22" height="22" fill="#7EAD8C" />
      </g>
    </svg>
  );
}
