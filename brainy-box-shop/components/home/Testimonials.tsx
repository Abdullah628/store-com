import SmartImage from '@/components/shared/SmartImage';
import AutoScrollRow from '@/components/shared/AutoScrollRow';

/**
 * Cream-background section: a trust-stat row, then the testimonial cards
 * drifting past in an endless, edge-faded row (pauses on hover/tap). Each
 * card has a round photo overlapping its top edge. Merchant-editable from
 * the home and testimonials page editors.
 */
interface Quote {
  title?: string;
  body?: string;
  author?: string;
  city?: string;
  image?: string;
  color?: string;
}

interface Stat {
  value?: string;
  label?: string;
}

interface TestimonialsContent {
  title?: string;
  statsRow?: Stat[];
  quotes?: Quote[];
}

const DEFAULT_STATS: Stat[] = [
  { value: '100%', label: 'Satisfied customers' },
  { value: '500+', label: 'Families all over Bangladesh trust us' },
  { value: '100+', label: 'Renewed Customers' },
];

const DEFAULT_QUOTES: Quote[] = [
  {
    title: "The best medium for a child's learning!",
    body:
      'My son used to speak very little before, but now he chats with us and plays. BrainyBox has worked wonderfully for him!',
    author: 'Nusrat Jahan',
    city: 'Dhaka',
    color: '#D69447',
  },
  {
    title: 'Effective for Child Development',
    body:
      'After using BrainyBox, a noticeable change has come over my child. They can now recognise colors, shapes, and new words.',
    author: 'Tanveer Ahmed',
    city: 'Dhaka',
    color: '#A8C8B4',
  },
  {
    title: 'Little Wins Parents Are Talking About',
    body:
      'My little one lights up every time a new box arrives — fun, safe, and genuinely educational.',
    author: 'Nadira Rahman',
    city: 'Dhaka',
    color: '#C95A3A',
  },
  {
    title: "The best medium for a child's learning!",
    body:
      'Thoughtfully picked toys for every stage — BrainyBox has become part of our routine.',
    author: 'Natasha Ahmed',
    city: 'Chattogram',
    color: '#9EC1D0',
  },
];

export default function Testimonials({
  content,
}: {
  content?: TestimonialsContent;
}) {
  const title = content?.title || 'Words people say about our packages';
  const stats =
    content?.statsRow && content.statsRow.length ? content.statsRow : DEFAULT_STATS;
  const quotes =
    content?.quotes && content.quotes.length ? content.quotes : DEFAULT_QUOTES;

  return (
    <section className="bg-cream-100">
      <div className="mx-auto max-w-page px-6 py-10 sm:py-[96px]">
        <h2 className="mx-auto max-w-[346px] text-center text-[30px] font-semibold leading-9 tracking-[-0.75px] text-ink-900 sm:max-w-none sm:text-4xl sm:tracking-tight">
          {title}
        </h2>

        {stats.length > 0 && (
          <div className="mx-auto mt-4 grid max-w-3xl grid-cols-3 items-start gap-x-3 text-center sm:mt-8 sm:flex sm:flex-wrap sm:justify-center sm:gap-x-24 sm:gap-y-5">
            {stats.map((s, i) => (
              <div key={i}>
                <div className="text-2xl font-semibold text-[#197A90] sm:text-4xl">{s.value}</div>
                <div className="mx-auto mt-1 text-[11px] font-medium leading-snug text-black sm:whitespace-nowrap sm:text-[13px]">
                  {s.label}
                </div>
              </div>
            ))}
          </div>
        )}

        <AutoScrollRow
          className="mt-6 sm:mt-12"
          items={quotes}
          itemClassName="sm:pt-11"
          decorativeCopies
          renderItem={(q) => <TestimonialCard quote={q} />}
        />
      </div>
    </section>
  );
}

// Phones lay the card out sideways (square photo, copy beside it) as in
// the design; from `sm` up the photo becomes the round avatar sitting over
// the card's top edge.
function TestimonialCard({ quote: q }: { quote: Quote }) {
  return (
    <article className="relative flex w-[340px] gap-4 rounded-3xl bg-white p-4 sm:min-h-[260px] sm:w-[256px] sm:flex-col sm:gap-0 sm:rounded-2xl sm:px-6 sm:pb-6 sm:pt-[76px]">
      <Avatar quote={q} />
      <div className="min-w-0 flex-1">
        <h3 className="text-base font-bold leading-6 text-ink-900 sm:text-[15px] sm:font-semibold sm:leading-snug">
          {q.title}
        </h3>
        <p className="mt-2 text-xs leading-4 text-ink-600 sm:mt-2.5 sm:leading-relaxed">{q.body}</p>
        {q.author && <p className="mt-3 text-xs font-semibold text-ink-800">— {q.author}</p>}
        {q.city && <p className="mt-0.5 text-[11px] text-ink-500">{q.city}</p>}
      </div>
    </article>
  );
}

// Round photo sitting over the card's top edge; without a photo, the
// author's initials on their accent colour.
function Avatar({ quote: q }: { quote: Quote }) {
  const initials = (q.author || '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => Array.from(w)[0])
    .join('')
    .toUpperCase();
  return (
    <span
      className="relative flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-2xl text-2xl font-semibold text-white sm:absolute sm:left-1/2 sm:top-0 sm:h-[104px] sm:w-[104px] sm:-translate-x-1/2 sm:-translate-y-[40%] sm:rounded-full sm:border-[3px] sm:border-white"
      style={{ backgroundColor: q.color ? `${q.color}33` : '#D6944733' }}
    >
      {q.image ? (
        <SmartImage src={q.image} alt={q.author || ''} sizes="104px" quality={75} />
      ) : (
        <span style={{ color: q.color || '#D69447' }}>{initials}</span>
      )}
    </span>
  );
}
