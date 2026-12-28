'use client';

import { useState, type CSSProperties } from 'react';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Disc3, ListMusic, Music2, Plus, RefreshCw, ShieldCheck } from 'lucide-react';
import { apiList, apiRequest, describeApiError, type ListMeta } from '@/lib/api-client';
import type {
  LibraryAlbumItem,
  LibraryGenreItem,
  LibraryPlaylistItem,
  LibraryRightItem,
  LibraryStats,
  LibraryTrackItem,
} from '@/lib/contracts';
import { DataTable, ExportButton, FilterBar, Pagination, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { formatNumber } from '@/components/overview/format';
import { ActionDialog, FormDialog, PeopleKpi, PeopleTabs, resolveTab, usePermissions } from '@/components/people/PeopleUi';
import { ContentStatusBadge, when } from './ContentUi';

const TABS = [
  { key: 'tracks', label: 'Tracks' },
  { key: 'albums', label: 'Albums' },
  { key: 'genres', label: 'Genres' },
  { key: 'rights-ownership', label: 'Rights & Ownership' },
  { key: 'playlists', label: 'Playlists' },
] as const;

type ActionState = {
  url: string;
  title: string;
  description: string;
  confirmLabel: string;
  method?: 'POST' | 'PATCH';
  body: Record<string, unknown>;
  tone?: 'primary' | 'danger';
};

const TRACK_STATUSES = ['draft', 'published', 'unpublished', 'takedown_pending', 'taken_down', 'removed'];

export default function MusicLibrary() {
  const searchParams = useSearchParams();
  const activeTab = resolveTab(TABS, searchParams.get('tab'));
  const { can } = usePermissions();
  const canManage = can('content.music_library.manage');
  const queryClient = useQueryClient();

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [sort, setSort] = useState('newest');
  const [action, setAction] = useState<ActionState | null>(null);
  const [genreOpen, setGenreOpen] = useState(false);

  const statsQuery = useQuery({
    queryKey: ['content', 'library', 'stats'],
    queryFn: () => apiRequest<LibraryStats>('/library/stats'),
  });
  const tracksQuery = useQuery({
    queryKey: ['content', 'library', 'tracks', page, pageSize, search, statusFilter, sort],
    queryFn: () =>
      apiList<LibraryTrackItem>('/library/tracks', {
        page,
        pageSize,
        search: search || undefined,
        sort,
        filters: { status: statusFilter || undefined },
      }),
    enabled: activeTab === 'tracks',
    placeholderData: (previous) => previous,
  });
  const albumsQuery = useQuery({
    queryKey: ['content', 'library', 'albums', page, pageSize, search, statusFilter],
    queryFn: () =>
      apiList<LibraryAlbumItem>('/library/albums', {
        page,
        pageSize,
        search: search || undefined,
        filters: { status: statusFilter || undefined },
      }),
    enabled: activeTab === 'albums',
    placeholderData: (previous) => previous,
  });
  const genresQuery = useQuery({
    queryKey: ['content', 'library', 'genres', search],
    queryFn: () => apiRequest<LibraryGenreItem[]>(`/library/genres${search ? `?search=${encodeURIComponent(search)}` : ''}`),
    enabled: activeTab === 'genres',
  });
  const rightsQuery = useQuery({
    queryKey: ['content', 'library', 'rights', page, pageSize, search],
    queryFn: () => apiList<LibraryRightItem>('/library/rights', { page, pageSize, search: search || undefined }),
    enabled: activeTab === 'rights-ownership',
    placeholderData: (previous) => previous,
  });
  const playlistsQuery = useQuery({
    queryKey: ['content', 'library', 'playlists', page, pageSize, search],
    queryFn: () => apiList<LibraryPlaylistItem>('/library/playlists', { page, pageSize, search: search || undefined }),
    enabled: activeTab === 'playlists',
    placeholderData: (previous) => previous,
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['content', 'library'] });
  const actionMutation = useMutation({
    mutationFn: ({ url, method, body }: { url: string; method: 'POST' | 'PATCH'; body: Record<string, unknown> }) =>
      apiRequest(url, { method, body }),
    onSuccess: () => {
      toast.success('Music library updated');
      setAction(null);
      void invalidate();
    },
  });
  const createGenreMutation = useMutation({
    mutationFn: ({ name, reason }: { name: string; reason: string }) =>
      apiRequest('/library/genres', { method: 'POST', body: { name, reason } }),
    onSuccess: () => {
      toast.success('Genre created');
      setGenreOpen(false);
      void invalidate();
    },
  });

  const trackColumns: DataTableColumn<LibraryTrackItem>[] = [
    {
      key: 'title',
      header: 'Track',
      render: (row) => (
        <span className="ov-table-main">
          <strong>
            {row.title} {row.featured ? <span className="ct-pill">Featured</span> : null}
          </strong>
          <small>
            {row.artistName} · {row.albumTitle ?? 'Single'} · {row.genreName ?? 'No genre'}
          </small>
        </span>
      ),
    },
    {
      key: 'ownerName',
      header: 'Owner',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.ownerName}</strong>
          <small>@{row.ownerHandle}</small>
        </span>
      ),
    },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'streamCount', header: 'Streams', align: 'right', render: (row) => formatNumber(Number(row.streamCount)) },
    { key: 'durationSeconds', header: 'Duration', align: 'right', render: (row) => `${Math.floor(row.durationSeconds / 60)}:${String(row.durationSeconds % 60).padStart(2, '0')}` },
    { key: 'createdAt', header: 'Created', render: (row) => when(row.createdAt) },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: LibraryTrackItem) => (
              <span className="ct-row-actions">
                {row.status !== 'unpublished' ? (
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/library/tracks/${row.id}/unpublish`,
                        title: `Unpublish ${row.title}`,
                        description: 'The track leaves public listings until it is published again.',
                        confirmLabel: 'Unpublish track',
                        body: {},
                      })
                    }
                  >
                    Unpublish
                  </button>
                ) : null}
                {!['takedown_pending', 'taken_down'].includes(row.status) ? (
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/library/tracks/${row.id}/takedown`,
                        title: `Request takedown: ${row.title}`,
                        description: 'This opens a takedown request for review under Distribution.',
                        confirmLabel: 'Request takedown',
                        tone: 'danger',
                        body: {},
                      })
                    }
                  >
                    Takedown
                  </button>
                ) : null}
                <button
                  type="button"
                  className="console-btn console-btn-secondary"
                  onClick={() =>
                    setAction({
                      url: `/library/tracks/${row.id}`,
                      title: `${row.featured ? 'Unfeature' : 'Feature'} ${row.title}`,
                      description: 'Featured tracks appear in highlighted library rows.',
                      confirmLabel: row.featured ? 'Remove featured' : 'Mark featured',
                      method: 'PATCH',
                      body: { featured: !row.featured },
                    })
                  }
                >
                  {row.featured ? 'Unfeature' : 'Feature'}
                </button>
              </span>
            ),
          },
        ]
      : []),
  ];

  const albumColumns: DataTableColumn<LibraryAlbumItem>[] = [
    {
      key: 'title',
      header: 'Album',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.title}</strong>
          <small>{row.artistName} · {row.releaseType}</small>
        </span>
      ),
    },
    { key: 'ownerName', header: 'Owner' },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'trackCount', header: 'Tracks', align: 'right', render: (row) => formatNumber(row.trackCount) },
    { key: 'releasedAt', header: 'Released', render: (row) => when(row.releasedAt) },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: LibraryAlbumItem) => (
              <button
                type="button"
                className="console-btn console-btn-secondary"
                onClick={() =>
                  setAction({
                    url: `/library/albums/${row.id}`,
                    title: `${row.status === 'published' ? 'Unpublish' : 'Publish'} ${row.title}`,
                    description: 'Change the album status in the music library.',
                    confirmLabel: row.status === 'published' ? 'Unpublish album' : 'Publish album',
                    method: 'PATCH',
                    body: { status: row.status === 'published' ? 'unpublished' : 'published' },
                  })
                }
              >
                {row.status === 'published' ? 'Unpublish' : 'Publish'}
              </button>
            ),
          },
        ]
      : []),
  ];

  const genreColumns: DataTableColumn<LibraryGenreItem>[] = [
    {
      key: 'name',
      header: 'Genre',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.name}</strong>
          <small className="ct-mono">{row.slug}</small>
        </span>
      ),
    },
    { key: 'trackCount', header: 'Tracks', align: 'right', render: (row) => formatNumber(row.trackCount) },
    { key: 'sortOrder', header: 'Sort order', align: 'right' },
    { key: 'isActive', header: 'Status', render: (row) => <ContentStatusBadge status={row.isActive ? 'active' : 'disabled'} /> },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: LibraryGenreItem) => (
              <button
                type="button"
                className="console-btn console-btn-secondary"
                onClick={() =>
                  setAction({
                    url: `/library/genres/${row.id}`,
                    title: `${row.isActive ? 'Disable' : 'Enable'} ${row.name}`,
                    description: 'Inactive genres stay in history but are hidden from pickers.',
                    confirmLabel: row.isActive ? 'Disable genre' : 'Enable genre',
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

  const rightColumns: DataTableColumn<LibraryRightItem>[] = [
    {
      key: 'trackTitle',
      header: 'Track',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.trackTitle}</strong>
          <small>Agreement {row.agreementRef ?? '—'}</small>
        </span>
      ),
    },
    { key: 'ownerName', header: 'Rights owner' },
    { key: 'ownershipPercent', header: 'Ownership', align: 'right', render: (row) => `${row.ownershipPercent}%` },
    { key: 'rightsType', header: 'Type' },
    { key: 'verified', header: 'Verified', render: (row) => <ContentStatusBadge status={row.verified ? 'verified' : 'pending'} /> },
    { key: 'updatedAt', header: 'Updated', render: (row) => when(row.updatedAt) },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: LibraryRightItem) => (
              <button
                type="button"
                className="console-btn console-btn-secondary"
                onClick={() =>
                  setAction({
                    url: `/library/rights/${row.id}`,
                    title: `${row.verified ? 'Remove verification' : 'Verify rights'} for ${row.trackTitle}`,
                    description: 'Verified rights confirm the ownership record has been checked.',
                    confirmLabel: row.verified ? 'Unverify rights' : 'Verify rights',
                    method: 'PATCH',
                    body: { verified: !row.verified },
                  })
                }
              >
                {row.verified ? 'Unverify' : 'Verify'}
              </button>
            ),
          },
        ]
      : []),
  ];

  const playlistColumns: DataTableColumn<LibraryPlaylistItem>[] = [
    {
      key: 'name',
      header: 'Playlist',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.name}</strong>
          <small>{row.description ?? 'No description'}</small>
        </span>
      ),
    },
    { key: 'ownerName', header: 'Owner' },
    { key: 'trackCount', header: 'Tracks', align: 'right', render: (row) => formatNumber(row.trackCount) },
    { key: 'isPublic', header: 'Visibility', render: (row) => <ContentStatusBadge status={row.isPublic ? 'published' : 'draft'} /> },
    { key: 'createdAt', header: 'Created', render: (row) => when(row.createdAt) },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: LibraryPlaylistItem) => (
              <button
                type="button"
                className="console-btn console-btn-secondary"
                onClick={() =>
                  setAction({
                    url: `/library/playlists/${row.id}`,
                    title: `${row.isPublic ? 'Make private' : 'Make public'}: ${row.name}`,
                    description: 'Visibility controls who can find this playlist.',
                    confirmLabel: row.isPublic ? 'Make private' : 'Make public',
                    method: 'PATCH',
                    body: { isPublic: !row.isPublic },
                  })
                }
              >
                {row.isPublic ? 'Make private' : 'Make public'}
              </button>
            ),
          },
        ]
      : []),
  ];

  const stats = statsQuery.data;
  const meta = (tracksQuery.data?.meta ?? albumsQuery.data?.meta ?? rightsQuery.data?.meta ?? playlistsQuery.data?.meta) as ListMeta | undefined;
  const total = Number(meta?.total ?? 0);

  return (
    <div className="console-page" style={{ '--module-accent': '#0b815a' } as CSSProperties}>
      <PageHead
        eyebrow="Content"
        title="Music Library"
        subtitle="Tracks, albums, genres, rights and playlists across the platform."
        actions={
          <>
            {activeTab === 'genres' && canManage ? (
              <button type="button" className="console-btn console-btn-primary" onClick={() => setGenreOpen(true)}>
                <Plus size={14} aria-hidden="true" /> Add genre
              </button>
            ) : null}
            <button type="button" className="console-btn console-btn-secondary" onClick={() => void invalidate()}>
              <RefreshCw size={14} aria-hidden="true" /> Refresh
            </button>
          </>
        }
      />
      {stats ? (
        <div className="ov-kpi-grid">
          <PeopleKpi label="Tracks" value={formatNumber(stats.tracks)} icon={Music2} color="#0b815a" />
          <PeopleKpi label="Albums" value={formatNumber(stats.albums)} icon={Disc3} color="#3f62d8" />
          <PeopleKpi label="Streams (30d)" value={formatNumber(Number(stats.streams30d))} icon={ListMusic} color="#f59e0b" />
          <PeopleKpi label="Pending takedowns" value={formatNumber(stats.pendingTakedowns)} icon={ShieldCheck} color="#c2410c" />
        </div>
      ) : null}
      <PeopleTabs basePath="/content/music-library" tabs={TABS} />

      {activeTab !== 'genres' ? (
        <FilterBar
          onSubmit={() => {
            setSearch(searchDraft);
            setPage(1);
          }}
          onReset={() => {
            setSearchDraft('');
            setSearch('');
            setStatusFilter('');
            setSort('newest');
            setPage(1);
          }}
          actions={
            activeTab === 'tracks' ? (
              <ExportButton
                filename="music-tracks"
                columns={[
                  { key: 'title', header: 'Title' },
                  { key: 'artistName', header: 'Artist' },
                  { key: 'ownerName', header: 'Owner' },
                  { key: 'status', header: 'Status' },
                  { key: 'streamCount', header: 'Streams' },
                ]}
                rows={(tracksQuery.data?.items ?? []).map((row) => ({ ...row }))}
              />
            ) : null
          }
        >
          <label className="ct-field">
            <span>Search</span>
            <input value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder="Title, artist, owner or ISRC" />
          </label>
          {activeTab === 'tracks' || activeTab === 'albums' ? (
            <label className="ct-field">
              <span>Status</span>
              <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                <option value="">All statuses</option>
                {(activeTab === 'tracks' ? TRACK_STATUSES : ['draft', 'published', 'unpublished']).map((item) => (
                  <option key={item} value={item}>{item.replace(/_/g, ' ')}</option>
                ))}
              </select>
            </label>
          ) : null}
          {activeTab === 'tracks' ? (
            <label className="ct-field">
              <span>Sort</span>
              <select value={sort} onChange={(event) => setSort(event.target.value)}>
                <option value="newest">Newest</option>
                <option value="title">Title</option>
                <option value="streams">Most streams</option>
              </select>
            </label>
          ) : null}
        </FilterBar>
      ) : (
        <FilterBar
          onSubmit={() => setSearch(searchDraft)}
          onReset={() => {
            setSearchDraft('');
            setSearch('');
          }}
        >
          <label className="ct-field">
            <span>Search genres</span>
            <input value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder="Genre name" />
          </label>
        </FilterBar>
      )}

      {activeTab === 'tracks' ? (
        <>
          <DataTable
            columns={trackColumns}
            rows={tracksQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={tracksQuery.isLoading || tracksQuery.isFetching}
            error={tracksQuery.isError ? describeApiError(tracksQuery.error) : null}
            onRetry={() => void tracksQuery.refetch()}
            emptyTitle="No tracks found"
            caption="Music library tracks"
          />
          <Pagination page={page} pageSize={pageSize} total={total} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="tracks" />
        </>
      ) : null}

      {activeTab === 'albums' ? (
        <>
          <DataTable
            columns={albumColumns}
            rows={albumsQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={albumsQuery.isLoading || albumsQuery.isFetching}
            error={albumsQuery.isError ? describeApiError(albumsQuery.error) : null}
            onRetry={() => void albumsQuery.refetch()}
            emptyTitle="No albums found"
            caption="Music library albums"
          />
          <Pagination page={page} pageSize={pageSize} total={total} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="albums" />
        </>
      ) : null}

      {activeTab === 'genres' ? (
        genresQuery.isLoading ? (
          <OverviewLoading label="Loading genres…" />
        ) : genresQuery.isError ? (
          <OverviewError message={describeApiError(genresQuery.error)} onRetry={() => void genresQuery.refetch()} />
        ) : (
          <DataTable columns={genreColumns} rows={genresQuery.data ?? []} rowKey={(row) => row.id} emptyTitle="No genres" caption="Music library genres" />
        )
      ) : null}

      {activeTab === 'rights-ownership' ? (
        <>
          <DataTable
            columns={rightColumns}
            rows={rightsQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={rightsQuery.isLoading || rightsQuery.isFetching}
            error={rightsQuery.isError ? describeApiError(rightsQuery.error) : null}
            onRetry={() => void rightsQuery.refetch()}
            emptyTitle="No rights records"
            caption="Track rights and ownership"
          />
          <Pagination page={page} pageSize={pageSize} total={total} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="rights records" />
        </>
      ) : null}

      {activeTab === 'playlists' ? (
        <>
          <DataTable
            columns={playlistColumns}
            rows={playlistsQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={playlistsQuery.isLoading || playlistsQuery.isFetching}
            error={playlistsQuery.isError ? describeApiError(playlistsQuery.error) : null}
            onRetry={() => void playlistsQuery.refetch()}
            emptyTitle="No playlists"
            caption="Music library playlists"
          />
          <Pagination page={page} pageSize={pageSize} total={total} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="playlists" />
        </>
      ) : null}

      <ActionDialog
        open={Boolean(action)}
        title={action?.title ?? ''}
        description={action?.description}
        confirmLabel={action?.confirmLabel}
        tone={action?.tone}
        onClose={() => setAction(null)}
        onConfirm={async ({ reason }) => {
          if (!action) return;
          await actionMutation.mutateAsync({
            url: action.url,
            method: action.method ?? 'POST',
            body: { ...action.body, reason: reason ?? 'Action from console' },
          });
        }}
      />

      <FormDialog
        open={genreOpen}
        title="Add genre"
        description="A new genre becomes available in pickers right away."
        confirmLabel="Add genre"
        onClose={() => setGenreOpen(false)}
        onSubmit={async (form) => {
          await createGenreMutation.mutateAsync({
            name: String(form.get('name') ?? ''),
            reason: String(form.get('reason') ?? ''),
          });
        }}
      >
        <label className="ct-field"><span>Genre name</span><input name="name" required minLength={2} maxLength={60} /></label>
        <label className="ct-field"><span>Reason</span><textarea name="reason" rows={2} required minLength={2} /></label>
      </FormDialog>
    </div>
  );
}
