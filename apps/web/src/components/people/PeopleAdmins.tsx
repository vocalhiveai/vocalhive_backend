'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { MailPlus, RefreshCw, ShieldAlert, UserCog, Users } from 'lucide-react';
import { apiList, apiRequest, describeApiError, type ListMeta } from '@/lib/api-client';
import { DataTable, ExportButton, FilterBar, Pagination, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { formatDateTime, formatDay } from '@/components/overview/format';
import {
  ActionDialog,
  FormDialog,
  PeopleKpi,
  PeopleStatusBadge,
  PeopleTabs,
  PersonCell,
  resolveTab,
  usePermissions,
} from './PeopleUi';

const TABS = [
  { key: 'staff', label: 'Staff' },
  { key: 'invitations', label: 'Invitations' },
  { key: 'activity', label: 'Activity' },
] as const;

interface RoleItem {
  id: string;
  key: string;
  name: string;
  isSystem: boolean;
  userCount: number;
}

interface AdminItem {
  id: string;
  fullName: string;
  email: string;
  status: string;
  lastLoginAt: string | null;
  createdAt: string;
  roles: Array<{ id: string; key: string; name: string }>;
}

interface InvitationItem {
  id: string;
  email: string;
  roleId: string;
  role: { id: string; key: string; name: string } | null;
  status: string;
  expiresAt: string;
  acceptedAt: string | null;
  createdAt: string;
}

interface AdminActivityItem {
  id: string;
  action: string;
  module: string | null;
  targetType: string | null;
  targetId: string | null;
  ip: string | null;
  createdAt: string;
}

interface AdminsMeta extends ListMeta {
  stats?: { total: number; active: number; suspended: number; pendingInvitations: number };
}

type DialogState =
  | { kind: 'status'; admin: AdminItem }
  | { kind: 'invitation'; action: 'resend' | 'revoke'; invitation: InvitationItem }
  | null;

export default function PeopleAdmins() {
  const searchParams = useSearchParams();
  const activeTab = resolveTab(TABS, searchParams.get('tab'));
  const activityAdminId = searchParams.get('adminId');
  const { can } = usePermissions();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [invitationPage, setInvitationPage] = useState(1);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [dialog, setDialog] = useState<DialogState>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [roleDialog, setRoleDialog] = useState<AdminItem | null>(null);
  const [selectedAdminId, setSelectedAdminId] = useState(activityAdminId ?? '');
  const [activityPage, setActivityPage] = useState(1);

  useEffect(() => {
    setPage(1);
  }, [activeTab]);

  useEffect(() => {
    if (activityAdminId) setSelectedAdminId(activityAdminId);
  }, [activityAdminId]);

  const rolesQuery = useQuery({
    queryKey: ['iam', 'roles'],
    queryFn: () => apiRequest<RoleItem[]>('/roles'),
  });
  const roles = rolesQuery.data ?? [];

  const needsAllAdmins = activeTab !== 'staff';
  const adminsPage = needsAllAdmins ? 1 : page;
  const adminsPageSize = needsAllAdmins ? 100 : pageSize;
  const adminsSearch = needsAllAdmins ? '' : search;

  const adminsQuery = useQuery({
    queryKey: ['iam', 'admins', adminsPage, adminsPageSize, adminsSearch],
    queryFn: () =>
      apiList<AdminItem>('/admins', {
        page: adminsPage,
        pageSize: adminsPageSize,
        search: adminsSearch || undefined,
      }),
    placeholderData: (previous) => previous,
  });

  const invitationsQuery = useQuery({
    queryKey: ['iam', 'invitations', invitationPage, pageSize],
    queryFn: () => apiList<InvitationItem>('/admins/invitations', { page: invitationPage, pageSize }),
    enabled: activeTab === 'invitations',
    placeholderData: (previous) => previous,
  });

  const activityQuery = useQuery({
    queryKey: ['iam', 'admin-activity', selectedAdminId, activityPage],
    queryFn: () => apiList<AdminActivityItem>(`/admins/${selectedAdminId}/activity`, { page: activityPage, pageSize: 20 }),
    enabled: activeTab === 'activity' && selectedAdminId.length > 0,
    placeholderData: (previous) => previous,
  });

  useEffect(() => {
    if (!selectedAdminId && adminsQuery.data?.items[0]) {
      setSelectedAdminId(adminsQuery.data.items[0].id);
    }
  }, [adminsQuery.data, selectedAdminId]);

  async function stepUpToken(password: string): Promise<string> {
    const step = await apiRequest<{ stepUpToken: string }>('/auth/step-up', { method: 'POST', body: { password } });
    return step.stepUpToken;
  }

  const adminsData = adminsQuery.data;
  const adminsMeta = adminsData?.meta as AdminsMeta | undefined;
  const stats = adminsMeta?.stats ?? { total: 0, active: 0, suspended: 0, pendingInvitations: 0 };
  const canManage = can('people.admins.manage');
  const invitationList = invitationsQuery.data;
  const invitationMeta = invitationList?.meta;

  const staffColumns: DataTableColumn<AdminItem>[] = [
    {
      key: 'fullName',
      header: 'Staff member',
      sortable: true,
      render: (row) => (
        <PersonCell name={row.fullName} handle={row.email.split('@')[0] ?? row.email} />
      ),
    },
    {
      key: 'email',
      header: 'Email',
      render: (row) => <span className="ov-table-main"><strong>{row.email}</strong><small>Joined {formatDateTime(row.createdAt)}</small></span>,
    },
    {
      key: 'roles',
      header: 'Role',
      width: '160px',
      render: (row) => (
        <span className="pp-chips">
          {row.roles.length > 0
            ? row.roles.map((role) => <span key={role.id} className="pp-wallet-chip">{role.name}</span>)
            : <span className="pp-muted">No role</span>}
        </span>
      ),
    },
    { key: 'status', header: 'Status', width: '110px', render: (row) => <PeopleStatusBadge status={row.status} /> },
    {
      key: 'lastLoginAt',
      header: 'Last login',
      width: '160px',
      render: (row) => <span className="ov-mono">{row.lastLoginAt ? formatDateTime(row.lastLoginAt) : 'Never'}</span>,
    },
    {
      key: 'actions',
      header: 'Actions',
      width: '280px',
      align: 'right',
      render: (row) => (
        <div className="pp-actions">
          <Link href={`/people/admins?tab=activity&adminId=${row.id}`} className="pp-action-btn">
            Activity
          </Link>
          {canManage ? (
            <>
              <button type="button" className="pp-action-btn" onClick={() => setRoleDialog(row)}>
                Change role
              </button>
              <button
                type="button"
                className={`pp-action-btn ${row.status === 'suspended' ? '' : 'is-danger'}`}
                onClick={() => setDialog({ kind: 'status', admin: row })}
              >
                {row.status === 'suspended' ? 'Reactivate' : 'Suspend'}
              </button>
            </>
          ) : null}
        </div>
      ),
    },
  ];

  const invitationColumns: DataTableColumn<InvitationItem>[] = [
    { key: 'email', header: 'Email', render: (row) => <strong>{row.email}</strong> },
    { key: 'role', header: 'Role', render: (row) => row.role?.name ?? '—' },
    { key: 'status', header: 'Status', render: (row) => <PeopleStatusBadge status={row.status} /> },
    { key: 'expiresAt', header: 'Expires', render: (row) => <span className="ov-mono">{formatDateTime(row.expiresAt)}</span> },
    { key: 'createdAt', header: 'Invited', render: (row) => <span className="ov-mono">{formatDateTime(row.createdAt)}</span> },
    {
      key: 'actions',
      header: 'Actions',
      width: '170px',
      align: 'right',
      render: (row) =>
        canManage && row.status === 'pending' ? (
          <div className="pp-actions">
            <button
              type="button"
              className="pp-action-btn"
              onClick={() => setDialog({ kind: 'invitation', action: 'resend', invitation: row })}
            >
              Resend
            </button>
            <button
              type="button"
              className="pp-action-btn is-danger"
              onClick={() => setDialog({ kind: 'invitation', action: 'revoke', invitation: row })}
            >
              Revoke
            </button>
          </div>
        ) : (
          <span className="pp-muted">{row.acceptedAt ? `Accepted ${formatDay(row.acceptedAt.slice(0, 10))}` : '—'}</span>
        ),
    },
  ];

  const activityColumns: DataTableColumn<AdminActivityItem>[] = [
    { key: 'createdAt', header: 'Time', width: '170px', render: (row) => <span className="ov-mono">{formatDateTime(row.createdAt)}</span> },
    { key: 'action', header: 'Action', render: (row) => <strong>{row.action}</strong> },
    { key: 'module', header: 'Module', width: '110px', render: (row) => row.module ?? '—' },
    {
      key: 'target',
      header: 'Target',
      render: (row) => (row.targetType ? `${row.targetType}${row.targetId ? ` · ${row.targetId}` : ''}` : '—'),
    },
    { key: 'ip', header: 'IP', width: '130px', render: (row) => <span className="ov-mono">{row.ip ?? '—'}</span> },
  ];

  const exportRows = (activeTab === 'invitations' ? invitationList?.items ?? [] : adminsData?.items ?? []).map((row) => {
    if (activeTab === 'invitations') {
      const invitation = row as InvitationItem;
      return {
        email: invitation.email,
        role: invitation.role?.name ?? '',
        status: invitation.status,
        expiresAt: invitation.expiresAt,
        createdAt: invitation.createdAt,
      };
    }
    const admin = row as AdminItem;
    return {
      fullName: admin.fullName,
      email: admin.email,
      roles: admin.roles.map((role) => role.name).join('; '),
      status: admin.status,
      lastLoginAt: admin.lastLoginAt ?? '',
    };
  });

  return (
    <div className="console-page" style={{ '--module-accent': '#6d3ee8' } as CSSProperties}>
      <PageHead
        eyebrow="People & Access"
        title="Admin & Staff"
        subtitle="Invite staff, assign roles, suspend accounts and review admin activity."
        actions={
          <>
            <button
              type="button"
              className="console-btn console-btn-secondary"
              onClick={() => {
                void adminsQuery.refetch();
                void invitationsQuery.refetch();
                void activityQuery.refetch();
              }}
              disabled={adminsQuery.isFetching || invitationsQuery.isFetching || activityQuery.isFetching}
            >
              <RefreshCw size={14} aria-hidden="true" /> {adminsQuery.isFetching ? 'Refreshing…' : 'Refresh'}
            </button>
            <ExportButton
              filename={activeTab === 'invitations' ? 'admin-invitations.csv' : 'admin-staff.csv'}
              columns={
                activeTab === 'invitations'
                  ? [
                      { key: 'email', header: 'Email' },
                      { key: 'role', header: 'Role' },
                      { key: 'status', header: 'Status' },
                      { key: 'expiresAt', header: 'Expires' },
                      { key: 'createdAt', header: 'Invited' },
                    ]
                  : [
                      { key: 'fullName', header: 'Name' },
                      { key: 'email', header: 'Email' },
                      { key: 'roles', header: 'Roles' },
                      { key: 'status', header: 'Status' },
                      { key: 'lastLoginAt', header: 'Last login' },
                    ]
              }
              rows={exportRows}
              disabled={activeTab === 'activity'}
            />
            {canManage ? (
              <button type="button" className="console-btn console-btn-primary" onClick={() => setInviteOpen(true)}>
                <MailPlus size={14} aria-hidden="true" /> Invite admin
              </button>
            ) : null}
          </>
        }
      />
      <PeopleTabs basePath="/people/admins" tabs={TABS} />

      <section className="ov-kpi-grid ov-kpi-grid-small" aria-label="Staff indicators">
        <PeopleKpi label="Staff" value={String(stats.total)} icon={Users} color="#6d3ee8" hint={`${stats.active} active`} />
        <PeopleKpi label="Active invitations" value={String(stats.pendingInvitations)} icon={UserCog} color="#2f5be0" hint="Pending acceptance" />
        <PeopleKpi label="Suspended" value={String(stats.suspended)} icon={ShieldAlert} color="#d92d2d" hint="Cannot sign in" />
      </section>

      {activeTab === 'staff' ? (
        <>
          <FilterBar
            label="Staff filters"
            onSubmit={() => {
              setSearch(searchDraft.trim());
              setPage(1);
            }}
            onReset={() => {
              setSearchDraft('');
              setSearch('');
              setPage(1);
            }}
          >
            <label>
              <span>Search</span>
              <input
                type="search"
                value={searchDraft}
                onChange={(event) => setSearchDraft(event.target.value)}
                placeholder="Name or email"
              />
            </label>
          </FilterBar>
          {adminsQuery.isLoading && !adminsData ? (
            <OverviewLoading label="Loading staff…" />
          ) : adminsQuery.isError && !adminsData ? (
            <OverviewError message={describeApiError(adminsQuery.error)} onRetry={() => void adminsQuery.refetch()} />
          ) : (
            <div className="pp-card">
              <DataTable
                columns={staffColumns}
                rows={adminsData?.items ?? []}
                rowKey={(row) => row.id}
                loading={adminsQuery.isFetching}
                caption="Admin and staff accounts"
                emptyTitle="No staff match these filters"
                emptyDescription="Clear the search to see every admin."
              />
              <Pagination
                page={page}
                pageSize={pageSize}
                total={adminsMeta?.total ?? 0}
                itemLabel="staff"
                onPageChange={setPage}
                onPageSizeChange={(size) => {
                  setPageSize(size);
                  setPage(1);
                }}
                pageSizeOptions={[10, 20, 50, 100]}
              />
            </div>
          )}
        </>
      ) : null}

      {activeTab === 'invitations' ? (
        invitationsQuery.isLoading && !invitationList ? (
          <OverviewLoading label="Loading invitations…" />
        ) : invitationsQuery.isError && !invitationList ? (
          <OverviewError message={describeApiError(invitationsQuery.error)} onRetry={() => void invitationsQuery.refetch()} />
        ) : (
          <div className="pp-card">
            <DataTable
              columns={invitationColumns}
              rows={invitationList?.items ?? []}
              rowKey={(row) => row.id}
              loading={invitationsQuery.isFetching}
              caption="Admin invitations"
              emptyTitle="No invitations yet"
              emptyDescription="Invite an admin by email and role to start a pending invitation."
            />
            <Pagination
              page={invitationPage}
              pageSize={pageSize}
              total={invitationMeta?.total ?? 0}
              itemLabel="invitations"
              onPageChange={setInvitationPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setInvitationPage(1);
              }}
              pageSizeOptions={[10, 20, 50, 100]}
            />
          </div>
        )
      ) : null}

      {activeTab === 'activity' ? (
        <>
          <div className="pp-card">
            <div className="pp-card-head">
              <div>
                <h2>Admin activity</h2>
                <p>Audit actions recorded for one staff account.</p>
              </div>
              <label className="pp-field">
                <span>Staff member</span>
                <select
                  value={selectedAdminId}
                  onChange={(event) => {
                    setSelectedAdminId(event.target.value);
                    setActivityPage(1);
                  }}
                >
                  {(adminsData?.items ?? []).map((admin) => (
                    <option key={admin.id} value={admin.id}>
                      {admin.fullName} · {admin.email}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {activityQuery.isLoading && !activityQuery.data ? (
              <OverviewLoading label="Loading admin activity…" />
            ) : activityQuery.isError ? (
              <OverviewError message={describeApiError(activityQuery.error)} onRetry={() => void activityQuery.refetch()} />
            ) : (
              <>
                <DataTable
                  columns={activityColumns}
                  rows={activityQuery.data?.items ?? []}
                  rowKey={(row) => row.id}
                  loading={activityQuery.isFetching}
                  density="compact"
                  caption="Admin audit activity"
                  emptyTitle="No activity yet"
                  emptyDescription="Audit events appear here when this admin makes changes."
                />
                <Pagination
                  page={activityPage}
                  pageSize={20}
                  total={Number(activityQuery.data?.meta?.total ?? 0)}
                  itemLabel="events"
                  onPageChange={setActivityPage}
                />
              </>
            )}
          </div>
        </>
      ) : null}

      {activeTab === 'staff' && adminsQuery.isError && adminsData ? (
        <div className="ov-inline-error" role="alert">
          Could not refresh staff: {describeApiError(adminsQuery.error)}
        </div>
      ) : null}

      <ActionDialog
        open={dialog !== null}
        title={
          dialog?.kind === 'status'
            ? dialog.admin.status === 'suspended'
              ? `Reactivate ${dialog.admin.fullName}`
              : `Suspend ${dialog.admin.fullName}`
            : dialog?.action === 'resend'
              ? 'Resend invitation'
              : 'Revoke invitation'
        }
        description={
          dialog?.kind === 'status'
            ? dialog.admin.status === 'suspended'
              ? 'The admin can sign in again with their existing password.'
              : 'Suspending revokes all active sessions immediately.'
            : dialog?.kind === 'invitation'
              ? dialog.action === 'resend'
                ? `Send a fresh invitation link to ${dialog.invitation.email}.`
                : `Revoke the pending invitation for ${dialog.invitation.email}.`
              : undefined
        }
        confirmLabel={
          dialog?.kind === 'status'
            ? dialog.admin.status === 'suspended'
              ? 'Reactivate admin'
              : 'Suspend admin'
            : dialog?.action === 'resend'
              ? 'Resend invitation'
              : 'Revoke invitation'
        }
        reasonMode="none"
        requireStepUp
        tone={dialog?.kind === 'status' && dialog.admin.status !== 'suspended' ? 'danger' : dialog?.kind === 'invitation' && dialog.action === 'revoke' ? 'danger' : 'primary'}
        onClose={() => setDialog(null)}
        onConfirm={async ({ stepUpToken }) => {
          if (!dialog) return;
          if (!stepUpToken) throw new Error('Step-up token is missing.');
          if (dialog.kind === 'status') {
            await apiRequest<AdminItem>(`/admins/${dialog.admin.id}/status`, {
              method: 'PATCH',
              body: { status: dialog.admin.status === 'suspended' ? 'active' : 'suspended' },
              stepUpToken,
            });
            toast.success(dialog.admin.status === 'suspended' ? 'Admin reactivated.' : 'Admin suspended.');
            void queryClient.invalidateQueries({ queryKey: ['iam', 'admins'] });
          } else {
            await apiRequest<unknown>(`/admins/invitations/${dialog.invitation.id}/${dialog.action}`, {
              method: 'POST',
              stepUpToken,
            });
            toast.success(dialog.action === 'resend' ? 'Invitation resent.' : 'Invitation revoked.');
            void queryClient.invalidateQueries({ queryKey: ['iam', 'invitations'] });
            void queryClient.invalidateQueries({ queryKey: ['iam', 'admins'] });
          }
        }}
      />

      <FormDialog
        open={inviteOpen}
        title="Invite admin"
        description="Send an invitation email with a role. The invitation expires in 72 hours."
        confirmLabel="Send invitation"
        onClose={() => setInviteOpen(false)}
        onSubmit={async (form) => {
          const email = String(form.get('email') ?? '').trim();
          const fullName = String(form.get('fullName') ?? '').trim();
          const roleId = String(form.get('roleId') ?? '');
          const password = String(form.get('password') ?? '');
          if (!email || !roleId) throw new Error('Enter an email and choose a role.');
          if (!password) throw new Error('Enter your password for step-up verification.');
          const token = await stepUpToken(password);
          await apiRequest<unknown>('/admins/invitations', {
            method: 'POST',
            body: { email, roleId, ...(fullName ? { fullName } : {}) },
            stepUpToken: token,
          });
          toast.success('Invitation sent.');
          void queryClient.invalidateQueries({ queryKey: ['iam', 'admins'] });
          void queryClient.invalidateQueries({ queryKey: ['iam', 'invitations'] });
        }}
      >
        <div className="pp-form-row">
          <label className="pp-field">
            <span>Email</span>
            <input type="email" name="email" required autoFocus placeholder="name@vocalhive.com" />
          </label>
          <label className="pp-field">
            <span>Full name (optional)</span>
            <input type="text" name="fullName" maxLength={120} placeholder="New staff member" />
          </label>
        </div>
        <label className="pp-field">
          <span>Role</span>
          <select name="roleId" required defaultValue={roles[0]?.id ?? ''}>
            {roles.map((role) => (
              <option key={role.id} value={role.id}>
                {role.name} ({role.key})
              </option>
            ))}
          </select>
        </label>
        <label className="pp-field">
          <span>Your password for step-up verification</span>
          <input type="password" name="password" required autoComplete="current-password" />
        </label>
      </FormDialog>

      <FormDialog
        open={roleDialog !== null}
        title={roleDialog ? `Change role · ${roleDialog.fullName}` : 'Change role'}
        description="The new role applies immediately to this admin's next request."
        confirmLabel="Change role"
        onClose={() => setRoleDialog(null)}
        onSubmit={async (form) => {
          if (!roleDialog) return;
          const roleId = String(form.get('roleId') ?? '');
          const password = String(form.get('password') ?? '');
          if (!roleId) throw new Error('Choose a role.');
          if (!password) throw new Error('Enter your password for step-up verification.');
          const token = await stepUpToken(password);
          await apiRequest<AdminItem>(`/admins/${roleDialog.id}/role`, {
            method: 'PATCH',
            body: { roleId },
            stepUpToken: token,
          });
          toast.success('Admin role updated.');
          void queryClient.invalidateQueries({ queryKey: ['iam', 'admins'] });
        }}
      >
        <label className="pp-field">
          <span>New role</span>
          <select name="roleId" required defaultValue={roleDialog?.roles[0]?.id ?? roles[0]?.id ?? ''} autoFocus>
            {roles.map((role) => (
              <option key={role.id} value={role.id}>
                {role.name} ({role.key})
              </option>
            ))}
          </select>
        </label>
        <label className="pp-field">
          <span>Your password for step-up verification</span>
          <input type="password" name="password" required autoComplete="current-password" />
        </label>
      </FormDialog>

    </div>
  );
}
