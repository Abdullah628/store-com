import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Search,
  Package,
  ShoppingBag,
  Receipt,
  RefreshCw,
  X,
  Boxes,
  Wallet,
  Truck,
  Users as UsersIcon,
  Store,
  ClipboardList,
  Landmark,
  UserCog,
  Zap,
  Star,
} from 'lucide-react';
import clsx from 'clsx';
import { useCommandPalette } from '../hooks/useCommandPalette.jsx';
import { resolveAssetUrl } from '../api/client.js';
import Spinner from './Spinner.jsx';

const SECTION_ICON = {
  product: Package,
  order: ShoppingBag,
  invoice: Receipt,
  costLot: Boxes,
  expense: Wallet,
  delivery: Truck,
  customer: UsersIcon,
  vendor: Store,
  purchaseOrder: ClipboardList,
  capital: Landmark,
  user: UserCog,
  automation: Zap,
};

const SECTION_COLOR = {
  product: 'text-indigo-500',
  order: 'text-emerald-500',
  invoice: 'text-amber-500',
  costLot: 'text-sky-500',
  expense: 'text-rose-500',
  delivery: 'text-cyan-500',
  customer: 'text-fuchsia-500',
  vendor: 'text-orange-500',
  purchaseOrder: 'text-violet-500',
  capital: 'text-teal-500',
  user: 'text-slate-500',
  automation: 'text-yellow-500',
};

const SECTION_LABEL = {
  product: 'Products',
  order: 'Orders',
  invoice: 'Invoices',
  costLot: 'Stocks',
  expense: 'Expenses',
  delivery: 'Deliveries',
  customer: 'Customers',
  vendor: 'Vendors',
  purchaseOrder: 'Purchase Orders',
  capital: 'Capital ledger',
  user: 'Team',
  automation: 'Automations',
};

const SECTION_ORDER = [
  'product',
  'customer',
  'order',
  'delivery',
  'costLot',
  'purchaseOrder',
  'vendor',
  'capital',
  'expense',
  'invoice',
  'automation',
  'user',
];

const SEGMENT_TONE = {
  platinum: 'bg-violet-500/15 text-violet-700 ring-violet-500/30 dark:text-violet-300',
  gold: 'bg-amber-500/15 text-amber-700 ring-amber-500/30 dark:text-amber-300',
  silver: 'bg-slate-500/15 text-slate-700 ring-slate-500/30 dark:text-slate-300',
  bronze: 'bg-orange-500/15 text-orange-700 ring-orange-500/30 dark:text-orange-300',
};

const fmtMoney = (n) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(n ?? 0);

// Defensive lower-case — many backend fields are nominally strings but
// can come through as objects, numbers, or undefined depending on which
// route surfaced them. Coercing through String() makes every matcher
// robust without per-field defensive code.
const lc = (v) => (v == null ? '' : String(v)).toLowerCase();

