import { useEffect, useRef, useState } from 'react';
import { Check, Plus, Settings, ChevronDown, Tag } from 'lucide-react';
import {
  setOrderPortalStatus,
  clearOrderPortalStatus,
} from '../api/client.js';
import { useToast } from './Toast.jsx';
import OrderStatusManager from './OrderStatusManager.jsx';
import Spinner from './Spinner.jsx';
import { COLOR_CHIP } from './orderStatusColors.js';

export function PortalStatusBadge({ status, size = 'sm' }) {
  if (!status) {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-md ring-1 px-1.5 py-0.5 text-[10px] font-semibold ${COLOR_CHIP.slate}`}
      >
        <Tag size={9} />
        none
      </span>
    );
  }
  const klass = COLOR_CHIP[status.color] || COLOR_CHIP.slate;
  const padding = size === 'sm' ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-1 text-[11px]';
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md ring-1 ${padding} font-semibold ${klass}`}
    >
      {status.name}
      {status.assigned === false && (
        <span className="opacity-50">·default</span>
      )}
    </span>
  );
}

export default function OrderStatusPicker({
  order,
  statuses,
  onChanged,
  onStatusesChanged,
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  const wrapRef = useRef(null);
  const toast = useToast();
  const current = order.portalStatus;

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const pick = async (s) => {
    if (busy) return;
    setBusy(true);
    try {
      await setOrderPortalStatus(order.id, s.id);
      toast.success(`Set to ${s.name}`);
      setOpen(false);
      onChanged?.();
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setBusy(false);
    }
  };

  const clear = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await clearOrderPortalStatus(order.id);
      toast.success('Cleared');
      setOpen(false);
      onChanged?.();
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="relative" ref={wrapRef}>
        <button
          onClick={(e) => {
            e.stopPropagation();
            setOpen((v) => !v);
          }}
          className="inline-flex items-center gap-1 rounded-md transition hover:opacity-80"
        >
          <PortalStatusBadge status={current} />
          <ChevronDown size={10} className="text-slate-400" />
        </button>

        {open && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute right-0 top-full z-30 mt-1 w-56 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-950"
          >
            <div className="border-b border-slate-200/70 px-3 py-2 text-[10px] uppercase tracking-wider text-slate-500 dark:border-slate-800/70 dark:text-slate-400">
              Set portal status
            </div>
            {busy && (
              <div className="flex items-center justify-center py-3">
                <Spinner size={16} />
              </div>
            )}
            {!busy && statuses.length === 0 && (
              <div className="px-3 py-3 text-xs text-slate-500">
                No statuses yet — create one.
              </div>
            )}
            {!busy && (
              <ul className="max-h-64 overflow-y-auto py-1">
                {statuses.map((s) => {
                  const isCurrent =
                    current?.id === s.id && current?.assigned !== false;
                  return (
                    <li key={s.id}>
                      <button
                        onClick={() => pick(s)}
                        className={`flex w-full items-center justify-between px-3 py-2 text-left text-xs transition hover:bg-slate-100 dark:hover:bg-slate-800/60 ${
                          isCurrent
                            ? 'bg-slate-50 dark:bg-slate-900'
                            : ''
                        }`}
                      >
                        <PortalStatusBadge status={s} />
                        {isCurrent && (
                          <Check
                            size={12}
                            className="shrink-0 text-emerald-500"
                          />
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="flex items-stretch border-t border-slate-200/70 dark:border-slate-800/70">
              {current?.assigned && (
                <button
                  onClick={clear}
                  className="flex flex-1 items-center justify-center gap-1 px-3 py-2 text-[11px] font-semibold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800/60"
                >
                  Clear
                </button>
              )}
              <button
                onClick={() => {
                  setOpen(false);
                  setManageOpen(true);
                }}
                className="flex flex-1 items-center justify-center gap-1 px-3 py-2 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-950/30"
              >
                <Settings size={11} />
                Manage
              </button>
            </div>
          </div>
        )}
      </div>

      {manageOpen && (
        <OrderStatusManager
          statuses={statuses}
          onClose={() => setManageOpen(false)}
          onChanged={() => {
            onStatusesChanged?.();
            onChanged?.();
          }}
        />
      )}
    </>
  );
}

