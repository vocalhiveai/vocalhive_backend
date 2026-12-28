'use client';

import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { io } from 'socket.io-client';
import { Pause, Play, Radio, RefreshCw, Users, X, Zap } from 'lucide-react';
import { apiList, describeApiError } from '@/lib/api-client';
import { ACTIVITY_SEVERITIES, ACTIVITY_TYPES, type ActivityItem } from '@/lib/contracts';
import { DataTable, FilterBar, Pagination, type DataTableColumn } from '@/components/data';
import { ChartCard } from './charts';
import { OverviewError, OverviewLoading, PageHead, SEVERITY_TONE, StatusBadge } from './OverviewState';
import { activityTypeLabel, formatDateTime } from './format';

interface AppliedFilters {
  type: string;
  severity: string;
  search: string;
}

function socketOrigin(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL?.trim();
  if (configured && /^https?:\/\//i.test(configured)) {
    try {
      return new URL(configured).origin;
    } catch {
      // Fall through to the local defaults.
    }
  }
  if (typeof window !== 'undefined' && window.location.port === '3000') {
    return `${window.location.protocol}//${window.location.hostname}:4000`;
  }
  return typeof window !== 'undefined' ? window.location.origin : '';
}

function isActivityItem(value: unknown): value is ActivityItem {
  if (typeof value !== 'object' || value === null) return false;
  const item = value as Record<string, unknown>;
  return typeof item.id === 'string' && typeof item.type === 'string' && typeof item.title === 'string' && typeof item.createdAt === 'string';
}

function matchesFilters(item: ActivityItem, filters: AppliedFilters): boolean {
  if (filters.type && item.type !== filters.type) return false;
  if (filters.severity && item.severity !== filters.severity) return false;
  if (filters.search) {
    const needle = filters.search.toLowerCase();
    const haystack = `${item.title} ${item.description ?? ''}`.toLowerCase();
    if (!haystack.includes(needle)) return false;
  }
  return true;
}

