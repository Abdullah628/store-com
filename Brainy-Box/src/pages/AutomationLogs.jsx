import { Fragment, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Clock,
  Mail,
  Filter,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import clsx from 'clsx';
import {
  fetchAutomations,
  fetchAllAutomationLogs,
  fetchAutomationLogs,
} from '../api/client.js';
import TopBar from '../components/TopBar.jsx';
import Skeleton from '../components/Skeleton.jsx';
import RefreshButton from '../components/RefreshButton.jsx';
import { useToast } from '../components/Toast.jsx';
import { formatDMYTime } from '../utils/datetime.js';

const STATUS_OPTIONS = [
  { value: 'all', label: 'All' },
  { value: 'success', label: 'Success' },
  { value: 'partial', label: 'Partial' },
  { value: 'failed', label: 'Failed' },
  { value: 'running', label: 'Running' },
  { value: 'skipped', label: 'Skipped' },
];

function StatusPill({ status }) {
  const cfg = {
    success: { Icon: CheckCircle2, className: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' },
    partial: { Icon: AlertTriangle, className: 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300' },
    failed:  { Icon: XCircle,       className: 'bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300' },
    running: { Icon: Clock,         className: 'bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300' },
    skipped: { Icon: AlertTriangle, className: 'bg-slate-100 text-slate-600 dark:bg-slate-500/15 dark:text-slate-300' },
  }[status] || {
    Icon: AlertTriangle,
    className: 'bg-slate-100 text-slate-600 dark:bg-slate-500/15 dark:text-slate-300',
  };
  const { Icon, className } = cfg;
  return (
    <span className={clsx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium', className)}>
      <Icon size={12} />
      {status}
    </span>
  );
}

function fmt(d) {
  if (!d) return '—';
  return formatDMYTime(d) || '—';
}

function actionLabel(a) {
  if (a.type === 'wait') {
    const ms = a.detail?.waitMs || 0;
    const mins = Math.round(ms / 60000);
    return `Wait ${mins}m`;
  }
  if (a.type === 'send-email') return 'Send email';
  if (a.type === 'send-whatsapp') return 'Send WhatsApp';
  if (a.type === 'send-facebook') return 'Send Facebook';
  if (a.type === 'send-sms') return 'Send SMS';
  return a.type;
}

export default function AutomationLogs() {
  const toast = useToast();
  const [items, setItems] = useState(null);
  const [automations, setAutomations] = useState([]);
  const [refreshing, setRefreshing] = useState(false);
  const [filters, setFilters] = useState({
    automationId: 'all',
    status: 'all',
    limit: 200,
  });
  const [expanded, setExpanded] = useState(() => new Set());

  const load = async ({ refresh = false } = {}) => {
    if (refresh) setRefreshing(true);
    try {
      const params = { limit: filters.limit };
      if (filters.status !== 'all') params.status = filters.status;
      // Per-automation endpoint when one is picked, else company-wide.
      const r =
        filters.automationId !== 'all'
          ? await fetchAutomationLogs(filters.automationId, params)
          : await fetchAllAutomationLogs(params);
      setItems(r.items || []);
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchAutomations()
      .then((r) => setAutomations(r.items || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.automationId, filters.status, filters.limit]);

  const counters = useMemo(() => {
    const c = { success: 0, partial: 0, failed: 0, running: 0, skipped: 0 };
    for (const l of items || []) {
      if (c[l.status] !== undefined) c[l.status] += 1;
    }
    return c;
  }, [items]);

  const toggleRow = (id) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div>
      <TopBar
        title="Automation logs"
        subtitle="Every execution attempt across all automations."
        right={
          <>
            <Link
              to="/automations"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white/70 px-3 text-sm font-medium text-slate-600 hover:bg-white dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300"
            >
              <ArrowLeft size={14} />
              Back to automations
            </Link>
            <RefreshButton onClick={() => load({ refresh: true })} loading={refreshing} />
          </>
        }
      />

      {/* Summary strip */}
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
        {STATUS_OPTIONS.filter((o) => o.value !== 'all').map((o) => (
          <button
            key={o.value}
            onClick={() => setFilters((f) => ({ ...f, status: o.value }))}
            className={clsx(
              'rounded-xl border bg-white/60 px-4 py-3 text-left backdrop-blur transition hover:bg-white dark:bg-slate-900/60 dark:hover:bg-slate-900',
              filters.status === o.value
                ? 'border-emerald-500/60 ring-1 ring-emerald-500/40'
                : 'border-slate-200 dark:border-slate-800',
            )}
          >
            <div className="text-[11px] uppercase tracking-wide text-slate-500">{o.label}</div>
            <div className="mt-1 text-xl font-semibold text-slate-900 dark:text-white">
              {counters[o.value] ?? 0}
            </div>
          </button>
        ))}
      </div>

      {/* Filters */}
      <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white/60 p-3 backdrop-blur dark:border-slate-800 dark:bg-slate-900/50">
        <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
          <Filter size={14} /> Filter
        </div>
        <select
          value={filters.automationId}
          onChange={(e) => setFilters((f) => ({ ...f, automationId: e.target.value }))}
          className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-900"
        >
          <option value="all">All automations</option>
          {automations.map((a) => (
            <option key={a.id} value={a.id}>
              {a.title}
            </option>
          ))}
        </select>
        <select
          value={filters.status}
          onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}
          className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-900"
        >
          {STATUS_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <select
          value={filters.limit}
          onChange={(e) => setFilters((f) => ({ ...f, limit: Number(e.target.value) }))}
          className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-900"
        >
          <option value={100}>Last 100</option>
          <option value={200}>Last 200</option>
          <option value={500}>Last 500</option>
        </select>
        {(filters.automationId !== 'all' || filters.status !== 'all') && (
          <button
            onClick={() =>
              setFilters((f) => ({ ...f, automationId: 'all', status: 'all' }))
            }
            className="text-xs font-medium text-slate-500 underline-offset-2 hover:underline"
          >
            Reset
          </button>
        )}
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white/60 backdrop-blur dark:border-slate-800 dark:bg-slate-900/50">
        <table className="w-full text-sm">
          <thead className="bg-slate-50/70 text-left text-xs uppercase tracking-wide text-slate-500 dark:bg-slate-900/80">
            <tr>
              <th className="px-4 py-3 w-8"></th>
              <th className="px-4 py-3">When</th>
              <th className="px-4 py-3">Automation</th>
              <th className="px-4 py-3">Recipient</th>
              <th className="px-4 py-3">Trigger</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70">
            {items === null ? (
              Array.from({ length: 6 }).map((_, i) => (
                <tr key={i}>
                  <td colSpan={7} className="px-4 py-3">
                    <Skeleton className="h-5 w-full" />
                  </td>
                </tr>
              ))
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-sm text-slate-500">
                  No logs match these filters.
                </td>
              </tr>
            ) : (
              items.map((l) => {
                const isOpen = expanded.has(l.id);
                const ok = (l.actions || []).filter((a) => a.status === 'success').length;
                const fail = (l.actions || []).filter((a) => a.status === 'failed').length;
                return (
                  <Fragment key={l.id}>
                    <tr
                      className="cursor-pointer hover:bg-slate-50/60 dark:hover:bg-slate-900/30"
                      onClick={() => toggleRow(l.id)}
                    >
                      <td className="px-4 py-3 text-slate-400">
                        {isOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-slate-600 dark:text-slate-300">
                        {fmt(l.createdAt)}
                      </td>
                      <td className="px-4 py-3 text-slate-900 dark:text-white">
                        {l.automationId?.title || (
                          <span className="text-slate-400 italic">deleted</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                        <div className="flex flex-col leading-tight">
                          <span>
                            {l.customerId
                              ? `${l.customerId.firstName || ''} ${l.customerId.lastName || ''}`.trim() ||
                                l.recipientEmail ||
                                l.recipientPhone ||
                                '—'
                              : l.recipientEmail || l.recipientPhone || '—'}
                          </span>
                          {l.recipientEmail && (
                            <span className="text-xs text-slate-400">{l.recipientEmail}</span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500">{l.triggeredBy || '—'}</td>
                      <td className="px-4 py-3"><StatusPill status={l.status} /></td>
                      <td className="px-4 py-3 text-xs text-slate-500">
                        <span className="text-emerald-600 dark:text-emerald-300">{ok} ok</span>
                        {fail > 0 && (
                          <span className="ml-2 text-rose-600 dark:text-rose-300">{fail} failed</span>
                        )}
                      </td>
                    </tr>
                    {isOpen && (
                      <tr className="bg-slate-50/40 dark:bg-slate-900/30">
                        <td colSpan={7} className="px-4 py-3">
                          <div className="space-y-2">
                            <div className="text-xs text-slate-500">
                              Started {fmt(l.startedAt)} · Completed {fmt(l.completedAt)}
                              {l.idempotencyKey && (
                                <span className="ml-3 rounded bg-slate-200/60 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
                                  key: {l.idempotencyKey}
                                </span>
                              )}
                            </div>
                            <ol className="space-y-1">
                              {(l.actions || []).map((a, idx) => (
                                <li
                                  key={idx}
                                  className="flex items-start gap-2 rounded-lg border border-slate-200/70 bg-white/60 px-3 py-2 text-xs dark:border-slate-800/70 dark:bg-slate-950/40"
                                >
                                  {a.type === 'wait' ? (
                                    <Clock size={14} className="mt-0.5 text-amber-500" />
                                  ) : (
                                    <Mail size={14} className="mt-0.5 text-emerald-500" />
                                  )}
                                  <div className="flex-1">
                                    <div className="flex items-center gap-2">
                                      <span className="font-medium text-slate-700 dark:text-slate-200">
                                        {actionLabel(a)}
                                      </span>
                                      <StatusPill status={a.status} />
                                      <span className="text-slate-400">
                                        {fmt(a.startedAt)}
                                      </span>
                                    </div>
                                    {a.error && (
                                      <div className="mt-1 text-rose-600 dark:text-rose-300">{a.error}</div>
                                    )}
                                    {a.detail?.runAt && (
                                      <div className="mt-1 text-slate-500">
                                        Resumes at {fmt(a.detail.runAt)}
                                      </div>
                                    )}
                                  </div>
                                </li>
                              ))}
                              {(!l.actions || l.actions.length === 0) && (
                                <li className="rounded-lg border border-dashed border-slate-200 px-3 py-2 text-xs text-slate-400 dark:border-slate-800">
                                  No actions logged yet.
                                </li>
                              )}
                            </ol>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
