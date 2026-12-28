'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Plus, RefreshCw, Save } from 'lucide-react';
import { apiList, apiRequest, describeApiError } from '@/lib/api-client';
import { DataTable, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { ActionDialog, FormDialog } from '@/components/people/PeopleUi';
import {
  PlatformKpi,
  PlatformPagination,
  PlatformStatusBadge,
  PlatformTabs,
  resolvePlatformTab,
} from './PlatformUi';

const TABS = [
  { key: 'overview', label: 'Overview' },
  { key: 'sessions', label: 'Sessions' },
  { key: 'login-attempts', label: 'Login Attempts' },
  { key: 'ip-allowlist', label: 'IP Allowlist' },
  { key: 'two-factor-policy', label: '2FA Policy' },
] as const;

interface SecurityEvent {
  id: string;
  type: string;
  severity: string;
  description: string;
  ip: string | null;
  createdAt: string;
}

interface SecurityOverview {
  kpis: {
    activeSessions: number;
    totalSessions: number;
    adminUsers: number;
    activeAdmins: number;
    twoFactorEnabled: number;
    twoFactorCoveragePercent: number;
    lockedAdmins: number;
    loginAttempts: number;
    successfulLogins: number;
    failedLogins: number;
    activeAllowlistRules: number;
    securityEvents: number;
  };
  recentEvents: SecurityEvent[];
  twoFactorPolicy: { enforceForAll: boolean; enforceForRoles: string[] };
  roles: Array<{ id: string; key: string; name: string }>;
}

interface SessionRow {
  id: string;
  adminEmail: string;
  adminName: string;
  ip: string | null;
  userAgent: string | null;
  lastSeenAt: string;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
  status: string;
}

interface LoginAttemptRow {
  id: string;
  email: string;
  ip: string | null;
  userAgent: string | null;
  success: boolean;
  reason: string | null;
  createdAt: string;
}

interface AllowlistRow {
  id: string;
  cidr: string;
  label: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

function when(value: string | null): string {
  return value ? new Date(value).toLocaleString() : '—';
}

function OverviewTab() {
  const query = useQuery({
    queryKey: ['governance', 'security', 'overview'],
    queryFn: () => apiRequest<SecurityOverview>('/governance/security/overview'),
  });
  if (query.isLoading) return <OverviewLoading label="Loading security overview…" />;
  if (query.isError || !query.data) {
    return <OverviewError message={describeApiError(query.error)} onRetry={() => void query.refetch()} />;
  }
  const { kpis, recentEvents } = query.data;
  const columns: DataTableColumn<SecurityEvent>[] = [
    { key: 'createdAt', header: 'Time', render: (row) => when(row.createdAt), sortable: true },
    { key: 'type', header: 'Event', render: (row) => <span className="pf-code">{row.type}</span> },
    { key: 'severity', header: 'Severity', render: (row) => <PlatformStatusBadge status={row.severity} /> },
    { key: 'description', header: 'Description', render: (row) => row.description },
    { key: 'ip', header: 'IP', render: (row) => row.ip ?? '—' },
  ];
  return (
    <div className="pf-page">
      <div className="ops-kpi-grid">
        <PlatformKpi label="Active admin sessions" value={kpis.activeSessions} hint={`${kpis.totalSessions} total`} tone="indigo" />
        <PlatformKpi label="Failed login attempts" value={kpis.failedLogins} hint={`${kpis.successfulLogins} successful`} tone="red" />
        <PlatformKpi label="2FA coverage" value={`${kpis.twoFactorCoveragePercent}%`} hint={`${kpis.twoFactorEnabled} of ${kpis.adminUsers} admins`} tone="green" />
        <PlatformKpi label="Active allowlist rules" value={kpis.activeAllowlistRules} hint={`${kpis.lockedAdmins} locked admin(s)`} tone="amber" />
      </div>
      <div className="pf-card">
        <div className="pf-card-head">
          <div>
            <h2>Recent security events</h2>
            <p>Sign-ins, session revocations, allowlist changes, 2FA policy updates and queue actions.</p>
          </div>
          <button type="button" className="console-btn console-btn-secondary" onClick={() => void query.refetch()}>
            <RefreshCw size={14} aria-hidden="true" /> Refresh
          </button>
        </div>
        <DataTable
          columns={columns}
          rows={recentEvents}
          rowKey={(row) => row.id}
          emptyTitle="No security events"
          emptyDescription="Security events appear here when admins sign in or change security controls."
        />
      </div>
    </div>
  );
}

function SessionsTab() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('all');
  const [search, setSearch] = useState('');
  const [revoke, setRevoke] = useState<SessionRow | null>(null);
  const query = useQuery({
    queryKey: ['governance', 'security', 'sessions', page, status, search],
    queryFn: () =>
      apiList<SessionRow>('/governance/security/sessions', {
        page,
        pageSize: 10,
        filters: { status, search: search || undefined },
      }),
  });
  const revokeMutation = useMutation({
    mutationFn: (input: { id: string; reason: string; stepUpToken?: string }) =>
      apiRequest(`/governance/security/sessions/${input.id}/revoke`, {
        method: 'POST',
        body: { reason: input.reason },
        stepUpToken: input.stepUpToken,
      }),
    onSuccess: () => {
      toast.success('Session revoked');
      void queryClient.invalidateQueries({ queryKey: ['governance', 'security'] });
    },
    onError: (caught) => toast.error(describeApiError(caught)),
  });
  const columns: DataTableColumn<SessionRow>[] = [
    {
      key: 'adminEmail',
      header: 'Admin',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.adminName}</strong>
          <small>{row.adminEmail}</small>
        </span>
      ),
    },
    { key: 'ip', header: 'IP', render: (row) => row.ip ?? '—' },
    { key: 'userAgent', header: 'Device', render: (row) => <span className="pf-muted">{row.userAgent ?? '—'}</span> },
    { key: 'status', header: 'Status', render: (row) => <PlatformStatusBadge status={row.status} /> },
    { key: 'lastSeenAt', header: 'Last seen', render: (row) => when(row.lastSeenAt), sortable: true },
    { key: 'expiresAt', header: 'Expires', render: (row) => when(row.expiresAt) },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) =>
        row.status === 'active' ? (
          <button type="button" className="console-btn console-btn-secondary" onClick={() => setRevoke(row)}>
            Revoke
          </button>
        ) : (
          <span className="pf-muted">—</span>
        ),
    },
  ];
  return (
    <div className="pf-card">
      <div className="pf-card-head">
        <div>
          <h2>Admin sessions</h2>
          <p>Active and revoked sessions for every admin account. Revoking a session also revokes its refresh token.</p>
        </div>
      </div>
      <div className="pf-toolbar" style={{ marginBottom: 14 }}>
        <label className="pp-field">
          <span>Search</span>
          <input
            value={search}
            placeholder="Email, name or IP"
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
          />
        </label>
        <label className="pp-field">
          <span>Status</span>
          <select
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              setPage(1);
            }}
          >
            <option value="all">All</option>
            <option value="active">Active</option>
            <option value="revoked">Revoked or expired</option>
          </select>
        </label>
      </div>
      <DataTable
        columns={columns}
        rows={query.data?.items ?? []}
        rowKey={(row) => row.id}
        loading={query.isLoading}
        error={query.isError ? describeApiError(query.error) : null}
        onRetry={() => void query.refetch()}
        emptyTitle="No sessions"
        emptyDescription="No admin sessions match the filters."
      />
      <PlatformPagination meta={query.data?.meta} page={page} onPage={setPage} />
      <ActionDialog
        open={revoke !== null}
        title={revoke ? `Revoke session for ${revoke.adminEmail}` : 'Revoke session'}
        description="The admin must sign in again. This action needs your password and a reason."
        confirmLabel="Revoke session"
        requireStepUp
        tone="danger"
        onClose={() => setRevoke(null)}
        onConfirm={async ({ reason, stepUpToken }) => {
          if (!revoke) return;
          await revokeMutation.mutateAsync({ id: revoke.id, reason: reason ?? '', stepUpToken });
        }}
      />
    </div>
  );
}

