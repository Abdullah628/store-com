import { useEffect, useMemo, useState } from 'react';
import {
  X,
  Plus,
  Minus,
  Package,
  ShoppingCart,
  Wrench,
  Trash2,
  AlertCircle,
  Loader2,
  Undo2,
} from 'lucide-react';
import clsx from 'clsx';
import {
  fetchProductMovements,
  fetchStockAdjustmentReasons,
  createStockAdjustment,
  deleteStockAdjustment,
  resolveAssetUrl,
} from '../api/client.js';
import { useToast } from './Toast.jsx';
import { useDialog } from './Dialog.jsx';
import Pagination from './Pagination.jsx';
import { todayLocal, formatLocalDateTime } from '../utils/datetime.js';

const fmt = (n) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(n ?? 0);

// Whether each reason represents stock COMING IN (+) or GOING OUT (−).
// Drives the sign of the entered quantity automatically so the operator
// can't accidentally double-negate "Damaged" by typing -5.
const POSITIVE_REASONS = new Set([
  'found',
  'customer_return',
  'transfer_in',
]);

// Tailwind classes per accent name — referenced by MOVEMENT_TYPES below.
// Kept as an explicit lookup (not string-interpolated) so Tailwind's
// content scanner can see every class name used.
const ACCENT_TONES = {
  emerald: 'text-emerald-600 bg-emerald-500/10 ring-emerald-500/30 dark:text-emerald-300',
  sky: 'text-sky-600 bg-sky-500/10 ring-sky-500/30 dark:text-sky-300',
  violet: 'text-violet-600 bg-violet-500/10 ring-violet-500/30 dark:text-violet-300',
  amber: 'text-amber-600 bg-amber-500/10 ring-amber-500/30 dark:text-amber-300',
  slate: 'text-slate-600 bg-slate-500/10 ring-slate-500/30 dark:text-slate-300',
};

// Per-movement-type visual config — icon + accent color + signed badge.
const MOVEMENT_TYPES = {
  lot_received: {
    icon: Package,
    label: 'Stock received',
    accent: 'emerald',
  },
  // Order entered processing/completed — stock taken off the shelf.
  // System-generated (see backend stockManagement.service.js), not a
  // manually-entered adjustment.
  order_processing: {
    icon: ShoppingCart,
    label: 'Order processing',
    accent: 'sky',
  },
  // Order moved back to pending, or cancelled/refunded/failed — stock
  // returned. System-generated, mirrors order_processing above.
  order_restocked: {
    icon: Undo2,
    label: 'Order restocked',
    accent: 'violet',
  },
  adjustment: {
    icon: Wrench,
    label: 'Adjustment',
    accent: 'amber',
  },
};

const REASON_LABELS = {
  damaged: 'Damaged',
  lost: 'Lost',
  theft: 'Theft',
  found: 'Found',
  count_correction: 'Count correction',
  return_to_supplier: 'Returned to supplier',
  customer_return: 'Customer return',
  transfer_in: 'Transfer in',
  transfer_out: 'Transfer out',
  order_processing: 'Order processing',
  order_restocked: 'Order restocked',
  other: 'Other',
};

