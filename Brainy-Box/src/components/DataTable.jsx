import { useEffect, useMemo, useState } from 'react';
import { ChevronUp, ChevronDown, ChevronsUpDown } from 'lucide-react';
import clsx from 'clsx';
import Skeleton from './Skeleton.jsx';
import Pagination, { paginate, DEFAULT_PAGE_SIZE } from './Pagination.jsx';

/**
 * Reusable data table with built-in column sorting + pagination. Every
 * list page in the app (Products, Purchases, Customers, Email log,
 * etc.) should funnel through this so styling + behaviour stays
 * consistent.
 *
 * `columns` shape (each entry):
 *   {
 *     key: string,             // unique id used for sort state
 *     label: string | JSX,     // header text
 *     align?: 'left'|'right'|'center',
 *     sortable?: boolean,      // shows a click-to-sort chevron in header
 *     accessor?: (row) => any, // value used for sorting (typically number for price/qty,
 *                              //   string for names). Falsy values sort last.
 *     render: (row, idx) => JSX, // cell body
 *     stopRowClick?: boolean,  // prevent onRowClick when clicking inside this cell
 *                              //   (set on Actions columns with buttons)
 *     headerClassName?: string,
 *     cellClassName?: string,
 *     width?: string | number,
 *   }
 *
 * `rows` is the pre-filtered list — DataTable handles sort + pagination
 * from there. `initialSort` (optional) seeds the sort state, e.g.
 * `{ key: 'createdAt', direction: 'desc' }`.
 */