function LoginAttemptsTab() {
  const [page, setPage] = useState(1);
  const [result, setResult] = useState('all');
  const [search, setSearch] = useState('');
  const query = useQuery({
    queryKey: ['governance', 'security', 'login-attempts', page, result, search],
    queryFn: () =>
      apiList<LoginAttemptRow>('/governance/security/login-attempts', {
        page,
        pageSize: 15,
        filters: { result, search: search || undefined },
      }),
  });
  const columns: DataTableColumn<LoginAttemptRow>[] = [
    { key: 'createdAt', header: 'Time', render: (row) => when(row.createdAt), sortable: true },
    { key: 'email', header: 'Email' },
    { key: 'ip', header: 'IP', render: (row) => row.ip ?? '—' },
    {
      key: 'success',
      header: 'Result',
      render: (row) => <PlatformStatusBadge status={row.success ? 'success' : 'failed'} />,
    },
    { key: 'reason', header: 'Reason', render: (row) => row.reason ?? '—' },
    { key: 'userAgent', header: 'Device', render: (row) => <span className="pf-muted">{row.userAgent ?? '—'}</span> },
  ];
  return (
    <div className="pf-card">
      <div className="pf-card-head">
        <div>
          <h2>Login attempts</h2>
          <p>Every admin sign-in attempt, including failed attempts and lockout reasons.</p>
        </div>
      </div>
      <div className="pf-toolbar" style={{ marginBottom: 14 }}>
        <label className="pp-field">
          <span>Search</span>
          <input
            value={search}
            placeholder="Email, IP or reason"
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
          />
        </label>
        <label className="pp-field">
          <span>Result</span>
          <select
            value={result}
            onChange={(event) => {
              setResult(event.target.value);
              setPage(1);
            }}
          >
            <option value="all">All</option>
            <option value="success">Successful</option>
            <option value="failed">Failed</option>
          </select>
        </label>
      </div>
      <DataTable
        columns={columns}
        rows={query.data?.items ?? []}
        rowKey={(row) => row.id}
        loading={query.isLoading}
        error={query.isError ? describeApiError(query.error) : null}
        onRetry={() => void query.refetch()}
        emptyTitle="No login attempts"
        emptyDescription="No sign-in attempts match the filters."
      />
      <PlatformPagination meta={query.data?.meta} page={page} onPage={setPage} />
    </div>
  );
}

