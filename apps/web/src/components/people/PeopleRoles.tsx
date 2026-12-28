'use client';

import { useState, type CSSProperties } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { KeyRound, Plus, RefreshCw, ShieldAlert, ShieldCheck } from 'lucide-react';
import { apiRequest, describeApiError } from '@/lib/api-client';
import { DataTable, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead, StatusBadge } from '@/components/overview/OverviewState';
import { formatDateTime, formatNumber } from '@/components/overview/format';
import {
  CheckMark,
  FormDialog,
  PeopleStatusBadge,
  PeopleTabs,
  resolveTab,
  usePermissions,
} from './PeopleUi';

const TABS = [
  { key: 'roles', label: 'Roles' },
  { key: 'permission-matrix', label: 'Permission Matrix' },
  { key: 'access-review', label: 'Access Review' },
] as const;

interface RoleItem {
  id: string;
  key: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  permissionKeys: string[];
  userCount: number;
  createdAt: string;
  updatedAt: string;
}

interface PermissionItem {
  id: string;
  key: string;
  module: string;
  description: string;
  isHighRisk: boolean;
}

interface AccessReview {
  generatedAt: string;
  highRiskPermissions: Array<{ key: string; module: string; description: string }>;
  privilegedAdmins: Array<{
    id: string;
    fullName: string;
    email: string;
    status: string;
    roles: Array<{ key: string; name: string }>;
    highRiskPermissions: string[];
  }>;
  rolesWithoutUsers: Array<{ id: string; key: string; name: string }>;
}

