import PrimaryCTA from '@/components/PrimaryCTA';
import SmartImage from '@/components/shared/SmartImage';

/**
 * Two-card row + a trust bar. Left card = title + feature bullets;
 * right card = a campaign panel with an editable image + heading + CTA.
 * All content is merchant-editable from the home page editor.
 */
const FALLBACK_BULLETS = [
  'Engaging and fun research-based toys to stimulate early development',
  'Non-toxic, washable, and sustainably crafted for worry-free play',
  'Thoughtfully designed to support cognitive, motor, and social skills',
];

interface WhatsInsideContent {
  title?: string;
  bullets?: { text?: string }[];
  trustText?: string;
  cardEyebrow?: string;
  cardTitle?: string;
  cardImage?: string;
  cardCtaLabel?: string;
  cardCtaHref?: string;
}

export default function WhatsInside({
  content,
}: {
  content?: WhatsInsideContent;
}) {
  const title = content?.title || "What's Inside Our Toy Box?";
  const bullets =
    (content?.bullets || []).map((b) => b?.text).filter(Boolean as unknown as (v: string | undefined) => v is string);
  const list = bullets.length ? bullets : FALLBACK_BULLETS;
  const trustText =
    content?.trustText || 'Free shipping, easy returns, cancel or skip any time';
  const cardEyebrow = content?.cardEyebrow || 'New Campaign';
  const cardTitleLines = (content?.cardTitle || 'Wooden Animals,\nGentle Friends')
    .split('\n')
    .filter(Boolean);
  const cardImage = content?.cardImage;
  const cardCtaLabel = content?.cardCtaLabel || 'Shop Now';
  const cardCtaHref = content?.cardCtaHref || '/shop';

  return (
    <section className="mx-auto mt-24 max-w-page px-6">
      <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
        {/* Left: bullet list + trust bar stacked */}
        <div className="flex flex-col gap-4">
          <article className="rounded-card bg-ink-100 p-8 sm:p-10">
            <h2 className="section-title text-center">{title}</h2>
            <ul className="mx-auto mt-8 max-w-xl space-y-6 text-ink-700">
              {list.map((b) => (
                <li key={b} className="flex items-start gap-3 text-sm sm:text-base">
                  <PlusGlyph />
                  <span>{b}</span>
                </li>
              ))}
            </ul>
          </article>
          <article className="flex items-center gap-4 rounded-card border border-ink-200 px-6 py-5 text-ink-700">
            <TruckGlyph />
            <span className="text-sm">{trustText}</span>
          </article>
        </div>

        {/* Right: editable campaign card */}
        <article className="relative flex flex-col overflow-hidden rounded-card bg-ink-100">
          <div className="flex flex-col items-center gap-4 p-6 text-center sm:gap-5 sm:p-8">
            <span className="text-xs font-medium text-ink-700">{cardEyebrow}</span>
            <h2 className="font-display text-3xl leading-tight text-ink-900 sm:text-4xl">
              {cardTitleLines.map((line, i) => (
                <span key={i}>
                  {line}
                  {i < cardTitleLines.length - 1 && <br />}
                </span>
              ))}
            </h2>
            <PrimaryCTA href={cardCtaHref} label={cardCtaLabel} variant="on-card" />
          </div>
          <div className="relative h-56 sm:h-64">
            {cardImage ? (
              <SmartImage
                src={cardImage}
                alt={cardTitleLines.join(' ')}
                sizes="(max-width:1024px) 100vw, 45vw"
                fit="contain"
                className="p-2"
              />
            ) : (
              <KoalaIllustration />
            )}
          </div>
        </article>
      </div>
    </section>
  );
}

function PlusGlyph() {
  return (
    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full">
      <svg viewBox="0 0 24 24" className="h-5 w-5 text-ink-700">
        <path
          d="M12 5v14M5 12h14"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    </span>
  );
}

function TruckGlyph() {
  return (
    <svg viewBox="0 0 24 24" fill="none" className="h-8 w-8 shrink-0 text-ink-500">
      <path
        d="M3 7h11v9H3zM14 11h4l3 3v2h-7zM7 19a2 2 0 1 1-4 0 2 2 0 0 1 4 0Zm12 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function KoalaIllustration() {
  return (
    <svg
      viewBox="0 0 320 220"
      className="mx-auto h-full"
      role="img"
      aria-label="Koala plush toy"
    >
      <ellipse cx="160" cy="195" rx="100" ry="14" fill="#000" opacity="0.05" />
      {/* Stack */}
      <ellipse cx="160" cy="180" rx="60" ry="14" fill="#D69447" />
      <ellipse cx="160" cy="170" rx="48" ry="10" fill="#E8B27D" />
      {/* Koala body */}
      <ellipse cx="160" cy="138" rx="36" ry="38" fill="#D7D7D7" />
      <ellipse cx="160" cy="170" rx="32" ry="14" fill="#E5E5E5" />
      {/* Ears */}
      <circle cx="130" cy="105" r="14" fill="#D7D7D7" />
      <circle cx="190" cy="105" r="14" fill="#D7D7D7" />
      <circle cx="130" cy="107" r="7" fill="#E89E60" />
      <circle cx="190" cy="107" r="7" fill="#E89E60" />
      {/* Face */}
      <ellipse cx="160" cy="135" rx="26" ry="22" fill="#F0F0F0" />
      <ellipse cx="160" cy="142" rx="11" ry="9" fill="#000" />
      <circle cx="150" cy="128" r="3" fill="#000" />
      <circle cx="170" cy="128" r="3" fill="#000" />
    </svg>
  );
}