export default function RealTimeActivity() {
  const queryClient = useQueryClient();
  const [paused, setPaused] = useState(false);
  const [connection, setConnection] = useState<'connecting' | 'online' | 'offline'>('connecting');
  const [liveItems, setLiveItems] = useState<ActivityItem[]>([]);
  const [selected, setSelected] = useState<ActivityItem | null>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const [draftType, setDraftType] = useState('');
  const [draftSeverity, setDraftSeverity] = useState('');
  const [draftSearch, setDraftSearch] = useState('');
  const [applied, setApplied] = useState<AppliedFilters>({ type: '', severity: '', search: '' });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const history = useQuery({
    queryKey: ['overview', 'activity', page, pageSize, applied],
    queryFn: () =>
      apiList<ActivityItem>('/overview/activity', {
        page,
        pageSize,
        filters: {
          type: applied.type || undefined,
          severity: applied.severity || undefined,
          search: applied.search || undefined,
        },
      }),
    placeholderData: (previous) => previous,
  });

  useEffect(() => {
    if (paused) {
      setConnection('offline');
      return undefined;
    }
    setConnection('connecting');
    const socket = io(`${socketOrigin()}/admin`, {
      withCredentials: true,
      auth: { rooms: ['overview:events'] },
      reconnectionDelay: 2000,
      reconnectionDelayMax: 10_000,
    });
    socket.on('connect', () => setConnection('online'));
    socket.on('disconnect', () => setConnection('offline'));
    socket.on('connect_error', () => setConnection('offline'));
    socket.on('overview.event', (payload: unknown) => {
      if (!isActivityItem(payload)) return;
      setLiveItems((previous) => [payload, ...previous.filter((item) => item.id !== payload.id)].slice(0, 60));
      void queryClient.invalidateQueries({ queryKey: ['overview', 'activity'] });
    });
    return () => {
      socket.disconnect();
    };
  }, [paused, queryClient]);

  useEffect(() => {
    if (!selected) return undefined;
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setSelected(null);
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = drawerRef.current?.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
      if (!focusable || focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      trigger?.focus();
    };
  }, [selected]);

  const visibleLive = useMemo(() => liveItems.filter((item) => matchesFilters(item, applied)), [liveItems, applied]);

  function applyFilters() {
    setApplied({ type: draftType, severity: draftSeverity, search: draftSearch.trim() });
    setPage(1);
  }

  function resetFilters() {
    setDraftType('');
    setDraftSeverity('');
    setDraftSearch('');
    setApplied({ type: '', severity: '', search: '' });
    setPage(1);
  }

  const meta = history.data?.meta;
  const onlineUsers = Number(meta?.onlineUsers ?? 0);
  const eventsPerMinute = Number(meta?.eventsPerMinute ?? 0);

  const historyColumns: DataTableColumn<ActivityItem>[] = [
    {
      key: 'createdAt',
      header: 'Time',
      width: '170px',
      render: (row) => <span className="ov-mono">{formatDateTime(row.createdAt)}</span>,
    },
    { key: 'type', header: 'Type', width: '150px', render: (row) => activityTypeLabel(row.type) },
    {
      key: 'title',
      header: 'Event',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.title}</strong>
          {row.description ? <small>{row.description}</small> : null}
        </span>
      ),
    },
    {
      key: 'severity',
      header: 'Severity',
      width: '110px',
      render: (row) => <StatusBadge tone={SEVERITY_TONE[row.severity] ?? 'neutral'}>{row.severity}</StatusBadge>,
    },
    {
      key: 'actions',
      header: '',
      width: '110px',
      align: 'right',
      render: (row) => (
        <button type="button" className="ov-link-btn" onClick={() => setSelected(row)}>
          Details
        </button>
      ),
    },
  ];

  return (
    <div className="console-page" style={{ '--module-accent': '#2f5be0' } as CSSProperties}>
      <PageHead
        title="Real-Time Activity"
        subtitle="Watch signups, sign-ins, generations, gifts, payments, withdrawals and contest entries as they happen."
        actions={
          <>
            <button
              type="button"
              className="console-btn console-btn-secondary"
              onClick={() => void history.refetch()}
              disabled={history.isFetching}
            >
              <RefreshCw size={14} aria-hidden="true" /> {history.isFetching ? 'Refreshing…' : 'Refresh'}
            </button>
            <button
              type="button"
              className={`console-btn ${paused ? 'console-btn-primary' : 'console-btn-secondary'}`}
              onClick={() => setPaused((value) => !value)}
              aria-pressed={paused}
            >
              {paused ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}
              {paused ? 'Resume stream' : 'Pause stream'}
            </button>
          </>
        }
      />

      <section className="ov-stat-row" aria-label="Live counters">
        <div className="ov-stat-tile">
          <span className="ov-stat-icon" aria-hidden="true">
            <Users size={16} />
          </span>
          <div>
            <span>Online users</span>
            <strong>{onlineUsers.toLocaleString('en-NG')}</strong>
          </div>
          <small>Active in the last 15 minutes</small>
        </div>
        <div className="ov-stat-tile">
          <span className="ov-stat-icon" aria-hidden="true">
            <Zap size={16} />
          </span>
          <div>
            <span>Events per minute</span>
            <strong>{eventsPerMinute.toLocaleString('en-NG')}</strong>
          </div>
          <small>Recorded in the last 60 seconds</small>
        </div>
        <div className="ov-stat-tile">
          <span className="ov-stat-icon" aria-hidden="true">
            <Radio size={16} />
          </span>
          <div>
            <span>Stream status</span>
            <strong>
              {paused ? 'Paused' : connection === 'online' ? 'Live' : connection === 'connecting' ? 'Connecting…' : 'Offline'}
            </strong>
          </div>
          <small>{paused ? 'Resume to receive new events' : 'Socket.IO room overview:events'}</small>
        </div>
      </section>

      <ChartCard
        title="Live event stream"
        subtitle="New events arrive over Socket.IO. Use the filters to narrow both the live stream and the history."
        actions={
          <StatusBadge tone={paused ? 'warning' : connection === 'online' ? 'success' : connection === 'connecting' ? 'info' : 'danger'}>
            {paused ? 'Paused' : connection === 'online' ? 'Live' : connection === 'connecting' ? 'Connecting' : 'Offline'}
          </StatusBadge>
        }
      >
        {paused ? (
          <div className="ov-live-empty">Stream paused. Select “Resume stream” to receive new events.</div>
        ) : visibleLive.length === 0 ? (
          <div className="ov-live-empty">
            {connection === 'online'
              ? 'Listening for new events. Events appear here the moment they are recorded.'
              : 'Connecting to the live stream. New events will appear here.'}
          </div>
        ) : (
          <ul className="ov-live-list">
            {visibleLive.map((item) => (
              <li key={item.id}>
                <button type="button" className="ov-live-row" onClick={() => setSelected(item)}>
                  <span className="ov-mono">{formatDateTime(item.createdAt)}</span>
                  <StatusBadge tone={SEVERITY_TONE[item.severity] ?? 'neutral'}>{item.severity}</StatusBadge>
                  <span className="ov-live-title">
                    <strong>{item.title}</strong>
                    {item.description ? <small>{item.description}</small> : null}
                  </span>
                  <span className="ov-live-type">{activityTypeLabel(item.type)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </ChartCard>

      <ChartCard title="Event history" subtitle="Filter the stored activity feed, inspect an event or page through older records.">
        <FilterBar onSubmit={applyFilters} onReset={resetFilters} label="Activity filters">
          <label>
            Event type
            <select value={draftType} onChange={(event) => setDraftType(event.target.value)}>
              <option value="">All types</option>
              {ACTIVITY_TYPES.map((type) => (
                <option key={type} value={type}>
                  {activityTypeLabel(type)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Severity
            <select value={draftSeverity} onChange={(event) => setDraftSeverity(event.target.value)}>
              <option value="">All severities</option>
              {ACTIVITY_SEVERITIES.map((severity) => (
                <option key={severity} value={severity}>
                  {severity}
                </option>
              ))}
            </select>
          </label>
          <label>
            Search
            <input
              type="search"
              value={draftSearch}
              onChange={(event) => setDraftSearch(event.target.value)}
              placeholder="Title or description"
              maxLength={120}
            />
          </label>
        </FilterBar>

        <div className="ov-table-gap">
          {history.isLoading && !history.data ? (
            <OverviewLoading label="Loading activity history…" />
          ) : history.isError && !history.data ? (
            <OverviewError message={describeApiError(history.error)} onRetry={() => void history.refetch()} />
          ) : (
            <>
              <DataTable
                columns={historyColumns}
                rows={history.data?.items ?? []}
                rowKey={(row) => row.id}
                loading={history.isFetching && !history.data}
                density="compact"
                caption="Activity event history"
                emptyTitle="No events match these filters"
                emptyDescription="Clear the filters or wait for new activity to arrive."
              />
              <div className="ov-pagination-row">
                <Pagination
                  page={page}
                  pageSize={pageSize}
                  total={Number(meta?.total ?? 0)}
                  itemLabel="events"
                  onPageChange={setPage}
                  onPageSizeChange={(nextSize) => {
                    setPageSize(nextSize);
                    setPage(1);
                  }}
                  pageSizeOptions={[10, 25, 50]}
                />
              </div>
            </>
          )}
        </div>
      </ChartCard>

      {selected ? (
        <div className="ov-drawer-backdrop" role="presentation" onClick={() => setSelected(null)}>
          <aside
            ref={drawerRef}
            className="ov-drawer"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ov-event-details-title"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="ov-drawer-head">
              <div>
                <span className="console-page-eyebrow">Event details</span>
                <h2 id="ov-event-details-title">{selected.title}</h2>
              </div>
              <button
                type="button"
                className="console-palette-close"
                onClick={() => setSelected(null)}
                aria-label="Close event details"
                autoFocus
              >
                <X size={16} aria-hidden="true" />
              </button>
            </header>
            <dl className="ov-detail-list">
              <div>
                <dt>Time</dt>
                <dd>{formatDateTime(selected.createdAt)}</dd>
              </div>
              <div>
                <dt>Type</dt>
                <dd>{activityTypeLabel(selected.type)}</dd>
              </div>
              <div>
                <dt>Severity</dt>
                <dd>
                  <StatusBadge tone={SEVERITY_TONE[selected.severity] ?? 'neutral'}>{selected.severity}</StatusBadge>
                </dd>
              </div>
              {selected.description ? (
                <div>
                  <dt>Description</dt>
                  <dd>{selected.description}</dd>
                </div>
              ) : null}
              {selected.entityType ? (
                <div>
                  <dt>Entity</dt>
                  <dd>
                    {selected.entityType}
                    {selected.entityId ? ` · ${selected.entityId}` : ''}
                  </dd>
                </div>
              ) : null}
              <div>
                <dt>Event ID</dt>
                <dd className="ov-mono">{selected.id}</dd>
              </div>
            </dl>
            {selected.metadata ? (
              <div className="ov-detail-meta">
                <h3>Metadata</h3>
                <pre>{JSON.stringify(selected.metadata, null, 2)}</pre>
              </div>
            ) : null}
          </aside>
        </div>
      ) : null}
    </div>
  );
}
