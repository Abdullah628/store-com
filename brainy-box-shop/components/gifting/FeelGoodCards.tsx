/**
 * Three-up photo row at the bottom of the gifting page. Left + right
 * cards are smaller, the middle card is wider and taller — straight
 * from the Figma asymmetric grid. Each card has a soft chip badge in
 * the top-left and a title + body beneath the image.
 *
 * Phase 1 ships with inline SVG illustrations standing in for the
 * lifestyle photography. When the merchant uploads real imagery
 * through Storefront Settings (Phase 2), we swap them at the prop
 * boundary — `image` accepts an URL OR a ReactNode (the SVG).
 */
import { ReactNode } from 'react';
import SmartImage from '@/components/shared/SmartImage';

interface Card {
  chip: string;
  title: string;
  body: string;
  image: ReactNode;
}

// Built-in cards (with SVG illustrations) used when the merchant hasn't
// configured the section from the portal.
const CARDS: Card[] = [
  {
    chip: 'The Play Kits',
    title: 'Holiday gifts',
    body: 'Get a holiday gift that\'s exactly what they want. The Play Kits enable parents to choose an age appropriate Kit and get started whenever they\'re ready.',
    image: <HolidayIllustration />,
  },
  {
    chip: 'Growth',
    title: 'Birthday Gift Ideas',
    body: 'Celebrate this exciting milestone and a whole new year of growth, fun, and learning by sending The Play Kits as a birthday gift.',
    image: <BirthdayIllustration />,
  },
  {
    chip: 'Parenthood',
    title: 'Baby shower gifts',
    body: 'Start off parenthood right, give The Play Kits as a baby shower gift. It\'s the gift that keeps on giving, with learning, play, and parenting tips for ages 0-5.',
    image: <BabyShowerIllustration />,
  },
];

interface FeelGoodContent {
  title?: string;
  cards?: { chip?: string; title?: string; body?: string; image?: string }[];
}

export default function FeelGoodCards({ content }: { content?: FeelGoodContent }) {
  // Merchant cards (each field falls back to the matching built-in card, so
  // partially-filled cards still render) OR the full built-in set.
  const cards: Card[] = content?.cards?.length
    ? content.cards.map((c, i) => {
        const base = CARDS[i] ?? CARDS[CARDS.length - 1];
        return {
          chip: c.chip || base.chip,
          title: c.title || base.title,
          body: c.body || base.body,
          image: c.image ? (
            <SmartImage src={c.image} alt={c.title || base.title} sizes="(max-width:1024px) 100vw, 33vw" />
          ) : (
            base.image
          ),
        };
      })
    : CARDS;

  return (
    <section className="mx-auto mt-20 max-w-page px-6">
      <h2 className="text-center text-2xl font-bold text-ink-900 sm:text-3xl">
        {content?.title || 'Feel good & enjoy every day'}
      </h2>

      <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-[1fr_1.4fr_1fr]">
        {cards.map((c, i) => (
          <article
            key={`${c.title}-${i}`}
            className={i === 1 ? 'lg:row-span-2' : 'lg:self-start'}
          >
            <div
              className={`relative overflow-hidden rounded-card bg-[#F4ECDA] ${
                i === 1 ? 'aspect-[5/6]' : 'aspect-square'
              }`}
            >
              {c.image}
              <span className="absolute left-3 top-3 inline-flex items-center rounded-full bg-white px-3 py-1 text-xs font-semibold text-ink-900 shadow-sm">
                {c.chip}
              </span>
            </div>
            <h3 className="mt-4 text-base font-semibold text-ink-900">{c.title}</h3>
            <p className="mt-2 text-sm leading-relaxed text-ink-600">{c.body}</p>
          </article>
        ))}
      </div>
    </section>
  );
}