export default function PeopleRoles() {
  const searchParams = useSearchParams();
  const activeTab = resolveTab(TABS, searchParams.get('tab'));
  const { can, isSuperAdmin } = usePermissions();
  const queryClient = useQueryClient();
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<RoleItem | null>(null);

  const rolesQuery = useQuery({
    queryKey: ['iam', 'roles'],
    queryFn: () => apiRequest<RoleItem[]>('/roles'),
  });
  const permissionsQuery = useQuery({
    queryKey: ['iam', 'permissions'],
    queryFn: () => apiRequest<PermissionItem[]>('/permissions'),
  });
  const reviewQuery = useQuery({
    queryKey: ['iam', 'access-review'],
    queryFn: () => apiRequest<AccessReview>('/roles/access-review'),
    enabled: activeTab === 'access-review',
  });

  const roles = rolesQuery.data ?? [];
  const permissions = permissionsQuery.data ?? [];
  const canManage = can('people.roles.manage');

  const groupedPermissions = permissions.reduce<Record<string, PermissionItem[]>>((groups, permission) => {
    const list = groups[permission.module] ?? [];
    list.push(permission);
    groups[permission.module] = list;
    return groups;
  }, {});

  function openCreate() {
    setEditingRole(null);
    setEditorOpen(true);
  }

  function openEdit(role: RoleItem) {
    setEditingRole(role);
    setEditorOpen(true);
  }

  const roleColumns: DataTableColumn<RoleItem>[] = [
    {
      key: 'name',
      header: 'Role',
      sortable: true,
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.name}</strong>
          <small className="ov-mono">{row.key}</small>
        </span>
      ),
    },
    {
      key: 'description',
      header: 'Description',
      render: (row) => <span className="pp-muted">{row.description ?? 'No description'}</span>,
    },
    {
      key: 'isSystem',
      header: 'Type',
      width: '120px',
      render: (row) => <span className="pp-wallet-chip">{row.isSystem ? 'System' : 'Custom'}</span>,
    },
    {
      key: 'permissionKeys',
      header: 'Permissions',
      width: '120px',
      align: 'right',
      render: (row) => formatNumber(row.permissionKeys.length),
    },
    {
      key: 'userCount',
      header: 'Admins',
      width: '100px',
      align: 'right',
      render: (row) => formatNumber(row.userCount),
    },
    {
      key: 'actions',
      header: 'Actions',
      width: '120px',
      align: 'right',
      render: (row) =>
        canManage && !row.isSystem ? (
          <button type="button" className="pp-action-btn" onClick={() => openEdit(row)}>
            Edit role
          </button>
        ) : (
          <span className="pp-muted">{row.isSystem ? 'Seeded' : 'View only'}</span>
        ),
    },
  ];

  const matrixColumns: DataTableColumn<PermissionItem>[] = [
    {
      key: 'key',
      header: 'Permission',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.description}</strong>
          <small className="ov-mono">{row.key}</small>
        </span>
      ),
    },
    { key: 'module', header: 'Module', width: '120px', render: (row) => <span className="pp-wallet-chip">{row.module}</span> },
    {
      key: 'isHighRisk',
      header: 'Risk',
      width: '100px',
      render: (row) =>
        row.isHighRisk ? (
          <StatusBadge tone="danger">High risk</StatusBadge>
        ) : (
          <span className="pp-muted">Standard</span>
        ),
    },
    ...roles.map<DataTableColumn<PermissionItem>>((role) => ({
      key: `role-${role.key}`,
      header: role.name,
      width: '110px',
      align: 'center',
      render: (row) => <CheckMark checked={role.permissionKeys.includes(row.key)} label={`${role.name} has ${row.key}`} />,
    })),
  ];

  const privilegedColumns: DataTableColumn<AccessReview['privilegedAdmins'][number]>[] = [
    {
      key: 'fullName',
      header: 'Admin',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.fullName}</strong>
          <small>{row.email}</small>
        </span>
      ),
    },
    {
      key: 'roles',
      header: 'Roles',
      width: '180px',
      render: (row) => (
        <span className="pp-chips">
          {row.roles.map((role) => (
            <span key={role.key} className="pp-wallet-chip">{role.name}</span>
          ))}
        </span>
      ),
    },
    { key: 'status', header: 'Status', width: '110px', render: (row) => <PeopleStatusBadge status={row.status} /> },
    {
      key: 'highRiskPermissions',
      header: 'High-risk permissions',
      render: (row) => <span className="pp-muted">{row.highRiskPermissions.join(', ') || 'None'}</span>,
    },
  ];

  const highRiskColumns: DataTableColumn<AccessReview['highRiskPermissions'][number]>[] = [
    { key: 'key', header: 'Permission', render: (row) => <span className="ov-mono">{row.key}</span> },
    { key: 'module', header: 'Module', width: '120px' },
    { key: 'description', header: 'Description' },
  ];

  return (
    <div className="console-page" style={{ '--module-accent': '#6d3ee8' } as CSSProperties}>
      <PageHead
        eyebrow="People & Access"
        title="Roles & Permissions"
        subtitle="Define roles, assign module permissions and review high-risk access."
        actions={
          <>
            <button
              type="button"
              className="console-btn console-btn-secondary"
              onClick={() => {
                void rolesQuery.refetch();
                void permissionsQuery.refetch();
                if (activeTab === 'access-review') void reviewQuery.refetch();
              }}
              disabled={rolesQuery.isFetching}
            >
              <RefreshCw size={14} aria-hidden="true" /> {rolesQuery.isFetching ? 'Refreshing…' : 'Refresh'}
            </button>
            {canManage ? (
              <button type="button" className="console-btn console-btn-primary" onClick={openCreate}>
                <Plus size={14} aria-hidden="true" /> Create role
              </button>
            ) : null}
          </>
        }
      />
      <PeopleTabs basePath="/people/roles" tabs={TABS} />

      {activeTab === 'roles' ? (
        rolesQuery.isLoading && !rolesQuery.data ? (
          <OverviewLoading label="Loading roles…" />
        ) : rolesQuery.isError && !rolesQuery.data ? (
          <OverviewError message={describeApiError(rolesQuery.error)} onRetry={() => void rolesQuery.refetch()} />
        ) : (
          <div className="pp-card">
            <div className="pp-card-head">
              <div>
                <h2>Roles</h2>
                <p>Seeded system roles are read-only. Create custom roles with least-privilege permissions.</p>
              </div>
              <span className="pp-wallet-chip"><KeyRound size={12} aria-hidden="true" /> {roles.length} roles</span>
            </div>
            <DataTable
              columns={roleColumns}
              rows={roles}
              rowKey={(row) => row.id}
              loading={rolesQuery.isFetching}
              caption="Roles"
              emptyTitle="No roles found"
              emptyDescription="Reference roles are created by the seed command."
            />
          </div>
        )
      ) : null}

      {activeTab === 'permission-matrix' ? (
        permissionsQuery.isLoading && !permissionsQuery.data ? (
          <OverviewLoading label="Loading permission matrix…" />
        ) : permissionsQuery.isError && !permissionsQuery.data ? (
          <OverviewError message={describeApiError(permissionsQuery.error)} onRetry={() => void permissionsQuery.refetch()} />
        ) : (
          <div className="pp-card">
            <div className="pp-card-head">
              <div>
                <h2>Permission matrix by module</h2>
                <p>{permissions.length} permissions across {Object.keys(groupedPermissions).length} modules and {roles.length} roles.</p>
              </div>
            </div>
            <DataTable
              columns={matrixColumns}
              rows={permissions}
              rowKey={(row) => row.id}
              loading={permissionsQuery.isFetching}
              density="compact"
              caption="Role permission matrix"
              emptyTitle="No permissions found"
              emptyDescription="Reference permissions are created by the seed command."
            />
            <p className="pp-muted">
              {isSuperAdmin
                ? 'As a Super Admin you can grant high-risk permissions.'
                : 'High-risk permissions can only be granted or changed by a Super Admin.'}
            </p>
          </div>
        )
      ) : null}

      {activeTab === 'access-review' ? (
        reviewQuery.isLoading && !reviewQuery.data ? (
          <OverviewLoading label="Building access review…" />
        ) : reviewQuery.isError && !reviewQuery.data ? (
          <OverviewError message={describeApiError(reviewQuery.error)} onRetry={() => void reviewQuery.refetch()} />
        ) : reviewQuery.data ? (
          <div className="pp-stack">
            <section className="pp-card">
              <div className="pp-card-head">
                <div>
                  <h2>Privileged admins</h2>
                  <p>Admins who hold a high-risk permission or the Super Admin role.</p>
                </div>
                <span className="pp-wallet-chip"><ShieldAlert size={12} aria-hidden="true" /> {reviewQuery.data.privilegedAdmins.length} privileged</span>
              </div>
              <DataTable
                columns={privilegedColumns}
                rows={reviewQuery.data.privilegedAdmins}
                rowKey={(row) => row.id}
                loading={reviewQuery.isFetching}
                density="compact"
                caption="Privileged admins"
                emptyTitle="No privileged admins"
                emptyDescription="No admin currently holds a high-risk permission."
              />
            </section>
            <section className="pp-card">
              <div className="pp-card-head">
                <div>
                  <h2>High-risk permissions</h2>
                  <p>These permissions need step-up verification and a Super Admin to grant them.</p>
                </div>
                <span className="pp-wallet-chip"><ShieldCheck size={12} aria-hidden="true" /> {reviewQuery.data.highRiskPermissions.length} marked</span>
              </div>
              <DataTable
                columns={highRiskColumns}
                rows={reviewQuery.data.highRiskPermissions}
                rowKey={(row) => row.key}
                loading={reviewQuery.isFetching}
                density="compact"
                caption="High-risk permissions"
                emptyTitle="No high-risk permissions"
                emptyDescription="All permissions are standard risk."
              />
              {reviewQuery.data.rolesWithoutUsers.length > 0 ? (
                <p className="pp-muted">
                  Roles without users: {reviewQuery.data.rolesWithoutUsers.map((role) => role.name).join(', ')}.
                </p>
              ) : null}
              <p className="pp-muted">Generated {formatDateTime(reviewQuery.data.generatedAt)}.</p>
            </section>
          </div>
        ) : null
      ) : null}

      <FormDialog
        open={editorOpen}
        wide
        title={editingRole ? `Edit role · ${editingRole.name}` : 'Create custom role'}
        description={
          editingRole
            ? 'Rename the role or change its permissions. Changes take effect on the next admin request.'
            : 'Create a least-privilege role, then invite admins and assign it on the Admin & Staff page.'
        }
        confirmLabel={editingRole ? 'Save role' : 'Create role'}
        onClose={() => setEditorOpen(false)}
        onSubmit={async (form) => {
          const key = String(form.get('key') ?? '').trim().toLowerCase();
          const name = String(form.get('name') ?? '').trim();
          const description = String(form.get('description') ?? '').trim();
          const permissionKeys = form.getAll('permissionKeys').map(String);
          const password = String(form.get('password') ?? '');
          if (!name) throw new Error('Enter a role name.');
          if (!editingRole && !key) throw new Error('Enter a role key.');
          if (!password) throw new Error('Enter your password for step-up verification.');
          const step = await apiRequest<{ stepUpToken: string }>('/auth/step-up', { method: 'POST', body: { password } });
          if (editingRole) {
            await apiRequest<RoleItem>(`/roles/${editingRole.id}`, {
              method: 'PATCH',
              body: { name, description, permissionKeys },
              stepUpToken: step.stepUpToken,
            });
            toast.success('Role updated.');
          } else {
            await apiRequest<RoleItem>('/roles', {
              method: 'POST',
              body: { key, name, description, permissionKeys },
              stepUpToken: step.stepUpToken,
            });
            toast.success('Role created.');
          }
          void queryClient.invalidateQueries({ queryKey: ['iam', 'roles'] });
          void queryClient.invalidateQueries({ queryKey: ['iam', 'access-review'] });
          void queryClient.invalidateQueries({ queryKey: ['auth', 'me'] });
        }}
      >
        <div className="pp-form-row">
          <label className="pp-field">
            <span>Role key</span>
            <input
              type="text"
              name="key"
              required
              readOnly={editingRole !== null}
              defaultValue={editingRole?.key ?? ''}
              pattern="[a-z][a-z0-9_]{1,40}"
              title="Lower-case letters, numbers or underscores; starts with a letter"
              autoFocus
            />
          </label>
          <label className="pp-field">
            <span>Role name</span>
            <input type="text" name="name" required maxLength={80} defaultValue={editingRole?.name ?? ''} />
          </label>
        </div>
        <label className="pp-field">
          <span>Description</span>
          <input type="text" name="description" maxLength={300} defaultValue={editingRole?.description ?? ''} />
        </label>
        <div className="pp-stack">
          {Object.entries(groupedPermissions)
            .sort(([left], [right]) => left.localeCompare(right))
            .map(([module, modulePermissions]) => (
              <fieldset key={module} className="pp-permission-group">
                <legend>{module}</legend>
                <div className="pp-check-grid">
                  {modulePermissions.map((permission) => (
                    <label key={permission.key} className="pp-check">
                      <input
                        type="checkbox"
                        name="permissionKeys"
                        value={permission.key}
                        defaultChecked={editingRole?.permissionKeys.includes(permission.key) ?? false}
                      />
                      <span>
                        {permission.description || permission.key}
                        {permission.isHighRisk ? <span className="pp-high-risk">High risk</span> : null}
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
        </div>
        <label className="pp-field">
          <span>Your password for step-up verification</span>
          <input type="password" name="password" required autoComplete="current-password" />
        </label>
      </FormDialog>
    </div>
  );
}
