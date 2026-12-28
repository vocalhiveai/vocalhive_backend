'use client';

import { useState, type CSSProperties } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { apiRequest, describeApiError } from '@/lib/api-client';
import { DataTable, FilterBar, Pagination, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { ActionDialog, FormDialog, PeopleTabs, resolveTab, usePermissions } from '@/components/people/PeopleUi';
import { ContentCard, ContentDrawer, ContentStatusBadge, money, when } from './ContentUi';
import {
  totalOf,
  useMixhiveAction,
  useMixhiveList,
  type ActionState,
  type ApplicationItem,
  type AvailabilityBlock,
  type AvailabilityRule,
  type DjAnalyticsData,
  type DjItem,
  type ReviewItem,
} from './MixhiveUi';

const TABS = [
  { key: 'applications', label: 'Applications' },
  { key: 'profiles', label: 'DJ Profiles' },
  { key: 'availability', label: 'Availability' },
  { key: 'reviews', label: 'Reviews' },
  { key: 'analytics', label: 'Analytics' },
] as const;

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const APPLICATION_STATUSES = ['draft', 'submitted', 'under_review', 'approved', 'rejected', 'more_info_required'];
const DJ_STATUSES = ['active', 'suspended', 'inactive'];
const VERIFICATION_STATUSES = ['pending', 'verified', 'rejected'];
const REVIEW_STATUSES = ['published', 'hidden', 'removed'];

interface AvailabilityData {
  rules: AvailabilityRule[];
  blocks: AvailabilityBlock[];
}

export default function MixhiveDjs() {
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
  const [verificationFilter, setVerificationFilter] = useState('');
  const [action, setAction] = useState<ActionState | null>(null);
  const [detail, setDetail] = useState<ApplicationItem | null>(null);
  const [ruleOpen, setRuleOpen] = useState(false);

  const applicationsQuery = useMixhiveList<ApplicationItem>('/mixhive/djs/applications', {
    page,
    pageSize,
    search,
    filters: { status: statusFilter || undefined },
    enabled: activeTab === 'applications',
  });
  const profilesQuery = useMixhiveList<DjItem>('/mixhive/djs/profiles', {
    page,
    pageSize,
    search,
    filters: { status: statusFilter || undefined, verificationStatus: verificationFilter || undefined },
    enabled: activeTab === 'profiles',
  });
  const allProfilesQuery = useMixhiveList<DjItem>('/mixhive/djs/profiles', {
    page: 1,
    pageSize: 100,
    enabled: activeTab === 'availability',
  });
  const availabilityQuery = useQuery({
    queryKey: ['content', 'mixhive', 'djs', 'availability'],
    queryFn: () => apiRequest<AvailabilityData>('/mixhive/djs/availability'),
    enabled: activeTab === 'availability',
  });
  const reviewsQuery = useMixhiveList<ReviewItem>('/mixhive/djs/reviews', {
    page,
    pageSize,
    search,
    filters: { status: statusFilter || undefined },
    enabled: activeTab === 'reviews',
  });
  const analyticsQuery = useQuery({
    queryKey: ['content', 'mixhive', 'djs', 'analytics'],
    queryFn: () => apiRequest<DjAnalyticsData>('/mixhive/djs/analytics'),
    enabled: activeTab === 'analytics',
  });

  const applicationColumns: DataTableColumn<ApplicationItem>[] = [
    {
      key: 'applicantName',
      header: 'Applicant',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.stageName ?? row.applicantName}</strong>
          <small>{row.applicantName} · @{row.applicantHandle}</small>
        </span>
      ),
    },
    { key: 'yearsExperience', header: 'Experience', align: 'right', render: (row) => (row.yearsExperience ? `${row.yearsExperience} yrs` : '—') },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'documents', header: 'Documents', render: (row) => `${row.documentUrls.length} file(s)` },
    { key: 'submittedAt', header: 'Submitted', render: (row) => when(row.submittedAt) },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => (
        <span className="ct-row-actions">
          <button type="button" className="console-btn console-btn-secondary" onClick={() => setDetail(row)}>
            View
          </button>
          {canManage && ['submitted', 'under_review', 'more_info_required'].includes(row.status) ? (
            <>
              <button
                type="button"
                className="console-btn console-btn-primary"
                onClick={() =>
                  setAction({
                    url: `/mixhive/djs/applications/${row.id}/approve`,
                    title: `Approve ${row.stageName ?? row.applicantName}`,
                    description: 'This approves the application and creates or verifies the DJ profile.',
                    confirmLabel: 'Approve DJ',
                    body: {},
                  })
                }
              >
                Approve
              </button>
              <button
                type="button"
                className="console-btn console-btn-secondary"
                onClick={() =>
                  setAction({
                    url: `/mixhive/djs/applications/${row.id}/request-info`,
                    title: 'Request more information',
                    description: 'The applicant must update the application before review continues.',
                    confirmLabel: 'Request info',
                    body: {},
                  })
                }
              >
                Request info
              </button>
              <button
                type="button"
                className="console-btn console-btn-secondary"
                onClick={() =>
                  setAction({
                    url: `/mixhive/djs/applications/${row.id}/reject`,
                    title: `Reject ${row.stageName ?? row.applicantName}`,
                    description: 'The applicant receives the rejection reason.',
                    confirmLabel: 'Reject application',
                    tone: 'danger',
                    body: {},
                  })
                }
              >
                Reject
              </button>
            </>
          ) : null}
          {canManage && ['rejected', 'more_info_required'].includes(row.status) ? (
            <button
              type="button"
              className="console-btn console-btn-secondary"
              onClick={() =>
                setAction({
                  url: `/mixhive/djs/applications/${row.id}/reopen`,
                  title: 'Reopen application',
                  description: 'The application returns to under review.',
                  confirmLabel: 'Reopen',
                  body: {},
                })
              }
            >
              Reopen
            </button>
          ) : null}
        </span>
      ),
    },
  ];

  const profileColumns: DataTableColumn<DjItem>[] = [
    {
      key: 'stageName',
      header: 'DJ',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.stageName}</strong>
          <small>{row.ownerName} · @{row.ownerHandle} · {row.city ?? 'No city'}</small>
        </span>
      ),
    },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'verificationStatus', header: 'Verification', render: (row) => <ContentStatusBadge status={row.verificationStatus} /> },
    { key: 'rating', header: 'Rating', align: 'right', render: (row) => row.rating ?? '—' },
    { key: 'totalBookings', header: 'Bookings', align: 'right' },
    { key: 'physical', header: 'Physical rate', align: 'right', render: (row) => money(row.hourlyRatePhysicalMinor, row.currency) },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: DjItem) => (
              <span className="ct-row-actions">
                {row.verificationStatus !== 'verified' ? (
                  <button
                    type="button"
                    className="console-btn console-btn-primary"
                    onClick={() =>
                      setAction({
                        url: `/mixhive/djs/profiles/${row.id}`,
                        title: `Verify ${row.stageName}`,
                        description: 'Verified DJs can receive bookings and rescue assignments.',
                        confirmLabel: 'Verify DJ',
                        method: 'PATCH',
                        body: { verificationStatus: 'verified' },
                      })
                    }
                  >
                    Verify
                  </button>
                ) : null}
                {row.status === 'active' ? (
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/mixhive/djs/profiles/${row.id}`,
                        title: `Suspend ${row.stageName}`,
                        description: 'Suspended DJs are hidden from matching and new bookings.',
                        confirmLabel: 'Suspend DJ',
                        method: 'PATCH',
                        tone: 'danger',
                        body: { status: 'suspended' },
                      })
                    }
                  >
                    Suspend
                  </button>
                ) : row.verificationStatus === 'verified' ? (
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/mixhive/djs/profiles/${row.id}`,
                        title: `Activate ${row.stageName}`,
                        description: 'This makes the DJ profile active again.',
                        confirmLabel: 'Activate DJ',
                        method: 'PATCH',
                        body: { status: 'active' },
                      })
                    }
                  >
                    Activate
                  </button>
                ) : null}
              </span>
            ),
          },
        ]
      : []),
  ];

  const ruleColumns: DataTableColumn<AvailabilityRule>[] = [
    { key: 'djName', header: 'DJ', render: (row) => <span className="ov-table-main"><strong>{row.djName}</strong><small>{row.ownerName}</small></span> },
    { key: 'dayOfWeek', header: 'Day', render: (row) => DAYS[row.dayOfWeek] ?? `Day ${row.dayOfWeek}` },
    { key: 'time', header: 'Window', render: (row) => `${row.startTime} – ${row.endTime}` },
    { key: 'isActive', header: 'Status', render: (row) => <ContentStatusBadge status={row.isActive ? 'active' : 'inactive'} /> },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: AvailabilityRule) => (
              <button
                type="button"
                className="console-btn console-btn-secondary"
                onClick={() =>
                  setAction({
                    url: `/mixhive/djs/availability/${row.id}`,
                    title: `${row.isActive ? 'Disable' : 'Enable'} ${row.djName} availability`,
                    description: 'Inactive rules are ignored by booking availability checks.',
                    confirmLabel: row.isActive ? 'Disable rule' : 'Enable rule',
                    method: 'PATCH',
                    tone: row.isActive ? 'danger' : 'primary',
                    body: { isActive: !row.isActive },
                  })
                }
              >
                {row.isActive ? 'Disable' : 'Enable'}
              </button>
            ),
          },
        ]
      : []),
  ];

  const reviewColumns: DataTableColumn<ReviewItem>[] = [
    {
      key: 'djName',
      header: 'Review',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.djName} · {row.rating}/5</strong>
          <small>{row.comment ?? 'No comment'}</small>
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
            render: (row: ReviewItem) => (
              <span className="ct-row-actions">
                {row.status !== 'published' ? (
                  <button
                    type="button"
                    className="console-btn console-btn-primary"
                    onClick={() =>
                      setAction({
                        url: `/mixhive/djs/reviews/${row.id}/moderate`,
                        title: 'Publish review',
                        description: 'The review becomes visible and counts toward the DJ rating.',
                        confirmLabel: 'Publish review',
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
                        url: `/mixhive/djs/reviews/${row.id}/moderate`,
                        title: 'Hide review',
                        description: 'Hidden reviews are removed from the public DJ rating.',
                        confirmLabel: 'Hide review',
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
                        url: `/mixhive/djs/reviews/${row.id}/moderate`,
                        title: 'Remove review',
                        description: 'Removed reviews stay hidden and are marked removed.',
                        confirmLabel: 'Remove review',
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

  const activeListQuery =
    activeTab === 'applications' ? applicationsQuery : activeTab === 'profiles' ? profilesQuery : activeTab === 'reviews' ? reviewsQuery : null;
  const showFilters = ['applications', 'profiles', 'reviews'].includes(activeTab);
  const statusOptions =
    activeTab === 'applications' ? APPLICATION_STATUSES : activeTab === 'profiles' ? DJ_STATUSES : activeTab === 'reviews' ? REVIEW_STATUSES : [];
  const analytics = analyticsQuery.data;

  return (
    <div className="console-page" style={{ '--module-accent': '#4f46e5' } as CSSProperties}>
      <PageHead
        eyebrow="Mixhive"
        title="DJs & Applications"
        subtitle="Review DJ applications, verify profiles, manage availability, moderate reviews and track performance."
        actions={
          <button type="button" className="console-btn console-btn-secondary" onClick={() => activeListQuery && void activeListQuery.refetch()}>
            <RefreshCw size={14} aria-hidden="true" /> Refresh
          </button>
        }
      />
      <PeopleTabs basePath="/content/mixhive/djs" tabs={TABS} />

      {showFilters ? (
        <FilterBar
          onSubmit={() => {
            setSearch(searchDraft);
            setPage(1);
          }}
          onReset={() => {
            setSearchDraft('');
            setSearch('');
            setStatusFilter('');
            setVerificationFilter('');
            setPage(1);
          }}
        >
          <label className="ct-field">
            <span>Search</span>
            <input value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder="DJ, applicant, email or city" />
          </label>
          <label className="ct-field">
            <span>Status</span>
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option value="">All statuses</option>
              {statusOptions.map((status) => (
                <option key={status} value={status}>{status.replace(/_/g, ' ')}</option>
              ))}
            </select>
          </label>
          {activeTab === 'profiles' ? (
            <label className="ct-field">
              <span>Verification</span>
              <select value={verificationFilter} onChange={(event) => setVerificationFilter(event.target.value)}>
                <option value="">Any verification</option>
                {VERIFICATION_STATUSES.map((status) => (
                  <option key={status} value={status}>{status}</option>
                ))}
              </select>
            </label>
          ) : null}
        </FilterBar>
      ) : null}

      {activeTab === 'applications' ? (
        <>
          <DataTable
            columns={applicationColumns}
            rows={applicationsQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={applicationsQuery.isLoading || applicationsQuery.isFetching}
            error={applicationsQuery.isError ? describeApiError(applicationsQuery.error) : null}
            onRetry={() => void applicationsQuery.refetch()}
            emptyTitle="No DJ applications"
            caption="DJ applications"
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(applicationsQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="applications" />
        </>
      ) : null}

      {activeTab === 'profiles' ? (
        <>
          <DataTable
            columns={profileColumns}
            rows={profilesQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={profilesQuery.isLoading || profilesQuery.isFetching}
            error={profilesQuery.isError ? describeApiError(profilesQuery.error) : null}
            onRetry={() => void profilesQuery.refetch()}
            emptyTitle="No DJ profiles"
            caption="DJ profiles"
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(profilesQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="DJs" />
        </>
      ) : null}

      {activeTab === 'availability' ? (
        availabilityQuery.isLoading ? (
          <OverviewLoading label="Loading DJ availability…" />
        ) : availabilityQuery.isError ? (
          <OverviewError message={describeApiError(availabilityQuery.error)} onRetry={() => void availabilityQuery.refetch()} />
        ) : availabilityQuery.data ? (
          <div style={{ display: 'grid', gap: 16 }}>
            <ContentCard
              title="Weekly availability rules"
              subtitle="Recurring windows by weekday"
              actions={
                canManage ? (
                  <button type="button" className="console-btn console-btn-primary" onClick={() => setRuleOpen(true)}>
                    Add rule
                  </button>
                ) : undefined
              }
            >
              <DataTable
                columns={ruleColumns}
                rows={availabilityQuery.data.rules}
                rowKey={(row) => row.id}
                emptyTitle="No availability rules"
                density="compact"
                caption="DJ availability rules"
              />
            </ContentCard>
            <ContentCard title="Upcoming calendar blocks" subtitle="Confirmed, paid or open bookings on the calendar">
              <DataTable
                columns={[
                  { key: 'reference', header: 'Booking', render: (row) => <span className="ct-mono">{row.reference}</span> },
                  { key: 'djName', header: 'DJ' },
                  { key: 'eventDate', header: 'Date', render: (row) => `${row.eventDate ?? '—'} ${row.startTime ? `${row.startTime}–${row.endTime ?? ''}` : ''}` },
                  { key: 'venue', header: 'Venue', render: (row) => row.venue ?? '—' },
                  { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
                ]}
                rows={availabilityQuery.data.blocks}
                rowKey={(row) => row.id}
                emptyTitle="No upcoming blocks"
                density="compact"
                caption="DJ availability blocks"
              />
            </ContentCard>
          </div>
        ) : null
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
            emptyTitle="No reviews"
            caption="DJ reviews"
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(reviewsQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="reviews" />
        </>
      ) : null}

      {activeTab === 'analytics' ? (
        analyticsQuery.isLoading ? (
          <OverviewLoading label="Loading DJ analytics…" />
        ) : analyticsQuery.isError ? (
          <OverviewError message={describeApiError(analyticsQuery.error)} onRetry={() => void analyticsQuery.refetch()} />
        ) : analytics ? (
          <div style={{ display: 'grid', gap: 16 }}>
            <div className="ct-kv">
              <div><span>DJs</span><strong>{analytics.totals.djs}</strong></div>
              <div><span>Verified</span><strong>{analytics.totals.verified}</strong></div>
              <div><span>Bookings</span><strong>{analytics.totals.bookings}</strong></div>
              <div><span>Completed value</span><strong>{money(analytics.totals.completedValueMinor)}</strong></div>
            </div>
            <ContentCard title="DJ performance" subtitle="Bookings, completed value and review count">
              <DataTable
                columns={[
                  {
                    key: 'stageName',
                    header: 'DJ',
                    render: (row) => (
                      <span className="ov-table-main">
                        <strong>{row.stageName}</strong>
                        <small>{row.ownerName}</small>
                      </span>
                    ),
                  },
                  { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
                  { key: 'rating', header: 'Rating', align: 'right' },
                  { key: 'bookingsCount', header: 'Bookings', align: 'right' },
                  { key: 'reviewsCount', header: 'Reviews', align: 'right' },
                  { key: 'completedValueMinor', header: 'Completed value', align: 'right', render: (row) => money(row.completedValueMinor) },
                ]}
                rows={analytics.items}
                rowKey={(row) => row.id}
                emptyTitle="No DJ analytics"
                density="compact"
                caption="DJ analytics"
              />
            </ContentCard>
          </div>
        ) : null
      ) : null}

      <ContentDrawer
        open={Boolean(detail)}
        title={detail?.stageName ?? detail?.applicantName ?? 'DJ application'}
        subtitle={detail ? `${detail.applicantName} · @${detail.applicantHandle}` : ''}
        onClose={() => setDetail(null)}
      >
        {detail ? (
          <div style={{ display: 'grid', gap: 16 }}>
            <dl className="ct-detail-list">
              <div><dt>Status</dt><dd><ContentStatusBadge status={detail.status} /></dd></div>
              <div><dt>Email</dt><dd>{detail.applicantEmail ?? '—'}</dd></div>
              <div><dt>Experience</dt><dd>{detail.yearsExperience ? `${detail.yearsExperience} years` : '—'}</dd></div>
              <div><dt>Bio</dt><dd>{detail.bio ?? '—'}</dd></div>
              <div><dt>Review note</dt><dd>{detail.reviewNote ?? '—'}</dd></div>
              <div><dt>Submitted</dt><dd>{when(detail.submittedAt)}</dd></div>
              <div><dt>Reviewed</dt><dd>{when(detail.reviewedAt)}</dd></div>
            </dl>
            <ContentCard title="Documents" subtitle="Signed private links">
              {detail.signedDocuments.length === 0 && !detail.signedSelfie ? (
                <p className="ct-empty">No documents uploaded.</p>
              ) : (
                <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 6, fontSize: 13 }}>
                  {detail.signedDocuments.map((doc) => (
                    <li key={doc.key}>
                      {doc.url ? <a className="ov-inline-link" href={doc.url} target="_blank" rel="noreferrer">{doc.key}</a> : doc.key}
                    </li>
                  ))}
                  {detail.signedSelfie ? (
                    <li>
                      Selfie: {detail.signedSelfie.url ? (
                        <a className="ov-inline-link" href={detail.signedSelfie.url} target="_blank" rel="noreferrer">{detail.signedSelfie.key}</a>
                      ) : detail.signedSelfie.key}
                    </li>
                  ) : null}
                </ul>
              )}
            </ContentCard>
          </div>
        ) : null}
      </ContentDrawer>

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
        open={ruleOpen}
        title="Add availability rule"
        description="Set a recurring weekly window for a DJ."
        onClose={() => setRuleOpen(false)}
        onSubmit={async (form) => {
          await actionMutation.mutateAsync({
            url: '/mixhive/djs/availability',
            body: {
              djId: String(form.get('djId') ?? ''),
              dayOfWeek: Number(form.get('dayOfWeek') ?? 5),
              startTime: String(form.get('startTime') ?? ''),
              endTime: String(form.get('endTime') ?? ''),
              isActive: true,
              reason: String(form.get('reason') ?? ''),
            },
          });
          setRuleOpen(false);
        }}
      >
        <label className="ct-field">
          <span>DJ</span>
          <select name="djId" required defaultValue="">
            <option value="" disabled>Select a DJ</option>
            {(allProfilesQuery.data?.items ?? []).map((dj) => (
              <option key={dj.id} value={dj.id}>{dj.stageName}</option>
            ))}
          </select>
        </label>
        <label className="ct-field">
          <span>Day</span>
          <select name="dayOfWeek" defaultValue={5}>
            {DAYS.map((day, index) => (
              <option key={day} value={index}>{day}</option>
            ))}
          </select>
        </label>
        <label className="ct-field"><span>Start time</span><input name="startTime" type="time" defaultValue="18:00" required /></label>
        <label className="ct-field"><span>End time</span><input name="endTime" type="time" defaultValue="23:00" required /></label>
        <label className="ct-field"><span>Reason</span><textarea name="reason" rows={2} required minLength={2} /></label>
      </FormDialog>
    </div>
  );
}
