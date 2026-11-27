import { useEffect, useState } from 'react';
import { Plus, Sparkles } from 'lucide-react';
import TopBar from '../components/TopBar.jsx';
import DataTable from '../components/DataTable.jsx';
import PopupCampaignDrawer from '../components/PopupCampaignDrawer.jsx';
import { useToast } from '../components/Toast.jsx';
import { fetchPopupCampaigns, togglePopupCampaign } from '../api/client.js';

function statusOf(c) {
  if (!c.isActive) return { label: 'Disabled', cls: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400' };
  const now = new Date();
  if (c.endsAt && new Date(c.endsAt) < now) {
    return { label: 'Expired', cls: 'bg-rose-500/15 text-rose-700 dark:text-rose-300' };
  }
  if (c.startsAt && new Date(c.startsAt) > now) {
    return { label: 'Scheduled', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' };
  }
  if (!c.couponId || c.couponId.isActive === false) {
    return { label: 'Coupon inactive', cls: 'bg-rose-500/15 text-rose-700 dark:text-rose-300' };
  }
  return { label: 'Active', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' };
}

function targetLabel(c) {
  if (c.targetVisitor === 'registered') return 'Registered only';
  if (c.targetVisitor === 'unregistered') return 'Unregistered only';
  return 'Everyone';
}

function triggerLabel(c) {
  if (c.trigger?.mode === 'delay') return `After ${c.trigger.delaySeconds || 8}s`;
  return 'On add to cart';
}

export default function PopupCampaigns() {
  const toast = useToast();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(null); // null | 'new' | campaign

  async function load() {
    setLoading(true);
    try {
      const r = await fetchPopupCampaigns();
      setItems(r.items || []);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to load campaigns.');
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
      const saved = await togglePopupCampaign(c.id, !c.isActive);
      setItems((list) => list.map((x) => (x.id === saved.id ? saved : x)));
    } catch (err) {
      toast.error(err.response?.data?.error || 'Update failed.');
    }
  };

  return (
    <div className="flex h-[calc(100vh-4rem)] flex-col">
      <TopBar
        title="Popup campaigns"
        subtitle="The cart discount popup — one or more targeted offers, each with its own coupon, audience, and trigger."
        right={
          <button
            type="button"
            onClick={() => setEditing('new')}
            className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            <Plus size={14} /> New campaign
          </button>
        }
      />
      <div className="flex-1 overflow-y-auto p-4">
        <DataTable
          loading={loading}
          rows={items}
          rowLabel="campaigns"
          onRowClick={(c) => setEditing(c)}
          emptyState={{
            icon: Sparkles,
            title: 'No popup campaigns yet',
            message: 'Click "New campaign" to show your first cart discount offer.',
          }}
          columns={[
            {
              key: 'name',
              label: 'Campaign',
              sortable: true,
              accessor: (c) => c.name,
              render: (c) => (
                <div>
                  <div className="font-semibold text-slate-900 dark:text-white">{c.name}</div>
                  {c.couponId?.code && (
                    <div className="font-mono text-[11px] text-slate-500">{c.couponId.code}</div>
                  )}
                </div>
              ),
            },
            {
              key: 'target',
              label: 'Audience',
              render: (c) => <span className="text-xs text-slate-500">{targetLabel(c)}</span>,
            },
            {
              key: 'trigger',
              label: 'Trigger',
              render: (c) => <span className="text-xs text-slate-500">{triggerLabel(c)}</span>,
            },
            {
              key: 'priority',
              label: 'Priority',
              accessor: (c) => c.priority || 0,
              sortable: true,
              render: (c) => (
                <span className="font-mono text-xs text-slate-600 dark:text-slate-300">{c.priority || 0}</span>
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
        <PopupCampaignDrawer
          campaign={editing === 'new' ? null : editing}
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
