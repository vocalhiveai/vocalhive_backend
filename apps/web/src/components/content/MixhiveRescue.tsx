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
  type CandidateItem,
  type RescueItem,
  type RescueReviewItem,
} from './MixhiveUi';

const TABS = [
  { key: 'requests', label: 'Rescue Requests' },
  { key: 'candidates', label: 'Candidates' },
  { key: 'reviews', label: 'Reviews' },
] as const;

const RESCUE_STATUSES = ['submitted', 'matching', 'assigned', 'resolved', 'cancelled'];
const REVIEW_STATUSES = ['published', 'hidden', 'removed'];

export default function MixhiveRescue() {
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
  const [assignRequest, setAssignRequest] = useState<RescueItem | null>(null);

  const requestsQuery = useMixhiveList<RescueItem>('/mixhive/rescue', {
    page,
    pageSize,
    search,
    filters: { status: statusFilter || undefined },
    enabled: activeTab === 'requests',
  });
  const candidatesQuery = useMixhiveList<CandidateItem>('/mixhive/rescue/candidates', {
    page,
    pageSize,
    search,
    enabled: activeTab === 'candidates',
  });
  const assignmentCandidatesQuery = useMixhiveList<CandidateItem>('/mixhive/rescue/candidates', {
    page: 1,
    pageSize: 100,
    enabled: activeTab === 'requests' && canManage,
  });
  const reviewsQuery = useMixhiveList<RescueReviewItem>('/mixhive/rescue/reviews', {
    page,
    pageSize,
    search,
    filters: { status: statusFilter || undefined },
    enabled: activeTab === 'reviews',
  });

  const requestColumns: DataTableColumn<RescueItem>[] = [
    {
      key: 'reference',
      header: 'Request',
      render: (row) => (
        <span className="ov-table-main">
          <strong className="ct-mono">{row.reference}</strong>
          <small>{row.customerName} (@{row.customerHandle})</small>
        </span>
      ),
    },
    { key: 'issue', header: 'Issue', render: (row) => row.issue },
    { key: 'eventDate', header: 'Event', render: (row) => `${row.eventDate ?? '—'}${row.venue ? ` · ${row.venue}` : ''}` },
    { key: 'assignedDjName', header: 'Assigned DJ', render: (row) => row.assignedDjName ?? '—' },
    { key: 'feeMinor', header: 'Fee', align: 'right', render: (row) => (row.feeMinor ? money(row.feeMinor, row.currency) : '—') },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: RescueItem) => (
              <span className="ct-row-actions">
                {['submitted', 'matching', 'assigned'].includes(row.status) ? (
                  <button type="button" className="console-btn console-btn-primary" onClick={() => setAssignRequest(row)}>
                    Assign DJ
                  </button>
                ) : null}
                {row.status === 'submitted' ? (
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/mixhive/rescue/${row.id}/status`,
                        title: `Start matching ${row.reference}`,
                        description: 'The request moves into matching so candidates can be assigned.',
                        confirmLabel: 'Start matching',
                        method: 'PATCH',
                        body: { status: 'matching' },
                      })
                    }
                  >
                    Match
                  </button>
                ) : null}
                {row.status === 'assigned' ? (
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/mixhive/rescue/${row.id}/status`,
                        title: `Resolve ${row.reference}`,
                        description: 'The rescue is complete and the customer is notified.',
                        confirmLabel: 'Resolve request',
                        method: 'PATCH',
                        body: { status: 'resolved' },
                      })
                    }
                  >
                    Resolve
                  </button>
                ) : null}
                {!['resolved', 'cancelled'].includes(row.status) ? (
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/mixhive/rescue/${row.id}/status`,
                        title: `Cancel ${row.reference}`,
                        description: 'The rescue request is cancelled.',
                        confirmLabel: 'Cancel request',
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

  const candidateColumns: DataTableColumn<CandidateItem>[] = [
    {
      key: 'stageName',
      header: 'Candidate',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.stageName}</strong>
          <small>{row.ownerName} · {row.city ?? 'No city'}</small>
        </span>
      ),
    },
    { key: 'rating', header: 'Rating', align: 'right', render: (row) => row.rating ?? '—' },
    { key: 'totalBookings', header: 'Bookings', align: 'right' },
    { key: 'physical', header: 'Physical rate', align: 'right', render: (row) => money(row.hourlyRatePhysicalMinor, row.currency) },
    { key: 'virtual', header: 'Virtual rate', align: 'right', render: (row) => money(row.hourlyRateVirtualMinor, row.currency) },
    { key: 'verificationStatus', header: 'Verification', render: (row) => <ContentStatusBadge status={row.verificationStatus} /> },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
  ];

  const reviewColumns: DataTableColumn<RescueReviewItem>[] = [
    {
      key: 'djName',
      header: 'Rescue review',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.djName} · {row.rating}/5</strong>
          <small>{row.rescueReference} · {row.comment ?? 'No comment'}</small>
        </span>
      ),
    },
    { key: 'reviewerName', header: 'Reviewer', render: (row) => `${row.reviewerName} (@${row.reviewerHandle})` },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'createdAt', header: 'Created', render: (row) => when(row.createdAt) },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: RescueReviewItem) => (
              <span className="ct-row-actions">
                {row.status !== 'published' ? (
                  <button
                    type="button"
                    className="console-btn console-btn-primary"
                    onClick={() =>
                      setAction({
                        url: `/mixhive/rescue/reviews/${row.id}/moderate`,
                        title: 'Publish review',
                        description: 'The review becomes visible and counts toward the DJ rating.',
                        confirmLabel: 'Publish',
                        body: { action: 'publish' },
                      })
                    }
                  >
                    Publish
                  </button>
                ) : null}
                {row.status === 'published' ? (
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/mixhive/rescue/reviews/${row.id}/moderate`,
                        title: 'Hide review',
                        description: 'The review is hidden from public view.',
                        confirmLabel: 'Hide',
                        body: { action: 'hide' },
                      })
                    }
                  >
                    Hide
                  </button>
                ) : null}
                {row.status !== 'removed' ? (
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/mixhive/rescue/reviews/${row.id}/moderate`,
                        title: 'Remove review',
                        description: 'The review is marked removed and stays hidden.',
                        confirmLabel: 'Remove',
                        tone: 'danger',
                        body: { action: 'remove' },
                      })
                    }
                  >
                    Remove
                  </button>
                ) : null}
              </span>
            ),
          },
        ]
      : []),
  ];

  const statusOptions = activeTab === 'requests' ? RESCUE_STATUSES : REVIEW_STATUSES;
  const showStatus = activeTab !== 'candidates';
  const activeQuery = activeTab === 'requests' ? requestsQuery : activeTab === 'candidates' ? candidatesQuery : reviewsQuery;

  return (
    <div className="console-page" style={{ '--module-accent': '#dc2626' } as CSSProperties}>
      <PageHead
        eyebrow="Mixhive"
        title="Rescue"
        subtitle="Emergency DJ rescue requests, matching candidates and rescue reviews."
        actions={
          <button type="button" className="console-btn console-btn-secondary" onClick={() => void activeQuery.refetch()}>
            <RefreshCw size={14} aria-hidden="true" /> Refresh
          </button>
        }
      />
      <PeopleTabs basePath="/content/mixhive/rescue" tabs={TABS} />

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
          <label className="ct-field"><span>Search</span><input value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder="Request, venue, customer or DJ" /></label>
          {showStatus ? (
            <label className="ct-field">
              <span>Status</span>
              <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                <option value="">All statuses</option>
                {statusOptions.map((status) => (
                  <option key={status} value={status}>{status.replace(/_/g, ' ')}</option>
                ))}
              </select>
            </label>
          ) : null}
      </FilterBar>

      {activeTab === 'requests' ? (
        <>
          <DataTable
            columns={requestColumns}
            rows={requestsQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={requestsQuery.isLoading || requestsQuery.isFetching}
            error={requestsQuery.isError ? describeApiError(requestsQuery.error) : null}
            onRetry={() => void requestsQuery.refetch()}
            emptyTitle="No rescue requests"
            caption="Rescue requests"
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(requestsQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="requests" />
        </>
      ) : null}

      {activeTab === 'candidates' ? (
        <>
          <DataTable
            columns={candidateColumns}
            rows={candidatesQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={candidatesQuery.isLoading || candidatesQuery.isFetching}
            error={candidatesQuery.isError ? describeApiError(candidatesQuery.error) : null}
            onRetry={() => void candidatesQuery.refetch()}
            emptyTitle="No rescue candidates"
            caption="Rescue candidate DJs"
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(candidatesQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="candidates" />
        </>
      ) : null}

      {activeTab === 'reviews' ? (
        <>
          <DataTable
            columns={reviewColumns}
            rows={reviewsQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={reviewsQuery.isLoading || reviewsQuery.isFetching}
            error={reviewsQuery.isError ? describeApiError(reviewsQuery.error) : null}
            onRetry={() => void reviewsQuery.refetch()}
            emptyTitle="No rescue reviews"
            caption="Rescue reviews"
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(reviewsQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="reviews" />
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
        open={Boolean(assignRequest)}
        title={assignRequest ? `Assign DJ to ${assignRequest.reference}` : 'Assign rescue DJ'}
        description="Choose an active verified DJ and an optional rescue fee."
        onClose={() => setAssignRequest(null)}
        onSubmit={async (form) => {
          if (!assignRequest) return;
          const feeMinor = String(form.get('feeMinor') ?? '').trim();
          await actionMutation.mutateAsync({
            url: `/mixhive/rescue/${assignRequest.id}/assign`,
            body: {
              djId: String(form.get('djId') ?? ''),
              ...(feeMinor ? { feeMinor } : {}),
              reason: String(form.get('reason') ?? ''),
            },
          });
          setAssignRequest(null);
        }}
      >
        <label className="ct-field">
          <span>DJ candidate</span>
          <select name="djId" required defaultValue="">
            <option value="" disabled>Select DJ</option>
            {(assignmentCandidatesQuery.data?.items ?? []).map((dj) => (
              <option key={dj.id} value={dj.id}>{dj.stageName} · {dj.city ?? 'No city'}</option>
            ))}
          </select>
        </label>
        <label className="ct-field"><span>Fee (minor units, optional)</span><input name="feeMinor" type="number" min={0} placeholder="Leave blank for DJ physical rate" /></label>
        <label className="ct-field"><span>Reason</span><textarea name="reason" rows={2} required minLength={2} /></label>
      </FormDialog>
    </div>
  );
}
