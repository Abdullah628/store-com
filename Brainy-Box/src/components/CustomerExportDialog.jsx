import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Search,
  GripVertical,
  ChevronUp,
  ChevronDown,
  Download,
  FileSpreadsheet,
  Calendar,
  Check,
  AlertTriangle,
  RotateCcw,
  Baby,
  ShoppingBag,
} from 'lucide-react';
import clsx from 'clsx';
import {
  fetchCustomerExportFields,
  fetchCustomerExportCount,
  startCustomerExport,
  fetchCustomerExportStatus,
  downloadCustomerExportBlob,
} from '../api/client.js';
import { useToast } from './Toast.jsx';

/**
 * Customer export dialog.
 *
 * Three things the operator controls:
 *   1. WHICH columns (toggle any field off)
 *   2. WHAT ORDER they sit in (drag the chips in the right pane — the
 *      order shown is literally the column order in the sheet)
 *   3. WHICH customers, by join date range
 *
 * Progress is real: the API runs the export as a job and reports the
 * stage plus rows processed, which this polls twice a second. Nothing
 * here animates a fake bar.
 */

const DATE_PRESETS = [
  { id: 'all', label: 'All time', days: null },
  { id: '30', label: 'Last 30 days', days: 30 },
  { id: '90', label: 'Last 90 days', days: 90 },
  { id: '365', label: 'Last 12 months', days: 365 },
];

