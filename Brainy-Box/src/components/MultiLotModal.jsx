import { useEffect, useMemo, useState } from 'react';
import { Save, X, Plus, Trash2, Calculator } from 'lucide-react';
import clsx from 'clsx';
import Spinner from './Spinner.jsx';
import { createCostLot, fetchAllCostLots, resolveAssetUrl } from '../api/client.js';
import SearchableSelect from './SearchableSelect.jsx';
import ImageLightbox from './ImageLightbox.jsx';

const SHIPPING_OPTIONS = [
  { value: '', label: '—' },
  { value: 'air', label: 'Air' },
  { value: 'ship', label: 'Sea' },
  { value: 'land', label: 'Land' },
  { value: 'other', label: 'Other' },
];

const fmt = (n) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(n ?? 0);

const newRow = () => ({
  key: Math.random().toString(36).slice(2),
  productId: '',
  // Per-unit weight cached when the product is picked. Used by the
  // freight-allocation pass (weight-share when every row has a non-zero
  // weight, qty-share otherwise) — same rule the PO receive flow uses.
  productWeight: 0,
  quantity: '',
  // Both fields are user-editable. Whichever one the operator types
  // last drives the other via the recalc helper below. `lastEdited`
  // remembers which field is the "anchor" so changes to `quantity`
  // also propagate correctly (recompute the non-anchored field).
  total: '',
  perUnit: '',
  lastEdited: 'total', // 'total' | 'perUnit'
});

/**
 * Multi-product cost-lot creation. Each row creates a separate CostLot
 * (one per product) so they slot into the existing per-product profit
 * calculation cleanly. Sharing common shipping/date/notes across rows is
 * the only "lot grouping" we do — no schema changes required.
 */
