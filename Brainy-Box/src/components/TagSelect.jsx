import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Plus, Search, X } from 'lucide-react';
import clsx from 'clsx';

// Searchable string-array multi-select. Used for audience filters where the
// stored value is a plain `string[]` rather than `{id,name}[]`.
//
// Props:
//   value: string[]
//   onChange: (string[]) => void
//   options: (string | { value, label, description? })[]
//   placeholder?: string
//   creatable?: boolean         — allow typing a new value not in options
//   emptyText?: string
//   accent?: 'emerald' | 'rose' — chip color (used for include vs exclude)
export default function TagSelect({
  value = [],
  onChange,
  options = [],
  placeholder = 'Search…',
  creatable = false,
  emptyText = 'No matches',
  accent = 'emerald',
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapRef = useRef(null);
  const inputRef = useRef(null);

  const normalised = useMemo(
    () =>
      (options || []).map((o) =>
        typeof o === 'string'
          ? { value: o, label: o }
          : { value: o.value, label: o.label || o.value, description: o.description },
      ),
    [options],
  );

  // Build a label map for showing selected chips (selected values that aren't
  // in `options` — e.g. user-created custom tags — fall back to themselves).
  const labelOf = useMemo(() => {
    const map = new Map();
    for (const o of normalised) map.set(o.value, o.label);
    return (v) => map.get(v) || v;
  }, [normalised]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return normalised;
    return normalised.filter(
      (o) =>
        o.label.toLowerCase().includes(q) || o.value.toLowerCase().includes(q),
    );
  }, [normalised, query]);

  const normaliseCustom = (raw) =>
    raw.trim().toLowerCase().replace(/\s+/g, '_');

  const exactMatch =
    !!query.trim() &&
    normalised.some(
      (o) =>
        o.value.toLowerCase() === query.trim().toLowerCase() ||
        o.value === normaliseCustom(query),
    );

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => {
      if (!wrapRef.current?.contains(e.target)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const toggle = (v) => {
    if (value.includes(v)) onChange(value.filter((x) => x !== v));
    else onChange([...value, v]);
  };

  const removeValue = (v) => onChange(value.filter((x) => x !== v));

  const addCustom = () => {
    const v = normaliseCustom(query);
    if (!v) return;
    if (!value.includes(v)) onChange([...value, v]);
    setQuery('');
    inputRef.current?.focus();
  };

  const onKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (creatable && query.trim() && !exactMatch) {
        addCustom();
      } else if (filtered.length === 1) {
        toggle(filtered[0].value);
        setQuery('');
      }
    } else if (e.key === 'Backspace' && !query && value.length > 0) {
      onChange(value.slice(0, -1));
    } else if (e.key === 'Escape') {
      setOpen(false);
      setQuery('');
    }
  };

  const chipStyle =
    accent === 'rose'
      ? 'bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
      : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300';

  return (
    <div ref={wrapRef} className="relative">
      {/* Field with selected chips + search input */}
      <div
        onClick={() => {
          setOpen(true);
          inputRef.current?.focus();
        }}
        className={clsx(
          'flex min-h-[40px] w-full cursor-text flex-wrap items-center gap-1 rounded-lg border bg-white px-2 py-1.5 text-sm dark:bg-slate-800',
          open
            ? 'border-emerald-400 ring-2 ring-emerald-400/30 dark:border-emerald-500'
            : 'border-slate-200 dark:border-slate-700',
        )}
      >
        {value.map((v) => (
          <span
            key={v}
            className={clsx(
              'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium',
              chipStyle,
            )}
          >
            {labelOf(v)}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                removeValue(v);
              }}
              className="hover:opacity-70"
            >
              <X size={11} />
            </button>
          </span>
        ))}
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          placeholder={value.length === 0 ? placeholder : ''}
          className="flex-1 min-w-[80px] bg-transparent text-sm text-slate-700 outline-none placeholder:text-slate-400 dark:text-slate-100"
        />
        <ChevronDown
          size={14}
          className={clsx(
            'shrink-0 text-slate-400 transition',
            open && 'rotate-180',
          )}
        />
      </div>

      {/* Dropdown */}
      {open && (
        <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-64 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-2xl dark:border-slate-700 dark:bg-slate-800">
          {query.trim() && (
            <div className="flex items-center gap-1.5 border-b border-slate-100 px-2 py-1.5 text-[11px] text-slate-500 dark:border-slate-700">
              <Search size={11} />
              <span>Filter: "{query}"</span>
            </div>
          )}
          {filtered.length === 0 && !creatable && (
            <div className="px-3 py-4 text-center text-xs text-slate-500">
              {emptyText}
            </div>
          )}
          {filtered.map((o) => {
            const active = value.includes(o.value);
            return (
              <button
                key={o.value}
                type="button"
                onClick={() => toggle(o.value)}
                className={clsx(
                  'flex w-full items-start justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition',
                  active
                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'hover:bg-slate-100 dark:hover:bg-slate-700/60',
                )}
              >
                <div className="min-w-0">
                  <div className="truncate font-medium text-slate-800 dark:text-slate-100">
                    {o.label}
                  </div>
                  {o.description && (
                    <div className="truncate text-[10px] text-slate-500">
                      {o.description}
                    </div>
                  )}
                </div>
                {active && <Check size={13} className="shrink-0 text-emerald-500" />}
              </button>
            );
          })}
          {creatable && query.trim() && !exactMatch && (
            <button
              type="button"
              onClick={addCustom}
              className="flex w-full items-center gap-1.5 rounded-lg border-t border-slate-100 px-2.5 py-2 text-left text-xs font-medium text-emerald-600 hover:bg-emerald-50 dark:border-slate-700 dark:hover:bg-emerald-950/30"
            >
              <Plus size={12} /> Create "{normaliseCustom(query)}"
            </button>
          )}
        </div>
      )}
    </div>
  );
}
