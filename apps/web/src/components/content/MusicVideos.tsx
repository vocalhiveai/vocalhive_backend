'use client';

import { useState, type CSSProperties } from 'react';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Film, Flag, PlayCircle, RefreshCw } from 'lucide-react';
import { apiList, apiRequest, describeApiError, type ListMeta } from '@/lib/api-client';
import type { StudioVideoItem } from '@/lib/contracts';
import { DataTable, ExportButton, FilterBar, Pagination, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { formatNumber } from '@/components/overview/format';
import { ActionDialog, PeopleKpi, PeopleTabs, resolveTab, usePermissions } from '@/components/people/PeopleUi';
import { ContentStatusBadge, coins, when } from './ContentUi';

const TABS = [
  { key: 'all-videos', label: 'All Videos', view: 'all' },
  { key: 'processing', label: 'Processing', view: 'processing' },
  { key: 'published', label: 'Published', view: 'published' },
  { key: 'reported', label: 'Reported', view: 'reported' },
] as const;

type VideoMeta = ListMeta & {
  stats?: { total: number; processing: number; published: number; reported: number };
};

type ActionState = {
  url: string;
  title: string;
  description: string;
  confirmLabel: string;
  body?: Record<string, unknown>;
  tone?: 'primary' | 'danger';
};

export default function MusicVideos() {
  const searchParams = useSearchParams();
  const activeTab = resolveTab(TABS, searchParams.get('tab'));
  const view = TABS.find((tab) => tab.key === activeTab)?.view ?? 'all';
  const { can } = usePermissions();
  const canManage = can('content.music_videos.manage');
  const queryClient = useQueryClient();

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [action, setAction] = useState<ActionState | null>(null);

  const query = useQuery({
    queryKey: ['content', 'videos', view, page, pageSize, search],
    queryFn: () =>
      apiList<StudioVideoItem>('/studio/music-videos', {
        page,
        pageSize,
        search: search || undefined,
        filters: { view },
      }),
    placeholderData: (previous) => previous,
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['content', 'videos'] });
  const actionMutation = useMutation({
    mutationFn: ({ url, body }: { url: string; body: Record<string, unknown> }) => apiRequest(url, { method: 'POST', body }),
    onSuccess: () => {
      toast.success('Music video updated');
      setAction(null);
      void invalidate();
    },
  });

  const columns: DataTableColumn<StudioVideoItem>[] = [
    {
      key: 'reference',
      header: 'Video',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.reference}</strong>
          <small>{row.style ?? 'No style'} · {row.modelKey ?? 'No model'}</small>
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
    { key: 'views', header: 'Views', align: 'right', render: (row) => formatNumber(Number(row.views)) },
    {
      key: 'output',
      header: 'Preview',
      render: (row) =>
        row.previewUrl ? (
          <a className="ov-inline-link" href={row.previewUrl} target="_blank" rel="noreferrer">
            Open video
          </a>
        ) : (
          <span className="ct-pill">{row.flagged ? 'Flagged' : 'No output yet'}</span>
        ),
    },
    { key: 'createdAt', header: 'Created', render: (row) => when(row.createdAt) },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: StudioVideoItem) => (
              <span className="ct-row-actions">
                {row.status === 'completed' && !row.flagged ? (
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/studio/music-videos/${row.id}/publish`,
                        title: `Publish ${row.reference}`,
                        description: 'The video becomes visible to listeners.',
                        confirmLabel: 'Publish video',
                        body: {},
                      })
                    }
                  >
                    Publish
                  </button>
                ) : null}
                {row.status !== 'rejected' ? (
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/studio/music-videos/${row.id}/reject`,
                        title: `Reject ${row.reference}`,
                        description: 'The creator sees the rejection reason in their notifications.',
                        confirmLabel: 'Reject video',
                        tone: 'danger',
                        body: {},
                      })
                    }
                  >
                    Reject
                  </button>
                ) : null}
                {['failed', 'rejected'].includes(row.status) ? (
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/studio/music-videos/${row.id}/retry`,
                        title: `Retry ${row.reference}`,
                        description: 'The mock video provider will try to render this video again.',
                        confirmLabel: 'Retry video',
                        body: {},
                      })
                    }
                  >
                    Retry
                  </button>
                ) : null}
                <button
                  type="button"
                  className="console-btn console-btn-secondary"
                  onClick={() =>
                    setAction({
                      url: `/studio/music-videos/${row.id}/remove`,
                      title: `Remove ${row.reference}`,
                      description: 'This soft-deletes the music video from the console lists.',
                      confirmLabel: 'Remove video',
                      tone: 'danger',
                      body: {},
                    })
                  }
                >
                  Remove
                </button>
              </span>
            ),
          },
        ]
      : []),
  ];

  const meta = query.data?.meta as VideoMeta | undefined;
  const stats = meta?.stats;
  const rows = query.data?.items ?? [];

  return (
    <div className="console-page" style={{ '--module-accent': '#6d3ee8' } as CSSProperties}>
      <PageHead
        eyebrow="Content"
        title="Music Videos"
        subtitle="Review AI music videos, open signed previews and control publishing."
        actions={
          <button type="button" className="console-btn console-btn-secondary" onClick={() => void invalidate()}>
            <RefreshCw size={14} aria-hidden="true" /> Refresh
          </button>
        }
      />
      {stats ? (
        <div className="ov-kpi-grid">
          <PeopleKpi label="All videos" value={formatNumber(stats.total)} icon={Film} color="#6d3ee8" />
          <PeopleKpi label="Processing" value={formatNumber(stats.processing)} icon={RefreshCw} color="#3f62d8" />
          <PeopleKpi label="Published" value={formatNumber(stats.published)} icon={PlayCircle} color="#0b815a" />
          <PeopleKpi label="Reported" value={formatNumber(stats.reported)} icon={Flag} color="#c2410c" />
        </div>
      ) : null}
      <PeopleTabs basePath="/content/music-videos" tabs={TABS} />

      <FilterBar
        onSubmit={() => {
          setSearch(searchDraft);
          setPage(1);
        }}
        onReset={() => {
          setSearchDraft('');
          setSearch('');
          setPage(1);
        }}
        actions={
          <ExportButton
            filename="music-videos"
            columns={[
              { key: 'reference', header: 'Reference' },
              { key: 'userName', header: 'User' },
              { key: 'status', header: 'Status' },
              { key: 'coinCost', header: 'Coins' },
              { key: 'views', header: 'Views' },
            ]}
            rows={rows.map((row) => ({ ...row }))}
          />
        }
      >
        <label className="ct-field">
          <span>Search</span>
          <input value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder="Reference, style, model or user" />
        </label>
      </FilterBar>

      {query.isLoading && rows.length === 0 ? (
        <OverviewLoading label="Loading music videos…" />
      ) : query.isError ? (
        <OverviewError message={describeApiError(query.error)} onRetry={() => void query.refetch()} />
      ) : (
        <>
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(row) => row.id}
            loading={query.isLoading || query.isFetching}
            onRetry={() => void query.refetch()}
            emptyTitle="No music videos found"
            caption="Music videos"
          />
          <Pagination
            page={page}
            pageSize={pageSize}
            total={Number(meta?.total ?? 0)}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            itemLabel="videos"
          />
        </>
      )}

      <ActionDialog
        open={Boolean(action)}
        title={action?.title ?? ''}
        description={action?.description}
        confirmLabel={action?.confirmLabel}
        tone={action?.tone}
        onClose={() => setAction(null)}
        onConfirm={async ({ reason }) => {
          if (!action) return;
          await actionMutation.mutateAsync({ url: action.url, body: { reason: reason ?? 'Action from console' } });
        }}
      />
    </div>
  );
}
