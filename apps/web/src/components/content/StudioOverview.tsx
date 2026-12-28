'use client';

import { useState, type CSSProperties } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AudioLines, Coins, Flag, Gauge, RefreshCw, Users } from 'lucide-react';
import { apiList, apiRequest, describeApiError, type ListMeta } from '@/lib/api-client';
import type {
  StudioFeeRuleItem,
  StudioGenerationListItem,
  StudioOverview as StudioOverviewData,
  StudioQuotaItem,
  StudioVoiceProfileItem,
} from '@/lib/contracts';
import { DataTable, ExportButton, FilterBar, Pagination, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { formatNumber } from '@/components/overview/format';
import { ActionDialog, FormDialog, PeopleKpi, PeopleTabs, resolveTab, usePermissions } from '@/components/people/PeopleUi';
import { RevenueBars } from '@/components/finance/FinanceUi';
import { ContentCard, ContentStatusBadge, coins, money, when } from './ContentUi';

const TABS = [
  { key: 'overview', label: 'Overview' },
  { key: 'generations', label: 'Generations' },
  { key: 'models-pricing', label: 'Models & Pricing' },
  { key: 'voice-profiles', label: 'Voice Profiles' },
  { key: 'usage-quotas', label: 'Usage & Quotas' },
] as const;

interface PricingResponse {
  fees: StudioFeeRuleItem[];
  models: Array<{
    id: string;
    key: string;
    name: string;
    kind: string;
    status: string;
    coinCost: string | null;
    providerId: string;
    providerName: string;
    providerStatus: string;
  }>;
  coinRate: { key: string; coins: string; amountMinor: string; currency: string; description: string | null } | null;
  distributionFeeCoins: string;
}

interface QuotasResponse {
  items: StudioQuotaItem[];
  alerts: Array<{ providerId: string; providerName: string; status: string; successRate: number | null; spendMinor: string; message: string }>;
  providerSpend: Array<{ provider_id: string; provider_name: string; provider_status: string; success_rate: string | null; spend_minor: string; calls: number }>;
}

type ActionState = {
  url: string;
  title: string;
  description: string;
  confirmLabel: string;
  method?: 'POST' | 'PATCH';
  body?: Record<string, unknown>;
  stepUp?: boolean;
  tone?: 'primary' | 'danger';
};

const GENERATION_FEATURE_OPTIONS = ['lyrics', 'music', 'voice', 'instrumental', 'beat', 'extension', 'mastering'];
const GENERATION_STATUS_OPTIONS = ['validating', 'queued', 'generating', 'processing_audio', 'preparing_results', 'completed', 'failed', 'cancelled', 'timed_out'];

export default function StudioOverview() {
  const searchParams = useSearchParams();
  const activeTab = resolveTab(TABS, searchParams.get('tab'));
  const { can } = usePermissions();
  const canManage = can('content.vocal_studio.manage');
  const queryClient = useQueryClient();

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [featureType, setFeatureType] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [flaggedFilter, setFlaggedFilter] = useState('');
  const [action, setAction] = useState<ActionState | null>(null);
  const [pricingEdit, setPricingEdit] = useState<StudioFeeRuleItem | null>(null);
  const [quotaEdit, setQuotaEdit] = useState<StudioQuotaItem | null>(null);

  const overviewQuery = useQuery({
    queryKey: ['content', 'studio', 'overview'],
    queryFn: () => apiRequest<StudioOverviewData>('/studio/overview'),
    enabled: activeTab === 'overview',
  });
  const generationsQuery = useQuery({
    queryKey: ['content', 'studio', 'generations', page, pageSize, search, featureType, statusFilter, flaggedFilter],
    queryFn: () =>
      apiList<StudioGenerationListItem>('/studio/generations', {
        page,
        pageSize,
        search: search || undefined,
        filters: {
          featureType: featureType || undefined,
          status: statusFilter || undefined,
          flagged: flaggedFilter || undefined,
        },
      }),
    enabled: activeTab === 'generations',
    placeholderData: (previous) => previous,
  });
  const pricingQuery = useQuery({
    queryKey: ['content', 'studio', 'pricing'],
    queryFn: () => apiRequest<PricingResponse>('/studio/pricing'),
    enabled: activeTab === 'models-pricing',
  });
  const voiceQuery = useQuery({
    queryKey: ['content', 'studio', 'voice-profiles'],
    queryFn: () => apiRequest<StudioVoiceProfileItem[]>('/studio/voice-profiles'),
    enabled: activeTab === 'voice-profiles',
  });
  const quotasQuery = useQuery({
    queryKey: ['content', 'studio', 'quotas'],
    queryFn: () => apiRequest<QuotasResponse>('/studio/quotas'),
    enabled: activeTab === 'usage-quotas',
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['content', 'studio'] });
  const actionMutation = useMutation({
    mutationFn: (payload: { url: string; method: 'POST' | 'PATCH'; body: Record<string, unknown>; stepUpToken?: string }) =>
      apiRequest(payload.url, { method: payload.method, body: payload.body, stepUpToken: payload.stepUpToken }),
    onSuccess: () => {
      toast.success('Vocal Studio updated');
      setAction(null);
      void invalidate();
    },
  });
  const pricingMutation = useMutation({
    mutationFn: ({ key, coinAmount, reason }: { key: string; coinAmount: string; reason: string }) =>
      apiRequest(`/studio/pricing/${encodeURIComponent(key)}`, { method: 'PATCH', body: { coinAmount, reason } }),
    onSuccess: () => {
      toast.success('Price updated');
      setPricingEdit(null);
      void invalidate();
    },
  });
  const quotaMutation = useMutation({
    mutationFn: ({ id, dailyLimit, monthlyLimit, reason }: { id: string; dailyLimit?: string; monthlyLimit?: string; reason: string }) =>
      apiRequest(`/studio/quotas/${id}`, {
        method: 'PATCH',
        body: { ...(dailyLimit ? { dailyLimit } : {}), ...(monthlyLimit ? { monthlyLimit } : {}), reason },
      }),
    onSuccess: () => {
      toast.success('Quota updated');
      setQuotaEdit(null);
      void invalidate();
    },
  });

  const generationColumns: DataTableColumn<StudioGenerationListItem>[] = [
    {
      key: 'reference',
      header: 'Generation',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.reference}</strong>
          <small>
            {row.featureType} · {row.modelKey ?? 'No model'}
          </small>
        </span>
      ),
    },
    {
      key: 'userName',
      header: 'User',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.userName}</strong>
          <small>@{row.userHandle}</small>
        </span>
      ),
    },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'coinCost', header: 'Coins', align: 'right', render: (row) => coins(row.coinCost) },
    {
      key: 'flags',
      header: 'Output',
      render: (row) => (
        <span className="ct-row-actions">
          {row.flagged ? <span className="ct-pill">Flagged</span> : null}
          {row.refunded ? <span className="ct-pill">Refunded</span> : null}
          {row.previewUrl ? (
            <a className="ov-inline-link" href={row.previewUrl} target="_blank" rel="noreferrer">
              Preview audio
            </a>
          ) : null}
        </span>
      ),
    },
    { key: 'createdAt', header: 'Created', render: (row) => when(row.createdAt) },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: StudioGenerationListItem) => (
              <span className="ct-row-actions">
                {['failed', 'timed_out', 'cancelled'].includes(row.status) ? (
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/studio/generations/${row.id}/retry`,
                        title: `Retry ${row.reference}`,
                        description: 'The mock provider adapter will try this generation again.',
                        confirmLabel: 'Retry generation',
                        body: { reason: 'Retry from console' },
                      })
                    }
                  >
                    Retry
                  </button>
                ) : null}
                {row.status !== 'cancelled' ? (
                  <>
                    <button
                      type="button"
                      className="console-btn console-btn-secondary"
                      onClick={() =>
                        setAction({
                          url: `/studio/generations/${row.id}/flag`,
                          title: row.flagged ? `Unflag ${row.reference}` : `Flag ${row.reference}`,
                          description: row.flagged ? 'Clear the content flag on this output.' : 'Mark this output for content review.',
                          confirmLabel: row.flagged ? 'Unflag' : 'Flag output',
                          tone: row.flagged ? 'primary' : 'danger',
                          body: { flagged: !row.flagged },
                        })
                      }
                    >
                      {row.flagged ? 'Unflag' : 'Flag'}
                    </button>
                    <button
                      type="button"
                      className="console-btn console-btn-secondary"
                      onClick={() =>
                        setAction({
                          url: `/studio/generations/${row.id}/remove`,
                          title: `Remove ${row.reference}`,
                          description: 'The output is removed and the generation is marked cancelled.',
                          confirmLabel: 'Remove output',
                          tone: 'danger',
                          body: {},
                        })
                      }
                    >
                      Remove
                    </button>
                  </>
                ) : null}
                {BigInt(row.coinCost) > 0n && !row.refunded ? (
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/studio/generations/${row.id}/refund`,
                        title: `Refund ${row.reference}`,
                        description: `Return ${coins(row.coinCost)} through the finance ledger.`,
                        confirmLabel: 'Refund coins',
                        stepUp: true,
                        tone: 'danger',
                        body: {},
                      })
                    }
                  >
                    Refund
                  </button>
                ) : null}
              </span>
            ),
          },
        ]
      : []),
  ];

  const generationMeta = generationsQuery.data?.meta as ListMeta | undefined;
  const generations = generationsQuery.data?.items ?? [];

  const pricing = pricingQuery.data;
  const modelColumns: DataTableColumn<PricingResponse['models'][number]>[] = [
    {
      key: 'name',
      header: 'Model',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.name}</strong>
          <small>
            {row.providerName} · {row.kind}
          </small>
        </span>
      ),
    },
    { key: 'providerStatus', header: 'Provider', render: (row) => <ContentStatusBadge status={row.providerStatus} /> },
    { key: 'status', header: 'Model status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'coinCost', header: 'Coin price', align: 'right', render: (row) => coins(row.coinCost) },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: PricingResponse['models'][number]) => (
              <button
                type="button"
                className="console-btn console-btn-secondary"
                onClick={() =>
                  setAction({
                    url: `/studio/models/${row.id}`,
                    title: `${row.status === 'active' ? 'Disable' : 'Enable'} ${row.name}`,
                    description: 'This changes whether the model is available in the Studio catalogue.',
                    confirmLabel: row.status === 'active' ? 'Disable model' : 'Enable model',
                    method: 'PATCH',
                    tone: row.status === 'active' ? 'danger' : 'primary',
                    body: { status: row.status === 'active' ? 'disabled' : 'active' },
                  })
                }
              >
                {row.status === 'active' ? 'Disable' : 'Enable'}
              </button>
            ),
          },
        ]
      : []),
  ];

  const feeColumns: DataTableColumn<StudioFeeRuleItem>[] = [
    {
      key: 'name',
      header: 'Fee rule',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.name}</strong>
          <small className="ct-mono">{row.key}</small>
        </span>
      ),
    },
    { key: 'category', header: 'Category' },
    { key: 'coinAmount', header: 'Coins', align: 'right', render: (row) => coins(row.coinAmount) },
    { key: 'amountMinor', header: 'Currency value', align: 'right', render: (row) => (row.amountMinor ? money(row.amountMinor, row.currency) : '—') },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) =>
        canManage && row.coinAmount ? (
          <button type="button" className="console-btn console-btn-secondary" onClick={() => setPricingEdit(row)}>
            Edit price
          </button>
        ) : (
          <span className="ct-pill">Read only</span>
        ),
    },
  ];

  const voiceColumns: DataTableColumn<StudioVoiceProfileItem>[] = [
    {
      key: 'name',
      header: 'Voice profile',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.name}</strong>
          <small>
            {row.userName} · @{row.userHandle}
          </small>
        </span>
      ),
    },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'consent', header: 'Consent', render: (row) => (row.consent ? `Given ${when(row.consentAt)}` : 'Not given') },
    { key: 'modelRef', header: 'Model', render: (row) => row.modelRef ?? '—' },
    { key: 'createdAt', header: 'Created', render: (row) => when(row.createdAt) },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: StudioVoiceProfileItem) => (
              <button
                type="button"
                className="console-btn console-btn-secondary"
                onClick={() =>
                  setAction({
                    url: `/studio/voice-profiles/${row.id}/remove`,
                    title: `Remove ${row.name}`,
                    description: 'The voice profile is soft-deleted and can no longer be used for generation.',
                    confirmLabel: 'Remove voice profile',
                    tone: 'danger',
                    body: {},
                  })
                }
              >
                Remove
              </button>
            ),
          },
        ]
      : []),
  ];

  const quotaColumns: DataTableColumn<StudioQuotaItem>[] = [
    {
      key: 'scope',
      header: 'Scope',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.userName ?? row.scope}</strong>
          <small>{row.scope === 'global' ? 'Global default' : 'User override'}</small>
        </span>
      ),
    },
    { key: 'featureType', header: 'Feature' },
    { key: 'dailyLimit', header: 'Daily limit', align: 'right', render: (row) => (row.dailyLimit ? formatNumber(Number(row.dailyLimit)) : '—') },
    { key: 'usedToday', header: 'Used today', align: 'right', render: (row) => formatNumber(Number(row.usedToday)) },
    { key: 'monthlyLimit', header: 'Monthly limit', align: 'right', render: (row) => (row.monthlyLimit ? formatNumber(Number(row.monthlyLimit)) : '—') },
    { key: 'usedThisMonth', header: 'Used this month', align: 'right', render: (row) => formatNumber(Number(row.usedThisMonth)) },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: StudioQuotaItem) => (
              <button type="button" className="console-btn console-btn-secondary" onClick={() => setQuotaEdit(row)}>
                Edit limits
              </button>
            ),
          },
        ]
      : []),
  ];

  const data = overviewQuery.data;
  const trendMax = Math.max(...(data?.generationTrend.map((point) => point.count) ?? []), 1);

  return (
    <div className="console-page" style={{ '--module-accent': '#6d3ee8' } as CSSProperties}>
      <PageHead
        eyebrow="Content"
        title="Vocal Studio"
        subtitle="AI providers, model pricing, generations, voice profiles and usage limits."
        actions={
          <>
            <Link className="console-btn console-btn-secondary" href="/content/vocal-studio/ai-providers">
              AI Providers
            </Link>
            <button type="button" className="console-btn console-btn-secondary" onClick={() => void invalidate()}>
              <RefreshCw size={14} aria-hidden="true" /> Refresh
            </button>
          </>
        }
      />
      <PeopleTabs basePath="/content/vocal-studio" tabs={TABS} />

      {activeTab === 'overview' ? (
        overviewQuery.isLoading ? (
          <OverviewLoading label="Loading Vocal Studio overview…" />
        ) : overviewQuery.isError ? (
          <OverviewError message={describeApiError(overviewQuery.error)} onRetry={() => void overviewQuery.refetch()} />
        ) : data ? (
          <div className="ct-grid-2" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}>
            <div className="ov-kpi-grid">
              <PeopleKpi label="Generations (30d)" value={formatNumber(data.kpis.generations30d)} icon={AudioLines} color="#6d3ee8" />
              <PeopleKpi label="Active users" value={formatNumber(data.kpis.activeUsers)} icon={Users} color="#3f62d8" />
              <PeopleKpi label="V-Coins spent" value={coins(data.kpis.coinsSpent)} icon={Coins} color="#f59e0b" />
              <PeopleKpi label="Estimated margin" value={money(data.kpis.marginMinor)} hint={`AI cost ${money(data.kpis.aiCostMinor)}`} icon={Gauge} color="#0b815a" />
            </div>
            <div className="ct-grid-2">
              <ContentCard title="Generations in the last 30 days" subtitle="Daily generation count">
                <div className="ct-trend" role="img" aria-label="Generation trend for the last 30 days">
                  {data.generationTrend.map((point) => (
                    <span
                      key={point.date}
                      className="ct-trend-bar"
                      style={{ height: `${Math.max(3, Math.round((point.count / trendMax) * 100))}%` }}
                      title={`${point.date}: ${point.count} generations`}
                    />
                  ))}
                </div>
                <div className="ct-kv">
                  <div><span>Queued</span><strong>{formatNumber(data.queueHealth.queued)}</strong></div>
                  <div><span>Processing</span><strong>{formatNumber(data.queueHealth.processing)}</strong></div>
                  <div><span>Failed</span><strong>{formatNumber(data.queueHealth.failed)}</strong></div>
                  <div><span>Completed</span><strong>{formatNumber(data.queueHealth.completed)}</strong></div>
                </div>
              </ContentCard>
              <ContentCard title="Model usage" subtitle="Generations by model (30d)">
                {data.topModels.length > 0 ? (
                  <RevenueBars
                    items={data.topModels.map((row) => ({
                      label: row.modelKey,
                      value: row.count,
                      display: `${formatNumber(row.count)} · ${coins(row.coins)}`,
                    }))}
                  />
                ) : (
                  <p className="ct-empty">No generations in this period.</p>
                )}
              </ContentCard>
            </div>
            <ContentCard title="Flagged output" subtitle="Latest flagged Vocal Studio generations" actions={<Flag size={16} aria-hidden="true" />}>
              {data.flaggedOutput.length === 0 ? (
                <p className="ct-empty">No flagged output.</p>
              ) : (
                <DataTable
                  columns={generationColumns.filter((column) => column.key !== 'actions')}
                  rows={data.flaggedOutput}
                  rowKey={(row) => row.id}
                  emptyTitle="No flagged output"
                  density="compact"
                />
              )}
            </ContentCard>
          </div>
        ) : null
      ) : null}

      {activeTab === 'generations' ? (
        <>
          <FilterBar
            onSubmit={() => {
              setSearch(searchDraft);
              setPage(1);
            }}
            onReset={() => {
              setSearchDraft('');
              setSearch('');
              setFeatureType('');
              setStatusFilter('');
              setFlaggedFilter('');
              setPage(1);
            }}
            actions={
              <ExportButton
                filename="studio-generations"
                columns={[
                  { key: 'reference', header: 'Reference' },
                  { key: 'userName', header: 'User' },
                  { key: 'featureType', header: 'Feature' },
                  { key: 'modelKey', header: 'Model' },
                  { key: 'status', header: 'Status' },
                  { key: 'coinCost', header: 'Coins' },
                  { key: 'createdAt', header: 'Created' },
                ]}
                rows={generations.map((row) => ({ ...row }))}
              />
            }
          >
            <label className="ct-field">
              <span>Search</span>
              <input value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder="Reference, prompt or user" />
            </label>
            <label className="ct-field">
              <span>Feature</span>
              <select value={featureType} onChange={(event) => setFeatureType(event.target.value)}>
                <option value="">All features</option>
                {GENERATION_FEATURE_OPTIONS.map((item) => (
                  <option key={item} value={item}>{item}</option>
                ))}
              </select>
            </label>
            <label className="ct-field">
              <span>Status</span>
              <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                <option value="">All statuses</option>
                {GENERATION_STATUS_OPTIONS.map((item) => (
                  <option key={item} value={item}>{item.replace(/_/g, ' ')}</option>
                ))}
              </select>
            </label>
            <label className="ct-field">
              <span>Flagged</span>
              <select value={flaggedFilter} onChange={(event) => setFlaggedFilter(event.target.value)}>
                <option value="">Any</option>
                <option value="true">Flagged only</option>
                <option value="false">Not flagged</option>
              </select>
            </label>
          </FilterBar>
          <DataTable
            columns={generationColumns}
            rows={generations}
            rowKey={(row) => row.id}
            loading={generationsQuery.isLoading || generationsQuery.isFetching}
            error={generationsQuery.isError ? describeApiError(generationsQuery.error) : null}
            onRetry={() => void generationsQuery.refetch()}
            emptyTitle="No generations found"
            caption="Vocal Studio generations"
          />
          <Pagination
            page={page}
            pageSize={pageSize}
            total={Number(generationMeta?.total ?? 0)}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            itemLabel="generations"
          />
        </>
      ) : null}

      {activeTab === 'models-pricing' ? (
        pricingQuery.isLoading ? (
          <OverviewLoading label="Loading model catalogue and prices…" />
        ) : pricingQuery.isError ? (
          <OverviewError message={describeApiError(pricingQuery.error)} onRetry={() => void pricingQuery.refetch()} />
        ) : pricing ? (
          <div style={{ display: 'grid', gap: 16 }}>
            <div className="ct-kv">
              <div><span>Reference coin value</span><strong>{pricing.coinRate ? `${coins(pricing.coinRate.coins)} = ${money(pricing.coinRate.amountMinor, pricing.coinRate.currency)}` : 'Not set'}</strong></div>
              <div><span>Distribution fee</span><strong>{coins(pricing.distributionFeeCoins)}</strong></div>
              <div><span>Active providers</span><strong>{formatNumber(pricing.models.filter((model) => model.providerStatus === 'active').length)} models</strong></div>
            </div>
            <ContentCard title="Model catalogue" subtitle="Models offered by each AI provider. Mureka is active; Suno is awaiting access.">
              <DataTable
                columns={modelColumns}
                rows={pricing.models}
                rowKey={(row) => row.id}
                emptyTitle="No models"
                density="compact"
                caption="Vocal Studio model catalogue"
              />
            </ContentCard>
            <ContentCard title="Coin pricing rules" subtitle="Prices are stored in fee rules and can be edited by admins.">
              <DataTable
                columns={feeColumns}
                rows={pricing.fees}
                rowKey={(row) => row.id}
                emptyTitle="No pricing rules"
                density="compact"
                caption="Vocal Studio coin pricing rules"
              />
            </ContentCard>
          </div>
        ) : null
      ) : null}

      {activeTab === 'voice-profiles' ? (
        voiceQuery.isLoading ? (
          <OverviewLoading label="Loading voice profiles…" />
        ) : voiceQuery.isError ? (
          <OverviewError message={describeApiError(voiceQuery.error)} onRetry={() => void voiceQuery.refetch()} />
        ) : (
          <DataTable
            columns={voiceColumns}
            rows={voiceQuery.data ?? []}
            rowKey={(row) => row.id}
            emptyTitle="No voice profiles"
            caption="Voice profiles with consent state"
          />
        )
      ) : null}

      {activeTab === 'usage-quotas' ? (
        quotasQuery.isLoading ? (
          <OverviewLoading label="Loading quotas…" />
        ) : quotasQuery.isError ? (
          <OverviewError message={describeApiError(quotasQuery.error)} onRetry={() => void quotasQuery.refetch()} />
        ) : quotasQuery.data ? (
          <div style={{ display: 'grid', gap: 16 }}>
            {quotasQuery.data.alerts.length > 0 ? (
              <ContentCard title="Provider alerts" subtitle="Inactive providers or low success rates">
                <ul style={{ margin: 0, paddingLeft: 18, color: '#a61b1b', fontSize: 13, display: 'grid', gap: 6 }}>
                  {quotasQuery.data.alerts.map((alert) => (
                    <li key={alert.providerId}>{alert.message}</li>
                  ))}
                </ul>
              </ContentCard>
            ) : null}
            <ContentCard title="Usage quotas" subtitle="Daily and monthly generation limits by scope">
              <DataTable
                columns={quotaColumns}
                rows={quotasQuery.data.items}
                rowKey={(row) => row.id}
                emptyTitle="No quotas"
                density="compact"
                caption="Vocal Studio usage quotas"
              />
            </ContentCard>
            <ContentCard title="Provider spend (30 days)" subtitle="Calls and estimated provider cost">
              <DataTable
                columns={[
                  { key: 'provider_name', header: 'Provider' },
                  { key: 'provider_status', header: 'Status', render: (row) => <ContentStatusBadge status={row.provider_status} /> },
                  { key: 'calls', header: 'Calls', align: 'right', render: (row) => formatNumber(row.calls) },
                  { key: 'success_rate', header: 'Success rate', align: 'right', render: (row) => (row.success_rate ? `${row.success_rate}%` : '—') },
                  { key: 'spend_minor', header: 'Spend', align: 'right', render: (row) => money(row.spend_minor) },
                ]}
                rows={quotasQuery.data.providerSpend}
                rowKey={(row) => row.provider_id}
                emptyTitle="No provider spend"
                density="compact"
              />
            </ContentCard>
          </div>
        ) : null
      ) : null}

      <ActionDialog
        open={Boolean(action)}
        title={action?.title ?? ''}
        description={action?.description}
        confirmLabel={action?.confirmLabel}
        tone={action?.tone}
        requireStepUp={Boolean(action?.stepUp)}
        onClose={() => setAction(null)}
        onConfirm={async ({ reason, stepUpToken }) => {
          if (!action) return;
          await actionMutation.mutateAsync({
            url: action.url,
            method: action.method ?? 'POST',
            body: { ...(action.body ?? {}), reason: reason ?? 'Action from console' },
            stepUpToken,
          });
        }}
      />

      <FormDialog
        open={Boolean(pricingEdit)}
        title={pricingEdit ? `Edit price: ${pricingEdit.name}` : 'Edit price'}
        description="Enter the new V-Coin price."
        onClose={() => setPricingEdit(null)}
        onSubmit={async (form) => {
          if (!pricingEdit) return;
          await pricingMutation.mutateAsync({
            key: pricingEdit.key,
            coinAmount: String(form.get('coinAmount') ?? ''),
            reason: String(form.get('reason') ?? ''),
          });
        }}
      >
        <label className="ct-field">
          <span>Coin price</span>
          <input name="coinAmount" type="number" min={1} defaultValue={pricingEdit?.coinAmount ?? ''} required />
        </label>
        <label className="ct-field">
          <span>Reason</span>
          <textarea name="reason" rows={2} required minLength={2} />
        </label>
      </FormDialog>

      <FormDialog
        open={Boolean(quotaEdit)}
        title={quotaEdit ? `Edit limits: ${quotaEdit.userName ?? quotaEdit.scope} · ${quotaEdit.featureType}` : 'Edit quota'}
        description="Leave a limit unchanged by keeping the current value."
        onClose={() => setQuotaEdit(null)}
        onSubmit={async (form) => {
          if (!quotaEdit) return;
          await quotaMutation.mutateAsync({
            id: quotaEdit.id,
            dailyLimit: String(form.get('dailyLimit') ?? '') || undefined,
            monthlyLimit: String(form.get('monthlyLimit') ?? '') || undefined,
            reason: String(form.get('reason') ?? ''),
          });
        }}
      >
        <label className="ct-field">
          <span>Daily limit (generations)</span>
          <input name="dailyLimit" type="number" min={1} defaultValue={quotaEdit?.dailyLimit ?? ''} />
        </label>
        <label className="ct-field">
          <span>Monthly limit (generations)</span>
          <input name="monthlyLimit" type="number" min={1} defaultValue={quotaEdit?.monthlyLimit ?? ''} />
        </label>
        <label className="ct-field">
          <span>Reason</span>
          <textarea name="reason" rows={2} required minLength={2} />
        </label>
      </FormDialog>
    </div>
  );
}
