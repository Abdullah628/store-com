'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * Two-handle price range slider. Pointer + keyboard accessible.
 *
 * Wiring:
 *   · Renders TWO hidden <input name="minPrice"> and <input
 *     name="maxPrice"> so the parent FilterForm (which submits via
 *     router.replace) picks them up automatically. No prop drilling
 *     of values back up.
 *   · Also paints the two visible PillInput-style number boxes so the
 *     visitor can type a precise value. The slider and the inputs
 *     stay in sync.
 *   · Apply button submits the surrounding form — FilterForm's
 *     onSubmit handler kicks in and soft-navigates to the new URL.
 *
 * We deliberately don't auto-submit on every drag tick — the visitor
 * needs to land on a final pair before we navigate. Auto-submit
 * would fire dozens of URL updates per drag.
 */
export default function PriceRangeSlider({
  min,
  max,
  initialMin,
  initialMax,
}: {
  min: number;
  max: number;
  initialMin?: number;
  initialMax?: number;
}) {
  // Clamp range so the slider never collapses to zero width if the
  // catalogue has only a single price point.
  const safeMin = Math.max(0, Math.floor(min));
  const safeMax = Math.max(safeMin + 1, Math.ceil(max));

  const [low, setLow] = useState(
    Math.max(safeMin, Math.min(safeMax, initialMin ?? safeMin)),
  );
  const [high, setHigh] = useState(
    Math.max(safeMin, Math.min(safeMax, initialMax ?? safeMax)),
  );

  // Keep state in lockstep if the parent re-renders with new bounds
  // (e.g. visitor switched between two stores via the same form).
  useEffect(() => {
    setLow(Math.max(safeMin, Math.min(safeMax, initialMin ?? safeMin)));
    setHigh(Math.max(safeMin, Math.min(safeMax, initialMax ?? safeMax)));
  }, [safeMin, safeMax, initialMin, initialMax]);

  const trackRef = useRef<HTMLDivElement | null>(null);

  function fromPointer(clientX: number): number {
    const el = trackRef.current;
    if (!el) return safeMin;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return Math.round(safeMin + ratio * (safeMax - safeMin));
  }

  function startDrag(handle: 'low' | 'high', startX: number) {
    function onMove(e: PointerEvent) {
      const v = fromPointer(e.clientX);
      if (handle === 'low') {
        setLow(Math.min(v, high));
      } else {
        setHigh(Math.max(v, low));
      }
    }
    function onUp() {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    }
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    // Fire one immediate update so a tap (no drag) snaps the handle.
    onMove(new PointerEvent('pointermove', { clientX: startX }));
  }

  // Keyboard adjust step — 1% of range, with a 1-unit floor.
  const step = Math.max(1, Math.round((safeMax - safeMin) / 100));

  function onKey(handle: 'low' | 'high', e: React.KeyboardEvent) {
    let delta = 0;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') delta = -step;
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') delta = step;
    else if (e.key === 'PageDown') delta = -step * 5;
    else if (e.key === 'PageUp') delta = step * 5;
    else if (e.key === 'Home') {
      if (handle === 'low') setLow(safeMin);
      else setHigh(low);
      return;
    } else if (e.key === 'End') {
      if (handle === 'high') setHigh(safeMax);
      else setLow(high);
      return;
    } else {
      return;
    }
    e.preventDefault();
    if (handle === 'low') {
      setLow((v) => Math.max(safeMin, Math.min(high, v + delta)));
    } else {
      setHigh((v) => Math.min(safeMax, Math.max(low, v + delta)));
    }
  }

  const lowPct = ((low - safeMin) / (safeMax - safeMin)) * 100;
  const highPct = ((high - safeMin) / (safeMax - safeMin)) * 100;

  return (
    <div>
      {/* Hidden inputs picked up by the surrounding FilterForm. We
          omit them when they match the bounds so the URL stays clean
          ("no min/max" === "default range"). */}
      {low > safeMin && (
        <input type="hidden" name="minPrice" value={String(low)} />
      )}
      {high < safeMax && (
        <input type="hidden" name="maxPrice" value={String(high)} />
      )}

      <div className="mt-3 select-none">
        <div
          ref={trackRef}
          className="relative h-1.5 rounded-full bg-ink-200"
          // Tapping anywhere on the track moves the nearest handle.
          onPointerDown={(e) => {
            const v = fromPointer(e.clientX);
            const distLow = Math.abs(v - low);
            const distHigh = Math.abs(v - high);
            startDrag(distLow <= distHigh ? 'low' : 'high', e.clientX);
          }}
        >
          <span
            className="absolute top-0 h-1.5 rounded-full bg-ink-900"
            style={{
              left: `${lowPct}%`,
              right: `${100 - highPct}%`,
            }}
          />
          <Handle
            label="Minimum price"
            pct={lowPct}
            value={low}
            min={safeMin}
            max={high}
            onPointerDown={(e) => {
              e.stopPropagation();
              startDrag('low', e.clientX);
            }}
            onKeyDown={(e) => onKey('low', e)}
          />
          <Handle
            label="Maximum price"
            pct={highPct}
            value={high}
            min={low}
            max={safeMax}
            onPointerDown={(e) => {
              e.stopPropagation();
              startDrag('high', e.clientX);
            }}
            onKeyDown={(e) => onKey('high', e)}
          />
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2">
        <NumberInput
          aria-label="Minimum price"
          value={low}
          min={safeMin}
          max={safeMax}
          // Free typing: only clamp to the absolute bounds while typing (so
          // you can type any digit), and reconcile against the other handle
          // on blur — clamping to `high` mid-keystroke made the box feel
          // broken (typing 500 with high=200 snapped it to 200).
          onChange={(v) => setLow(Math.max(safeMin, Math.min(safeMax, v)))}
          onCommit={() => setLow((v) => Math.min(v, high))}
        />
        <NumberInput
          aria-label="Maximum price"
          value={high}
          min={safeMin}
          max={safeMax}
          onChange={(v) => setHigh(Math.max(safeMin, Math.min(safeMax, v)))}
          onCommit={() => setHigh((v) => Math.max(v, low))}
        />
      </div>
    </div>
  );
}

function Handle({
  label,
  pct,
  value,
  min,
  max,
  onPointerDown,
  onKeyDown,
}: {
  label: string;
  pct: number;
  value: number;
  min: number;
  max: number;
  onPointerDown: (e: React.PointerEvent) => void;
  onKeyDown: (e: React.KeyboardEvent) => void;
}) {
  return (
    <button
      type="button"
      role="slider"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-ink-900 bg-white shadow-sm focus:outline-none focus:ring-2 focus:ring-ink-400"
      style={{ left: `${pct}%`, touchAction: 'none' }}
    />
  );
}

function NumberInput({
  value,
  min,
  max,
  onChange,
  onCommit,
  ...rest
}: {
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  onCommit?: () => void;
  'aria-label'?: string;
}) {
  return (
    <input
      type="number"
      value={value}
      min={min}
      max={max}
      onChange={(e) => {
        const raw = e.target.value;
        if (raw === '') return; // let the field be temporarily empty
        const n = Number(raw);
        if (Number.isFinite(n)) onChange(n);
      }}
      // Reconcile against the other handle when the visitor leaves the field
      // or presses Enter — not on every keystroke.
      onBlur={() => onCommit?.()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onCommit?.();
      }}
      className="h-8 w-full rounded border border-ink-200 bg-white px-2 text-[11px] focus:border-ink-400 focus:outline-none"
      {...rest}
    />
  );
}