function IpAllowlistTab() {
  const queryClient = useQueryClient();
  const [addOpen, setAddOpen] = useState(false);
  const [ruleAction, setRuleAction] = useState<{ rule: AllowlistRow; kind: 'toggle' | 'delete' } | null>(null);
  const query = useQuery({
    queryKey: ['governance', 'security', 'ip-allowlist'],
    queryFn: () => apiRequest<AllowlistRow[]>('/governance/security/ip-allowlist'),
  });
  const saveRule = useMutation({
    mutationFn: (input: { cidr: string; label?: string; reason: string; stepUpToken?: string }) =>
      apiRequest('/governance/security/ip-allowlist', {
        method: 'POST',
        body: { cidr: input.cidr, label: input.label || undefined, isActive: true, reason: input.reason },
        stepUpToken: input.stepUpToken,
      }),
    onSuccess: () => {
      toast.success('Allowlist rule added');
      void queryClient.invalidateQueries({ queryKey: ['governance', 'security'] });
    },
    onError: (caught) => toast.error(describeApiError(caught)),
  });
  const ruleMutation = useMutation({
    mutationFn: (input: { rule: AllowlistRow; kind: 'toggle' | 'delete'; reason: string; stepUpToken?: string }) => {
      if (input.kind === 'delete') {
        return apiRequest(`/governance/security/ip-allowlist/${input.rule.id}?reason=${encodeURIComponent(input.reason)}`, {
          method: 'DELETE',
          stepUpToken: input.stepUpToken,
        });
      }
      return apiRequest(`/governance/security/ip-allowlist/${input.rule.id}`, {
        method: 'PATCH',
        body: { isActive: !input.rule.isActive, reason: input.reason },
        stepUpToken: input.stepUpToken,
      });
    },
    onSuccess: () => {
      toast.success('Allowlist rule updated');
      void queryClient.invalidateQueries({ queryKey: ['governance', 'security'] });
    },
    onError: (caught) => toast.error(describeApiError(caught)),
  });
  const columns: DataTableColumn<AllowlistRow>[] = [
    { key: 'cidr', header: 'IP / CIDR', render: (row) => <span className="pf-code">{row.cidr}</span>, sortable: true },
    { key: 'label', header: 'Label', render: (row) => row.label ?? '—' },
    { key: 'isActive', header: 'Status', render: (row) => <PlatformStatusBadge status={row.isActive ? 'active' : 'disabled'} /> },
    { key: 'createdAt', header: 'Created', render: (row) => when(row.createdAt) },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => (
        <span className="pf-actions">
          <button type="button" className="console-btn console-btn-secondary" onClick={() => setRuleAction({ rule: row, kind: 'toggle' })}>
            {row.isActive ? 'Disable' : 'Enable'}
          </button>
          <button type="button" className="console-btn console-btn-secondary" onClick={() => setRuleAction({ rule: row, kind: 'delete' })}>
            Delete
          </button>
        </span>
      ),
    },
  ];
  return (
    <div className="pf-card">
      <div className="pf-card-head">
        <div>
          <h2>IP allowlist</h2>
          <p>Rules restrict admin access to trusted networks. Changing a rule needs step-up verification.</p>
        </div>
        <button type="button" className="console-btn console-btn-primary" onClick={() => setAddOpen(true)}>
          <Plus size={14} aria-hidden="true" /> Add rule
        </button>
      </div>
      <DataTable
        columns={columns}
        rows={query.data ?? []}
        rowKey={(row) => row.id}
        loading={query.isLoading}
        error={query.isError ? describeApiError(query.error) : null}
        onRetry={() => void query.refetch()}
        emptyTitle="No allowlist rules"
        emptyDescription="Add an IP address or CIDR block to restrict admin access."
      />
      <FormDialog
        open={addOpen}
        title="Add IP allowlist rule"
        description="Use a single IP or CIDR block, for example 203.0.113.10/32."
        confirmLabel="Add rule"
        requireStepUp
        onClose={() => setAddOpen(false)}
        onSubmit={async (form, options) => {
          const cidr = String(form.get('cidr') ?? '').trim();
          const label = String(form.get('label') ?? '').trim();
          const reason = String(form.get('reason') ?? '').trim();
          if (!cidr) throw new Error('Enter an IP address or CIDR block.');
          if (reason.length < 2) throw new Error('Enter a reason with at least 2 characters.');
          await saveRule.mutateAsync({ cidr, label: label || undefined, reason, stepUpToken: options.stepUpToken });
        }}
      >
        <label className="pp-field">
          <span>IP / CIDR</span>
          <input name="cidr" required placeholder="203.0.113.10/32" />
        </label>
        <label className="pp-field">
          <span>Label</span>
          <input name="label" maxLength={120} placeholder="Office gateway" />
        </label>
        <label className="pp-field">
          <span>Reason</span>
          <input name="reason" required minLength={2} maxLength={300} placeholder="Why is this rule needed?" />
        </label>
      </FormDialog>
      <ActionDialog
        open={ruleAction !== null}
        title={
          ruleAction
            ? ruleAction.kind === 'delete'
              ? `Delete ${ruleAction.rule.cidr}`
              : `${ruleAction.rule.isActive ? 'Disable' : 'Enable'} ${ruleAction.rule.cidr}`
            : 'Update rule'
        }
        description="This change needs step-up verification and is recorded in the security event log."
        confirmLabel={ruleAction?.kind === 'delete' ? 'Delete rule' : 'Save rule'}
        requireStepUp
        tone={ruleAction?.kind === 'delete' ? 'danger' : 'primary'}
        onClose={() => setRuleAction(null)}
        onConfirm={async ({ reason, stepUpToken }) => {
          if (!ruleAction) return;
          await ruleMutation.mutateAsync({ ...ruleAction, reason: reason ?? '', stepUpToken });
        }}
      />
    </div>
  );
}

