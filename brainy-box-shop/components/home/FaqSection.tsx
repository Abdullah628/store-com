/**
 * FAQ accordion. Plain HTML <details> elements give us a no-JS
 * accordion that's SEO-friendly. The first question renders open (as in
 * the design) so the section never looks like a wall of closed rows.
 */
interface FaqContent {
  title?: string;
  subtitle?: string;
  items?: { question?: string; answer?: string }[];
}

const FALLBACK_FAQS = [
  {
    question: 'What is BrainyBox?',
    answer:
      'BrainyBox is an innovative brand offering engaging, screen-free learning experiences for kids. Our products focus on sensory play, cultural diversity, creativity, and discovery thinking, using toxic-free, washable, and eco-friendly materials.',
  },
  {
    question: 'What age group is BrainyBox suitable for?',
    answer:
      'Our packages are designed for newborns through 2-year-olds, with each box tailored to the right developmental stage.',
  },
  {
    question: 'Are BrainyBox products safe for kids?',
    answer:
      'Every toy is made with non-toxic, washable, eco-friendly materials and meets EN-71 safety standards.',
  },
  {
    question: 'What makes BrainyBox different from other learning kits?',
    answer:
      'We focus on sensory development, screen-free learning, and culturally inclusive play — backed by child development research.',
  },
  {
    question: 'Can I gift BrainyBox to someone?',
    answer:
      'Yes! Single boxes and subscription plans are both giftable, including a personalised card.',
  },
];

export default function FaqSection({ content }: { content?: FaqContent }) {
  const title = content?.title || 'FAQ';
  const subtitle =
    content?.subtitle ||
    'We compiled a list of answers to address your most pressing questions regarding our Services.';
  const faqs =
    content?.items && content.items.length ? content.items : FALLBACK_FAQS;

  return (
    <section className="mx-auto max-w-page px-6 py-10 sm:py-[96px]">
      <div className="text-center">
        <h2 className="text-2xl font-semibold text-ink-700 sm:text-4xl sm:text-ink-900">{title}</h2>
        <p className="mx-auto mt-4 max-w-2xl text-sm text-ink-500 sm:mt-2 sm:text-base">{subtitle}</p>
      </div>

      <div className="mx-auto mt-8 max-w-3xl space-y-3 sm:mt-12 sm:space-y-4">
        {faqs.map((f, i) => (
          <details
            key={i}
            open={i === 0}
            className="group rounded-lg bg-ink-50/60 px-3 py-2.5 open:bg-ink-50 sm:rounded-card sm:px-6 sm:py-4 sm:open:bg-ink-100"
          >
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm font-medium text-ink-700 group-open:font-semibold sm:text-base sm:font-semibold sm:text-ink-900">
              {f.question}
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-ink-100 bg-[#FAFAFA] text-ink-700 shadow-sm sm:border-0 sm:bg-transparent sm:shadow-none">
                <svg viewBox="0 0 24 24" fill="none" className="h-3.5 w-3.5 transition group-open:rotate-180 sm:h-4 sm:w-4">
                  <path d="m6 9 6 6 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                </svg>
              </span>
            </summary>
            <p className="mt-2 whitespace-pre-line text-xs leading-relaxed text-ink-500 sm:mt-4 sm:text-sm sm:text-ink-600">
              {f.answer}
            </p>
          </details>
        ))}
      </div>
    </section>
  );
}
