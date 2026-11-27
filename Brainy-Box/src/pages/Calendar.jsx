import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Zap,
  Sparkles,
  CalendarDays,
  TrendingUp,
  TrendingDown,
  ShoppingBag,
  Wallet,
  CircleDollarSign,
  ArrowRight,
  Eye,
} from 'lucide-react';
import clsx from 'clsx';
import {
  fetchAutomations,
  fetchHolidays,
  fetchDashboard,
} from '../api/client.js';
import TopBar from '../components/TopBar.jsx';
import Spinner from '../components/Spinner.jsx';
import Skeleton from '../components/Skeleton.jsx';
import { useTenantQuery } from '../api/useTenantQuery.js';

const fmtMoney = (n) =>
  new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(
    Number(n) || 0,
  );

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// Build the 6×7 cell grid for a given month — last week of the previous
// month + this month + first week of the next month. Each cell carries
// the ISO date (YYYY-MM-DD), whether it's in the active month, and
// whether it's today. Wrapped in a useMemo at the call site so it only
// recomputes when the month changes.
function buildMonthGrid(year, month) {
  const first = new Date(year, month, 1);
  const startWeekday = first.getDay(); // 0=Sun
  const startDate = new Date(year, month, 1 - startWeekday);
  const cells = [];
  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  for (let i = 0; i < 42; i++) {
    const d = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + i);
    const dateKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    cells.push({
      date: d,
      key: dateKey,
      inMonth: d.getMonth() === month,
      isToday: dateKey === todayKey,
      day: d.getDate(),
    });
  }
  return cells;
}

