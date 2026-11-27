import { useEffect, useMemo, useState } from 'react';
import {
  X,
  Search,
  TrendingDown,
  CheckCircle2,
  Plus,
  AlertCircle,
} from 'lucide-react';
import clsx from 'clsx';
import { fetchDashboard, resolveAssetUrl } from '../api/client.js';
import Spinner from './Spinner.jsx';
import { useToast } from './Toast.jsx';
import { last30Days } from '../utils/dateRange.js';

const fmt = (n) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(n ?? 0);

// Centered modal that pulls the dashboard's stockForecast, lets the user
// pick a custom horizon (days), and adds selected items into the parent
// form's items list. Designed to sit on top of the PO form drawer.
//
// Props:
//   currentItemIds — Set or array of productIds already on the PO form
//   onPick(items)  — called with the chosen items (each has productId,
//                    productName, productSku, productImage, quantity)
//   onClose
export default function ForecastPickerModal({
  currentItemIds = [],
  onPick,
  onClose,
}) {
  const toast = useToast();
  const [forecast, setForecast] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [days, setDays] = useState(30);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(() => new Set());

  const inItemsSet = useMemo(
    () => new Set((currentItemIds || []).map(String)),
    [currentItemIds],
  );

  useEffect(() => {
    // Match Dashboard's default 30-day window so the backend computes the
    // same `dailyRate` (sold / rangeDays). Without a date range, the
    // analytics endpoint runs against an empty/different window and the
    // forecast comes back with all rates = 0 → modal looks empty.
    fetchDashboard({
      startDate: last30Days.startDate,
      endDate: last30Days.endDate,
    })
      .then((d) => setForecast(d.stockForecast || []))
      .catch((e) => setError(e.response?.data?.error || e.message))
      .finally(() => setLoading(false));
  }, []);

  // Recompute reorder qty for the chosen horizon. Filters out:
  //   - products with no sales (dailyRate ≤ 0)
  //   - products whose stock already covers the horizon (qty would be 0)
  const candidates = useMemo(() => {
    if (!forecast) return [];
    const q = query.trim().toLowerCase();
    return forecast
      .map((p) => {
        const rate = Number(p.dailyRate) || 0;
        if (rate <= 0) return null;
        const target = Math.ceil(rate * days);
        const need = Math.max(0, target - (Number(p.stock) || 0));
        if (need <= 0) return null;
        return { ...p, computedQty: need };
      })
      .filter(Boolean)
      .filter((p) => {
        if (!q) return true;
        return (
          (p.name || '').toLowerCase().includes(q) ||
          (p.sku || '').toLowerCase().includes(q)
        );
      });
  }, [forecast, days, query]);

  const totalUnits = useMemo(
    () => candidates.reduce((s, p) => s + p.computedQty, 0),
    [candidates],
  );

  const allSelected =
    candidates.length > 0 && candidates.every((p) => selected.has(p.id));

  const toggle = (id) => {
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    setSelected(allSelected ? new Set() : new Set(candidates.map((p) => p.id)));
  };

  const buildPickItem = (p) => ({
    productId: p.id,
    productName: p.name,
    productSku: p.sku || '',
    productImage: p.image || '',
    quantity: p.computedQty,
  });

  const addOne = (p) => {
    onPick?.([buildPickItem(p)]);
    toast.success(`Added ${p.name} (${p.computedQty})`);
  };

  const addSelected = () => {
    const picks = candidates
      .filter((p) => selected.has(p.id))
      .map(buildPickItem);
    if (picks.length === 0) {
      toast.error('Pick at least one product first');
      return;
    }
    onPick?.(picks);
    toast.success(`Added ${picks.length} product${picks.length === 1 ? '' : 's'}`);
    onClose?.();
  };

  const addAll = () => {
    if (candidates.length === 0) return;
    onPick?.(candidates.map(buildPickItem));
    toast.success(`Added ${candidates.length} product${candidates.length === 1 ? '' : 's'}`);
    onClose?.();
  };

  return (
    <div className="fixed inset-0 z-[110] flex items-start justify-center overflow-y-auto px-4 py-8">
      <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-3xl rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950">
        <div className="flex items-center justify-between border-b border-slate-200/70 px-5 py-4 dark:border-slate-800/70">
          <div>
            <div className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
              <TrendingDown size={16} className="text-emerald-500" />
              Add from stock forecast
            </div>
            <div className="text-xs text-slate-500">
              Pick products that need restocking for the next N days. Quantities are
              auto-computed from each product's daily sales rate.
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X size={16} />
          </button>
        </div>

        {/* Day selector + summary */}
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-200/70 px-5 py-3 dark:border-slate-800/70">
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
            Cover next
            <input
              type="number"
              min="1"
              max="365"
              value={days}
              onChange={(e) =>
                setDays(Math.max(1, Math.min(365, Number(e.target.value) || 1)))
              }
              className="h-8 w-20 rounded-lg border border-slate-200 bg-white px-2 text-center text-sm font-semibold dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            days
          </label>
          <div className="flex items-center gap-1">
            {[7, 14, 30, 60].map((d) => (
              <button
                key={d}
                onClick={() => setDays(d)}
                className={clsx(
                  'rounded-md px-2 py-1 text-[11px] font-semibold transition',
                  days === d
                    ? 'bg-emerald-500/15 text-emerald-700 ring-1 ring-emerald-500/30 dark:text-emerald-300'
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300',
                )}
              >
                {d}d
              </button>
            ))}
          </div>
          <div className="ml-auto flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <span className="rounded-md bg-rose-500/10 px-2 py-1 font-semibold text-rose-700 ring-1 ring-rose-500/20 dark:text-rose-300">
              {candidates.length} {candidates.length === 1 ? 'product' : 'products'}
            </span>
            <span className="rounded-md bg-emerald-500/10 px-2 py-1 font-semibold text-emerald-700 ring-1 ring-emerald-500/20 dark:text-emerald-300">
              {fmt(totalUnits)} units total
            </span>
          </div>
        </div>

        {/* Search */}
        <div className="border-b border-slate-200/70 px-5 py-2 dark:border-slate-800/70">
          <div className="relative">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name or SKU…"
              className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>
        </div>

        {/* List */}
        <div className="max-h-[55vh] overflow-y-auto">
          {loading ? (
            <Spinner.Block label="Loading forecast…" />
          ) : error ? (
            <div className="m-5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
              {error}
            </div>
          ) : candidates.length === 0 ? (
            <div className="px-5 py-12 text-center text-sm text-slate-500">
              {query
                ? 'Nothing matches this search.'
                : `No products need restocking for the next ${days} day${days === 1 ? '' : 's'}.`}
            </div>
          ) : (
            <table className="w-full text-sm">
              <thead className="sticky top-0 z-10 bg-white/95 backdrop-blur dark:bg-slate-950/95">
                <tr className="border-b border-slate-200/70 text-left text-[11px] uppercase tracking-wider text-slate-500 dark:border-slate-800/70 dark:text-slate-400">
                  <th className="w-10 pl-4">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={toggleAll}
                      className="h-3.5 w-3.5 cursor-pointer accent-emerald-500"
                    />
                  </th>
                  <th className="px-3 py-2.5">Product</th>
                  <th className="px-3 py-2.5 text-right">Stock</th>
                  <th className="px-3 py-2.5 text-right">Daily</th>
                  <th className="px-3 py-2.5 text-right">Need ({days}d)</th>
                  <th className="px-3 py-2.5"></th>
                </tr>
              </thead>
              <tbody>
                {candidates.map((p) => {
                  const isSelected = selected.has(p.id);
                  const alreadyInItems = inItemsSet.has(String(p.id));
                  return (
                    <tr
                      key={p.id}
                      onClick={() => toggle(p.id)}
                      className={clsx(
                        'cursor-pointer border-b border-slate-100/60 transition last:border-0 dark:border-slate-800/40',
                        isSelected
                          ? 'bg-emerald-50/40 dark:bg-emerald-950/20'
                          : 'hover:bg-slate-50/40 dark:hover:bg-slate-800/30',
                      )}
                    >
                      <td className="pl-4">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggle(p.id)}
                          onClick={(e) => e.stopPropagation()}
                          className="h-3.5 w-3.5 cursor-pointer accent-emerald-500"
                        />
                      </td>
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
                            <div className="text-[11px] text-slate-500">
                              {p.sku || `#${p.id}`}
                              {alreadyInItems && (
                                <span className="ml-1.5 inline-flex items-center gap-0.5 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                                  <CheckCircle2 size={9} /> already on PO
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-slate-700 dark:text-slate-200">
                        {fmt(p.stock)}
                        {p.daysLeft != null && p.daysLeft <= 7 && (
                          <div className="text-[10px] font-bold text-rose-600 dark:text-rose-400">
                            {p.stock === 0 ? 'OUT' : `${Math.ceil(p.daysLeft)}d left`}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-slate-500">
                        {p.dailyRate?.toFixed(1) || 0}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <span className="inline-block rounded-md bg-indigo-500/10 px-2 py-0.5 text-xs font-bold text-indigo-700 ring-1 ring-indigo-500/20 tabular-nums dark:text-indigo-300">
                          +{fmt(p.computedQty)}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            addOne(p);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-emerald-50 hover:text-emerald-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-emerald-950/30 dark:hover:text-emerald-300"
                        >
                          <Plus size={11} /> Add
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 bg-slate-50/40 px-5 py-3 dark:border-slate-800/70 dark:bg-slate-900/40">
          <div className="text-xs text-slate-500">
            {selected.size > 0 ? (
              <span>
                <strong>{selected.size}</strong> selected · click items or use the
                checkboxes
              </span>
            ) : (
              <span className="inline-flex items-center gap-1">
                <AlertCircle size={11} />
                Adding the same product twice updates its quantity to the higher value.
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              onClick={addSelected}
              disabled={selected.size === 0}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
            >
              <Plus size={12} />
              Add selected ({selected.size})
            </button>
            <button
              onClick={addAll}
              disabled={candidates.length === 0}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 px-3 py-2 text-xs font-semibold text-white shadow-md shadow-emerald-500/30 disabled:opacity-50"
            >
              <Plus size={12} />
              Add all ({candidates.length})
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
