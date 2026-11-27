import SmartImage from '@/components/shared/SmartImage';

/**
 * "Nurturing Every Stage of Growth" — a centered heading + lead framed
 * by floating decorative badges, above three icon-circle pillars.
 * The pillars are editable from the portal; the badges are decorative.
 */
interface Pillar {
  title?: string;
  body?: string;
  image?: string;
  color?: string;
}

interface StageGrowthContent {
  title?: string;
  subtitle?: string;
  pillars?: Pillar[];
}

const DEFAULT_PILLARS: Pillar[] = [
  {
    title: 'Encouraging Creativity',
    body: 'Open-ended toys inspire imagination, problem-solving, and independent thinking in young minds.',
    color: '#FBE7CC',
  },
  {
    title: 'Cognitive development',
    body: 'Interactive play strengthens memory, focus, and logical reasoning through hands-on experiences.',
    color: '#E3F0DF',
  },
  {
    title: 'Building Strong Foundations',
    body: 'Early play enhances motor skills, coordination, and sensory awareness for lifelong learning.',
    color: '#F6DAC9',
  },
];

// Decorative shapes scattered behind the heading. Different geometric
// glyphs (star / circle / hexagon / triangle) at low opacity so they
// stay subtle and never compete with the title text.
const SHAPES: {
  kind: 'star' | 'circle' | 'hexagon' | 'triangle';
  color: string;
  cls: string;
}[] = [
  { kind: 'star', color: '#C95A3A', cls: 'left-2 top-0 sm:left-12' },
  { kind: 'circle', color: '#A8C8B4', cls: 'left-16 top-20 sm:left-28' },
  { kind: 'hexagon', color: '#C9CDD2', cls: 'right-6 top-0 sm:right-24' },
  { kind: 'triangle', color: '#D69447', cls: 'right-2 top-20 sm:right-10' },
];

function ShapeGlyph({
  kind,
  color,
}: {
  kind: 'star' | 'circle' | 'hexagon' | 'triangle';
  color: string;
}) {
  if (kind === 'circle') {
    return (
      <svg viewBox="0 0 100 100" className="h-full w-full">
        <circle cx="50" cy="50" r="46" fill={color} />
      </svg>
    );
  }
  if (kind === 'hexagon') {
    return (
      <svg viewBox="0 0 100 100" className="h-full w-full">
        <path
          d="M50 4 L91 27 L91 73 L50 96 L9 73 L9 27 Z"
          fill={color}
        />
      </svg>
    );
  }
  if (kind === 'triangle') {
    return (
      <svg viewBox="0 0 100 100" className="h-full w-full">
        <path d="M50 6 L94 90 L6 90 Z" fill={color} />
      </svg>
    );
  }
  // star
  return (
    <svg viewBox="0 0 100 100" className="h-full w-full">
      <path
        d="M50 4 L61 38 L96 38 L67 59 L78 94 L50 72 L22 94 L33 59 L4 38 L39 38 Z"
        fill={color}
      />
    </svg>
  );
}

export default function StageGrowth({
  content,
}: {
  content?: StageGrowthContent;
}) {
  const title = content?.title || 'Nurturing Every Stage of Growth';
  const subtitle =
    content?.subtitle ||
    'Helping children thrive with play-based learning, sensory exploration, and cognitive development for a bright and curious future.';
  const pillars =
    content?.pillars && content.pillars.length ? content.pillars : DEFAULT_PILLARS;

  return (
    <section className="mx-auto mt-20 max-w-page px-6 text-center">
      <div className="relative mx-auto max-w-3xl pt-8">
        {SHAPES.map((s, i) => (
          <span
            key={i}
            aria-hidden
            className={`pointer-events-none absolute hidden h-12 w-12 opacity-25 sm:block ${s.cls}`}
          >
            <ShapeGlyph kind={s.kind} color={s.color} />
          </span>
        ))}
        <h2 className="section-title relative">{title}</h2>
        <p className="section-eyebrow relative mx-auto max-w-2xl">{subtitle}</p>
      </div>

      <div className="mt-12 grid gap-10 sm:grid-cols-3">
        {pillars.map((p, i) => (
          <div key={`${p.title}-${i}`} className="flex flex-col items-center">
            <span
              className="relative flex h-20 w-20 items-center justify-center overflow-hidden rounded-full"
              style={{ backgroundColor: p.color || '#EFEFEF' }}
            >
              {p.image ? (
                <SmartImage src={p.image} alt={p.title || ''} sizes="80px" />
              ) : (
                <svg viewBox="0 0 48 48" className="h-9 w-9 text-ink-700">
                  <circle cx="24" cy="24" r="10" fill="none" stroke="currentColor" strokeWidth="3" />
                  <circle cx="24" cy="24" r="3" fill="currentColor" />
                </svg>
              )}
            </span>
            <h3 className="mt-5 text-base font-bold text-ink-900">{p.title}</h3>
            <p className="mt-2 max-w-xs text-sm text-ink-500">{p.body}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