function HolidayIllustration() {
  return (
    <svg viewBox="0 0 400 400" preserveAspectRatio="xMidYMid slice" className="h-full w-full">
      <rect width="400" height="400" fill="#F4ECDA" />
      <rect y="300" width="400" height="100" fill="#E8DCC1" />
      {/* small woven basket */}
      <path d="M120 200 q-10 130 40 140 l80 0 q50 -10 40 -140 z" fill="#B57B47" />
      <ellipse cx="200" cy="200" rx="80" ry="14" fill="#5A3B22" />
      {/* sheep */}
      <circle cx="200" cy="170" r="40" fill="#F0EBE2" />
      <circle cx="180" cy="155" r="14" fill="#F0EBE2" />
      <circle cx="220" cy="155" r="14" fill="#F0EBE2" />
      <circle cx="200" cy="135" r="18" fill="#E8DCC1" />
      <circle cx="195" cy="135" r="3" fill="#0F0F0F" />
      <circle cx="205" cy="135" r="3" fill="#0F0F0F" />
      {/* small block */}
      <rect x="240" y="240" width="40" height="40" fill="#D24332" />
    </svg>
  );
}

function BirthdayIllustration() {
  return (
    <svg viewBox="0 0 400 500" preserveAspectRatio="xMidYMid slice" className="h-full w-full">
      <rect width="400" height="500" fill="#D69447" />
      <rect y="380" width="400" height="120" fill="#B57B36" />
      {/* giraffe plush */}
      <g transform="translate(120 200)">
        <ellipse cx="80" cy="160" rx="100" ry="16" fill="#000" opacity="0.15" />
        <rect x="40" y="60" width="80" height="100" rx="20" fill="#E8D7A5" />
        <circle cx="80" cy="50" r="40" fill="#E8D7A5" />
        <rect x="50" y="20" width="10" height="30" fill="#E8D7A5" />
        <rect x="100" y="20" width="10" height="30" fill="#E8D7A5" />
        <circle cx="70" cy="48" r="4" fill="#0F0F0F" />
        <circle cx="90" cy="48" r="4" fill="#0F0F0F" />
        <ellipse cx="80" cy="62" rx="4" ry="3" fill="#0F0F0F" />
        {/* spots */}
        <circle cx="60" cy="90" r="6" fill="#B57B47" />
        <circle cx="100" cy="80" r="5" fill="#B57B47" />
        <circle cx="80" cy="120" r="6" fill="#B57B47" />
      </g>
      {/* alphabet block */}
      <rect x="290" y="260" width="60" height="100" rx="6" fill="#fff" />
      <text x="320" y="290" textAnchor="middle" fontSize="14" fill="#C95A3A" fontFamily="sans-serif" fontWeight="bold">One</text>
      <text x="320" y="310" textAnchor="middle" fontSize="14" fill="#5E9BB8" fontFamily="sans-serif" fontWeight="bold">Two</text>
      <text x="320" y="330" textAnchor="middle" fontSize="14" fill="#A8C8B4" fontFamily="sans-serif" fontWeight="bold">Three</text>
      <text x="320" y="350" textAnchor="middle" fontSize="14" fill="#D24332" fontFamily="sans-serif" fontWeight="bold">Four</text>
      {/* small wooden cube */}
      <rect x="60" y="340" width="50" height="50" fill="#B57B47" />
    </svg>
  );
}

function BabyShowerIllustration() {
  return (
    <svg viewBox="0 0 400 400" preserveAspectRatio="xMidYMid slice" className="h-full w-full">
      <rect width="400" height="400" fill="#F4ECDA" />
      {/* basket */}
      <path d="M60 230 q-5 110 50 120 l180 0 q55 -10 50 -120 z" fill="#B57B47" />
      <ellipse cx="200" cy="230" rx="150" ry="18" fill="#5A3B22" />
      {/* white onesie */}
      <path d="M170 170 l30 -20 l30 20 l-10 30 l-40 0 z" fill="#fff" />
      <circle cx="200" cy="148" r="8" fill="#fff" />
      {/* wooden rattle */}
      <circle cx="270" cy="280" r="22" fill="#E8DCC1" />
      <rect x="262" y="295" width="16" height="30" fill="#B57B47" />
      {/* stacking rings */}
      <ellipse cx="120" cy="305" rx="34" ry="8" fill="#D24332" />
      <ellipse cx="120" cy="290" rx="28" ry="8" fill="#F5C547" />
      <ellipse cx="120" cy="275" rx="22" ry="8" fill="#7EAD8C" />
      <ellipse cx="120" cy="260" rx="16" ry="8" fill="#5E9BB8" />
    </svg>
  );
}
