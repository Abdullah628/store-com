import { ReactNode } from 'react';
import SmartImage from '@/components/shared/SmartImage';

/**
 * Three-step row used twice on the gifting page: "How to Find the
 * Perfect Gift" and "Gifting Made Simple". Same shape, different
 * icons and copy — driven by the `steps` prop.
 *
 * Each step: large circular pastel icon tile (94px) with a small
 * outlined glyph in the middle, bold step title beneath, and a
 * 2-line body underneath.
 */
export interface Step {
  title: string;
  body: string;
  iconBg: string; // hex/rgb pastel for the tile background
  icon: ReactNode;
}

/**
 * Merchant-editable section content. `title`/`subtitle` override the
 * defaults passed in by the page; `steps` is the repeater — each item
 * supplies its own title/body and an optional uploaded icon image.
 */
interface StepsRowContent {
  title?: string;
  subtitle?: string;
  steps?: { title?: string; body?: string; iconUrl?: string }[];
}

export default function StepsRow({
  title,
  subtitle,
  steps,
  content,
}: {
  title: string;
  subtitle: string;
  steps: Step[];
  content?: StepsRowContent;
}) {
  const heading = content?.title || title;
  const lead = content?.subtitle || subtitle;
  const items = content?.steps?.length
    ? content.steps.map((s, i) => {
        const base = steps[i] ?? steps[steps.length - 1];
        return {
          title: s.title || base?.title || '',
          body: s.body || base?.body || '',
          iconBg: base?.iconBg ?? '#F4ECDA',
          iconUrl: s.iconUrl,
          icon: base?.icon,
        };
      })
    : steps.map((s) => ({
        title: s.title,
        body: s.body,
        iconBg: s.iconBg,
        iconUrl: undefined as string | undefined,
        icon: s.icon,
      }));

  return (
    <section className="mx-auto mt-20 max-w-page px-6">
      <div className="text-center">
        <h2 className="text-2xl font-bold text-ink-900 sm:text-3xl">{heading}</h2>
        <p className="mx-auto mt-3 max-w-md text-sm text-ink-600">{lead}</p>
      </div>

      <div className="mt-10 grid gap-10 sm:grid-cols-3">
        {items.map((s) => (
          <div key={s.title} className="flex flex-col items-center text-center">
            <span
              className="relative flex h-[88px] w-[88px] items-center justify-center overflow-hidden rounded-full"
              style={{ background: s.iconBg }}
            >
              {s.iconUrl ? (
                <SmartImage src={s.iconUrl} alt={s.title} sizes="88px" />
              ) : (
                <span className="text-ink-900">{s.icon}</span>
              )}
            </span>
            <h3 className="mt-5 text-base font-semibold text-ink-900">
              {s.title}
            </h3>
            <p className="mt-2 max-w-xs text-sm leading-relaxed text-ink-600">
              {s.body}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}
