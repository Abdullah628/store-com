/**
 * 3-step section. Centered title, then a 3-column row each with a soft
 * circular icon badge (orange / pink / sage), a heading, and a one-line
 * description. Title + steps are merchant-editable; icon + colour are
 * applied per position so the visual rhythm stays intact.
 */
interface Step {
  title?: string;
  body?: string;
}

interface HowPackagesWorkContent {
  title?: string;
  steps?: Step[];
}

// All three step icons share the brand teal (#1B7B91), sitting on a soft
// tint of the same colour so the badges read as one family.
const ICON_COLOR = '#1B7B91';
const ICON_BG = '#1B7B91' + '1A'; // ~10% opacity tint
const STYLES = [
  { icon: 'list' as const, tone: ICON_BG, fg: ICON_COLOR },
  { icon: 'box' as const, tone: ICON_BG, fg: ICON_COLOR },
  { icon: 'book' as const, tone: ICON_BG, fg: ICON_COLOR },
];

const DEFAULT_STEPS: Step[] = [
  {
    title: 'Choose the Perfect Plan',
    body: "Select a package tailored to your child's age and developmental stage",
  },
  {
    title: 'Receive Curated Play Essentials',
    body: 'Get eco-friendly, sensory-rich toys and books delivered to your door',
  },
  {
    title: 'Enjoy Learning & Discovery',
    body: 'Engage in screen-free, hands-on play designed for growth and exploration.',
  },
];

export default function HowPackagesWork({
  content,
}: {
  content?: HowPackagesWorkContent;
}) {
  const title = content?.title || 'How Our Packages Work';
  const steps =
    content?.steps && content.steps.length ? content.steps : DEFAULT_STEPS;

  return (
    <section className="mx-auto mt-24 max-w-page px-6">
      <div className="text-center">
        <h2 className="section-title">{title}</h2>
      </div>
      <div className="mt-12 grid gap-12 sm:grid-cols-3">
        {steps.map((s, i) => {
          const style = STYLES[i % STYLES.length];
          return (
            <div
              key={`${s.title}-${i}`}
              className="flex flex-col items-center text-center"
            >
              <span
                className="flex h-20 w-20 items-center justify-center rounded-full"
                style={{ backgroundColor: style.tone, color: style.fg }}
              >
                <StepIcon kind={style.icon} />
              </span>
              <h3 className="mt-6 text-lg font-bold text-ink-900">{s.title}</h3>
              <p className="mt-3 max-w-xs text-sm text-ink-500">{s.body}</p>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function StepIcon({ kind }: { kind: 'list' | 'box' | 'book' }) {
  if (kind === 'list') {
    return (
      <svg viewBox="0 0 24 24" fill="none" className="h-8 w-8">
        <rect x="6" y="3" width="12" height="18" rx="2" stroke="currentColor" strokeWidth="1.5" />
        <path d="M10 3v3h4V3" fill="currentColor" />
        <path d="M9 11h6M9 14h6M9 17h4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }
  if (kind === 'box') {
    return (
      <svg viewBox="0 0 24 24" fill="none" className="h-9 w-9">
        <path
          d="M3 16c0-1.1.9-2 2-2h14a2 2 0 0 1 2 2v3H3v-3Z"
          fill="currentColor"
        />
        <path
          d="M7 14V8c0-.6.4-1 1-1h8c.6 0 1 .4 1 1v6"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <path d="M11 5h2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" className="h-9 w-9">
      <path
        d="M4 6c0-1.1.9-2 2-2h12a2 2 0 0 1 2 2v13a1 1 0 0 1-1 1H6a2 2 0 0 1-2-2V6Z"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <path d="M8 9h8M8 12h6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="18" cy="6" r="2" fill="currentColor" />
    </svg>
  );
}