export default function MultiLotModal({
  open,
  products,
  onClose,
  onSaved,
  toast,
}) {
  const [rows, setRows] = useState([newRow()]);
  // Total shipping cost for the entire shipment (₹). Distributed by
  // quantity across rows at save time and stored on each CostLot's
  // shippingCost field so analytics can compute true landed cost.
  const [shippingCost, setShippingCost] = useState('');
  const [common, setCommon] = useState({
    receivedAt: new Date().toISOString().slice(0, 10),
    shippingMethod: '',
    notes: '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  // productId → latest cost-lot per-unit price (auto-fills row.perUnit
  // when the operator picks a product).
  const [buyingPriceMap, setBuyingPriceMap] = useState({});
  const [lightboxSrc, setLightboxSrc] = useState(null);

  useEffect(() => {
    if (!open) return;
    setRows([newRow()]);
    setShippingCost('');
    setCommon({
      receivedAt: new Date().toISOString().slice(0, 10),
      shippingMethod: '',
      notes: '',
    });
    setError(null);
    // Pull every cost lot so we can resolve the "latest buying price"
    // per product. Cheap — one GET, no per-product call.
    fetchAllCostLots()
      .then((res) => {
        const buy = {};
        for (const lot of res.items || []) {
          const pid = Number(lot.productId);
          if (!pid) continue;
          const t = new Date(lot.receivedAt || 0).getTime();
          const cur = buy[pid];
          if (!cur || t > cur.time) {
            buy[pid] = { cost: Number(lot.cost) || 0, time: t };
          }
        }
        const flat = {};
        for (const [pid, v] of Object.entries(buy)) flat[pid] = v.cost;
        setBuyingPriceMap(flat);
      })
      .catch(() => setBuyingPriceMap({}));
  }, [open]);

  const productMap = useMemo(() => {
    const m = {};
    for (const p of products || []) m[p.id] = p;
    return m;
  }, [products]);

  // Bidirectional cost↔total sync. Whichever of `total` or `perUnit`
  // the operator types last is the "anchor"; the other side recomputes
  // from quantity. Editing quantity recomputes the non-anchored field.
  const recalcRow = (row, field, value) => {
    const next = { ...row, [field]: value };
    const qty = Number(field === 'quantity' ? value : next.quantity) || 0;
    if (field === 'total') {
      next.lastEdited = 'total';
      next.perUnit = qty > 0 && value !== '' ? +(Number(value) / qty).toFixed(4) : '';
    } else if (field === 'perUnit') {
      next.lastEdited = 'perUnit';
      next.total = qty > 0 && value !== '' ? +(Number(value) * qty).toFixed(2) : '';
    } else if (field === 'quantity') {
      // Quantity changed — recompute whichever field is NOT the anchor.
      if (next.lastEdited === 'perUnit' && next.perUnit !== '') {
        next.total = qty > 0 ? +(Number(next.perUnit) * qty).toFixed(2) : '';
      } else if (next.total !== '') {
        next.perUnit = qty > 0 ? +(Number(next.total) / qty).toFixed(4) : '';
      }
    }
    return next;
  };

  const productOptions = useMemo(
    () =>
      (products || []).map((p) => ({
        value: p.id,
        label: `${p.name}${p.sku ? ` · ${p.sku}` : ''}`,
      })),
    [products],
  );

  const addRow = () => setRows((r) => [...r, newRow()]);
  const removeRow = (key) =>
    setRows((r) => (r.length === 1 ? r : r.filter((row) => row.key !== key)));
  // Single field update + recalculation. Always goes through recalcRow so
  // total ↔ perUnit stay in sync no matter which field the user touched.
  const updateRowField = (key, field, value) =>
    setRows((r) =>
      r.map((row) => (row.key === key ? recalcRow(row, field, value) : row)),
    );

  // When the operator picks a product, set productId and — if the row's
  // perUnit is still empty — auto-fill it with the latest cost-lot price
  // for that product. Doesn't overwrite a value the operator already typed.
  const pickProduct = (key, pid) => {
    setRows((r) =>
      r.map((row) => {
        if (row.key !== key) return row;
        // Cache the product's WC weight so freight allocation can
        // use weight-share. Coerce missing / non-numeric to 0 → the
        // allocation pass falls back to qty-share whenever ANY row
        // is unweighted.
        const product = productMap[pid];
        const w = Number(product?.weight);
        const updated = {
          ...row,
          productId: pid,
          productWeight: Number.isFinite(w) && w > 0 ? w : 0,
        };
        const knownCost = buyingPriceMap[pid];
        if (knownCost && knownCost > 0 && row.perUnit === '') {
          return recalcRow(updated, 'perUnit', knownCost);
        }
        return updated;
      }),
    );
  };

  const sumQty = rows.reduce((s, r) => s + (Number(r.quantity) || 0), 0);
  const sumTotal = rows.reduce((s, r) => s + (Number(r.total) || 0), 0);
  const shippingNum = Number(shippingCost) || 0;
  const grandTotal = sumTotal + shippingNum;

  const validRows = rows.filter(
    (r) =>
      r.productId &&
      Number(r.quantity) > 0 &&
      Number.isFinite(Number(r.total)) &&
      Number(r.total) >= 0,
  );
  const canSave = validRows.length > 0 && !busy;

  // Allocate the shipping cost across the valid rows. Same rule the
  // PO receive flow uses: weight-share when every row has a positive
  // productWeight, qty-share otherwise. The map is keyed by row.key
  // (a stable id) so the table can grab each row's freight share
  // without re-deriving on every render.
  const allocation = useMemo(() => {
    const out = { byKey: new Map(), method: 'quantity' };
    if (shippingNum <= 0 || validRows.length === 0) return out;
    const allWeighted = validRows.every(
      (r) => Number(r.productWeight) > 0,
    );
    const denom = allWeighted
      ? validRows.reduce(
          (s, r) =>
            s + Number(r.productWeight) * Number(r.quantity || 0),
          0,
        )
      : validRows.reduce((s, r) => s + Number(r.quantity || 0), 0);
    if (denom <= 0) return out;
    for (const r of validRows) {
      const num = allWeighted
        ? Number(r.productWeight) * Number(r.quantity || 0)
        : Number(r.quantity || 0);
      const share = (num / denom) * shippingNum;
      const perUnit =
        Number(r.quantity) > 0 ? share / Number(r.quantity) : 0;
      out.byKey.set(r.key, { share, perUnit });
    }
    out.method = allWeighted ? 'weight' : 'quantity';
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    rows
      .map(
        (r) =>
          `${r.key}:${r.productId}:${r.quantity}:${r.productWeight}:${r.total}`,
      )
      .join('|'),
    shippingNum,
  ]);

  const save = async () => {
    if (!canSave) {
      setError('Add at least one valid row (product, quantity, and total).');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      // One batchId shared across every row so the Lots page can roll
      // these per-product records up into a single logical lot.
      const batchId = `manual-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      // Serial — not parallel — so the stock read-then-write on the backend
      // never races for two rows that share a productId. Adds a few hundred
      // ms but matters more than throughput for a 2-5 row shipment.
      // Fold the row's freight share into the per-unit `cost` so the
      // stored CostLot reflects LANDED cost (matches the PO receive
      // flow). `shippingCost` is zeroed because the freight has been
      // absorbed into `cost` — keeping a non-zero value would risk
      // double-counting on any future analytic that adds it back.
      const results = [];
      for (const r of validRows) {
        const total = Number(r.total);
        const qty = Number(r.quantity);
        const vendorPerUnit = qty > 0 ? total / qty : 0;
        const info = allocation.byKey.get(r.key);
        const freightPerUnit = info ? info.perUnit : 0;
        const landedPerUnit = +(vendorPerUnit + freightPerUnit).toFixed(4);
        try {
          const value = await createCostLot({
            productId: Number(r.productId),
            variationId: null,
            quantity: qty,
            cost: landedPerUnit,
            shippingCost: 0,
            shippingMethod: common.shippingMethod || null,
            receivedAt: common.receivedAt,
            notes: common.notes,
            batchId,
          });
          results.push({ status: 'fulfilled', value });
        } catch (reason) {
          results.push({ status: 'rejected', reason });
        }
      }
      const ok = results.filter((res) => res.status === 'fulfilled');
      const failed = results.filter((res) => res.status === 'rejected');
      const stockBumps = ok.filter((res) => res.value?.stockUpdate).length;
      if (failed.length === 0) {
        toast?.success(
          `${ok.length} stock entr${ok.length === 1 ? 'y' : 'ies'} added · stock updated for ${stockBumps} product${stockBumps === 1 ? '' : 's'}`,
          { title: 'Multi-product stock saved' },
        );
        onSaved?.();
        onClose?.();
      } else {
        const reasons = failed
          .map((f) => f.reason?.response?.data?.error || f.reason?.message)
          .filter(Boolean)
          .join('; ');
        toast?.error(
          `${ok.length} succeeded, ${failed.length} failed${reasons ? ` — ${reasons}` : ''}`,
          { title: 'Partial save' },
        );
        // Keep modal open so the user can retry the failed rows.
      }
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    } finally {
      setBusy(false);
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[55] flex items-center justify-center px-4 py-8">
      <ImageLightbox src={lightboxSrc} onClose={() => setLightboxSrc(null)} />
      <div
        className="absolute inset-0 bg-slate-950/40 backdrop-blur-sm"
        onClick={onClose}
      />
      <div className="relative flex max-h-full w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-950">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3 dark:border-slate-800">
          <div>
            <div className="text-base font-bold text-slate-900 dark:text-white">
              New multi-product stock
            </div>
            <div className="text-[11px] text-slate-500">
              Each row becomes a separate stock entry tied to that product. Shared shipping, date, and notes are applied to all rows.
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
              {error}
            </div>
          )}

          {/* Auto-calculated shipment total. Read-only display — the
              operator sees the running grand total as they type any row
              field, so there's no need for the old manual "single total
              + distribute" workflow. */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 dark:border-slate-800 dark:bg-slate-900/40">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">
                <Calculator size={12} /> Shipment total
              </div>
              <div className="text-right">
                <div className="font-mono text-lg font-bold text-slate-900 dark:text-white">
                  ৳ {fmt(grandTotal)}
                </div>
                <div className="text-[10px] text-slate-500">
                  items ৳{fmt(sumTotal)} + shipping ৳{fmt(shippingNum)}
                </div>
              </div>
            </div>
          </div>

          {/* Rows — Qty + Per-unit + Total are all editable. Whichever
              of Per-unit or Total the operator types last drives the
              other; changing Qty recomputes the non-anchored one. */}
          <div className="space-y-2">
            {rows.map((row) => {
              const qty = Number(row.quantity) || 0;
              const anchor = row.lastEdited === 'perUnit' ? 'perUnit' : 'total';
              // Picked-product reference info — selling price (from WC)
              // and the previous buying price (latest cost lot). Shown
              // above the price row once a product is selected so the
              // operator sees both prices at a glance.
              const pickedProduct = row.productId
                ? productMap[row.productId]
                : null;
              const pickedSell = pickedProduct
                ? Number(pickedProduct.sale_price) > 0
                  ? Number(pickedProduct.sale_price)
                  : Number(pickedProduct.price) ||
                    Number(pickedProduct.regular_price) ||
                    0
                : 0;
              const pickedBuy = row.productId
                ? Number(buyingPriceMap[row.productId]) || 0
                : 0;
              return (
                <div
                  key={row.key}
                  className="rounded-xl border border-slate-200 p-3 dark:border-slate-800"
                >
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_80px_110px_110px_36px] sm:items-end">
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        Product
                      </label>
                      <SearchableSelect
                        options={productOptions}
                        value={row.productId}
                        onChange={(v) => pickProduct(row.key, v)}
                        placeholder="Select product…"
                        renderOption={(o) => {
                          const p = productMap[o.value];
                          if (!p) return <span>{o.label}</span>;
                          const stock =
                            typeof p.stock_quantity === 'number'
                              ? p.stock_quantity
                              : null;
                          const sale =
                            Number(p.sale_price) > 0
                              ? Number(p.sale_price)
                              : Number(p.price) ||
                                Number(p.regular_price) ||
                                0;
                          const buy = buyingPriceMap[p.id];
                          const img = resolveAssetUrl(p.images?.[0]?.src);
                          return (
                            <div className="flex w-full items-center gap-2">
                              {img ? (
                                <span
                                  role="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setLightboxSrc(img);
                                  }}
                                  title="Click to enlarge"
                                  className="block h-10 w-10 shrink-0 overflow-hidden rounded-md ring-1 ring-slate-200 transition hover:ring-2 hover:ring-emerald-400 dark:ring-slate-700"
                                >
                                  <img
                                    src={img}
                                    alt=""
                                    className="h-full w-full object-cover"
                                  />
                                </span>
                              ) : (
                                <span className="block h-10 w-10 shrink-0 rounded-md bg-slate-100 dark:bg-slate-800" />
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="truncate text-sm font-medium text-slate-900 dark:text-white">
                                  {p.name}
                                </div>
                                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-slate-500">
                                  {stock != null && (
                                    <span
                                      className={clsx(
                                        'rounded-md px-1 py-0.5 font-semibold',
                                        stock > 0
                                          ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                          : 'bg-rose-500/10 text-rose-600 dark:text-rose-400',
                                      )}
                                    >
                                      stock: {stock}
                                    </span>
                                  )}
                                  {sale > 0 && <span>sale: ৳{sale}</span>}
                                  {buy != null && <span>buy: ৳{buy}</span>}
                                </div>
                              </div>
                            </div>
                          );
                        }}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        Qty
                      </label>
                      <input
                        type="number"
                        min="1"
                        value={row.quantity}
                        onChange={(e) =>
                          updateRowField(row.key, 'quantity', e.target.value)
                        }
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        Per-unit (৳)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={row.perUnit}
                        onChange={(e) =>
                          updateRowField(row.key, 'perUnit', e.target.value)
                        }
                        placeholder="auto"
                        className={`w-full rounded-lg border bg-white px-3 py-2 text-sm dark:bg-slate-900 dark:text-slate-200 ${
                          anchor === 'perUnit'
                            ? 'border-emerald-300 dark:border-emerald-700'
                            : 'border-slate-200 dark:border-slate-700'
                        }`}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        Total (৳)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={row.total}
                        onChange={(e) =>
                          updateRowField(row.key, 'total', e.target.value)
                        }
                        placeholder="auto"
                        className={`w-full rounded-lg border bg-white px-3 py-2 text-sm dark:bg-slate-900 dark:text-slate-200 ${
                          anchor === 'total'
                            ? 'border-emerald-300 dark:border-emerald-700'
                            : 'border-slate-200 dark:border-slate-700'
                        }`}
                      />
                    </div>
                    <button
                      onClick={() => removeRow(row.key)}
                      disabled={rows.length === 1}
                      title="Remove row"
                      className="h-[38px] rounded-lg border border-rose-200 px-2 text-rose-600 hover:bg-rose-50 disabled:opacity-30 dark:border-rose-900/60 dark:text-rose-400 dark:hover:bg-rose-950/40"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                  {row.productId && (pickedSell > 0 || pickedBuy > 0) && (
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-indigo-200 bg-indigo-50/50 px-2 py-1 text-[11px] text-indigo-800 dark:border-indigo-900/60 dark:bg-indigo-950/30 dark:text-indigo-300">
                      {pickedSell > 0 && (
                        <span>
                          <span className="font-semibold uppercase tracking-wider text-[9px] opacity-70">
                            Selling
                          </span>{' '}
                          <span className="font-mono font-bold">
                            ৳{fmt(pickedSell)}
                          </span>
                        </span>
                      )}
                      {pickedBuy > 0 && (
                        <span>
                          <span className="font-semibold uppercase tracking-wider text-[9px] opacity-70">
                            Last buy
                          </span>{' '}
                          <span className="font-mono font-bold">
                            ৳{fmt(pickedBuy)}
                          </span>
                          {Number(row.perUnit) === pickedBuy && (
                            <span className="ml-1 text-[10px] opacity-70">
                              (auto-filled)
                            </span>
                          )}
                        </span>
                      )}
                    </div>
                  )}
                  {qty > 0 && (Number(row.total) || Number(row.perUnit)) ? (
                    <div className="mt-2 text-[11px] text-emerald-700 dark:text-emerald-400">
                      {anchor === 'perUnit'
                        ? `${qty} × ৳${fmt(row.perUnit)} = ৳${fmt(row.total)}`
                        : `৳${fmt(row.total)} ÷ ${qty} = ৳${fmt(row.perUnit)} per unit`}
                    </div>
                  ) : null}
                  {/* Landed cost under the row — what gets stored as
                      lot.cost after this row's freight share is folded
                      in. Hidden when no freight is allocated to keep
                      the row compact. */}
                  {(() => {
                    const info = allocation.byKey.get(row.key);
                    if (!info || info.perUnit <= 0) return null;
                    const vendor = Number(row.perUnit) || 0;
                    const landedUnit = vendor + info.perUnit;
                    const landedTotal = landedUnit * qty;
                    return (
                      <div className="mt-1 text-[12px] text-emerald-700 dark:text-emerald-400">
                        Landed{' '}
                        <strong className="text-[14px] font-extrabold">
                          ৳{landedUnit.toFixed(2)}
                        </strong>
                        /unit · total{' '}
                        <strong className="text-[14px] font-extrabold">
                          ৳{fmt(landedTotal)}
                        </strong>
                        <span className="ml-1 text-[11px] font-normal text-slate-500 dark:text-slate-400">
                          (+৳{info.perUnit.toFixed(2)} freight
                          {Number(row.productWeight) > 0
                            ? `, ${row.productWeight}kg`
                            : ''}
                          )
                        </span>
                      </div>
                    );
                  })()}
                </div>
              );
            })}
            <button
              onClick={addRow}
              className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-slate-300 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Plus size={13} />
              Add another product
            </button>
          </div>

          {/* Common fields */}
          <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
            <div className="mb-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">
              Applied to every row
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Effective from
                </label>
                <input
                  type="date"
                  value={common.receivedAt}
                  onChange={(e) =>
                    setCommon((c) => ({ ...c, receivedAt: e.target.value }))
                  }
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Shipping method
                </label>
                <select
                  value={common.shippingMethod}
                  onChange={(e) =>
                    setCommon((c) => ({ ...c, shippingMethod: e.target.value }))
                  }
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  {SHIPPING_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500"
                  title="The freight cost for the whole shipment. Distributed by quantity across rows and stored on each stock entry for landed-cost analytics."
                >
                  Total shipping cost (৳)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={shippingCost}
                  onChange={(e) => setShippingCost(e.target.value)}
                  placeholder="e.g. 1500"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                />
              </div>
            </div>
            <div className="mt-3">
              <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Notes
              </label>
              <textarea
                rows={2}
                value={common.notes}
                onChange={(e) =>
                  setCommon((c) => ({ ...c, notes: e.target.value }))
                }
                placeholder="Supplier, invoice number, any context…"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              />
            </div>
          </div>

          {/* Summary */}
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300">
            <div className="flex items-center justify-between">
              <span className="font-semibold uppercase tracking-wider text-[10px]">
                Summary
              </span>
              <span className="font-mono font-semibold">
                {validRows.length} valid row{validRows.length === 1 ? '' : 's'} · {sumQty} units · ৳ {fmt(grandTotal)} total
              </span>
            </div>
            {shippingNum > 0 && validRows.length > 0 && (
              <div className="mt-2 rounded-lg border border-emerald-300/50 bg-white/50 px-2.5 py-2 text-[11px] text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300">
                <div className="font-semibold">
                  Shipping ৳{fmt(shippingNum)} split{' '}
                  <span className="underline decoration-emerald-500/40">
                    {allocation.method === 'weight'
                      ? 'by product weight'
                      : 'by quantity'}
                  </span>
                  {allocation.method === 'quantity' &&
                    validRows.some(
                      (r) => !Number(r.productWeight),
                    ) && (
                      <span className="ml-1 font-normal text-amber-700 dark:text-amber-400">
                        (fallback — some products have no weight set)
                      </span>
                    )}{' '}
                  and folded into each stock entry's per-unit cost (landed):
                </div>
                <ul className="mt-1 space-y-0.5 pl-1 font-mono text-[10px]">
                  {validRows.map((r) => {
                    const info = allocation.byKey.get(r.key);
                    if (!info) return null;
                    const denomLabel =
                      allocation.method === 'weight'
                        ? `${Number(r.productWeight).toFixed(2)}kg × ${r.quantity}`
                        : `${r.quantity}u`;
                    const vendorPerUnit = Number(r.perUnit) || 0;
                    const productName =
                      productMap[r.productId]?.name || `#${r.productId}`;
                    return (
                      <li key={r.key}>
                        <span className="text-emerald-700/80 dark:text-emerald-400/80">
                          {productName} ({denomLabel}):
                        </span>{' '}
                        ৳{info.share.toFixed(2)} freight = ৳
                        {info.perUnit.toFixed(2)}/unit ·{' '}
                        <span className="text-emerald-900 dark:text-emerald-200">
                          landed ৳
                          {(vendorPerUnit + info.perUnit).toFixed(2)}/unit
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
            <div className="mt-1 text-[11px] text-emerald-700/80 dark:text-emerald-400/80">
              On save, WordPress stock will be increased for each product by its row quantity.
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50/60 px-5 py-3 dark:border-slate-800 dark:bg-slate-900/40">
          <button
            onClick={onClose}
            disabled={busy}
            className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-white dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            onClick={save}
            disabled={!canSave}
            className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-emerald-500 to-teal-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:from-emerald-600 hover:to-teal-700 disabled:opacity-50"
          >
            {busy ? <Spinner size={13} /> : <Save size={13} />}
            Save {validRows.length} stock entr{validRows.length === 1 ? 'y' : 'ies'}
          </button>
        </div>
      </div>
    </div>
  );
}
