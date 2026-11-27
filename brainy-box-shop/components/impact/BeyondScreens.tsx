import SmartImage from '@/components/shared/SmartImage';

/**
 * "Supporting Child Development Beyond Screens" — a centered heading +
 * lead above three icon-circle features. Editable from the portal.
 */
interface Feature {
  title?: string;
  body?: string;
  image?: string;
  color?: string;
}

interface BeyondScreensContent {
  title?: string;
  subtitle?: string;
  features?: Feature[];
}

const DEFAULT_FEATURES: Feature[] = [
  {
    title: 'Cognitive development',
    body: "Cognitive development is the process by which a person's ability to think and reason grows",
    color: '#E3F0DF',
  },
  {
    title: 'Schedule Delivery',
    body: "Emotional resilience is the ability to cope with life's difficulties and adapt to stressful situations",
    color: '#FBEBD6',
  },
  {
    title: 'Share the Joy',
    body: 'Physical activity can help children develop fundamental movement skills',
    color: '#F3E2D2',
  },
];

export default function BeyondScreens({
  content,
}: {
  content?: BeyondScreensContent;
}) {
  const title = content?.title || 'Supporting Child Development Beyond Screens';
  const subtitle =
    content?.subtitle ||
    "We understand the challenges parents face in today's digital age. That's why we prioritize hands-on, interactive play that promote";
  const features =
    content?.features && content.features.length ? content.features : DEFAULT_FEATURES;

  return (
    <section className="mx-auto mt-20 max-w-page px-6 text-center">
      <h2 className="section-title">{title}</h2>
      <p className="section-eyebrow mx-auto max-w-2xl">{subtitle}</p>

      <div className="mt-12 grid gap-10 sm:grid-cols-3">
        {features.map((f, i) => (
          <div key={`${f.title}-${i}`} className="flex flex-col items-center">
            <span
              className="relative flex h-20 w-20 items-center justify-center overflow-hidden rounded-full"
              style={{ backgroundColor: f.color || '#EFEFEF' }}
            >
              {f.image ? (
                <SmartImage src={f.image} alt={f.title || ''} sizes="80px" />
              ) : (
                <svg viewBox="0 0 48 48" className="h-9 w-9 text-emerald-700">
                  <circle cx="24" cy="24" r="10" fill="none" stroke="currentColor" strokeWidth="3" />
                  <circle cx="24" cy="24" r="3" fill="currentColor" />
                </svg>
              )}
            </span>
            <h3 className="mt-5 text-base font-bold text-ink-900">{f.title}</h3>
            <p className="mt-2 max-w-xs text-sm text-ink-500">{f.body}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
