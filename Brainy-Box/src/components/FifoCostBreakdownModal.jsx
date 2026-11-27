import { useMemo, useState } from 'react';
import { X, Search, Package } from 'lucide-react';
import { resolveAssetUrl } from '../api/client.js';

// Per-product cost breakdown — drives the "View" modal launched from
// the Product Cost card on the dashboard. Sums in this table reconcile
// EXACTLY to the headline Product Cost number on the card:
//   Σ row.cost === totals.productCost
// Use that as the operator's "is the cost number accurate?" sanity check.
//
// Each row shows what we sold (qty + total revenue), what it cost us
// (weighted unit cost × qty), the resulting margin, and the average
// selling vs buying prices. Sorted by cost contribution so the products
// dominating the headline number are at the top.

const fmt = (n) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(
    Number(n) || 0,
  );
const fmtPrice = (n) =>
  new Intl.NumberFormat(undefined, {
    maximumFractionDigits: 2,
    minimumFractionDigits: 0,
  }).format(Number(n) || 0);

function formatRangeLabel(range) {
  if (!range?.startDate || !range?.endDate) return 'All time';
  return `${range.startDate} → ${range.endDate}`;
}

export default function FifoCostBreakdownModal({
  items = [],
  totalCost = 0,
  range,
  onClose,
}) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (it) =>
        (it.name || '').toLowerCase().includes(q) ||
        (it.sku || '').toLowerCase().includes(q),
    );
  }, [items, query]);

  // Sum-check totals from the filtered/full list so the operator can
  // confirm Σ row.cost === headline. When a search is active we also
  // surface the filtered subtotal so it's obvious how much of the
  // headline a single product / SKU drove.
  const summed = useMemo(() => {
    const list = filtered;
    let qty = 0;
    let revenue = 0;
    let cost = 0;
    for (const it of list) {
      qty += Number(it.quantity) || 0;
      revenue += Number(it.revenue) || 0;
      cost += Number(it.cost) || 0;
    }
    return {
      qty,
      revenue: +revenue.toFixed(2),
      cost: +cost.toFixed(2),
      margin: +(revenue - cost).toFixed(2),
    };
  }, [filtered]);

  const reconciles = Math.abs(summed.cost - Number(totalCost)) < 1;
  const isFiltered = !!query.trim();

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 p-4 sm:p-6"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Product Cost Breakdown
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Per-product cost of goods sold for completed orders ·{' '}
              {formatRangeLabel(range)}
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X size={16} />
          </button>
        </div>

        {/* Headline reconciliation */}
        <div className="grid grid-cols-2 gap-3 border-b border-slate-200 px-5 py-3 sm:grid-cols-4 dark:border-slate-800">
          <Tile label="Headline Product Cost" value={`৳ ${fmt(totalCost)}`} />
          <Tile
            label={isFiltered ? 'Filtered subtotal' : 'Σ rows shown'}
            value={`৳ ${fmt(summed.cost)}`}
            tone={reconciles ? 'emerald' : 'amber'}
          />
          <Tile label="Total units sold" value={fmt(summed.qty)} />
          <Tile label="Total margin" value={`৳ ${fmt(summed.margin)}`} />
        </div>
        {!reconciles && !isFiltered && (
          <div className="border-b border-amber-200 bg-amber-50/50 px-5 py-2 text-[11px] text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
            Heads-up: row sum (৳ {fmt(summed.cost)}) differs from the headline
            (৳ {fmt(totalCost)}). This usually means the headline includes a
            line whose product was deleted from WooCommerce. Lines with a
            missing product still contribute to the headline; the row would
            simply have no name to show.
          </div>
        )}

        {/* Search */}
        <div className="border-b border-slate-200 px-5 py-3 dark:border-slate-800">
          <div className="relative">
            <Search
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter by product name or SKU…"
              className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-400/30 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            />
          </div>
        </div>

        {/* Table */}
        <div className="flex-1 overflow-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 z-10 bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500 dark:bg-slate-900">
              <tr>
                <th className="px-4 py-2.5 text-left">Product</th>
                <th className="px-4 py-2.5 text-right">Qty sold</th>
                <th className="px-4 py-2.5 text-right">Avg sell ৳</th>
                <th className="px-4 py-2.5 text-right">Unit cost ৳</th>
                <th className="px-4 py-2.5 text-right">Revenue ৳</th>
                <th className="px-4 py-2.5 text-right">Cost ৳</th>
                <th className="px-4 py-2.5 text-right">Margin ৳</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-12 text-center text-sm text-slate-500"
                  >
                    No products sold in this range.
                  </td>
                </tr>
              ) : (
                filtered.map((p) => {
                  const negativeMargin = p.margin < 0;
                  return (
                    <tr
                      key={p.productId}
                      className="border-t border-slate-100 last:border-b dark:border-slate-800/60"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          {p.image ? (
                            <img
                              src={resolveAssetUrl(p.image)}
                              alt=""
                              className="h-9 w-9 shrink-0 rounded-md border border-slate-200 object-cover dark:border-slate-700"
                            />
                          ) : (
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-400 dark:bg-slate-800">
                              <Package size={14} />
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="truncate text-sm font-medium text-slate-900 dark:text-white">
                              {p.name || `#${p.productId}`}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {p.sku || `#${p.productId}`}
                              {p.lineCount > 1
                                ? ` · ${p.lineCount} order lines`
                                : ''}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-variant-numeric tabular-nums text-slate-900 dark:text-slate-100">
                        {fmt(p.quantity)}
                      </td>
                      <td className="px-4 py-3 text-right font-variant-numeric tabular-nums text-slate-700 dark:text-slate-300">
                        {fmtPrice(p.avgSellingPrice)}
                      </td>
                      <td className="px-4 py-3 text-right font-variant-numeric tabular-nums text-slate-700 dark:text-slate-300">
                        {fmtPrice(p.avgBuyingPrice)}
                      </td>
                      <td className="px-4 py-3 text-right font-variant-numeric tabular-nums text-slate-900 dark:text-slate-100">
                        {fmt(p.revenue)}
                      </td>
                      <td className="px-4 py-3 text-right font-variant-numeric tabular-nums text-amber-700 dark:text-amber-300">
                        {fmt(p.cost)}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-semibold font-variant-numeric tabular-nums ${
                          negativeMargin
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {fmt(p.margin)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Footer */}
        <div className="border-t border-slate-200 px-5 py-3 text-[11px] text-slate-500 dark:border-slate-800">
          Unit cost = weighted-average lot cost across the units that
          fulfilled each completed order line, oldest lots first. Each row’s
          cost contribution = Σ (line unit cost × qty).
        </div>
      </div>
    </div>
  );
}

function Tile({ label, value, tone }) {
  const toneCls =
    tone === 'emerald'
      ? 'text-emerald-700 dark:text-emerald-400'
      : tone === 'amber'
        ? 'text-amber-700 dark:text-amber-400'
        : 'text-slate-900 dark:text-white';
  return (
    <div>
      <div className="text-[10px] uppercase tracking-wider text-slate-500">
        {label}
      </div>
      <div className={`mt-0.5 text-base font-bold ${toneCls}`}>{value}</div>
    </div>
  );
}
