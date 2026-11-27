import { useMemo, useRef, useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  TrendingDown,
  Search,
  ChevronRight,
  Filter,
  AlertCircle,
  ClipboardPlus,
  ChevronDown,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth.jsx';
import { resolveAssetUrl } from '../api/client.js';

const fmt = (n) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(n ?? 0);
const fmt1 = (n) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(n ?? 0);

function urgencyTier(item) {
  if (item.daysLeft == null) return 'idle';
  if (item.stock === 0) return 'out';
  if (item.daysLeft <= 7) return 'critical';
  if (item.daysLeft <= 30) return 'warn';
  return 'ok';
}

const TIER_BADGE = {
  out: 'bg-rose-500/10 text-rose-600 ring-1 ring-rose-500/20 dark:text-rose-400',
  critical: 'bg-rose-500/10 text-rose-600 ring-1 ring-rose-500/20 dark:text-rose-400',
  warn: 'bg-amber-500/10 text-amber-600 ring-1 ring-amber-500/20 dark:text-amber-400',
  ok: 'bg-emerald-500/10 text-emerald-600 ring-1 ring-emerald-500/20 dark:text-emerald-400',
  idle: 'bg-slate-500/10 text-slate-500 ring-1 ring-slate-500/20 dark:text-slate-400',
};

const FILTERS = [
  { id: 'urgent', label: 'Needs reorder' },
  { id: 'critical', label: '≤ 7 days' },
  { id: 'warn', label: '≤ 30 days' },
  { id: 'idle', label: 'No sales' },
  { id: 'all', label: 'All' },
];

export default function StockForecast({ items = [], lookbackDays = 30, horizonDays = 30 }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const canRestock = ['master', 'owner', 'manager'].includes(user?.role);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('urgent');
  const [restockOpen, setRestockOpen] = useState(false);
  const restockRef = useRef(null);

  useEffect(() => {
    if (!restockOpen) return;
    const onDown = (e) => {
      if (restockRef.current && !restockRef.current.contains(e.target)) {
        setRestockOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [restockOpen]);

  // Build the prefilled item list for a given target horizon. We re-derive
  // reorderQty from dailyRate (which we always have) so the user can pick a
  // different horizon than what the dashboard was computed against.
  const buildRestockItems = (targetDays) =>
    items
      .map((p) => {
        const rate = Number(p.dailyRate) || 0;
        if (rate <= 0) return null;
        const target = Math.ceil(rate * targetDays);
        const qty = Math.max(0, target - (Number(p.stock) || 0));
        if (qty <= 0) return null;
        return {
          productId: p.id,
          productName: p.name,
          productSku: p.sku || '',
          productImage: p.image || '',
          quantity: qty,
          unitCost: 0,
        };
      })
      .filter(Boolean);

  const restockFor = (days) => {
    const prefillItems = buildRestockItems(days);
    if (prefillItems.length === 0) return;
    setRestockOpen(false);
    navigate('/purchases', {
      state: {
        prefillItems,
        prefillHorizon: days,
        prefillTitle: `Restock to cover next ${days} days`,
      },
    });
  };

  const urgentItems = useMemo(() => items.filter((p) => p.reorderQty > 0), [items]);
  const has7d = useMemo(() => buildRestockItems(7).length > 0, [items]);
  const has30d = useMemo(() => buildRestockItems(30).length > 0, [items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((p) => {
      if (q) {
        const hit =
          p.name.toLowerCase().includes(q) ||
          (p.sku || '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      const tier = urgencyTier(p);
      switch (filter) {
        case 'urgent':
          return p.reorderQty > 0;
        case 'critical':
          return tier === 'critical' || tier === 'out';
        case 'warn':
          return tier === 'warn' || tier === 'critical' || tier === 'out';
        case 'idle':
          return tier === 'idle';
        case 'all':
        default:
          return true;
      }
    });
  }, [items, query, filter]);

  const urgentCount = urgentItems.length;

  const open = (p) => navigate('/products', { state: { openProductId: p.id } });

  return (
    <div className="glass rounded-2xl shadow-sm">
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-200/70 px-5 py-4 dark:border-slate-800/70">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 ring-1 ring-emerald-500/20 dark:text-emerald-400">
          <TrendingDown size={16} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="font-semibold text-slate-900 dark:text-white">
            Stock forecast
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Sales rate from last {lookbackDays} day{lookbackDays === 1 ? '' : 's'} · projects next {horizonDays} day{horizonDays === 1 ? '' : 's'}
          </div>
        </div>
        {urgentCount > 0 && (
          <div className="inline-flex items-center gap-1.5 rounded-lg bg-rose-500/10 px-2.5 py-1 text-xs font-semibold text-rose-600 ring-1 ring-rose-500/20 dark:text-rose-400">
            <AlertCircle size={12} />
            {urgentCount} need reorder
          </div>
        )}
        {canRestock && (has7d || has30d) && (
          <div className="relative" ref={restockRef}>
            <button
              onClick={() => setRestockOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 px-3 py-1.5 text-xs font-semibold text-white shadow-md shadow-emerald-500/30 transition hover:shadow-emerald-500/40"
            >
              <ClipboardPlus size={12} />
              Restock as PO
              <ChevronDown size={11} />
            </button>
            {restockOpen && (
              <div className="absolute right-0 top-full z-40 mt-1 w-60 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-950">
                <div className="border-b border-slate-200/70 px-3 py-2 text-[10px] uppercase tracking-wider text-slate-500 dark:border-slate-800/70 dark:text-slate-400">
                  Pre-fill a purchase order
                </div>
                <button
                  type="button"
                  onClick={() => restockFor(7)}
                  disabled={!has7d}
                  className="flex w-full items-start gap-3 px-3 py-2.5 text-left text-xs hover:bg-slate-100 disabled:opacity-40 dark:hover:bg-slate-800/60"
                >
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-rose-500/10 text-rose-600 ring-1 ring-rose-500/20 dark:text-rose-400">
                    7d
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-slate-900 dark:text-white">
                      Cover next 7 days
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {buildRestockItems(7).length} product{buildRestockItems(7).length === 1 ? '' : 's'} · short-term restock
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => restockFor(30)}
                  disabled={!has30d}
                  className="flex w-full items-start gap-3 border-t border-slate-200/70 px-3 py-2.5 text-left text-xs hover:bg-slate-100 disabled:opacity-40 dark:border-slate-800/70 dark:hover:bg-slate-800/60"
                >
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-emerald-500/10 text-emerald-600 ring-1 ring-emerald-500/20 dark:text-emerald-400">
                    30d
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-slate-900 dark:text-white">
                      Cover next 30 days
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {buildRestockItems(30).length} product{buildRestockItems(30).length === 1 ? '' : 's'} · monthly restock
                    </div>
                  </div>
                </button>
                <div className="border-t border-slate-200/70 bg-slate-50/60 px-3 py-2 text-[10px] text-slate-500 dark:border-slate-800/70 dark:bg-slate-900/40">
                  You can edit quantities & costs before submitting.
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 px-5 pt-4">
        <div className="relative min-w-[200px] flex-1">
          <Search
            size={13}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
          />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name or SKU…"
            className="h-9 w-full rounded-lg border border-slate-200 bg-white/70 pl-9 pr-3 text-sm backdrop-blur outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-400/30 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200"
          />
        </div>
        <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white/70 px-1.5 py-1 backdrop-blur dark:border-slate-700 dark:bg-slate-900/60">
          <Filter size={12} className="ml-1 text-slate-400" />
          {FILTERS.map((f) => (
            <button
              key={f.id}
              onClick={() => setFilter(f.id)}
              className={`rounded-md px-2 py-1 text-xs font-medium transition ${
                filter === f.id
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {items.length === 0 ? (
        <div className="px-5 py-12 text-center text-sm text-slate-500 dark:text-slate-400">
          No products with managed stock yet.
        </div>
      ) : filtered.length === 0 ? (
        <div className="px-5 py-12 text-center text-sm text-slate-500 dark:text-slate-400">
          Nothing matches this filter.
        </div>
      ) : (
        <div className="overflow-x-auto px-2 pb-4 pt-2">
          <table className="w-full min-w-[820px] text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <th className="px-3 py-2 font-medium">Product</th>
                <th className="px-3 py-2 text-right font-medium">Stock</th>
                <th className="px-3 py-2 text-right font-medium">Sold ({lookbackDays}d)</th>
                <th className="px-3 py-2 text-right font-medium">Daily rate</th>
                <th className="px-3 py-2 text-right font-medium">Days left</th>
                <th className="px-3 py-2 font-medium">Runs out</th>
                <th className="px-3 py-2 text-right font-medium">Add for {horizonDays}d</th>
                <th className="w-8" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800/60">
              {filtered.map((p) => {
                const tier = urgencyTier(p);
                return (
                  <tr
                    key={p.id}
                    onClick={() => open(p)}
                    className="group cursor-pointer transition hover:bg-slate-50/70 dark:hover:bg-slate-900/40"
                  >
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-2.5">
                        {p.image ? (
                          <img
                            src={resolveAssetUrl(p.image)}
                            alt=""
                            className="h-9 w-9 shrink-0 rounded-lg object-cover ring-1 ring-slate-200/70 dark:ring-slate-700/70"
                          />
                        ) : (
                          <div className="h-9 w-9 shrink-0 rounded-lg bg-slate-100 dark:bg-slate-800" />
                        )}
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium text-slate-900 dark:text-white">
                            {p.name}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {p.sku || `#${p.id}`}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-700 dark:text-slate-200">
                      {fmt(p.stock)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-700 dark:text-slate-200">
                      {fmt(p.sold)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-500 dark:text-slate-400">
                      {p.dailyRate > 0 ? `${fmt1(p.dailyRate)}/day` : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <span
                        className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold tabular-nums ${TIER_BADGE[tier]}`}
                      >
                        {p.daysLeft == null
                          ? 'no sales'
                          : p.stock === 0
                            ? 'out'
                            : `${fmt(Math.ceil(p.daysLeft))}d`}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-slate-600 dark:text-slate-300">
                      {p.stockoutDate ? (
                        <span className="tabular-nums">{p.stockoutDate}</span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      {p.reorderQty > 0 ? (
                        <span className="inline-block rounded-md bg-indigo-500/10 px-2 py-0.5 text-xs font-semibold text-indigo-600 ring-1 ring-indigo-500/20 tabular-nums dark:text-indigo-300">
                          +{fmt(p.reorderQty)}
                        </span>
                      ) : (
                        <span className="text-xs text-slate-400">covered</span>
                      )}
                    </td>
                    <td className="px-2 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-slate-600 dark:group-hover:text-slate-300">
                      <ChevronRight size={14} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