// ─── Page ───────────────────────────────────────────────────────────
export default function Calendar() {
  const today = new Date();
  const [year, setYear] = useState(today.getFullYear());
  const [month, setMonth] = useState(today.getMonth());
  const [selectedDate, setSelectedDate] = useState(
    `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`,
  );

  // Holidays for the visible year (the cron compares MM-DD so picking
  // a date from 2026 still represents the recurring observance). The
  // automation engine already augments Nager.Date with the curated
  // BD religious holidays — same dataset surfaces here.
  const holidaysQuery = useTenantQuery({
    queryKey: ['calendar-holidays', year],
    queryFn: () => fetchHolidays({ country: 'BD', year }),
  });
  // All automations on this tenant — we slice them in the cells by
  // event type (calendar_event uses its picked dates; child_birthday
  // hits every day with a matching MM-DD anywhere on the calendar).
  const automationsQuery = useTenantQuery({
    queryKey: ['calendar-automations'],
    queryFn: () => fetchAutomations(),
  });

  const grid = useMemo(() => buildMonthGrid(year, month), [year, month]);
  const automations = automationsQuery.data?.items || [];
  const holidays = holidaysQuery.data?.items || [];

  // Index holidays by MM-DD so a date picked in 2026 still matches
  // when the operator browses 2027 (consistent with the cron).
  const holidayByMd = useMemo(() => {
    const m = new Map();
    for (const h of holidays) {
      const md = String(h.date || '').slice(5);
      if (!md) continue;
      if (!m.has(md)) m.set(md, []);
      m.get(md).push(h);
    }
    return m;
  }, [holidays]);

  // Index automations by the dates they fire on. Calendar-event
  // automations contribute their picked dates (MM-DD); the cron shifts
  // them by a SIGNED offset, so we mark both the event itself and its
  // shifted fire — which can now land after the date, not just before.
  const automationsByDate = useMemo(() => {
    const m = new Map();
    const push = (key, payload) => {
      if (!m.has(key)) m.set(key, []);
      m.get(key).push(payload);
    };
    for (const a of automations) {
      const triggers = a.triggers?.length
        ? a.triggers
        : a.trigger?.event
          ? [a.trigger]
          : [];
      for (const t of triggers) {
        // Signed, matching the cron: positive fires before the date,
        // negative after. Clamping at 0 here used to draw an
        // after-the-event automation on the event day itself.
        const lead = Math.max(
          -365,
          Math.min(365, Number(t.params?.daysBefore) || 0),
        );
        if (t.event === 'calendar_event') {
          for (const d of t.params?.dates || []) {
            const dt = String(d.date || '');
            if (dt.length < 10) continue;
            const md = dt.slice(5);
            push(md, {
              kind: 'event',
              automation: a,
              eventName: d.name || '',
              lead: 0,
            });
            // Offset fire — same MM-DD math the cron uses.
            if (lead !== 0) {
              const shifted = new Date(dt);
              shifted.setDate(shifted.getDate() - lead);
              const sm = String(shifted.getMonth() + 1).padStart(2, '0');
              const sd = String(shifted.getDate()).padStart(2, '0');
              push(`${sm}-${sd}`, {
                kind: 'lead',
                automation: a,
                eventName: d.name || '',
                lead,
              });
            }
          }
        }
      }
    }
    return m;
  }, [automations]);

  const goPrev = () => {
    if (month === 0) {
      setMonth(11);
      setYear((y) => y - 1);
    } else {
      setMonth((m) => m - 1);
    }
  };
  const goNext = () => {
    if (month === 11) {
      setMonth(0);
      setYear((y) => y + 1);
    } else {
      setMonth((m) => m + 1);
    }
  };
  const goToday = () => {
    const now = new Date();
    setYear(now.getFullYear());
    setMonth(now.getMonth());
    setSelectedDate(
      `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`,
    );
  };

  const cellEntries = (cell) => {
    const md = cell.key.slice(5);
    const evs = automationsByDate.get(md) || [];
    const hols = holidayByMd.get(md) || [];
    return { events: evs, holidays: hols };
  };

  return (
    <>
      <TopBar
        title="Calendar"
        subtitle={`${MONTH_NAMES[month]} ${year} — events, automations and daily performance`}
        right={
          <>
            <button
              onClick={goToday}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white/70 px-3 text-xs font-semibold text-slate-700 hover:bg-white dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200"
            >
              Today
            </button>
            <div className="inline-flex h-9 items-center overflow-hidden rounded-xl border border-slate-200 bg-white/70 dark:border-slate-700 dark:bg-slate-900/60">
              <button
                onClick={goPrev}
                title="Previous month"
                className="flex h-full w-9 items-center justify-center text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <ChevronLeft size={14} />
              </button>
              <div className="px-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                {MONTH_NAMES[month]} {year}
              </div>
              <button
                onClick={goNext}
                title="Next month"
                className="flex h-full w-9 items-center justify-center text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <ChevronRight size={14} />
              </button>
            </div>
            <Link
              to={`/automations/flow/new?event=calendar_event&date=${selectedDate}`}
              title={`Create an automation for ${selectedDate}`}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 px-3 text-xs font-semibold text-white shadow-md shadow-emerald-500/30"
            >
              <Plus size={13} />
              New automation
            </Link>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[2fr_1fr]">
        {/* Month grid */}
        <div className="glass overflow-hidden rounded-2xl shadow-sm">
          <div className="grid grid-cols-7 border-b border-slate-200/60 bg-slate-50/40 text-center text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:border-slate-800/40 dark:bg-slate-900/40">
            {DAY_NAMES.map((d) => (
              <div key={d} className="py-2">
                {d}
              </div>
            ))}
          </div>
          {automationsQuery.isLoading || holidaysQuery.isLoading ? (
            <div className="grid grid-cols-7 gap-px bg-slate-100 dark:bg-slate-800">
              {Array.from({ length: 42 }).map((_, i) => (
                <Skeleton key={i} className="h-24 w-full" />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-7 gap-px bg-slate-100 dark:bg-slate-800">
              {grid.map((cell) => {
                const { events, holidays: cellHolidays } = cellEntries(cell);
                const selected = cell.key === selectedDate;
                return (
                  <button
                    key={cell.key}
                    type="button"
                    onClick={() => setSelectedDate(cell.key)}
                    className={clsx(
                      'group relative flex h-24 flex-col items-stretch gap-1 bg-white p-1.5 text-left transition dark:bg-slate-900',
                      !cell.inMonth && 'opacity-40',
                      selected &&
                        'ring-2 ring-inset ring-emerald-500 dark:ring-emerald-400',
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={clsx(
                          'inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold',
                          cell.isToday
                            ? 'bg-emerald-500 text-white'
                            : 'text-slate-700 dark:text-slate-200',
                        )}
                      >
                        {cell.day}
                      </span>
                      {cellHolidays.length > 0 && (
                        <span className="rounded-full bg-pink-500/15 px-1.5 py-0 text-[9px] font-bold text-pink-700 dark:text-pink-300">
                          {cellHolidays.length === 1
                            ? '★'
                            : `★${cellHolidays.length}`}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-1 flex-col gap-0.5 overflow-hidden">
                      {cellHolidays.slice(0, 1).map((h) => (
                        <div
                          key={`h-${h.date}-${h.name}`}
                          className="truncate rounded bg-pink-50 px-1 text-[10px] font-medium text-pink-700 dark:bg-pink-950/30 dark:text-pink-300"
                          title={h.englishName || h.name}
                        >
                          {h.name}
                        </div>
                      ))}
                      {events.slice(0, 2).map((e, i) => (
                        <Link
                          key={`a-${i}`}
                          to={`/automations/flow/${e.automation.id}/edit`}
                          onClick={(ev) => ev.stopPropagation()}
                          className={clsx(
                            'truncate rounded px-1 text-[10px] font-medium hover:underline',
                            e.kind === 'lead'
                              ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/30 dark:text-amber-300'
                              : 'bg-sky-50 text-sky-700 dark:bg-sky-950/30 dark:text-sky-300',
                          )}
                          title={`${e.automation.title} ${e.kind === 'lead' ? `· ${e.lead}d lead-time fire` : ''}`}
                        >
                          {e.kind === 'lead' ? '⏰ ' : '⚡ '}
                          {e.automation.title || '(untitled)'}
                        </Link>
                      ))}
                      {(events.length > 2 || cellHolidays.length > 1) && (
                        <div className="text-[9px] font-semibold text-slate-500">
                          +{events.length + cellHolidays.length - Math.min(2, events.length) - Math.min(1, cellHolidays.length)} more
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Legend */}
          <div className="flex flex-wrap items-center gap-3 border-t border-slate-200/60 px-3 py-2 text-[10px] text-slate-500 dark:border-slate-800/40">
            <span className="inline-flex items-center gap-1">
              <span className="inline-block h-2 w-2 rounded-full bg-pink-500/60" />
              Holiday
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="inline-block h-2 w-2 rounded-full bg-sky-500/60" />
              Automation fires on event
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="inline-block h-2 w-2 rounded-full bg-amber-500/60" />
              Lead-time fire (N days before)
            </span>
          </div>
        </div>

        {/* Day detail */}
        <DayDetail
          date={selectedDate}
          holidays={holidayByMd.get(selectedDate.slice(5)) || []}
          events={automationsByDate.get(selectedDate.slice(5)) || []}
        />
      </div>
    </>
  );
}

// ─── Day detail ─────────────────────────────────────────────────────
function DayDetail({ date, holidays, events }) {
  const navigate = useNavigate();
  // Fetch the dashboard for a single-day window. The analytics service
  // returns a `series` array of per-day buckets — we surface the one
  // matching `date` plus the rollups (revenue, profit, expenses) for
  // the same window. Cached per date so jumping between cells is
  // instant after the first read.
  const dashQuery = useTenantQuery({
    queryKey: ['calendar-day', date],
    queryFn: () =>
      fetchDashboard({ startDate: date, endDate: date }),
  });
  const data = dashQuery.data;
  // Single-day window → series is either [oneDay] or empty (no orders).
  const dayBucket = data?.series?.[0] || null;
  const revenue = dayBucket?.revenue ?? 0;
  const orders = dayBucket?.orders ?? 0;
  const productCost = dayBucket?.productCost ?? 0;
  const deliveryCost = dayBucket?.deliveryCost ?? 0;
  const manualExpense = dayBucket?.manualExpense ?? 0;
  const adSpend = dayBucket?.adSpend ?? 0;
  const expense = dayBucket?.expense ?? productCost + deliveryCost + manualExpense + adSpend;
  const profit = dayBucket?.profit ?? revenue - expense;

  // Friendly label — "Friday, 20 March 2026" rather than the raw ISO.
  const labelDate = new Date(`${date}T00:00:00`);
  const dayLabel = labelDate.toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  return (
    <div className="glass overflow-hidden rounded-2xl shadow-sm">
      <div className="border-b border-slate-200/60 px-4 py-3 dark:border-slate-800/40">
        <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          Day detail
        </div>
        <div className="mt-0.5 text-sm font-bold text-slate-900 dark:text-white">
          {dayLabel}
        </div>
      </div>

      {/* Holidays */}
      {holidays.length > 0 && (
        <div className="border-b border-slate-200/60 px-4 py-3 dark:border-slate-800/40">
          <div className="mb-1 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-pink-600 dark:text-pink-400">
            <Sparkles size={11} />
            Holidays & events
          </div>
          <div className="space-y-1">
            {holidays.map((h) => (
              <div
                key={`${h.date}-${h.name}`}
                className="flex items-center justify-between rounded-md bg-pink-50 px-2 py-1 dark:bg-pink-950/30"
              >
                <span className="text-xs font-medium text-pink-800 dark:text-pink-200">
                  {h.name}
                </span>
                {h.englishName && h.englishName !== h.name && (
                  <span className="text-[10px] text-pink-700/70 dark:text-pink-300/70">
                    {h.englishName}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Automations */}
      <div className="border-b border-slate-200/60 px-4 py-3 dark:border-slate-800/40">
        <div className="mb-1 flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-sky-600 dark:text-sky-400">
            <Zap size={11} />
            Automations firing
          </div>
          <Link
            to={`/automations/flow/new?event=calendar_event&date=${date}${holidays.length > 0 ? `&name=${encodeURIComponent(holidays[0].name)}` : ''}`}
            className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-700/60 dark:bg-emerald-950/30 dark:text-emerald-300"
          >
            <Plus size={9} /> Add
          </Link>
        </div>
        {events.length === 0 ? (
          <div className="text-[11px] italic text-slate-500">
            No automations scheduled for this day.
          </div>
        ) : (
          <div className="space-y-1">
            {events.map((e, i) => (
              <Link
                key={i}
                to={`/automations/flow/${e.automation.id}/edit`}
                className={clsx(
                  'flex items-center justify-between rounded-md px-2 py-1 transition hover:underline',
                  e.kind === 'lead'
                    ? 'bg-amber-50 dark:bg-amber-950/30'
                    : 'bg-sky-50 dark:bg-sky-950/30',
                )}
              >
                <span className="flex items-center gap-1 truncate text-xs font-medium">
                  {e.kind === 'lead' ? (
                    <span className="text-amber-700 dark:text-amber-300">⏰</span>
                  ) : (
                    <span className="text-sky-700 dark:text-sky-300">⚡</span>
                  )}
                  <span className="truncate text-slate-800 dark:text-slate-100">
                    {e.automation.title || '(untitled)'}
                  </span>
                  {e.eventName && (
                    <span className="ml-1 text-[10px] text-slate-500">
                      ({e.eventName})
                    </span>
                  )}
                  {!e.automation.isActive && (
                    <span className="ml-1 rounded bg-slate-200 px-1 text-[9px] font-bold text-slate-500 dark:bg-slate-700">
                      OFF
                    </span>
                  )}
                </span>
                {e.kind === 'lead' && (
                  <span className="shrink-0 text-[10px] text-amber-700/80 dark:text-amber-300/80">
                    {e.lead}d before
                  </span>
                )}
                <ArrowRight size={10} className="shrink-0 text-slate-400" />
              </Link>
            ))}
          </div>
        )}
      </div>

      {/* Day-of-business breakdown */}
      <div className="px-4 py-3">
        <div className="mb-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-slate-500">
          <TrendingUp size={11} />
          Business breakdown
        </div>
        {dashQuery.isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <Stat
              label="Orders"
              icon={ShoppingBag}
              tone="sky"
              value={orders}
              format={(v) => String(v)}
            />
            <Stat
              label="Revenue"
              icon={CircleDollarSign}
              tone="emerald"
              value={revenue}
            />
            <Stat
              label="Expenses"
              icon={Wallet}
              tone="rose"
              value={expense}
            />
            <Stat
              label="Profit"
              icon={profit >= 0 ? TrendingUp : TrendingDown}
              tone={profit >= 0 ? 'emerald' : 'rose'}
              value={profit}
            />
          </div>
        )}
        {dayBucket && (
          <div className="mt-3 space-y-1 rounded-lg border border-slate-200 bg-slate-50/60 p-2 text-[11px] dark:border-slate-700 dark:bg-slate-900/40">
            <Row label="Product cost" value={productCost} />
            <Row label="Delivery cost" value={deliveryCost} />
            <Row label="Manual expenses" value={manualExpense} />
            {adSpend > 0 && <Row label="Facebook ad spend" value={adSpend} />}
          </div>
        )}
        <button
          type="button"
          onClick={() => navigate(`/dashboard?startDate=${date}&endDate=${date}`)}
          className="mt-3 inline-flex w-full items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
        >
          <Eye size={11} />
          Open Dashboard for this day
        </button>
      </div>
    </div>
  );
}

function Stat({ label, icon: Icon, tone, value, format }) {
  const toneClasses = {
    emerald: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
    sky: 'bg-sky-500/10 text-sky-700 dark:text-sky-300',
    rose: 'bg-rose-500/10 text-rose-700 dark:text-rose-300',
  };
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-2 dark:border-slate-700 dark:bg-slate-900">
      <div className="flex items-center gap-1.5">
        <span
          className={clsx(
            'flex h-5 w-5 items-center justify-center rounded',
            toneClasses[tone],
          )}
        >
          <Icon size={10} />
        </span>
        <span className="text-[9px] font-bold uppercase tracking-wide text-slate-500">
          {label}
        </span>
      </div>
      <div className="mt-1 text-sm font-bold tabular-nums text-slate-900 dark:text-white">
        {format ? format(value) : `৳ ${fmtMoney(value)}`}
      </div>
    </div>
  );
}

function Row({ label, value }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-slate-500">{label}</span>
      <span className="tabular-nums text-slate-700 dark:text-slate-200">
        ৳ {fmtMoney(value)}
      </span>
    </div>
  );
}
