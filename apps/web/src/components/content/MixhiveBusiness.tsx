'use client';

import { useState, type CSSProperties } from 'react';
import { useSearchParams } from 'next/navigation';
import { RefreshCw } from 'lucide-react';
import { describeApiError } from '@/lib/api-client';
import { DataTable, FilterBar, Pagination, type DataTableColumn } from '@/components/data';
import { PageHead } from '@/components/overview/OverviewState';
import { ActionDialog, FormDialog, PeopleTabs, resolveTab, usePermissions } from '@/components/people/PeopleUi';
import { ContentStatusBadge, money, when } from './ContentUi';
import {
  totalOf,
  useMixhiveAction,
  useMixhiveList,
  type ActionState,
  type BusinessProfileItem,
  type CorporateEventItem,
  type InvoiceItem,
} from './MixhiveUi';

const TABS = [
  { key: 'profiles', label: 'Business Profiles' },
  { key: 'events', label: 'Corporate Events' },
  { key: 'invoices', label: 'Invoices' },
] as const;

const PROFILE_STATUSES = ['active', 'suspended', 'pending'];
const EVENT_STATUSES = ['draft', 'confirmed', 'completed', 'cancelled'];
const INVOICE_STATUSES = ['draft', 'issued', 'paid', 'void', 'overdue'];