function buildResults({ data, query }) {
  const q = query.trim().toLowerCase();
  if (!q) return [];

  // Build a productId → product map once for cost-lot decoration.
  const productById = new Map();
  for (const p of data.products) productById.set(p.id, p);

  const productMatches = data.products
    .filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.sku || '').toLowerCase().includes(q),
    )
    .slice(0, 6)
    .map((p) => ({
      type: 'product',
      id: p.id,
      title: p.name,
      subtitle: p.sku || `#${p.id}`,
      // Price/stock/SKU/category now render richly via ResultSubtitle —
      // meta only needs to carry what that doesn't already show.
      meta:
        Number(p.average_rating) > 0
          ? `★ ${Number(p.average_rating).toFixed(1)}`
          : '',
      payload: p,
    }));

  const orderMatches = data.orders
    .filter((o) => {
      const customer = `${o.billing?.first_name || ''} ${o.billing?.last_name || ''}`;
      const productNames = (o.line_items || []).map((li) => li.name).join(' ');
      return (
        String(o.number || o.id).includes(q) ||
        customer.toLowerCase().includes(q) ||
        (o.billing?.phone || '').includes(q) ||
        (o.billing?.city || '').toLowerCase().includes(q) ||
        productNames.toLowerCase().includes(q)
      );
    })
    .slice(0, 6)
    .map((o) => ({
      type: 'order',
      id: o.id,
      title: `#${o.number || o.id} · ${o.billing?.first_name || ''} ${o.billing?.last_name || ''}`.trim(),
      subtitle: `${o.status} · ${(o.line_items || [])[0]?.name || 'No items'}${(o.line_items || []).length > 1 ? ` +${o.line_items.length - 1}` : ''}`,
      meta: `৳ ${fmtMoney(parseFloat(o.total) || 0)}`,
      payload: o,
    }));

  const deliveryMatches = data.deliveries
    .filter(
      (d) =>
        (d.order_consignment_id || '').toLowerCase().includes(q) ||
        String(d.merchant_order_id || '').includes(q) ||
        (d.recipient_name || '').toLowerCase().includes(q) ||
        (d.recipient_phone || '').includes(q) ||
        (d.recipient_address || '').toLowerCase().includes(q) ||
        (d.order_status || '').toLowerCase().includes(q),
    )
    .slice(0, 6)
    .map((d) => ({
      type: 'delivery',
      id: d.order_consignment_id,
      title: d.order_consignment_id,
      subtitle: `${d.recipient_name || '—'} · ${d.order_status}`,
      meta: `৳ ${fmtMoney(d.order_amount)}`,
      payload: d,
    }));

  const costLotMatches = data.costLots
    .filter((l) => {
      const product = productById.get(l.productId);
      const productName = product?.name || `Product #${l.productId}`;
      return (
        productName.toLowerCase().includes(q) ||
        (product?.sku || '').toLowerCase().includes(q) ||
        (l.notes || '').toLowerCase().includes(q) ||
        (l.shippingMethod || '').toLowerCase().includes(q) ||
        String(l.id || '').toLowerCase().includes(q)
      );
    })
    .slice(0, 6)
    .map((l) => {
      const product = productById.get(l.productId);
      const tag = l.isMigrated ? ' · baseline' : '';
      return {
        type: 'costLot',
        id: l.id,
        title: product?.name || `Product #${l.productId}`,
        subtitle: `Lot · ${l.quantity || 0} units · ${l.receivedAt?.slice(0, 10) || ''}${tag}`,
        meta: `৳ ${fmtMoney(l.cost)}/u`,
        payload: l,
      };
    });

  const expenseMatches = data.expenses
    .filter(
      (e) =>
        e.title.toLowerCase().includes(q) ||
        (e.notes || '').toLowerCase().includes(q) ||
        (e.category || '').toLowerCase().includes(q),
    )
    .slice(0, 6)
    .map((e) => ({
      type: 'expense',
      id: e.id,
      title: e.title,
      subtitle: `${e.category} · ${e.expenseDate?.slice(0, 10) || ''}${e.isRecurring ? ' · recurring' : ''}`,
      meta: `− ৳ ${fmtMoney(e.amount)}`,
      payload: e,
    }));

  const invoiceMatches = data.invoices
    .filter(
      (inv) =>
        inv.order_invoice_id.toLowerCase().includes(q) ||
        (inv.status || '').toLowerCase().includes(q) ||
        String(inv.collected_amount).includes(q),
    )
    .slice(0, 5)
    .map((inv) => ({
      type: 'invoice',
      id: inv.order_invoice_id,
      title: inv.order_invoice_id,
      subtitle: `${inv.status} · ${inv.invoice_created_at?.slice(0, 10) || ''}`,
      meta: `৳ ${fmtMoney(inv.receivable_amount)} receivable`,
      payload: inv,
    }));

  const customerMatches = (data.customers || [])
    .filter((c) => {
      const fullName = lc(`${c.firstName || ''} ${c.lastName || ''}`);
      return (
        fullName.includes(q) ||
        lc(c.phone).includes(q) ||
        lc(c.phoneKey).includes(q) ||
        lc(c.email).includes(q) ||
        lc(c.segment).includes(q) ||
        (c.tags || []).some((t) => lc(t?.name || t).includes(q))
      );
    })
    .slice(0, 6)
    .map((c) => ({
      type: 'customer',
      id: c.id || c._id,
      title:
        `${c.firstName || ''} ${c.lastName || ''}`.trim() ||
        c.phone ||
        '— unnamed —',
      subtitle: `${c.phone || ''}${c.email ? ` · ${c.email}` : ''}`,
      meta: `৳ ${fmtMoney(c.stats?.totalSpent || 0)}`,
      payload: c,
    }));

  const vendorMatches = (data.vendors || [])
    .filter(
      (v) =>
        lc(v.name).includes(q) ||
        lc(v.phone).includes(q) ||
        lc(v.email).includes(q) ||
        lc(v.notes).includes(q),
    )
    .slice(0, 5)
    .map((v) => ({
      type: 'vendor',
      id: v.id || v._id,
      title: v.name,
      subtitle: [v.phone, v.email].filter(Boolean).join(' · ') || '—',
      meta: v.isActive === false ? 'inactive' : '',
      payload: v,
    }));

  const poMatches = (data.purchaseOrders || [])
    .filter(
      (po) =>
        lc(po.poNumber).includes(q) ||
        lc(po.vendorName).includes(q) ||
        lc(po.status).includes(q) ||
        lc(po.trackingStage).includes(q) ||
        (po.items || []).some((it) => lc(it?.productName).includes(q)),
    )
    .slice(0, 6)
    .map((po) => ({
      type: 'purchaseOrder',
      id: po.id || po._id,
      title: `${po.poNumber || '—'} · ${po.vendorName || ''}`.trim(),
      subtitle: `${po.status || ''}${po.trackingStage ? ` · ${po.trackingStage}` : ''}${po.items?.length ? ` · ${po.items.length} item${po.items.length === 1 ? '' : 's'}` : ''}`,
      meta: `৳ ${fmtMoney((po.subtotal || 0) + (po.shippingCost || 0))}`,
      payload: po,
    }));

  const capitalMatches = (data.capitalEntries || [])
    .filter(
      (e) =>
        lc(e.title).includes(q) ||
        lc(e.source).includes(q) ||
        lc(e.notes).includes(q) ||
        String(e.amount ?? '').includes(q),
    )
    .slice(0, 5)
    .map((e) => ({
      type: 'capital',
      id: e.id || e._id,
      title: e.title || e.source || 'Capital entry',
      subtitle: `${e.kind || e.type || ''}${e.entryDate ? ` · ${String(e.entryDate).slice(0, 10)}` : ''}`,
      meta: `${e.kind === 'expense' || (e.amount || 0) < 0 ? '−' : '+'} ৳ ${fmtMoney(Math.abs(e.amount || 0))}`,
      payload: e,
    }));

  const userMatches = (data.users || [])
    .filter(
      (u) =>
        lc(u.name).includes(q) ||
        lc(u.email).includes(q) ||
        lc(u.role).includes(q),
    )
    .slice(0, 5)
    .map((u) => ({
      type: 'user',
      id: u.id || u._id,
      title: u.name || u.email,
      subtitle: `${u.email || ''}${u.role ? ` · ${u.role}` : ''}`,
      meta: u.isActive === false ? 'inactive' : '',
      payload: u,
    }));

  const automationMatches = (data.automations || [])
    .filter((a) => {
      // `trigger` is an object (`{event, ...}`) and `triggers` an array;
      // join everything we might want to match against into one string.
      const triggerStr = [
        a.trigger?.event,
        ...((a.triggers || []).map((t) => t?.event || '')),
      ]
        .filter(Boolean)
        .join(' ');
      return (
        lc(a.name).includes(q) ||
        lc(triggerStr).includes(q) ||
        lc(a.event).includes(q) ||
        lc(a.description).includes(q)
      );
    })
    .slice(0, 5)
    .map((a) => {
      const triggerLabel =
        a.trigger?.event ||
        a.triggers?.[0]?.event ||
        a.event ||
        'flow';
      return {
        type: 'automation',
        id: a.id || a._id,
        title: a.name || 'Untitled automation',
        subtitle: `${triggerLabel}${a.enabled === false ? ' · disabled' : ''}`,
        meta: '',
        payload: a,
      };
    });

  return [
    ...productMatches,
    ...customerMatches,
    ...orderMatches,
    ...deliveryMatches,
    ...costLotMatches,
    ...poMatches,
    ...vendorMatches,
    ...capitalMatches,
    ...expenseMatches,
    ...invoiceMatches,
    ...automationMatches,
    ...userMatches,
  ];
}

