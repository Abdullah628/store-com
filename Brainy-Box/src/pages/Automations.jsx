import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Zap,
  Trash2,
  Power,
  FileText,
  Pencil,
  History,
  BarChart3,
  Workflow,
} from 'lucide-react';
import clsx from 'clsx';
import {
  fetchAutomations,
  deleteAutomation,
  toggleAutomation,
} from '../api/client.js';
import TopBar from '../components/TopBar.jsx';
import Skeleton from '../components/Skeleton.jsx';
import RefreshButton from '../components/RefreshButton.jsx';
import { useToast } from '../components/Toast.jsx';
import { useDialog } from '../components/Dialog.jsx';
import { useAuth } from '../hooks/useAuth.jsx';

// Automation list page. Creating / editing happens in the visual builder
// at /automations/flow/new and /automations/flow/:id/edit — there is no
// form-based fallback any more.

export default function Automations() {
  const { user } = useAuth();
  const isOwner = ['master', 'owner', 'manager'].includes(user?.role);
  const toast = useToast();
  const dialog = useDialog();
  const navigate = useNavigate();
  const [items, setItems] = useState(null);
  const [triggers, setTriggers] = useState([]);
  const [refreshing, setRefreshing] = useState(false);

  const load = async ({ refresh = false } = {}) => {
    if (refresh) setRefreshing(true);
    try {
      const r = await fetchAutomations();
      setItems(r.items || []);
      setTriggers(r.triggers || []);
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onToggle = async (a) => {
    try {
      await toggleAutomation(a.id, !a.isActive);
      toast.success(a.isActive ? 'Paused' : 'Activated');
      load({ refresh: true });
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    }
  };

  const onDelete = async (a) => {
    const ok = await dialog.confirm({
      title: `Delete "${a.title}"?`,
      message: 'This permanently removes the automation. Logs are preserved.',
      variant: 'danger',
      confirmLabel: 'Delete',
    });
    if (!ok) return;
    try {
      await deleteAutomation(a.id);
      toast.success('Deleted');
      load({ refresh: true });
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    }
  };

  const triggerLabel = (a) => {
    const list = Array.isArray(a.triggers) && a.triggers.length
      ? a.triggers
      : a.trigger?.event
        ? [a.trigger]
        : [];
    if (!list.length) return '—';
    const firstLabel =
      triggers.find((t) => t.event === list[0].event)?.label || list[0].event;
    return list.length > 1
      ? `${firstLabel} +${list.length - 1} more`
      : firstLabel;
  };

  return (
    <>
      <TopBar
        title="Automation"
        subtitle={items ? `${items.length} automation${items.length === 1 ? '' : 's'}` : ''}
        right={
          <>
            <Link
              to="/automations/logs"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white/70 px-3 text-xs font-medium text-slate-600 hover:bg-white dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300"
            >
              <History size={13} />
              View logs
            </Link>
            <RefreshButton onClick={() => load({ refresh: true })} spinning={refreshing} />
            {isOwner && (
              <Link
                to="/automations/flow/new"
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 px-3 text-xs font-semibold text-white shadow-md shadow-emerald-500/30"
              >
                <Workflow size={13} />
                New automation
              </Link>
            )}
          </>
        }
      />

      {!items ? (
        <div className="space-y-2">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} height="h-20" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white/40 p-10 text-center dark:border-slate-700 dark:bg-slate-900/30">
          <Zap size={32} className="mx-auto mb-2 text-slate-400" />
          <div className="text-sm font-medium text-slate-700 dark:text-slate-300">
            No automations yet
          </div>
          <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
            Build a workflow that fires automatically on events like new
            orders, completed deliveries, or a customer reaching VIP status —
            then sends emails on autopilot.
          </p>
          {isOwner && (
            <Link
              to="/automations/flow/new"
              className="mx-auto mt-4 inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 px-3 py-2 text-xs font-semibold text-white shadow-md"
            >
              <Workflow size={13} /> Create your first automation
            </Link>
          )}
        </div>
      ) : (
        <ul className="space-y-2">
          {items.map((a) => (
            <li
              key={a.id}
              className="glass cursor-pointer rounded-2xl p-4 shadow-sm transition hover:shadow-md"
              onClick={() => navigate(`/automations/${a.id}`)}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <div className="text-base font-bold text-slate-900 dark:text-white">
                      {a.title}
                    </div>
                    <span
                      className={clsx(
                        'inline-block rounded-md px-2 py-0.5 text-[10px] font-bold ring-1',
                        a.isActive
                          ? 'bg-emerald-500/15 text-emerald-700 ring-emerald-500/30 dark:text-emerald-300'
                          : 'bg-slate-500/15 text-slate-600 ring-slate-500/30 dark:text-slate-400',
                      )}
                    >
                      {a.isActive ? 'Active' : 'Paused'}
                    </span>
                  </div>
                  {a.description && (
                    <p className="mt-0.5 text-xs text-slate-500">
                      {a.description}
                    </p>
                  )}
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="inline-flex items-center gap-1 rounded-md bg-sky-500/10 px-2 py-0.5 font-semibold text-sky-700 ring-1 ring-sky-500/20 dark:text-sky-300">
                      <Zap size={10} /> {triggerLabel(a)}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-md bg-slate-500/10 px-2 py-0.5 font-semibold text-slate-700 ring-1 ring-slate-500/20 dark:text-slate-300">
                      <FileText size={10} /> {a.actions?.length || 0}{' '}
                      step{(a.actions?.length || 0) === 1 ? '' : 's'}
                    </span>
                    <span className="text-slate-500">
                      {a.stats?.runs || 0} runs · {a.stats?.sent || 0} sent ·{' '}
                      {a.stats?.failed || 0} failed
                    </span>
                  </div>
                </div>
                <div
                  className="flex items-center gap-1"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    onClick={() => navigate(`/automations/${a.id}`)}
                    title="View analytics"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-sky-600 hover:bg-sky-50 dark:hover:bg-sky-950/30"
                  >
                    <BarChart3 size={14} />
                  </button>
                  <button
                    onClick={() => navigate(`/automations/flow/${a.id}/edit`)}
                    title="Edit automation"
                    disabled={!isOwner}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-emerald-600 hover:bg-emerald-50 disabled:opacity-30 dark:hover:bg-emerald-950/30"
                  >
                    <Pencil size={14} />
                  </button>
                  <button
                    onClick={() => onToggle(a)}
                    title={a.isActive ? 'Pause' : 'Activate'}
                    disabled={!isOwner}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-slate-800"
                  >
                    <Power size={14} />
                  </button>
                  <button
                    onClick={() => onDelete(a)}
                    title="Delete"
                    disabled={!isOwner}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-rose-500 hover:bg-rose-50 disabled:opacity-30 dark:hover:bg-rose-950/30"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
