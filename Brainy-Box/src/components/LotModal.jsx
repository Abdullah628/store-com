import { useEffect, useMemo, useState } from 'react';
import { Save, X } from 'lucide-react';
import Spinner from './Spinner.jsx';
import {
  createCostLot,
  updateCostLot,
  fetchProductVariations,
} from '../api/client.js';
import SearchableSelect from './SearchableSelect.jsx';

const SHIPPING_OPTIONS = [
  { value: '', label: '—' },
  { value: 'air', label: 'Air' },
  { value: 'ship', label: 'Sea' },
  { value: 'land', label: 'Land' },
  { value: 'other', label: 'Other' },
];

const fmt = (n) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(n ?? 0);

/**
 * Shared edit/create modal for cost lots. Used by both:
 *   - the Cost Lots Manager inside ProductDrawer (productId is fixed)
 *   - the standalone Lot Management page (productId is picked from `products`)
 *
 * Props:
 *   - lot              existing lot for edit, null for create
 *   - productId        if provided, locks the lot to that product (no picker)
 *   - productType      'simple' | 'variable' — drives variation picker visibility
 *   - products         [{ id, name, sku, type }] for the picker (create flow only)
 *   - previousPerUnit  prior cost-lot's per-unit price for this product —
 *                      auto-fills the Per-unit field on create when empty so
 *                      the operator doesn't have to re-type the last cost.
 *   - sellingPrice     product's current sale / list price, shown as a hint.
 */