function TwoFactorPolicyTab() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['governance', 'security', 'overview'],
    queryFn: () => apiRequest<SecurityOverview>('/governance/security/overview'),
  });
  const [enforceAll, setEnforceAll] = useState(false);
  const [roles, setRoles] = useState<string[]>([]);
  const [saveOpen, setSaveOpen] = useState(false);

  useEffect(() => {
    if (!query.data) return;
    setEnforceAll(query.data.twoFactorPolicy.enforceForAll);
    setRoles(query.data.twoFactorPolicy.enforceForRoles);
  }, [query.data]);

  const savePolicy = useMutation({
    mutationFn: (input: { enforceForAll: boolean; enforceForRoles: string[]; reason: string; stepUpToken?: string }) =>
      apiRequest('/governance/security/2fa-policy', {
        method: 'PATCH',
        body: { enforceForAll: input.enforceForAll, enforceForRoles: input.enforceForRoles, reason: input.reason },
        stepUpToken: input.stepUpToken,
      }),
    onSuccess: () => {
      toast.success('2FA policy saved');
      void queryClient.invalidateQueries({ queryKey: ['governance', 'security'] });
    },
    onError: (caught) => toast.error(describeApiError(caught)),
  });

  if (query.isLoading) return <OverviewLoading label="Loading 2FA policy…" />;
  if (query.isError || !query.data) {
    return <OverviewError message={describeApiError(query.error)} onRetry={() => void query.refetch()} />;
  }
  return (
    <div className="pf-card pf-stack">
      <div className="pf-card-head" style={{ marginBottom: 0 }}>
        <div>
          <h2>Two-factor authentication policy</h2>
          <p>Choose which admin roles must enroll TOTP two-factor authentication. Super Admin is recommended.</p>
        </div>
        <button type="button" className="console-btn console-btn-primary" onClick={() => setSaveOpen(true)}>
          <Save size={14} aria-hidden="true" /> Save policy
        </button>
      </div>
      <label className="pf-check-row">
        <input type="checkbox" checked={enforceAll} onChange={(event) => setEnforceAll(event.target.checked)} />
        <span>
          <strong>Enforce 2FA for every admin</strong>
          <br />
          <span className="pf-muted">All active admin accounts must enable TOTP at next sign-in.</span>
        </span>
      </label>
      <div className="pf-stack">
        {query.data.roles.map((role) => (
          <label className="pf-check-row" key={role.id}>
            <input
              type="checkbox"
              checked={roles.includes(role.key)}
              onChange={(event) =>
                setRoles((previous) =>
                  event.target.checked ? Array.from(new Set([...previous, role.key])) : previous.filter((item) => item !== role.key),
                )
              }
            />
            <span>
              <strong>{role.name}</strong> <span className="pf-code">{role.key}</span>
            </span>
          </label>
        ))}
      </div>
      <FormDialog
        open={saveOpen}
        title="Save 2FA policy"
        description="Changes apply to future sign-ins and are written to the audit log."
        confirmLabel="Save policy"
        requireStepUp
        onClose={() => setSaveOpen(false)}
        onSubmit={async (form, options) => {
          const reason = String(form.get('reason') ?? '').trim();
          if (reason.length < 2) throw new Error('Enter a reason with at least 2 characters.');
          await savePolicy.mutateAsync({ enforceForAll: enforceAll, enforceForRoles: roles, reason, stepUpToken: options.stepUpToken });
        }}
      >
        <label className="pp-field">
          <span>Reason</span>
          <input name="reason" required minLength={2} maxLength={300} placeholder="Why is the 2FA policy changing?" />
        </label>
      </FormDialog>
    </div>
  );
}

export default function PlatformSecurity() {
  const searchParams = useSearchParams();
  const activeTab = resolvePlatformTab(TABS, searchParams.get('tab'));
  return (
    <div className="console-page pf-page">
      <PageHead
        eyebrow="Platform · Security"
        title="Security Center"
        subtitle="Admin sessions, login attempts, IP allowlist rules, 2FA enforcement and recent security events."
      />
      <PlatformTabs basePath="/platform/security" tabs={TABS} />
      {activeTab === 'overview' ? <OverviewTab /> : null}
      {activeTab === 'sessions' ? <SessionsTab /> : null}
      {activeTab === 'login-attempts' ? <LoginAttemptsTab /> : null}
      {activeTab === 'ip-allowlist' ? <IpAllowlistTab /> : null}
      {activeTab === 'two-factor-policy' ? <TwoFactorPolicyTab /> : null}
    </div>
  );
}
