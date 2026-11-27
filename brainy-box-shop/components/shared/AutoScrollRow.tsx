import type { ReactNode } from 'react';

const EDGE_FADE = 'linear-gradient(to right, transparent, #000 8%, #000 92%, transparent)';

/**
 * An endless, edge-faded row that drifts sideways (bb-marquee in
 * globals.css) and pauses on hover, tap or keyboard focus. With reduced
 * motion it is a plain horizontally scrollable row.
 *
 * The list is repeated until one loop holds `minPerLoop` items (so a loop
 * is wider than the widest page and no gap shows), then doubled so the
 * -50% slide wraps seamlessly. `decorativeCopies` hides the repeats from
 * screen readers — only for non-interactive items: repeats of cards with
 * buttons must stay clickable, since they look identical on screen.
 */
export default function AutoScrollRow<T>({
  items,
  renderItem,
  itemClassName = '',
  minPerLoop = 8,
  secondsPerItem = 7,
  decorativeCopies = false,
  className = '',
}: {
  items: T[];
  renderItem: (item: T) => ReactNode;
  itemClassName?: string;
  minPerLoop?: number;
  secondsPerItem?: number;
  decorativeCopies?: boolean;
  className?: string;
}) {
  if (items.length === 0) return null;

  const loop: T[] = [];
  while (loop.length < Math.max(minPerLoop, items.length)) loop.push(...items);
  const track = [...loop, ...loop];

  return (
    <div
      className={`overflow-hidden motion-reduce:overflow-x-auto ${className}`}
      style={{ WebkitMaskImage: EDGE_FADE, maskImage: EDGE_FADE }}
    >
      <ul
        className="bb-marquee flex w-max items-stretch gap-4"
        style={{ animationDuration: `${loop.length * secondsPerItem}s` }}
      >
        {track.map((item, i) => (
          // grid: the item stretches to the slot's width and the row's height.
          <li
            key={i}
            className={`grid ${itemClassName}`}
            aria-hidden={(decorativeCopies && i >= items.length) || undefined}
          >
            {renderItem(item)}
          </li>
        ))}
      </ul>
    </div>
  );
}
