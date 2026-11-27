import { useEffect, useMemo, useState } from 'react';
import {
  Save,
  X,
  PackageCheck,
  Calculator,
  ChevronDown,
  ChevronRight,
  Trash2,
  Plus,
  Pencil,
  FileText,
  CalendarDays,
  CircleDollarSign,
  CircleSlash,
  CheckCircle2,
} from 'lucide-react';
import clsx from 'clsx';
import Spinner from './Spinner.jsx';
import { receivePurchaseOrder, resolveAssetUrl } from '../api/client.js';
import { useToast } from './Toast.jsx';

const TRACKING_STAGES = [
  { value: 'pending', label: 'Pending' },
  { value: 'ordered', label: 'Ordered' },
  { value: 'shipping', label: 'Shipping' },
  { value: 'on_warehouse', label: 'On warehouse' },
  { value: 'delivered', label: 'Delivered' },
];

const PAYMENT_OPTIONS = [
  {
    id: 'full_paid',
    label: 'Full paid',
    desc: 'Entire PO total paid.',
    Icon: CheckCircle2,
    accent: 'emerald',
  },
  {
    id: 'partial_paid',
    label: 'Partially paid',
    desc: 'Some portion paid.',
    Icon: CircleDollarSign,
    accent: 'amber',
  },
  {
    id: 'not_paid',
    label: 'Not paid',
    desc: 'Nothing paid yet.',
    Icon: CircleSlash,
    accent: 'rose',
  },
];

const SHIPPING_OPTIONS = [
  { value: '', label: '—' },
  { value: 'air', label: 'Air' },
  { value: 'ship', label: 'Sea' },
  { value: 'land', label: 'Land' },
  { value: 'other', label: 'Other' },
];

const fmt = (n) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(
    Number(n) || 0,
  );

/**
 * Convert an approved PO's line items into cost lots. Each PO item becomes
 * one row pre-filled with its remaining quantity and unit cost. The user
 * can edit qty/cost or uncheck rows they don't want to receive yet.
 *
 * After save the backend creates lots, bumps WP stock, and closes / moves
 * the PO into Receiving depending on whether everything was received.
 */
