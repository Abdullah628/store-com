import { useMemo, useState } from 'react';
import {
  Baby,
  Search,
  Pencil,
  Trash2,
  Phone,
  Cake,
  X,
  Save,
  AlertTriangle,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  Download,
  FilterX,
} from 'lucide-react';
import clsx from 'clsx';
import {
  fetchAllChildren,
  updateCustomerChild,
  deleteCustomerChild,
} from '../api/client.js';
import TopBar from '../components/TopBar.jsx';
import Skeleton from '../components/Skeleton.jsx';
import RefreshButton from '../components/RefreshButton.jsx';
import DateRangeFilter from '../components/DateRangeFilter.jsx';
import Spinner from '../components/Spinner.jsx';
import Pagination, { paginate, DEFAULT_PAGE_SIZE } from '../components/Pagination.jsx';
import { useToast } from '../components/Toast.jsx';
import { useTenantQuery } from '../api/useTenantQuery.js';

const fmtDate = (d) => {
  if (!d) return '—';
  const date = new Date(d);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
};

// Compute "X years Y months" from a DOB so the operator sees the
// baby's current age at a glance. Empty when DOB missing. For a DOB
// in the future (expecting parent, post-dated record) we return a
// `{ future: true, label }` countdown like "due in 3mo" instead of a
// nonsense negative age. Callers render the future case with a
// distinct colour so it's visually obvious.
function ageInfo(dob) {
  if (!dob) return null;
  const start = new Date(dob);
  if (Number.isNaN(start.getTime())) return null;
  const now = new Date();
  const future = start.getTime() > now.getTime();
  // For "until" math, swap a/b so the algorithm below stays sign-free.
  const a = future ? now : start;
  const b = future ? start : now;
  let years = b.getFullYear() - a.getFullYear();
  let months = b.getMonth() - a.getMonth();
  if (b.getDate() < a.getDate()) months -= 1;
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  let label;
  if (years <= 0 && months <= 0) {
    label = future ? 'this month' : 'newborn';
  } else if (years <= 0) {
    label = future ? `in ${months}mo` : `${months}mo`;
  } else if (months <= 0) {
    label = future ? `in ${years}y` : `${years}y`;
  } else {
    label = future
      ? `in ${years}y ${months}mo`
      : `${years}y ${months}mo`;
  }
  return { future, label };
}

// Age buckets shown in the filter dropdown. Each bucket carries an
// inclusive lower bound (minMonths) and an exclusive upper bound
// (maxMonths) in months, so the range arithmetic stays simple and
// off-by-ones are obvious at a glance. `unborn` is a sentinel for
// children with a future DOB (expecting parents).
const AGE_BUCKETS = [
  { id: 'unborn', label: 'Not yet born', minMonths: null, maxMonths: null },
  { id: '0-1y', label: '0–1 year', minMonths: 0, maxMonths: 12 },
  { id: '1-2y', label: '1–2 years', minMonths: 12, maxMonths: 24 },
  { id: '2-3y', label: '2–3 years', minMonths: 24, maxMonths: 36 },
  { id: '3-5y', label: '3–5 years', minMonths: 36, maxMonths: 60 },
  { id: '5-8y', label: '5–8 years', minMonths: 60, maxMonths: 96 },
  { id: '8-12y', label: '8–12 years', minMonths: 96, maxMonths: 144 },
  { id: '12+y', label: '12+ years', minMonths: 144, maxMonths: null },
];

function ageInMonths(dob) {
  if (!dob) return null;
  const start = new Date(dob);
  if (Number.isNaN(start.getTime())) return null;
  const now = new Date();
  let months =
    (now.getFullYear() - start.getFullYear()) * 12 +
    (now.getMonth() - start.getMonth());
  if (now.getDate() < start.getDate()) months -= 1;
  return months;
}

// Timestamp (ms) of the NEXT birthday from today — i.e. the next
// time the stored DOB's MM-DD lands on or after today. Returns null
// for missing / invalid DOBs. Used by the Birthday range filter so
// "next 7 / 30 days" selects children whose upcoming birthday falls
// in that window. Anchors at midnight local time so a same-day
// birthday counts as "today" rather than "tomorrow".
function nextBirthdayTs(dob) {
  if (!dob) return null;
  const d = new Date(dob);
  if (Number.isNaN(d.getTime())) return null;
  const now = new Date();
  const todayMidnight = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  );
  // First candidate: this year's birthday.
  let candidate = new Date(
    todayMidnight.getFullYear(),
    d.getMonth(),
    d.getDate(),
  );
  // Edge case: Feb 29 birthday in a non-leap year — JS auto-rolls
  // to Mar 1, which is acceptable behaviour (matches how most
  // contact systems treat the leap-day anniversary).
  if (candidate < todayMidnight) {
    candidate = new Date(
      todayMidnight.getFullYear() + 1,
      d.getMonth(),
      d.getDate(),
    );
  }
  return candidate.getTime();
}

