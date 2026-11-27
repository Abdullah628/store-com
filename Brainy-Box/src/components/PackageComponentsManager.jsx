import { useEffect, useMemo, useState } from 'react';
import {
  Boxes,
  Plus,
  Trash2,
  Save,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  Package,
} from 'lucide-react';
import clsx from 'clsx';
import {
  fetchProductPackage,
  fetchProducts,
  saveProductPackage,
  deleteProductPackage,
  recomputeProductPackage,
  resolveAssetUrl,
} from '../api/client.js';
import SearchableSelect from './SearchableSelect.jsx';
import Spinner from './Spinner.jsx';
import { useToast } from './Toast.jsx';
import { useDialog } from './Dialog.jsx';

/**
 * Embedded in the Product drawer when editing an existing product.
 * Lets the operator turn that product into a "package" by adding
 * component products. The package's stock then becomes the MIN of
 * floor(component.stock / quantityPerPackage) across all components.
 *
 *   - Add / remove component rows (searchable product picker)
 *   - Set quantityPerPackage per row (default 1)
 *   - Live "what would the computed stock be" preview
 *   - Save → backend pushes computed stock to WC's product
 *   - Remove → unlinks the package (the WC product is untouched)
 */
export default function PackageComponentsManager({ productId, productName }) {
  const toast = useToast();
  const dialog = useDialog();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [recomputing, setRecomputing] = useState(false);
  // null = not a package yet; object = existing package row.
  const [pkg, setPkg] = useState(null);
  const [components, setComponents] = useState([]);
  const [productOptions, setProductOptions] = useState([]);
  const [productMap, setProductMap] = useState({});

  const load = async () => {
    setLoading(true);
    try {
      // Pull all products once for the picker. Use the products cache
      // (no `refresh`) — same list the rest of the drawer reads from.
      const [productsRes, pkgRes] = await Promise.all([
        fetchProducts().catch(() => ({ items: [] })),
        fetchProductPackage(productId).catch((e) => {
          if (e.response?.status === 404) return null;
          throw e;
        }),
      ]);
      const all = productsRes.items || [];
      // Exclude the package itself from the picker — a package referencing
      // itself would loop the recompute.
      const opts = all
        .filter((p) => Number(p.id) !== Number(productId))
        .map((p) => ({
          value: p.id,
          label: `${p.name}${p.sku ? ` · ${p.sku}` : ''}${
            typeof p.stock_quantity === 'number'
              ? ` · ${p.stock_quantity} in stock`
              : ''
          }`,
        }));
      setProductOptions(opts);
      const map = {};
      for (const p of all) map[p.id] = p;
      setProductMap(map);

      if (pkgRes) {
        setPkg(pkgRes);
        setComponents(
          (pkgRes.components || []).map((c) => ({
            ...c,
            key: `${c.productId}-${c._id || Math.random().toString(36).slice(2)}`,
          })),
        );
      } else {
        setPkg(null);
        setComponents([]);
      }
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!productId) return;
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productId]);

  // Live computed stock from current edits (client-side preview). The
  // server is authoritative on save but this lets the operator see the
  // expected number while editing.
  const previewStock = useMemo(() => {
    if (components.length === 0) return { stock: 0, rows: [] };
    let min = Infinity;
    const rows = components.map((c) => {
      const p = productMap[c.productId];
      const stock =
        typeof p?.stock_quantity === 'number' ? p.stock_quantity : 0;
      const qpp = Math.max(1, Number(c.quantityPerPackage) || 1);
      const allows = Math.floor(stock / qpp);
      if (allows < min) min = allows;
      return {
        productId: c.productId,
        name: p?.name || c.name || `#${c.productId}`,
        sku: p?.sku || c.sku || '',
        image: p?.images?.[0]?.src || c.image || '',
        stock,
        qpp,
        allows,
      };
    });
    return { stock: min === Infinity ? 0 : Math.max(0, min), rows };
  }, [components, productMap]);

  const addComponent = (pid) => {
    if (!pid) return;
    if (components.some((c) => Number(c.productId) === Number(pid))) {
      toast.info('That product is already a component of this package.');
      return;
    }
    const p = productMap[pid];
    setComponents((cs) => [
      ...cs,
      {
        key: `new-${pid}-${Date.now()}`,
        productId: Number(pid),
        quantityPerPackage: 1,
        name: p?.name || `#${pid}`,
        sku: p?.sku || '',
        image: p?.images?.[0]?.src || '',
      },
    ]);
  };

  const removeComponent = (key) => {
    setComponents((cs) => cs.filter((c) => c.key !== key));
  };

  const setQty = (key, qty) => {
    setComponents((cs) =>
      cs.map((c) =>
        c.key === key
          ? { ...c, quantityPerPackage: Math.max(1, Number(qty) || 1) }
          : c,
      ),
    );
  };

  const save = async () => {
    if (components.length === 0) {
      toast.error('Add at least one component before saving the package.');
      return;
    }
    setSaving(true);
    try {
      const out = await saveProductPackage(productId, {
        components: components.map((c) => ({
          productId: Number(c.productId),
          quantityPerPackage: Math.max(
            1,
            Number(c.quantityPerPackage) || 1,
          ),
        })),
      });
      toast.success(
        `Package saved · computed stock: ${out.computed?.stock ?? '—'}`,
        { title: 'Package updated' },
      );
      setPkg(out.package);
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setSaving(false);
    }
  };

  const recompute = async () => {
    setRecomputing(true);
    try {
      const out = await recomputeProductPackage(productId);
      toast.success(`Recomputed · stock now: ${out.computed?.stock ?? '—'}`);
      setPkg(out.package);
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setRecomputing(false);
    }
  };

  const removePackage = async () => {
    const ok = await dialog.confirm({
      title: 'Unlink this package?',
      message:
        'Removes the bridge between this product and its components. The product stays on WooCommerce as a normal simple product — its stock will no longer be auto-computed.',
      confirmLabel: 'Unlink',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await deleteProductPackage(productId);
      toast.success('Package unlinked');
      setPkg(null);
      setComponents([]);
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    }
  };

  if (loading) {
    return (
      <Section>
        <div className="flex items-center justify-center py-6">
          <Spinner size={14} />
        </div>
      </Section>
    );
  }

  return (
    <Section>
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="flex items-start gap-2">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-300">
            <Boxes size={16} />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold text-slate-900 dark:text-white">
              Package components
              {pkg && (
                <span className="ml-2 inline-flex items-center gap-1 rounded-md bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-indigo-700 ring-1 ring-indigo-500/30 dark:text-indigo-300">
                  <Package size={10} /> Package
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[11px] text-slate-500">
              {productName ? `"${productName}" — ` : ''}group multiple
              products into this package. The package's stock is computed
              as <strong>MIN(component stock ÷ qty)</strong> and pushed
              back to WooCommerce automatically. Each sale deducts every
              component's stock by its <em>qty per package</em>; cancellations
              restore them.
            </p>
          </div>
        </div>
        {pkg && (
          <button
            type="button"
            onClick={removePackage}
            title="Unlink — turn back into a normal product"
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-rose-200 bg-white px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-900/60 dark:bg-slate-900 dark:text-rose-300 dark:hover:bg-rose-950/30"
          >
            <Trash2 size={11} />
            Unlink
          </button>
        )}
      </div>

      {/* Computed-stock summary */}
      <div
        className={clsx(
          'mb-3 flex items-center justify-between rounded-xl border p-3',
          previewStock.stock > 0
            ? 'border-emerald-200 bg-emerald-50/60 dark:border-emerald-900/60 dark:bg-emerald-950/20'
            : 'border-rose-200 bg-rose-50/60 dark:border-rose-900/60 dark:bg-rose-950/20',
        )}
      >
        <div className="flex items-center gap-2 text-sm">
          {previewStock.stock > 0 ? (
            <CheckCircle2 size={14} className="text-emerald-600" />
          ) : (
            <AlertTriangle size={14} className="text-rose-600" />
          )}
          <span className="font-semibold text-slate-900 dark:text-white">
            Computed stock (preview):
          </span>
          <span
            className={clsx(
              'font-mono text-base font-bold',
              previewStock.stock > 0
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-rose-700 dark:text-rose-400',
            )}
          >
            {previewStock.stock}
          </span>
        </div>
        {pkg?.lastComputedAt && (
          <div className="text-[10px] text-slate-500">
            saved: {pkg.lastComputedStock} · {new Date(pkg.lastComputedAt).toLocaleString()}
          </div>
        )}
      </div>

      {/* Component rows */}
      <div className="space-y-1.5">
        {components.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/40 p-4 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900/40">
            No components yet. Pick a product below to add it to this package.
          </div>
        ) : (
          components.map((c) => {
            const row = previewStock.rows.find(
              (r) => r.productId === c.productId,
            );
            const bottleneck =
              row && row.allows === previewStock.stock && components.length > 1;
            return (
              <div
                key={c.key}
                className={clsx(
                  'flex items-center gap-2 rounded-lg border bg-white p-2 dark:bg-slate-900',
                  bottleneck
                    ? 'border-amber-300 dark:border-amber-700'
                    : 'border-slate-200 dark:border-slate-700',
                )}
              >
                {row?.image ? (
                  <img
                    src={resolveAssetUrl(row.image)}
                    alt=""
                    className="h-9 w-9 shrink-0 rounded-md object-cover ring-1 ring-slate-200 dark:ring-slate-700"
                  />
                ) : (
                  <div className="h-9 w-9 shrink-0 rounded-md bg-slate-100 dark:bg-slate-800" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-sm font-medium text-slate-900 dark:text-white">
                      {row?.name || c.name}
                    </span>
                    {bottleneck && (
                      <span
                        className="rounded bg-amber-500/15 px-1 py-0.5 text-[9px] font-bold uppercase tracking-wider text-amber-700 ring-1 ring-amber-500/30 dark:text-amber-300"
                        title="This component limits the package's stock"
                      >
                        bottleneck
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {row?.sku ? `${row.sku} · ` : ''}
                    {row?.stock ?? 0} in stock → allows{' '}
                    <strong>{row?.allows ?? 0}</strong> package
                    {row?.allows === 1 ? '' : 's'}
                  </div>
                </div>
                <label className="flex items-center gap-1 text-[10px] text-slate-500">
                  qty/pkg
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={c.quantityPerPackage}
                    onChange={(e) => setQty(c.key, e.target.value)}
                    className="h-7 w-14 rounded-md border border-slate-200 bg-white px-1 text-center text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => removeComponent(c.key)}
                  title="Remove component"
                  className="rounded-md p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            );
          })
        )}
      </div>

      {/* Picker to add a new component */}
      <div className="mt-3 flex items-end gap-2">
        <div className="flex-1">
          <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Add a component product
          </div>
          <SearchableSelect
            options={productOptions}
            value=""
            onChange={(v) => addComponent(v)}
            placeholder="Search by name or SKU…"
          />
        </div>
      </div>

      {/* Footer actions */}
      <div className="mt-4 flex items-center justify-end gap-2 border-t border-slate-200 pt-3 dark:border-slate-700">
        {pkg && (
          <button
            type="button"
            onClick={recompute}
            disabled={recomputing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {recomputing ? <Spinner size={11} /> : <RefreshCw size={11} />}
            Recompute now
          </button>
        )}
        <button
          type="button"
          onClick={save}
          disabled={saving || components.length === 0}
          className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 px-4 py-1.5 text-xs font-semibold text-white shadow-sm shadow-indigo-500/30 hover:from-indigo-600 hover:to-violet-700 disabled:opacity-60"
        >
          {saving ? <Spinner size={11} /> : <Save size={11} />}
          {pkg ? 'Save changes' : 'Save as package'}
        </button>
      </div>
    </Section>
  );
}

// Matches the Section wrapper used elsewhere in ProductDrawer so styling
// is consistent without importing the drawer's internal Section helper.
function Section({ children }) {
  return (
    <div className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm dark:border-slate-800/70 dark:bg-slate-900/40">
      {children}
    </div>
  );
}
