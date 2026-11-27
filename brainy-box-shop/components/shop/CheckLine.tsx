'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * A single filter checkbox row (availability bucket, category, attribute
 * value).
 *
 * OPTIMISTIC + CONTROLLED. The authoritative state is `checked` (derived
 * from the URL by the parent, server-rendered). But a filter change is a
 * soft navigation that re-fetches on the server — during that round trip the
 * `checked` prop hasn't updated yet, so a plain controlled checkbox would
 * appear frozen at its old state (the "filter feels stuck / does nothing
 * until reload" symptom). To fix that we keep a local optimistic copy that
 * flips INSTANTLY on click, then reconciles to the real `checked` value once
 * the navigation lands.
 *
 * The actual URL mutation is still driven by the surrounding <FilterForm>'s
 * bubbled onChange (which toggles against the live URL). We call the parent's
 * handler by letting the native change event bubble — our local onChange only
 * updates the optimistic view.
 */
export default function CheckLine({
  name,
  value,
  label,
  count,
  checked,
}: {
  name: string;
  value: string;
  label: string;
  count?: number;
  checked?: boolean;
}) {
  const [optimistic, setOptimistic] = useState(!!checked);
  // Track the last authoritative value so we only re-sync when the SERVER
  // value actually changes (nav landed), not on every render.
  const lastChecked = useRef(!!checked);
  useEffect(() => {
    if (lastChecked.current !== !!checked) {
      lastChecked.current = !!checked;
      setOptimistic(!!checked);
    }
  }, [checked]);

  return (
    <label className="flex cursor-pointer items-center gap-2 text-ink-700 hover:text-ink-900">
      <input
        type="checkbox"
        name={name}
        value={value}
        checked={optimistic}
        // Flip the optimistic view immediately; the event still bubbles to
        // FilterForm.onChange which performs the real navigation.
        onChange={(e) => setOptimistic(e.target.checked)}
        className="h-4 w-4 shrink-0 rounded border-ink-300 text-ink-900 focus:ring-ink-400"
      />
      <span className="flex-1 text-xs">{label}</span>
      {count != null && <span className="text-[11px] text-ink-500">{count}</span>}
    </label>
  );
}
