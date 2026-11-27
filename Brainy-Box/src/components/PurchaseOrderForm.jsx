import { useEffect, useMemo, useState } from 'react';
import {
  X,
  Plus,
  Trash2,
  Save,
  Send,
  Upload,
  FileText,
  Image as ImageIcon,
  Search,
  TrendingDown,
  CheckCircle2,
  Circle,
  CircleDollarSign,
  CircleSlash,
} from 'lucide-react';
import ForecastPickerModal from './ForecastPickerModal.jsx';
import ImageLightbox from './ImageLightbox.jsx';
import { useAuth } from '../hooks/useAuth.jsx';
import {
  fetchVendors,
  fetchProducts,
  fetchAllCostLots,
  fetchBusinessValue,
  createPurchaseOrder,
  updatePurchaseOrder,
  submitPurchaseOrder,
  uploadPurchaseOrderDoc,
  deletePurchaseOrderDoc,
  resolveAssetUrl,
} from '../api/client.js';
import clsx from 'clsx';
import Spinner from './Spinner.jsx';
import { useToast } from './Toast.jsx';
import { useDialog } from './Dialog.jsx';

const fmt = (n) =>
  new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(
    Number(n) || 0,
  );

function emptyItem() {
  return {
    productId: null,
    productName: '',
    productSku: '',
    productImage: '',
    // Cached at line creation so receive-time freight allocation can
    // use weight-share without a fresh round-trip to WooCommerce.
    // Falls back to qty-share at receive time when any line is 0.
    productWeight: 0,
    quantity: 1,
    unitCost: 0,
    lineTotal: 0,
    // UX-only: which side did the user last edit, so we know whether to
    // recompute lineTotal from unitCost or unitCost from lineTotal.
    lastEdited: 'unit',
  };
}

