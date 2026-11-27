import SmartImage from '@/components/shared/SmartImage';

/**
 * "Encouraging Hands-On, Imaginative Play" — three photo cards, each
 * with a category tag pill over the image and a title + body below.
 * The center card sits a little taller for visual rhythm. Editable
 * from the portal.
 */
interface Card {
  tag?: string;
  title?: string;
  body?: string;
  image?: string;
}

interface HandsOnPlayContent {
  title?: string;
  subtitle?: string;
  cards?: Card[];
}

const DEFAULT_CARDS: Card[] = [
  {
    tag: 'Cognitive development',
    title: 'Holistic Growth',
    body: 'We focus on nurturing every aspect of a child’s development—cognitive, emotional, social, and physical—through thoughtfully designed toys and activities that adapt as they grow.',
  },
  {
    tag: 'Sensory play',
    title: 'Curiosity Ignited',
    body: 'From STEM kits to sensory play, our products encourage children to ask questions, explore new concepts, and discover the world around them with wonder and excitement.',
  },
  {
    tag: 'Eco-friendly toys',
    title: 'Diverse Experiences',
    body: 'With a wide range of products—from cultural storybooks to eco-friendly toys—we ensure every child finds something that resonates with their interests, background, and learning style.',
  },
];

export default function HandsOnPlay({
  content,
}: {
  content?: HandsOnPlayContent;
}) {
  const title = content?.title || 'Encouraging Hands-On, Imaginative Play';
  const subtitle =
    content?.subtitle ||
    'Our products are designed to engage children in meaningful, screen-free play that supports their development and strengthens family bonds.';
  const cards = content?.cards && content.cards.length ? content.cards : DEFAULT_CARDS;

  return (
    <section className="mx-auto mt-20 max-w-page px-6 text-center">
      <h2 className="section-title">{title}</h2>
      <p className="section-eyebrow mx-auto max-w-2xl">{subtitle}</p>

      <div className="mt-12 grid items-start gap-8 sm:grid-cols-3">
        {cards.map((c, i) => (
          <article
            key={`${c.title}-${i}`}
            className={`flex flex-col text-left ${i === 1 ? 'sm:-mt-2' : 'sm:mt-6'}`}
          >
            <div
              className={`relative w-full overflow-hidden rounded-card bg-ink-100 ${
                i === 1 ? 'aspect-[4/3.4]' : 'aspect-[4/3]'
              }`}
            >
              {c.image ? (
                <SmartImage
                  src={c.image}
                  alt={c.title || ''}
                  sizes="(max-width:640px) 100vw, 32vw"
                />
              ) : null}
              {c.tag && (
                <span className="absolute left-3 top-3 rounded-full bg-black/55 px-3 py-1 text-[11px] font-medium text-white backdrop-blur">
                  {c.tag}
                </span>
              )}
            </div>
            <h3 className="mt-4 text-lg font-bold text-ink-900">{c.title}</h3>
            <p className="mt-2 text-sm leading-relaxed text-ink-500">{c.body}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
