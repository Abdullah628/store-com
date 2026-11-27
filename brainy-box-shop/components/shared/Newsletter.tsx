import SmartImage from '@/components/shared/SmartImage';

/**
 * Newsletter signup card. Mint background by default, soft envelope icon,
 * "OUR NEWSLETTER!" headline (kerning open), email input + circular
 * submit, microcopy beneath. Two small photo accents pinned to the
 * top-left and bottom-right of the card add visual interest.
 *
 * Merchant-editable (portal): title, subtitle, an optional full-bleed
 * BACKGROUND IMAGE (with a readability overlay), and the two photo accents.
 * When a background image is set, the built-in illustrated accents are
 * hidden so they don't clash with the photo.
 *
 * Lives in shared/ because we render it on About + Contact + Blog. Form
 * posts to /api/newsletter for Phase 2 wiring.
 */
export default function Newsletter({
  content,
}: {
  content?: {
    title?: string;
    subtitle?: string;
    imageUrl?: string;
    accentLeft?: string;
    accentRight?: string;
  };
}) {
  const title = content?.title || 'Our Newsletter!';
  const subtitle =
    content?.subtitle ||
    'It only takes a second to be the first to find out about our latest news';
  const bg = content?.imageUrl;
  // On a photo background, text goes white with a dark overlay for contrast.
  const onImage = !!bg;

  return (
    <section className="mx-auto mt-20 max-w-page px-6">
      <article
        className={`relative overflow-hidden rounded-card px-6 py-14 sm:py-16 ${
          onImage ? '' : 'bg-[#CDE5D5]'
        }`}
      >
        {/* Merchant background image + readability overlay. */}
        {bg && (
          <>
            <div className="absolute inset-0">
              <SmartImage src={bg} alt="" sizes="(max-width:1024px) 100vw, 1200px" />
            </div>
            <div className="absolute inset-0 bg-black/45" />
          </>
        )}

        {/* Photo accents — only when there's NO background image (they'd
            clash with a full-bleed photo). Uploaded images replace the
            built-in illustrations. */}
        {!bg && (
          <>
            <div className="pointer-events-none absolute left-6 top-6 hidden h-32 w-44 overflow-hidden rounded-card sm:block">
              {content?.accentLeft ? (
                <SmartImage src={content.accentLeft} alt="" sizes="176px" />
              ) : (
                <PhotoAccentLeft />
              )}
            </div>
            <div className="pointer-events-none absolute bottom-6 right-6 hidden h-36 w-52 overflow-hidden rounded-card sm:block">
              {content?.accentRight ? (
                <SmartImage src={content.accentRight} alt="" sizes="208px" />
              ) : (
                <PhotoAccentRight />
              )}
            </div>
          </>
        )}

        <div className="relative mx-auto max-w-md text-center">
          <span className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-white text-ink-700">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5">
              <rect x="3" y="6" width="18" height="13" rx="2" />
              <path d="m3 7 9 7 9-7" strokeLinejoin="round" />
            </svg>
          </span>
          <h2
            className={`mt-4 text-2xl font-bold uppercase tracking-[0.18em] sm:text-3xl ${
              onImage ? 'text-white' : 'text-ink-900'
            }`}
          >
            {title}
          </h2>

          <form
            action="/api/newsletter"
            method="post"
            className="mx-auto mt-6 flex w-full max-w-md items-center gap-2 rounded-full bg-white p-1.5"
          >
            <label htmlFor="newsletter-email" className="sr-only">
              Your email address
            </label>
            <input
              id="newsletter-email"
              name="email"
              type="email"
              required
              autoComplete="email"
              placeholder="Your email address."
              className="h-9 flex-1 rounded-full bg-transparent px-4 text-sm placeholder:text-ink-500 focus:outline-none"
            />
            <button
              type="submit"
              aria-label="Subscribe"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-ink-900 text-white hover:bg-ink-700"
            >
              <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4">
                <path
                  d="m9 6 6 6-6 6"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </form>

          <p className={`mt-3 text-xs ${onImage ? 'text-white/90' : 'text-ink-600'}`}>{subtitle}</p>
        </div>
      </article>
    </section>
  );
}

function PhotoAccentLeft() {
  return (
    <svg viewBox="0 0 220 160" preserveAspectRatio="xMidYMid slice" className="h-full w-full">
      <rect width="220" height="160" fill="#F4ECDA" />
      <circle cx="80" cy="100" r="56" fill="#E8D7A5" />
      <circle cx="60" cy="80" r="6" fill="#0F0F0F" />
      <circle cx="100" cy="80" r="6" fill="#0F0F0F" />
      <path d="M70 110 q10 8 20 0" stroke="#0F0F0F" strokeWidth="3" fill="none" strokeLinecap="round" />
      <rect x="150" y="90" width="50" height="50" fill="#D24332" />
      <rect x="160" y="60" width="40" height="40" fill="#F5C547" />
    </svg>
  );
}

function PhotoAccentRight() {
  return (
    <svg viewBox="0 0 260 180" preserveAspectRatio="xMidYMid slice" className="h-full w-full">
      <rect width="260" height="180" fill="#D69447" />
      <ellipse cx="170" cy="160" rx="80" ry="14" fill="#000" opacity="0.15" />
      <ellipse cx="170" cy="110" rx="58" ry="44" fill="#F0EBE2" />
      <circle cx="170" cy="60" r="38" fill="#F0EBE2" />
      <circle cx="156" cy="58" r="4" fill="#0F0F0F" />
      <circle cx="184" cy="58" r="4" fill="#0F0F0F" />
      <ellipse cx="170" cy="74" rx="6" ry="4" fill="#0F0F0F" />
      <path d="M150 78 q20 12 40 0" stroke="#C95A3A" strokeWidth="2" fill="none" strokeLinecap="round" />
    </svg>
  );
}
