import { Fragment, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Pencil,
  Power,
  Send,
  Trash2,
  Zap,
  Users as UsersIcon,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Clock,
  Mail,
  ChevronDown,
  ChevronUp,
  History,
} from 'lucide-react';
import clsx from 'clsx';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
} from 'recharts';
import {
  fetchAutomationAnalytics,
  fetchAutomation,
  toggleAutomation,
  deleteAutomation,
  fireAutomationForAll,
} from '../api/client.js';
import TopBar from '../components/TopBar.jsx';
import Skeleton from '../components/Skeleton.jsx';
import RefreshButton from '../components/RefreshButton.jsx';
import { useToast } from '../components/Toast.jsx';
import { useDialog } from '../components/Dialog.jsx';
import { useAuth } from '../hooks/useAuth.jsx';
import { useTheme } from '../hooks/useTheme.js';
import { formatDMY, formatDMYTime } from '../utils/datetime.js';

const RANGE_OPTIONS = [
  { value: 7, label: '7d' },
  { value: 30, label: '30d' },
  { value: 90, label: '90d' },
  { value: 180, label: '180d' },
];

function StatusPill({ status }) {
  const cfg = {
    success: { Icon: CheckCircle2, cn: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' },
    partial: { Icon: AlertTriangle, cn: 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300' },
    failed:  { Icon: XCircle,       cn: 'bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300' },
    running: { Icon: Clock,         cn: 'bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300' },
    skipped: { Icon: AlertTriangle, cn: 'bg-slate-100 text-slate-600 dark:bg-slate-500/15 dark:text-slate-300' },
  }[status] || { Icon: AlertTriangle, cn: 'bg-slate-100 text-slate-600 dark:bg-slate-500/15 dark:text-slate-300' };
  const { Icon, cn } = cfg;
  return (
    <span className={clsx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium', cn)}>
      <Icon size={12} />
      {status}
    </span>
  );
}

function Tile({ label, value, hint, accent }) {
  return (
    <div className="glass rounded-2xl p-4 shadow-sm">
      <div className="text-[11px] uppercase tracking-wide text-slate-500">{label}</div>
      <div className={clsx('mt-1 text-2xl font-bold', accent || 'text-slate-900 dark:text-white')}>
        {value}
      </div>
      {hint && <div className="mt-1 text-xs text-slate-500">{hint}</div>}
    </div>
  );
}

function fmt(d) {
  if (!d) return '—';
  return formatDMYTime(d) || '—';
}

function ChartTooltip({ active, payload, label, isDark }) {
  if (!active || !payload?.length) return null;
  return (
    <div
      className="rounded-xl border px-3 py-2 text-xs shadow-xl backdrop-blur-xl"
      style={{
        background: isDark ? 'rgba(15,23,42,0.9)' : 'rgba(255,255,255,0.92)',
        borderColor: isDark ? 'rgba(51,65,85,0.6)' : 'rgba(226,232,240,0.8)',
        color: isDark ? '#e2e8f0' : '#0f172a',
      }}
    >
      <div className="mb-1.5 font-semibold">{label}</div>
      {payload.map((p) => (
        <div key={p.dataKey} className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full" style={{ background: p.color }} />
          <span className="capitalize text-slate-500">{p.dataKey}</span>
          <span className="font-semibold">{p.value}</span>
        </div>
      ))}
    </div>
  );
}

export default function AutomationAnalytics() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const dialog = useDialog();
  const { user } = useAuth();
  const { isDark } = useTheme();
  const isOwner = ['master', 'owner', 'manager'].includes(user?.role);

  const [data, setData] = useState(null);
  const [days, setDays] = useState(30);
  const [refreshing, setRefreshing] = useState(false);
  const [expanded, setExpanded] = useState(() => new Set());

  const load = async ({ refresh = false } = {}) => {
    if (refresh) setRefreshing(true);
    try {
      const r = await fetchAutomationAnalytics(id, { days });
      setData(r);
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, days]);

  const a = data?.automation;
  const totals = data?.totals;
  const trend = data?.trend || [];

  // Compress YYYY-MM-DD → short MMM-DD for axis readability.
  const chartData = useMemo(
    () =>
      trend.map((t) => ({
        date: t.date.slice(5),
        runs: t.runs,
        success: t.success,
        failed: t.failed,
      })),
    [trend],
  );

  const successRate = useMemo(() => {
    if (!totals || totals.runs === 0) return null;
    return Math.round((totals.success / totals.runs) * 100);
  }, [totals]);

  const onToggle = async () => {
    if (!a) return;
    try {
      await toggleAutomation(a.id, !a.isActive);
      toast.success(a.isActive ? 'Paused' : 'Activated');
      load({ refresh: true });
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    }
  };

  const onDelete = async () => {
    if (!a) return;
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
      navigate('/automations');
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    }
  };

  const onFireAll = async () => {
    if (!a) return;
    const ok = await dialog.confirm({
      title: `Fire "${a.title}" for the full audience?`,
      message:
        "This sends real emails to every customer matching this automation's audience right now.",
      variant: 'danger',
      confirmLabel: 'Fire now',
    });
    if (!ok) return;
    try {
      const r = await fireAutomationForAll(a.id);
      toast.success(`Fired for ${r.fired} of ${r.audienceSize} customers`);
      load({ refresh: true });
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    }
  };

  const toggleRow = (logId) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(logId)) next.delete(logId);
      else next.add(logId);
      return next;
    });

  return (
    <div>
      <TopBar
        title={a?.title || 'Automation analytics'}
        subtitle={
          a
            ? `${(a.triggers || []).map((t) => t.event).join(', ') || a.trigger?.event || ''} · ${a.isActive ? 'Active' : 'Paused'}`
            : 'Loading…'
        }
        right={
          <>
            <Link
              to="/automations"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white/70 px-3 text-xs font-medium text-slate-600 hover:bg-white dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300"
            >
              <ArrowLeft size={13} />
              All automations
            </Link>
            <Link
              to="/automations/logs"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white/70 px-3 text-xs font-medium text-slate-600 hover:bg-white dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300"
            >
              <History size={13} />
              Logs
            </Link>
            <RefreshButton onClick={() => load({ refresh: true })} spinning={refreshing} />
          </>
        }
      />

      {/* Action bar */}
      {a && isOwner && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Link
            to={`/automations/flow/${a.id}/edit`}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <Pencil size={13} />
            Edit
          </Link>
          <button
            onClick={onToggle}
            className={clsx(
              'inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold ring-1',
              a.isActive
                ? 'bg-amber-500/10 text-amber-700 ring-amber-500/30 dark:text-amber-300'
                : 'bg-emerald-500/10 text-emerald-700 ring-emerald-500/30 dark:text-emerald-300',
            )}
          >
            <Power size={13} />
            {a.isActive ? 'Pause' : 'Activate'}
          </button>
          <button
            onClick={onFireAll}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 px-3 text-xs font-semibold text-white shadow"
          >
            <Send size={13} />
            Fire for audience
          </button>
          <button
            onClick={onDelete}
            className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300"
          >
            <Trash2 size={13} />
            Delete
          </button>
        </div>
      )}

      {/* Counter tiles */}
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {!data ? (
          Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} height="h-20" />
          ))
        ) : (
          <>
            <Tile
              label="Audience"
              value={data.audienceSize.toLocaleString()}
              hint="customers match now"
            />
            <Tile
              label={`Runs · ${days}d`}
              value={totals.runs.toLocaleString()}
            />
            <Tile
              label={`Sent · ${days}d`}
              value={totals.success.toLocaleString()}
              accent="text-emerald-600 dark:text-emerald-300"
            />
            <Tile
              label={`Failed · ${days}d`}
              value={totals.failed.toLocaleString()}
              accent={totals.failed > 0 ? 'text-rose-600 dark:text-rose-300' : undefined}
            />
            <Tile
              label="Success rate"
              value={successRate === null ? '—' : `${successRate}%`}
              hint={`${totals.partial} partial`}
            />
            <Tile
              label="Last run"
              value={a.stats?.lastRunAt ? formatDMY(a.stats.lastRunAt) : '—'}
              hint={
                a.stats?.lastRunAt
                  ? new Date(a.stats.lastRunAt).toLocaleTimeString(undefined, {
                      hour: 'numeric',
                      minute: '2-digit',
                    })
                  : ''
              }
            />
          </>
        )}
      </div>

      {/* Trend chart */}
      <div className="glass mb-4 rounded-2xl p-5 shadow-sm">
        <div className="mb-3 flex items-center justify-between gap-3">
          <div>
            <div className="font-semibold text-slate-900 dark:text-white">
              Daily activity
            </div>
            <div className="text-xs text-slate-500">
              Run / sent / failed counts over the last {days} days
            </div>
          </div>
          <div className="inline-flex overflow-hidden rounded-xl border border-slate-200 text-xs dark:border-slate-700">
            {RANGE_OPTIONS.map((o) => (
              <button
                key={o.value}
                onClick={() => setDays(o.value)}
                className={clsx(
                  'px-3 py-1.5 font-medium',
                  days === o.value
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'bg-white text-slate-500 hover:text-slate-700 dark:bg-slate-900 dark:text-slate-400',
                )}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>
        <div style={{ width: '100%', height: 280 }}>
          {!data ? (
            <Skeleton className="h-full w-full" />
          ) : (
            <ResponsiveContainer>
              <AreaChart data={chartData} margin={{ left: -10, right: 10, top: 5 }}>
                <defs>
                  <linearGradient id="grad-runs" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#6366f1" stopOpacity={0.45} />
                    <stop offset="100%" stopColor="#6366f1" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="grad-success" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#10b981" stopOpacity={0.5} />
                    <stop offset="100%" stopColor="#10b981" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="grad-failed" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#f43f5e" stopOpacity={0.45} />
                    <stop offset="100%" stopColor="#f43f5e" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#1e293b' : '#e2e8f0'} vertical={false} />
                <XAxis
                  dataKey="date"
                  stroke={isDark ? '#64748b' : '#94a3b8'}
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  stroke={isDark ? '#64748b' : '#94a3b8'}
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                  allowDecimals={false}
                />
                <Tooltip content={<ChartTooltip isDark={isDark} />} />
                <Legend iconType="circle" wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />
                <Area type="monotone" dataKey="runs" stroke="#6366f1" strokeWidth={2} fill="url(#grad-runs)" />
                <Area type="monotone" dataKey="success" stroke="#10b981" strokeWidth={2} fill="url(#grad-success)" />
                <Area type="monotone" dataKey="failed" stroke="#f43f5e" strokeWidth={2} fill="url(#grad-failed)" />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* Recent runs */}
      <div className="glass overflow-hidden rounded-2xl shadow-sm">
        <div className="border-b border-slate-200/70 px-5 py-3 text-sm font-semibold text-slate-900 dark:border-slate-800/70 dark:text-white">
          Recent runs
        </div>
        <table className="w-full text-sm">
          <thead className="bg-slate-50/70 text-left text-xs uppercase tracking-wide text-slate-500 dark:bg-slate-900/80">
            <tr>
              <th className="px-4 py-3 w-8"></th>
              <th className="px-4 py-3">When</th>
              <th className="px-4 py-3">Recipient</th>
              <th className="px-4 py-3">Trigger</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70">
            {!data ? (
              Array.from({ length: 4 }).map((_, i) => (
                <tr key={i}>
                  <td colSpan={6} className="px-4 py-3">
                    <Skeleton className="h-5 w-full" />
                  </td>
                </tr>
              ))
            ) : data.recent.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-sm text-slate-500">
                  No runs yet. The first run will appear here.
                </td>
              </tr>
            ) : (
              data.recent.map((l) => {
                const isOpen = expanded.has(l.id);
                const ok = (l.actions || []).filter((x) => x.status === 'success').length;
                const fail = (l.actions || []).filter((x) => x.status === 'failed').length;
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
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                        {l.customerId
                          ? `${l.customerId.firstName || ''} ${l.customerId.lastName || ''}`.trim() ||
                            l.recipientEmail ||
                            '—'
                          : l.recipientEmail || '—'}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500">{l.triggeredBy || '—'}</td>
                      <td className="px-4 py-3"><StatusPill status={l.status} /></td>
                      <td className="px-4 py-3 text-xs text-slate-500">
                        <span className="text-emerald-600 dark:text-emerald-300">{ok} ok</span>
                        {fail > 0 && <span className="ml-2 text-rose-600 dark:text-rose-300">{fail} failed</span>}
                      </td>
                    </tr>
                    {isOpen && (
                      <tr className="bg-slate-50/40 dark:bg-slate-900/30">
                        <td colSpan={6} className="px-4 py-3">
                          <ol className="space-y-1">
                            {(l.actions || []).map((act, idx) => (
                              <li
                                key={idx}
                                className="flex items-start gap-2 rounded-lg border border-slate-200/70 bg-white/60 px-3 py-2 text-xs dark:border-slate-800/70 dark:bg-slate-950/40"
                              >
                                {act.type === 'wait' ? (
                                  <Clock size={14} className="mt-0.5 text-amber-500" />
                                ) : (
                                  <Mail size={14} className="mt-0.5 text-emerald-500" />
                                )}
                                <div className="flex-1">
                                  <div className="flex items-center gap-2">
                                    <span className="font-medium text-slate-700 dark:text-slate-200">
                                      {act.type === 'wait'
                                        ? `Wait ${Math.round((act.detail?.waitMs || 0) / 60000)}m`
                                        : 'Send email'}
                                    </span>
                                    <StatusPill status={act.status} />
                                    <span className="text-slate-400">{fmt(act.startedAt)}</span>
                                  </div>
                                  {act.error && (
                                    <div className="mt-1 text-rose-600 dark:text-rose-300">{act.error}</div>
                                  )}
                                </div>
                              </li>
                            ))}
                            {(!l.actions || l.actions.length === 0) && (
                              <li className="rounded-lg border border-dashed border-slate-200 px-3 py-2 text-xs text-slate-400 dark:border-slate-800">
                                No actions logged.
                              </li>
                            )}
                          </ol>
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