export default function DataTable({
  columns,
  rows,
  rowKey = (r) => r.id,
  onRowClick,
  getRowClassName,
  emptyState,
  loading,
  minWidth = '900px',
  initialSort,
  toolbar,
  paginate: paginateRows = true,
  pageSize = DEFAULT_PAGE_SIZE,
  rowLabel = 'rows',
  className,
  // Fixed row height in pixels. All rows render at exactly this height
  // regardless of content length so the table doesn't visually jump when
  // long-named items mix with short ones. Cells get overflow:hidden so
  // anything taller than this is clipped — combine with column-level
  // truncate styling on the content for the cleanest result.
  rowHeight = 64,
}) {
  const [sort, setSort] = useState(initialSort || null);
  const [page, setPage] = useState(1);

  const sortedRows = useMemo(() => {
    if (!sort?.key) return rows;
    const col = columns.find((c) => c.key === sort.key);
    if (!col?.accessor) return rows;
    const dir = sort.direction === 'desc' ? -1 : 1;
    return [...rows].sort((a, b) => {
      const va = col.accessor(a);
      const vb = col.accessor(b);
      // null/undefined sort last regardless of direction so empty cells
      // don't crowd the visual top.
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      if (typeof va === 'number' && typeof vb === 'number') {
        return (va - vb) * dir;
      }
      return String(va).localeCompare(String(vb)) * dir;
    });
  }, [rows, columns, sort]);

  const { pageRows, totalPages } = useMemo(() => {
    if (!paginateRows) return { pageRows: sortedRows, totalPages: 1 };
    return paginate(sortedRows, page, pageSize);
  }, [sortedRows, page, pageSize, paginateRows]);

  // Reset to page 1 when row count or sort changes — avoids landing on a
  // page that no longer exists after the filter narrowed the list.
  useEffect(() => {
    setPage(1);
  }, [rows.length, sort?.key, sort?.direction]);

  const toggleSort = (key) => {
    setSort((s) => {
      if (!s || s.key !== key) return { key, direction: 'asc' };
      if (s.direction === 'asc') return { key, direction: 'desc' };
      // Third click clears so users can return to natural order.
      return null;
    });
  };

  if (loading) {
    return (
      <div className="space-y-2">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} height="h-14" />
        ))}
      </div>
    );
  }

  if (rows.length === 0) {
    if (!emptyState) return null;
    // Allow either a fully-custom JSX node or a { icon, title, message } object.
    if (emptyState.icon || emptyState.title || emptyState.message) {
      const { icon: Icon, title, message } = emptyState;
      return (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white/40 p-10 text-center dark:border-slate-700 dark:bg-slate-900/30">
          {Icon && <Icon size={32} className="mx-auto mb-2 text-slate-400" />}
          {title && (
            <div className="text-sm font-medium text-slate-700 dark:text-slate-300">
              {title}
            </div>
          )}
          {message && <p className="mt-1 text-xs text-slate-500">{message}</p>}
        </div>
      );
    }
    return emptyState;
  }

  return (
    <div className={clsx('glass overflow-hidden rounded-2xl shadow-sm', className)}>
      {toolbar}
      <div className="overflow-x-auto">
        <table className="w-full text-sm" style={{ minWidth }}>
          <thead className="border-b border-slate-200/70 text-left text-[11px] uppercase tracking-wider text-slate-500 dark:border-slate-800/70 dark:text-slate-400">
            <tr>
              {columns.map((col) => {
                const isSorted = sort?.key === col.key;
                const alignClass =
                  col.align === 'right'
                    ? 'text-right'
                    : col.align === 'center'
                      ? 'text-center'
                      : 'text-left';
                return (
                  <th
                    key={col.key}
                    className={clsx(
                      'px-4 py-3',
                      alignClass,
                      col.headerClassName,
                    )}
                    style={col.width ? { width: col.width } : undefined}
                  >
                    {col.sortable ? (
                      <button
                        type="button"
                        onClick={() => toggleSort(col.key)}
                        className={clsx(
                          'inline-flex items-center gap-1 select-none transition hover:text-slate-900 dark:hover:text-slate-200',
                          col.align === 'right' && 'flex-row-reverse',
                          isSorted && 'text-slate-900 dark:text-slate-200',
                        )}
                        title={
                          isSorted
                            ? `Sorted ${sort.direction === 'asc' ? 'ascending' : 'descending'} — click to ${sort.direction === 'asc' ? 'reverse' : 'clear'}`
                            : 'Click to sort'
                        }
                      >
                        <span>{col.label}</span>
                        {isSorted ? (
                          sort.direction === 'asc' ? (
                            <ChevronUp size={11} />
                          ) : (
                            <ChevronDown size={11} />
                          )
                        ) : (
                          <ChevronsUpDown size={10} className="opacity-40" />
                        )}
                      </button>
                    ) : (
                      col.label
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {pageRows.map((row, i) => (
              <tr
                key={rowKey(row)}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                style={{ height: `${rowHeight}px` }}
                className={clsx(
                  'border-b border-slate-100/60 transition last:border-0 dark:border-slate-800/40',
                  onRowClick &&
                    'cursor-pointer hover:bg-slate-50/40 dark:hover:bg-slate-800/30',
                  getRowClassName?.(row),
                )}
              >
                {columns.map((col) => {
                  const alignClass =
                    col.align === 'right'
                      ? 'text-right'
                      : col.align === 'center'
                        ? 'text-center'
                        : '';
                  return (
                    <td
                      key={col.key}
                      onClick={
                        col.stopRowClick
                          ? (e) => e.stopPropagation()
                          : undefined
                      }
                      // Hard height + overflow:hidden on the cell wrapper
                      // is what makes long content actually clip instead
                      // of stretching the row taller than the next one.
                      style={{ height: `${rowHeight}px` }}
                      className={clsx(
                        'overflow-hidden px-4 py-3 align-middle',
                        alignClass,
                        col.cellClassName,
                      )}
                    >
                      {col.render(row, i)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {paginateRows && totalPages > 1 && (
        <Pagination
          page={Math.min(page, totalPages)}
          totalPages={totalPages}
          totalCount={sortedRows.length}
          label={rowLabel}
          onChange={setPage}
          className="px-4 pb-3"
        />
      )}
    </div>
  );
}
