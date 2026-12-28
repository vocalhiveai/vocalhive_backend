'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Plus, RefreshCw, Send } from 'lucide-react';
import { apiRequest, describeApiError } from '@/lib/api-client';
import { DataTable, FilterBar, Pagination, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { formatNumber, formatPercent } from '@/components/overview/format';
import { ActionDialog, FormDialog, PeopleKpi, resolveTab, usePermissions } from '@/components/people/PeopleUi';
import { ContentCard, when } from '@/components/content/ContentUi';
import { OpsTabs, OperationsStatusBadge, totalOf, useOperationsAction, useOperationsList } from './OperationsUi';

const TABS = [
  { key: 'compose', label: 'Compose' },
  { key: 'campaigns', label: 'Campaigns' },
  { key: 'templates', label: 'Templates' },
  { key: 'delivery-logs', label: 'Delivery Logs' },
] as const;

interface Overview {
  kpis: { sent7d: number; delivered7d: number; failed7d: number; pending: number; openRate: number; campaigns: number; templates: number };
}

interface Campaign {
  id: string;
  title: string;
  body: string;
  channels: string[];
  audience: { segment: string; templateKey: string | null };
  deepLink: string | null;
  status: string;
  scheduledAt: string | null;
  sentAt: string | null;
  stats: Record<string, unknown>;
  createdAt: string;
}

interface Template {
  id: string;
  key: string;
  name: string;
  channel: string;
  subject: string | null;
  body: string;
  variables: string[];
  status: string;
}

interface Delivery {
  id: string;
  campaignTitle: string | null;
  userName: string;
  userEmail: string | null;
  channel: string;
  status: string;
  failureReason: string | null;
  attempts: number;
  sentAt: string | null;
  createdAt: string;
}

interface ActionState {
  url: string;
  title: string;
  description: string;
  confirmLabel: string;
  body: Record<string, unknown>;
  tone?: 'primary' | 'danger';
  reasonMode?: 'required' | 'optional' | 'none';
}

const CHANNELS = [
  { key: 'in_app', label: 'In-app' },
  { key: 'push', label: 'Push' },
  { key: 'email', label: 'Email' },
  { key: 'sms', label: 'SMS' },
];

const SEGMENTS = [
  { key: 'all', label: 'All users' },
  { key: 'active', label: 'Active users' },
  { key: 'new_users', label: 'New users (30 days)' },
  { key: 'creators', label: 'Creators' },
  { key: 'subscribers', label: 'Subscribers' },
];

export default function Notifications() {
  const searchParams = useSearchParams();
  const activeTab = resolveTab(TABS, searchParams.get('tab'));
  const { can } = usePermissions();
  const canManage = can('operations.notifications.manage');
  const actionMutation = useOperationsAction();

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [channelFilter, setChannelFilter] = useState('');
  const [action, setAction] = useState<ActionState | null>(null);
  const [templateDialog, setTemplateDialog] = useState<{ mode: 'create' } | { mode: 'edit'; template: Template } | null>(null);
  const [testDialog, setTestDialog] = useState(false);

  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [channels, setChannels] = useState<string[]>(['in_app']);
  const [segment, setSegment] = useState('active');
  const [deepLink, setDeepLink] = useState('');
  const [templateKey, setTemplateKey] = useState('');
  const [mode, setMode] = useState<'draft' | 'now' | 'schedule'>('draft');
  const [scheduledAt, setScheduledAt] = useState('');
  const [reason, setReason] = useState('Notification campaign');

  const overview = useQuery({
    queryKey: ['operations', 'notifications', 'overview'],
    queryFn: () => apiRequest<Overview>('/operations/notifications/overview'),
  });
  const campaignsQuery = useOperationsList<Campaign>('/operations/notifications/campaigns', {
    page,
    pageSize,
    search,
    filters: { status: statusFilter },
    enabled: activeTab === 'campaigns',
  });
  const templatesQuery = useOperationsList<Template>('/operations/notifications/templates', {
    page,
    pageSize,
    search,
    filters: { channel: channelFilter, status: statusFilter },
    enabled: activeTab === 'templates',
  });
  const deliveriesQuery = useOperationsList<Delivery>('/operations/notifications/deliveries', {
    page,
    pageSize,
    search,
    filters: { status: statusFilter, channel: channelFilter },
    enabled: activeTab === 'delivery-logs',
  });

  useEffect(() => {
    setPage(1);
    setSearchDraft('');
    setSearch('');
    setStatusFilter('');
    setChannelFilter('');
  }, [activeTab]);

  function toggleChannel(key: string) {
    setChannels((previous) => (previous.includes(key) ? previous.filter((item) => item !== key) : [...previous, key]));
  }

  async function submitCompose(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      await actionMutation.mutateAsync({
        url: '/operations/notifications/campaigns',
        method: 'POST',
        body: {
          title: title.trim(),
          body: body.trim(),
          channels,
          audience: { segment },
          ...(deepLink.trim() ? { deepLink: deepLink.trim() } : {}),
          ...(templateKey.trim() ? { templateKey: templateKey.trim() } : {}),
          mode,
          ...(mode === 'schedule' && scheduledAt ? { scheduledAt: new Date(scheduledAt).toISOString() } : {}),
          reason: reason.trim(),
        },
      });
      setTitle('');
      setBody('');
      setDeepLink('');
      if (mode === 'schedule') setScheduledAt('');
    } catch {
      // The shared mutation shows the error toast.
    }
  }

  async function saveTemplate(form: FormData) {
    const variables = String(form.get('variables') ?? '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
    const payload = {
      name: String(form.get('name') ?? '').trim(),
      channel: String(form.get('channel') ?? 'in_app'),
      subject: String(form.get('subject') ?? '').trim() || undefined,
      body: String(form.get('body') ?? '').trim(),
      variables,
      status: String(form.get('status') ?? 'active'),
      reason: String(form.get('reason') ?? '').trim(),
    };
    if (templateDialog && templateDialog.mode === 'edit') {
      await actionMutation.mutateAsync({ url: `/operations/notifications/templates/${templateDialog.template.id}`, method: 'PATCH', body: payload });
      return;
    }
    await actionMutation.mutateAsync({
      url: '/operations/notifications/templates',
      method: 'POST',
      body: { ...payload, key: String(form.get('key') ?? '').trim().toLowerCase() },
    });
  }

  const campaignColumns: DataTableColumn<Campaign>[] = [
    {
      key: 'title',
      header: 'Campaign',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.title}</strong>
          <small>{row.body.slice(0, 80)}{row.body.length > 80 ? '…' : ''}</small>
        </span>
      ),
    },
    { key: 'channels', header: 'Channels', render: (row) => <span className="ct-row-actions">{row.channels.map((channel) => <span className="ops-chip" key={channel}>{channel.replace('_', '-')}</span>)}</span> },
    { key: 'audience', header: 'Audience', render: (row) => row.audience.segment.replace('_', ' ') },
    { key: 'status', header: 'Status', render: (row) => <OperationsStatusBadge status={row.status} /> },
    { key: 'scheduledAt', header: 'Schedule', render: (row) => when(row.scheduledAt) },
    { key: 'sentAt', header: 'Sent', render: (row) => when(row.sentAt) },
    { key: 'stats', header: 'Stats', render: (row) => (typeof row.stats.recipients === 'number' ? `${row.stats.recipients} recipients` : '—') },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: Campaign) => (
              <span className="ct-row-actions">
                {['draft', 'scheduled'].includes(row.status) ? (
                  <>
                    <button
                      type="button"
                      className="console-btn console-btn-secondary"
                      aria-label={`Send campaign ${row.title} now`}
                      onClick={() =>
                        setAction({
                          url: `/operations/notifications/campaigns/${row.id}/action`,
                          title: `Send ${row.title}`,
                          description: 'The campaign is queued to the selected audience now.',
                          confirmLabel: 'Send campaign',
                          body: { action: 'send' },
                        })
                      }
                    >
                      Send now
                    </button>
                    <button
                      type="button"
                      className="console-btn console-btn-secondary"
                      aria-label={`Cancel campaign ${row.title}`}
                      onClick={() =>
                        setAction({
                          url: `/operations/notifications/campaigns/${row.id}/action`,
                          title: `Cancel ${row.title}`,
                          description: 'The campaign will not be sent.',
                          confirmLabel: 'Cancel campaign',
                          body: { action: 'cancel' },
                          tone: 'danger',
                        })
                      }
                    >
                      Cancel
                    </button>
                  </>
                ) : (
                  '—'
                )}
              </span>
            ),
          },
        ]
      : []),
  ];

  const templateColumns: DataTableColumn<Template>[] = [
    {
      key: 'name',
      header: 'Template',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.name}</strong>
          <small>{row.key}</small>
        </span>
      ),
    },
    { key: 'channel', header: 'Channel', render: (row) => row.channel.replace('_', '-') },
    { key: 'subject', header: 'Subject', render: (row) => row.subject ?? '—' },
    { key: 'variables', header: 'Variables', render: (row) => (row.variables.length ? row.variables.map((item) => `{{${item}}}`).join(', ') : '—') },
    { key: 'status', header: 'Status', render: (row) => <OperationsStatusBadge status={row.status} /> },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: Template) => (
              <button type="button" className="console-btn console-btn-secondary" aria-label={`Edit template ${row.name}`} onClick={() => setTemplateDialog({ mode: 'edit', template: row })}>
                Edit
              </button>
            ),
          },
        ]
      : []),
  ];

  const deliveryColumns: DataTableColumn<Delivery>[] = [
    { key: 'createdAt', header: 'Time', render: (row) => when(row.createdAt) },
    {
      key: 'userName',
      header: 'Recipient',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.userName}</strong>
          <small>{row.userEmail ?? '—'}</small>
        </span>
      ),
    },
    { key: 'campaignTitle', header: 'Campaign', render: (row) => row.campaignTitle ?? 'Direct notification' },
    { key: 'channel', header: 'Channel', render: (row) => row.channel.replace('_', '-') },
    { key: 'status', header: 'Status', render: (row) => <OperationsStatusBadge status={row.status} /> },
    { key: 'failureReason', header: 'Failure reason', render: (row) => row.failureReason ?? '—' },
    { key: 'attempts', header: 'Attempts', align: 'right' },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: Delivery) =>
              row.status === 'failed' ? (
                <button
                  type="button"
                  className="console-btn console-btn-secondary"
                  aria-label={`Retry delivery to ${row.userName}`}
                  onClick={() =>
                    setAction({
                      url: `/operations/notifications/deliveries/${row.id}/retry`,
                      title: `Retry delivery to ${row.userName}`,
                      description: 'The delivery returns to the queue for another attempt.',
                      confirmLabel: 'Retry delivery',
                      body: {},
                      reasonMode: 'none',
                    })
                  }
                >
                  Retry
                </button>
              ) : (
                '—'
              ),
          },
        ]
      : []),
  ];

  const tabs = TABS.map((tab) => ({ ...tab, href: `/operations/notifications?tab=${tab.key}` }));

  return (
    <div className="console-page">
      <PageHead
        eyebrow="Operations · Notifications"
        title="Notifications"
        subtitle="Compose campaigns, manage templates, preview messages and review delivery logs."
        actions={
          <>
            {canManage && activeTab === 'templates' ? (
              <button type="button" className="console-btn console-btn-primary" onClick={() => setTemplateDialog({ mode: 'create' })}>
                <Plus size={14} aria-hidden="true" /> New template
              </button>
            ) : null}
            <button type="button" className="console-btn console-btn-secondary" onClick={() => void overview.refetch()}>
              <RefreshCw size={14} aria-hidden="true" /> Refresh
            </button>
          </>
        }
      />

      {overview.isLoading ? <OverviewLoading label="Loading notification overview…" /> : null}
      {overview.isError ? <OverviewError message={describeApiError(overview.error)} onRetry={() => void overview.refetch()} /> : null}
      {overview.data ? (
        <div className="ops-kpi-grid">
          <PeopleKpi label="Sent (7d)" value={formatNumber(overview.data.kpis.sent7d)} color="#0891b2" />
          <PeopleKpi label="Delivered (7d)" value={formatNumber(overview.data.kpis.delivered7d)} color="#0b815a" />
          <PeopleKpi label="Open rate" value={formatPercent(overview.data.kpis.openRate)} hint={`${formatNumber(overview.data.kpis.pending)} pending`} color="#4f46e5" />
          <PeopleKpi label="Failed (7d)" value={formatNumber(overview.data.kpis.failed7d)} color="#ec4899" />
        </div>
      ) : null}

      <OpsTabs tabs={tabs} active={activeTab} />

      {activeTab === 'compose' ? (
        <div className="ops-detail-grid">
          <ContentCard title="Compose notification" subtitle="Choose an audience, channels and delivery time.">
            <form className="ops-inline-form" onSubmit={submitCompose}>
              <label className="ct-field">
                <span>Title</span>
                <input required minLength={2} maxLength={120} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Weekend live shows" />
              </label>
              <label className="ct-field">
                <span>Body</span>
                <textarea required minLength={2} maxLength={2000} rows={5} value={body} onChange={(event) => setBody(event.target.value)} placeholder="Write the message shown to users." />
              </label>
              <div className="ops-form-grid">
                <label className="ct-field">
                  <span>Audience segment</span>
                  <select value={segment} onChange={(event) => setSegment(event.target.value)}>
                    {SEGMENTS.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
                  </select>
                </label>
                <label className="ct-field">
                  <span>Template key (optional)</span>
                  <input value={templateKey} onChange={(event) => setTemplateKey(event.target.value)} placeholder="weekend_live_shows" />
                </label>
                <label className="ct-field">
                  <span>Deep link (optional)</span>
                  <input value={deepLink} onChange={(event) => setDeepLink(event.target.value)} placeholder="/engagement/livestreams" />
                </label>
                <label className="ct-field">
                  <span>Send mode</span>
                  <select value={mode} onChange={(event) => setMode(event.target.value as 'draft' | 'now' | 'schedule')}>
                    <option value="draft">Save draft</option>
                    <option value="now">Send now</option>
                    <option value="schedule">Schedule</option>
                  </select>
                </label>
                {mode === 'schedule' ? (
                  <label className="ct-field">
                    <span>Schedule time</span>
                    <input type="datetime-local" required value={scheduledAt} onChange={(event) => setScheduledAt(event.target.value)} />
                  </label>
                ) : null}
                <label className="ct-field">
                  <span>Audit reason</span>
                  <input required minLength={2} value={reason} onChange={(event) => setReason(event.target.value)} />
                </label>
              </div>
              <fieldset className="ct-field" style={{ border: 0, padding: 0, margin: 0 }}>
                <span>Channels</span>
                <div className="ct-row-actions">
                  {CHANNELS.map((channel) => (
                    <label className="ct-checkbox-row" key={channel.key}>
                      <input type="checkbox" checked={channels.includes(channel.key)} onChange={() => toggleChannel(channel.key)} />
                      <span>{channel.label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="ct-row-actions">
                <button type="submit" className="console-btn console-btn-primary" disabled={actionMutation.isPending || channels.length === 0 || title.trim().length < 2}>
                  <Send size={14} aria-hidden="true" /> {mode === 'schedule' ? 'Schedule campaign' : mode === 'now' ? 'Send campaign' : 'Save draft'}
                </button>
                {canManage ? (
                  <button type="button" className="console-btn console-btn-secondary" onClick={() => setTestDialog(true)} disabled={title.trim().length < 2 || body.trim().length < 2}>
                    Send test email
                  </button>
                ) : null}
              </div>
            </form>
          </ContentCard>
          <ContentCard title="Live preview" subtitle="How the notification appears to the user.">
            <div className="ops-preview">
              <span className="ops-chip">{segment.replace('_', ' ')}</span>
              <strong style={{ marginTop: 12 }}>{title.trim() || 'Notification title'}</strong>
              <p>{body.trim() || 'Your notification body appears here while you type.'}</p>
              {deepLink.trim() ? <span className="ops-chip">Opens {deepLink.trim()}</span> : null}
              <div className="ct-row-actions" style={{ marginTop: 12 }}>
                {channels.map((channel) => <span className="ops-chip" key={channel}>{channel.replace('_', '-')}</span>)}
              </div>
            </div>
          </ContentCard>
        </div>
      ) : null}

      {activeTab === 'campaigns' ? (
        <ContentCard title="Campaigns" subtitle="Draft, scheduled and sent campaigns with delivery stats.">
          <FilterBar
            onSubmit={() => {
              setPage(1);
              setSearch(searchDraft.trim());
            }}
            onReset={() => {
              setSearchDraft('');
              setSearch('');
              setStatusFilter('');
              setPage(1);
            }}
            actions={
              <select className="console-select" aria-label="Campaign status" value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }}>
                <option value="">All statuses</option>
                {['draft', 'scheduled', 'sent', 'failed', 'cancelled'].map((status) => <option key={status} value={status}>{status}</option>)}
              </select>
            }
          >
            <input className="console-input" placeholder="Search campaigns…" aria-label="Search campaigns" value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} />
          </FilterBar>
          <DataTable
            columns={campaignColumns}
            rows={campaignsQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={campaignsQuery.isLoading}
            error={campaignsQuery.isError ? describeApiError(campaignsQuery.error) : null}
            onRetry={() => void campaignsQuery.refetch()}
            emptyTitle="No campaigns"
            emptyDescription="Compose a notification to create your first campaign."
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(campaignsQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="campaigns" />
        </ContentCard>
      ) : null}

      {activeTab === 'templates' ? (
        <ContentCard title="Templates" subtitle="Reusable notification text with variables.">
          <FilterBar
            onSubmit={() => {
              setPage(1);
              setSearch(searchDraft.trim());
            }}
            onReset={() => {
              setSearchDraft('');
              setSearch('');
              setStatusFilter('');
              setChannelFilter('');
              setPage(1);
            }}
            actions={
              <>
                <select className="console-select" aria-label="Template channel" value={channelFilter} onChange={(event) => { setChannelFilter(event.target.value); setPage(1); }}>
                  <option value="">All channels</option>
                  {CHANNELS.map((channel) => <option key={channel.key} value={channel.key}>{channel.label}</option>)}
                </select>
                <select className="console-select" aria-label="Template status" value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }}>
                  <option value="">All statuses</option>
                  <option value="active">Active</option>
                  <option value="disabled">Disabled</option>
                </select>
              </>
            }
          >
            <input className="console-input" placeholder="Search templates…" aria-label="Search templates" value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} />
          </FilterBar>
          <DataTable
            columns={templateColumns}
            rows={templatesQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={templatesQuery.isLoading}
            error={templatesQuery.isError ? describeApiError(templatesQuery.error) : null}
            onRetry={() => void templatesQuery.refetch()}
            emptyTitle="No templates"
            emptyDescription="Create a template to reuse notification text."
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(templatesQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="templates" />
        </ContentCard>
      ) : null}

      {activeTab === 'delivery-logs' ? (
        <ContentCard title="Delivery logs" subtitle="Provider status, failure reasons and retry for each recipient.">
          <FilterBar
            onSubmit={() => {
              setPage(1);
              setSearch(searchDraft.trim());
            }}
            onReset={() => {
              setSearchDraft('');
              setSearch('');
              setStatusFilter('');
              setChannelFilter('');
              setPage(1);
            }}
            actions={
              <>
                <select className="console-select" aria-label="Delivery channel" value={channelFilter} onChange={(event) => { setChannelFilter(event.target.value); setPage(1); }}>
                  <option value="">All channels</option>
                  {CHANNELS.map((channel) => <option key={channel.key} value={channel.key}>{channel.label}</option>)}
                </select>
                <select className="console-select" aria-label="Delivery status" value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }}>
                  <option value="">All statuses</option>
                  {['pending', 'sent', 'failed'].map((status) => <option key={status} value={status}>{status}</option>)}
                </select>
              </>
            }
          >
            <input className="console-input" placeholder="Search deliveries…" aria-label="Search deliveries" value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} />
          </FilterBar>
          <DataTable
            columns={deliveryColumns}
            rows={deliveriesQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={deliveriesQuery.isLoading}
            error={deliveriesQuery.isError ? describeApiError(deliveriesQuery.error) : null}
            onRetry={() => void deliveriesQuery.refetch()}
            emptyTitle="No delivery logs"
            emptyDescription="Delivery logs appear after a notification is queued."
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(deliveriesQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="deliveries" />
        </ContentCard>
      ) : null}

      <ActionDialog
        open={action !== null}
        title={action?.title ?? ''}
        description={action?.description}
        confirmLabel={action?.confirmLabel}
        tone={action?.tone ?? 'primary'}
        reasonMode={action?.reasonMode ?? 'required'}
        onClose={() => setAction(null)}
        onConfirm={async ({ reason: actionReason }) => {
          if (!action) return;
          await actionMutation.mutateAsync({ url: action.url, body: { ...action.body, ...(Object.keys(action.body).length > 0 ? { reason: actionReason } : {}) } });
        }}
      />

      <FormDialog
        open={templateDialog !== null}
        title={templateDialog?.mode === 'edit' ? `Edit ${templateDialog.template.name}` : 'New notification template'}
        confirmLabel={templateDialog?.mode === 'edit' ? 'Save template' : 'Create template'}
        wide
        onClose={() => setTemplateDialog(null)}
        onSubmit={async (form) => saveTemplate(form)}
      >
        {templateDialog?.mode !== 'edit' ? (
          <label className="pp-field">
            <span>Template key</span>
            <input name="key" required placeholder="weekend_live_shows" pattern="[a-z0-9_-]+" />
          </label>
        ) : null}
        <label className="pp-field">
          <span>Name</span>
          <input name="name" required defaultValue={templateDialog?.mode === 'edit' ? templateDialog.template.name : ''} />
        </label>
        <div className="ops-form-grid">
          <label className="pp-field">
            <span>Channel</span>
            <select name="channel" defaultValue={templateDialog?.mode === 'edit' ? templateDialog.template.channel : 'in_app'}>
              {CHANNELS.map((channel) => <option key={channel.key} value={channel.key}>{channel.label}</option>)}
            </select>
          </label>
          <label className="pp-field">
            <span>Status</span>
            <select name="status" defaultValue={templateDialog?.mode === 'edit' ? templateDialog.template.status : 'active'}>
              <option value="active">Active</option>
              <option value="disabled">Disabled</option>
            </select>
          </label>
        </div>
        <label className="pp-field">
          <span>Subject (email and push)</span>
          <input name="subject" defaultValue={templateDialog?.mode === 'edit' ? templateDialog.template.subject ?? '' : ''} />
        </label>
        <label className="pp-field">
          <span>Body</span>
          <textarea name="body" required rows={5} defaultValue={templateDialog?.mode === 'edit' ? templateDialog.template.body : ''} />
        </label>
        <label className="pp-field">
          <span>Variables (comma separated)</span>
          <input name="variables" defaultValue={templateDialog?.mode === 'edit' ? templateDialog.template.variables.join(', ') : ''} placeholder="name, reference" />
        </label>
        <label className="pp-field">
          <span>Reason</span>
          <input name="reason" required minLength={2} placeholder="Why this template changes" />
        </label>
      </FormDialog>

      <FormDialog
        open={testDialog}
        title="Send test notification"
        description="A test email is delivered through the mail server with the local brand mark."
        confirmLabel="Send test email"
        onClose={() => setTestDialog(false)}
        onSubmit={async (form) => {
          await actionMutation.mutateAsync({
            url: '/operations/notifications/test',
            method: 'POST',
            body: {
              email: String(form.get('email') ?? '').trim(),
              title: String(form.get('title') ?? title).trim(),
              body: String(form.get('body') ?? body).trim(),
              reason: String(form.get('reason') ?? '').trim(),
            },
          });
        }}
      >
        <label className="pp-field">
          <span>Recipient email</span>
          <input name="email" type="email" required placeholder="ada@example.test" />
        </label>
        <label className="pp-field">
          <span>Title</span>
          <input name="title" required minLength={2} defaultValue={title} />
        </label>
        <label className="pp-field">
          <span>Body</span>
          <textarea name="body" required minLength={2} rows={3} defaultValue={body} />
        </label>
        <label className="pp-field">
          <span>Reason</span>
          <input name="reason" required minLength={2} defaultValue="Test notification" />
        </label>
      </FormDialog>
    </div>
  );
}