export default function ReceivePOAsLotsModal({ open, po, onClose, onReceived }) {
  const toast = useToast();
  const [common, setCommon] = useState({
    receivedAt: new Date().toISOString().slice(0, 10),
    shippingMethod: '',
    notes: '',
    // Editable override of the PO's shipping cost. Defaults to what the
    // PO has on file at open time, but the operator can change it here
    // if the final carrier invoice differs from what was estimated when
    // the PO was created. The override goes back to the server, which
    // uses it for THIS receive's freight allocation AND updates the
    // PO's stored shippingCost so future partial-receives + the PO
    // total stay in sync.
    shippingCost: '',
  });
  const [rows, setRows] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  // PO-edit overlay — every field on the edit-side drawer is editable
  // here too. Pre-populated from the PO at open time; only the fields
  // the operator actually changes are sent back, so a no-op receive
  // doesn't quietly overwrite anything. Each piece toggles its panel
  // open via the `*Open` state so the modal stays focused on the
  // receive table by default.
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [itemsOpen, setItemsOpen] = useState(false);
  const [vendorNameDraft, setVendorNameDraft] = useState('');
  const [discountAmount, setDiscountAmount] = useState('');
  const [paymentStatus, setPaymentStatus] = useState('full_paid');
  const [partialPaidAmount, setPartialPaidAmount] = useState('');
  const [orderDate, setOrderDate] = useState('');
  const [expectedArrivalDate, setExpectedArrivalDate] = useState('');
  const [trackingStage, setTrackingStage] = useState('pending');
  // Editable line items snapshot — mirrors po.items shape. Lets the
  // operator correct a wrong unit cost / qty / weight discovered at
  // receive time without a separate hop into the PO drawer. The
  // remaining qty in the receive table is computed from THIS list so
  // edits flow through naturally.
  const [items, setItems] = useState([]);
  // Track which fields the operator actually touched so the PATCH
  // body stays minimal. Sending only-changed-keys also keeps the
  // audit log diff focused on real edits.
  const [touched, setTouched] = useState(() => new Set());
  const markTouched = (key) =>
    setTouched((s) => {
      if (s.has(key)) return s;
      const next = new Set(s);
      next.add(key);
      return next;
    });

  // Build a row per PO item with the remaining quantity prefilled.
  // Reads off the PO snapshot at open time; edits the operator makes
  // to `items` (via the Line items panel below) re-flow into the
  // receive rows through `syncReceiveRowsToItems` so the remaining
  // qty stays accurate.
  const initialRows = useMemo(() => {
    if (!po?.items) return [];
    return po.items.map((it) => {
      const remaining = Math.max(
        0,
        Number(it.quantity) - Number(it.quantityReceived || 0),
      );
      return {
        itemId: it._id || it.id,
        productId: it.productId,
        productName: it.productName,
        productSku: it.productSku,
        productImage: it.productImage,
        productWeight: Number(it.productWeight) || 0,
        variationId: it.variationId || null,
        orderedQty: Number(it.quantity),
        alreadyReceived: Number(it.quantityReceived || 0),
        remaining,
        include: remaining > 0,
        quantity: remaining,
        cost: Number(it.unitCost),
      };
    });
  }, [po]);

  // Whenever the editable items list changes (operator typed in the
  // Line items panel), re-key the receive rows so each row's
  // orderedQty / cost / weight reflect the latest edit. Preserves
  // the operator's current receive-side checkbox state + typed-in
  // quantity so the receive table doesn't fully reset on every
  // keystroke in the line-items panel.
  useEffect(() => {
    if (!items.length) return;
    setRows((prev) => {
      const prevById = new Map(prev.map((r) => [r.itemId, r]));
      return items.map((it) => {
        const id = it._id;
        const prevRow = prevById.get(id);
        const alreadyReceived = Number(it.quantityReceived || 0);
        const remaining = Math.max(
          0,
          Number(it.quantity) - alreadyReceived,
        );
        // Keep the operator's input intact when possible, but clamp
        // the typed quantity to the new remaining so a reduced
        // ordered qty can't leave the receive table over-receiving.
        const typedQty = prevRow ? Number(prevRow.quantity) || 0 : remaining;
        const clampedQty = Math.min(remaining, typedQty);
        return {
          itemId: id,
          productId: it.productId,
          productName: it.productName,
          productSku: it.productSku,
          productImage: it.productImage,
          productWeight: Number(it.productWeight) || 0,
          variationId: it.variationId || null,
          orderedQty: Number(it.quantity),
          alreadyReceived,
          remaining,
          include: prevRow ? prevRow.include && remaining > 0 : remaining > 0,
          quantity: clampedQty,
          cost:
            prevRow && prevRow.cost !== '' && prevRow.cost !== undefined
              ? prevRow.cost
              : Number(it.unitCost) || 0,
        };
      });
    });
  }, [items]);

  useEffect(() => {
    if (!open) return;
    setRows(initialRows);
    setCommon({
      receivedAt: new Date().toISOString().slice(0, 10),
      shippingMethod: '',
      notes: `Received from PO ${po?.poNumber || ''}`.trim(),
      shippingCost: po?.shippingCost != null ? String(po.shippingCost) : '',
    });
    // Hydrate the PO-edit overlay from the live PO so the operator
    // sees the same values they'd see in the edit drawer.
    setVendorNameDraft(po?.vendorName || '');
    setDiscountAmount(
      po?.discountAmount != null ? String(po.discountAmount) : '',
    );
    setPaymentStatus(po?.paymentStatus || 'full_paid');
    setPartialPaidAmount(
      po?.partialPaidAmount != null ? String(po.partialPaidAmount) : '',
    );
    setOrderDate(po?.orderDate ? String(po.orderDate).slice(0, 10) : '');
    setExpectedArrivalDate(
      po?.expectedArrivalDate
        ? String(po.expectedArrivalDate).slice(0, 10)
        : '',
    );
    setTrackingStage(po?.trackingStage || 'pending');
    setItems(
      Array.isArray(po?.items)
        ? po.items.map((it) => ({
            _id: it._id || it.id,
            productId: it.productId,
            variationId: it.variationId || null,
            productName: it.productName || '',
            productSku: it.productSku || '',
            productImage: it.productImage || '',
            productWeight: Number(it.productWeight) || 0,
            quantity: Number(it.quantity) || 0,
            quantityReceived: Number(it.quantityReceived) || 0,
            unitCost: Number(it.unitCost) || 0,
          }))
        : [],
    );
    setTouched(new Set());
    setDetailsOpen(false);
    setItemsOpen(false);
    setError(null);
  }, [open, initialRows, po?.id, po?.poNumber]);

  if (!open) return null;

  const setRow = (itemId, patch) =>
    setRows((rs) =>
      rs.map((r) => (r.itemId === itemId ? { ...r, ...patch } : r)),
    );

  const validRows = rows.filter(
    (r) =>
      r.include &&
      Number(r.quantity) > 0 &&
      Number(r.quantity) <= r.remaining &&
      Number.isFinite(Number(r.cost)) &&
      Number(r.cost) >= 0,
  );
  const totalUnits = validRows.reduce(
    (s, r) => s + Number(r.quantity || 0),
    0,
  );
  const totalCost = validRows.reduce(
    (s, r) => s + Number(r.quantity || 0) * Number(r.cost || 0),
    0,
  );

  // ── PO shipping → per-row freight allocation ──────────────────────
  // Mirrors the server's allocateShippingShares: weight-share when
  // EVERY receiving row carries productWeight > 0, qty-share otherwise.
  // Result keyed by itemId so the table can show landed unit cost +
  // landed line total per row without re-deriving on every render.
  //
  // Shipping figure used here is the operator's override input if
  // they typed one, otherwise the PO's stored shippingCost. The
  // empty-string default from the form coerces to 0 — operators who
  // explicitly want zero freight on this receive can clear the field.
  const poShipping = (() => {
    const typed = common.shippingCost;
    if (typed === '' || typed == null) {
      return Number(po?.shippingCost) || 0;
    }
    const n = Number(typed);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  })();
  const allocation = (() => {
    const out = { byItemId: new Map(), method: 'quantity' };
    if (poShipping <= 0 || validRows.length === 0) return out;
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
      const share = (num / denom) * poShipping;
      const perUnit =
        Number(r.quantity) > 0 ? share / Number(r.quantity) : 0;
      out.byItemId.set(r.itemId, { share, perUnit });
    }
    out.method = allWeighted ? 'weight' : 'quantity';
    return out;
  })();
  const fullyReceiving = validRows.length > 0 && rows.every((r) => {
    // After this receipt, would every PO item end up fully received?
    const incremental =
      r.include && Number(r.quantity) > 0 ? Number(r.quantity) : 0;
    return r.alreadyReceived + incremental >= r.orderedQty;
  });

  const canSave = validRows.length > 0 && !busy;

  const save = async () => {
    if (!canSave) {
      setError('Add at least one row with a quantity ≥ 1 and a cost ≥ 0.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      // Build the PO-edit overlay from the `touched` set so a no-op
      // receive doesn't accidentally rewrite anything. Each key is
      // only included when the operator actually changed it.
      const editOverlay = {};
      if (touched.has('vendorName')) {
        editOverlay.vendorName = vendorNameDraft.trim();
      }
      if (touched.has('discountAmount')) {
        editOverlay.discountAmount = Number(discountAmount) || 0;
      }
      if (touched.has('paymentStatus') || touched.has('partialPaidAmount')) {
        editOverlay.paymentStatus = paymentStatus;
        editOverlay.partialPaidAmount =
          paymentStatus === 'partial_paid'
            ? Number(partialPaidAmount) || 0
            : 0;
      }
      if (touched.has('orderDate')) {
        editOverlay.orderDate = orderDate || null;
      }
      if (touched.has('expectedArrivalDate')) {
        editOverlay.expectedArrivalDate = expectedArrivalDate || null;
      }
      if (touched.has('trackingStage')) {
        editOverlay.trackingStage = trackingStage;
      }
      if (touched.has('items')) {
        // Strip client-only fields (quantityReceived is server-managed)
        // and send the same shape the PO controller's normaliseItems
        // expects.
        editOverlay.items = items
          .filter((it) => it.productId && Number(it.quantity) > 0)
          .map((it) => ({
            productId: it.productId,
            variationId: it.variationId || null,
            productName: it.productName,
            productSku: it.productSku,
            productImage: it.productImage,
            productWeight: Number(it.productWeight) || 0,
            quantity: Number(it.quantity),
            unitCost: Number(it.unitCost),
          }));
      }

      const result = await receivePurchaseOrder(po.id, {
        rows: validRows.map((r) => ({
          itemId: r.itemId,
          quantity: Number(r.quantity),
          cost: Number(r.cost),
        })),
        receivedAt: common.receivedAt,
        shippingMethod: common.shippingMethod || null,
        notes: common.notes,
        // Only send the override when the operator typed a value.
        // Empty string → undefined → backend keeps the PO's saved
        // shippingCost unchanged.
        ...(common.shippingCost !== '' && {
          shippingCost: Number(common.shippingCost) || 0,
        }),
        ...editOverlay,
      });
      const okStock = (result.stockResults || []).filter((s) => !s.error)
        .length;
      const failStock = (result.stockResults || []).filter((s) => s.error)
        .length;
      toast.success(
        `1 stock entry · ${result.lotsCreated} product${result.lotsCreated === 1 ? '' : 's'} · stock updated for ${okStock}${failStock ? ` · ${failStock} failed` : ''}${result.closed ? ' · PO closed' : ''}`,
        { title: 'Received into stock' },
      );
      onReceived?.(result.po);
      onClose?.();
    } catch (e) {
      const msg = e.response?.data?.error || e.message;
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[55] flex items-center justify-center px-4 py-8">
      <div
        className="absolute inset-0 bg-slate-950/40 backdrop-blur-sm"
        onClick={onClose}
      />
      <div className="relative flex max-h-full w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-950">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3 dark:border-slate-800">
          <div>
            <div className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
              <PackageCheck size={16} className="text-emerald-600" />
              Receive into stocks
            </div>
            <div className="text-[11px] text-slate-500">
              {po?.poNumber} · {po?.vendorName || 'No vendor'} · Each row
              creates a stock entry and increases WordPress stock.
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={busy}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-50 dark:hover:bg-slate-800"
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

          {/* PO-edit panel — collapsible. Same set of fields as the
              edit drawer so corrections found at receive time can be
              applied in-place. The receive table below reads the
              edited values via the `items` state, so a change here
              flows into the receive math too. */}
          <CollapsiblePanel
            open={detailsOpen}
            onToggle={() => setDetailsOpen((v) => !v)}
            icon={<Pencil size={12} />}
            title="Edit PO details"
            subtitle="Vendor, dates, tracking, discount, payment status"
            count={
              [
                'vendorName',
                'discountAmount',
                'paymentStatus',
                'partialPaidAmount',
                'orderDate',
                'expectedArrivalDate',
                'trackingStage',
              ].filter((k) => touched.has(k)).length
            }
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <FieldLabel>Vendor name</FieldLabel>
                <input
                  value={vendorNameDraft}
                  onChange={(e) => {
                    setVendorNameDraft(e.target.value);
                    markTouched('vendorName');
                  }}
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <FieldLabel>Discount (৳)</FieldLabel>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={discountAmount}
                  onChange={(e) => {
                    setDiscountAmount(e.target.value);
                    markTouched('discountAmount');
                  }}
                  placeholder="0"
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="sm:col-span-2">
                <FieldLabel>Payment status</FieldLabel>
                <div className="grid grid-cols-3 gap-2">
                  {PAYMENT_OPTIONS.map((opt) => {
                    const active = paymentStatus === opt.id;
                    const Icon = opt.Icon;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setPaymentStatus(opt.id);
                          markTouched('paymentStatus');
                          if (opt.id !== 'partial_paid') {
                            setPartialPaidAmount('');
                          }
                        }}
                        className={clsx(
                          'relative flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left transition',
                          active
                            ? `border-transparent ring-2 ring-${opt.accent}-500 bg-${opt.accent}-50 dark:bg-${opt.accent}-950/30`
                            : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900',
                        )}
                      >
                        <Icon
                          size={14}
                          className={clsx(
                            'shrink-0',
                            active
                              ? `text-${opt.accent}-500`
                              : 'text-slate-400',
                          )}
                        />
                        <span
                          className={clsx(
                            'flex-1 text-xs font-semibold',
                            active
                              ? `text-${opt.accent}-700 dark:text-${opt.accent}-300`
                              : 'text-slate-700 dark:text-slate-200',
                          )}
                        >
                          {opt.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {paymentStatus === 'partial_paid' && (
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={partialPaidAmount}
                    onChange={(e) => {
                      setPartialPaidAmount(e.target.value);
                      markTouched('partialPaidAmount');
                    }}
                    placeholder="Amount paid so far (৳)"
                    className="mt-2 h-9 w-full rounded-lg border border-amber-300 bg-amber-50/40 px-3 text-sm dark:border-amber-700/60 dark:bg-amber-950/20 dark:text-slate-100"
                  />
                )}
              </div>
              <div>
                <FieldLabel>Order date</FieldLabel>
                <input
                  type="date"
                  value={orderDate}
                  onChange={(e) => {
                    setOrderDate(e.target.value);
                    markTouched('orderDate');
                  }}
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <FieldLabel>Expected arrival</FieldLabel>
                <input
                  type="date"
                  value={expectedArrivalDate}
                  onChange={(e) => {
                    setExpectedArrivalDate(e.target.value);
                    markTouched('expectedArrivalDate');
                  }}
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <FieldLabel>Tracking stage</FieldLabel>
                <select
                  value={trackingStage}
                  onChange={(e) => {
                    setTrackingStage(e.target.value);
                    markTouched('trackingStage');
                  }}
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  {TRACKING_STAGES.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </CollapsiblePanel>

          {/* Line items panel — collapsible. Edit ordered qty, unit
              cost, and weight per line; remove lines entirely. New
              line items (un-ordered products discovered at receive
              time) aren't supported here on purpose — for that the
              operator should add the line via the full PO edit
              drawer first so the product picker can resolve it. */}
          <CollapsiblePanel
            open={itemsOpen}
            onToggle={() => setItemsOpen((v) => !v)}
            icon={<FileText size={12} />}
            title="Edit line items"
            subtitle={`${items.length} item${items.length === 1 ? '' : 's'} on this PO`}
            count={touched.has('items') ? 1 : 0}
          >
            <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-left text-[10px] uppercase tracking-wider text-slate-500 dark:bg-slate-900/60 dark:text-slate-400">
                  <tr>
                    <th className="px-2 py-1.5">Product</th>
                    <th className="px-2 py-1.5 w-20 text-center">Qty</th>
                    <th className="px-2 py-1.5 w-24">Unit cost (৳)</th>
                    <th className="px-2 py-1.5 w-20">Weight (kg)</th>
                    <th className="px-2 py-1.5 w-10"></th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((it, idx) => (
                    <tr
                      key={it._id || idx}
                      className="border-t border-slate-100 dark:border-slate-800"
                    >
                      <td className="px-2 py-1.5">
                        <div className="flex items-center gap-1.5">
                          {it.productImage ? (
                            <img
                              src={resolveAssetUrl(it.productImage)}
                              alt=""
                              className="h-6 w-6 shrink-0 rounded object-cover"
                            />
                          ) : (
                            <div className="h-6 w-6 shrink-0 rounded bg-slate-100 dark:bg-slate-800" />
                          )}
                          <div className="min-w-0">
                            <div className="truncate font-medium text-slate-700 dark:text-slate-200">
                              {it.productName || '(unnamed)'}
                            </div>
                            {it.productSku && (
                              <div className="truncate text-[10px] text-slate-500">
                                {it.productSku}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="number"
                          min={it.quantityReceived || 0}
                          step="1"
                          value={it.quantity}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            setItems((arr) =>
                              arr.map((x, i) =>
                                i === idx ? { ...x, quantity: v } : x,
                              ),
                            );
                            markTouched('items');
                          }}
                          className="h-7 w-full rounded border border-slate-200 bg-white px-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                        {it.quantityReceived > 0 && (
                          <div className="mt-0.5 text-[10px] text-slate-500">
                            already got {it.quantityReceived}
                          </div>
                        )}
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={it.unitCost}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            setItems((arr) =>
                              arr.map((x, i) =>
                                i === idx ? { ...x, unitCost: v } : x,
                              ),
                            );
                            markTouched('items');
                          }}
                          className="h-7 w-full rounded border border-slate-200 bg-white px-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={it.productWeight}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            setItems((arr) =>
                              arr.map((x, i) =>
                                i === idx ? { ...x, productWeight: v } : x,
                              ),
                            );
                            markTouched('items');
                          }}
                          className="h-7 w-full rounded border border-slate-200 bg-white px-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                      </td>
                      <td className="px-2 py-1.5 text-center">
                        <button
                          type="button"
                          onClick={() => {
                            if (it.quantityReceived > 0) {
                              setError(
                                "Can't remove a line that's already been partially received.",
                              );
                              return;
                            }
                            setItems((arr) => arr.filter((_, i) => i !== idx));
                            markTouched('items');
                          }}
                          disabled={items.length === 1}
                          title={
                            items.length === 1
                              ? 'A PO needs at least one line'
                              : 'Remove this line'
                          }
                          className="rounded p-1 text-rose-500 hover:bg-rose-50 disabled:opacity-30 dark:hover:bg-rose-950/30"
                        >
                          <Trash2 size={11} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="border-t border-slate-100 px-3 py-1.5 text-[10px] italic text-slate-500 dark:border-slate-800">
                To add a new product line, use the full edit drawer (the
                product picker lives there). Here you can correct
                quantities, unit cost, weight, or drop unused lines.
              </p>
            </div>
          </CollapsiblePanel>

          {/* Rows */}
          <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-[10px] uppercase tracking-wider text-slate-500 dark:bg-slate-900/60 dark:text-slate-400">
                <tr>
                  <th className="px-3 py-2 w-8"></th>
                  <th className="px-3 py-2">Product</th>
                  <th className="px-3 py-2 w-24 text-center">Ordered</th>
                  <th className="px-3 py-2 w-24 text-center">Already</th>
                  <th className="px-3 py-2 w-24">Receive</th>
                  <th className="px-3 py-2 w-28">Unit cost</th>
                  <th className="px-3 py-2 w-24 text-right">Line total</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const disabled = r.remaining === 0;
                  // Per-row freight share — only set for INCLUDED rows
                  // with qty > 0 (i.e. validRows). Unchecked rows or
                  // rows with qty 0 get no freight (matches backend).
                  const freightInfo = allocation.byItemId.get(r.itemId);
                  const freightPerUnit = freightInfo
                    ? freightInfo.perUnit
                    : 0;
                  // Landed values shown in the table. Operator edits
                  // are treated as landed → back-computed to vendor
                  // before storing in r.cost (what's sent to backend).
                  const vendorCost = Number(r.cost) || 0;
                  const landedUnit = +(vendorCost + freightPerUnit).toFixed(2);
                  const landedTotal = +(landedUnit * Number(r.quantity || 0)).toFixed(2);
                  return (
                    <tr
                      key={r.itemId}
                      className={`border-t border-slate-100 dark:border-slate-800 ${disabled ? 'opacity-50' : ''}`}
                    >
                      <td className="px-3 py-2">
                        <input
                          type="checkbox"
                          checked={r.include}
                          disabled={disabled}
                          onChange={(e) =>
                            setRow(r.itemId, { include: e.target.checked })
                          }
                          className="h-4 w-4 cursor-pointer accent-emerald-600"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-2">
                          {r.productImage ? (
                            <img
                              src={resolveAssetUrl(r.productImage)}
                              alt=""
                              className="h-8 w-8 shrink-0 rounded object-cover ring-1 ring-slate-200 dark:ring-slate-700"
                            />
                          ) : (
                            <div className="h-8 w-8 shrink-0 rounded bg-slate-100 dark:bg-slate-800" />
                          )}
                          <div className="min-w-0">
                            <div className="truncate text-xs font-medium text-slate-900 dark:text-white">
                              {r.productName}
                            </div>
                            {r.productSku && (
                              <div className="truncate text-[10px] text-slate-500">
                                {r.productSku}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2 text-center text-xs text-slate-600 dark:text-slate-400">
                        {r.orderedQty}
                      </td>
                      <td className="px-3 py-2 text-center text-xs text-slate-600 dark:text-slate-400">
                        {r.alreadyReceived}
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="number"
                          min="0"
                          max={r.remaining}
                          step="1"
                          value={r.quantity}
                          disabled={!r.include || disabled}
                          onChange={(e) =>
                            setRow(r.itemId, { quantity: e.target.value })
                          }
                          className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={r.cost}
                          title="Per-unit cost as quoted by the vendor"
                          disabled={!r.include || disabled}
                          onChange={(e) =>
                            setRow(r.itemId, { cost: e.target.value })
                          }
                          className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                        {/* Landed cost under the input — what gets
                            written to lot.cost after the backend folds
                            in this row's freight share. Hidden when no
                            freight is allocated to keep the cell tidy. */}
                        {freightPerUnit > 0 && r.include && (
                          <div className="mt-0.5 text-[11px] leading-tight text-emerald-700 dark:text-emerald-400">
                            Landed{' '}
                            <strong className="text-[13px] font-extrabold">
                              ৳{landedUnit.toFixed(2)}
                            </strong>
                            <span className="ml-1 text-[10px] font-normal text-slate-500 dark:text-slate-400">
                              (+৳{freightPerUnit.toFixed(2)} freight
                              {Number(r.productWeight) > 0
                                ? `, ${r.productWeight}kg`
                                : ''}
                              )
                            </span>
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-xs text-slate-700 dark:text-slate-300">
                        <div>
                          ৳{' '}
                          {fmt(
                            r.include && r.quantity
                              ? Number(r.quantity) * vendorCost
                              : 0,
                          )}
                        </div>
                        {freightPerUnit > 0 && r.include && r.quantity > 0 && (
                          <div className="mt-0.5 text-[11px] text-emerald-700 dark:text-emerald-400">
                            Landed{' '}
                            <strong className="text-[13px] font-extrabold">
                              ৳{fmt(landedTotal)}
                            </strong>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Common fields */}
          <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
            <div className="mb-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">
              Applied to every new lot
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Received on
                </label>
                <input
                  type="date"
                  value={common.receivedAt}
                  onChange={(e) =>
                    setCommon((c) => ({ ...c, receivedAt: e.target.value }))
                  }
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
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
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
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
                  title="Override the PO's shipping cost if the actual freight paid was different. The new figure is used to allocate landed cost across the lots, AND saved back to the PO."
                >
                  Shipping cost (৳)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder={
                    po?.shippingCost != null
                      ? String(po.shippingCost)
                      : '0'
                  }
                  value={common.shippingCost}
                  onChange={(e) =>
                    setCommon((c) => ({ ...c, shippingCost: e.target.value }))
                  }
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                {/* Hint when override differs from PO's stored value
                    so the operator notices they're about to change the
                    PO's saved shipping cost. */}
                {common.shippingCost !== '' &&
                  Number(common.shippingCost) !==
                    Number(po?.shippingCost || 0) && (
                    <div className="mt-0.5 text-[10px] text-amber-700 dark:text-amber-400">
                      Was ৳{fmt(Number(po?.shippingCost) || 0)} on the PO —
                      will be updated to ৳
                      {fmt(Number(common.shippingCost) || 0)}.
                    </div>
                  )}
              </div>
            </div>
            <div className="mt-3">
              <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Notes
              </label>
              <input
                value={common.notes}
                onChange={(e) =>
                  setCommon((c) => ({ ...c, notes: e.target.value }))
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          {/* Summary — items total, PO shipping (auto-included), grand
              total. The PO's recorded shipping cost gets distributed by
              quantity across each line on save, so the Manage Stocks
              page reflects true landed cost. */}
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300">
            <div className="flex items-center justify-between gap-2 font-semibold">
              <div className="flex items-center gap-2">
                <Calculator size={12} />
                <span>
                  1 stock entry · {validRows.length} product
                  {validRows.length === 1 ? '' : 's'} · {totalUnits} unit
                  {totalUnits === 1 ? '' : 's'}
                </span>
              </div>
              <span className="font-mono">
                ৳ {fmt(totalCost + (Number(po?.shippingCost) || 0))}
              </span>
            </div>
            {poShipping > 0 && (
              <div className="mt-1.5 flex items-center justify-between text-[11px] text-emerald-700/80 dark:text-emerald-400/80">
                <span>
                  Items ৳{fmt(totalCost)} + PO shipping ৳{fmt(poShipping)}
                  {totalUnits > 0 && (
                    <span className="opacity-70">
                      {' '}
                      (≈ ৳{fmt(poShipping / totalUnits)}/unit avg)
                    </span>
                  )}
                </span>
                <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-700 ring-1 ring-emerald-500/30 dark:text-emerald-300">
                  Auto
                </span>
              </div>
            )}
            {/* Explicit allocation method + per-row freight breakdown.
                Spells out exactly how the ৳N PO shipping gets split
                across the rows being received so the operator can
                reconcile the table values without doing the math
                themselves. */}
            {poShipping > 0 && validRows.length > 0 && (
              <div className="mt-2 rounded-lg border border-emerald-300/50 bg-white/50 px-2.5 py-2 text-[11px] text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300">
                <div className="font-semibold">
                  Shipping ৳{fmt(poShipping)} split{' '}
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
                    )}
                  :
                </div>
                <ul className="mt-1 space-y-0.5 pl-1 font-mono text-[10px]">
                  {validRows.map((r) => {
                    const info = allocation.byItemId.get(r.itemId);
                    if (!info) return null;
                    const denomLabel =
                      allocation.method === 'weight'
                        ? `${Number(r.productWeight).toFixed(2)}kg × ${r.quantity}`
                        : `${r.quantity}u`;
                    return (
                      <li key={r.itemId}>
                        <span className="text-emerald-700/80 dark:text-emerald-400/80">
                          {r.productName} ({denomLabel}):
                        </span>{' '}
                        ৳{info.share.toFixed(2)} freight = ৳
                        {info.perUnit.toFixed(2)}/unit ·{' '}
                        <span className="text-emerald-900 dark:text-emerald-200">
                          landed ৳
                          {(Number(r.cost) + info.perUnit).toFixed(2)}/unit
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
            <div className="mt-1.5 text-[11px] text-emerald-700/80 dark:text-emerald-400/80">
              All {validRows.length} product
              {validRows.length === 1 ? '' : 's'} are grouped into a single
              stock entry.
              {poShipping > 0
                ? ` Shipping is folded into each lot's per-unit cost (landed cost).`
                : ''}{' '}
              WordPress stock is increased per product. The PO will move to{' '}
              <strong>
                {fullyReceiving ? 'Closed · Delivered' : 'Receiving · On warehouse'}
              </strong>
              .
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50/60 px-5 py-3 dark:border-slate-800 dark:bg-slate-900/40">
          <button
            onClick={onClose}
            disabled={busy}
            className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-white disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            onClick={save}
            disabled={!canSave}
            className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-emerald-500 to-teal-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:from-emerald-600 hover:to-teal-700 disabled:opacity-50"
          >
            {busy ? <Spinner size={13} /> : <Save size={13} />}
            Receive as 1 stock entry ({validRows.length} product
            {validRows.length === 1 ? '' : 's'})
          </button>
        </div>
      </div>
    </div>
  );
}

// Collapsible panel with a left-aligned chevron, icon, title and
// optional pill that counts how many fields inside got touched. The
// pill helps the operator notice they're about to send overrides
// even when the panel is collapsed.
function CollapsiblePanel({
  open,
  onToggle,
  icon,
  title,
  subtitle,
  count = 0,
  children,
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700">
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center gap-2 bg-slate-50 px-3 py-2 text-left transition hover:bg-slate-100 dark:bg-slate-900/60 dark:hover:bg-slate-800"
      >
        {open ? (
          <ChevronDown size={12} className="text-slate-500" />
        ) : (
          <ChevronRight size={12} className="text-slate-500" />
        )}
        <span className="flex h-5 w-5 items-center justify-center rounded text-slate-500">
          {icon}
        </span>
        <div className="flex-1">
          <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
            {title}
          </div>
          {subtitle && (
            <div className="text-[10px] text-slate-500">{subtitle}</div>
          )}
        </div>
        {count > 0 && (
          <span className="rounded-full bg-amber-500 px-1.5 py-0 text-[10px] font-bold text-white">
            {count} edit{count === 1 ? '' : 's'}
          </span>
        )}
      </button>
      {open && (
        <div className="border-t border-slate-200 p-3 dark:border-slate-700">
          {children}
        </div>
      )}
    </div>
  );
}

function FieldLabel({ children }) {
  return (
    <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
      {children}
    </label>
  );
}