export default function CommandPalette() {
  const { open, setOpen, data, loading, loaded, reload } = useCommandPalette();
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef(null);
  const listRef = useRef(null);
  const navigate = useNavigate();

  const results = useMemo(() => buildResults({ data, query }), [data, query]);
  const grouped = useMemo(() => {
    const g = {
      product: [],
      order: [],
      invoice: [],
      costLot: [],
      expense: [],
      delivery: [],
      customer: [],
      vendor: [],
      purchaseOrder: [],
      capital: [],
      user: [],
      automation: [],
    };
    let flatIdx = 0;
    results.forEach((r) => {
      (g[r.type] || (g[r.type] = [])).push({ ...r, _flatIdx: flatIdx });
      flatIdx += 1;
    });
    return g;
  }, [results]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIdx(0);
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIdx((i) => Math.min(i + 1, results.length - 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIdx((i) => Math.max(0, i - 1));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (results[activeIdx]) selectResult(results[activeIdx]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, results, activeIdx]);

  // Keep active row scrolled into view.
  useEffect(() => {
    if (!listRef.current) return;
    const el = listRef.current.querySelector(`[data-idx="${activeIdx}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [activeIdx]);

  const selectResult = (r) => {
    setOpen(false);
    if (r.type === 'product') {
      navigate('/products', { state: { openProductId: r.id } });
    } else if (r.type === 'order') {
      navigate('/orders', { state: { openOrderId: r.id } });
    } else if (r.type === 'delivery') {
      navigate(`/deliveries/${r.id}`);
    } else if (r.type === 'costLot') {
      navigate('/lots', { state: { openLotId: r.id } });
    } else if (r.type === 'expense') {
      navigate('/expenses', { state: { focusExpenseId: r.id } });
    } else if (r.type === 'invoice') {
      navigate('/invoices', { state: { focusInvoiceId: r.id } });
    } else if (r.type === 'customer') {
      navigate('/customers', { state: { openCustomerId: r.id } });
    } else if (r.type === 'vendor') {
      // Vendors don't have a standalone page; the Purchases page is
      // where vendors are managed via the New PO drawer's picker.
      navigate('/purchases');
    } else if (r.type === 'purchaseOrder') {
      navigate('/purchases', { state: { openPoId: r.id } });
    } else if (r.type === 'capital') {
      navigate('/finance', { state: { focusEntryId: r.id } });
    } else if (r.type === 'user') {
      navigate('/users', { state: { focusUserId: r.id } });
    } else if (r.type === 'automation') {
      navigate('/automations', { state: { focusAutomationId: r.id } });
    }
  };

  if (!open) return null;

  const totalCounts = {
    product: data.products.length,
    order: data.orders.length,
    delivery: data.deliveries.length,
    costLot: data.costLots.length,
    expense: data.expenses.length,
    invoice: data.invoices.length,
    customer: (data.customers || []).length,
    vendor: (data.vendors || []).length,
    purchaseOrder: (data.purchaseOrders || []).length,
    capital: (data.capitalEntries || []).length,
    user: (data.users || []).length,
    automation: (data.automations || []).length,
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center px-4 pt-[10vh]"
      onClick={() => setOpen(false)}
    >
      <div
        className="absolute inset-0 bg-slate-950/50 backdrop-blur-sm"
        aria-hidden
      />
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-950"
      >
        {/* Search input */}
        <div className="flex items-center gap-3 border-b border-slate-200 px-4 dark:border-slate-800">
          <Search size={16} className="shrink-0 text-slate-400" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search products, customers, orders, POs, vendors, deliveries…"
            className="h-14 w-full bg-transparent text-base outline-none placeholder:text-slate-400 dark:text-slate-100"
          />
          {loading && (
            <Spinner size={14} className="shrink-0" />
          )}
          <button
            onClick={reload}
            title="Refresh data"
            className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
          >
            <RefreshCw size={13} />
          </button>
          <button
            onClick={() => setOpen(false)}
            className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
          >
            <X size={14} />
          </button>
        </div>

        {/* Results */}
        <div ref={listRef} className="max-h-[60vh] overflow-y-auto">
          {!query.trim() ? (
            <div className="px-6 py-10 text-center">
              <div className="mb-2 text-sm text-slate-500 dark:text-slate-400">
                {loaded
                  ? 'Type to search across products, customers, orders, POs, vendors, deliveries, stocks, capital, expenses, invoices, automations, and team.'
                  : loading
                    ? 'Loading data…'
                    : 'Searching… cached data ready.'}
              </div>
              <div className="text-xs text-slate-400">
                {loaded &&
                  `${totalCounts.product} products · ${totalCounts.customer} customers · ${totalCounts.order} orders · ${totalCounts.purchaseOrder} POs · ${totalCounts.vendor} vendors · ${totalCounts.delivery} deliveries · ${totalCounts.costLot} stocks · ${totalCounts.capital} capital · ${totalCounts.expense} expenses · ${totalCounts.invoice} invoices · ${totalCounts.automation} automations · ${totalCounts.user} team`}
              </div>
            </div>
          ) : results.length === 0 ? (
            <div className="px-6 py-10 text-center text-sm text-slate-500">
              {loading ? (
                <span className="inline-flex items-center gap-2">
                  <Spinner size={14} /> Loading…
                </span>
              ) : (
                `No matches for "${query}".`
              )}
            </div>
          ) : (
            <div className="py-2">
              {SECTION_ORDER.map((type) => {
                const items = grouped[type];
                if (!items?.length) return null;
                const Icon = SECTION_ICON[type];
                return (
                  <div key={type} className="px-2 pb-2">
                    <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-400">
                      {SECTION_LABEL[type]} · {items.length}
                    </div>
                    {items.map((r) => {
                      const isActive = r._flatIdx === activeIdx;
                      return (
                        <button
                          key={`${r.type}-${r.id}`}
                          data-idx={r._flatIdx}
                          onMouseEnter={() => setActiveIdx(r._flatIdx)}
                          onClick={() => selectResult(r)}
                          className={clsx(
                            'flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition',
                            isActive
                              ? 'bg-gradient-to-r from-emerald-500/10 to-teal-500/10 text-slate-900 dark:from-emerald-500/15 dark:to-teal-500/15 dark:text-white'
                              : 'text-slate-700 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800/60',
                          )}
                        >
                          <ResultLeading type={type} Icon={Icon} payload={r.payload} />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-medium">
                              {r.title}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                              <ResultSubtitle type={type} payload={r.payload} fallback={r.subtitle} />
                            </div>
                          </div>
                          <div className="shrink-0 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                            {r.meta}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/60 px-4 py-2 text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-900/40 dark:text-slate-400">
          <div className="flex items-center gap-3">
            <span>
              <kbd className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] dark:border-slate-700 dark:bg-slate-800">
                ↑
              </kbd>{' '}
              <kbd className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] dark:border-slate-700 dark:bg-slate-800">
                ↓
              </kbd>{' '}
              navigate
            </span>
            <span>
              <kbd className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] dark:border-slate-700 dark:bg-slate-800">
                ↵
              </kbd>{' '}
              open
            </span>
            <span>
              <kbd className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] dark:border-slate-700 dark:bg-slate-800">
                esc
              </kbd>{' '}
              close
            </span>
          </div>
          <span>Searches last 90 days</span>
        </div>
      </div>
    </div>
  );
}

// Leading visual for a result row — product/customer get a thumbnail or
// initials avatar; everything else falls back to the section's icon.
function ResultLeading({ type, Icon, payload }) {
  if (type === 'product') {
    const src = resolveAssetUrl(payload?.images?.[0]?.src);
    if (src) {
      return (
        <img
          src={src}
          alt=""
          className="h-9 w-9 shrink-0 rounded-md object-cover ring-1 ring-slate-200 dark:ring-slate-700"
        />
      );
    }
  }
  if (type === 'customer') {
    const initials =
      `${(payload?.firstName || '')[0] || ''}${(payload?.lastName || '')[0] || ''}`.toUpperCase() ||
      (payload?.phone || '?').slice(-2);
    return (
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-fuchsia-500/15 text-[11px] font-bold text-fuchsia-700 ring-1 ring-fuchsia-500/30 dark:text-fuchsia-300">
        {initials}
      </div>
    );
  }
  return (
    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-slate-100 dark:bg-slate-800">
      <Icon size={14} className={SECTION_COLOR[type]} />
    </div>
  );
}

// Type-specific subtitle: products show a stock chip, customers show
// segment + orders + total spend + star rating. Everything else falls
// back to the plain text the matcher produced.
function ResultSubtitle({ type, payload, fallback }) {
  if (type === 'product') {
    const stock =
      typeof payload?.stock_quantity === 'number' ? payload.stock_quantity : null;
    const outOfStock = payload?.stock_status === 'outofstock' || stock === 0;
    const onSale = Number(payload?.sale_price) > 0;
    const price = onSale
      ? Number(payload.sale_price)
      : Number(payload?.price) || Number(payload?.regular_price) || 0;
    const regularPrice = Number(payload?.regular_price) || 0;
    const category = payload?.categories?.[0]?.name;
    return (
      <>
        {outOfStock ? (
          <span className="rounded-md bg-rose-500/10 px-1 py-0.5 font-semibold text-rose-600 dark:text-rose-400">
            Out of stock
          </span>
        ) : (
          stock != null && (
            <span className="rounded-md bg-emerald-500/10 px-1 py-0.5 font-semibold text-emerald-600 dark:text-emerald-400">
              stock: {stock}
            </span>
          )
        )}
        {price > 0 && (
          <span className="inline-flex items-center gap-1">
            ৳{fmtMoney(price)}
            {onSale && regularPrice > price && (
              <span className="text-slate-400 line-through">
                ৳{fmtMoney(regularPrice)}
              </span>
            )}
          </span>
        )}
        {payload?.sku && <span className="opacity-70">{payload.sku}</span>}
        {category && <span className="opacity-70">{category}</span>}
      </>
    );
  }
  if (type === 'customer') {
    const seg = (payload?.segment || '').toLowerCase();
    const orders = payload?.stats?.totalOrders || 0;
    const spent = payload?.stats?.totalSpent || 0;
    const stars = payload?.starRating || 0;
    return (
      <>
        {seg && (
          <span
            className={clsx(
              'rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ring-1',
              SEGMENT_TONE[seg] || SEGMENT_TONE.bronze,
            )}
          >
            {seg}
          </span>
        )}
        <span>
          {orders} order{orders === 1 ? '' : 's'}
        </span>
        <span>৳{fmtMoney(spent)}</span>
        {stars > 0 && (
          <span className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-300">
            {stars}
            <Star size={9} className="fill-current" />
          </span>
        )}
        {payload?.phone && (
          <span className="opacity-70">{payload.phone}</span>
        )}
      </>
    );
  }
  return <span className="truncate">{fallback}</span>;
}
