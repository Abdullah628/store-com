import { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Pencil,
  Trash2,
  Search,
  RefreshCw,
  Repeat,
  Save,
  X,
  Bot,
  ChevronRight,
  CalendarDays,
  Receipt,
  AlertTriangle,
  Sparkles,
} from 'lucide-react';
import Spinner from '../components/Spinner.jsx';
import clsx from 'clsx';
import {
  fetchExpenses,
  fetchExpenseSummary,
  fetchExpenseCategories,
  fetchBusinessValue,
  createExpense,
  updateExpense,
  deleteExpense,
  seedHistoricalExpenses,
  previewSeedHistoricalExpenses,
} from '../api/client.js';
import TopBar from '../components/TopBar.jsx';
import ConnectionBanner from '../components/ConnectionBanner.jsx';
import Skeleton from '../components/Skeleton.jsx';
import StatCard from '../components/StatCard.jsx';
import StatusTabs from '../components/StatusTabs.jsx';
import DateRangeFilter from '../components/DateRangeFilter.jsx';
import RefreshButton from '../components/RefreshButton.jsx';
import { useToast } from '../components/Toast.jsx';
import { useDialog } from '../components/Dialog.jsx';
import { thisMonth } from '../utils/dateRange.js';
import { useTenantQuery } from '../api/useTenantQuery.js';
import {
  splitCalendarDate,
  todayLocal,
  localDayStartUtc,
  localDayEndUtc,
} from '../utils/datetime.js';

// Match the dashboard's money formatting — whole numbers, no decimals,
// browser-default locale grouping — so amounts read identically across
// the Expenses page, Dashboard, and Finance.
const fmt = (n) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(n ?? 0);

