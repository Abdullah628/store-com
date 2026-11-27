import SmartImage from '@/components/shared/SmartImage';

/**
 * "Building a Love for Lifelong Learning" — a tall left image card with
 * an overlay heading, beside a 2×2 grid of small photo + caption cards.
 * Editable from the portal.
 */
interface MiniCard {
  title?: string;
  body?: string;
  image?: string;
}

interface LifelongLearningContent {
  cardTitle?: string;
  cardBody?: string;
  cardImage?: string;
  cards?: MiniCard[];
}

const DEFAULT_CARDS: MiniCard[] = [
  { title: 'Encouraging Curiosity', body: 'Kids who explore become lifelong learners.' },
  { title: 'Exploration', body: 'Engaged learners absorb more effectively.' },
  { title: 'Self-Directed Learning', body: 'Encourages independence and confidence.' },
  { title: 'Parental Involvement', body: 'Strengthens bonds and shared learning experiences.' },
];

export default function LifelongLearning({
  content,
}: {
  content?: LifelongLearningContent;
}) {
  const cardTitle = content?.cardTitle || 'Building a Love for Lifelong Learning';
  const cardBody =
    content?.cardBody ||
    'Ready to experience the magic? Learn more about our products and see why parents, caregivers, and educators love us.';
  const cardImage = content?.cardImage;
  const cards = content?.cards && content.cards.length ? content.cards : DEFAULT_CARDS;

  return (
    <section className="mx-auto mt-20 max-w-page px-6">
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Left: tall image card with overlay copy */}
        <article className="relative min-h-[360px] overflow-hidden rounded-card bg-ink-100">
          {cardImage ? (
            <SmartImage src={cardImage} alt={cardTitle} sizes="(max-width:1024px) 100vw, 48vw" />
          ) : null}
          <div className="absolute inset-0 bg-black/30" />
          <div className="absolute inset-0 flex flex-col justify-center gap-3 p-8">
            <h2 className="font-display text-3xl leading-tight text-white drop-shadow sm:text-4xl">
              {cardTitle}
            </h2>
            <p className="max-w-md text-sm leading-relaxed text-white/90 drop-shadow">
              {cardBody}
            </p>
          </div>
        </article>

        {/* Right: 2×2 grid of mini cards */}
        <div className="grid grid-cols-2 gap-6">
          {cards.map((c, i) => (
            <article key={`${c.title}-${i}`} className="flex flex-col">
              <div className="relative aspect-[4/3] w-full overflow-hidden rounded-card bg-ink-100">
                {c.image ? (
                  <SmartImage
                    src={c.image}
                    alt={c.title || ''}
                    sizes="(max-width:1024px) 50vw, 24vw"
                  />
                ) : null}
              </div>
              <h3 className="mt-3 text-sm font-bold text-ink-900">{c.title}</h3>
              <p className="mt-1 text-xs leading-relaxed text-ink-500">{c.body}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
