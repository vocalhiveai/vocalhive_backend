'use client';

import { Download } from 'lucide-react';

export interface ExportColumn {
  key: string;
  header: string;
}

function escapeCsv(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text = typeof value === 'object' ? JSON.stringify(value) : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Build a CSV string from rows and column definitions. */
export function rowsToCsv(rows: readonly Record<string, unknown>[], columns: readonly ExportColumn[]): string {
  const header = columns.map((column) => escapeCsv(column.header)).join(',');
  const lines = rows.map((row) => columns.map((column) => escapeCsv(row[column.key])).join(','));
  return [header, ...lines].join('\r\n');
}

/** Download the current list rows as a CSV file. */
export function downloadCsv(filename: string, rows: readonly Record<string, unknown>[], columns: readonly ExportColumn[]): void {
  const csv = `\uFEFF${rowsToCsv(rows, columns)}`;
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Let the browser start the download before the object URL is released.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export interface ExportButtonProps {
  filename: string;
  columns: readonly ExportColumn[];
  rows: readonly Record<string, unknown>[];
  label?: string;
  disabled?: boolean;
}

export default function ExportButton({
  filename,
  columns,
  rows,
  label = 'Export CSV',
  disabled = false,
}: ExportButtonProps) {
  return (
    <button
      type="button"
      className="console-btn console-btn-secondary"
      onClick={() => downloadCsv(filename, rows, columns)}
      disabled={disabled || rows.length === 0 || columns.length === 0}
    >
      <Download size={14} aria-hidden="true" /> {label}
    </button>
  );
}
