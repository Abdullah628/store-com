import { useEffect, useMemo, useRef, useState } from 'react';
import { X, Plus, Search } from 'lucide-react';
import { useToast } from './Toast.jsx';

/**
 * Chip-style multi-select with search and inline create.
 * - options: [{ id, name }]
 * - value:   array of { id, name } currently selected
 * - onChange(nextValue)
 * - onCreate(name) -> Promise<{ id, name }> — called when user creates a new entry
 */
export default function MultiSelect({
  options,
  value,
  onChange,
  onCreate,
  placeholder = 'Search…',
  emptyLabel = 'No matches',
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const wrapRef = useRef(null);
  const toast = useToast();

  useEffect(() => {
    const onClickOutside = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  const selectedIds = useMemo(() => new Set(value.map((v) => v.id)), [value]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options.filter((o) => !selectedIds.has(o.id));
    return options.filter(
      (o) =>
        !selectedIds.has(o.id) && o.name.toLowerCase().includes(q),
    );
  }, [options, query, selectedIds]);

  const exactMatch = useMemo(() => {
    const q = query.trim().toLowerCase();
    return options.some((o) => o.name.toLowerCase() === q);
  }, [options, query]);

  const add = (item) => {
    onChange([...value, item]);
    setQuery('');
  };
  const remove = (id) => onChange(value.filter((v) => v.id !== id));

  const handleCreate = async () => {
    const name = query.trim();
    if (!name || !onCreate) return;
    setCreating(true);
    try {
      const created = await onCreate(name);
      add(created);
    } catch (e) {
      toast.error(e.response?.data?.error || e.message, {
        title: 'Could not create',
      });
    } finally {
      setCreating(false);
    }
  };

  return (
    <div ref={wrapRef} className="relative">
      <div
        onClick={() => setOpen(true)}
        className="flex min-h-[38px] flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm focus-within:border-emerald-500 focus-within:ring-2 focus-within:ring-emerald-500/30 dark:border-slate-700 dark:bg-slate-900"
      >
        {value.map((v) => (
          <span
            key={v.id}
            className="inline-flex items-center gap-1 rounded-md bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-emerald-500/20 dark:text-emerald-300"
          >
            {v.name}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                remove(v.id);
              }}
              className="rounded hover:bg-emerald-500/20"
            >
              <X size={11} />
            </button>
          </span>
        ))}
        <input
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          placeholder={value.length ? '' : placeholder}
          className="flex-1 min-w-[80px] bg-transparent text-sm outline-none placeholder:text-slate-400 dark:text-slate-200"
        />
      </div>

      {open && (
        <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-64 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-900">
          {filtered.length === 0 && !query && (
            <div className="px-3 py-2 text-xs text-slate-500">{emptyLabel}</div>
          )}
          {filtered.map((o) => (
            <button
              key={o.id}
              type="button"
              onClick={() => add(o)}
              className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <span className="text-slate-700 dark:text-slate-200">{o.name}</span>
              <Plus size={12} className="text-slate-400" />
            </button>
          ))}
          {query.trim() && !exactMatch && onCreate && (
            <button
              type="button"
              onClick={handleCreate}
              disabled={creating}
              className="flex w-full items-center gap-1.5 border-t border-slate-200 bg-slate-50 px-3 py-2 text-left text-sm font-medium text-emerald-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800/60 dark:text-emerald-300"
            >
              <Plus size={12} />
              {creating ? 'Creating…' : `Create "${query.trim()}"`}
            </button>
          )}
          {/* Discoverability: without this, the create affordance only
              exists once the operator has already typed a non-matching
              name — nothing hints that's possible beforehand. Shown
              whenever the dropdown is open, nothing's typed yet, and
              onCreate is actually wired up. */}
          {!query.trim() && onCreate && (
            <div className="border-t border-slate-100 px-3 py-2 text-[11px] text-slate-400 dark:border-slate-800 dark:text-slate-500">
              Can't find it? Type a new name to create one.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