export default function StockDetailDrawer({ product, onClose, onChanged }) {
  const [movements, setMovements] = useState(null);
  const [reasons, setReasons] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    reason: 'damaged',
    quantity: '',
    notes: '',
    adjustedAt: todayLocal(),
  });
  // Movement-history pagination + date filter.
  const MOVE_PAGE_SIZE = 25;
  const [mvPage, setMvPage] = useState(1);
  const [mvTotalPages, setMvTotalPages] = useState(1);
  const [mvTotal, setMvTotal] = useState(0);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const toast = useToast();
  const dialog = useDialog();

  const load = async () => {
    if (!product?.productId) return;
    setLoading(true);
    try {
      const [mv, rs] = await Promise.all([
        fetchProductMovements(product.productId, {
          page: mvPage,
          limit: MOVE_PAGE_SIZE,
          fromDate: fromDate || undefined,
          toDate: toDate || undefined,
        }),
        reasons.length === 0
          ? fetchStockAdjustmentReasons()
          : Promise.resolve({ items: reasons }),
      ]);
      setMovements(mv.items || []);
      setMvTotal(mv.total || 0);
      setMvTotalPages(mv.totalPages || 1);
      setReasons(rs.items || []);
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (product?.productId) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product?.productId, mvPage, fromDate, toDate]);

  // Reset to page 1 whenever the date filter changes so we never strand
  // the operator on an out-of-range page.
  useEffect(() => {
    setMvPage(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromDate, toDate]);

  const isPositiveReason = POSITIVE_REASONS.has(form.reason);

  // Signed delta = ±|quantity| based on the reason's nature. Operator
  // enters a positive number; the sign comes from the reason picker so
  // they never have to think "wait, do I type minus for damaged?".
  const signedDelta = useMemo(() => {
    const q = Math.abs(Number(form.quantity) || 0);
    if (!q) return 0;
    return isPositiveReason ? q : -q;
  }, [form.quantity, isPositiveReason]);

  const submit = async (e) => {
    e?.preventDefault?.();
    const q = Math.abs(Number(form.quantity) || 0);
    if (!q) {
      toast.error('Enter a quantity');
      return;
    }
    if (form.reason === 'other' && !form.notes.trim()) {
      toast.error('Reason = "Other" requires a note explaining what happened');
      return;
    }
    setBusy(true);
    try {
      const result = await createStockAdjustment({
        productId: product.productId,
        quantityDelta: signedDelta,
        reason: form.reason,
        notes: form.notes.trim(),
        adjustedAt: form.adjustedAt,
      });
      if (result.stockUpdateError) {
        toast.error(
          `Saved, but Woo sync failed: ${result.stockUpdateError}. Refresh stock manually.`,
        );
      } else {
        toast.success(
          `Adjusted by ${signedDelta > 0 ? '+' : ''}${signedDelta} units`,
        );
      }
      setForm((f) => ({ ...f, quantity: '', notes: '' }));
      load();
      onChanged?.();
    } catch (err) {
      toast.error(err.response?.data?.error || err.message);
    } finally {
      setBusy(false);
    }
  };

  const removeAdjustment = async (refId) => {
    const ok = await dialog.confirm({
      title: 'Delete this adjustment?',
      message:
        'The recorded delta will be reversed and the audit row removed. This affects current stock count.',
      confirmLabel: 'Delete',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await deleteStockAdjustment(refId);
      toast.success('Adjustment removed');
      load();
      onChanged?.();
    } catch (err) {
      toast.error(err.response?.data?.error || err.message);
    }
  };

  if (!product) return null;

  return (
    <div className="fixed inset-0 z-50 flex">
      <div
        className="absolute inset-0 bg-slate-950/40 backdrop-blur-sm"
        onClick={onClose}
      />
      <div className="relative ml-auto flex h-full w-full max-w-2xl flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950">
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-slate-200/70 bg-white/80 px-5 py-4 backdrop-blur-xl dark:border-slate-800/70 dark:bg-slate-950/80">
          <div className="flex min-w-0 items-center gap-3">
            {product.productImage ? (
              <img
                src={resolveAssetUrl(product.productImage)}
                alt=""
                className="h-12 w-12 shrink-0 rounded-lg object-cover ring-1 ring-slate-200/70 dark:ring-slate-700/70"
              />
            ) : (
              <div className="h-12 w-12 shrink-0 rounded-lg bg-slate-100 dark:bg-slate-800" />
            )}
            <div className="min-w-0">
              <div className="truncate text-base font-bold text-slate-900 dark:text-white">
                {product.productName}
              </div>
              <div className="text-[11px] text-slate-500">
                {product.productSku || `#${product.productId}`} · {fmt(product.currentStock)} in stock · ৳{' '}
                {fmt(product.averageCost)} avg cost
              </div>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {/* Adjust stock form — always visible at the top */}
          <form
            onSubmit={submit}
            className="mb-6 rounded-2xl border border-slate-200 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-900/40"
          >
            <div className="mb-3 flex items-center gap-2">
              <Wrench size={14} className="text-amber-600" />
              <div className="text-sm font-bold text-slate-900 dark:text-white">
                Record a stock adjustment
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs">
                <div className="mb-1 font-semibold text-slate-600 dark:text-slate-400">
                  Reason
                </div>
                <select
                  value={form.reason}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, reason: e.target.value }))
                  }
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  {reasons.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs">
                <div className="mb-1 font-semibold text-slate-600 dark:text-slate-400">
                  Quantity ({isPositiveReason ? 'added' : 'removed'})
                </div>
                <div className="relative">
                  <span
                    className={clsx(
                      'absolute left-3 top-1/2 -translate-y-1/2 text-sm font-bold',
                      isPositiveReason ? 'text-emerald-600' : 'text-rose-600',
                    )}
                  >
                    {isPositiveReason ? <Plus size={12} /> : <Minus size={12} />}
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={form.quantity}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, quantity: e.target.value }))
                    }
                    placeholder="0"
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-7 pr-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
              </label>
              <label className="block text-xs">
                <div className="mb-1 font-semibold text-slate-600 dark:text-slate-400">
                  Date
                </div>
                <input
                  type="date"
                  value={form.adjustedAt}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, adjustedAt: e.target.value }))
                  }
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </label>
              <label className="block text-xs sm:col-span-2 col-span-2">
                <div className="mb-1 font-semibold text-slate-600 dark:text-slate-400">
                  Notes {form.reason === 'other' && <span className="text-rose-500">*</span>}
                </div>
                <input
                  value={form.notes}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, notes: e.target.value }))
                  }
                  placeholder={
                    form.reason === 'other'
                      ? 'Required — explain what happened'
                      : 'Optional context (who, where, why)'
                  }
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </label>
            </div>
            <div className="mt-3 flex items-center justify-between">
              <div className="text-[11px] text-slate-500">
                Current stock will become{' '}
                <span
                  className={clsx(
                    'font-bold',
                    signedDelta < 0 && 'text-rose-600',
                    signedDelta > 0 && 'text-emerald-600',
                  )}
                >
                  {fmt(Math.max(0, (product.currentStock || 0) + signedDelta))}
                </span>{' '}
                after this adjustment.
              </div>
              <button
                type="submit"
                disabled={busy || !Number(form.quantity)}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-600 px-3 text-xs font-semibold text-white shadow-sm hover:from-amber-600 hover:to-orange-700 disabled:opacity-50"
              >
                {busy ? <Loader2 size={13} className="animate-spin" /> : <Wrench size={13} />}
                Save adjustment
              </button>
            </div>
          </form>

          {/* Movement timeline */}
          <div className="mb-3">
            <div className="flex items-center justify-between">
              <div className="text-sm font-bold text-slate-900 dark:text-white">
                Movement history
              </div>
              <div className="text-[11px] text-slate-500">
                {mvTotal} total · newest first
              </div>
            </div>
            {/* Date-range filter */}
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-1 text-[11px] text-slate-500">
                From
                <input
                  type="date"
                  value={fromDate}
                  max={toDate || undefined}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </label>
              <label className="flex items-center gap-1 text-[11px] text-slate-500">
                To
                <input
                  type="date"
                  value={toDate}
                  min={fromDate || undefined}
                  onChange={(e) => setToDate(e.target.value)}
                  className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </label>
              {(fromDate || toDate) && (
                <button
                  type="button"
                  onClick={() => {
                    setFromDate('');
                    setToDate('');
                  }}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                >
                  <X size={12} /> Clear
                </button>
              )}
            </div>
          </div>

          {loading ? (
            <div className="space-y-2">
              {Array.from({ length: 5 }).map((_, i) => (
                <div
                  key={i}
                  className="h-14 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800"
                />
              ))}
            </div>
          ) : !movements || movements.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/40 p-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900/30">
              <AlertCircle size={24} className="mx-auto mb-2 text-slate-400" />
              {fromDate || toDate
                ? 'No movement in this date range.'
                : 'No movement yet for this product.'}
            </div>
          ) : (
            <ol className="space-y-2">
              {movements.map((m, i) => {
                const cfg =
                  MOVEMENT_TYPES[m.type] || {
                    icon: Wrench,
                    label: m.type,
                    accent: 'slate',
                  };
                const Icon = cfg.icon;
                const tone = ACCENT_TONES[cfg.accent] || ACCENT_TONES.slate;
                const deltaTone =
                  m.delta > 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : m.delta < 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-slate-500';
                return (
                  <li
                    key={`${m.type}-${m.refId}-${i}`}
                    className="flex items-start gap-3 rounded-xl border border-slate-200/70 bg-white p-3 shadow-sm dark:border-slate-800/70 dark:bg-slate-900/40"
                  >
                    <div
                      className={clsx(
                        'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ring-1',
                        tone,
                      )}
                    >
                      <Icon size={15} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-semibold text-slate-900 dark:text-white">
                          {cfg.label}
                        </span>
                        {m.type === 'adjustment' && m.reason && (
                          <span className="inline-block rounded-md bg-slate-500/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-700 ring-1 ring-slate-500/20 dark:text-slate-300">
                            {REASON_LABELS[m.reason] || m.reason}
                          </span>
                        )}
                        {m.refLabel && (
                          <span className="inline-block rounded-md bg-slate-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 dark:text-slate-300">
                            {m.refLabel}
                          </span>
                        )}
                        {m.isMigrated && (
                          <span className="inline-block rounded-md bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-amber-700 ring-1 ring-amber-500/20 dark:text-amber-400">
                            baseline
                          </span>
                        )}
                      </div>
                      {(m.note || m.createdBy) && (
                        <div className="mt-0.5 truncate text-[11px] text-slate-500">
                          {m.note}
                          {m.createdBy && (
                            <span className="ml-1.5 opacity-70">
                              · by {m.createdBy}
                            </span>
                          )}
                        </div>
                      )}
                      <div className="mt-0.5 text-[10px] uppercase tracking-widest text-slate-400">
                        {formatLocalDateTime(m.timestamp)}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div
                        className={clsx(
                          'text-base font-bold tabular-nums',
                          deltaTone,
                        )}
                      >
                        {m.delta > 0 ? '+' : ''}
                        {fmt(m.delta)}
                      </div>
                      {m.type === 'lot_received' && m.cost > 0 && (
                        <div className="text-[10px] text-slate-500">
                          @ ৳ {fmt(m.cost)}
                        </div>
                      )}
                      {m.type === 'adjustment' && (
                        <button
                          onClick={() => removeAdjustment(m.refId)}
                          title="Reverse and delete this adjustment"
                          className="mt-1 inline-flex h-6 w-6 items-center justify-center rounded-md text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                        >
                          <Trash2 size={11} />
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}

          {/* Pagination — 25 movements per page. */}
          {!loading && mvTotalPages > 1 && (
            <Pagination
              page={mvPage}
              totalPages={mvTotalPages}
              totalCount={mvTotal}
              label="movements"
              onChange={setMvPage}
            />
          )}
        </div>
      </div>
    </div>
  );
}