function isoDaysAgo(days) {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

export default function CustomerExportDialog({ open, onClose, baseFilters = {} }) {
  const toast = useToast();

  const [fields, setFields] = useState([]);
  const [loadingFields, setLoadingFields] = useState(true);
  const [selected, setSelected] = useState([]);
  const [search, setSearch] = useState('');

  const [preset, setPreset] = useState('all');
  const [joinedFrom, setJoinedFrom] = useState('');
  const [joinedTo, setJoinedTo] = useState('');

  const [includeChildrenSheet, setIncludeChildrenSheet] = useState(true);
  const [includeOrdersSheet, setIncludeOrdersSheet] = useState(true);
  const [includeArchived, setIncludeArchived] = useState(false);

  const [estimate, setEstimate] = useState(null);
  const [job, setJob] = useState(null); // { id, percent, label, status, error, counts }

  const [dragKey, setDragKey] = useState(null);
  const [dragOverKey, setDragOverKey] = useState(null);

  const pollRef = useRef(null);
  const running = job && (job.status === 'running' || job.status === 'starting');

  // ── Load the field registry once per open ────────────────────────
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoadingFields(true);
    fetchCustomerExportFields()
      .then((data) => {
        if (cancelled) return;
        setFields(data.fields || []);
        setSelected(data.defaultFieldKeys || []);
      })
      .catch(() => {
        if (!cancelled) toast.error('Could not load export fields');
      })
      .finally(() => !cancelled && setLoadingFields(false));
    return () => {
      cancelled = true;
    };
  }, [open, toast]);

  // ── Live row estimate, debounced against the date inputs ─────────
  // Depend on the PRIMITIVES, not the baseFilters object. The parent
  // passes an inline object literal, so a plain `[baseFilters]` dep would
  // be a new reference on every parent render and re-fire the count
  // request each time the customers page re-rendered.
  const { segment: baseSegment, tag: baseTag, ordered: baseOrdered, q: baseQ } =
    baseFilters;

  const filterPayload = useMemo(
    () => ({
      joinedFrom: joinedFrom || undefined,
      joinedTo: joinedTo || undefined,
      segment: baseSegment,
      tag: baseTag,
      ordered: baseOrdered,
      q: baseQ,
      includeArchived,
    }),
    [
      joinedFrom,
      joinedTo,
      includeArchived,
      baseSegment,
      baseTag,
      baseOrdered,
      baseQ,
    ],
  );

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const t = setTimeout(() => {
      fetchCustomerExportCount(filterPayload)
        .then((d) => !cancelled && setEstimate(d.count))
        .catch(() => !cancelled && setEstimate(null));
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [open, filterPayload]);

  // ── Reset transient state when the dialog closes ─────────────────
  useEffect(() => {
    if (open) return;
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = null;
    setJob(null);
    setSearch('');
    setEstimate(null);
  }, [open]);

  useEffect(() => () => pollRef.current && clearInterval(pollRef.current), []);

  // Escape closes — but never mid-export, or the operator loses the job.
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape' && !running) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, running, onClose]);

  const applyPreset = (p) => {
    setPreset(p.id);
    if (p.days == null) {
      setJoinedFrom('');
      setJoinedTo('');
    } else {
      setJoinedFrom(isoDaysAgo(p.days));
      setJoinedTo(new Date().toISOString().slice(0, 10));
    }
  };

  // ── Field selection ──────────────────────────────────────────────
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const fieldByKey = useMemo(
    () => new Map(fields.map((f) => [f.key, f])),
    [fields],
  );

  const groups = useMemo(() => {
    const q = search.trim().toLowerCase();
    const out = new Map();
    for (const f of fields) {
      if (q && !f.label.toLowerCase().includes(q)) continue;
      if (!out.has(f.group)) out.set(f.group, []);
      out.get(f.group).push(f);
    }
    return [...out.entries()];
  }, [fields, search]);

  const toggleField = (key) => {
    setSelected((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  };

  const setGroup = (groupFields, on) => {
    const keys = groupFields.map((f) => f.key);
    setSelected((prev) => {
      if (on) {
        const missing = keys.filter((k) => !prev.includes(k));
        return [...prev, ...missing];
      }
      return prev.filter((k) => !keys.includes(k));
    });
  };

  // ── Reorder the selected columns ─────────────────────────────────
  // Drag is the desktop affordance; the arrow buttons below are the ONLY
  // way to reorder on a phone, because HTML5 drag-and-drop events never
  // fire on touch devices. They double as the keyboard-accessible path.
  const moveColumn = useCallback((key, delta) => {
    setSelected((prev) => {
      const from = prev.indexOf(key);
      const to = from + delta;
      if (from < 0 || to < 0 || to >= prev.length) return prev;
      const next = [...prev];
      next.splice(to, 0, next.splice(from, 1)[0]);
      return next;
    });
  }, []);

  const onDrop = useCallback(
    (targetKey) => {
      if (!dragKey || dragKey === targetKey) {
        setDragKey(null);
        setDragOverKey(null);
        return;
      }
      setSelected((prev) => {
        const next = prev.filter((k) => k !== dragKey);
        const at = next.indexOf(targetKey);
        next.splice(at < 0 ? next.length : at, 0, dragKey);
        return next;
      });
      setDragKey(null);
      setDragOverKey(null);
    },
    [dragKey],
  );

  // ── Run the export ───────────────────────────────────────────────
  const startExport = async () => {
    if (!selected.length) return;
    setJob({ status: 'starting', percent: 0, label: 'Starting export' });
    try {
      const { jobId } = await startCustomerExport({
        ...filterPayload,
        fieldKeys: selected,
        includeChildrenSheet,
        includeOrdersSheet,
      });
      setJob({ id: jobId, status: 'running', percent: 2, label: 'Starting export' });

      pollRef.current = setInterval(async () => {
        try {
          const s = await fetchCustomerExportStatus(jobId);
          setJob((prev) => ({ ...prev, ...s, id: jobId }));
          if (s.status === 'done' || s.status === 'error') {
            clearInterval(pollRef.current);
            pollRef.current = null;
          }
        } catch {
          clearInterval(pollRef.current);
          pollRef.current = null;
          setJob((prev) => ({
            ...prev,
            status: 'error',
            error: 'Lost contact with the export job',
          }));
        }
      }, 500);
    } catch (err) {
      setJob({
        status: 'error',
        percent: 100,
        error: err?.response?.data?.error || 'Could not start the export',
      });
    }
  };

  const doDownload = async () => {
    try {
      const blob = await downloadCustomerExportBlob(job.id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `customers-${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success('Export downloaded');
      onClose();
    } catch {
      toast.error('Download failed — the export may have expired');
    }
  };

  if (!open) return null;

  const pct = Math.min(100, Math.max(0, job?.percent ?? 0));

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <div
        className="absolute inset-0 bg-slate-950/60 backdrop-blur-sm"
        onClick={() => !running && onClose()}
      />

      <div className="relative flex h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl sm:h-auto sm:max-h-[90vh] sm:rounded-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* ── Header ───────────────────────────────────────────── */}
        <div className="flex items-center gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-sky-500 text-white shadow-lg shadow-sky-500/25">
            <FileSpreadsheet size={17} />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Export customers
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Profile, children, orders, tags and notes as one Excel workbook
            </p>
          </div>
          <button
            onClick={() => !running && onClose()}
            disabled={running}
            className="ml-auto rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>

        {/* ── Progress takes over the body while running ────────── */}
        {job ? (
          <div className="flex flex-1 flex-col items-center justify-center px-8 py-14">
            {job.status === 'error' ? (
              <>
                <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-100 text-rose-600 dark:bg-rose-950/50 dark:text-rose-400">
                  <AlertTriangle size={22} />
                </div>
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Export failed
                </p>
                <p className="mt-1 max-w-md text-center text-xs text-slate-500">
                  {job.error}
                </p>
                <button
                  onClick={() => setJob(null)}
                  className="mt-6 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <RotateCcw size={13} />
                  Back to options
                </button>
              </>
            ) : (
              <div className="w-full max-w-md">
                {/* Big tabular readout — the number is the hero here. */}
                <div className="mb-1 flex items-baseline justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-widest text-slate-400">
                    {job.status === 'done' ? 'Complete' : 'Exporting'}
                  </span>
                  <span className="font-mono text-3xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                    {pct}
                    <span className="text-lg text-slate-400">%</span>
                  </span>
                </div>

                {/* The bar: gradient fill, moving sheen, soft glow. */}
                <div className="relative h-2.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                  <div
                    className={clsx(
                      'absolute inset-y-0 left-0 rounded-full transition-[width] duration-500 ease-out',
                      'bg-gradient-to-r from-indigo-500 via-sky-400 to-emerald-400',
                      pct > 0 && 'shadow-[0_0_18px_rgba(56,189,248,0.55)]',
                    )}
                    style={{ width: `${pct}%` }}
                  >
                    {job.status !== 'done' && (
                      <div className="absolute inset-0 -translate-x-full animate-shimmer bg-gradient-to-r from-transparent via-white/50 to-transparent" />
                    )}
                  </div>
                </div>

                <p className="mt-3 text-center text-xs text-slate-500 dark:text-slate-400">
                  {job.label || 'Working'}
                </p>

                {job.status === 'done' && (
                  <div className="mt-7 animate-fade-in">
                    {job.counts && (
                      <div className="mb-5 grid grid-cols-3 gap-2 text-center">
                        {[
                          ['Customers', job.counts.customers],
                          ['Children', job.counts.children],
                          ['Orders', job.counts.orders],
                        ].map(([label, n]) => (
                          <div
                            key={label}
                            className="rounded-xl border border-slate-200 bg-slate-50 px-2 py-2.5 dark:border-slate-800 dark:bg-slate-800/50"
                          >
                            <div className="font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
                              {Number(n || 0).toLocaleString()}
                            </div>
                            <div className="text-[10px] uppercase tracking-wider text-slate-500">
                              {label}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                    {job.ordersAvailable === false && (
                      <p className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-center text-[11px] text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                        Order history was unavailable, so order columns are
                        empty. Customer data is complete.
                      </p>
                    )}
                    <button
                      onClick={doDownload}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-500 to-sky-500 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-sky-500/25 transition hover:brightness-110"
                    >
                      <Download size={15} />
                      Download .xlsx
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <>
            {/* ── Options body ──────────────────────────────────── */}
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
              {/* Left: available fields */}
              <div className="flex min-h-0 flex-1 flex-col border-b border-slate-200 lg:border-b-0 lg:border-r dark:border-slate-800">
                <div className="border-b border-slate-100 px-4 py-3 dark:border-slate-800">
                  <div className="relative">
                    <Search
                      size={13}
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                    />
                    <input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search fields"
                      className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-7 pr-2 text-xs outline-none transition focus:border-sky-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    />
                  </div>
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
                  {loadingFields ? (
                    <p className="py-8 text-center text-xs text-slate-400">
                      Loading fields…
                    </p>
                  ) : (
                    groups.map(([group, groupFields]) => {
                      const allOn = groupFields.every((f) =>
                        selectedSet.has(f.key),
                      );
                      return (
                        <div key={group} className="mb-4">
                          <div className="mb-1.5 flex items-center gap-2">
                            <h3 className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                              {group}
                            </h3>
                            <button
                              onClick={() => setGroup(groupFields, !allOn)}
                              className="ml-auto text-[10px] font-semibold text-sky-600 hover:underline dark:text-sky-400"
                            >
                              {allOn ? 'none' : 'all'}
                            </button>
                          </div>
                          <div className="space-y-0.5">
                            {groupFields.map((f) => {
                              const on = selectedSet.has(f.key);
                              return (
                                <button
                                  key={f.key}
                                  onClick={() => toggleField(f.key)}
                                  className={clsx(
                                    'flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition',
                                    on
                                      ? 'bg-sky-50 text-slate-900 dark:bg-sky-950/40 dark:text-slate-100'
                                      : 'text-slate-500 hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-800/60',
                                  )}
                                >
                                  <span
                                    className={clsx(
                                      'flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border transition',
                                      on
                                        ? 'border-sky-500 bg-sky-500 text-white'
                                        : 'border-slate-300 dark:border-slate-600',
                                    )}
                                  >
                                    {on && <Check size={9} strokeWidth={3.5} />}
                                  </span>
                                  {f.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Right: column order + scope */}
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
                  <h3 className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Column order
                  </h3>
                  <span className="rounded-full bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    {selected.length}
                  </span>
                  <span className="ml-auto text-[10px] text-slate-400">
                    drag or use arrows
                  </span>
                </div>

                <div className="min-h-0 flex-1 space-y-1 overflow-y-auto px-4 py-3">
                  {selected.length === 0 ? (
                    <p className="py-8 text-center text-xs text-slate-400">
                      No columns selected — pick at least one field.
                    </p>
                  ) : (
                    selected.map((key, i) => {
                      const f = fieldByKey.get(key);
                      if (!f) return null;
                      return (
                        <div
                          key={key}
                          draggable
                          onDragStart={() => setDragKey(key)}
                          onDragEnd={() => {
                            setDragKey(null);
                            setDragOverKey(null);
                          }}
                          onDragOver={(e) => {
                            e.preventDefault();
                            setDragOverKey(key);
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            onDrop(key);
                          }}
                          className={clsx(
                            'group flex cursor-grab items-center gap-2 rounded-lg border px-2 py-1.5 text-xs transition active:cursor-grabbing',
                            dragKey === key
                              ? 'border-sky-400 bg-sky-50 opacity-40 dark:bg-sky-950/40'
                              : dragOverKey === key
                                ? 'border-sky-400 bg-sky-50 dark:bg-sky-950/40'
                                : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800/60',
                          )}
                        >
                          {/* Drag handle is decorative on touch — hidden
                              there so it doesn't imply an interaction
                              that cannot work. */}
                          <GripVertical
                            size={12}
                            className="hidden shrink-0 text-slate-300 group-hover:text-slate-500 sm:block dark:text-slate-600"
                          />
                          <span className="w-5 shrink-0 font-mono text-[10px] tabular-nums text-slate-400">
                            {i + 1}
                          </span>
                          <span className="truncate text-slate-700 dark:text-slate-200">
                            {f.label}
                          </span>
                          {/* Controls stay VISIBLE on touch (no hover to
                              reveal them) and are 28px targets, which is
                              what Lighthouse's touch-target audit wants. */}
                          <div className="ml-auto flex shrink-0 items-center gap-0.5">
                            <button
                              onClick={() => moveColumn(key, -1)}
                              disabled={i === 0}
                              className="flex h-7 w-7 items-center justify-center rounded text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-25 sm:h-6 sm:w-6 dark:hover:bg-slate-700"
                              aria-label={`Move ${f.label} earlier`}
                            >
                              <ChevronUp size={13} />
                            </button>
                            <button
                              onClick={() => moveColumn(key, 1)}
                              disabled={i === selected.length - 1}
                              className="flex h-7 w-7 items-center justify-center rounded text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-25 sm:h-6 sm:w-6 dark:hover:bg-slate-700"
                              aria-label={`Move ${f.label} later`}
                            >
                              <ChevronDown size={13} />
                            </button>
                            <button
                              onClick={() => toggleField(key)}
                              className="flex h-7 w-7 items-center justify-center rounded text-slate-400 transition hover:bg-slate-100 hover:text-rose-500 sm:h-6 sm:w-6 dark:hover:bg-slate-700"
                              aria-label={`Remove ${f.label}`}
                            >
                              <X size={12} />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Scope: join-date range + extra sheets */}
                <div className="space-y-3 border-t border-slate-100 px-4 py-3 dark:border-slate-800">
                  <div>
                    <div className="mb-1.5 flex items-center gap-1.5">
                      <Calendar size={11} className="text-slate-400" />
                      <h3 className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Joined between
                      </h3>
                    </div>
                    <div className="mb-2 flex flex-wrap gap-1">
                      {DATE_PRESETS.map((p) => (
                        <button
                          key={p.id}
                          onClick={() => applyPreset(p)}
                          className={clsx(
                            'rounded-md px-2 py-0.5 text-[10px] font-semibold transition',
                            preset === p.id
                              ? 'bg-sky-500 text-white'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300',
                          )}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="date"
                        value={joinedFrom}
                        onChange={(e) => {
                          setJoinedFrom(e.target.value);
                          setPreset('custom');
                        }}
                        className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] outline-none focus:border-sky-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      />
                      <span className="text-[10px] text-slate-400">to</span>
                      <input
                        type="date"
                        value={joinedTo}
                        onChange={(e) => {
                          setJoinedTo(e.target.value);
                          setPreset('custom');
                        }}
                        className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] outline-none focus:border-sky-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    <SheetToggle
                      icon={Baby}
                      label="Children sheet"
                      on={includeChildrenSheet}
                      onClick={() => setIncludeChildrenSheet((v) => !v)}
                    />
                    <SheetToggle
                      icon={ShoppingBag}
                      label="Orders sheet"
                      on={includeOrdersSheet}
                      onClick={() => setIncludeOrdersSheet((v) => !v)}
                    />
                    <SheetToggle
                      label="Include archived"
                      on={includeArchived}
                      onClick={() => setIncludeArchived((v) => !v)}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* ── Footer ────────────────────────────────────────── */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-slate-200 px-4 py-3 sm:px-5 dark:border-slate-800">
              <p className="w-full text-xs text-slate-500 sm:w-auto dark:text-slate-400">
                {estimate == null ? (
                  'Counting…'
                ) : (
                  <>
                    <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {estimate.toLocaleString()}
                    </span>{' '}
                    customer{estimate === 1 ? '' : 's'} ·{' '}
                    <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {selected.length}
                    </span>{' '}
                    column{selected.length === 1 ? '' : 's'}
                  </>
                )}
              </p>
              <button
                onClick={onClose}
                className="ml-auto rounded-lg px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 sm:py-1.5 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                onClick={startExport}
                disabled={!selected.length || estimate === 0}
                className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-indigo-500 to-sky-500 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-sky-500/25 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none sm:py-1.5"
              >
                <Download size={13} />
                Export
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function SheetToggle({ icon: Icon, label, on, onClick }) {
  return (
    <button
      onClick={onClick}
      className={clsx(
        'inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-semibold transition',
        on
          ? 'border-sky-300 bg-sky-50 text-sky-700 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-300'
          : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-400',
      )}
    >
      {Icon && <Icon size={11} />}
      {label}
    </button>
  );
}