export default function MixhiveBusiness() {
  const searchParams = useSearchParams();
  const activeTab = resolveTab(TABS, searchParams.get('tab'));
  const { can } = usePermissions();
  const canManage = can('content.mixhive.manage');
  const actionMutation = useMixhiveAction();

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [action, setAction] = useState<ActionState | null>(null);
  const [profileEdit, setProfileEdit] = useState<BusinessProfileItem | null>(null);
  const [eventOpen, setEventOpen] = useState(false);
  const [invoiceOpen, setInvoiceOpen] = useState(false);

  const profilesQuery = useMixhiveList<BusinessProfileItem>('/mixhive/business/profiles', {
    page,
    pageSize,
    search,
    filters: { status: statusFilter || undefined },
    enabled: activeTab === 'profiles',
  });
  const allProfilesQuery = useMixhiveList<BusinessProfileItem>('/mixhive/business/profiles', {
    page: 1,
    pageSize: 100,
    enabled: (activeTab === 'events' || activeTab === 'invoices') && canManage,
  });
  const eventsQuery = useMixhiveList<CorporateEventItem>('/mixhive/business/events', {
    page,
    pageSize,
    search,
    filters: { status: statusFilter || undefined },
    enabled: activeTab === 'events',
  });
  const eventOptionsQuery = useMixhiveList<CorporateEventItem>('/mixhive/business/events', {
    page: 1,
    pageSize: 100,
    enabled: activeTab === 'invoices' && canManage,
  });
  const invoicesQuery = useMixhiveList<InvoiceItem>('/mixhive/business/invoices', {
    page,
    pageSize,
    search,
    filters: { status: statusFilter || undefined },
    enabled: activeTab === 'invoices',
  });

  const profileColumns: DataTableColumn<BusinessProfileItem>[] = [
    {
      key: 'companyName',
      header: 'Company',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.companyName}</strong>
          <small>{row.contactName ?? 'No contact'} · {row.email ?? 'No email'}</small>
        </span>
      ),
    },
    { key: 'ownerName', header: 'Owner', render: (row) => `${row.ownerName} (${row.ownerEmail})` },
    { key: 'phone', header: 'Phone', render: (row) => row.phone ?? '—' },
    { key: 'creditTermsDays', header: 'Credit terms', align: 'right', render: (row) => `${row.creditTermsDays} days` },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: BusinessProfileItem) => (
              <button type="button" className="console-btn console-btn-secondary" onClick={() => setProfileEdit(row)}>
                Edit terms
              </button>
            ),
          },
        ]
      : []),
  ];

  const eventColumns: DataTableColumn<CorporateEventItem>[] = [
    {
      key: 'title',
      header: 'Event',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.title}</strong>
          <small>{row.businessName} · {row.description ?? 'No description'}</small>
        </span>
      ),
    },
    { key: 'eventDate', header: 'Date', render: (row) => row.eventDate ?? '—' },
    { key: 'amountMinor', header: 'Amount', align: 'right', render: (row) => (row.amountMinor ? money(row.amountMinor, row.currency) : '—') },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: CorporateEventItem) => (
              <span className="ct-row-actions">
                {row.status === 'draft' ? (
                  <button
                    type="button"
                    className="console-btn console-btn-primary"
                    onClick={() =>
                      setAction({
                        url: `/mixhive/business/events/${row.id}`,
                        title: `Confirm ${row.title}`,
                        description: 'The corporate event moves to confirmed.',
                        confirmLabel: 'Confirm event',
                        method: 'PATCH',
                        body: { status: 'confirmed' },
                      })
                    }
                  >
                    Confirm
                  </button>
                ) : null}
                {row.status === 'confirmed' ? (
                  <button
                    type="button"
                    className="console-btn console-btn-primary"
                    onClick={() =>
                      setAction({
                        url: `/mixhive/business/events/${row.id}`,
                        title: `Complete ${row.title}`,
                        description: 'The corporate event moves to completed.',
                        confirmLabel: 'Complete event',
                        method: 'PATCH',
                        body: { status: 'completed' },
                      })
                    }
                  >
                    Complete
                  </button>
                ) : null}
                {['draft', 'confirmed'].includes(row.status) ? (
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/mixhive/business/events/${row.id}`,
                        title: `Cancel ${row.title}`,
                        description: 'The corporate event is cancelled.',
                        confirmLabel: 'Cancel event',
                        method: 'PATCH',
                        tone: 'danger',
                        body: { status: 'cancelled' },
                      })
                    }
                  >
                    Cancel
                  </button>
                ) : null}
              </span>
            ),
          },
        ]
      : []),
  ];

  const invoiceColumns: DataTableColumn<InvoiceItem>[] = [
    {
      key: 'reference',
      header: 'Invoice',
      render: (row) => (
        <span className="ov-table-main">
          <strong className="ct-mono">{row.reference}</strong>
          <small>{row.businessName} · {row.issuedTo}</small>
        </span>
      ),
    },
    { key: 'amountMinor', header: 'Amount', align: 'right', render: (row) => money(row.amountMinor, row.currency) },
    { key: 'dueDate', header: 'Due', render: (row) => row.dueDate ?? '—' },
    { key: 'issuedAt', header: 'Issued', render: (row) => when(row.issuedAt) },
    { key: 'paidAt', header: 'Paid', render: (row) => when(row.paidAt) },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: InvoiceItem) => (
              <span className="ct-row-actions">
                {['draft', 'overdue'].includes(row.status) ? (
                  <button
                    type="button"
                    className="console-btn console-btn-primary"
                    onClick={() =>
                      setAction({
                        url: `/mixhive/business/invoices/${row.id}/issue`,
                        title: `Issue ${row.reference}`,
                        description: 'The invoice is issued to the business customer.',
                        confirmLabel: 'Issue invoice',
                        body: {},
                      })
                    }
                  >
                    Issue
                  </button>
                ) : null}
                {['issued', 'overdue'].includes(row.status) ? (
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/mixhive/business/invoices/${row.id}/mark-paid`,
                        title: `Mark ${row.reference} paid`,
                        description: 'The invoice is marked paid in full.',
                        confirmLabel: 'Mark paid',
                        body: {},
                      })
                    }
                  >
                    Mark paid
                  </button>
                ) : null}
                {['draft', 'issued', 'overdue'].includes(row.status) ? (
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/mixhive/business/invoices/${row.id}/void`,
                        title: `Void ${row.reference}`,
                        description: 'The invoice is void and can no longer be paid.',
                        confirmLabel: 'Void invoice',
                        tone: 'danger',
                        body: {},
                      })
                    }
                  >
                    Void
                  </button>
                ) : null}
              </span>
            ),
          },
        ]
      : []),
  ];

  const statusOptions = activeTab === 'profiles' ? PROFILE_STATUSES : activeTab === 'events' ? EVENT_STATUSES : INVOICE_STATUSES;
  const activeQuery = activeTab === 'profiles' ? profilesQuery : activeTab === 'events' ? eventsQuery : invoicesQuery;

  return (
    <div className="console-page" style={{ '--module-accent': '#0ea5e9' } as CSSProperties}>
      <PageHead
        eyebrow="Mixhive"
        title="Business"
        subtitle="Business accounts, corporate events and invoices."
        actions={
          <>
            {canManage && activeTab === 'events' ? (
              <button type="button" className="console-btn console-btn-primary" onClick={() => setEventOpen(true)}>
                New event
              </button>
            ) : null}
            {canManage && activeTab === 'invoices' ? (
              <button type="button" className="console-btn console-btn-primary" onClick={() => setInvoiceOpen(true)}>
                New invoice
              </button>
            ) : null}
            <button type="button" className="console-btn console-btn-secondary" onClick={() => void activeQuery.refetch()}>
              <RefreshCw size={14} aria-hidden="true" /> Refresh
            </button>
          </>
        }
      />
      <PeopleTabs basePath="/content/mixhive/business" tabs={TABS} />

      <FilterBar
        onSubmit={() => {
          setSearch(searchDraft);
          setPage(1);
        }}
        onReset={() => {
          setSearchDraft('');
          setSearch('');
          setStatusFilter('');
          setPage(1);
        }}
      >
        <label className="ct-field"><span>Search</span><input value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder="Company, event, invoice or customer" /></label>
        <label className="ct-field">
          <span>Status</span>
          <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
            <option value="">All statuses</option>
            {statusOptions.map((status) => (
              <option key={status} value={status}>{status.replace(/_/g, ' ')}</option>
            ))}
          </select>
        </label>
      </FilterBar>

      {activeTab === 'profiles' ? (
        <>
          <DataTable
            columns={profileColumns}
            rows={profilesQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={profilesQuery.isLoading || profilesQuery.isFetching}
            error={profilesQuery.isError ? describeApiError(profilesQuery.error) : null}
            onRetry={() => void profilesQuery.refetch()}
            emptyTitle="No business profiles"
            caption="Business profiles"
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(profilesQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="profiles" />
        </>
      ) : null}

      {activeTab === 'events' ? (
        <>
          <DataTable
            columns={eventColumns}
            rows={eventsQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={eventsQuery.isLoading || eventsQuery.isFetching}
            error={eventsQuery.isError ? describeApiError(eventsQuery.error) : null}
            onRetry={() => void eventsQuery.refetch()}
            emptyTitle="No corporate events"
            caption="Corporate events"
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(eventsQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="events" />
        </>
      ) : null}

      {activeTab === 'invoices' ? (
        <>
          <DataTable
            columns={invoiceColumns}
            rows={invoicesQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={invoicesQuery.isLoading || invoicesQuery.isFetching}
            error={invoicesQuery.isError ? describeApiError(invoicesQuery.error) : null}
            onRetry={() => void invoicesQuery.refetch()}
            emptyTitle="No invoices"
            caption="Business invoices"
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(invoicesQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="invoices" />
        </>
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
          setAction(null);
        }}
      />

      <FormDialog
        open={Boolean(profileEdit)}
        title={profileEdit ? `Edit terms: ${profileEdit.companyName}` : 'Edit business profile'}
        description="Update account status and credit terms."
        onClose={() => setProfileEdit(null)}
        onSubmit={async (form) => {
          if (!profileEdit) return;
          await actionMutation.mutateAsync({
            url: `/mixhive/business/profiles/${profileEdit.id}`,
            method: 'PATCH',
            body: {
              status: String(form.get('status') ?? profileEdit.status),
              creditTermsDays: Number(form.get('creditTermsDays') ?? profileEdit.creditTermsDays),
              reason: String(form.get('reason') ?? ''),
            },
          });
          setProfileEdit(null);
        }}
      >
        <label className="ct-field">
          <span>Status</span>
          <select name="status" defaultValue={profileEdit?.status ?? 'active'}>
            {PROFILE_STATUSES.map((status) => <option key={status} value={status}>{status}</option>)}
          </select>
        </label>
        <label className="ct-field"><span>Credit terms (days)</span><input name="creditTermsDays" type="number" min={0} max={120} defaultValue={profileEdit?.creditTermsDays ?? 14} required /></label>
        <label className="ct-field"><span>Reason</span><textarea name="reason" rows={2} required minLength={2} /></label>
      </FormDialog>

      <FormDialog
        open={eventOpen}
        title="New corporate event"
        description="Create a draft corporate event for a business profile."
        onClose={() => setEventOpen(false)}
        onSubmit={async (form) => {
          const eventDate = String(form.get('eventDate') ?? '').trim();
          const amountMinor = String(form.get('amountMinor') ?? '').trim();
          await actionMutation.mutateAsync({
            url: '/mixhive/business/events',
            body: {
              businessProfileId: String(form.get('businessProfileId') ?? ''),
              title: String(form.get('title') ?? ''),
              description: String(form.get('description') ?? '') || undefined,
              ...(eventDate ? { eventDate } : {}),
              ...(amountMinor ? { amountMinor } : {}),
              currency: 'NGN',
              reason: String(form.get('reason') ?? ''),
            },
          });
          setEventOpen(false);
        }}
      >
        <label className="ct-field">
          <span>Business profile</span>
          <select name="businessProfileId" required defaultValue="">
            <option value="" disabled>Select business</option>
            {(allProfilesQuery.data?.items ?? []).map((profile) => <option key={profile.id} value={profile.id}>{profile.companyName}</option>)}
          </select>
        </label>
        <label className="ct-field"><span>Title</span><input name="title" placeholder="Company launch party" required /></label>
        <label className="ct-field"><span>Description</span><textarea name="description" rows={2} /></label>
        <label className="ct-field"><span>Event date</span><input name="eventDate" type="date" /></label>
        <label className="ct-field"><span>Amount (minor units)</span><input name="amountMinor" type="number" min={0} placeholder="5500000" /></label>
        <label className="ct-field"><span>Reason</span><textarea name="reason" rows={2} required minLength={2} /></label>
      </FormDialog>

      <FormDialog
        open={invoiceOpen}
        title="New invoice"
        description="Create a draft invoice for a business profile."
        onClose={() => setInvoiceOpen(false)}
        onSubmit={async (form) => {
          const corporateEventId = String(form.get('corporateEventId') ?? '').trim();
          const dueDate = String(form.get('dueDate') ?? '').trim();
          await actionMutation.mutateAsync({
            url: '/mixhive/business/invoices',
            body: {
              businessProfileId: String(form.get('businessProfileId') ?? ''),
              ...(corporateEventId ? { corporateEventId } : {}),
              issuedTo: String(form.get('issuedTo') ?? ''),
              amountMinor: String(form.get('amountMinor') ?? ''),
              currency: String(form.get('currency') ?? 'NGN').toUpperCase(),
              ...(dueDate ? { dueDate } : {}),
              reason: String(form.get('reason') ?? ''),
            },
          });
          setInvoiceOpen(false);
        }}
      >
        <label className="ct-field">
          <span>Business profile</span>
          <select name="businessProfileId" required defaultValue="">
            <option value="" disabled>Select business</option>
            {(allProfilesQuery.data?.items ?? []).map((profile) => <option key={profile.id} value={profile.id}>{profile.companyName}</option>)}
          </select>
        </label>
        <label className="ct-field">
          <span>Corporate event (optional)</span>
          <select name="corporateEventId" defaultValue="">
            <option value="">No linked event</option>
            {(eventOptionsQuery.data?.items ?? []).map((event) => <option key={event.id} value={event.id}>{event.title}</option>)}
          </select>
        </label>
        <label className="ct-field"><span>Issued to</span><input name="issuedTo" placeholder="Sample Events Ltd" required /></label>
        <label className="ct-field"><span>Amount (minor units)</span><input name="amountMinor" type="number" min={1} placeholder="5500000" required /></label>
        <label className="ct-field"><span>Currency</span><input name="currency" defaultValue="NGN" maxLength={3} required /></label>
        <label className="ct-field"><span>Due date</span><input name="dueDate" type="date" /></label>
        <label className="ct-field"><span>Reason</span><textarea name="reason" rows={2} required minLength={2} /></label>
      </FormDialog>
    </div>
  );
}
