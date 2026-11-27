import { useEffect, useState } from 'react';
import { Plus, Percent, Truck as TruckIcon, Tag } from 'lucide-react';
import TopBar from '../components/TopBar.jsx';
import DataTable from '../components/DataTable.jsx';
import CouponDrawer from '../components/CouponDrawer.jsx';
import { useToast } from '../components/Toast.jsx';
import { fetchCoupons, toggleCoupon } from '../api/client.js';

function statusOf(c) {
  if (!c.isActive) return { label: 'Disabled', cls: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400' };
  const now = new Date();
  if (c.endsAt && new Date(c.endsAt) < now) {
    return { label: 'Expired', cls: 'bg-rose-500/15 text-rose-700 dark:text-rose-300' };
  }
  if (c.startsAt && new Date(c.startsAt) > now) {
    return { label: 'Scheduled', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' };
  }
  if (c.usageLimitTotal != null && c.usedCount >= c.usageLimitTotal) {
    return { label: 'Used up', cls: 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300' };
  }
  return { label: 'Active', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' };
}

function valueLabel(c) {
  if (c.type === 'free_shipping') return 'Free shipping';
  if (c.type === 'percentage') return `${c.value}% off`;
  return `৳${c.value} off`;
}

function eligibilitySummary(c) {
  const bits = [];
  const a = c.audience || {};
  if (a.segments?.length) bits.push(a.segments.join('/'));
  if (a.includeTags?.length) bits.push(`+${a.includeTags.join(',')}`);
  if (a.minLifetimeOrders) bits.push(`≥${a.minLifetimeOrders} orders`);
  if (c.maxLifetimeOrders != null) bits.push(`≤${c.maxLifetimeOrders} orders`);
  if (c.minOrderAmount) bits.push(`min ৳${c.minOrderAmount}`);
  if (c.assignedCustomerId) bits.push('1 customer');
  return bits.length ? bits.join(' · ') : 'Everyone';
}

export default function Coupons() {
  const toast = useToast();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(null); // null | 'new' | coupon

  async function load() {
    setLoading(true);
    try {
      const r = await fetchCoupons();
      setItems(r.items || []);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to load coupons.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  const onToggle = async (c, e) => {
    e.stopPropagation();
    try {
      const saved = await toggleCoupon(c.id, !c.isActive);
      setItems((list) => list.map((x) => (x.id === saved.id ? saved : x)));
    } catch (err) {
      toast.error(err.response?.data?.error || 'Update failed.');
    }
  };

  return (
    <div className="flex h-[calc(100vh-4rem)] flex-col">
      <TopBar
        title="Coupons"
        right={
          <button
            type="button"
            onClick={() => setEditing('new')}
            className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            <Plus size={14} /> New coupon
          </button>
        }
      />
      <div className="flex-1 overflow-y-auto p-4">
        <DataTable
          loading={loading}
          rows={items}
          rowLabel="coupons"
          onRowClick={(c) => setEditing(c)}
          emptyState={{
            icon: Percent,
            title: 'No coupons yet',
            message: 'Click "New coupon" to create your first discount code.',
          }}
          columns={[
            {
              key: 'code',
              label: 'Code',
              sortable: true,
              accessor: (c) => c.code,
              render: (c) => (
                <div>
                  <div className="flex items-center gap-1.5 font-mono font-semibold text-slate-900 dark:text-white">
                    {c.type === 'free_shipping' ? <TruckIcon size={13} /> : <Tag size={13} />}
                    {c.code}
                  </div>
                  {c.description && (
                    <div className="truncate text-[11px] text-slate-500">{c.description}</div>
                  )}
                </div>
              ),
            },
            {
              key: 'value',
              label: 'Discount',
              render: (c) => (
                <span className="font-medium text-slate-700 dark:text-slate-200">
                  {valueLabel(c)}
                </span>
              ),
            },
            {
              key: 'eligibility',
              label: 'Eligibility',
              render: (c) => (
                <span className="text-xs text-slate-500">{eligibilitySummary(c)}</span>
              ),
            },
            {
              key: 'usage',
              label: 'Usage',
              accessor: (c) => (c.popupCodeMode === 'unique' ? c.aggregateUsedCount : c.usedCount) || 0,
              sortable: true,
              render: (c) =>
                c.popupCodeMode === 'unique' ? (
                  <span className="font-mono text-xs text-slate-600 dark:text-slate-300">
                    {c.aggregateUsedCount || 0}
                    <span className="ml-1 text-[10px] text-slate-400">
                      ({c.clonesIssued || 0} codes issued)
                    </span>
                  </span>
                ) : (
                  <span className="font-mono text-xs text-slate-600 dark:text-slate-300">
                    {c.usedCount || 0}
                    {c.usageLimitTotal != null ? ` / ${c.usageLimitTotal}` : ''}
                  </span>
                ),
            },
            {
              key: 'source',
              label: 'Source',
              render: (c) => (
                <span className="text-[11px] text-slate-500">
                  {c.source === 'popup_lead_capture' ? 'Popup' : 'Manual'}
                  {c.isPopupOffer && ' · Popup offer'}
                </span>
              ),
            },
            {
              key: 'status',
              label: 'Status',
              render: (c) => {
                const s = statusOf(c);
                return (
                  <span className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${s.cls}`}>
                    {s.label}
                  </span>
                );
              },
            },
            {
              key: 'actions',
              label: '',
              stopRowClick: true,
              align: 'right',
              render: (c) => (
                <button
                  type="button"
                  onClick={(e) => onToggle(c, e)}
                  className="rounded-md border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  {c.isActive ? 'Disable' : 'Enable'}
                </button>
              ),
            },
          ]}
        />
      </div>

      {editing && (
        <CouponDrawer
          coupon={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            setItems((list) => {
              const exists = list.some((x) => x.id === saved.id);
              return exists ? list.map((x) => (x.id === saved.id ? saved : x)) : [saved, ...list];
            });
            setEditing(null);
          }}
          onDeleted={(id) => {
            setItems((list) => list.filter((x) => x.id !== id));
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}
