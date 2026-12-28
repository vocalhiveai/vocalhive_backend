'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Ban, Flag, MessageSquare, RefreshCw, Users } from 'lucide-react';
import { apiRequest, describeApiError } from '@/lib/api-client';
import { DataTable, FilterBar, Pagination, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { formatNumber } from '@/components/overview/format';
import { ActionDialog, PeopleKpi, PeopleTabs, resolveTab, usePermissions } from '@/components/people/PeopleUi';
import { ContentDrawer, ContentStatusBadge, when } from './ContentUi';
import {
  totalOf,
  useEngagementAction,
  useEngagementList,
  type ActionState,
  type BlockItem,
  type CommentItem,
  type ConversationDetail,
  type ConversationItem,
  type GroupItem,
  type MessagingOverview,
  type SocialReportItem,
} from './EngagementUi';

const TABS = [
  { key: 'conversations', label: 'Conversations' },
  { key: 'groups', label: 'Groups' },
  { key: 'comments', label: 'Comments' },
  { key: 'reports', label: 'Reports' },
  { key: 'blocks', label: 'Blocks' },
] as const;

const CONVERSATION_STATUSES = ['active', 'restricted', 'closed'];
const COMMENT_STATUSES = ['visible', 'flagged', 'hidden', 'removed'];
const REPORT_STATUSES = ['open', 'under_review', 'resolved', 'dismissed'];
const GROUP_STATUSES = ['active', 'suspended', 'archived'];

export default function EngagementMessaging() {
  const searchParams = useSearchParams();
  const activeTab = resolveTab(TABS, searchParams.get('tab'));
  const { can } = usePermissions();
  const canManage = can('engagement.messaging.manage');
  const actionMutation = useEngagementAction();

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [action, setAction] = useState<ActionState | null>(null);
  const [conversationId, setConversationId] = useState<string | null>(null);

  useEffect(() => {
    setPage(1);
    setSearchDraft('');
    setSearch('');
    setStatusFilter('');
  }, [activeTab]);

  const overviewQuery = useQuery({
    queryKey: ['engagement', 'messaging', 'overview'],
    queryFn: () => apiRequest<MessagingOverview>('/engagement/messaging/overview'),
  });
  const conversationsQuery = useEngagementList<ConversationItem>('/engagement/messaging/conversations', {
    page,
    pageSize,
    search,
    filters: { status: activeTab === 'conversations' ? statusFilter || undefined : undefined },
    enabled: activeTab === 'conversations',
  });
  const groupsQuery = useEngagementList<GroupItem>('/engagement/messaging/groups', {
    page,
    pageSize,
    search,
    filters: { status: activeTab === 'groups' ? statusFilter || undefined : undefined },
    enabled: activeTab === 'groups',
  });
  const commentsQuery = useEngagementList<CommentItem>('/engagement/messaging/comments', {
    page,
    pageSize,
    search,
    filters: { status: activeTab === 'comments' ? statusFilter || undefined : undefined },
    enabled: activeTab === 'comments',
  });
  const reportsQuery = useEngagementList<SocialReportItem>('/engagement/messaging/reports', {
    page,
    pageSize,
    search,
    filters: { status: activeTab === 'reports' ? statusFilter || undefined : undefined },
    enabled: activeTab === 'reports',
  });
  const blocksQuery = useEngagementList<BlockItem>('/engagement/messaging/blocks', {
    page,
    pageSize,
    search,
    enabled: activeTab === 'blocks',
  });
  const detailQuery = useQuery({
    queryKey: ['engagement', 'messaging', 'conversation', conversationId],
    queryFn: () => apiRequest<ConversationDetail>(`/engagement/messaging/conversations/${conversationId}`),
    enabled: Boolean(conversationId),
  });

  const conversationColumns: DataTableColumn<ConversationItem>[] = [
    {
      key: 'participants',
      header: 'Conversation',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.userAName} ↔ {row.userBName}</strong>
          <small>@{row.userAHandle} · @{row.userBHandle}</small>
        </span>
      ),
    },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'messageCount', header: 'Messages', align: 'right', render: (row) => formatNumber(row.messageCount) },
    { key: 'flaggedCount', header: 'Flagged', align: 'right', render: (row) => formatNumber(row.flaggedCount) },
    { key: 'lastMessageAt', header: 'Last message', render: (row) => when(row.lastMessageAt) },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => (
        <span className="ct-row-actions">
          <button type="button" className="console-btn console-btn-secondary" onClick={() => setConversationId(row.id)}>
            View flagged excerpts
          </button>
          {canManage && row.status !== 'closed' ? (
            <button
              type="button"
              className="console-btn console-btn-danger"
              onClick={() =>
                setAction({
                  url: `/engagement/messaging/conversations/${row.id}/action`,
                  title: `Close conversation: ${row.userAName} ↔ ${row.userBName}`,
                  description: 'Both users can no longer send messages in this conversation.',
                  confirmLabel: 'Close conversation',
                  tone: 'danger',
                  body: { action: 'close' },
                })
              }
            >
              Close
            </button>
          ) : null}
          {canManage && row.status === 'active' ? (
            <button
              type="button"
              className="console-btn console-btn-secondary"
              onClick={() =>
                setAction({
                  url: `/engagement/messaging/conversations/${row.id}/action`,
                  title: `Restrict conversation: ${row.userAName} ↔ ${row.userBName}`,
                  description: 'Messages stay visible but sending is limited pending review.',
                  confirmLabel: 'Restrict conversation',
                  body: { action: 'restrict' },
                })
              }
            >
              Restrict
            </button>
          ) : null}
          {canManage && row.status !== 'active' ? (
            <button
              type="button"
              className="console-btn console-btn-secondary"
              onClick={() =>
                setAction({
                  url: `/engagement/messaging/conversations/${row.id}/action`,
                  title: `Reopen conversation: ${row.userAName} ↔ ${row.userBName}`,
                  description: 'The conversation becomes active again.',
                  confirmLabel: 'Reopen conversation',
                  body: { action: 'reopen' },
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

  const groupColumns: DataTableColumn<GroupItem>[] = [
    {
      key: 'name',
      header: 'Group',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.name}</strong>
          <small>{row.description ?? 'No description'}</small>
        </span>
      ),
    },
    { key: 'ownerName', header: 'Owner', render: (row) => `${row.ownerName} (@${row.ownerHandle})` },
    { key: 'memberCount', header: 'Members', align: 'right', render: (row) => formatNumber(row.memberCount) },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'createdAt', header: 'Created', render: (row) => when(row.createdAt) },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: GroupItem) => (
              <span className="ct-row-actions">
                {row.status !== 'suspended' ? (
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/engagement/messaging/groups/${row.id}`,
                        method: 'PATCH',
                        title: `Suspend ${row.name}`,
                        description: 'Members cannot post new messages while the group is suspended.',
                        confirmLabel: 'Suspend group',
                        body: { status: 'suspended' },
                      })
                    }
                  >
                    Suspend
                  </button>
                ) : null}
                {row.status !== 'active' ? (
                  <button
                    type="button"
                    className="console-btn console-btn-primary"
                    onClick={() =>
                      setAction({
                        url: `/engagement/messaging/groups/${row.id}`,
                        method: 'PATCH',
                        title: `Activate ${row.name}`,
                        description: 'The group becomes active for members again.',
                        confirmLabel: 'Activate group',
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

  const commentColumns: DataTableColumn<CommentItem>[] = [
    {
      key: 'body',
      header: 'Comment',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.body}</strong>
          <small>{row.authorName} (@{row.authorHandle}) · {row.targetType} {row.targetId.slice(0, 8)}</small>
        </span>
      ),
    },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'reportCount', header: 'Reports', align: 'right', render: (row) => formatNumber(row.reportCount) },
    { key: 'createdAt', header: 'Created', render: (row) => when(row.createdAt) },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: CommentItem) => (
              <span className="ct-row-actions">
                {row.status === 'visible' ? (
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/engagement/messaging/comments/${row.id}/moderate`,
                        title: 'Flag comment',
                        description: 'The comment enters the flagged review queue.',
                        confirmLabel: 'Flag comment',
                        body: { action: 'flag' },
                      })
                    }
                  >
                    Flag
                  </button>
                ) : null}
                {row.status !== 'hidden' && row.status !== 'removed' ? (
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/engagement/messaging/comments/${row.id}/moderate`,
                        title: 'Hide comment',
                        description: 'The comment is hidden from other users.',
                        confirmLabel: 'Hide comment',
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
                    className="console-btn console-btn-danger"
                    onClick={() =>
                      setAction({
                        url: `/engagement/messaging/comments/${row.id}/moderate`,
                        title: 'Remove comment',
                        description: 'The comment is removed from the platform.',
                        confirmLabel: 'Remove comment',
                        tone: 'danger',
                        body: { action: 'remove' },
                      })
                    }
                  >
                    Remove
                  </button>
                ) : null}
                {['flagged', 'hidden', 'removed'].includes(row.status) ? (
                  <button
                    type="button"
                    className="console-btn console-btn-primary"
                    onClick={() =>
                      setAction({
                        url: `/engagement/messaging/comments/${row.id}/moderate`,
                        title: 'Restore comment',
                        description: 'The comment becomes visible again.',
                        confirmLabel: 'Restore comment',
                        body: { action: 'restore' },
                      })
                    }
                  >
                    Restore
                  </button>
                ) : null}
              </span>
            ),
          },
        ]
      : []),
  ];

  const reportColumns: DataTableColumn<SocialReportItem>[] = [
    {
      key: 'targetExcerpt',
      header: 'Reported content',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.targetExcerpt}</strong>
          <small>{row.targetType} · {row.reason} · reported by {row.reporterName} (@{row.reporterHandle})</small>
        </span>
      ),
    },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'actionTaken', header: 'Action taken', render: (row) => row.actionTaken ?? '—' },
    { key: 'createdAt', header: 'Reported', render: (row) => when(row.createdAt) },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: SocialReportItem) => (
              <span className="ct-row-actions">
                {row.status === 'open' || row.status === 'under_review' ? (
                  <>
                    <button
                      type="button"
                      className="console-btn console-btn-secondary"
                      onClick={() =>
                        setAction({
                          url: `/engagement/messaging/reports/${row.id}/action`,
                          title: 'Warn reported user',
                          description: 'Record a warning on the report and close it.',
                          confirmLabel: 'Warn and resolve',
                          body: { action: 'warn' },
                        })
                      }
                    >
                      Warn
                    </button>
                    <button
                      type="button"
                      className="console-btn console-btn-secondary"
                      onClick={() =>
                        setAction({
                          url: `/engagement/messaging/reports/${row.id}/action`,
                          title: 'Hide reported content',
                          description: 'Hide the comment when applicable and close the report.',
                          confirmLabel: 'Hide and resolve',
                          body: { action: 'hide' },
                        })
                      }
                    >
                      Hide
                    </button>
                    <button
                      type="button"
                      className="console-btn console-btn-danger"
                      onClick={() =>
                        setAction({
                          url: `/engagement/messaging/reports/${row.id}/action`,
                          title: 'Remove reported content',
                          description: 'Remove the comment when applicable and close the report.',
                          confirmLabel: 'Remove and resolve',
                          tone: 'danger',
                          body: { action: 'remove' },
                        })
                      }
                    >
                      Remove
                    </button>
                    {row.targetType === 'comment' || row.targetType === 'user' ? (
                      <button
                        type="button"
                        className="console-btn console-btn-danger"
                        onClick={() =>
                          setAction({
                            url: `/engagement/messaging/reports/${row.id}/action`,
                            title: 'Suspend reported account',
                            description: 'Suspend the account behind the reported content and close the report.',
                            confirmLabel: 'Suspend and resolve',
                            tone: 'danger',
                            body: { action: 'suspend' },
                          })
                        }
                      >
                        Suspend
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="console-btn console-btn-secondary"
                      onClick={() =>
                        setAction({
                          url: `/engagement/messaging/reports/${row.id}/action`,
                          title: 'Dismiss report',
                          description: 'Close the report with no action.',
                          confirmLabel: 'Dismiss report',
                          body: { action: 'dismiss' },
                        })
                      }
                    >
                      Dismiss
                    </button>
                  </>
                ) : (
                  <span>{row.resolvedAt ? `Closed ${when(row.resolvedAt)}` : '—'}</span>
                )}
              </span>
            ),
          },
        ]
      : []),
  ];

  const blockColumns: DataTableColumn<BlockItem>[] = [
    {
      key: 'blockerName',
      header: 'Block',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.blockerName} blocked {row.blockedName}</strong>
          <small>@{row.blockerHandle} → @{row.blockedHandle}</small>
        </span>
      ),
    },
    { key: 'reason', header: 'Reason', render: (row) => row.reason ?? '—' },
    { key: 'createdAt', header: 'Created', render: (row) => when(row.createdAt) },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: BlockItem) => (
              <button
                type="button"
                className="console-btn console-btn-danger"
                onClick={() =>
                  setAction({
                    url: `/engagement/messaging/blocks/${row.id}`,
                    method: 'DELETE',
                    title: `Remove block: ${row.blockerName} → ${row.blockedName}`,
                    description: 'Both users can interact again after the block is removed.',
                    confirmLabel: 'Remove block',
                    tone: 'danger',
                    body: {},
                  })
                }
              >
                Remove block
              </button>
            ),
          },
        ]
      : []),
  ];

  const overview = overviewQuery.data;
  const activeList =
    activeTab === 'conversations'
      ? conversationsQuery
      : activeTab === 'groups'
        ? groupsQuery
        : activeTab === 'comments'
          ? commentsQuery
          : activeTab === 'reports'
            ? reportsQuery
            : blocksQuery;
  const statusOptions =
    activeTab === 'conversations'
      ? CONVERSATION_STATUSES
      : activeTab === 'groups'
        ? GROUP_STATUSES
        : activeTab === 'comments'
          ? COMMENT_STATUSES
          : REPORT_STATUSES;
  const showStatus = ['conversations', 'groups', 'comments', 'reports'].includes(activeTab);
  const detail = detailQuery.data;

  return (
    <div className="console-page" style={{ '--module-accent': '#ec4899' } as CSSProperties}>
      <PageHead
        eyebrow="Engagement · Messaging & Social"
        title="Messaging & Social"
        subtitle="Conversations, groups, comments, reports and blocks. Message details show only flagged or reported excerpts."
        actions={
          <button type="button" className="console-btn console-btn-secondary" onClick={() => void activeList.refetch()}>
            <RefreshCw size={14} aria-hidden="true" /> Refresh
          </button>
        }
      />
      <PeopleTabs basePath="/engagement/messaging" tabs={TABS} />

      {overviewQuery.isLoading ? (
        <OverviewLoading label="Loading messaging overview…" />
      ) : overviewQuery.isError ? (
        <OverviewError message={describeApiError(overviewQuery.error)} onRetry={() => void overviewQuery.refetch()} />
      ) : overview ? (
        <div className="ov-kpi-grid">
          <PeopleKpi label="Conversations" value={formatNumber(overview.kpis.conversations)} hint={`${formatNumber(overview.kpis.messages)} messages`} icon={MessageSquare} color="#ec4899" />
          <PeopleKpi label="Groups" value={formatNumber(overview.kpis.groups)} icon={Users} color="#8b5cf6" />
          <PeopleKpi label="Flagged comments" value={formatNumber(overview.kpis.flaggedComments)} icon={Flag} color="#f59e0b" />
          <PeopleKpi label="Open reports" value={formatNumber(overview.kpis.openReports)} hint={`${formatNumber(overview.kpis.blocks)} active blocks`} icon={Ban} color="#dc2626" />
        </div>
      ) : null}

      <FilterBar
        onSubmit={() => { setSearch(searchDraft); setPage(1); }}
        onReset={() => { setSearchDraft(''); setSearch(''); setStatusFilter(''); setPage(1); }}
      >
        <label className="ct-field"><span>Search</span><input value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder="User, group, comment or report" /></label>
        {showStatus ? (
          <label className="ct-field">
            <span>Status</span>
            <select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }}>
              <option value="">All statuses</option>
              {statusOptions.map((status) => <option key={status} value={status}>{status.replace(/_/g, ' ')}</option>)}
            </select>
          </label>
        ) : null}
      </FilterBar>

      {activeTab === 'conversations' ? (
        <>
          <DataTable
            columns={conversationColumns}
            rows={conversationsQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={conversationsQuery.isLoading || conversationsQuery.isFetching}
            error={conversationsQuery.isError ? describeApiError(conversationsQuery.error) : null}
            onRetry={() => void conversationsQuery.refetch()}
            emptyTitle="No conversations"
            caption="Conversations"
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(conversationsQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="conversations" />
        </>
      ) : null}
      {activeTab === 'groups' ? (
        <>
          <DataTable
            columns={groupColumns}
            rows={groupsQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={groupsQuery.isLoading || groupsQuery.isFetching}
            error={groupsQuery.isError ? describeApiError(groupsQuery.error) : null}
            onRetry={() => void groupsQuery.refetch()}
            emptyTitle="No groups"
            caption="Groups"
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(groupsQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="groups" />
        </>
      ) : null}
      {activeTab === 'comments' ? (
        <>
          <DataTable
            columns={commentColumns}
            rows={commentsQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={commentsQuery.isLoading || commentsQuery.isFetching}
            error={commentsQuery.isError ? describeApiError(commentsQuery.error) : null}
            onRetry={() => void commentsQuery.refetch()}
            emptyTitle="No comments"
            caption="Comments"
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(commentsQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="comments" />
        </>
      ) : null}
      {activeTab === 'reports' ? (
        <>
          <DataTable
            columns={reportColumns}
            rows={reportsQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={reportsQuery.isLoading || reportsQuery.isFetching}
            error={reportsQuery.isError ? describeApiError(reportsQuery.error) : null}
            onRetry={() => void reportsQuery.refetch()}
            emptyTitle="No social reports"
            caption="Social reports"
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(reportsQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="reports" />
        </>
      ) : null}
      {activeTab === 'blocks' ? (
        <>
          <DataTable
            columns={blockColumns}
            rows={blocksQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={blocksQuery.isLoading || blocksQuery.isFetching}
            error={blocksQuery.isError ? describeApiError(blocksQuery.error) : null}
            onRetry={() => void blocksQuery.refetch()}
            emptyTitle="No blocks"
            caption="Blocks"
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(blocksQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="blocks" />
        </>
      ) : null}

      <ContentDrawer
        open={Boolean(conversationId)}
        title="Flagged and reported excerpts"
        subtitle={detail ? `${detail.conversation.userAName} ↔ ${detail.conversation.userBName}` : 'Loading conversation'}
        onClose={() => setConversationId(null)}
      >
        {detailQuery.isLoading ? (
          <OverviewLoading label="Loading flagged excerpts…" />
        ) : detailQuery.isError ? (
          <OverviewError message={describeApiError(detailQuery.error)} onRetry={() => void detailQuery.refetch()} />
        ) : detail ? (
          <>
            <p className="pp-dialog-copy">{detail.note}</p>
            <dl className="pp-detail-grid">
              <div><dt>Status</dt><dd><ContentStatusBadge status={detail.conversation.status} /></dd></div>
              <div><dt>Total messages</dt><dd>{formatNumber(detail.conversation.messageCount)}</dd></div>
              <div><dt>Flagged count</dt><dd>{formatNumber(detail.conversation.flaggedCount)}</dd></div>
              <div><dt>Last message</dt><dd>{when(detail.conversation.lastMessageAt)}</dd></div>
            </dl>
            {detail.excerpts.length === 0 ? (
              <p className="ct-empty">No flagged or reported excerpts for this conversation.</p>
            ) : (
              <ul className="pp-activity-list">
                {detail.excerpts.map((excerpt) => (
                  <li key={`${excerpt.source}-${excerpt.id}`}>
                    <div className="ov-table-main">
                      <strong>{excerpt.excerpt}</strong>
                      <small>{excerpt.source.replace(/_/g, ' ')} · {excerpt.reason} · {when(excerpt.createdAt)}</small>
                    </div>
                    <ContentStatusBadge status={excerpt.status} />
                  </li>
                ))}
              </ul>
            )}
          </>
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
    </div>
  );
}
