'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { PlugZap, RefreshCw, ShieldCheck } from 'lucide-react';
import { apiList, apiRequest, describeApiError, type ListMeta } from '@/lib/api-client';
import type { FinanceGatewayEventItem, FinanceGatewayItem } from '@/lib/contracts';
import { DataTable, ExportButton, FilterBar, Pagination, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { formatDateTime, formatMinor } from '@/components/overview/format';
import { ActionDialog, FormDialog, PeopleTabs, resolveTab, usePermissions } from '@/components/people/PeopleUi';
import { FinanceDrawer, FinanceStatusBadge, stepUpTokenFor } from './FinanceUi';

const TABS = [
  { key: 'providers', label: 'Providers' },
  { key: 'channels', label: 'Channels' },
  { key: 'routing', label: 'Routing' },
  { key: 'webhooks', label: 'Webhooks' },
] as const;

const GATEWAY_EXPORT_COLUMNS = [
  { key: 'displayName', header: 'Provider' },
  { key: 'provider', header: 'Key' },
  { key: 'status', header: 'Status' },
  { key: 'mode', header: 'Mode' },
  { key: 'successRate', header: 'Success rate' },
  { key: 'feesPercent', header: 'Fees percent' },
  { key: 'feeFixedMinor', header: 'Fixed fee (minor units)' },
  { key: 'priority', header: 'Priority' },
  { key: 'routingWeight', header: 'Routing weight' },
  { key: 'channels', header: 'Channels' },
  { key: 'maskedKey', header: 'Masked key' },
];

const EVENT_EXPORT_COLUMNS = [
  { key: 'eventType', header: 'Event type' },
  { key: 'gatewayName', header: 'Gateway' },
  { key: 'providerEventId', header: 'Provider event ID' },
  { key: 'verified', header: 'Verified' },
  { key: 'processedAt', header: 'Processed' },
  { key: 'error', header: 'Error' },
  { key: 'createdAt', header: 'Created' },
];

interface ChannelRow {
  gateway: string;
  provider: string;
  channel: string;
  status: string;
}

export default function FinanceGateways() {
  const searchParams = useSearchParams();
  const activeTab = resolveTab(TABS, searchParams.get('tab'));
  const { can } = usePermissions();
  const queryClient = useQueryClient();
  const [toggleDialog, setToggleDialog] = useState<{ gateway: FinanceGatewayItem; nextStatus: 'active' | 'disabled' } | null>(null);
  const [replayDialog, setReplayDialog] = useState<FinanceGatewayEventItem | null>(null);
  const [routingGateway, setRoutingGateway] = useState<FinanceGatewayItem | null>(null);
  const [eventId, setEventId] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [verified, setVerified] = useState('');
  const [gatewayId, setGatewayId] = useState('');

  useEffect(() => {
    setPage(1);
  }, [activeTab]);

  const gateways = useQuery({
    queryKey: ['finance', 'gateways'],
    queryFn: () => apiRequest<FinanceGatewayItem[]>('/finance/gateways'),
  });

  const events = useQuery({
    queryKey: ['finance', 'gateway-events', page, pageSize, search, verified, gatewayId],
    queryFn: () =>
      apiList<FinanceGatewayEventItem>('/finance/gateway-events', {
        page,
        pageSize,
        search: search || undefined,
        filters: { verified: verified || undefined, gatewayId: gatewayId || undefined },
      }),
    enabled: activeTab === 'webhooks',
    placeholderData: (previous) => previous,
  });

  const toggleMutation = useMutation({
    mutationFn: (input: { id: string; status: 'active' | 'disabled'; reason: string; stepUpToken?: string }) =>
      apiRequest<FinanceGatewayItem>(`/finance/gateways/${input.id}`, {
        method: 'PATCH',
        body: { status: input.status, reason: input.reason },
        stepUpToken: input.stepUpToken,
      }),
    onSuccess: (_, variables) => {
      toast.success(variables.status === 'active' ? 'Gateway enabled.' : 'Gateway disabled.');
      void queryClient.invalidateQueries({ queryKey: ['finance', 'gateways'] });
    },
  });

  const routingMutation = useMutation({
    mutationFn: (input: { id: string; priority: number; routingWeight: number; reason: string; stepUpToken: string }) =>
      apiRequest<FinanceGatewayItem>(`/finance/gateways/${input.id}`, {
        method: 'PATCH',
        body: { priority: input.priority, routingWeight: input.routingWeight, reason: input.reason },
        stepUpToken: input.stepUpToken,
      }),
    onSuccess: () => {
      toast.success('Routing updated.');
      void queryClient.invalidateQueries({ queryKey: ['finance', 'gateways'] });
    },
  });

  const testMutation = useMutation({
    mutationFn: (gateway: FinanceGatewayItem) =>
      apiRequest<{ ok: boolean; message: string; latencyMs: number }>(`/finance/gateways/${gateway.id}/test`, { method: 'POST' }),
    onSuccess: (result) => {
      if (result.ok) toast.success(result.message);
      else toast.error(result.message);
      void queryClient.invalidateQueries({ queryKey: ['finance', 'gateways'] });
    },
    onError: (error) => toast.error(describeApiError(error)),
  });

  const verifyMutation = useMutation({
    mutationFn: (event: FinanceGatewayEventItem) =>
      apiRequest<FinanceGatewayEventItem>(`/finance/gateway-events/${event.id}/verify`, { method: 'POST' }),
    onSuccess: () => {
      toast.success('Webhook event verified.');
      void queryClient.invalidateQueries({ queryKey: ['finance', 'gateway-events'] });
    },
    onError: (error) => toast.error(describeApiError(error)),
  });

  const replayMutation = useMutation({
    mutationFn: (input: { event: FinanceGatewayEventItem; reason: string; stepUpToken?: string }) =>
      apiRequest<FinanceGatewayEventItem>(`/finance/gateway-events/${input.event.id}/replay`, {
        method: 'POST',
        body: { reason: input.reason },
        stepUpToken: input.stepUpToken,
      }),
    onSuccess: () => {
      toast.success('Webhook event replayed.');
      void queryClient.invalidateQueries({ queryKey: ['finance', 'gateway-events'] });
    },
  });

  const canManage = can('finance.gateways.manage');
  const gatewayList = gateways.data ?? [];
  const eventsData = events.data;
  const eventsMeta = eventsData?.meta as ListMeta | undefined;

  const channelRows: ChannelRow[] = gatewayList.flatMap((gateway) =>
    gateway.channels.map((channel) => ({
      gateway: gateway.displayName,
      provider: gateway.provider,
      channel,
      status: gateway.status === 'active' ? 'active' : 'disabled',
    })),
  );

  const channelColumns: DataTableColumn<ChannelRow>[] = [
    { key: 'gateway', header: 'Gateway' },
    { key: 'provider', header: 'Provider key' },
    { key: 'channel', header: 'Channel', render: (row) => row.channel.replace(/_/g, ' ') },
    { key: 'status', header: 'Status', render: (row) => <FinanceStatusBadge status={row.status} /> },
  ];

  const routingColumns: DataTableColumn<FinanceGatewayItem>[] = [
    {
      key: 'displayName',
      header: 'Provider',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.displayName}</strong>
          <small>{row.provider}</small>
        </span>
      ),
    },
    { key: 'status', header: 'Status', render: (row) => <FinanceStatusBadge status={row.status} /> },
    { key: 'priority', header: 'Priority', align: 'right', sortable: true },
    {
      key: 'routingWeight',
      header: 'Routing weight',
      align: 'right',
      sortable: true,
      render: (row) => {
        const total = gatewayList.reduce((sum, item) => sum + item.routingWeight, 0);
        const share = total > 0 ? Math.round((row.routingWeight / total) * 100) : 0;
        return (
          <span className="ov-table-main">
            <strong>{row.routingWeight}</strong>
            <small>{share}% of traffic</small>
          </span>
        );
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) =>
        canManage ? (
          <button type="button" className="pp-action-btn" onClick={() => setRoutingGateway(row)}>
            Edit routing
          </button>
        ) : (
          <span className="pp-muted">View only</span>
        ),
    },
  ];

  const eventColumns: DataTableColumn<FinanceGatewayEventItem>[] = [
    {
      key: 'eventType',
      header: 'Event',
      render: (row) => (
        <span className="ov-table-main">
          <strong className="ov-mono">{row.eventType}</strong>
          <small>{row.providerEventId ?? 'No provider event ID'}</small>
        </span>
      ),
    },
    {
      key: 'gatewayName',
      header: 'Gateway',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.gatewayName}</strong>
          <small>{row.provider}</small>
        </span>
      ),
    },
    {
      key: 'verified',
      header: 'Verified',
      width: '100px',
      render: (row) => <FinanceStatusBadge status={row.verified ? 'verified' : 'pending'} />,
    },
    {
      key: 'processedAt',
      header: 'Processed',
      width: '160px',
      render: (row) => (
        <span className="ov-table-main">
          <strong className="ov-mono">{row.processedAt ? formatDateTime(row.processedAt) : '—'}</strong>
          {row.error ? <small>{row.error}</small> : null}
        </span>
      ),
    },
    {
      key: 'createdAt',
      header: 'Created',
      width: '160px',
      render: (row) => <span className="ov-mono">{formatDateTime(row.createdAt)}</span>,
    },
    {
      key: 'actions',
      header: 'Actions',
      width: '220px',
      align: 'right',
      render: (row) => (
        <div className="pp-actions">
          <button type="button" className="pp-action-btn" onClick={() => setEventId(row.id)}>
            Payload
          </button>
          {canManage && !row.verified ? (
            <button type="button" className="pp-action-btn" onClick={() => verifyMutation.mutate(row)}>
              Verify
            </button>
          ) : null}
          {canManage ? (
            <button type="button" className="pp-action-btn" onClick={() => setReplayDialog(row)}>
              Replay
            </button>
          ) : null}
        </div>
      ),
    },
  ];

  const gatewayExportRows = gatewayList.map((gateway) => ({
    displayName: gateway.displayName,
    provider: gateway.provider,
    status: gateway.status,
    mode: gateway.mode,
    successRate: gateway.successRate,
    feesPercent: gateway.feesPercent,
    feeFixedMinor: gateway.feeFixedMinor,
    priority: gateway.priority,
    routingWeight: gateway.routingWeight,
    channels: gateway.channels.join('|'),
    maskedKey: gateway.maskedKey ?? '',
  }));

  const eventExportRows = (eventsData?.items ?? []).map((event) => ({
    eventType: event.eventType,
    gatewayName: event.gatewayName,
    providerEventId: event.providerEventId ?? '',
    verified: event.verified ? 'yes' : 'no',
    processedAt: event.processedAt ?? '',
    error: event.error ?? '',
    createdAt: event.createdAt,
  }));

  const exportColumns =
    activeTab === 'webhooks' ? EVENT_EXPORT_COLUMNS : activeTab === 'channels'
      ? [
          { key: 'gateway', header: 'Gateway' },
          { key: 'provider', header: 'Provider' },
          { key: 'channel', header: 'Channel' },
          { key: 'status', header: 'Status' },
        ]
      : GATEWAY_EXPORT_COLUMNS;
  const exportRows = (
    activeTab === 'webhooks' ? eventExportRows : activeTab === 'channels' ? channelRows : gatewayExportRows
  ) as unknown as Record<string, unknown>[];
  const exportName =
    activeTab === 'webhooks' ? 'gateway-webhooks.csv' : activeTab === 'channels' ? 'gateway-channels.csv' : 'payment-gateways.csv';

  const selectedEvent = eventsData?.items.find((item) => item.id === eventId) ?? null;

  return (
    <div className="console-page" style={{ '--module-accent': '#0b815a' } as CSSProperties}>
      <PageHead
        eyebrow="Finance"
        title="Payment Gateways"
        subtitle="Configure providers, channels and routing weights. Review, verify and replay webhook events with masked keys."
        actions={
          <>
            <button
              type="button"
              className="console-btn console-btn-secondary"
              onClick={() => {
                void gateways.refetch();
                if (activeTab === 'webhooks') void events.refetch();
              }}
              disabled={gateways.isFetching}
            >
              <RefreshCw size={14} aria-hidden="true" /> {gateways.isFetching ? 'Refreshing…' : 'Refresh'}
            </button>
            <ExportButton
              filename={exportName}
              columns={exportColumns}
              rows={exportRows}
              disabled={activeTab === 'webhooks' ? !eventsData : !gateways.data}
            />
          </>
        }
      />
      <PeopleTabs basePath="/finance/gateways" tabs={TABS} />

      {gateways.isLoading && !gateways.data ? (
        <OverviewLoading label="Loading payment gateways…" />
      ) : gateways.isError && !gateways.data ? (
        <OverviewError message={describeApiError(gateways.error)} onRetry={() => void gateways.refetch()} />
      ) : (
        <>
          {gateways.isError ? (
            <div className="ov-inline-error" role="alert">
              Could not refresh gateways: {describeApiError(gateways.error)}
            </div>
          ) : null}

          {activeTab === 'providers' ? (
            <section className="ff-card-grid" aria-label="Payment gateway providers">
              {gatewayList.map((gateway) => (
                <article key={gateway.id} className="ff-gateway-card">
                  <div className="ff-gateway-head">
                    <div>
                      <h3>{gateway.displayName}</h3>
                      <small>
                        {gateway.mode.toUpperCase()} mode · priority {gateway.priority}
                      </small>
                    </div>
                    <FinanceStatusBadge status={gateway.status} />
                  </div>
                  <dl className="ff-gateway-metrics">
                    <div>
                      <dt>Success rate</dt>
                      <dd>{gateway.successRate}%</dd>
                    </div>
                    <div>
                      <dt>Fees</dt>
                      <dd>
                        {gateway.feesPercent}% + {formatMinor(Number(gateway.feeFixedMinor), 'NGN')}
                      </dd>
                    </div>
                    <div>
                      <dt>Routing weight</dt>
                      <dd>{gateway.routingWeight}</dd>
                    </div>
                    <div>
                      <dt>Last checked</dt>
                      <dd>{gateway.lastCheckedAt ? formatDateTime(gateway.lastCheckedAt) : '—'}</dd>
                    </div>
                  </dl>
                  <div>
                    <span className="pp-muted">Masked key</span>
                    <p className="ff-mono" style={{ margin: '2px 0 0' }}>
                      {gateway.maskedKey ?? 'No key configured'}
                    </p>
                  </div>
                  <div className="pp-chips">
                    {gateway.channels.map((channel) => (
                      <span key={channel} className="ff-chip">
                        {channel.replace(/_/g, ' ')}
                      </span>
                    ))}
                  </div>
                  {canManage ? (
                    <div className="pp-actions" style={{ justifyContent: 'flex-start' }}>
                      <button
                        type="button"
                        className="pp-action-btn"
                        onClick={() => testMutation.mutate(gateway)}
                        disabled={testMutation.isPending}
                      >
                        <PlugZap size={12} aria-hidden="true" /> Test connection
                      </button>
                      <button
                        type="button"
                        className={`pp-action-btn ${gateway.status === 'active' ? 'is-danger' : ''}`}
                        onClick={() =>
                          setToggleDialog({ gateway, nextStatus: gateway.status === 'active' ? 'disabled' : 'active' })
                        }
                      >
                        {gateway.status === 'active' ? 'Disable' : 'Enable'}
                      </button>
                    </div>
                  ) : null}
                </article>
              ))}
            </section>
          ) : null}

          {activeTab === 'channels' ? (
            <div className="pp-card">
              <div className="pp-card-head">
                <div>
                  <h2>Gateway channels</h2>
                  <p>Channels enabled for each provider. Disabled providers show all channels as disabled.</p>
                </div>
              </div>
              <DataTable
                columns={channelColumns}
                rows={channelRows}
                rowKey={(row) => `${row.provider}:${row.channel}`}
                caption="Gateway channels"
                emptyTitle="No channels"
                emptyDescription="No gateway channels are configured."
              />
            </div>
          ) : null}

          {activeTab === 'routing' ? (
            <div className="pp-card">
              <div className="pp-card-head">
                <div>
                  <h2>Routing weights</h2>
                  <p>Lower priority numbers are tried first. Routing weights split traffic between active providers.</p>
                </div>
              </div>
              <DataTable
                columns={routingColumns}
                rows={[...gatewayList].sort((a, b) => a.priority - b.priority)}
                rowKey={(row) => row.id}
                caption="Gateway routing"
                emptyTitle="No gateways"
                emptyDescription="No payment gateways are configured."
              />
            </div>
          ) : null}

          {activeTab === 'webhooks' ? (
            <>
              <FilterBar
                label="Webhook filters"
                onSubmit={() => {
                  setSearch(searchDraft.trim());
                  setPage(1);
                }}
                onReset={() => {
                  setSearchDraft('');
                  setSearch('');
                  setVerified('');
                  setGatewayId('');
                  setPage(1);
                }}
                actions={
                  <>
                    <label className="filter-field">
                      <span>Gateway</span>
                      <select
                        value={gatewayId}
                        onChange={(event) => {
                          setGatewayId(event.target.value);
                          setPage(1);
                        }}
                      >
                        <option value="">All gateways</option>
                        {gatewayList.map((gateway) => (
                          <option key={gateway.id} value={gateway.id}>
                            {gateway.displayName}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="filter-field">
                      <span>Verified</span>
                      <select
                        value={verified}
                        onChange={(event) => {
                          setVerified(event.target.value);
                          setPage(1);
                        }}
                      >
                        <option value="">All</option>
                        <option value="true">Verified</option>
                        <option value="false">Unverified</option>
                      </select>
                    </label>
                  </>
                }
              >
                <label>
                  <span>Search</span>
                  <input
                    type="search"
                    value={searchDraft}
                    onChange={(event) => setSearchDraft(event.target.value)}
                    placeholder="Event type, provider event ID or payload text"
                  />
                </label>
              </FilterBar>

              {events.isLoading && !eventsData ? (
                <OverviewLoading label="Loading webhook events…" />
              ) : events.isError && !eventsData ? (
                <OverviewError message={describeApiError(events.error)} onRetry={() => void events.refetch()} />
              ) : (
                <>
                  {events.isError ? (
                    <div className="ov-inline-error" role="alert">
                      Could not refresh webhook events: {describeApiError(events.error)}
                    </div>
                  ) : null}
                  <div className="pp-card">
                    <div className="pp-card-head">
                      <div>
                        <h2>Webhook event log</h2>
                        <p>Verify an event signature or replay a processed event. Replay needs step-up verification.</p>
                      </div>
                    </div>
                    <DataTable
                      columns={eventColumns}
                      rows={eventsData?.items ?? []}
                      rowKey={(row) => row.id}
                      loading={events.isFetching}
                      caption="Gateway webhook events"
                      emptyTitle="No webhook events match these filters"
                      emptyDescription="Try another gateway, verification state or clear the search."
                    />
                    <Pagination
                      page={page}
                      pageSize={pageSize}
                      total={eventsMeta?.total ?? 0}
                      itemLabel="events"
                      onPageChange={setPage}
                      onPageSizeChange={(size) => {
                        setPageSize(size);
                        setPage(1);
                      }}
                      pageSizeOptions={[10, 20, 50, 100]}
                    />
                  </div>
                </>
              )}
            </>
          ) : null}
        </>
      )}

      <FinanceDrawer
        open={eventId !== null}
        title={selectedEvent ? `Webhook ${selectedEvent.eventType}` : 'Webhook payload'}
        subtitle={selectedEvent ? `${selectedEvent.gatewayName} · ${formatDateTime(selectedEvent.createdAt)}` : undefined}
        onClose={() => setEventId(null)}
      >
        {selectedEvent ? (
          <>
            <dl className="ff-kv">
              <div>
                <dt>Verified</dt>
                <dd>
                  <FinanceStatusBadge status={selectedEvent.verified ? 'verified' : 'pending'} />
                </dd>
              </div>
              <div>
                <dt>Provider event ID</dt>
                <dd className="ff-mono">{selectedEvent.providerEventId ?? '—'}</dd>
              </div>
              <div>
                <dt>Processed</dt>
                <dd>{selectedEvent.processedAt ? formatDateTime(selectedEvent.processedAt) : 'Not processed'}</dd>
              </div>
              <div>
                <dt>Error</dt>
                <dd>{selectedEvent.error ?? 'None'}</dd>
              </div>
            </dl>
            <h3 className="ff-section-title">Payload</h3>
            <pre className="ff-json">{JSON.stringify(selectedEvent.payload, null, 2)}</pre>
          </>
        ) : null}
      </FinanceDrawer>

      <ActionDialog
        open={toggleDialog !== null}
        title={
          toggleDialog
            ? `${toggleDialog.nextStatus === 'active' ? 'Enable' : 'Disable'} ${toggleDialog.gateway.displayName}`
            : ''
        }
        description={
          toggleDialog?.nextStatus === 'active'
            ? 'The gateway can receive routed payments again. This change needs step-up verification.'
            : 'The gateway stops receiving new routed payments. Existing events stay in the webhook log. This change needs step-up verification.'
        }
        confirmLabel={toggleDialog?.nextStatus === 'active' ? 'Enable gateway' : 'Disable gateway'}
        reasonMode="required"
        requireStepUp
        tone={toggleDialog?.nextStatus === 'active' ? 'primary' : 'danger'}
        onClose={() => setToggleDialog(null)}
        onConfirm={async ({ reason, stepUpToken }) => {
          if (!toggleDialog) return;
          await toggleMutation.mutateAsync({
            id: toggleDialog.gateway.id,
            status: toggleDialog.nextStatus,
            reason: reason ?? '',
            stepUpToken,
          });
        }}
      />

      <ActionDialog
        open={replayDialog !== null}
        title={replayDialog ? `Replay webhook ${replayDialog.eventType}` : ''}
        description="The event is processed again and marked with a replay history entry. This high-risk action needs step-up verification."
        confirmLabel="Replay event"
        reasonMode="required"
        requireStepUp
        onClose={() => setReplayDialog(null)}
        onConfirm={async ({ reason, stepUpToken }) => {
          if (!replayDialog) return;
          await replayMutation.mutateAsync({ event: replayDialog, reason: reason ?? '', stepUpToken });
        }}
      />

      <FormDialog
        open={routingGateway !== null}
        title={routingGateway ? `Routing for ${routingGateway.displayName}` : 'Edit routing'}
        description="Set priority and routing weight. Lower priority numbers are tried first. This change needs step-up verification."
        confirmLabel="Save routing"
        onClose={() => setRoutingGateway(null)}
        onSubmit={async (form) => {
          if (!routingGateway) return;
          const priority = Number(form.get('priority') ?? 0);
          const routingWeight = Number(form.get('routingWeight') ?? 0);
          const reason = String(form.get('reason') ?? '').trim();
          const password = String(form.get('password') ?? '');
          if (!Number.isInteger(priority) || priority < 1 || priority > 999) throw new Error('Priority must be between 1 and 999.');
          if (!Number.isInteger(routingWeight) || routingWeight < 0 || routingWeight > 1000) throw new Error('Routing weight must be between 0 and 1000.');
          if (reason.length < 2) throw new Error('Enter a reason with at least 2 characters.');
          if (!password) throw new Error('Enter your password for step-up verification.');
          const stepUpToken = await stepUpTokenFor(password);
          await routingMutation.mutateAsync({
            id: routingGateway.id,
            priority,
            routingWeight,
            reason,
            stepUpToken,
          });
        }}
      >
        <div className="pp-form-row">
          <label className="pp-field">
            <span>Priority</span>
            <input name="priority" type="number" min="1" max="999" defaultValue={routingGateway?.priority ?? 1} required />
          </label>
          <label className="pp-field">
            <span>Routing weight</span>
            <input name="routingWeight" type="number" min="0" max="1000" defaultValue={routingGateway?.routingWeight ?? 100} required />
          </label>
        </div>
        <label className="pp-field">
          <span>Reason</span>
          <textarea name="reason" rows={2} maxLength={400} placeholder="Explain the routing change" required />
        </label>
        <label className="pp-field">
          <span>Your password for step-up verification</span>
          <input name="password" type="password" autoComplete="current-password" required />
        </label>
      </FormDialog>

      {canManage ? (
        <span className="pp-muted">
          <ShieldCheck size={12} aria-hidden="true" /> Gateway changes, routing and replay use step-up and audit.
        </span>
      ) : null}
    </div>
  );
}
