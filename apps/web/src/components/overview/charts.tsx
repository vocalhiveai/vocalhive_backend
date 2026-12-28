'use client';

import type { ReactNode } from 'react';

export function Sparkline({
  values,
  color = 'var(--module-overview)',
  label,
}: {
  values: readonly number[];
  color?: string;
  label: string;
}) {
  const width = 140;
  const height = 40;
  const points = values.length > 0 ? values : [0];
  const max = Math.max(...points);
  const min = Math.min(...points);
  const span = max - min || 1;
  const step = points.length > 1 ? width / (points.length - 1) : width;
  const coords = points.map((value, index) => {
    const x = points.length > 1 ? index * step : width / 2;
    const y = height - 4 - ((value - min) / span) * (height - 8);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const line = coords.join(' ');
  const area = `0,${height} ${line} ${(points.length > 1 ? width : width / 2).toFixed(1)},${height}`;
  return (
    <svg
      className="ov-sparkline"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={label}
      style={{ color }}
      preserveAspectRatio="none"
    >
      <polygon points={area} fill="currentColor" opacity="0.13" />
      <polyline points={line} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export interface ChartSeries {
  name: string;
  color: string;
  values: readonly (number | null)[];
  dashed?: boolean;
}

function niceMax(value: number): number {
  if (value <= 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const normalized = value / magnitude;
  const step = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return step * magnitude;
}

/** Responsive SVG line or area chart with an optional filled first series. */
export function LineChart({
  labels,
  series,
  height = 220,
  area = false,
  valueFormatter = (value: number) => String(value),
  axisFormatter,
  ariaLabel,
}: {
  labels: readonly string[];
  series: readonly ChartSeries[];
  height?: number;
  area?: boolean;
  valueFormatter?: (value: number) => string;
  axisFormatter?: (value: number) => string;
  ariaLabel: string;
}) {
  const width = 760;
  const margin = { top: 16, right: 16, bottom: 30, left: 58 };
  const plotWidth = width - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;
  const allValues = series.flatMap((item) => item.values.filter((value): value is number => value !== null));
  if (labels.length === 0 || allValues.length === 0 || series.every((item) => item.values.every((value) => value === null))) {
    return <div className="ov-chart-empty">No data for this period yet.</div>;
  }
  const rawMax = Math.max(...allValues, 0);
  const allZero = rawMax === 0;
  const max = niceMax(allZero ? 1 : rawMax);
  const stepX = labels.length > 1 ? plotWidth / (labels.length - 1) : 0;
  const xOf = (index: number) => (labels.length > 1 ? margin.left + index * stepX : margin.left + plotWidth / 2);
  const yOf = (value: number) => margin.top + plotHeight - (Math.max(0, value) / max) * plotHeight;
  const ticks = allZero ? [0] : [0, 0.25, 0.5, 0.75, 1].map((ratio) => ratio * max);
  const formatAxis = axisFormatter ?? valueFormatter;
  const labelIndexes = labels.length <= 1 ? [0] : [...new Set([0, Math.floor((labels.length - 1) / 2), labels.length - 1])];
  const summary = series
    .map((item) => {
      const nums = item.values.filter((value): value is number => value !== null);
      if (nums.length === 0) return `${item.name}: no data`;
      return `${item.name}: latest ${valueFormatter(nums[nums.length - 1] ?? 0)}`;
    })
    .join(', ');

  return (
    <svg className="ov-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${ariaLabel}. ${summary}`}>
      {ticks.map((tick) => (
        <g key={tick}>
          <line x1={margin.left} x2={width - margin.right} y1={yOf(tick)} y2={yOf(tick)} className="ov-chart-grid" />
          <text x={margin.left - 8} y={yOf(tick) + 4} textAnchor="end" className="ov-chart-axis-label">
            {formatAxis(tick)}
          </text>
        </g>
      ))}
      {labelIndexes.map((index) => (
        <text key={index} x={xOf(index)} y={height - 8} textAnchor={index === 0 ? 'start' : index === labels.length - 1 ? 'end' : 'middle'} className="ov-chart-axis-label">
          {labels[index]}
        </text>
      ))}
      {series.map((item) => {
        const segments: string[] = [];
        let drawing = false;
        for (let index = 0; index < item.values.length; index += 1) {
          const value = item.values[index];
          if (value === null || value === undefined) {
            drawing = false;
            continue;
          }
          segments.push(`${drawing ? 'L' : 'M'}${xOf(index).toFixed(1)},${yOf(value).toFixed(1)}`);
          drawing = true;
        }
        if (segments.length === 0) return null;
        const path = segments.join(' ');
        const filled = area && item.values.some((value) => value !== null);
        const firstIndex = item.values.findIndex((value) => value !== null);
        const lastIndex = item.values.length - 1 - [...item.values].reverse().findIndex((value) => value !== null);
        const areaPath =
          filled && firstIndex >= 0 && lastIndex >= firstIndex
            ? `${path} L${xOf(lastIndex).toFixed(1)},${(margin.top + plotHeight).toFixed(1)} L${xOf(firstIndex).toFixed(1)},${(margin.top + plotHeight).toFixed(1)} Z`
            : '';
        return (
          <g key={item.name}>
            {filled && <path d={areaPath} fill={item.color} opacity="0.14" />}
            <path
              d={path}
              fill="none"
              stroke={item.color}
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray={item.dashed ? '5 5' : undefined}
            />
            {item.values.length <= 45 &&
              item.values.map((value, index) =>
                value === null || value === undefined ? null : (
                  <circle key={index} cx={xOf(index)} cy={yOf(value)} r="2.4" fill={item.color}>
                    <title>{`${labels[index] ?? ''} · ${item.name}: ${valueFormatter(value)}`}</title>
                  </circle>
                ),
              )}
          </g>
        );
      })}
    </svg>
  );
}

export function ChartLegend({ items }: { items: Array<{ name: string; color: string; dashed?: boolean }> }) {
  return (
    <div className="ov-legend">
      {items.map((item) => (
        <span key={item.name} className="ov-legend-item">
          <span
            className={`ov-legend-swatch ${item.dashed ? 'is-dashed' : ''}`}
            style={{ background: item.dashed ? 'transparent' : item.color, borderColor: item.color }}
            aria-hidden="true"
          />
          {item.name}
        </span>
      ))}
    </div>
  );
}

export function BarList({
  items,
  emptyText = 'No data yet.',
  formatValue = (value: number) => String(value),
}: {
  items: Array<{ label: string; value: number; meta?: string }>;
  emptyText?: string;
  formatValue?: (value: number) => string;
}) {
  if (items.length === 0) return <div className="ov-chart-empty">{emptyText}</div>;
  const max = Math.max(...items.map((item) => item.value), 1);
  return (
    <ul className="ov-barlist">
      {items.map((item) => (
        <li key={item.label} className="ov-barlist-row">
          <div className="ov-barlist-head">
            <span className="ov-barlist-label">{item.label}</span>
            <span className="ov-barlist-value">
              {formatValue(item.value)}
              {item.meta ? <small>{item.meta}</small> : null}
            </span>
          </div>
          <div className="ov-barlist-track" aria-hidden="true">
            <span className="ov-barlist-fill" style={{ width: item.value <= 0 ? '0%' : `${Math.max(2, (item.value / max) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function RetentionHeatmap({
  rows,
  columns,
}: {
  rows: Array<{ label: string; size: number; values: Array<number | null> }>;
  columns: string[];
}) {
  if (rows.length === 0) return <div className="ov-chart-empty">No cohorts yet.</div>;
  return (
    <div className="ov-heatmap-scroll">
      <table className="ov-heatmap">
        <thead>
          <tr>
            <th scope="col">Cohort</th>
            <th scope="col">Users</th>
            {columns.map((column) => (
              <th key={column} scope="col">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label}>
              <th scope="row">{row.label}</th>
              <td>{row.size}</td>
              {row.values.map((value, index) => {
                const intensity = value === null ? 0 : Math.max(0.08, Math.min(0.85, value / 100));
                return (
                  <td
                    key={`${row.label}-${columns[index] ?? index}`}
                    className="ov-heatmap-cell"
                    style={{ background: value === null ? undefined : `rgba(47, 91, 224, ${intensity.toFixed(2)})`, color: value !== null && intensity > 0.55 ? '#ffffff' : undefined }}
                  >
                    {value === null ? '—' : `${Math.round(value)}%`}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ChartCard({
  title,
  subtitle,
  actions,
  children,
  className = '',
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`ov-card ${className}`}>
      <header className="ov-card-head">
        <div>
          <h2>{title}</h2>
          {subtitle ? <p>{subtitle}</p> : null}
        </div>
        {actions ? <div className="ov-card-actions">{actions}</div> : null}
      </header>
      {children}
    </section>
  );
}