export default function PurchaseOrderForm({
  po,
  prefillItems = null,
  prefillTitle = null,
  onClose,
  onSaved,
}) {
  const editing = !!po?.id;
  const { user } = useAuth();
  // STRICT owner — master/owner only. A true owner edits in place; a
  // manager's edit on an already-submitted PO triggers re-approval.
  const isTrueOwner = ['master', 'owner'].includes(user?.role);
  // Manager+ — allowed to EDIT a PO at any status. Their edits to a
  // submitted/approved PO send it back to Pending for the owner to
  // re-approve (enforced by the backend).
  const isManager = ['master', 'owner', 'manager'].includes(user?.role);
  // POs in the draft/rejected lifecycle stage get the "Save draft + Submit
  // for approval" footer. Later-stage edits get a single "Save changes"
  // button instead — submit makes no sense on already-approved orders.
  const isDraftPhase =
    !editing || ['draft', 'rejected'].includes(po?.status);
  // Whether form fields are unlocked. Anyone manager-or-above may edit
  // at any status; the re-approval consequence is handled on save.
  const isDraft = isDraftPhase || isManager;
  // A non-owner editing a submitted/approved PO will bounce it back for
  // approval — surfaced in the footer copy below.
  const editTriggersReapproval =
    editing &&
    !isTrueOwner &&
    ['pending', 'approved', 'receiving', 'closed'].includes(po?.status);

  const toast = useToast();
  const dialog = useDialog();

  const [vendors, setVendors] = useState([]);
  const [products, setProducts] = useState([]);
  const [productsLoading, setProductsLoading] = useState(true);
  // productId → latest cost-lot per-unit price. Used to auto-fill unit
  // costs when an item is added (forecast pick, manual pick, prefill).
  // Falls back to the legacy _wc_cog_cost meta when no lot exists yet.
  const [buyingPriceMap, setBuyingPriceMap] = useState({});
  const [vendorMode, setVendorMode] = useState(po?.vendorId ? 'pick' : 'pick');
  const [vendorId, setVendorId] = useState(po?.vendorId || '');
  const [vendorName, setVendorName] = useState(po?.vendorName || '');
  const [items, setItems] = useState(() => {
    if (po?.items?.length) {
      return po.items.map((it) => ({ ...it, lastEdited: 'unit' }));
    }
    if (prefillItems?.length) {
      return prefillItems.map((it) => ({
        ...it,
        lineTotal: +(Number(it.unitCost || 0) * Number(it.quantity || 0)).toFixed(2),
        lastEdited: 'unit',
      }));
    }
    return [emptyItem()];
  });
  const [shippingCost, setShippingCost] = useState(po?.shippingCost || 0);
  // Vendor discount — operator can type in either the amount or the
  // percentage and the other mirrors. The AMOUNT is the source of
  // truth (matches the schema field); percentage is computed from
  // it on every render so the two can never drift.
  const [discountAmount, setDiscountAmount] = useState(
    po?.discountAmount != null ? String(po.discountAmount) : '',
  );
  // Payment status — 'full_paid' (default) | 'partial_paid' | 'not_paid'.
  // Drives the in-transit calculation on the Finance page: only money
  // the operator has actually paid out is treated as in-transit; the
  // rest remains as available cash.
  const [paymentStatus, setPaymentStatus] = useState(
    po?.paymentStatus || 'full_paid',
  );
  const [partialPaidAmount, setPartialPaidAmount] = useState(
    po?.partialPaidAmount != null ? String(po.partialPaidAmount) : '',
  );
  const [notes, setNotes] = useState(po?.notes || '');
  // Tracking — optional. orderDate auto-flips trackingStage on its day.
  const toDateInput = (d) =>
    d ? new Date(d).toISOString().slice(0, 10) : '';
  const [orderDate, setOrderDate] = useState(toDateInput(po?.orderDate));
  const [expectedArrivalDate, setExpectedArrivalDate] = useState(
    toDateInput(po?.expectedArrivalDate),
  );
  const [trackingStage, setTrackingStage] = useState(
    po?.trackingStage || 'pending',
  );
  const [busy, setBusy] = useState(null); // 'save' | 'submit' | 'upload'
  const [poId, setPoId] = useState(po?.id || null);
  const [documents, setDocuments] = useState(po?.documents || []);
  const [forecastOpen, setForecastOpen] = useState(false);
  const [lightboxSrc, setLightboxSrc] = useState(null);
  // Cash on bank — surfaced in the totals block so the operator can
  // see whether the PO they're drafting fits inside available cash.
  // Same number the Finance page calls "Capital Balance".
  const [cashOnBank, setCashOnBank] = useState(null);

  useEffect(() => {
    fetchBusinessValue()
      .then((bv) => {
        if (bv?.breakdown?.capitalBalance != null) {
          setCashOnBank(bv.breakdown.capitalBalance);
        }
      })
      .catch(() => {});
  }, []);

  // Resolve a product's last-known buying price. Prefers the most recent
  // cost lot (the "Manage Stocks" data), falls back to legacy WooCommerce
  // _wc_cog_cost meta so projects that haven't migrated still get a
  // reasonable prefill. Returns 0 if neither is set.
  const resolveBuyPrice = (productId, product) => {
    const lotCost = Number(buyingPriceMap[productId]);
    if (lotCost > 0) return lotCost;
    const metaCost = Number(
      product?.meta_data?.find((m) => m.key === '_wc_cog_cost')?.value,
    );
    return metaCost > 0 ? metaCost : 0;
  };

  // Merge picks (from forecast modal) into items. Existing rows for the
  // same productId get their quantity bumped to MAX(current, recommended).
  // First empty row gets reused so the form doesn't grow with stale blanks.
  const mergeForecastPicks = (picks) => {
    if (!picks?.length) return;
    setItems((arr) => {
      let next = [...arr];
      // Drop a single empty placeholder row if it's the only one.
      if (next.length === 1 && !next[0].productId) {
        next = [];
      }
      for (const p of picks) {
        const existingIdx = next.findIndex(
          (it) => it.productId && String(it.productId) === String(p.productId),
        );
        // Pull unit cost from the latest cost lot, falling back to the
        // legacy _wc_cog_cost meta.
        const product = products.find((x) => String(x.id) === String(p.productId));
        const lookupCost = resolveBuyPrice(p.productId, product);

        if (existingIdx >= 0) {
          const it = next[existingIdx];
          const qty = Math.max(Number(it.quantity) || 0, Number(p.quantity) || 0);
          const unit = Number(it.unitCost) || lookupCost || 0;
          next[existingIdx] = {
            ...it,
            quantity: qty,
            unitCost: unit,
            lineTotal: +(qty * unit).toFixed(2),
            lastEdited: 'unit',
          };
        } else {
          const qty = Number(p.quantity) || 0;
          const w = product ? Number(product.weight) : 0;
          next.push({
            productId: p.productId,
            productName: p.productName,
            productSku: p.productSku || '',
            productImage: p.productImage || '',
            productWeight: Number.isFinite(w) && w > 0 ? w : 0,
            quantity: qty,
            unitCost: lookupCost,
            lineTotal: +(qty * lookupCost).toFixed(2),
            lastEdited: 'unit',
          });
        }
      }
      return next.length ? next : [emptyItem()];
    });
  };

  useEffect(() => {
    fetchVendors({ activeOnly: 'true' })
      .then((r) => setVendors(r.items || []))
      .catch(() => {});
    // Load products + every cost lot in parallel. Build a "latest buying
    // price per product" map so manual picks, forecast picks, and prefill
    // rows all auto-fill from the same source.
    Promise.all([
      fetchProducts().catch(() => ({ items: [] })),
      fetchAllCostLots().catch(() => ({ items: [] })),
    ])
      .then(([prodRes, lotsRes]) => {
        const list = prodRes.items || prodRes || [];
        setProducts(list);
        const buy = {};
        for (const lot of lotsRes.items || []) {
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
        // For prefill rows that came in with unitCost = 0, look up the
        // latest cost lot (then fall back to _wc_cog_cost meta) so the
        // manager isn't typing it from scratch.
        if (prefillItems?.length) {
          setItems((arr) =>
            arr.map((it) => {
              if (Number(it.unitCost) > 0) return it;
              const p = list.find(
                (x) => String(x.id) === String(it.productId),
              );
              const cost =
                Number(flat[it.productId]) ||
                Number(
                  p?.meta_data?.find((m) => m.key === '_wc_cog_cost')?.value,
                ) ||
                0;
              if (cost <= 0) return it;
              const qty = Number(it.quantity) || 0;
              return {
                ...it,
                unitCost: cost,
                lineTotal: +(qty * cost).toFixed(2),
                lastEdited: 'unit',
              };
            }),
          );
        }
      })
      .finally(() => setProductsLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Per-line freight allocation mirroring the server's
  // `allocateShippingShares`. Result per line is the freight cost that
  // belongs to that line (rounded to 4dp for display precision). When
  // EVERY line has productWeight > 0 we split by weight×qty; otherwise
  // we fall back to qty-share. Used to:
  //   · display landed per-unit (= unitCost + freightPerUnit) in the
  //     PER-UNIT column so the operator sees the all-in price
  //   · display landed total (= landed unit × qty) in the TOTAL column
  //   · back-compute the stored vendor `unitCost` when the operator
  //     edits either column (typed value − freightPerUnit = vendor cost)
  const freightPerLine = useMemo(() => {
    const out = items.map(() => 0);
    const ship = Number(shippingCost) || 0;
    const live = items
      .map((it, idx) => ({
        idx,
        qty: Number(it.quantity) || 0,
        weight: Number(it.productWeight) || 0,
      }))
      .filter((r) => r.qty > 0);
    if (ship <= 0 || live.length === 0) return out;
    const allWeighted = live.every((r) => r.weight > 0);
    const denom = allWeighted
      ? live.reduce((s, r) => s + r.weight * r.qty, 0)
      : live.reduce((s, r) => s + r.qty, 0);
    if (denom <= 0) return out;
    for (const r of live) {
      const num = allWeighted ? r.weight * r.qty : r.qty;
      out[r.idx] = (num / denom) * ship;
    }
    return out;
  }, [items, shippingCost]);

  // Per-line freight per UNIT. The PER-UNIT input shows `unitCost +
  // freightPerUnit`, so freightPerUnit = lineFreight / quantity.
  const freightPerUnit = useMemo(
    () =>
      items.map((it, i) => {
        const q = Number(it.quantity) || 0;
        return q > 0 ? freightPerLine[i] / q : 0;
      }),
    [items, freightPerLine],
  );

  // Vendor discount allocated per LINE using the same weight-share →
  // qty-share rule as shipping, then divided by qty for per-unit.
  // Mirrors the backend's receive-time allocation so the form's
  // landed-cost preview matches the lot that will be created.
  const discountPerLine = useMemo(() => {
    const out = items.map(() => 0);
    const disc = Math.max(
      0,
      Math.min(
        Number(discountAmount) || 0,
        items.reduce(
          (s, it) =>
            s + Number(it.unitCost || 0) * Number(it.quantity || 0),
          0,
        ) + (Number(shippingCost) || 0),
      ),
    );
    if (disc <= 0) return out;
    const live = items
      .map((it, idx) => ({
        idx,
        qty: Number(it.quantity) || 0,
        weight: Number(it.productWeight) || 0,
      }))
      .filter((r) => r.qty > 0);
    if (live.length === 0) return out;
    const allWeighted = live.every((r) => r.weight > 0);
    const denom = allWeighted
      ? live.reduce((s, r) => s + r.weight * r.qty, 0)
      : live.reduce((s, r) => s + r.qty, 0);
    if (denom <= 0) return out;
    for (const r of live) {
      const num = allWeighted ? r.weight * r.qty : r.qty;
      out[r.idx] = (num / denom) * disc;
    }
    return out;
  }, [items, shippingCost, discountAmount]);

  const discountPerUnit = useMemo(
    () =>
      items.map((it, i) => {
        const q = Number(it.quantity) || 0;
        return q > 0 ? discountPerLine[i] / q : 0;
      }),
    [items, discountPerLine],
  );

  const totals = useMemo(() => {
    // Subtotal here is the sum of VENDOR costs (what the operator
    // typed into PER-UNIT × qty). Adding shippingCost then
    // subtracting the vendor discount gives the grand total — same
    // number the server's recalc() produces.
    const sub = items.reduce(
      (s, it) => s + Number(it.unitCost || 0) * Number(it.quantity || 0),
      0,
    );
    const ship = Number(shippingCost) || 0;
    const priced = sub + ship;
    const discount = Math.max(
      0,
      Math.min(Number(discountAmount) || 0, priced),
    );
    return {
      subtotal: sub,
      discount,
      total: priced - discount,
    };
  }, [items, shippingCost, discountAmount]);

  const updateItem = (idx, patch) => {
    setItems((arr) =>
      arr.map((it, i) => {
        if (i !== idx) return it;
        const next = { ...it, ...patch };
        const qty = Number(next.quantity) || 0;
        const unit = Number(next.unitCost) || 0;
        const total = Number(next.lineTotal) || 0;

        if (patch.lineTotal !== undefined) {
          next.lastEdited = 'total';
          next.unitCost = qty > 0 ? +(total / qty).toFixed(2) : 0;
        } else if (
          patch.unitCost !== undefined ||
          patch.quantity !== undefined
        ) {
          next.lastEdited = 'unit';
          next.lineTotal = +(qty * unit).toFixed(2);
        }
        return next;
      }),
    );
  };

  const addItem = () => setItems((arr) => [...arr, emptyItem()]);
  const removeItem = (idx) =>
    setItems((arr) => (arr.length === 1 ? arr : arr.filter((_, i) => i !== idx)));

  const pickProduct = (idx, productId) => {
    const p = products.find((x) => String(x.id) === String(productId));
    if (!p) return;
    // WC's product.weight is a string in the configured weight unit
    // (typically kg). Coerce here so missing / non-numeric ("") values
    // land as 0 — that 0 propagates to the receive flow, which falls
    // back to qty-share allocation when any line is unweighted.
    const w = Number(p.weight);
    updateItem(idx, {
      productId: p.id,
      productName: p.name,
      productSku: p.sku || '',
      productImage: p.images?.[0]?.src || '',
      productWeight: Number.isFinite(w) && w > 0 ? w : 0,
      // Pre-fill from the latest cost lot (Manage Stocks data), falling
      // back to the legacy _wc_cog_cost meta. Manager can override.
      unitCost: resolveBuyPrice(p.id, p),
    });
  };

  const buildPayload = () => ({
    vendorId: vendorId || null,
    vendorName: vendorMode === 'create' ? vendorName.trim() : '',
    items: items
      .filter((it) => it.productId && it.quantity > 0)
      .map((it) => ({
        productId: it.productId,
        variationId: it.variationId || null,
        productName: it.productName,
        productSku: it.productSku,
        productImage: it.productImage,
        productWeight: Number(it.productWeight) || 0,
        quantity: Number(it.quantity),
        unitCost: Number(it.unitCost),
      })),
    shippingCost: Number(shippingCost) || 0,
    discountAmount: Number(discountAmount) || 0,
    paymentStatus,
    partialPaidAmount:
      paymentStatus === 'partial_paid' ? Number(partialPaidAmount) || 0 : 0,
    notes,
    orderDate: orderDate || null,
    expectedArrivalDate: expectedArrivalDate || null,
    trackingStage,
  });

  const validate = () => {
    if (!vendorId && !vendorName.trim()) {
      toast.error('Pick a vendor or type a new vendor name');
      return false;
    }
    const valid = items.filter((it) => it.productId && it.quantity > 0);
    if (valid.length === 0) {
      toast.error('Add at least one product');
      return false;
    }
    return true;
  };

  const ensurePO = async ({ submit = false } = {}) => {
    if (!validate()) return null;
    if (poId) {
      const updated = await updatePurchaseOrder(poId, buildPayload());
      return updated;
    }
    const created = await createPurchaseOrder({
      ...buildPayload(),
      submit: submit && documents.length === 0, // if submitting with no docs, do it inline
    });
    setPoId(created.id);
    return created;
  };

  const onSaveDraft = async () => {
    setBusy('save');
    try {
      const out = await ensurePO();
      if (out) {
        // When a manager edit triggered the re-approval reset, the
        // backend includes `_reset.cleanup` in the response — surface
        // exactly which side-effects ran so the editor knows the lots
        // / stock were rolled back and that re-approval is needed.
        if (out._reset?.triggered) {
          const c = out._reset.cleanup || {};
          const parts = [
            `${out.poNumber} reset to Pending — needs re-approval`,
          ];
          if (c.lotsRemoved) parts.push(`${c.lotsRemoved} lot(s) removed`);
          if (c.stockReversals?.length) {
            parts.push(
              `stock reversed on ${c.stockReversals.length} product(s)`,
            );
          }
          toast.success(parts.join(' · '));
        } else {
          toast.success(`Saved as ${out.poNumber}`);
        }
        onSaved?.(out);
      }
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setBusy(null);
    }
  };

  const onSubmitForApproval = async () => {
    setBusy('submit');
    try {
      let out = await ensurePO({ submit: true });
      if (!out) return;
      // If we already had an ID, the create call didn't auto-submit, so call
      // the submit endpoint explicitly.
      if (out.status === 'draft') {
        out = await submitPurchaseOrder(out.id);
      }
      toast.success(`${out.poNumber} submitted for approval`);
      onSaved?.(out);
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setBusy(null);
    }
  };

  const onUploadFiles = async (fileList) => {
    if (!fileList?.length) return;
    // Need a saved draft to attach files to.
    let id = poId;
    if (!id) {
      try {
        const created = await ensurePO();
        if (!created) return;
        id = created.id;
      } catch (e) {
        toast.error(e.response?.data?.error || e.message);
        return;
      }
    }
    setBusy('upload');
    try {
      let updated;
      for (const f of fileList) {
        updated = await uploadPurchaseOrderDoc(id, f);
      }
      if (updated) setDocuments(updated.documents || []);
      toast.success(`${fileList.length} file(s) attached`);
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setBusy(null);
    }
  };

  const onDeleteDoc = async (docId) => {
    const ok = await dialog.confirm({
      title: 'Remove this attachment?',
      message: 'This deletes the file from the PO permanently.',
      variant: 'danger',
      confirmLabel: 'Remove',
    });
    if (!ok) return;
    try {
      const updated = await deletePurchaseOrderDoc(poId, docId);
      setDocuments(updated.documents || []);
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex">
      <div className="absolute inset-0 bg-slate-950/40 backdrop-blur-sm" onClick={onClose} />
      <div className="relative ml-auto flex h-full w-full max-w-3xl flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200/70 bg-white/80 px-5 py-4 backdrop-blur-xl dark:border-slate-800/70 dark:bg-slate-950/80">
          <div>
            <div className="text-lg font-bold text-slate-900 dark:text-white">
              {editing
                ? `Edit ${po.poNumber}`
                : prefillTitle || 'New purchase request'}
            </div>
            <div className="text-xs text-slate-500">
              {prefillItems?.length
                ? `${prefillItems.length} product${prefillItems.length === 1 ? '' : 's'} pre-filled from stock forecast — edit, remove, or add as needed.`
                : isDraftPhase
                  ? "Add products, then save as draft or submit for the owner's approval."
                  : editTriggersReapproval
                    ? "Your edits need the owner's approval — this PO will be set to Pending until it's re-approved."
                    : `Owner edit on ${po?.status} PO — changes save in place without re-submitting.`}
            </div>
          </div>
          <button onClick={onClose} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5">
          {/* Vendor */}
          <Section title="Vendor">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <select
                value={vendorMode === 'pick' ? vendorId : '__new__'}
                onChange={(e) => {
                  if (e.target.value === '__new__') {
                    setVendorMode('create');
                    setVendorId('');
                  } else {
                    setVendorMode('pick');
                    setVendorId(e.target.value);
                    setVendorName('');
                  }
                }}
                className="h-9 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                disabled={!isDraft}
              >
                <option value="">— pick vendor —</option>
                {vendors.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
                <option value="__new__">+ Add new vendor</option>
              </select>
              {vendorMode === 'create' && (
                <input
                  value={vendorName}
                  onChange={(e) => setVendorName(e.target.value)}
                  placeholder="New vendor name"
                  className="h-9 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  disabled={!isDraft}
                />
              )}
            </div>
          </Section>

          {/* Items */}
          <Section
            title="Items"
            right={
              isDraft && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setForecastOpen(true)}
                    title="Auto-add products that need restocking based on sales rate"
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
                  >
                    <TrendingDown size={12} />
                    Add from stock forecast
                  </button>
                  <button
                    type="button"
                    onClick={addItem}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Plus size={12} />
                    Add item
                  </button>
                </div>
              )
            }
          >
            {productsLoading ? (
              <Spinner.Block label="Loading products…" />
            ) : (
              <div className="space-y-2">
                {/* Sticky column legend so the user can read what each
                    numeric input means without per-row labels. */}
                <div className="sticky top-0 z-[1] -mx-2 flex items-center gap-2 rounded-lg bg-slate-50/90 px-2 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 backdrop-blur dark:bg-slate-900/80 dark:text-slate-400">
                  <div className="flex-1 pl-1">Product</div>
                  <div className="grid w-[280px] shrink-0 grid-cols-3 gap-1.5 text-center">
                    <span>Quantity</span>
                    <span>Per-unit ৳</span>
                    <span>Total ৳</span>
                  </div>
                  {/* Spacer matches the trash icon's width when present */}
                  {items.length > 1 && isDraft && <div className="w-9" />}
                </div>
                {items.map((it, idx) => (
                  <ItemRow
                    key={idx}
                    item={it}
                    products={products}
                    buyingPriceMap={buyingPriceMap}
                    disabled={!isDraft}
                    onPick={(pid) => pickProduct(idx, pid)}
                    onChange={(patch) => updateItem(idx, patch)}
                    onRemove={() => removeItem(idx)}
                    onZoomImage={setLightboxSrc}
                    canRemove={items.length > 1 && isDraft}
                    freightPerUnit={freightPerUnit[idx] || 0}
                    discountPerUnit={discountPerUnit[idx] || 0}
                  />
                ))}
              </div>
            )}
          </Section>

          <Section title="Shipping & notes">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Shipping cost (৳)">
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={shippingCost}
                  onChange={(e) => setShippingCost(e.target.value)}
                  disabled={!isDraft}
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </Field>
              {/* Vendor discount — two paired inputs (amount + percent)
                  that mirror each other. The AMOUNT is the source of
                  truth; the percent is computed off the priced portion
                  (subtotal + shipping) on every keystroke so they can
                  never drift. At receive time the discount is allocated
                  across line items the same way shipping is and
                  subtracted from each lot's landed unit cost. */}
              <Field label="Discount">
                {(() => {
                  const priced =
                    (Number(totals.subtotal) || 0) +
                    (Number(shippingCost) || 0);
                  const amt = Number(discountAmount) || 0;
                  const pct = priced > 0 ? (amt / priced) * 100 : 0;
                  const pctDisplay =
                    discountAmount === ''
                      ? ''
                      : pct === 0
                        ? '0'
                        : pct.toFixed(2).replace(/\.?0+$/, '');
                  return (
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          max={priced || undefined}
                          value={discountAmount}
                          onChange={(e) => setDiscountAmount(e.target.value)}
                          disabled={!isDraft}
                          placeholder="0"
                          className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-7 pr-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                        <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                          ৳
                        </span>
                      </div>
                      <div className="relative w-24">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          max="100"
                          value={pctDisplay}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (!Number.isFinite(v) || v <= 0) {
                              setDiscountAmount('');
                              return;
                            }
                            const next = (priced * v) / 100;
                            setDiscountAmount(
                              String(+next.toFixed(2)),
                            );
                          }}
                          disabled={!isDraft || priced <= 0}
                          placeholder="0"
                          className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-2 pr-6 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                          %
                        </span>
                      </div>
                    </div>
                  );
                })()}
              </Field>
            </div>
            {/* Payment status — drives the Finance page's in-transit
                calculation. Three mutually-exclusive radio CARDS so it's
                visually obvious which one is picked (each has a check
                badge + coloured ring when active). Defaults to "Full
                paid" so the pre-feature behaviour is unchanged. */}
            <div className="mt-4" />
            <Field label="Payment status">
              <div
                role="radiogroup"
                aria-label="Payment status"
                className="my-2 grid grid-cols-1 gap-2 sm:grid-cols-3"
              >
                {[
                  {
                    id: 'full_paid',
                    label: 'Full paid',
                    desc: 'Entire PO total paid.',
                    Icon: CheckCircle2,
                    activeRing: 'ring-emerald-500',
                    activeBg: 'bg-emerald-50 dark:bg-emerald-950/30',
                    activeText: 'text-emerald-700 dark:text-emerald-300',
                    activeBadge: 'bg-emerald-500',
                    iconColor: 'text-emerald-500',
                  },
                  {
                    id: 'partial_paid',
                    label: 'Partially paid',
                    desc: 'Some portion paid.',
                    Icon: CircleDollarSign,
                    activeRing: 'ring-amber-500',
                    activeBg: 'bg-amber-50 dark:bg-amber-950/30',
                    activeText: 'text-amber-700 dark:text-amber-300',
                    activeBadge: 'bg-amber-500',
                    iconColor: 'text-amber-500',
                  },
                  {
                    id: 'not_paid',
                    label: 'Not paid',
                    desc: 'Nothing paid yet.',
                    Icon: CircleSlash,
                    activeRing: 'ring-rose-500',
                    activeBg: 'bg-rose-50 dark:bg-rose-950/30',
                    activeText: 'text-rose-700 dark:text-rose-300',
                    activeBadge: 'bg-rose-500',
                    iconColor: 'text-rose-500',
                  },
                ].map((opt) => {
                  const active = paymentStatus === opt.id;
                  const Icon = opt.Icon;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => {
                        if (!isDraft) return;
                        setPaymentStatus(opt.id);
                        if (opt.id !== 'partial_paid') {
                          setPartialPaidAmount('');
                        }
                      }}
                      disabled={!isDraft}
                      className={clsx(
                        'relative flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left transition disabled:opacity-60',
                        active
                          ? clsx(
                              'border-transparent ring-2',
                              opt.activeRing,
                              opt.activeBg,
                            )
                          : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:border-slate-600 dark:hover:bg-slate-800',
                      )}
                    >
                      <Icon
                        className={clsx(
                          'h-4 w-4 shrink-0',
                          active ? opt.iconColor : 'text-slate-400',
                        )}
                      />
                      <span
                        className={clsx(
                          'flex-1 text-xs font-semibold',
                          active
                            ? opt.activeText
                            : 'text-slate-700 dark:text-slate-200',
                        )}
                      >
                        {opt.label}
                      </span>
                      {active && (
                        <CheckCircle2
                          className={clsx('h-4 w-4 shrink-0', opt.iconColor)}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
              {paymentStatus === 'partial_paid' &&
                (() => {
                  // Paired amount + percent inputs, same pattern as
                  // the vendor discount block above. AMOUNT is the
                  // source of truth; percent is computed off the PO
                  // total on every render.
                  const total = Number(totals.total) || 0;
                  const amt = Number(partialPaidAmount) || 0;
                  const pct = total > 0 ? (amt / total) * 100 : 0;
                  const pctDisplay =
                    partialPaidAmount === ''
                      ? ''
                      : pct === 0
                        ? '0'
                        : pct.toFixed(2).replace(/\.?0+$/, '');
                  return (
                    <div className="mt-2">
                      <div className="flex gap-2">
                        <div className="relative flex-1">
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            max={total || undefined}
                            value={partialPaidAmount}
                            onChange={(e) =>
                              setPartialPaidAmount(e.target.value)
                            }
                            disabled={!isDraft}
                            placeholder={`Paid so far — max ${fmt(total)}`}
                            className="h-9 w-full rounded-lg border border-amber-300 bg-amber-50/40 pl-7 pr-3 text-sm dark:border-amber-700/60 dark:bg-amber-950/20 dark:text-slate-100"
                          />
                          <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-amber-600 dark:text-amber-400">
                            ৳
                          </span>
                        </div>
                        <div className="relative w-24">
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            max="100"
                            value={pctDisplay}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              if (!Number.isFinite(v) || v <= 0) {
                                setPartialPaidAmount('');
                                return;
                              }
                              const next = (total * v) / 100;
                              setPartialPaidAmount(
                                String(+next.toFixed(2)),
                              );
                            }}
                            disabled={!isDraft || total <= 0}
                            placeholder="0"
                            className="h-9 w-full rounded-lg border border-amber-300 bg-amber-50/40 pl-2 pr-6 text-sm dark:border-amber-700/60 dark:bg-amber-950/20 dark:text-slate-100"
                          />
                          <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-amber-600 dark:text-amber-400">
                            %
                          </span>
                        </div>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-500">
                        Only this amount counts toward in-transit value
                        on the Finance page. Remaining ৳
                        {fmt(Math.max(0, total - amt))} stays as
                        available cash until paid.
                      </p>
                    </div>
                  );
                })()}
              {paymentStatus === 'not_paid' && (
                <p className="mt-1 text-[11px] text-rose-600 dark:text-rose-400">
                  This PO won't reduce your Capital Balance until you mark
                  some portion as paid.
                </p>
              )}
            </Field>
            <div className="mt-4" />
            <Field label="Notes (optional)">
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={2}
                placeholder="Anything the owner should know before approving…"
                disabled={!isDraft}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </Field>
          </Section>

          <Section title="Tracking">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field label="Order date (when placed with vendor)">
                <input
                  type="date"
                  value={orderDate}
                  onChange={(e) => setOrderDate(e.target.value)}
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </Field>
              <Field label="Expected arrival (ETA)">
                <input
                  type="date"
                  value={expectedArrivalDate}
                  onChange={(e) => setExpectedArrivalDate(e.target.value)}
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </Field>
              <Field label="Current stage">
                <select
                  value={trackingStage}
                  onChange={(e) => setTrackingStage(e.target.value)}
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  <option value="pending">Pending</option>
                  <option value="ordered">Ordered</option>
                  <option value="shipping">Shipping</option>
                  <option value="on_warehouse">On warehouse</option>
                  <option value="delivered">Delivered</option>
                </select>
              </Field>
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              Order date auto-promotes the stage from <strong>Pending</strong> to{' '}
              <strong>Ordered</strong> the day it arrives. You can change the
              stage manually any time.
            </p>
          </Section>

          {/* Documents */}
          <Section
            title="Documents (optional)"
            hint="Optional from your end — the owner will attach the supporting documents (invoice / payment proof) before approving. Up to 15 MB each."
          >
            <DocList
              documents={documents}
              poId={poId}
              onDelete={onDeleteDoc}
              isDraft={isDraft}
            />
            {isDraft && (
              <label className="mt-2 flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-white/30 px-4 py-4 text-xs text-slate-500 hover:bg-white/60 dark:border-slate-700 dark:bg-slate-900/30 dark:text-slate-400 dark:hover:bg-slate-900/60">
                {busy === 'upload' ? (
                  <Spinner size={14} />
                ) : (
                  <Upload size={14} />
                )}
                <span>Click to upload — image or PDF</span>
                <input
                  type="file"
                  multiple
                  accept="image/*,application/pdf"
                  className="hidden"
                  onChange={(e) => onUploadFiles(Array.from(e.target.files || []))}
                />
              </label>
            )}
          </Section>

          {/* Totals */}
          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/60 p-3 text-sm dark:border-slate-800 dark:bg-slate-900/40">
            <div className="flex items-center justify-between text-slate-700 dark:text-slate-300">
              <span>Subtotal</span>
              <span>৳ {fmt(totals.subtotal)}</span>
            </div>
            <div className="flex items-center justify-between text-slate-700 dark:text-slate-300">
              <span>Shipping</span>
              <span>৳ {fmt(shippingCost)}</span>
            </div>
            {Number(totals.discount) > 0 && (
              <div className="flex items-center justify-between text-emerald-700 dark:text-emerald-400">
                <span>Discount</span>
                <span>− ৳ {fmt(totals.discount)}</span>
              </div>
            )}
            <div className="mt-1 flex items-center justify-between border-t border-slate-200 pt-1 text-base font-bold text-slate-900 dark:border-slate-700 dark:text-white">
              <span>Total</span>
              <span>৳ {fmt(totals.total)}</span>
            </div>
            {/* Cash on Bank — operator-defined Capital Balance. Coloured
                red if this PO's total would exceed available cash, so
                the operator notices before submitting. */}
            {typeof cashOnBank === 'number' && (
              <div
                className={clsx(
                  'mt-2 flex items-center justify-between border-t border-dashed border-slate-300 pt-2 text-xs font-semibold dark:border-slate-700',
                  totals.total > cashOnBank
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-emerald-700 dark:text-emerald-400',
                )}
              >
                <span className="flex items-center gap-1.5">
                  Capital Balance (Current cash balance)
                  {totals.total > cashOnBank && (
                    <span
                      className="rounded-md bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider"
                      title="This PO's total exceeds available cash on bank"
                    >
                      Over budget
                    </span>
                  )}
                </span>
                <span>৳ {fmt(cashOnBank)}</span>
              </div>
            )}
          </div>
        </div>

        {forecastOpen && (
          <ForecastPickerModal
            currentItemIds={items.map((it) => it.productId).filter(Boolean)}
            onPick={mergeForecastPicks}
            onClose={() => setForecastOpen(false)}
          />
        )}

        <ImageLightbox
          src={lightboxSrc}
          onClose={() => setLightboxSrc(null)}
        />

        {/* Footer actions */}
        {isDraft && (
          <div className="flex items-center justify-end gap-2 border-t border-slate-200/70 bg-white/80 px-5 py-3 backdrop-blur-xl dark:border-slate-800/70 dark:bg-slate-950/80">
            {isDraftPhase ? (
              <>
                <button
                  onClick={onSaveDraft}
                  disabled={!!busy}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {busy === 'save' ? <Spinner size={13} /> : <Save size={13} />}
                  Save draft
                </button>
                <button
                  onClick={onSubmitForApproval}
                  disabled={!!busy}
                  title="Submit this PO for owner approval"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-emerald-500/30 disabled:opacity-60"
                >
                  {busy === 'submit' ? <Spinner size={13} /> : <Send size={13} />}
                  Submit for approval
                </button>
              </>
            ) : (
              // Owner editing an already-approved / receiving / closed /
              // pending PO. Single "Save changes" button — submitting again
              // doesn't apply at this lifecycle stage.
              <button
                onClick={onSaveDraft}
                disabled={!!busy}
                title={`Save edits to this ${po?.status} PO`}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-emerald-500/30 disabled:opacity-60"
              >
                {busy === 'save' ? <Spinner size={13} /> : <Save size={13} />}
                Save changes
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function ItemRow({
  item,
  products,
  buyingPriceMap = {},
  disabled,
  onPick,
  onChange,
  onRemove,
  onZoomImage,
  canRemove,
  freightPerUnit = 0,
  discountPerUnit = 0,
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState('');
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return products.slice(0, 30);
    return products
      .filter(
        (p) =>
          (p.name || '').toLowerCase().includes(q) ||
          (p.sku || '').toLowerCase().includes(q),
      )
      .slice(0, 30);
  }, [products, query]);

  return (
    <div className="rounded-xl border border-slate-200 bg-white/40 p-2 dark:border-slate-800 dark:bg-slate-900/40">
      <div className="flex items-start gap-2">
        {/* Product picker */}
        <div className="relative flex min-w-0 flex-1 items-stretch gap-1.5">
          {/* Image is a separate clickable element so it opens the
              lightbox instead of the picker dropdown. */}
          {item.productImage ? (
            <button
              type="button"
              onClick={() => onZoomImage?.(resolveAssetUrl(item.productImage))}
              title="View image"
              className="h-10 w-10 shrink-0 cursor-zoom-in overflow-hidden rounded-lg ring-1 ring-slate-200 hover:ring-emerald-400 dark:ring-slate-700"
            >
              <img
                src={resolveAssetUrl(item.productImage)}
                alt=""
                className="h-full w-full object-cover"
              />
            </button>
          ) : (
            <div className="h-10 w-10 shrink-0 rounded-lg bg-slate-100 dark:bg-slate-800" />
          )}
          <button
            type="button"
            onClick={() => setPickerOpen((v) => !v)}
            disabled={disabled}
            className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-left text-sm hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium text-slate-800 dark:text-slate-100">
                {item.productName || 'Pick a product…'}
              </div>
              {item.productSku && (
                <div className="truncate text-[11px] text-slate-500">
                  SKU {item.productSku}
                </div>
              )}
            </div>
          </button>
          {pickerOpen && (
            <div className="absolute left-0 top-full z-30 mt-1 w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-950">
              <div className="relative border-b border-slate-200/70 dark:border-slate-800/70">
                <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search products…"
                  className="h-9 w-full bg-transparent pl-9 pr-3 text-sm outline-none"
                />
              </div>
              <ul className="max-h-64 overflow-y-auto py-1">
                {filtered.length === 0 ? (
                  <li className="px-3 py-3 text-xs text-slate-500">
                    No products match.
                  </li>
                ) : (
                  filtered.map((p) => {
                    const stock =
                      typeof p.stock_quantity === 'number'
                        ? p.stock_quantity
                        : null;
                    const sale =
                      Number(p.sale_price) > 0
                        ? Number(p.sale_price)
                        : Number(p.price) || Number(p.regular_price) || 0;
                    const buy =
                      Number(buyingPriceMap[p.id]) ||
                      Number(
                        p.meta_data?.find((m) => m.key === '_wc_cog_cost')
                          ?.value,
                      ) ||
                      0;
                    const img = resolveAssetUrl(p.images?.[0]?.src);
                    return (
                      <li key={p.id}>
                        <button
                          type="button"
                          onClick={() => {
                            onPick(p.id);
                            setPickerOpen(false);
                            setQuery('');
                          }}
                          className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-slate-100 dark:hover:bg-slate-800/60"
                        >
                          {img ? (
                            <span
                              role="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onZoomImage?.(img);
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
                            <div className="truncate text-slate-800 dark:text-slate-100">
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
                              {buy > 0 && <span>buy: ৳{buy}</span>}
                            </div>
                          </div>
                        </button>
                      </li>
                    );
                  })
                )}
              </ul>
            </div>
          )}
        </div>

        {/* Qty / Unit / Total — stacked with the per-row Landed
            display below so the two cells take the same 280px width
            and the landed line sits directly UNDER the input cells
            (not as a flex sibling alongside the column). */}
        <div className="flex w-[280px] shrink-0 flex-col gap-1">
          <div className="grid grid-cols-3 gap-1.5">
            <input
              type="number"
              min="1"
              placeholder="Qty"
              title="Quantity ordered"
              aria-label="Quantity"
              value={item.quantity}
              disabled={disabled}
              onChange={(e) => onChange({ quantity: Number(e.target.value) })}
              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            <input
              type="number"
              step="0.01"
              min="0"
              placeholder="Per-unit ৳"
              title="Per-unit price (taka)"
              aria-label="Per-unit price"
              value={item.unitCost}
              disabled={disabled}
              onChange={(e) => onChange({ unitCost: Number(e.target.value) })}
              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            <input
              type="number"
              step="0.01"
              min="0"
              placeholder="Total ৳"
              title="Line total (taka) — qty × per-unit. Edit either side and the other auto-recalculates."
              aria-label="Line total"
              value={item.lineTotal}
              disabled={disabled}
              onChange={(e) => onChange({ lineTotal: Number(e.target.value) })}
              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>
          {/* Landed cost — what the per-unit / total will become after
              the PO's freight share is added in and the vendor discount
              share is subtracted. Hidden only when BOTH are 0 (nothing
              to derive). Sits directly under the inputs and right-
              aligned within the 280px column. */}
          {(Number(freightPerUnit) > 0 || Number(discountPerUnit) > 0) &&
            Number(item.quantity) > 0 && (
              <div className="text-right text-[11px] tabular-nums leading-tight">
                <div className="text-slate-500 dark:text-slate-400">
                  {Number(freightPerUnit) > 0 && (
                    <>+ freight ৳{Number(freightPerUnit).toFixed(2)}/unit </>
                  )}
                  {Number(discountPerUnit) > 0 && (
                    <span className="text-rose-600 dark:text-rose-400">
                      − discount ৳{Number(discountPerUnit).toFixed(2)}/unit
                    </span>
                  )}
                </div>
                <div className="text-emerald-700 dark:text-emerald-400">
                  Landed{' '}
                  <strong className="text-[13px] font-extrabold">
                    ৳
                    {Math.max(
                      0,
                      (Number(item.unitCost) || 0) +
                        Number(freightPerUnit) -
                        Number(discountPerUnit),
                    ).toFixed(2)}
                  </strong>
                  /unit · total{' '}
                  <strong className="text-[13px] font-extrabold">
                    ৳
                    {(
                      Math.max(
                        0,
                        (Number(item.unitCost) || 0) +
                          Number(freightPerUnit) -
                          Number(discountPerUnit),
                      ) * Number(item.quantity || 0)
                    ).toFixed(2)}
                  </strong>
                </div>
              </div>
            )}
        </div>

        {canRemove && (
          <button
            type="button"
            onClick={onRemove}
            className="rounded-lg p-2 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30"
          >
            <Trash2 size={14} />
          </button>
        )}
      </div>
    </div>
  );
}

function DocList({ documents, poId, onDelete, isDraft }) {
  if (!documents || documents.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/40 p-3 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900/40">
        No attachments yet.
      </div>
    );
  }
  return (
    <ul className="space-y-1.5">
      {documents.map((d) => {
        const isImage = d.mime?.startsWith('image/');
        const url = `/api/purchase-orders/${poId}/documents/${d._id || d.id}`;
        return (
          <li
            key={d._id || d.id}
            className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs dark:border-slate-800 dark:bg-slate-900/40"
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded bg-slate-100 text-slate-500 dark:bg-slate-800">
              {isImage ? <ImageIcon size={14} /> : <FileText size={14} />}
            </div>
            <div className="min-w-0 flex-1">
              <DocLink poId={poId} doc={d} />
              <div className="text-[10px] text-slate-500">
                {Math.round((d.size || 0) / 1024)} KB
              </div>
            </div>
            {isDraft && (
              <button
                type="button"
                onClick={() => onDelete(d._id || d.id)}
                className="rounded p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30"
              >
                <Trash2 size={12} />
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

// Authenticated link — fetches the file via the JWT'd axios client and opens
// the resulting blob URL in a new tab.
function DocLink({ poId, doc }) {
  const [busy, setBusy] = useState(false);
  const open = async () => {
    setBusy(true);
    try {
      const { purchaseOrderDocBlob } = await import('../api/client.js');
      const blob = await purchaseOrderDocBlob(poId, doc._id || doc.id);
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener,noreferrer');
    } finally {
      setBusy(false);
    }
  };
  return (
    <button
      type="button"
      onClick={open}
      disabled={busy}
      className="truncate text-left font-medium text-slate-800 hover:text-emerald-700 dark:text-slate-100 dark:hover:text-emerald-300"
    >
      {doc.originalName || doc.filename}
    </button>
  );
}

function Section({ title, right, hint, required, children }) {
  return (
    <div className="mb-4">
      <div className="mb-2 flex items-center justify-between">
        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          {title}
          {required && <span className="ml-0.5 text-rose-500">*</span>}
        </div>
        {right}
      </div>
      {hint && <p className="mb-2 text-[11px] text-slate-500">{hint}</p>}
      {children}
    </div>
  );
}

function Field({ label, children }) {
  return (
    <label className="flex flex-col gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
      <span>{label}</span>
      {children}
    </label>
  );
}