export default function LotModal({
  open,
  lot,
  productId,
  productType,
  products,
  previousPerUnit,
  sellingPrice,
  onClose,
  onSaved,
  toast,
}) {
  const isEdit = !!lot?.id;
  const fixedProductId = productId || lot?.productId || null;

  const initial = () => {
    let receivedAt = new Date().toISOString().slice(0, 10);
    if (lot?.receivedAt) {
      try {
        // Accept both ISO strings and Date objects without crashing.
        receivedAt = new Date(lot.receivedAt).toISOString().slice(0, 10);
      } catch {
        // Fall back to today if the value is malformed.
      }
    }
    // When creating a brand-new entry, seed per-unit from the prior lot's
    // cost so the operator doesn't have to re-type the last buying price.
    // Edit flow always uses the lot's own stored values.
    const isCreate = !lot?.id;
    const seedPerUnit = isCreate && Number(previousPerUnit) > 0
      ? Number(previousPerUnit)
      : null;
    return {
      pickedProductId: fixedProductId || '',
      totalPrice:
        lot?.cost != null && lot?.quantity
          ? Number(lot.cost) * Number(lot.quantity)
          : '',
      perUnit:
        lot?.cost != null
          ? Number(lot.cost)
          : seedPerUnit != null
            ? seedPerUnit
            : '',
      quantity: lot?.quantity ?? '',
      // `lastEdited` tracks which of total / per-unit the operator typed
      // most recently, so changes to quantity recompute the OTHER field.
      // Mark as 'perUnit' anchor if we auto-seeded so a later qty edit
      // computes the total correctly.
      lastEdited: seedPerUnit != null ? 'perUnit' : 'total',
      shippingMethod: lot?.shippingMethod || '',
      shippingCost: lot?.shippingCost ?? '',
      receivedAt,
      notes: lot?.notes || '',
      variationId: lot?.variationId || '',
    };
  };

  // Bidirectional total ↔ per-unit recompute. Type either field, the
  // other auto-fills from the quantity. Editing quantity recomputes
  // whichever field is NOT the "anchor".
  const setField = (field, value) => {
    setForm((f) => {
      const next = { ...f, [field]: value };
      const qty = Number(field === 'quantity' ? value : next.quantity) || 0;
      if (field === 'totalPrice') {
        next.lastEdited = 'total';
        next.perUnit =
          qty > 0 && value !== '' ? +(Number(value) / qty).toFixed(4) : '';
      } else if (field === 'perUnit') {
        next.lastEdited = 'perUnit';
        next.totalPrice =
          qty > 0 && value !== '' ? +(Number(value) * qty).toFixed(2) : '';
      } else if (field === 'quantity') {
        if (next.lastEdited === 'perUnit' && next.perUnit !== '') {
          next.totalPrice =
            qty > 0 ? +(Number(next.perUnit) * qty).toFixed(2) : '';
        } else if (next.totalPrice !== '') {
          next.perUnit =
            qty > 0 ? +(Number(next.totalPrice) / qty).toFixed(4) : '';
        }
      }
      return next;
    });
  };

  const [form, setForm] = useState(initial);
  const [variations, setVariations] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  // Effective product info for the form. If productId is fixed, it wins;
  // otherwise we resolve from the picker selection.
  const effectiveProductId = fixedProductId || Number(form.pickedProductId) || null;
  const effectiveProductType = useMemo(() => {
    if (productType) return productType;
    if (!products || !effectiveProductId) return 'simple';
    const p = products.find((x) => Number(x.id) === Number(effectiveProductId));
    return p?.type || 'simple';
  }, [productType, products, effectiveProductId]);

  useEffect(() => {
    if (!open) return;
    setForm(initial());
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, lot, fixedProductId, previousPerUnit]);

  // Load variations whenever the effective product changes (and is variable).
  useEffect(() => {
    if (!open || !effectiveProductId) {
      setVariations([]);
      return;
    }
    if (effectiveProductType === 'variable') {
      fetchProductVariations(effectiveProductId)
        .then(setVariations)
        .catch(() => setVariations([]));
    } else {
      setVariations([]);
    }
  }, [open, effectiveProductId, effectiveProductType]);

  // All hooks must run before the open-gate early return below — moving this
  // useMemo above kept React from getting an unstable hook count between
  // open/closed renders ("Rendered fewer hooks than expected").
  const productOptions = useMemo(
    () =>
      (products || []).map((p) => ({
        value: p.id,
        label: `${p.name}${p.sku ? ` · ${p.sku}` : ''}`,
      })),
    [products],
  );

  if (!open) return null;

  const totalNum = Number(form.totalPrice);
  const qtyNum = Number(form.quantity);
  const shippingNum = Number(form.shippingCost) || 0;
  const perUnit =
    Number.isFinite(totalNum) && qtyNum > 0 ? totalNum / qtyNum : null;
  const grandTotal = (Number.isFinite(totalNum) ? totalNum : 0) + shippingNum;
  const canSave =
    !!effectiveProductId &&
    Number.isFinite(totalNum) &&
    totalNum >= 0 &&
    Number.isFinite(qtyNum) &&
    qtyNum > 0;

  const save = async () => {
    if (!canSave) {
      setError('Product, total price, and quantity (>0) are required');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      // Fold shipping into the per-unit `cost` so the stored value
      // reflects LANDED cost — matches the PO receive + MultiLotModal
      // behaviour. shippingCost stored as 0 because the freight has
      // been absorbed into `cost`; non-zero would risk double-counting
      // when downstream surfaces (FIFO, dashboard, Lots aggregates)
      // read lot.cost directly.
      const landedPerUnit =
        qtyNum > 0
          ? +(perUnit + shippingNum / qtyNum).toFixed(4)
          : perUnit;
      const payload = {
        productId: effectiveProductId,
        cost: landedPerUnit,
        quantity: qtyNum,
        shippingMethod: form.shippingMethod || null,
        shippingCost: 0,
        receivedAt: form.receivedAt,
        notes: form.notes,
        variationId: form.variationId ? Number(form.variationId) : null,
      };
      if (isEdit) {
        if (!lot?.id) {
          throw new Error('Lot id is missing — cannot save changes.');
        }
        await updateCostLot(lot.id, payload);
        toast?.success('Stock entry updated');
      } else {
        const result = await createCostLot(payload);
        if (result?.stockUpdate) {
          toast?.success(
            `Stock: ${result.stockUpdate.from} → ${result.stockUpdate.to} (+${result.stockUpdate.added})`,
            { title: 'Stock added · WordPress stock updated' },
          );
        } else if (result?.stockUpdateError) {
          toast?.info(
            `Stock saved but couldn't push the stock update to WordPress: ${result.stockUpdateError}`,
            { title: 'Stock update skipped' },
          );
        } else {
          toast?.success('Stock entry added');
        }
      }
      onSaved?.();
      onClose?.();
    } catch (e) {
      const msg = e.response?.data?.error || e.message;
      setError(msg);
      toast?.error(msg, {
        title: isEdit ? 'Could not update stock entry' : 'Could not create stock entry',
      });
    } finally {
      setBusy(false);
    }
  };

  const showProductPicker = !fixedProductId && !!products;

  return (
    <div className="fixed inset-0 z-[55] flex items-center justify-center px-4">
      <div
        className="absolute inset-0 bg-slate-950/40 backdrop-blur-sm"
        onClick={onClose}
      />
      <div className="relative w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-950">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3 dark:border-slate-800">
          <div className="text-base font-bold text-slate-900 dark:text-white">
            {isEdit ? 'Edit stock entry' : 'New stock entry'}
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X size={16} />
          </button>
        </div>
        <div className="space-y-3 px-5 py-4">
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
              {error}
            </div>
          )}

          {showProductPicker && (
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-500">
                Product
              </label>
              <SearchableSelect
                options={productOptions}
                value={form.pickedProductId}
                onChange={(v) =>
                  setForm((f) => ({ ...f, pickedProductId: v, variationId: '' }))
                }
                placeholder={`Search ${productOptions.length} products…`}
              />
            </div>
          )}

          {/* Price reference card — selling price comes from the product's
              current WooCommerce sale/list price; previous buy is the most
              recent stock entry's per-unit. Per-unit below auto-seeds from
              previousPerUnit on a fresh create. */}
          {!isEdit &&
            ((Number(sellingPrice) > 0) ||
              Number(previousPerUnit) > 0) && (
              <div className="rounded-lg border border-indigo-200 bg-indigo-50/60 p-2.5 text-[11px] text-indigo-800 dark:border-indigo-900/60 dark:bg-indigo-950/30 dark:text-indigo-300">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  {Number(sellingPrice) > 0 && (
                    <span>
                      <span className="font-semibold uppercase tracking-wider text-[9px] opacity-70">
                        Selling
                      </span>{' '}
                      <span className="font-mono font-bold">
                        ৳{fmt(Number(sellingPrice))}
                      </span>
                    </span>
                  )}
                  {Number(previousPerUnit) > 0 && (
                    <span>
                      <span className="font-semibold uppercase tracking-wider text-[9px] opacity-70">
                        Last buy
                      </span>{' '}
                      <span className="font-mono font-bold">
                        ৳{fmt(Number(previousPerUnit))}
                      </span>
                      <span className="ml-1 text-[10px] opacity-70">
                        (auto-filled into Per-unit)
                      </span>
                    </span>
                  )}
                </div>
              </div>
            )}

          {/* Qty + Per-unit + Total. Per-unit and Total are bidirectionally
              synced — type either and the other auto-fills from quantity.
              Editing quantity recomputes whichever field wasn't the
              "anchor" (the last one the operator typed into). */}
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-500">
                Quantity received
              </label>
              <input
                type="number"
                min="1"
                step="1"
                required
                value={form.quantity}
                onChange={(e) => setField('quantity', e.target.value)}
                placeholder="e.g. 200"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-500">
                Per unit (৳)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={form.perUnit}
                onChange={(e) => setField('perUnit', e.target.value)}
                placeholder="auto"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-500">
                Total (৳)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={form.totalPrice}
                onChange={(e) => setField('totalPrice', e.target.value)}
                placeholder="auto"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              />
            </div>
          </div>

          {/* Shipping cost — added on top of the items total to show the
              true shipment grand total. Stored on the stock entry's
              shippingCost field for landed-cost analytics. */}
          <div>
            <label
              className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-500"
              title="The freight cost for this shipment. Added on top of the items total."
            >
              Total shipping cost (৳)
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={form.shippingCost}
              onChange={(e) =>
                setForm((f) => ({ ...f, shippingCost: e.target.value }))
              }
              placeholder="0"
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            />
          </div>

          {/* Grand total — auto-calculated from items + shipping.
              Surfaces the landed per-unit so the operator can verify
              the value that will be saved to lot.cost. */}
          {(() => {
            const landedPerUnit =
              qtyNum > 0
                ? +(
                    (perUnit || 0) +
                    shippingNum / qtyNum
                  ).toFixed(2)
                : null;
            return (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300">
                <div className="flex items-center justify-between">
                  <span className="font-semibold uppercase tracking-wider text-[10px]">
                    Shipment total
                  </span>
                  <span className="font-mono text-base font-bold">
                    ৳ {fmt(grandTotal)}
                  </span>
                </div>
                <div className="mt-1 text-[10px] opacity-80">
                  items ৳{fmt(Number.isFinite(totalNum) ? totalNum : 0)} +
                  shipping ৳{fmt(shippingNum)}
                  {perUnit != null &&
                    ` · vendor ৳${fmt(perUnit)}/unit`}
                </div>
                {landedPerUnit != null && shippingNum > 0 && (
                  <div className="mt-1 text-[11px] font-semibold">
                    Landed cost saved as ৳{fmt(landedPerUnit)}/unit
                    <span className="ml-1 opacity-70">
                      (vendor + ৳{fmt(shippingNum / qtyNum)} freight)
                    </span>
                  </div>
                )}
              </div>
            );
          })()}
          {!isEdit && qtyNum > 0 && !form.variationId && effectiveProductId && (
            <div className="rounded-lg border border-sky-200 bg-sky-50/60 p-3 text-[11px] text-sky-800 dark:border-sky-900/60 dark:bg-sky-950/30 dark:text-sky-300">
              <span className="font-semibold">
                WordPress stock will increase by {qtyNum} units
              </span>{' '}
              once you save (current stock + {qtyNum} = new stock).
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-500">
                Effective from
              </label>
              <input
                type="date"
                value={form.receivedAt}
                onChange={(e) =>
                  setForm((f) => ({ ...f, receivedAt: e.target.value }))
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-500">
                Shipping method
              </label>
              <select
                value={form.shippingMethod}
                onChange={(e) =>
                  setForm((f) => ({ ...f, shippingMethod: e.target.value }))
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
          </div>
          {effectiveProductType === 'variable' && variations.length > 0 && (
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-500">
                Variation
              </label>
              <select
                value={form.variationId}
                onChange={(e) =>
                  setForm((f) => ({ ...f, variationId: e.target.value }))
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <option value="">All variations (parent)</option>
                {variations.map((v) => (
                  <option key={v.id} value={v.id}>
                    {(v.attributes || [])
                      .map((a) => a.option)
                      .filter(Boolean)
                      .join(' · ') || `#${v.id}`}{' '}
                    {v.sku ? `(${v.sku})` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-500">
              Notes
            </label>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="Supplier, batch, color, anything memorable…"
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            />
          </div>
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-3 dark:border-slate-800">
          <button
            onClick={onClose}
            disabled={busy}
            className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            onClick={save}
            disabled={busy || !canSave}
            className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-emerald-500 to-teal-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:from-emerald-600 hover:to-teal-700 disabled:opacity-50"
          >
            {busy ? <Spinner size={13} /> : <Save size={13} />}
            {isEdit ? 'Save changes' : 'Add stock'}
          </button>
        </div>
      </div>
    </div>
  );
}
