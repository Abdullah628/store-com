import { useMemo, useState } from 'react';
import { AlertTriangle, Search, ChevronRight } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { resolveAssetUrl } from '../api/client.js';

export default function LowStockTable({ items }) {
  const [query, setQuery] = useState('');
  const navigate = useNavigate();

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.sku || '').toLowerCase().includes(q),
    );
  }, [items, query]);

  const open = (p) => navigate('/products', { state: { openProductId: p.id } });

  return (
    <div className="glass flex h-full flex-col rounded-2xl shadow-sm">
      <div className="flex items-center gap-2 border-b border-slate-200/70 px-5 py-4 dark:border-slate-800/70">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/10 text-amber-500 ring-1 ring-amber-500/20">
          <AlertTriangle size={16} />
        </div>
        <div className="flex-1 min-w-0">
          <div className="font-semibold text-slate-900 dark:text-white">
            Low Stock Alerts
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {items.length} product{items.length === 1 ? '' : 's'} at or below threshold
          </div>
        </div>
      </div>

      {items.length > 0 && (
        <div className="px-5 pt-3">
          <div className="relative">
            <Search
              size={13}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name or SKU…"
              className="h-9 w-full rounded-lg border border-slate-200 bg-white/70 pl-9 pr-3 text-sm backdrop-blur outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-400/30 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200"
            />
          </div>
        </div>
      )}

      {items.length === 0 ? (
        <div className="px-5 py-12 text-center text-sm text-slate-500 dark:text-slate-400">
          ✨ All products well stocked.
        </div>
      ) : (
        <ul className="flex-1 divide-y divide-slate-200/60 overflow-y-auto px-5 py-2 dark:divide-slate-800/60"
            style={{ maxHeight: 480 }}>
          {filtered.map((p) => (
            <li
              key={p.id}
              onClick={() => open(p)}
              className="group flex cursor-pointer items-center gap-3 py-2.5 transition hover:opacity-90"
              role="button"
              tabIndex={0}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && open(p)}
            >
              {p.image ? (
                <img
                  src={resolveAssetUrl(p.image)}
                  alt=""
                  className="h-10 w-10 shrink-0 rounded-lg object-cover ring-1 ring-slate-200/70 dark:ring-slate-700/70"
                />
              ) : (
                <div className="h-10 w-10 shrink-0 rounded-lg bg-slate-100 dark:bg-slate-800" />
              )}
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium text-slate-900 dark:text-white">
                  {p.name}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {p.sku || `#${p.id}`} · ৳ {p.price.toFixed(2)}
                </div>
              </div>
              <span
                className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                  p.stock === 0
                    ? 'bg-rose-500/10 text-rose-600 ring-1 ring-rose-500/20 dark:text-rose-400'
                    : 'bg-amber-500/10 text-amber-600 ring-1 ring-amber-500/20 dark:text-amber-400'
                }`}
              >
                {p.stock} left
              </span>
              <ChevronRight
                size={14}
                className="shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-slate-600 dark:group-hover:text-slate-300"
              />
            </li>
          ))}
          {filtered.length === 0 && (
            <li className="py-8 text-center text-xs text-slate-500">
              No products match "{query}".
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