// Configurable bulk-backfill modal. Operator picks the inclusive
// month range (YYYY-MM ↔ YYYY-MM) and edits a list of line items
// (title, category, amount); on Run we POST to the seed endpoint
// which duplicates the rows on the 1st of every month in range.
function BackfillModal({ categories, onClose, onRun }) {
  // Default range: previous 12 months through the current month.
  // The input type="month" handles YYYY-MM natively across browsers.
  const today = new Date();
  const cur = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
  const from0 = new Date(today.getFullYear() - 1, today.getMonth(), 1);
  const defaultFrom = `${from0.getFullYear()}-${String(from0.getMonth() + 1).padStart(2, '0')}`;

  const [from, setFrom] = useState(defaultFrom);
  const [to, setTo] = useState(cur);
  // Pre-fill the rows the operator most commonly imports — they can
  // edit, add, or remove. Stored amounts as strings so partial typing
  // doesn't snap to 0.
  const [rows, setRows] = useState([
    { title: 'Marketing', category: 'marketing', amount: '30000' },
    { title: 'Salary', category: 'salary', amount: '12000' },
    { title: 'Wifi', category: 'utilities', amount: '500' },
    { title: 'Others', category: 'other', amount: '1000' },
  ]);
  const [busy, setBusy] = useState(false);

  // Live preview of the impact: how many months, how many rows the
  // job will INSERT (before idempotency dedup). Helps the operator
  // notice an inverted range or an empty title before they fire it.
  const monthCount = (() => {
    const a = from?.match(/^(\d{4})-(\d{1,2})$/);
    const b = to?.match(/^(\d{4})-(\d{1,2})$/);
    if (!a || !b) return 0;
    const ay = Number(a[1]);
    const am = Number(a[2]);
    const by = Number(b[1]);
    const bm = Number(b[2]);
    const diff = (by - ay) * 12 + (bm - am) + 1;
    return Math.max(0, diff);
  })();
  const validRows = rows.filter(
    (r) => r.title?.trim() && Number(r.amount) > 0,
  );
  const totalRows = monthCount * validRows.length;
  const monthlyTotal = validRows.reduce(
    (s, r) => s + (Number(r.amount) || 0),
    0,
  );

  const updateRow = (idx, patch) =>
    setRows((arr) =>
      arr.map((r, i) => (i === idx ? { ...r, ...patch } : r)),
    );
  const addRow = () =>
    setRows((arr) => [...arr, { title: '', category: 'other', amount: '' }]);
  const removeRow = (idx) =>
    setRows((arr) =>
      arr.length === 1 ? arr : arr.filter((_, i) => i !== idx),
    );

  // Two-step flow: first POST the config to the dry-run preview
  // endpoint, then either fire immediately (no conflicts) or show
  // the three-way prompt (skip / replace / both) so the operator
  // explicitly chooses how to resolve.
  const [conflictStep, setConflictStep] = useState(null);

  const payload = () => ({
    from,
    to,
    items: validRows.map((r) => ({
      title: r.title.trim(),
      category: r.category || 'other',
      amount: Number(r.amount),
    })),
  });

  const submit = async (e) => {
    e.preventDefault();
    if (!from || !to) return;
    if (validRows.length === 0) return;
    setBusy(true);
    try {
      const preview = await previewSeedHistoricalExpenses(payload());
      if ((preview.conflicts || []).length === 0) {
        await onRun({ ...payload(), conflictMode: 'skip' });
        onClose();
      } else {
        setConflictStep({
          conflicts: preview.conflicts,
          months: preview.months,
          totalTargets: preview.totalTargets,
        });
      }
    } catch (err) {
      // Toast already raised by parent's runSeed on its own; the
      // preview call has its own error path so surface it locally.
      // Falling through to the finally — modal stays open.
    } finally {
      setBusy(false);
    }
  };

  const runWithMode = async (mode) => {
    setBusy(true);
    try {
      await onRun({ ...payload(), conflictMode: mode });
      onClose();
    } catch (err) {
      // parent toasts; keep modal open
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto bg-slate-950/50 p-4 py-10 backdrop-blur-sm"
      onClick={onClose}
    >
      <form
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-2xl rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950"
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
              <Sparkles size={16} className="text-violet-500" />
              Backfill recurring expenses
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Each line item below is duplicated on the 1st of every
              month in the range. Re-run anytime — existing rows are
              skipped automatically.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X size={16} />
          </button>
        </div>

        {conflictStep ? (
          <ConflictStep
            data={conflictStep}
            busy={busy}
            onBack={() => setConflictStep(null)}
            onCancel={onClose}
            onPick={runWithMode}
          />
        ) : (
        <>
        <div className="space-y-4 px-5 py-4">
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
              From (inclusive)
              <input
                type="month"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
              To (inclusive)
              <input
                type="month"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </label>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Line items
              </span>
              <button
                type="button"
                onClick={addRow}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Plus size={11} /> Add row
              </button>
            </div>
            <div className="space-y-2">
              {rows.map((r, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-12 gap-2 rounded-lg border border-slate-200 p-2 dark:border-slate-800"
                >
                  <input
                    placeholder="Title (e.g. Marketing)"
                    value={r.title}
                    onChange={(e) =>
                      updateRow(idx, { title: e.target.value })
                    }
                    className="col-span-5 h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                  <select
                    value={r.category}
                    onChange={(e) =>
                      updateRow(idx, { category: e.target.value })
                    }
                    className="col-span-3 h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    {(categories.length > 0
                      ? categories
                      : [
                          { id: 'other', label: 'Other' },
                        ]
                    ).map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                  <div className="relative col-span-3">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="0"
                      value={r.amount}
                      onChange={(e) =>
                        updateRow(idx, { amount: e.target.value })
                      }
                      className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-7 pr-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                    <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                      ৳
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeRow(idx)}
                    disabled={rows.length === 1}
                    className="col-span-1 flex items-center justify-center rounded-lg text-rose-500 hover:bg-rose-50 disabled:opacity-30 dark:hover:bg-rose-950/30"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-lg border border-violet-200 bg-violet-50/60 px-3 py-2 text-xs text-violet-700 dark:border-violet-700/60 dark:bg-violet-950/30 dark:text-violet-200">
            <div className="flex items-center justify-between">
              <span>
                {monthCount} month{monthCount === 1 ? '' : 's'} ×{' '}
                {validRows.length} row{validRows.length === 1 ? '' : 's'}
              </span>
              <strong>{totalRows} entries</strong>
            </div>
            {monthlyTotal > 0 && (
              <div className="mt-0.5 text-[11px] text-violet-600/80 dark:text-violet-300/80">
                Monthly cost: ৳ {fmt(monthlyTotal)} · range total: ৳{' '}
                {fmt(monthlyTotal * monthCount)}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-3 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy || monthCount === 0 || validRows.length === 0}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-br from-violet-500 to-violet-600 px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-violet-500/30 disabled:opacity-60"
          >
            {busy ? <Spinner size={14} /> : <Sparkles size={14} />}
            {busy ? 'Checking…' : 'Review & run'}
          </button>
        </div>
        </>
        )}
      </form>
    </div>
  );
}

// Step shown after the dry-run preview when at least one (title,
// month) target already exists in the ledger. Lists the conflicting
// rows so the operator can spot the impact, then offers three
// resolutions: SKIP (default, keep old, drop incoming), REPLACE
// (overwrite old with incoming), or BOTH (insert incoming with a
// distinguishing suffix so the two coexist).
function ConflictStep({ data, busy, onBack, onCancel, onPick }) {
  const conflictMonths = new Set(
    data.conflicts.map((c) => new Date(c.expenseDate).toISOString().slice(0, 7)),
  ).size;
  return (
    <>
      <div className="space-y-4 px-5 py-4">
        <div className="rounded-lg border border-amber-300 bg-amber-50/70 p-3 dark:border-amber-700/60 dark:bg-amber-950/30">
          <div className="flex items-start gap-2">
            <AlertTriangle
              size={16}
              className="mt-0.5 shrink-0 text-amber-500"
            />
            <div className="flex-1 text-xs text-amber-800 dark:text-amber-200">
              <strong>
                {data.conflicts.length} of {data.totalTargets}{' '}
                {data.totalTargets === 1 ? 'entry' : 'entries'} already exist
              </strong>{' '}
              <span className="opacity-80">
                across {conflictMonths} month{conflictMonths === 1 ? '' : 's'}.
                Choose how to resolve the overlap.
              </span>
            </div>
          </div>
        </div>

        <div className="max-h-44 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-slate-50 text-left text-[10px] uppercase tracking-wide text-slate-500 dark:bg-slate-900 dark:text-slate-400">
              <tr>
                <th className="px-3 py-2">Title</th>
                <th className="px-3 py-2">Month</th>
                <th className="px-3 py-2 text-right">Existing ৳</th>
                <th className="px-3 py-2 text-right">New ৳</th>
              </tr>
            </thead>
            <tbody>
              {data.conflicts.slice(0, 50).map((c, i) => {
                const d = new Date(c.expenseDate);
                const monthLabel = d.toLocaleDateString('en-GB', {
                  month: 'short',
                  year: 'numeric',
                });
                const drift = Number(c.amount) - Number(c.existingAmount);
                return (
                  <tr
                    key={i}
                    className="border-t border-slate-100 dark:border-slate-800"
                  >
                    <td className="px-3 py-1.5 font-medium text-slate-700 dark:text-slate-200">
                      {c.title}
                      {c.existingCount > 1 && (
                        <span className="ml-1 text-[10px] text-amber-600">
                          ×{c.existingCount}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-1.5 text-slate-500">{monthLabel}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-slate-500">
                      {fmt(c.existingAmount)}
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums">
                      <span
                        className={
                          drift === 0
                            ? 'text-slate-500'
                            : drift > 0
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                        }
                      >
                        {fmt(c.amount)}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {data.conflicts.length > 50 && (
            <div className="border-t border-slate-100 bg-slate-50 px-3 py-1.5 text-[10px] text-slate-500 dark:border-slate-800 dark:bg-slate-900">
              + {data.conflicts.length - 50} more not shown
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <button
            type="button"
            onClick={() => onPick('skip')}
            disabled={busy}
            className="flex flex-col items-start gap-1 rounded-xl border border-slate-200 p-3 text-left transition hover:border-slate-300 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:hover:border-slate-600 dark:hover:bg-slate-800"
          >
            <span className="text-xs font-bold text-slate-700 dark:text-slate-100">
              Skip duplicates
            </span>
            <span className="text-[10px] text-slate-500">
              Keep existing rows. Only insert truly new (title, month) pairs.
            </span>
          </button>
          <button
            type="button"
            onClick={() => onPick('replace')}
            disabled={busy}
            className="flex flex-col items-start gap-1 rounded-xl border border-rose-200 bg-rose-50/40 p-3 text-left transition hover:border-rose-300 hover:bg-rose-50 disabled:opacity-60 dark:border-rose-700/60 dark:bg-rose-950/20 dark:hover:border-rose-600 dark:hover:bg-rose-950/40"
          >
            <span className="text-xs font-bold text-rose-700 dark:text-rose-300">
              Replace existing
            </span>
            <span className="text-[10px] text-rose-700/70 dark:text-rose-300/70">
              Delete the existing rows for these months and write the new amounts in their place.
            </span>
          </button>
          <button
            type="button"
            onClick={() => onPick('both')}
            disabled={busy}
            className="flex flex-col items-start gap-1 rounded-xl border border-sky-200 bg-sky-50/40 p-3 text-left transition hover:border-sky-300 hover:bg-sky-50 disabled:opacity-60 dark:border-sky-700/60 dark:bg-sky-950/20 dark:hover:border-sky-600 dark:hover:bg-sky-950/40"
          >
            <span className="text-xs font-bold text-sky-700 dark:text-sky-300">
              Keep both
            </span>
            <span className="text-[10px] text-sky-700/70 dark:text-sky-300/70">
              Insert anyway. New rows get a "(backfill)" suffix so they stay distinct in the ledger.
            </span>
          </button>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-slate-200 px-5 py-3 dark:border-slate-800">
        <button
          type="button"
          onClick={onBack}
          disabled={busy}
          className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          Back
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          Cancel
        </button>
      </div>
    </>
  );
}

function ExpenseModal({ open, expense, categories, onClose, onSaved }) {
  const initial = () => ({
    title: expense?.title || '',
    amount: expense?.amount ?? '',
    category: expense?.category || 'other',
    notes: expense?.notes || '',
    // Default to today in the operator's LOCAL timezone — not
    // `new Date().toISOString().slice(0, 10)`, which gives "today in
    // UTC" and shifts the default backward by a day for any operator
    // east of London in the late hours of their local day.
    expenseDate: expense?.expenseDate
      ? expense.expenseDate.slice(0, 10)
      : todayLocal(),
    isRecurring: !!expense?.isRecurring,
  });
  const [form, setForm] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  // Cash on bank — operator-defined Capital Balance from the Finance
  // page (Ledger + Profit − Lifetime Stock − In-transit). Surfaced
  // here so the operator knows whether adding this expense would
  // push them below their available cash.
  const [cashOnBank, setCashOnBank] = useState(null);

  useEffect(() => {
    if (open) {
      setForm(initial());
      setError(null);
      fetchBusinessValue()
        .then((bv) => {
          if (bv?.breakdown?.capitalBalance != null) {
            setCashOnBank(bv.breakdown.capitalBalance);
          }
        })
        .catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, expense]);

  if (!open) return null;

  const amountNumber = Number(form.amount) || 0;
  const overBudget =
    typeof cashOnBank === 'number' &&
    amountNumber > 0 &&
    amountNumber > cashOnBank;

  const isEdit = !!expense?.id;

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const payload = {
        ...form,
        amount: Number(form.amount),
      };
      if (isEdit) await updateExpense(expense.id, payload);
      else await createExpense(payload);
      onSaved();
      onClose();
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
      <div
        className="absolute inset-0 bg-slate-950/40 backdrop-blur-sm"
        onClick={onClose}
      />
      <div className="relative w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-950">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3 dark:border-slate-800">
          <div className="text-base font-bold text-slate-900 dark:text-white">
            {isEdit ? 'Edit Expense' : 'New Expense'}
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X size={16} />
          </button>
        </div>
        <div className="space-y-3 px-5 py-4">
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
              {error}
            </div>
          )}
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-500">
              Title
            </label>
            <input
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              placeholder="e.g. Facebook ads — May campaign"
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/30 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-500">
                Amount (৳)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={form.amount}
                onChange={(e) =>
                  setForm((f) => ({ ...f, amount: e.target.value }))
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-500">
                Date
              </label>
              <input
                type="date"
                value={form.expenseDate}
                onChange={(e) =>
                  setForm((f) => ({ ...f, expenseDate: e.target.value }))
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-500">
              Category
            </label>
            <select
              value={form.category}
              onChange={(e) =>
                setForm((f) => ({ ...f, category: e.target.value }))
              }
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id} disabled={c.auto}>
                  {c.label}
                  {c.auto ? ' (auto-imported)' : ''}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-500">
              Notes
            </label>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            />
          </div>
          <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-700">
            <input
              type="checkbox"
              checked={form.isRecurring}
              onChange={(e) =>
                setForm((f) => ({ ...f, isRecurring: e.target.checked }))
              }
              className="mt-0.5"
            />
            <div>
              <div className="font-medium text-slate-900 dark:text-white">
                Make this recurring monthly
              </div>
              <div className="text-[11px] text-slate-500">
                A new copy is auto-created on the 1st of every month.
              </div>
            </div>
          </label>

          {/* Capital Balance reference + over-budget warning. Same
              "Cash on bank" number shown on the Finance page and the
              PO form, so the operator approves expenses against a
              consistent figure. */}
          {typeof cashOnBank === 'number' && (
            <div
              className={clsx(
                'rounded-lg border p-2.5 text-xs',
                overBudget
                  ? 'border-rose-300 bg-rose-50/70 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300'
                  : 'border-slate-200 bg-slate-50/60 text-slate-700 dark:border-slate-700 dark:bg-slate-900/40 dark:text-slate-300',
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold">
                  Capital Balance (Current cash balance)
                </span>
                <span className="font-bold">৳ {fmt(cashOnBank)}</span>
              </div>
              {overBudget && (
                <div className="mt-1.5 flex items-start gap-1.5">
                  <AlertTriangle size={12} className="mt-0.5 shrink-0" />
                  <span className="text-[11px] leading-snug">
                    This expense (৳ {fmt(amountNumber)}) exceeds your
                    available cash by ৳ {fmt(amountNumber - cashOnBank)}.
                    Recording it will push your Capital Balance negative.
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-3 dark:border-slate-800">
          <button
            onClick={onClose}
            disabled={busy}
            className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            onClick={save}
            disabled={busy || !form.title || form.amount === ''}
            className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-emerald-500 to-teal-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:from-emerald-600 hover:to-teal-700 disabled:opacity-50"
          >
            {busy ? <Spinner size={13} /> : <Save size={13} />}
            {isEdit ? 'Save changes' : 'Add expense'}
          </button>
        </div>
      </div>
    </div>
  );
}

const CATEGORY_TONES = {
  pathao: 'sky',
  marketing: 'rose',
  salary: 'indigo',
  inventory: 'amber',
  utilities: 'emerald',
  rent: 'amber',
  tax: 'rose',
  other: 'default',
};

export default function Expenses() {
  const [range, setRange] = useState(thisMonth);
  const [category, setCategory] = useState('all');
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [seedOpen, setSeedOpen] = useState(false);
  // Track which month-cards are expanded. Default: current month is
  // already open so the operator lands on "what I spent this month".
  // Other months stay collapsed until clicked.
  const [expanded, setExpanded] = useState(() => {
    const now = new Date();
    const key = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    return new Set([key]);
  });
  const toast = useToast();
  const dialog = useDialog();

  // Date params — UTC-converted so the Mongo query honors the local
  // calendar window (see comment above the timezone helpers).
  const params = {
    fromDate: range.startDate ? localDayStartUtc(range.startDate) : undefined,
    toDate: range.endDate ? localDayEndUtc(range.endDate) : undefined,
    category: category !== 'all' ? category : undefined,
  };

  // ── Server state via TanStack Query (tenant-scoped, cached) ──────
  const expensesQuery = useTenantQuery({
    queryKey: [
      'expenses',
      range.startDate || 'all',
      range.endDate || 'all',
      category,
    ],
    queryFn: () => fetchExpenses(params),
  });
  const summaryQuery = useTenantQuery({
    queryKey: [
      'expense-summary',
      range.startDate || 'all',
      range.endDate || 'all',
      category,
    ],
    queryFn: () => fetchExpenseSummary(params),
  });
  const categoriesQuery = useTenantQuery({
    queryKey: ['expense-categories'],
    queryFn: fetchExpenseCategories,
  });

  const items = expensesQuery.data?.items ?? [];
  const summary = summaryQuery.data ?? null;
  const categories = categoriesQuery.data ?? [];
  const loading =
    expensesQuery.isLoading || summaryQuery.isLoading;
  const refreshing =
    (expensesQuery.isFetching && !expensesQuery.isLoading) ||
    (summaryQuery.isFetching && !summaryQuery.isLoading);
  const error =
    expensesQuery.error?.response?.data?.error ||
    expensesQuery.error?.message ||
    null;

  const load = async () => {
    try {
      await Promise.all([
        expensesQuery.refetch(),
        summaryQuery.refetch(),
        categoriesQuery.refetch(),
      ]);
    } catch (e) {
      // surfaced via expensesQuery.error
    }
  };

  // Configurable backfill — modal collects the YYYY-MM range and the
  // line-item rows, then fires the seed endpoint. Backend is
  // idempotent so the operator can tweak rows and re-run without
  // worrying about duplicates.
  const runSeed = async (payload) => {
    const out = await seedHistoricalExpenses(payload);
    const parts = [];
    if (out.created > 0) {
      parts.push(
        `Added ${out.created} expense${out.created === 1 ? '' : 's'} across ${out.months} month${out.months === 1 ? '' : 's'}`,
      );
    }
    if (out.replaced > 0) {
      parts.push(
        `replaced ${out.replaced} existing row${out.replaced === 1 ? '' : 's'}`,
      );
    }
    if (out.skipped > 0) {
      parts.push(
        `skipped ${out.skipped} already present`,
      );
    }
    toast.success(parts.length > 0 ? parts.join(' · ') : 'Nothing to do');
    await load();
    return out;
  };

  // Query keys include range + category, so changing those auto-fires
  // a fresh query with a different cache slot — no manual useEffect.

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (e) =>
        e.title.toLowerCase().includes(q) ||
        (e.notes || '').toLowerCase().includes(q),
    );
  }, [items, query]);

  // Group filtered expenses into month buckets sorted newest first.
  //
  // We DO NOT use `new Date(e.expenseDate)` here — that constructor
  // interprets bare "YYYY-MM-DD" as UTC midnight, then `getMonth()` in
  // a local timezone can shift the day back/forward and land an
  // expense under the wrong month near month boundaries. Parsing the
  // YYYY-MM-DD string directly keeps the bucket key tied to the exact
  // calendar day the operator picked, never a timezone-shifted version
  // of it. (Same fix applied to the day-of-week display below.)
  const monthGroups = useMemo(() => {
    const groups = new Map();
    for (const e of filtered) {
      const parts = splitCalendarDate(e.expenseDate);
      if (!parts) continue;
      const key = `${parts.year}-${String(parts.month).padStart(2, '0')}`;
      if (!groups.has(key)) {
        // Construct via local-time components so the month label
        // matches the calendar day, regardless of timezone.
        const labelDate = new Date(parts.year, parts.month - 1, 1);
        groups.set(key, {
          key,
          year: parts.year,
          month: parts.month - 1,
          label: labelDate.toLocaleDateString('en-US', {
            month: 'long',
            year: 'numeric',
          }),
          entries: [],
          total: 0,
        });
      }
      const g = groups.get(key);
      g.entries.push(e);
      g.total += Number(e.amount) || 0;
    }
    // Within each month, sort entries by their calendar day descending.
    // Same string-parse approach — no timezone drift.
    for (const g of groups.values()) {
      g.entries.sort((a, b) => {
        const ad = String(a.expenseDate || '').slice(0, 10);
        const bd = String(b.expenseDate || '').slice(0, 10);
        return bd.localeCompare(ad);
      });
    }
    return Array.from(groups.values()).sort((a, b) =>
      b.key.localeCompare(a.key),
    );
  }, [filtered]);

  const toggleMonth = (key) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  // Open the new-expense modal with TODAY'S date pre-filled — same
  // behaviour as the global "New expense" button up in the header. The
  // per-month "+ Add" affordance is just a discoverable entry point;
  // it does NOT silently change the date to the month being viewed
  // (that was the source of the "added today but saved under January"
  // bug — the operator clicked +Add under an old month and didn't
  // notice the date input quietly switched).
  // Opening from a month card pre-fills the date to that month's
  // 1st (in the operator's local calendar) — saves them re-picking
  // the date when adding a row for an older month. Opening from the
  // TopBar's "New expense" button passes no group → defaults to today.
  const addExpense = (group) => {
    if (group) {
      const iso = `${group.year}-${String(group.month + 1).padStart(2, '0')}-01`;
      setEditing({ expenseDate: iso });
    } else {
      setEditing(null);
    }
    setModalOpen(true);
  };

  const categoryTabs = useMemo(() => {
    const counts = { all: items.length };
    items.forEach((e) => {
      counts[e.category] = (counts[e.category] || 0) + 1;
    });
    return [
      { id: 'all', label: 'All', count: counts.all },
      ...categories
        // Pathao courier expenses are auto-generated from delivery
        // settlements and reported in their own page — no need to expose
        // them as a manual-expense filter here.
        .filter((c) => c.id !== 'pathao')
        .map((c) => ({
          id: c.id,
          label: c.label,
          count: counts[c.id] || 0,
          tone: CATEGORY_TONES[c.id] || 'default',
        })),
    ];
  }, [items, categories]);

  const remove = async (id) => {
    const ok = await dialog.confirm({
      title: 'Delete expense?',
      message: 'This entry will be permanently removed from your records.',
      confirmLabel: 'Delete',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await deleteExpense(id);
      toast.success('Expense deleted');
      load(true);
    } catch (e) {
      toast.error(e.response?.data?.error || e.message, { title: 'Delete failed' });
    }
  };

  return (
    <>
      <TopBar
        title="Expenses"
        subtitle={
          summary
            ? `৳ ${fmt(summary.total)} across ${summary.count} entries in range`
            : 'Tracking outgoing money'
        }
        right={
          <>
            <div className="relative">
              <Search
                size={14}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search title or notes…"
                className="h-9 w-64 rounded-xl border border-slate-200 bg-white/70 pl-9 pr-3 text-sm backdrop-blur outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-400/30 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200"
              />
            </div>
            <DateRangeFilter value={range} onChange={setRange} />
            <RefreshButton onClick={() => load(true)} spinning={refreshing} />
            <button
              onClick={() => setSeedOpen(true)}
              title="Backfill recurring expense rows across a custom month range"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-violet-300 bg-violet-50 px-3 text-xs font-semibold text-violet-700 hover:bg-violet-100 dark:border-violet-700/60 dark:bg-violet-950/30 dark:text-violet-300 dark:hover:bg-violet-950/50"
            >
              <Sparkles size={14} />
              Backfill history
            </button>
            <button
              onClick={() => {
                setEditing(null);
                setModalOpen(true);
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 px-3 text-xs font-semibold text-white shadow-sm hover:from-emerald-600 hover:to-teal-700"
            >
              <Plus size={14} />
              New expense
            </button>
          </>
        }
      />

      <ConnectionBanner />

      {/* Summary cards */}
      <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {summary ? (
          <>
            <StatCard
              label="Total Expenses"
              value={`৳ ${fmt(summary.total)}`}
              sub={`${summary.count} entries`}
              accent="rose"
            />
            <StatCard
              label="Pathao Delivery Fees"
              value={`৳ ${fmt(summary.byCategory.pathao || 0)}`}
              sub={
                summary.pathaoLiveFee != null
                  ? 'Live · from Pathao invoices in this range'
                  : 'Stored · live fetch unavailable'
              }
              accent="sky"
            />
            <StatCard
              label="Marketing"
              value={`৳ ${fmt(summary.byCategory.marketing || 0)}`}
              accent="indigo"
            />
            <StatCard
              label="Salaries"
              value={`৳ ${fmt(summary.byCategory.salary || 0)}`}
              accent="amber"
            />
          </>
        ) : (
          Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} height="h-28" />)
        )}
      </div>

      <StatusTabs tabs={categoryTabs} active={category} onChange={setCategory} />

      {error && (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50/80 p-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} height="h-20" />
          ))}
        </div>
      ) : monthGroups.length === 0 ? (
        <div className="glass rounded-2xl p-10 text-center shadow-sm">
          <Receipt size={28} className="mx-auto mb-2 text-slate-400" />
          <div className="text-sm font-medium text-slate-700 dark:text-slate-300">
            No expenses match the current filters
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Click <strong>New expense</strong> above to add one, or widen the
            date range / clear the category filter.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {monthGroups.map((g) => {
            // Auto-expand when this is the only month in view —
            // collapsing a card the operator can't choose between is
            // just an extra click for no benefit.
            const isOpen =
              expanded.has(g.key) || monthGroups.length === 1;
            return (
              <div
                key={g.key}
                className="glass overflow-hidden rounded-2xl shadow-sm transition hover:shadow-md"
              >
                {/* Month header — clickable to expand/collapse */}
                <div className="flex items-center gap-3 px-5 py-4">
                  <button
                    type="button"
                    onClick={() => toggleMonth(g.key)}
                    className="flex flex-1 items-center gap-3 text-left"
                  >
                    <ChevronRight
                      size={16}
                      className={clsx(
                        'shrink-0 text-slate-400 transition-transform',
                        isOpen && 'rotate-90',
                      )}
                    />
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500/15 to-teal-500/15 text-emerald-600 ring-1 ring-emerald-500/20 dark:text-emerald-300">
                      <CalendarDays size={18} />
                    </div>
                    <div className="min-w-0">
                      <div className="text-base font-bold text-slate-900 dark:text-white">
                        {g.label}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {g.entries.length}{' '}
                        {g.entries.length === 1 ? 'entry' : 'entries'}
                      </div>
                    </div>
                  </button>
                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <div className="text-lg font-bold tracking-tight text-rose-600 dark:text-rose-400">
                        − ৳ {fmt(g.total)}
                      </div>
                      <div className="text-[10px] uppercase tracking-widest text-slate-500">
                        Spent
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        addExpense(g);
                      }}
                      title={`Add a new expense — dates default to 1 ${g.label}`}
                      className="inline-flex h-8 items-center gap-1 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 px-3 text-xs font-semibold text-white shadow-sm transition hover:from-emerald-600 hover:to-teal-700"
                    >
                      <Plus size={12} />
                      Add
                    </button>
                  </div>
                </div>

                {/* Expanded entries list */}
                {isOpen && (
                  <div className="border-t border-slate-200/60 dark:border-slate-800/40">
                    {g.entries.map((e) => {
                      // Calendar-date parse — never `new Date(iso)` for
                      // a date-only field, because UTC-shift can land
                      // an expense on the wrong day visually.
                      const parts = splitCalendarDate(e.expenseDate);
                      const localDay = parts
                        ? new Date(parts.year, parts.month - 1, parts.day)
                        : null;
                      return (
                      <div
                        key={e.id}
                        className="flex items-center gap-3 border-b border-slate-100/60 px-5 py-3 last:border-0 hover:bg-slate-50/40 dark:border-slate-800/40 dark:hover:bg-slate-800/30"
                      >
                        <div className="w-14 shrink-0 text-center">
                          <div className="text-base font-bold text-slate-900 dark:text-white">
                            {parts ? parts.day : '—'}
                          </div>
                          <div className="text-[10px] uppercase tracking-widest text-slate-500">
                            {localDay
                              ? localDay.toLocaleDateString(undefined, {
                                  weekday: 'short',
                                })
                              : ''}
                          </div>
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate font-medium text-slate-900 dark:text-white">
                              {e.title}
                            </span>
                            <span className="inline-block rounded-md bg-slate-500/10 px-1.5 py-0.5 text-[10px] font-semibold capitalize text-slate-700 ring-1 ring-slate-500/20 dark:text-slate-400">
                              {e.category}
                            </span>
                            {e.isRecurring && (
                              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-500/20 dark:text-emerald-400">
                                <Repeat size={9} /> Recurring
                              </span>
                            )}
                            {e.isAutoGenerated && (
                              <span className="inline-flex items-center gap-1 rounded-md bg-slate-500/10 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 ring-1 ring-slate-500/20 dark:text-slate-400">
                                <Bot size={9} /> {e.autoSource}
                              </span>
                            )}
                          </div>
                          {e.notes && (
                            <div className="mt-0.5 truncate text-[11px] text-slate-500">
                              {e.notes}
                            </div>
                          )}
                        </div>
                        <div className="shrink-0 text-right">
                          <div className="text-base font-bold tabular-nums text-rose-600 dark:text-rose-400">
                            − ৳ {fmt(e.amount)}
                          </div>
                        </div>
                        <div className="flex shrink-0 gap-1">
                          <button
                            onClick={() => {
                              setEditing(e);
                              setModalOpen(true);
                            }}
                            title="Edit"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                          >
                            <Pencil size={13} />
                          </button>
                          <button
                            onClick={() => remove(e.id)}
                            title="Delete"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-400 dark:hover:bg-rose-950/40"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <ExpenseModal
        open={modalOpen}
        expense={editing}
        categories={categories}
        onClose={() => setModalOpen(false)}
        onSaved={() => load(true)}
      />

      {seedOpen && (
        <BackfillModal
          categories={categories}
          onClose={() => setSeedOpen(false)}
          onRun={runSeed}
        />
      )}
    </>
  );
}
