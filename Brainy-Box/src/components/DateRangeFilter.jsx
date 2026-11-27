import { useState } from 'react';
import { Calendar, ChevronDown } from 'lucide-react';
import clsx from 'clsx';
import { calendarDateToDMY } from '../utils/datetime.js';

function isoDay(d) {
  return d.toISOString().slice(0, 10);
}
function daysAgo(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d;
}
function daysAhead(n) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d;
}
function startOfMonth(date = new Date()) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}
function endOfMonth(date = new Date()) {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0);
}

// Default preset set — looks backward (last 7 days, last 30 days,
// this month, last month). Used by every "report" filter where the
// operator wants to inspect what already happened.
const PAST_PRESETS = [
  {
    key: 'today',
    label: 'Today',
    range: () => ({ startDate: isoDay(new Date()), endDate: isoDay(new Date()) }),
  },
  {
    key: 'yesterday',
    label: 'Yesterday',
    range: () => ({ startDate: isoDay(daysAgo(1)), endDate: isoDay(daysAgo(1)) }),
  },
  {
    key: '7d',
    label: 'Last 7 days',
    range: () => ({ startDate: isoDay(daysAgo(6)), endDate: isoDay(new Date()) }),
  },
  {
    key: '30d',
    label: 'Last 30 days',
    range: () => ({ startDate: isoDay(daysAgo(29)), endDate: isoDay(new Date()) }),
  },
  {
    key: 'mtd',
    label: 'This month',
    range: () => ({ startDate: isoDay(startOfMonth()), endDate: isoDay(new Date()) }),
  },
  {
    key: 'lastMonth',
    label: 'Last month',
    range: () => {
      const now = new Date();
      const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const end = new Date(now.getFullYear(), now.getMonth(), 0);
      return { startDate: isoDay(start), endDate: isoDay(end) };
    },
  },
  { key: 'all', label: 'All time', range: () => ({ startDate: '', endDate: '' }) },
];

// Forward-looking preset set — for filters where the operator cares
// about what's COMING (e.g. baby birthdays in the next N days). Same
// shape as PAST_PRESETS so the matcher / picker code stays identical.
const UPCOMING_PRESETS = [
  {
    key: 'today',
    label: 'Today',
    range: () => ({ startDate: isoDay(new Date()), endDate: isoDay(new Date()) }),
  },
  {
    key: 'next7d',
    label: 'Next 7 days',
    range: () => ({ startDate: isoDay(new Date()), endDate: isoDay(daysAhead(6)) }),
  },
  {
    key: 'next30d',
    label: 'Next 30 days',
    range: () => ({ startDate: isoDay(new Date()), endDate: isoDay(daysAhead(29)) }),
  },
  {
    key: 'next90d',
    label: 'Next 90 days',
    range: () => ({ startDate: isoDay(new Date()), endDate: isoDay(daysAhead(89)) }),
  },
  {
    key: 'mtd-rest',
    label: 'Rest of this month',
    range: () => ({
      startDate: isoDay(new Date()),
      endDate: isoDay(endOfMonth()),
    }),
  },
  {
    key: 'nextMonth',
    label: 'Next month',
    range: () => {
      const now = new Date();
      const start = new Date(now.getFullYear(), now.getMonth() + 1, 1);
      const end = new Date(now.getFullYear(), now.getMonth() + 2, 0);
      return { startDate: isoDay(start), endDate: isoDay(end) };
    },
  },
  { key: 'all', label: 'All time', range: () => ({ startDate: '', endDate: '' }) },
];

const PRESET_SETS = {
  past: PAST_PRESETS,
  upcoming: UPCOMING_PRESETS,
};

// Match the supplied range against the known presets. Returns the
// preset key when one of them produces the exact same start/end, or
// 'custom' / 'all' as fallback. Keeps the filter fully controlled by
// the parent — the highlighted chip and the visible label always
// follow `value`, never internal state that can drift.
//
// Match priority matters: on certain days multiple presets produce
// identical ranges (e.g. Jun 7 → "This month" and "Last 7 days" are
// both 2026-06-01..2026-06-07; the 1st of any month also matches Today
// + Last 7 + Last 30 + This month simultaneously). We prefer the
// month-level preset because that's what pages set as their default,
// and "This month" reads more naturally than the accidentally-equal
// rolling window.
const MATCH_PRIORITY = {
  past: ['mtd', 'lastMonth', '30d', '7d', 'yesterday', 'today'],
  upcoming: ['mtd-rest', 'nextMonth', 'next90d', 'next30d', 'next7d', 'today'],
};

