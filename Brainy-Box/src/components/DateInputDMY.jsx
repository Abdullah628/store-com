import { calendarDateToDMY } from '../utils/datetime';

/**
 * Native `<input type="date">` (keeps the browser's own calendar picker)
 * paired with a small dd/mm/yyyy readout underneath. The native control
 * itself renders in whatever format the visitor's browser/OS locale
 * dictates (mm/dd/yyyy on a US-locale Chrome, for example) — there's no
 * CSS/JS way to override that. The readout guarantees the operator/
 * customer always sees the unambiguous Bangladesh dd/mm/yyyy format
 * regardless of what the native control displays.
 *
 * Value stays "YYYY-MM-DD" (what <input type="date"> requires) — purely
 * a display addition, no storage/format change.
 */
export default function DateInputDMY({
  value,
  onChange,
  className = '',
  inputClassName = '',
  ...rest
}) {
  return (
    <div className={className}>
      <input
        type="date"
        value={value || ''}
        onChange={onChange}
        className={
          inputClassName ||
          'h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-400/30 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100'
        }
        {...rest}
      />
      {value ? (
        <span className="mt-1 block text-[11px] text-slate-500 dark:text-slate-400">
          {calendarDateToDMY(value)}
        </span>
      ) : null}
    </div>
  );
}
