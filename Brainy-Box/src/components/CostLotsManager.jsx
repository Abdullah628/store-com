import { useEffect, useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, Package } from 'lucide-react';
import { fetchCostLots, deleteCostLot } from '../api/client.js';
import { useToast } from './Toast.jsx';
import { useDialog } from './Dialog.jsx';
import LotModal from './LotModal.jsx';


const SHIPPING_ICON = {
  air: '✈',
  ship: '🚢',
  land: '🚚',
  other: '·',
};

const fmt = (n) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(n ?? 0);


export default function CostLotsManager({
  productId,
  productType,
  legacyCost,
  sellingPrice,
}) {
  const [lots, setLots] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const toast = useToast();
  const dialog = useDialog();

  const load = () => {
    if (!productId) return;
    setLoading(true);
    fetchCostLots(productId)
      .then((d) => setLots(d.items || []))
      .catch((e) => setError(e.response?.data?.error || e.message))
      .finally(() => setLoading(false));
  };

  useEffect(load, [productId]);

  // Most recent product-level lot's per-unit cost. Used to seed the
  // "New stock entry" modal's Per-unit field so the operator doesn't have
  // to retype the last buying price. Variation lots are ignored here —
  // they'd seed the wrong default for a new product-level entry.
  const lastPerUnit = useMemo(() => {
    if (!lots?.length) return 0;
    const productLevel = lots
      .filter((l) => !l.variationId)
      .sort(
        (a, b) =>
          new Date(b.receivedAt || 0).getTime() -
          new Date(a.receivedAt || 0).getTime(),
      );
    const top = productLevel[0] || lots[0];
    return Number(top?.cost) || 0;
  }, [lots]);

  const remove = async (id) => {
    const ok = await dialog.confirm({
      title: 'Delete stock entry?',
      message:
        'Deleting this entry will recalculate profit for past orders that used it. This cannot be undone.',
      confirmLabel: 'Delete entry',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await deleteCostLot(id);
      toast.success('Stock entry deleted');
      load();
    } catch (e) {
      toast.error(e.response?.data?.error || e.message, {
        title: 'Delete failed',
      });
    }
  };

  return (
    <section className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-widest text-slate-500">
            Manage Stocks
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">
            Each entry's cost applies to orders placed on or after its effective date.
            Variation entry &gt; product entry &gt; legacy WC cost.
          </div>
        </div>
        <button
          onClick={() => {
            setEditing(null);
            setModalOpen(true);
          }}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-gradient-to-r from-emerald-500 to-teal-600 px-3 text-xs font-semibold text-white shadow-sm hover:from-emerald-600 hover:to-teal-700"
        >
          <Plus size={13} /> Add stock
        </button>
      </div>

      {legacyCost > 0 && (
        <div className="mb-3 inline-flex items-center gap-2 rounded-md bg-slate-500/10 px-2 py-1 text-[11px] text-slate-600 ring-1 ring-slate-500/20 dark:text-slate-400">
          <Package size={11} />
          Legacy WooCommerce cost (<code>_wc_cog_cost</code>): ৳ {fmt(legacyCost)} ·
          overridden whenever a stock entry exists.
        </div>
      )}

      {error && (
        <div className="mb-3 rounded-lg border border-rose-200 bg-rose-50 p-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </div>
      )}

      {loading ? (
        <div className="text-xs text-slate-500">Loading stock entries…</div>
      ) : lots.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500 dark:border-slate-700">
          No stock entries yet for this product. Click "Add stock" to record a buying price.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-left text-[10px] uppercase tracking-wider text-slate-500">
              <tr className="border-b border-slate-200 dark:border-slate-800">
                <th className="py-2 pr-3">Effective</th>
                <th className="py-2 pr-3">Cost</th>
                <th className="py-2 pr-3">Qty</th>
                <th className="py-2 pr-3">Shipping</th>
                <th className="py-2 pr-3">Variation</th>
                <th className="py-2 pr-3">Notes</th>
                <th className="py-2 pr-3 text-right"></th>
              </tr>
            </thead>
            <tbody>
              {lots.map((l) => (
                <tr
                  key={l.id}
                  className="border-b border-slate-100/60 last:border-0 dark:border-slate-800/40"
                >
                  <td className="py-2 pr-3 text-slate-500">
                    {l.receivedAt?.slice(0, 10)}
                  </td>
                  <td className="py-2 pr-3 font-semibold text-slate-900 dark:text-white">
                    ৳ {fmt(l.cost)}
                  </td>
                  <td className="py-2 pr-3 text-slate-600 dark:text-slate-400">
                    {l.quantity || '—'}
                  </td>
                  <td className="py-2 pr-3">
                    {l.shippingMethod ? (
                      <span className="inline-flex items-center gap-1 rounded-md bg-slate-500/10 px-1.5 py-0.5 capitalize">
                        <span>{SHIPPING_ICON[l.shippingMethod] || '·'}</span>
                        {l.shippingMethod}
                      </span>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="py-2 pr-3 text-slate-600 dark:text-slate-400">
                    {l.variationId ? `#${l.variationId}` : 'all'}
                  </td>
                  <td
                    className="py-2 pr-3 max-w-[180px] truncate text-slate-500"
                    title={l.notes}
                  >
                    {l.isMigrated && (
                      <span className="mr-1 rounded bg-amber-500/10 px-1 py-0.5 text-[9px] font-bold uppercase text-amber-700 ring-1 ring-amber-500/20 dark:text-amber-400">
                        baseline
                      </span>
                    )}
                    {l.notes || '—'}
                  </td>
                  <td className="py-2 pr-3 text-right">
                    <div className="inline-flex gap-1">
                      <button
                        onClick={() => {
                          setEditing(l);
                          setModalOpen(true);
                        }}
                        className="inline-flex h-6 items-center gap-1 rounded border border-slate-200 px-2 text-[10px] text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        <Pencil size={10} />
                      </button>
                      {!l.isMigrated && (
                        <button
                          onClick={() => remove(l.id)}
                          className="inline-flex h-6 items-center gap-1 rounded border border-rose-200 px-2 text-[10px] text-rose-600 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-400 dark:hover:bg-rose-950/40"
                        >
                          <Trash2 size={10} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <LotModal
        key={editing?.id || 'new'}
        open={modalOpen}
        lot={editing}
        productId={productId}
        productType={productType}
        previousPerUnit={lastPerUnit}
        sellingPrice={sellingPrice}
        onClose={() => setModalOpen(false)}
        onSaved={load}
        toast={toast}
      />
    </section>
  );
}
