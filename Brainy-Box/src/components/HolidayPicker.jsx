import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, Check, Search, X, ArrowDown } from 'lucide-react';
import clsx from 'clsx';
import { fetchHolidays, fetchHolidayCountries } from '../api/client.js';
import { calendarDateToDMY } from '../utils/datetime.js';

// "YYYY-MM-DD" -> "dd/mm" (month/day only, for the recurring-fire chips —
// these dates repeat every year so the year isn't meaningful there).
function toDM(isoDay) {
  const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(String(isoDay || ''));
  return m ? `${m[2]}/${m[1]}` : isoDay;
}

const CURRENT_YEAR = new Date().getUTCFullYear();
const DEFAULT_COUNTRY = 'BD';

// Multi-select picker that lets the merchant pick holidays from Nager.Date
// or add custom YYYY-MM-DD dates. `value` is an array of { date, name } and
// `onChange` is called with the new array.
export default function HolidayPicker({ value, onChange }) {
  const [country, setCountry] = useState(DEFAULT_COUNTRY);
  const [year, setYear] = useState(CURRENT_YEAR);
  const [countries, setCountries] = useState([]);
  const [holidays, setHolidays] = useState([]);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [customDate, setCustomDate] = useState('');
  const [customName, setCustomName] = useState('');

  const selected = Array.isArray(value) ? value : [];
  const selectedSet = useMemo(
    () => new Set(selected.map((d) => `${d.date}`)),
    [selected],
  );

  useEffect(() => {
    fetchHolidayCountries()
      .then((r) => setCountries(r.items || []))
      .catch(() => setCountries([]));
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchHolidays({ country, year })
      .then((r) => {
        if (!cancelled) setHolidays(r.items || []);
      })
      .catch(() => {
        if (!cancelled) setHolidays([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [country, year]);

  const filtered = useMemo(() => {
    if (!query.trim()) return holidays;
    const re = new RegExp(
      query.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
      'i',
    );
    return holidays.filter((h) => re.test(h.name) || re.test(h.englishName));
  }, [holidays, query]);

  // Find the next holiday from today within the visible list. We
  // compare YYYY-MM-DD strings against today's calendar date so the
  // "next" anchor doesn't shift around with timezone math. When every
  // visible holiday is already past we fall back to the earliest one
  // (the list is sorted ascending by the backend) so the picker still
  // surfaces a useful starting point.
  const nextDate = useMemo(() => {
    if (filtered.length === 0) return null;
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const upcoming = filtered.find((h) => h.date >= todayStr);
    return (upcoming || filtered[0])?.date || null;
  }, [filtered]);

  // Scroll the next-up row into view whenever the visible list (or
  // the next anchor) changes — covers the initial load, year/country
  // switches, and search refinements. Block: 'center' so the row
  // sits in the middle of the scrollable area, not flush at the top
  // where it can be mistaken for "first item" rather than "next up".
  const listRef = useRef(null);
  const nextRowRef = useRef(null);
  useEffect(() => {
    if (!nextDate) return;
    const node = nextRowRef.current;
    if (!node) return;
    // requestAnimationFrame so the scroll runs AFTER the row has its
    // measured layout. Without this the scroll-to-center math reads
    // 0-height on the first paint and lands the row at the top.
    const id = window.requestAnimationFrame(() => {
      node.scrollIntoView({ block: 'center', behavior: 'auto' });
    });
    return () => window.cancelAnimationFrame(id);
  }, [nextDate]);

  const toggle = (h) => {
    const exists = selected.find((d) => d.date === h.date);
    if (exists) {
      onChange(selected.filter((d) => d.date !== h.date));
    } else {
      onChange([...selected, { date: h.date, name: h.name }]);
    }
  };

  const removeSelected = (date) => {
    onChange(selected.filter((d) => d.date !== date));
  };

  const addCustom = () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(customDate)) return;
    if (selectedSet.has(customDate)) return;
    onChange([
      ...selected,
      { date: customDate, name: customName.trim() || 'Custom event' },
    ]);
    setCustomDate('');
    setCustomName('');
  };

  return (
    <div className="space-y-3">
      {/* Country / year picker */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
          <CalendarDays size={14} /> Holidays
        </div>
        <select
          value={country}
          onChange={(e) => setCountry(e.target.value)}
          className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900"
        >
          {countries.length === 0 ? (
            <option value={country}>{country}</option>
          ) : (
            countries.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name} ({c.code})
              </option>
            ))
          )}
        </select>
        <select
          value={year}
          onChange={(e) => setYear(Number(e.target.value))}
          className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900"
        >
          {[CURRENT_YEAR - 1, CURRENT_YEAR, CURRENT_YEAR + 1].map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
        <div className="relative ml-auto">
          <Search size={12} className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search holidays…"
            className="h-8 w-44 rounded-lg border border-slate-200 bg-white pl-7 pr-2 text-xs dark:border-slate-700 dark:bg-slate-900"
          />
        </div>
      </div>

      {/* Holiday list */}
      <div
        ref={listRef}
        className="max-h-56 overflow-y-auto rounded-xl border border-slate-200 bg-white/60 p-1 dark:border-slate-800 dark:bg-slate-900/50"
      >
        {loading ? (
          <div className="px-3 py-4 text-center text-xs text-slate-500">Loading…</div>
        ) : filtered.length === 0 ? (
          <div className="px-3 py-4 text-center text-xs text-slate-500">
            No holidays found. Use the "Add custom date" box below.
          </div>
        ) : (
          filtered.map((h) => {
            const active = selectedSet.has(h.date);
            const isNext = h.date === nextDate;
            return (
              <button
                key={h.date + h.name}
                ref={isNext ? nextRowRef : null}
                onClick={() => toggle(h)}
                className={clsx(
                  'flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition',
                  active
                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'hover:bg-slate-100 dark:hover:bg-slate-800/60',
                  isNext &&
                    'ring-1 ring-amber-400/60 dark:ring-amber-400/40',
                )}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 truncate font-medium text-slate-800 dark:text-slate-100">
                    {h.name}
                    {isNext && (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-1.5 py-0 text-[9px] font-bold uppercase tracking-wide text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
                        <ArrowDown size={8} /> Next
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {calendarDateToDMY(h.date)} · {h.englishName}
                  </div>
                </div>
                {active && <Check size={14} />}
              </button>
            );
          })
        )}
      </div>

      {/* Custom date input */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1.5">
          <input
            type="date"
            value={customDate}
            onChange={(e) => setCustomDate(e.target.value)}
            className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900"
          />
          {customDate ? (
            <span className="text-[10px] text-slate-400">{calendarDateToDMY(customDate)}</span>
          ) : null}
        </div>
        <input
          type="text"
          placeholder="Label (e.g. Anniversary sale)"
          value={customName}
          onChange={(e) => setCustomName(e.target.value)}
          className="h-8 flex-1 rounded-lg border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900"
        />
        <button
          type="button"
          onClick={addCustom}
          disabled={!/^\d{4}-\d{2}-\d{2}$/.test(customDate)}
          className="h-8 rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 px-3 text-xs font-semibold text-white shadow disabled:opacity-40"
        >
          Add custom
        </button>
      </div>

      {/* Selected chips */}
      {selected.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {selected
            .slice()
            .sort((a, b) => a.date.localeCompare(b.date))
            .map((d) => (
              <span
                key={d.date}
                className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
              >
                {d.name}
                <span className="font-mono text-[10px] opacity-70">{toDM(d.date)}</span>
                <button onClick={() => removeSelected(d.date)} className="hover:text-rose-500">
                  <X size={11} />
                </button>
              </span>
            ))}
        </div>
      )}
      <p className="text-[11px] text-slate-500">
        Selected dates fire every year on the same month/day. The year you
        pick above is just for browsing — fires are recurring.
      </p>
    </div>
  );
}
