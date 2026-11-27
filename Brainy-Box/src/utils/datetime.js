// Date / time utilities that follow one rule everywhere in the app:
//   • Backend stores instants in UTC (Mongoose Date fields → ISO 8601 UTC).
//   • Frontend displays in the browser's local timezone.
//   • When sending a date-range filter to the backend, we convert the
//     local calendar day the operator picked into the matching UTC
//     window so MongoDB comparisons line up.
//
// This module is the only place that should do timezone math — every
// component / page should import from here instead of rolling its own
// `new Date(...)` arithmetic, which is where the classic JS time bugs
// (date drifting by one day, month boundaries shifting, etc.) come from.

// ─── Display: render an ISO UTC string in the user's local time ──────────

export function formatLocalDate(iso, opts = {}) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    ...opts,
  });
}

export function formatLocalDateTime(iso, opts = {}) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    ...opts,
  });
}

// ─── Calendar-date helpers (NOT timezone-shifting) ───────────────────────
// "Calendar date" = a YYYY-MM-DD label like the date input element returns.
// These never go through `new Date(...)` for arithmetic — they parse the
// string directly so a date the operator typed never drifts by a day
// because of the browser's timezone offset.

// Pull "YYYY-MM-DD" out of any ISO-ish input. Works for both bare
// "2026-06-07" and full "2026-06-07T05:00:00.000Z" strings.
export function calendarDate(value) {
  if (!value) return '';
  return String(value).slice(0, 10);
}

// Today's calendar date in the user's local timezone (NOT UTC). Use this
// as the default value for `<input type="date">` so the picker opens on
// what the operator considers "today" — not a UTC-shifted version of it.
export function todayLocal() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// Parse "YYYY-MM-DD" into a `{ year, month, day }` triple. month is
// 1-based so it matches what the operator sees.
export function splitCalendarDate(value) {
  const s = calendarDate(value);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!match) return null;
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
}

// Build a human label for a calendar date without going through the
// timezone-shifty `new Date(iso)` path. e.g. "June 7, 2026".
export function formatCalendarDate(value, opts = {}) {
  const parts = splitCalendarDate(value);
  if (!parts) return '';
  // Construct the Date using individual components so it lands at LOCAL
  // midnight on the intended day — no UTC drift.
  const d = new Date(parts.year, parts.month - 1, parts.day);
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    ...opts,
  });
}

// ─── dd/mm/yyyy display (Bangladesh date convention) ──────────────────────
// The app displays every date to the operator/customer as dd/mm/yyyy,
// regardless of the browser's own locale. These are DISPLAY-ONLY — they
// never touch how dates are stored or sent to the backend, so the
// birthday automation's day/month matching (which reads the stored
// values directly) is unaffected.

function pad2(n) {
  return String(n).padStart(2, '0');
}

// Format an ISO/UTC instant as "dd/mm/yyyy" in the browser's local time.
export function formatDMY(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`;
}

// Format an ISO/UTC instant as "dd/mm/yyyy, h:mm AM/PM" in local time —
// used for the order list "Date" column (full date + time + year).
export function formatDMYTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const time = d.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
  return `${formatDMY(iso)}, ${time}`;
}

// Format a "YYYY-MM-DD" calendar-date string (what <input type="date">
// stores/returns) as "dd/mm/yyyy" — WITHOUT going through `new Date(iso)`,
// so there's no timezone drift. Use this next to any native date input
// so the operator always sees an unambiguous dd/mm/yyyy readout beside
// the browser-locale-formatted native control.
export function calendarDateToDMY(value) {
  const parts = splitCalendarDate(value);
  if (!parts) return '';
  return `${pad2(parts.day)}/${pad2(parts.month)}/${parts.year}`;
}

// ─── Range conversion: send local calendar days as UTC instants ──────────
// When the operator picks "2026-06-01 → 2026-06-07" in their date filter,
// they mean "everything that happened between midnight local on Jun 1
// and end-of-day local on Jun 7". These helpers convert those local
// civil dates into the UTC ISO strings that the backend's Mongo Date
// comparisons expect.

export function localDayStartUtc(calendarStr) {
  const parts = splitCalendarDate(calendarStr);
  if (!parts) return null;
  // new Date(y, m, d) constructs in local time; .toISOString() emits UTC.
  return new Date(parts.year, parts.month - 1, parts.day, 0, 0, 0, 0).toISOString();
}

export function localDayEndUtc(calendarStr) {
  const parts = splitCalendarDate(calendarStr);
  if (!parts) return null;
  return new Date(
    parts.year,
    parts.month - 1,
    parts.day,
    23,
    59,
    59,
    999,
  ).toISOString();
}