// CSV escape — wraps any value containing a comma, quote, or newline
// in double quotes and escapes inner quotes. Excel/Numbers/LibreOffice
// all parse this consistently.
function csvCell(v) {
  if (v == null) return '';
  const s = String(v);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function rowsToCsv(rows) {
  const header = [
    'Baby name',
    'Gender',
    'Birthday',
    'Age (months)',
    'Notes',
    'Parent name',
    'Parent phone',
    'Parent email',
    'Parent first order',
    'Parent last order',
    'Added to BrainyBox',
  ];
  const lines = [header.join(',')];
  for (const r of rows) {
    const months = ageInMonths(r.dob);
    lines.push(
      [
        csvCell(r.name),
        csvCell(r.gender || ''),
        csvCell(r.dob ? new Date(r.dob).toISOString().slice(0, 10) : ''),
        csvCell(months ?? ''),
        csvCell(r.notes || ''),
        csvCell(r.parentName || ''),
        csvCell(r.parentPhone || ''),
        csvCell(r.parentEmail || ''),
        csvCell(
          r.parentFirstOrderAt
            ? new Date(r.parentFirstOrderAt).toISOString().slice(0, 10)
            : '',
        ),
        csvCell(
          r.parentLastOrderAt
            ? new Date(r.parentLastOrderAt).toISOString().slice(0, 10)
            : '',
        ),
        csvCell(
          r.createdAt
            ? new Date(r.createdAt).toISOString().slice(0, 10)
            : '',
        ),
      ].join(','),
    );
  }
  return lines.join('\n');
}

function downloadCsv(rows, filename) {
  // Prepend a UTF-8 BOM so Excel recognises non-ASCII characters
  // (Bangla parent names) on Windows.
  const blob = new Blob(['﻿' + rowsToCsv(rows)], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function Children() {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  // Filter state. Each filter is independent and ANDs with the
  // others. Setting any of them resets to page 1 via setPage(1) in
  // the change handlers so the operator doesn't land on an empty
  // page after narrowing. Date ranges follow the shared
  // DateRangeFilter shape: { startDate: 'YYYY-MM-DD', endDate: 'YYYY-MM-DD' }
  // with empty strings meaning "no bound on that side".
  const [gender, setGender] = useState('all'); // all | Male | Female | Other | Unknown
  const [ageBucket, setAgeBucket] = useState('all'); // id from AGE_BUCKETS
  const [dobRange, setDobRange] = useState({ startDate: '', endDate: '' });
  const [orderRange, setOrderRange] = useState({ startDate: '', endDate: '' });
  // Sort state — first click sets a column asc, second flips to desc,
  // third clears (back to default order from the server: newest-first).
  // Held as { col, dir } where col ∈ { dob, age, gender } | null.
  const [sort, setSort] = useState({ col: null, dir: null });

  const toggleSort = (col) => {
    setPage(1);
    setSort((prev) => {
      if (prev.col !== col) return { col, dir: 'asc' };
      if (prev.dir === 'asc') return { col, dir: 'desc' };
      return { col: null, dir: null };
    });
  };

  const childrenQuery = useTenantQuery({
    queryKey: ['children'],
    queryFn: fetchAllChildren,
  });
  const items = childrenQuery.data?.items || null;
  const refreshing = childrenQuery.isFetching;

  const filtered = useMemo(() => {
    if (!items) return null;
    const q = query.trim().toLowerCase();
    const bucket = AGE_BUCKETS.find((b) => b.id === ageBucket);
    // Precompute date boundaries once per render. Empty string means
    // "no bound on this side" so the comparisons short-circuit.
    const dobFromTs = dobRange.startDate
      ? new Date(dobRange.startDate).getTime()
      : null;
    const dobToTs = dobRange.endDate
      ? new Date(`${dobRange.endDate}T23:59:59.999Z`).getTime()
      : null;
    const orderFromTs = orderRange.startDate
      ? new Date(orderRange.startDate).getTime()
      : null;
    const orderToTs = orderRange.endDate
      ? new Date(`${orderRange.endDate}T23:59:59.999Z`).getTime()
      : null;

    return items.filter((r) => {
      if (q) {
        const hay = `${r.name || ''} ${r.parentName || ''} ${r.parentPhone || ''} ${r.parentEmail || ''} ${r.gender || ''} ${r.notes || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (gender !== 'all') {
        if (gender === 'Unknown') {
          if (r.gender) return false;
        } else if (r.gender !== gender) {
          return false;
        }
      }
      if (bucket && ageBucket !== 'all') {
        const months = ageInMonths(r.dob);
        if (bucket.id === 'unborn') {
          if (months === null || months >= 0) return false;
        } else {
          if (months === null || months < 0) return false;
          if (
            bucket.minMonths != null &&
            months < bucket.minMonths
          )
            return false;
          if (
            bucket.maxMonths != null &&
            months >= bucket.maxMonths
          )
            return false;
        }
      }
      if (dobFromTs != null || dobToTs != null) {
        if (!r.dob) return false;
        // Compare against the NEXT upcoming birthday (the next time
        // the child's MM-DD lands on or after today), not the raw
        // stored DOB. That way "next 7 days" selects children whose
        // birthdays are coming up in the chosen window, which is
        // what an operator filtering for "upcoming birthdays" wants.
        const t = nextBirthdayTs(r.dob);
        if (t == null) return false;
        if (dobFromTs != null && t < dobFromTs) return false;
        if (dobToTs != null && t > dobToTs) return false;
      }
      if (orderFromTs != null || orderToTs != null) {
        if (!r.parentFirstOrderAt) return false;
        const t = new Date(r.parentFirstOrderAt).getTime();
        if (orderFromTs != null && t < orderFromTs) return false;
        if (orderToTs != null && t > orderToTs) return false;
      }
      return true;
    });
  }, [items, query, gender, ageBucket, dobRange, orderRange]);

  // True when any filter is active — used to decide whether the CSV
  // filename should mention "filtered" vs. "all" and to surface the
  // Clear button.
  const hasActiveFilters =
    gender !== 'all' ||
    ageBucket !== 'all' ||
    !!dobRange.startDate ||
    !!dobRange.endDate ||
    !!orderRange.startDate ||
    !!orderRange.endDate;

  const clearFilters = () => {
    setGender('all');
    setAgeBucket('all');
    setDobRange({ startDate: '', endDate: '' });
    setOrderRange({ startDate: '', endDate: '' });
    setPage(1);
  };

  const exportCsv = () => {
    if (!filtered || filtered.length === 0) return;
    const stamp = new Date().toISOString().slice(0, 10);
    const tag =
      hasActiveFilters || query ? 'filtered' : 'all';
    downloadCsv(filtered, `children-${tag}-${stamp}.csv`);
  };

  const sorted = useMemo(() => {
    if (!filtered) return null;
    if (!sort.col) return filtered;
    // Pull the comparable value per column. DOB / age share the
    // same numeric key (ms since epoch) but sort in opposite
    // directions — "Age asc = youngest first" is what an operator
    // expects, which is "DOB desc". We reuse `getVal` and just flip
    // the direction for age.
    const dir = sort.dir === 'desc' ? -1 : 1;
    const ageFlip = sort.col === 'age' ? -1 : 1;
    const getVal = (r) => {
      switch (sort.col) {
        case 'dob':
        case 'age':
          return r.dob ? new Date(r.dob).getTime() : null;
        case 'gender':
          return (r.gender || '').toLowerCase();
        default:
          return null;
      }
    };
    // Missing values (no DOB / no gender) always sink to the bottom
    // regardless of direction — sorting otherwise shuffles them
    // unhelpfully into the middle.
    return [...filtered].sort((a, b) => {
      const av = getVal(a);
      const bv = getVal(b);
      const aMissing = av === null || av === '' || Number.isNaN(av);
      const bMissing = bv === null || bv === '' || Number.isNaN(bv);
      if (aMissing && bMissing) return 0;
      if (aMissing) return 1;
      if (bMissing) return -1;
      if (av === bv) return 0;
      return (av < bv ? -1 : 1) * dir * ageFlip;
    });
  }, [filtered, sort]);

  const { pageRows, totalPages } = useMemo(() => {
    if (!sorted) return { pageRows: [], totalPages: 1 };
    return paginate(sorted, page, DEFAULT_PAGE_SIZE);
  }, [sorted, page]);

  return (
    <>
      <TopBar
        title="Children"
        subtitle={
          items
            ? `${items.length} ${items.length === 1 ? 'child' : 'children'} on file across all customers`
            : 'Babies belonging to your customers'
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
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="Search…"
                className="h-9 w-48 rounded-xl border border-slate-200 bg-white/70 pl-9 pr-3 text-sm backdrop-blur outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-400/30 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200"
              />
            </div>
            <select
              value={gender}
              onChange={(e) => {
                setGender(e.target.value);
                setPage(1);
              }}
              title="Gender"
              className="h-9 rounded-xl border border-slate-200 bg-white/70 px-3 text-xs font-semibold text-slate-700 backdrop-blur dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200"
            >
              <option value="all">All genders</option>
              <option value="Male">Male</option>
              <option value="Female">Female</option>
              <option value="Other">Other</option>
              <option value="Unknown">Unspecified</option>
            </select>
            <select
              value={ageBucket}
              onChange={(e) => {
                setAgeBucket(e.target.value);
                setPage(1);
              }}
              title="Age band"
              className="h-9 rounded-xl border border-slate-200 bg-white/70 px-3 text-xs font-semibold text-slate-700 backdrop-blur dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200"
            >
              <option value="all">Any age</option>
              {AGE_BUCKETS.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.label}
                </option>
              ))}
            </select>
            <div
              title="Filter by upcoming birthdays — picks children whose next birthday falls in the selected window"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-pink-200 bg-pink-50/60 pl-2 pr-0.5 text-[11px] font-semibold uppercase tracking-wide text-pink-700 dark:border-pink-700/60 dark:bg-pink-950/30 dark:text-pink-300"
            >
              <Cake size={12} />
              Birthday
              <DateRangeFilter
                value={dobRange}
                onChange={(v) => {
                  setDobRange(v);
                  setPage(1);
                }}
                mode="upcoming"
              />
            </div>
            <div
              title="Filter by the parent's first order date"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50/60 pl-2 pr-0.5 text-[11px] font-semibold uppercase tracking-wide text-sky-700 dark:border-sky-700/60 dark:bg-sky-950/30 dark:text-sky-300"
            >
              <Phone size={12} />
              Order date
              <DateRangeFilter
                value={orderRange}
                onChange={(v) => {
                  setOrderRange(v);
                  setPage(1);
                }}
              />
            </div>
            {hasActiveFilters && (
              <button
                onClick={clearFilters}
                title="Clear all filters"
                className="inline-flex h-9 items-center gap-1 rounded-xl border border-slate-200 bg-white/70 px-2 text-xs font-semibold text-slate-700 hover:bg-white dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200 dark:hover:bg-slate-900"
              >
                <FilterX size={13} />
              </button>
            )}
            <button
              onClick={exportCsv}
              disabled={!filtered || filtered.length === 0}
              title={
                hasActiveFilters || query
                  ? `Download ${filtered?.length || 0} filtered rows as CSV`
                  : 'Download all children as CSV'
              }
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-700/60 dark:bg-emerald-950/30 dark:text-emerald-300 dark:hover:bg-emerald-950/50"
            >
              <Download size={13} />
              CSV
            </button>
            <RefreshButton
              onClick={() => childrenQuery.refetch()}
              spinning={refreshing}
            />
          </>
        }
      />


      <div className="glass overflow-hidden rounded-2xl shadow-sm">
        {items === null ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
            <div className="rounded-full bg-pink-500/10 p-3 text-pink-500">
              <Baby size={28} />
            </div>
            <div>
              <div className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                {items.length === 0
                  ? 'No children recorded yet'
                  : 'No matches'}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                {items.length === 0
                  ? 'Children are added from a customer’s detail drawer.'
                  : 'Try a different search.'}
              </div>
            </div>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200/60 bg-slate-50/40 text-left text-xs uppercase tracking-wide text-slate-500 dark:border-slate-800/40 dark:bg-slate-900/40">
                    <th className="px-4 py-3">Baby</th>
                    <th className="px-4 py-3">Parent</th>
                    <th className="px-4 py-3">
                      <SortHeader
                        label="Birthday"
                        col="dob"
                        sort={sort}
                        onClick={toggleSort}
                      />
                    </th>
                    <th className="px-4 py-3">
                      <SortHeader
                        label="Age"
                        col="age"
                        sort={sort}
                        onClick={toggleSort}
                      />
                    </th>
                    <th className="px-4 py-3">
                      <SortHeader
                        label="Gender"
                        col="gender"
                        sort={sort}
                        onClick={toggleSort}
                      />
                    </th>
                    <th className="px-4 py-3">Notes</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map((r) => (
                    <tr
                      key={r.childId}
                      className="border-b border-slate-100/60 transition last:border-0 hover:bg-slate-50/40 dark:border-slate-800/40 dark:hover:bg-slate-800/30"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <div
                            className={clsx(
                              'flex h-8 w-8 items-center justify-center rounded-full',
                              r.gender === 'Male'
                                ? 'bg-sky-500/10 text-sky-500'
                                : r.gender === 'Female'
                                  ? 'bg-pink-500/10 text-pink-500'
                                  : 'bg-slate-500/10 text-slate-500',
                            )}
                          >
                            <Baby size={14} />
                          </div>
                          <div>
                            <div className="font-medium text-slate-900 dark:text-white">
                              {r.name}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-700 dark:text-slate-200">
                          {r.parentName || '—'}
                        </div>
                        {r.parentPhone && (
                          <div className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-500">
                            <Phone size={10} /> {r.parentPhone}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1 text-slate-700 dark:text-slate-200">
                          <Cake size={12} className="text-pink-400" />
                          {fmtDate(r.dob)}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {(() => {
                          const info = ageInfo(r.dob);
                          if (!info) {
                            return (
                              <span className="text-xs text-slate-400">—</span>
                            );
                          }
                          // Hover tooltip clarifies the semantics —
                          // especially important for the future case
                          // where "due in 3mo" is unambiguous only if
                          // the reader knows it's a recorded expected
                          // delivery date, not a billing term.
                          const tooltip = info.future
                            ? `Expected birth date — baby has not been born yet. Counts down to the date saved on the customer's profile (${fmtDate(r.dob)}).`
                            : `Current age — time elapsed since the baby's recorded date of birth (${fmtDate(r.dob)}).`;
                          return (
                            <span
                              title={tooltip}
                              className={clsx(
                                'text-sm',
                                info.future
                                  ? 'font-medium text-amber-600 dark:text-amber-400'
                                  : 'text-slate-600 dark:text-slate-400',
                              )}
                            >
                              {info.label}
                            </span>
                          );
                        })()}
                      </td>
                      <td className="px-4 py-3">
                        {r.gender ? (
                          <span
                            className={clsx(
                              'inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold ring-1',
                              r.gender === 'Male'
                                ? 'bg-sky-500/10 text-sky-700 ring-sky-500/30 dark:text-sky-300'
                                : r.gender === 'Female'
                                  ? 'bg-pink-500/10 text-pink-700 ring-pink-500/30 dark:text-pink-300'
                                  : 'bg-slate-500/10 text-slate-600 ring-slate-500/30 dark:text-slate-300',
                            )}
                          >
                            {r.gender}
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500">
                        <div className="max-w-[240px] truncate">
                          {r.notes || '—'}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            onClick={() => setEditing(r)}
                            title="Edit"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Pencil size={13} />
                          </button>
                          <button
                            onClick={() => setDeleting(r)}
                            title="Delete"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              page={Math.min(page, totalPages)}
              totalPages={totalPages}
              totalCount={filtered.length}
              label="children"
              onChange={setPage}
              className="px-4 pb-3"
            />
          </>
        )}
      </div>

      {editing && (
        <EditChildModal
          row={editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await childrenQuery.refetch();
          }}
        />
      )}

      {deleting && (
        <DeleteChildModal
          row={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={async () => {
            setDeleting(null);
            await childrenQuery.refetch();
          }}
        />
      )}
    </>
  );
}

// Clickable column header — first click sorts asc, second flips desc,
// third clears back to the server's default order. Arrow icon shows
// the current direction (or a faint dual arrow when inactive) so the
// state is visible at a glance.
function SortHeader({ label, col, sort, onClick }) {
  const active = sort.col === col;
  const Icon = !active
    ? ArrowUpDown
    : sort.dir === 'asc'
      ? ArrowUp
      : ArrowDown;
  return (
    <button
      type="button"
      onClick={() => onClick(col)}
      className={clsx(
        'inline-flex items-center gap-1 uppercase tracking-wide transition',
        active
          ? 'text-emerald-600 dark:text-emerald-400'
          : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300',
      )}
    >
      {label}
      <Icon size={11} className={active ? '' : 'opacity-50'} />
    </button>
  );
}

// Edit modal — gender / DOB / notes mirror the schema. Name stays
// editable too because the operator might have to fix a typo from
// the original order's baby-name field.
function EditChildModal({ row, onClose, onSaved }) {
  const toast = useToast();
  const [name, setName] = useState(row.name || '');
  const [gender, setGender] = useState(row.gender || '');
  const [dob, setDob] = useState(
    row.dob ? new Date(row.dob).toISOString().slice(0, 10) : '',
  );
  const [notes, setNotes] = useState(row.notes || '');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error('Baby name is required');
      return;
    }
    setBusy(true);
    try {
      await updateCustomerChild(row.customerId, row.childId, {
        name: name.trim(),
        gender: gender || null,
        dob: dob || null,
        notes: notes || '',
      });
      toast.success('Saved');
      onSaved();
    } catch (e2) {
      toast.error(e2.response?.data?.error || e2.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <form
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-slate-900"
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <div className="rounded-full bg-pink-500/10 p-2 text-pink-500">
              <Baby size={16} />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Edit child
              </h3>
              <p className="text-xs text-slate-500">
                Parent: {row.parentName} · {row.parentPhone}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X size={16} />
          </button>
        </div>
        <div className="space-y-3 px-5 py-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
              Name
            </label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              autoFocus
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Gender
              </label>
              <select
                value={gender}
                onChange={(e) => setGender(e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                <option value="">—</option>
                <option>Male</option>
                <option>Female</option>
                <option>Other</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Birthday
              </label>
              <input
                type="date"
                value={dob}
                onChange={(e) => setDob(e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
              Notes
            </label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-3 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-1 rounded-lg bg-gradient-to-r from-emerald-500 to-teal-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm disabled:opacity-60"
          >
            {busy ? <Spinner size={12} /> : <Save size={12} />}
            Save
          </button>
        </div>
      </form>
    </div>
  );
}

// Type-the-baby-name-to-confirm delete. Belt-and-braces guard: child
// records are tied to customer history (birthday automations etc.)
// so accidental delete is genuinely painful. Operator must type the
// EXACT baby name (case-insensitive trim match) for the Delete
// button to enable.
function DeleteChildModal({ row, onClose, onDeleted }) {
  const toast = useToast();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const matches =
    typed.trim().toLowerCase() === (row.name || '').trim().toLowerCase() &&
    typed.trim().length > 0;

  const submit = async (e) => {
    e.preventDefault();
    if (!matches) return;
    setBusy(true);
    try {
      await deleteCustomerChild(row.customerId, row.childId);
      toast.success('Child deleted');
      onDeleted();
    } catch (e2) {
      toast.error(e2.response?.data?.error || e2.message);
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <form
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-slate-900"
      >
        <div className="flex items-start gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="rounded-full bg-rose-500/10 p-2 text-rose-500">
            <AlertTriangle size={16} />
          </div>
          <div className="flex-1">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Delete this child?
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              This removes <strong>{row.name}</strong> from{' '}
              <strong>{row.parentName}</strong>&rsquo;s profile. Birthday
              automations tied to this child will stop firing.
            </p>
          </div>
        </div>
        <div className="space-y-3 px-5 py-4">
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Type{' '}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-rose-600 dark:bg-slate-800">
              {row.name}
            </code>{' '}
            to confirm:
          </p>
          <input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder={row.name}
            autoFocus
            className={clsx(
              'h-9 w-full rounded-lg border bg-white px-3 text-sm transition dark:bg-slate-900 dark:text-slate-100',
              matches
                ? 'border-emerald-400 ring-2 ring-emerald-400/30'
                : 'border-slate-200 dark:border-slate-700',
            )}
          />
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-3 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!matches || busy}
            className="inline-flex items-center gap-1 rounded-lg bg-gradient-to-r from-rose-500 to-rose-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm disabled:opacity-40"
          >
            {busy ? <Spinner size={12} /> : <Trash2 size={12} />}
            Delete child
          </button>
        </div>
      </form>
    </div>
  );
}
