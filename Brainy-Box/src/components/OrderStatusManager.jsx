import { useEffect, useState } from 'react';
import { X, Plus, Trash2, Save, Star } from 'lucide-react';
import {
  fetchOrderStatuses,
  createOrderStatus,
  updateOrderStatusApi,
  deleteOrderStatusApi,
} from '../api/client.js';
import { useToast } from './Toast.jsx';
import { useDialog } from './Dialog.jsx';
import Spinner from './Spinner.jsx';
import { COLOR_CHIP } from './orderStatusColors.js';

const COLORS = Object.keys(COLOR_CHIP);

// Mirrors the backend's WC_STATUSES allowlist in orderStatuses.controller.js.
const WC_STATUS_OPTIONS = [
  { value: '', label: 'No stock effect' },
  { value: 'pending', label: 'Pending (restore stock)' },
  { value: 'processing', label: 'Processing (take stock)' },
  { value: 'on-hold', label: 'On hold (no stock effect)' },
  { value: 'completed', label: 'Completed (take stock)' },
  { value: 'cancelled', label: 'Cancelled (restore stock)' },
  { value: 'refunded', label: 'Refunded (restore stock)' },
  { value: 'failed', label: 'Failed (restore stock)' },
];

export default function OrderStatusManager({ statuses: seed, onClose, onChanged }) {
  const [items, setItems] = useState(seed || []);
  const [loading, setLoading] = useState(!seed);
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState({ name: '', color: 'slate' });
  const toast = useToast();
  const dialog = useDialog();

  const reload = async () => {
    setLoading(true);
    try {
      const r = await fetchOrderStatuses();
      setItems(r.items || []);
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!seed) reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onCreate = async (e) => {
    e.preventDefault();
    if (!draft.name.trim()) return;
    setCreating(true);
    try {
      await createOrderStatus({
        name: draft.name.trim(),
        color: draft.color,
      });
      setDraft({ name: '', color: 'slate' });
      await reload();
      onChanged?.();
      toast.success('Status created');
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setCreating(false);
    }
  };

  const onPatch = async (id, patch) => {
    try {
      await updateOrderStatusApi(id, patch);
      await reload();
      onChanged?.();
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    }
  };

  const onDelete = async (s) => {
    const ok = await dialog.confirm({
      title: `Delete ${s.name}?`,
      message:
        'This removes the status from your portal. Any orders using it will need to be reassigned.',
      confirmLabel: 'Delete',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await deleteOrderStatusApi(s.id);
      await reload();
      onChanged?.();
      toast.success('Deleted');
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    }
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto px-4 py-10">
      <div
        className="fixed inset-0 bg-slate-950/45 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden
      />
      <div className="relative w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950">
        <div className="flex items-center justify-between border-b border-slate-200/70 px-5 py-4 dark:border-slate-800/70">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Portal order statuses
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Custom workflow stages for your orders. Optionally map a
              status to a WooCommerce stage below so picking it also
              takes/returns stock — otherwise it's purely cosmetic.
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X size={16} />
          </button>
        </div>

        <div className="space-y-4 px-5 py-4">
          {loading ? (
            <Spinner.Block />
          ) : items.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
              No statuses yet. Create your first one below.
            </div>
          ) : (
            <ul className="divide-y divide-slate-200/60 rounded-xl border border-slate-200 dark:divide-slate-800/60 dark:border-slate-800">
              {items.map((s) => (
                <li
                  key={s.id}
                  className="space-y-2 px-3 py-2.5"
                >
                <div className="flex items-center gap-2">
                  <input
                    value={s.name}
                    onChange={(e) =>
                      setItems((arr) =>
                        arr.map((x) =>
                          x.id === s.id ? { ...x, name: e.target.value } : x,
                        ),
                      )
                    }
                    onBlur={(e) => {
                      const next = e.target.value.trim();
                      if (next && next !== s.name) onPatch(s.id, { name: next });
                    }}
                    className="h-8 flex-1 rounded-lg border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                  <ColorPicker
                    value={s.color}
                    onChange={(c) => onPatch(s.id, { color: c })}
                  />
                  <button
                    onClick={() => onPatch(s.id, { isDefault: !s.isDefault })}
                    title={
                      s.isDefault
                        ? 'Default for new orders'
                        : 'Make default for new orders'
                    }
                    className={`inline-flex h-8 w-8 items-center justify-center rounded-lg transition ${
                      s.isDefault
                        ? 'bg-emerald-500/15 text-emerald-700 ring-1 ring-emerald-500/30 dark:text-emerald-300'
                        : 'text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Star size={13} fill={s.isDefault ? 'currentColor' : 'none'} />
                  </button>
                  <button
                    onClick={() => onDelete(s)}
                    title="Delete"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
                <label className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  Picking this status also:
                  <select
                    value={s.mapsToWcStatus || ''}
                    onChange={(e) =>
                      onPatch(s.id, { mapsToWcStatus: e.target.value })
                    }
                    className="h-7 flex-1 rounded-lg border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    {WC_STATUS_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
                </li>
              ))}
            </ul>
          )}

          <form
            onSubmit={onCreate}
            className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/50 p-3 dark:border-slate-800 dark:bg-slate-900/30"
          >
            <input
              value={draft.name}
              onChange={(e) =>
                setDraft((d) => ({ ...d, name: e.target.value }))
              }
              placeholder="New status name (e.g. Packed)"
              className="h-8 flex-1 rounded-lg border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            <ColorPicker
              value={draft.color}
              onChange={(c) => setDraft((d) => ({ ...d, color: c }))}
            />
            <button
              type="submit"
              disabled={creating || !draft.name.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm disabled:opacity-50"
            >
              {creating ? <Spinner size={12} /> : <Plus size={12} />}
              Add
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

function ColorPicker({ value, onChange }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex h-8 w-8 items-center justify-center rounded-lg ring-1 ${COLOR_CHIP[value] || COLOR_CHIP.slate}`}
        title={`Color · ${value}`}
      >
        <span className="text-[10px] font-bold">●</span>
      </button>
      {open && (
        <div
          className="absolute right-0 top-full z-50 mt-1 grid w-40 grid-cols-5 gap-1 rounded-xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-800 dark:bg-slate-950"
          onMouseLeave={() => setOpen(false)}
        >
          {COLORS.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => {
                onChange(c);
                setOpen(false);
              }}
              className={`h-6 w-6 rounded ring-1 ${COLOR_CHIP[c]}`}
              title={c}
            />
          ))}
        </div>
      )}
    </div>
  );
}
