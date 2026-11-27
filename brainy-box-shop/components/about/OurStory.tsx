import SmartImage from '@/components/shared/SmartImage';

/**
 * Two-column "Our Story" section: a tall photo / illustration on the
 * left, body copy on the right, two feature rows beneath the body.
 * Title, body (rich text) and the left image are merchant-editable
 * from the About page editor; the feature rows stay as design accents.
 */
interface OurStoryContent {
  title?: string;
  body?: string;
  imageUrl?: string;
  features?: { title?: string; body?: string }[];
}

// Icon + background rotate per card (design accents). The merchant edits
// only the title + text; positions 0/1 get the shield/calendar icons.
const FEATURE_STYLES = [
  {
    iconBg: '#CDE5D5',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5">
        <path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6l-8-3Z" strokeLinejoin="round" />
        <path d="m9 12 2 2 4-4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    iconBg: '#DAD0EA',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5">
        <rect x="3" y="5" width="18" height="16" rx="2" />
        <path d="M3 9h18M8 3v4M16 3v4" strokeLinecap="round" />
      </svg>
    ),
  },
];

const DEFAULT_FEATURES = [
  {
    title: 'Safe & Educational Toys',
    body: "High-quality, safe, and educational toys tailored to your child's growth stage.",
  },
  {
    title: 'Convenient Monthly Delivery',
    body: 'Fresh, engaging toys delivered to your doorstep every month.',
  },
];

export default function OurStory({ content }: { content?: OurStoryContent }) {
  const title = content?.title || 'Our Story';
  const body = content?.body;
  const imageUrl = content?.imageUrl;
  const features =
    content?.features && content.features.length
      ? content.features.filter((f) => f?.title || f?.body)
      : DEFAULT_FEATURES;

  return (
    <section className="mx-auto mt-20 max-w-page px-6">
      <div className="grid gap-10 lg:grid-cols-[1fr_1.3fr] lg:items-center">
        <div className="relative aspect-[4/5] overflow-hidden rounded-card bg-[#F4ECDA]">
          {imageUrl ? (
            <SmartImage src={imageUrl} alt={title} sizes="(max-width:1024px) 100vw, 40vw" />
          ) : (
            <FingerPuppetsIllustration />
          )}
        </div>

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
                At BrainyBox we believe that every child deserves the best start in
                life. As parents ourselves, we understand the challenges of raising
                kids in a world dominated by screens. We noticed how easily children
                get drawn to digital devices, often at the cost of their creativity,
                curiosity, and hands-on learning. That&apos;s why we set out on a
                mission to create something truly special — a screen-free,
                eco-friendly, and brain-boosting toy package that grows with your
                child.
              </p>
              <p>
                Our journey started with a simple idea: a toy package that
                entertains, educates, and nurtures child development. Partnering with
                experts, we created a unique subscription service that helps kids
                learn, play, and grow — screen-free.
              </p>
            </div>
          )}

          {features.length > 0 && (
            <div className="mt-8 grid gap-5 sm:grid-cols-2">
              {features.map((f, i) => {
                const style = FEATURE_STYLES[i % FEATURE_STYLES.length];
                return (
                  <Feature
                    key={i}
                    iconBg={style.iconBg}
                    icon={style.icon}
                    title={f.title || ''}
                    body={f.body || ''}
                  />
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function Feature({
  iconBg,
  icon,
  title,
  body,
}: {
  iconBg: string;
  icon: React.ReactNode;
  title: string;
  body: string;
}) {
  return (
    <div className="flex gap-3">
      <span
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-ink-900"
        style={{ background: iconBg }}
      >
        {icon}
      </span>
      <div>
        <h3 className="text-sm font-semibold text-ink-900">{title}</h3>
        <p className="mt-1 text-xs leading-relaxed text-ink-600">{body}</p>
      </div>
    </div>
  );
}

function FingerPuppetsIllustration() {
  return (
    <svg viewBox="0 0 400 500" preserveAspectRatio="xMidYMid slice" className="h-full w-full" role="img" aria-label="Hand holding finger puppets">
      <rect width="400" height="500" fill="#F4ECDA" />
      {/* Forearm */}
      <path d="M180 380 Q200 470 240 500 L320 500 L320 380 Z" fill="#F4D4B0" />
      {/* Hand back */}
      <ellipse cx="220" cy="370" rx="60" ry="40" fill="#F4D4B0" />
      {/* Five fingers raised */}
      <Finger x={150} color="#7EAD8C" />
      <Finger x={185} color="#9EC1D0" />
      <Finger x={220} color="#E8D7A5" />
      <Finger x={255} color="#F2A5B5" />
      <Finger x={290} color="#F5C547" />
    </svg>
  );
}

function Finger({ x, color }: { x: number; color: string }) {
  return (
    <g transform={`translate(${x} 180)`}>
      {/* finger */}
      <rect x="-10" y="0" width="20" height="170" rx="10" fill="#F4D4B0" />
      {/* plush body wrapped around the finger top */}
      <ellipse cx="0" cy="0" rx="28" ry="32" fill={color} />
      {/* head atop body */}
      <circle cx="0" cy="-30" r="20" fill={color} />
      {/* face dots */}
      <circle cx="-6" cy="-32" r="2.5" fill="#0F0F0F" />
      <circle cx="6" cy="-32" r="2.5" fill="#0F0F0F" />
      <path d="M-5 -22 q5 4 10 0" stroke="#0F0F0F" strokeWidth="1.5" fill="none" strokeLinecap="round" />
      {/* tiny ears */}
      <circle cx="-14" cy="-44" r="6" fill={color} />
      <circle cx="14" cy="-44" r="6" fill={color} />
    </g>
  );
}