function matchPreset(value, presets, priority) {
  if (!value?.startDate && !value?.endDate) return 'all';
  for (const key of priority) {
    const p = presets.find((x) => x.key === key);
    if (!p) continue;
    const r = p.range();
    if (r.startDate === value.startDate && r.endDate === value.endDate) {
      return p.key;
    }
  }
  return 'custom';
}

/**
 * @param {object} props
 * @param {{ startDate: string, endDate: string }} props.value
 * @param {(range: { startDate: string, endDate: string }) => void} props.onChange
 * @param {'past' | 'upcoming'} [props.mode='past']
 *   Which preset set to render. `past` (default) gives the standard
 *   "Last 7 days / Last 30 days / This month" report-style options.
 *   `upcoming` flips the rolling windows forward and adds "Rest of
 *   this month / Next month" — useful for any filter where the
 *   operator cares about what's coming next (e.g. upcoming birthdays).
 */
export default function DateRangeFilter({ value, onChange, mode = 'past' }) {
  const PRESETS = PRESET_SETS[mode] || PAST_PRESETS;
  const priority = MATCH_PRIORITY[mode] || MATCH_PRIORITY.past;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({
    startDate: value.startDate || '',
    endDate: value.endDate || '',
  });
  const activeKey = matchPreset(value, PRESETS, priority);

  const apply = (preset) => {
    onChange(preset.range());
    setOpen(false);
  };

  const applyCustom = () => {
    onChange({ startDate: draft.startDate, endDate: draft.endDate });
    setOpen(false);
  };

  const label =
    activeKey === 'custom'
      ? `${value.startDate ? calendarDateToDMY(value.startDate) : '…'} → ${value.endDate ? calendarDateToDMY(value.endDate) : '…'}`
      : PRESETS.find((p) => p.key === activeKey)?.label || 'All time';

  return (
    <div className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        title={label}
        className="inline-flex h-9 shrink-0 items-center gap-2 rounded-xl border border-slate-200 bg-white/70 px-2 text-sm text-slate-700 backdrop-blur transition hover:bg-white lg:px-3 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200 dark:hover:bg-slate-900"
      >
        <Calendar size={14} />
        <span className="hidden lg:inline">{label}</span>
        <ChevronDown size={14} className="hidden text-slate-400 lg:inline" />
      </button>

      {open && (
        <>
          <div
            className="fixed inset-0 z-30"
            onClick={() => setOpen(false)}
          />
          <div className="absolute right-0 top-11 z-40 w-72 origin-top-right animate-fade-in rounded-2xl border border-slate-200 bg-white/95 p-3 shadow-2xl backdrop-blur-2xl dark:border-slate-700 dark:bg-slate-900/95">
            <div className="space-y-1">
              {PRESETS.map((p) => (
                <button
                  key={p.key}
                  onClick={() => apply(p)}
                  className={clsx(
                    'w-full rounded-lg px-3 py-2 text-left text-sm transition',
                    activeKey === p.key
                      ? 'bg-gradient-to-r from-emerald-500/10 to-teal-500/10 text-emerald-700 dark:from-emerald-500/20 dark:to-teal-500/20 dark:text-emerald-300'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/60',
                  )}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <div className="mt-3 border-t border-slate-200/70 pt-3 dark:border-slate-800/70">
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-widest text-slate-500">
                Custom range
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="block text-xs">
                  <div className="mb-1 text-slate-500">Start</div>
                  <input
                    type="date"
                    value={draft.startDate}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, startDate: e.target.value }))
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white/80 px-2 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  />
                  {draft.startDate ? (
                    <div className="mt-1 text-[10px] text-slate-400">
                      {calendarDateToDMY(draft.startDate)}
                    </div>
                  ) : null}
                </label>
                <label className="block text-xs">
                  <div className="mb-1 text-slate-500">End</div>
                  <input
                    type="date"
                    value={draft.endDate}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, endDate: e.target.value }))
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white/80 px-2 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  />
                  {draft.endDate ? (
                    <div className="mt-1 text-[10px] text-slate-400">
                      {calendarDateToDMY(draft.endDate)}
                    </div>
                  ) : null}
                </label>
              </div>
              <button
                onClick={applyCustom}
                disabled={!draft.startDate && !draft.endDate}
                className="mt-2 w-full rounded-lg bg-gradient-to-r from-emerald-500 to-teal-600 px-3 py-2 text-xs font-semibold text-white shadow-sm transition hover:from-emerald-600 hover:to-teal-700 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Apply custom range
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
