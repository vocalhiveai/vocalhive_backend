'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { RefreshCw } from 'lucide-react';
import { describeApiError } from '@/lib/api-client';
import { DataTable, FilterBar, Pagination, type DataTableColumn } from '@/components/data';
import { PageHead } from '@/components/overview/OverviewState';
import { resolveTab } from '@/components/people/PeopleUi';
import { ContentCard, when } from '@/components/content/ContentUi';
import { OpsTabs, OperationsStatusBadge, ageLabel, totalOf, useOperationsList } from './OperationsUi';

const TABS = [
  { key: 'all', label: 'All' },
  { key: 'open', label: 'Open' },
  { key: 'pending', label: 'Pending' },
  { key: 'resolved', label: 'Resolved' },
] as const;

interface Ticket {
  id: string;
  reference: string;
  userName: string;
  userEmail: string | null;
  userHandle: string;
  subject: string;
  category: string;
  priority: string;
  status: string;
  assigneeName: string | null;
  ageHours: number;
  createdAt: string;
}

export default function SupportTickets() {
  const searchParams = useSearchParams();
  const activeTab = resolveTab(TABS, searchParams.get('tab'));
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [priority, setPriority] = useState('');
  const [category, setCategory] = useState('');

  useEffect(() => {
    setPage(1);
    setSearchDraft('');
    setSearch('');
    setPriority('');
    setCategory('');
  }, [activeTab]);

  const query = useOperationsList<Ticket>('/operations/support/tickets', {
    page,
    pageSize,
    search,
    filters: {
      status: activeTab === 'all' ? undefined : activeTab,
      priority: priority || undefined,
      category: category || undefined,
    },
  });

  const columns: DataTableColumn<Ticket>[] = [
    {
      key: 'reference',
      header: 'Ticket',
      render: (row) => (
        <span className="ov-table-main">
          <Link href={`/operations/support/tickets/${row.id}`} className="ct-mono">{row.reference}</Link>
          <small>{row.subject}</small>
        </span>
      ),
    },
    {
      key: 'userName',
      header: 'User',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.userName}</strong>
          <small>@{row.userHandle} · {row.userEmail ?? 'no email'}</small>
        </span>
      ),
    },
    { key: 'category', header: 'Category', render: (row) => <span className="ops-chip">{row.category}</span> },
    { key: 'priority', header: 'Priority', render: (row) => <OperationsStatusBadge status={row.priority} /> },
    { key: 'status', header: 'Status', render: (row) => <OperationsStatusBadge status={row.status} /> },
    { key: 'assigneeName', header: 'Assignee', render: (row) => row.assigneeName ?? 'Unassigned' },
    { key: 'ageHours', header: 'Age', render: (row) => ageLabel(row.ageHours) },
    { key: 'createdAt', header: 'Created', render: (row) => when(row.createdAt) },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => (
        <Link href={`/operations/support/tickets/${row.id}`} className="console-btn console-btn-secondary" aria-label={`Open ticket ${row.reference}`}>
          Open
        </Link>
      ),
    },
  ];

  const tabs = TABS.map((tab) => ({ ...tab, href: `/operations/support/tickets?tab=${tab.key}` }));

  return (
    <div className="console-page">
      <PageHead
        eyebrow="Operations · Support Tickets"
        title="Support tickets"
        subtitle="Every customer conversation with priority, assignee and age."
        actions={
          <>
            <Link href="/operations/support" className="console-btn console-btn-secondary">Support dashboard</Link>
            <button type="button" className="console-btn console-btn-secondary" onClick={() => void query.refetch()}>
              <RefreshCw size={14} aria-hidden="true" /> Refresh
            </button>
          </>
        }
      />

      <OpsTabs tabs={tabs} active={activeTab} />

      <ContentCard title="Ticket queue" subtitle="Select a ticket to view the thread, internal notes and linked records.">
        <FilterBar
          onSubmit={() => {
            setPage(1);
            setSearch(searchDraft.trim());
          }}
          onReset={() => {
            setSearchDraft('');
            setSearch('');
            setPriority('');
            setCategory('');
            setPage(1);
          }}
          actions={
            <>
              <select className="console-select" aria-label="Priority filter" value={priority} onChange={(event) => { setPriority(event.target.value); setPage(1); }}>
                <option value="">All priorities</option>
                {['urgent', 'high', 'normal', 'low'].map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
              <select className="console-select" aria-label="Category filter" value={category} onChange={(event) => { setCategory(event.target.value); setPage(1); }}>
                <option value="">All categories</option>
                {['wallet', 'booking', 'studio', 'account', 'distribution', 'other'].map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
            </>
          }
        >
          <input className="console-input" placeholder="Search reference, subject or user…" aria-label="Search tickets" value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} />
        </FilterBar>
        <DataTable
          columns={columns}
          rows={query.data?.items ?? []}
          rowKey={(row) => row.id}
          loading={query.isLoading}
          error={query.isError ? describeApiError(query.error) : null}
          onRetry={() => void query.refetch()}
          emptyTitle="No tickets found"
          emptyDescription="No support tickets match this queue and filter set."
        />
        <Pagination page={page} pageSize={pageSize} total={totalOf(query.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="tickets" />
      </ContentCard>
    </div>
  );
}
