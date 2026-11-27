import { useState } from 'react';
import { Calendar, ChevronDown, RotateCcw } from 'lucide-react';
import clsx from 'clsx';
import { calendarDateToDMY } from '../utils/datetime.js';

/**
 * A date filter for ONE card, sitting beside its heading.
 *
 * The page filter still drives everything by default — `value` of null
 * means "follow the page", which is what every section starts on. Only
 * a section the operator explicitly pins keeps its own range, and it
 * says so in its label, so a card showing different dates from the rest
 * of the page can never be mistaken for the page's own numbers.
 */

const isoDay = (d) => d.toISOString().slice(0, 10);
const daysAgo = (n) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d;
};
const startOfMonth = (date = new Date()) => new Date(date.getFullYear(), date.getMonth(), 1);

const PRESETS = [
  { key: 'today', label: 'Today', range: () => ({ startDate: isoDay(new Date()), endDate: isoDay(new Date()) }) },
  { key: 'yesterday', label: 'Yesterday', range: () => ({ startDate: isoDay(daysAgo(1)), endDate: isoDay(daysAgo(1)) }) },
  { key: '7d', label: 'Last 7 days', range: () => ({ startDate: isoDay(daysAgo(6)), endDate: isoDay(new Date()) }) },
  { key: '30d', label: 'Last 30 days', range: () => ({ startDate: isoDay(daysAgo(29)), endDate: isoDay(new Date()) }) },
  { key: '90d', label: 'Last 90 days', range: () => ({ startDate: isoDay(daysAgo(89)), endDate: isoDay(new Date()) }) },
  { key: 'mtd', label: 'This month', range: () => ({ startDate: isoDay(startOfMonth()), endDate: isoDay(new Date()) }) },
  {
    key: 'lastMonth',
    label: 'Last month',
    range: () => {
      const now = new Date();
      return {
        startDate: isoDay(new Date(now.getFullYear(), now.getMonth() - 1, 1)),
        endDate: isoDay(new Date(now.getFullYear(), now.getMonth(), 0)),
      };
    },
  },
];

function labelFor(value) {
  if (!value) return 'Page range';
  const hit = PRESETS.find((p) => {
    const r = p.range();
    return r.startDate === value.startDate && r.endDate === value.endDate;
  });
  if (hit) return hit.label;
  return `${value.startDate ? calendarDateToDMY(value.startDate) : '…'} → ${
    value.endDate ? calendarDateToDMY(value.endDate) : '…'
  }`;
}

export default function SectionDateFilter({ value, onChange, className }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({ startDate: value?.startDate || '', endDate: value?.endDate || '' });
  const pinned = !!value;
  const label = labelFor(value);

  const pick = (range) => {
    onChange(range);
    setOpen(false);
  };

  return (
    <div className={clsx('relative', className)}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        title={pinned ? `This section only · ${label}` : 'Following the page date filter'}
        className={clsx(
          'inline-flex h-7 items-center gap-1.5 rounded-lg border px-2 text-[11px] font-semibold transition',
          pinned
            ? 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300'
            : 'border-slate-200 bg-white/70 text-slate-500 hover:bg-white dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-400 dark:hover:bg-slate-900',
        )}
      >
        <Calendar size={12} />
        <span>{label}</span>
        <ChevronDown size={12} className="opacity-60" />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-9 z-40 w-64 origin-top-right animate-fade-in rounded-2xl border border-slate-200 bg-white/95 p-3 shadow-2xl backdrop-blur-2xl dark:border-slate-700 dark:bg-slate-900/95">
            <button
              type="button"
              onClick={() => pick(null)}
              className={clsx(
                'mb-1 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition',
                !pinned
                  ? 'bg-gradient-to-r from-emerald-500/10 to-teal-500/10 text-emerald-700 dark:from-emerald-500/20 dark:to-teal-500/20 dark:text-emerald-300'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/60',
              )}
            >
              <RotateCcw size={13} />
              Follow page range
            </button>
            <div className="space-y-1 border-t border-slate-200/70 pt-2 dark:border-slate-800/70">
              {PRESETS.map((p) => {
                const r = p.range();
                const active = pinned && r.startDate === value.startDate && r.endDate === value.endDate;
                return (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => pick(r)}
                    className={clsx(
                      'w-full rounded-lg px-3 py-1.5 text-left text-sm transition',
                      active
                        ? 'bg-gradient-to-r from-emerald-500/10 to-teal-500/10 text-emerald-700 dark:from-emerald-500/20 dark:to-teal-500/20 dark:text-emerald-300'
                        : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/60',
                    )}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
            <div className="mt-2 border-t border-slate-200/70 pt-2 dark:border-slate-800/70">
              <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-widest text-slate-500">
                Custom range
              </div>
              <div className="grid grid-cols-2 gap-2">
                {['startDate', 'endDate'].map((field) => (
                  <input
                    key={field}
                    type="date"
                    value={draft[field]}
                    onChange={(e) => setDraft((d) => ({ ...d, [field]: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 bg-white/80 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  />
                ))}
              </div>
              <button
                type="button"
                onClick={() => pick({ startDate: draft.startDate, endDate: draft.endDate })}
                disabled={!draft.startDate || !draft.endDate}
                className="mt-2 w-full rounded-lg bg-gradient-to-r from-emerald-500 to-teal-600 px-3 py-1.5 text-[11px] font-semibold text-white shadow-sm transition hover:from-emerald-600 hover:to-teal-700 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Apply to this section
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
