'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ChevronsUpDown, RefreshCw } from 'lucide-react';

export type SortDirection = 'asc' | 'desc';

export interface DataTableSort {
  key: string;
  direction: SortDirection;
}

export interface DataTableColumn<T> {
  key: string;
  header: string;
  render?: (row: T, index: number) => ReactNode;
  sortable?: boolean;
  align?: 'left' | 'center' | 'right';
  width?: string;
}

export interface DataTableProps<T> {
  columns: readonly DataTableColumn<T>[];
  rows: readonly T[];
  rowKey: (row: T, index: number) => string;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
  caption?: string;
  selectable?: boolean;
  bulkActions?: (selectedKeys: readonly string[]) => ReactNode;
  initialSort?: DataTableSort | null;
  onSortChange?: (sort: DataTableSort | null) => void;
  density?: 'comfortable' | 'compact';
  skeletonRows?: number;
}

function cellValue<T>(row: T, key: string): unknown {
  return (row as Record<string, unknown>)[key];
}

export default function DataTable<T>({
  columns,
  rows,
  rowKey,
  loading = false,
  error = null,
  onRetry,
  emptyTitle = 'No records yet',
  emptyDescription = 'Records will appear here when they match the current filters.',
  emptyAction,
  caption,
  selectable = false,
  bulkActions,
  initialSort = null,
  onSortChange,
  density = 'comfortable',
  skeletonRows = 6,
}: DataTableProps<T>) {
  const [sort, setSort] = useState<DataTableSort | null>(initialSort);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const sortedRows = useMemo(() => {
    if (!sort) return rows;
    const direction = sort.direction === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => {
      const left = cellValue(a, sort.key);
      const right = cellValue(b, sort.key);
      if (left === right) return 0;
      // Empty values always sort last.
      if (left === null || left === undefined) return 1;
      if (right === null || right === undefined) return -1;
      if (typeof left === 'number' && typeof right === 'number') return (left - right) * direction;
      return String(left).localeCompare(String(right), undefined, { numeric: true, sensitivity: 'base' }) * direction;
    });
  }, [rows, sort]);

  function changeSort(column: DataTableColumn<T>) {
    if (!column.sortable) return;
    const next: DataTableSort =
      sort?.key === column.key
        ? { key: column.key, direction: sort.direction === 'asc' ? 'desc' : 'asc' }
        : { key: column.key, direction: 'asc' };
    setSort(next);
    onSortChange?.(next);
  }

  const visibleKeys = useMemo(
    () => sortedRows.map((row, index) => rowKey(row, index)),
    [sortedRows, rowKey],
  );
  const selectedVisible = visibleKeys.filter((key) => selected.has(key));
  const allSelected = visibleKeys.length > 0 && selectedVisible.length === visibleKeys.length;

  function toggleAll() {
    setSelected((previous) => {
      const next = new Set(previous);
      if (allSelected) visibleKeys.forEach((key) => next.delete(key));
      else visibleKeys.forEach((key) => next.add(key));
      return next;
    });
  }

  function toggleRow(key: string) {
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  const columnCount = columns.length + (selectable ? 1 : 0);

  if (error) {
    return (
      <div className="data-table-state data-table-error" role="alert">
        <img src="/assets/illustrations/error-state.svg" alt="" className="data-table-state-art" />
        <div>
          <strong>Could not load this list</strong>
          <p>{error}</p>
          {onRetry && (
            <button type="button" className="console-btn console-btn-secondary" onClick={onRetry}>
              <RefreshCw size={14} aria-hidden="true" /> Try again
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="data-table-wrap">
      {selectable && selectedVisible.length > 0 && (
        <div className="data-table-bulk" role="region" aria-label="Bulk actions">
          <span>
            {selectedVisible.length} {selectedVisible.length === 1 ? 'row' : 'rows'} selected
          </span>
          <div className="data-table-bulk-actions">
            {bulkActions?.(selectedVisible)}
            <button type="button" className="console-btn console-btn-secondary" onClick={() => setSelected(new Set())}>
              Clear
            </button>
          </div>
        </div>
      )}
      <div className="data-table-scroll">
        <table className={`data-table is-${density}`} aria-busy={loading || undefined}>
          {caption && <caption className="sr-only">{caption}</caption>}
          <thead>
            <tr>
              {selectable && (
                <th scope="col" className="data-table-check">
                  <input
                    ref={(input) => {
                      if (input) input.indeterminate = selectedVisible.length > 0 && !allSelected;
                    }}
                    type="checkbox"
                    checked={allSelected}
                    onChange={toggleAll}
                    aria-label="Select all visible rows"
                    disabled={loading || visibleKeys.length === 0}
                  />
                </th>
              )}
              {columns.map((column) => {
                const active = sort?.key === column.key;
                return (
                  <th
                    key={column.key}
                    scope="col"
                    style={column.width ? { width: column.width } : undefined}
                    className={`data-table-align-${column.align ?? 'left'}`}
                    aria-sort={active ? (sort.direction === 'asc' ? 'ascending' : 'descending') : undefined}
                  >
                    {column.sortable ? (
                      <button
                        type="button"
                        className="data-table-sort"
                        onClick={() => changeSort(column)}
                      >
                        {column.header}
                        {active ? (
                          sort.direction === 'asc' ? (
                            <ArrowUp size={13} aria-hidden="true" />
                          ) : (
                            <ArrowDown size={13} aria-hidden="true" />
                          )
                        ) : (
                          <ChevronsUpDown size={13} aria-hidden="true" />
                        )}
                      </button>
                    ) : (
                      column.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              Array.from({ length: skeletonRows }).map((_, rowIndex) => (
                <tr key={`skeleton-${rowIndex}`} className="data-table-skeleton-row">
                  {Array.from({ length: columnCount }).map((__, cellIndex) => (
                    <td key={cellIndex}>
                      <span className="data-table-skeleton" aria-hidden="true" />
                    </td>
                  ))}
                </tr>
              ))
            ) : sortedRows.length === 0 ? (
              <tr>
                <td colSpan={columnCount} className="data-table-empty-cell">
                  <div className="data-table-empty">
                    <img src="/assets/illustrations/empty-state.svg" alt="" className="data-table-state-art" />
                    <strong>{emptyTitle}</strong>
                    <p>{emptyDescription}</p>
                    {emptyAction}
                  </div>
                </td>
              </tr>
            ) : (
              sortedRows.map((row, index) => {
                const key = rowKey(row, index);
                const checked = selected.has(key);
                return (
                  <tr key={key} className={checked ? 'is-selected' : undefined}>
                    {selectable && (
                      <td className="data-table-check">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleRow(key)}
                          aria-label={`Select row ${key}`}
                        />
                      </td>
                    )}
                    {columns.map((column) => (
                      <td key={column.key} className={`data-table-align-${column.align ?? 'left'}`}>
                        {column.render ? column.render(row, index) : String(cellValue(row, column.key) ?? '—')}
                      </td>
                    ))}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
