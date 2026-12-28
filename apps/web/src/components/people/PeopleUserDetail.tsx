'use client';

import { useState, type CSSProperties } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  ArrowLeft,
  FileText,
  LogOut,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  UserX,
} from 'lucide-react';
import { apiRequest, describeApiError } from '@/lib/api-client';
import type { PeopleKycRecord, PeopleUserDetail } from '@/lib/contracts';
import { DataTable, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { formatDateTime, formatDay } from '@/components/overview/format';
import {
  ActionDialog,
  InitialsAvatar,
  PeopleStatusBadge,
  walletBalance,
  usePermissions,
} from './PeopleUi';

type UserAction = 'suspend' | 'reactivate' | 'force-logout';

interface KycDialogState {
  kyc: PeopleKycRecord;
  decision: 'approve' | 'reject';
}

export default function PeopleUserDetail({ userId }: { userId: string }) {
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const [userDialog, setUserDialog] = useState<UserAction | null>(null);
  const [kycDialog, setKycDialog] = useState<KycDialogState | null>(null);

  const query = useQuery({
    queryKey: ['people', 'user', userId],
    queryFn: () => apiRequest<PeopleUserDetail>(`/people/users/${userId}`),
  });

  const userAction = useMutation({
    mutationFn: (input: { action: UserAction; reason?: string }) =>
      apiRequest<unknown>(`/people/users/${userId}/${input.action}`, {
        method: 'POST',
        body: input.reason ? { reason: input.reason } : {},
      }),
    onSuccess: (_, variables) => {
      const labels: Record<UserAction, string> = {
        suspend: 'User suspended.',
        reactivate: 'User reactivated.',
        'force-logout': 'All active sessions were revoked.',
      };
      toast.success(labels[variables.action]);
      void queryClient.invalidateQueries({ queryKey: ['people', 'user', userId] });
      void queryClient.invalidateQueries({ queryKey: ['people', 'users'] });
    },
  });

  const kycAction = useMutation({
    mutationFn: (input: { kycId: string; decision: 'approve' | 'reject'; reason?: string }) =>
      apiRequest<PeopleKycRecord>(`/people/users/${userId}/kyc/${input.kycId}/review`, {
        method: 'POST',
        body: { decision: input.decision, ...(input.reason ? { reason: input.reason } : {}) },
      }),
    onSuccess: (_, variables) => {
      toast.success(variables.decision === 'approve' ? 'KYC approved.' : 'KYC rejected.');
      void queryClient.invalidateQueries({ queryKey: ['people', 'user', userId] });
      void queryClient.invalidateQueries({ queryKey: ['people', 'users'] });
    },
  });

  if (query.isLoading) return <OverviewLoading label="Loading user profile…" />;
  if (query.isError || !query.data) {
    return (
      <div className="console-page">
        <OverviewError message={describeApiError(query.error)} onRetry={() => void query.refetch()} />
      </div>
    );
  }

  const detail = query.data;
  const profile = detail.profile;
  const canManage = can('people.users.manage');
  const canReviewKyc = can('people.kyc.review');
  const activeSessions = detail.sessions.filter((session) => session.active).length;

  const sessionColumns: DataTableColumn<PeopleUserDetail['sessions'][number]>[] = [
    {
      key: 'deviceName',
      header: 'Device',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.deviceName ?? 'Unknown device'}</strong>
          <small>{row.platform ?? 'unknown'} · {row.ip ?? 'no IP'}</small>
        </span>
      ),
    },
    {
      key: 'lastSeenAt',
      header: 'Last seen',
      width: '170px',
      render: (row) => <span className="ov-mono">{formatDateTime(row.lastSeenAt)}</span>,
    },
    {
      key: 'expiresAt',
      header: 'Expires',
      width: '150px',
      render: (row) => <span className="ov-mono">{formatDay(row.expiresAt.slice(0, 10))}</span>,
    },
    {
      key: 'active',
      header: 'Status',
      width: '100px',
      render: (row) => <PeopleStatusBadge status={row.active ? 'active' : row.revokedAt ? 'revoked' : 'expired'} />,
    },
  ];

  const dialogCopy: Record<UserAction, { title: string; description: string; label: string; mode: 'required' | 'optional'; tone: 'primary' | 'danger' }> = {
    suspend: {
      title: `Suspend ${profile.fullName}`,
      description: 'The user cannot sign in or use the app until an admin reactivates the account.',
      label: 'Suspend user',
      mode: 'required',
      tone: 'danger',
    },
    reactivate: {
      title: `Reactivate ${profile.fullName}`,
      description: 'The user can sign in and use the app again.',
      label: 'Reactivate user',
      mode: 'optional',
      tone: 'primary',
    },
    'force-logout': {
      title: 'Force logout all sessions',
      description: `Revoke ${activeSessions} active session${activeSessions === 1 ? '' : 's'} for ${profile.fullName}. The user must sign in again.`,
      label: 'Force logout',
      mode: 'optional',
      tone: 'danger',
    },
  };

  return (
    <div className="console-page" style={{ '--module-accent': '#6d3ee8' } as CSSProperties}>
      <PageHead
        eyebrow="People & Access · User detail"
        title={profile.fullName}
        subtitle={`@${profile.handle} · joined ${formatDay(profile.joinedAt.slice(0, 10))} · ${profile.email ?? 'no email'}`}
        actions={
          <>
            <Link href="/people/users" className="console-btn console-btn-secondary">
              <ArrowLeft size={14} aria-hidden="true" /> Back to users
            </Link>
            <button
              type="button"
              className="console-btn console-btn-secondary"
              onClick={() => void query.refetch()}
              disabled={query.isFetching}
            >
              <RefreshCw size={14} aria-hidden="true" /> {query.isFetching ? 'Refreshing…' : 'Refresh'}
            </button>
            {canManage ? (
              <>
                <button
                  type="button"
                  className="console-btn console-btn-secondary"
                  onClick={() => setUserDialog('force-logout')}
                  disabled={activeSessions === 0}
                >
                  <LogOut size={14} aria-hidden="true" /> Force logout
                </button>
                {profile.status === 'suspended' ? (
                  <button type="button" className="console-btn console-btn-primary" onClick={() => setUserDialog('reactivate')}>
                    <UserCheck size={14} aria-hidden="true" /> Reactivate
                  </button>
                ) : (
                  <button type="button" className="console-btn console-btn-danger" onClick={() => setUserDialog('suspend')}>
                    <UserX size={14} aria-hidden="true" /> Suspend
                  </button>
                )}
              </>
            ) : null}
          </>
        }
      />

      <section className="pp-profile-grid" aria-label="Profile and KYC">
        <article className="pp-card">
          <div className="pp-profile-hero">
            <div className="pp-profile-identity">
              <InitialsAvatar name={profile.fullName} size={54} />
              <div>
                <h2>{profile.fullName}</h2>
                <p>@{profile.handle} · {profile.phone ?? 'No phone'}</p>
              </div>
            </div>
            <div className="pp-chips">
              <PeopleStatusBadge status={profile.status} />
              <span className="pp-wallet-chip">KYC Tier {profile.kycTier}</span>
              <PeopleStatusBadge status={profile.kycStatus} />
              {profile.isSample ? <span className="pp-sample-pill">Sample data</span> : null}
            </div>
            {profile.bio ? <p className="pp-dialog-copy">{profile.bio}</p> : null}
            {profile.status === 'suspended' ? (
              <p className="ov-inline-error">
                Suspended {formatDateTime(profile.suspendedAt)}: {profile.suspensionReason ?? 'No reason recorded'}
              </p>
            ) : null}
            <dl className="pp-meta-grid">
              <div><dt>Email</dt><dd>{profile.email ?? '—'}</dd></div>
              <div><dt>Phone</dt><dd>{profile.phone ?? '—'}</dd></div>
              <div><dt>Joined</dt><dd>{formatDateTime(profile.joinedAt)}</dd></div>
              <div><dt>Last active</dt><dd>{formatDateTime(profile.lastActiveAt)}</dd></div>
              <div><dt>Email verified</dt><dd>{profile.emailVerifiedAt ? formatDateTime(profile.emailVerifiedAt) : 'No'}</dd></div>
              <div><dt>Phone verified</dt><dd>{profile.phoneVerifiedAt ? formatDateTime(profile.phoneVerifiedAt) : 'No'}</dd></div>
              <div><dt>Location</dt><dd>{[profile.city, profile.region, profile.country].filter(Boolean).join(', ') || '—'}</dd></div>
              <div><dt>Timezone</dt><dd>{profile.timezone ?? '—'}</dd></div>
              <div><dt>Locale</dt><dd>{profile.locale ?? '—'}</dd></div>
              <div><dt>Date of birth</dt><dd>{profile.dateOfBirth ?? '—'}</dd></div>
            </dl>
          </div>
        </article>

        <div className="pp-stack">
          <section className="pp-card" aria-label="KYC submissions">
            <div className="pp-card-head">
              <div>
                <h2>KYC review</h2>
                <p>Documents open with short-lived signed URLs.</p>
              </div>
            </div>
            {detail.kycVerifications.length === 0 ? (
              <p className="pp-empty-note">This user has not submitted KYC documents.</p>
            ) : (
              detail.kycVerifications.map((kyc) => (
                <article key={kyc.id} className="pp-kyc-card">
                  <div className="pp-kyc-head">
                    <strong>Tier {kyc.tier} submission</strong>
                    <PeopleStatusBadge status={kyc.status} />
                  </div>
                  <dl className="pp-meta-grid">
                    <div><dt>BVN</dt><dd>{kyc.bvnMasked ?? '—'}</dd></div>
                    <div><dt>NIN</dt><dd>{kyc.ninMasked ?? '—'}</dd></div>
                    <div><dt>Submitted</dt><dd>{formatDateTime(kyc.createdAt)}</dd></div>
                    <div><dt>Reviewed</dt><dd>{kyc.reviewedAt ? formatDateTime(kyc.reviewedAt) : 'Pending'}</dd></div>
                  </dl>
                  {kyc.reviewNote ? <p className="pp-muted">Review note: {kyc.reviewNote}</p> : null}
                  {kyc.documents.length > 0 ? (
                    <ul className="pp-doc-list">
                      {kyc.documents.map((document, index) => (
                        <li key={`${kyc.id}-${index}`}>
                          <a className="pp-doc-link" href={document.url} target="_blank" rel="noreferrer">
                            <FileText size={13} aria-hidden="true" /> {document.label}
                          </a>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {kyc.status === 'pending' && canReviewKyc ? (
                    <div className="pp-actions">
                      <button
                        type="button"
                        className="pp-action-btn"
                        onClick={() => setKycDialog({ kyc, decision: 'approve' })}
                      >
                        <ShieldCheck size={12} aria-hidden="true" /> Approve
                      </button>
                      <button
                        type="button"
                        className="pp-action-btn is-danger"
                        onClick={() => setKycDialog({ kyc, decision: 'reject' })}
                      >
                        Reject
                      </button>
                    </div>
                  ) : null}
                </article>
              ))
            )}
          </section>

          <section className="pp-card" aria-label="Status history">
            <div className="pp-card-head">
              <h2>Status history</h2>
            </div>
            {detail.statusHistory.length === 0 ? (
              <p className="pp-empty-note">No status changes recorded yet.</p>
            ) : (
              <ol className="pp-timeline">
                {detail.statusHistory.map((row) => (
                  <li key={row.id}>
                    <strong>{row.fromStatus ? `${row.fromStatus} → ${row.toStatus}` : row.toStatus}</strong>
                    <small>{row.reason ?? 'No reason'} · {formatDateTime(row.createdAt)}</small>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      </section>

      <section className="pp-detail-grid" aria-label="Wallets and sessions">
        <article className="pp-card">
          <div className="pp-card-head">
            <div>
              <h2>Wallets and balances</h2>
              <p>Cash and V-Coin balances linked to this user.</p>
            </div>
          </div>
          {detail.wallets.length === 0 ? (
            <p className="pp-empty-note">No wallets yet.</p>
          ) : (
            <ul className="pp-balance-list">
              {detail.wallets.map((wallet) => (
                <li key={wallet.id} className="pp-balance-row">
                  <div>
                    <strong>{walletBalance(wallet)}</strong>
                    <small>{wallet.walletCode} · {wallet.kind} · {wallet.currency}</small>
                  </div>
                  <PeopleStatusBadge status={wallet.status} />
                </li>
              ))}
            </ul>
          )}
        </article>

        <article className="pp-card">
          <div className="pp-card-head">
            <div>
              <h2>Sessions and devices</h2>
              <p>{activeSessions} active session{activeSessions === 1 ? '' : 's'}.</p>
            </div>
          </div>
          <DataTable
            columns={sessionColumns}
            rows={detail.sessions}
            rowKey={(row) => row.id}
            density="compact"
            caption="User sessions"
            emptyTitle="No sessions recorded"
            emptyDescription="Sessions appear here when the user signs in on a mobile device or the web app."
          />
        </article>
      </section>

      <section className="pp-detail-grid" aria-label="Security, support and moderation">
        <article className="pp-card">
          <div className="pp-card-head">
            <div>
              <h2>Security events</h2>
              <p>Recent sign-in and account security activity.</p>
            </div>
          </div>
          {detail.securityEvents.length === 0 ? (
            <p className="pp-empty-note">No security events recorded.</p>
          ) : (
            <ol className="pp-timeline">
              {detail.securityEvents.map((event) => (
                <li key={event.id}>
                  <strong>{event.description}</strong>
                  <small>{event.type} · {event.severity} · {event.ip ?? 'no IP'} · {formatDateTime(event.createdAt)}</small>
                </li>
              ))}
            </ol>
          )}
        </article>

        <article className="pp-card">
          <div className="pp-card-head">
            <div>
              <h2>Support tickets</h2>
              <p>Recent support requests raised by this user.</p>
            </div>
          </div>
          {detail.supportTickets.length === 0 ? (
            <p className="pp-empty-note">No support tickets for this user.</p>
          ) : (
            <ol className="pp-timeline">
              {detail.supportTickets.map((ticket) => (
                <li key={ticket.id}>
                  <strong>{ticket.reference} · {ticket.subject}</strong>
                  <small>{ticket.category} · {ticket.priority} · {ticket.status} · {formatDateTime(ticket.createdAt)}</small>
                </li>
              ))}
            </ol>
          )}
        </article>
      </section>

      <section className="pp-detail-grid" aria-label="Moderation and audit">
        <article className="pp-card">
          <div className="pp-card-head">
            <div>
              <h2>Moderation history</h2>
              <p>Reports and cases linked to this user.</p>
            </div>
          </div>
          {detail.moderationHistory.length === 0 ? (
            <p className="pp-empty-note">No moderation history for this user.</p>
          ) : (
            <ol className="pp-timeline">
              {detail.moderationHistory.map((item) => (
                <li key={item.id}>
                  <strong>{item.caseNumber} · {item.contentType}</strong>
                  <small>{item.reason} · {item.status} · {formatDateTime(item.createdAt)}</small>
                </li>
              ))}
            </ol>
          )}
        </article>

        <article className="pp-card">
          <div className="pp-card-head">
            <div>
              <h2>Audit trail</h2>
              <p>Admin actions on this user account.</p>
            </div>
          </div>
          {detail.auditTrail.length === 0 ? (
            <p className="pp-empty-note">No admin actions recorded for this user.</p>
          ) : (
            <ol className="pp-timeline">
              {detail.auditTrail.map((row) => (
                <li key={row.id}>
                  <strong>{row.action}</strong>
                  <small>{row.actorEmail ?? 'System'} · {formatDateTime(row.createdAt)}</small>
                </li>
              ))}
            </ol>
          )}
        </article>
      </section>

      <ActionDialog
        open={userDialog !== null}
        title={userDialog ? dialogCopy[userDialog].title : ''}
        description={userDialog ? dialogCopy[userDialog].description : undefined}
        confirmLabel={userDialog ? dialogCopy[userDialog].label : 'Confirm'}
        reasonMode={userDialog ? dialogCopy[userDialog].mode : 'optional'}
        tone={userDialog ? dialogCopy[userDialog].tone : 'primary'}
        onClose={() => setUserDialog(null)}
        onConfirm={async ({ reason }) => {
          if (!userDialog) return;
          await userAction.mutateAsync({ action: userDialog, reason });
        }}
      />

      <ActionDialog
        open={kycDialog !== null}
        title={kycDialog?.decision === 'approve' ? 'Approve KYC submission' : 'Reject KYC submission'}
        description={
          kycDialog?.decision === 'approve'
            ? 'Approval raises the user KYC tier and sends an in-app notification.'
            : 'Explain why the documents were rejected so the user can correct them.'
        }
        confirmLabel={kycDialog?.decision === 'approve' ? 'Approve KYC' : 'Reject KYC'}
        reasonMode={kycDialog?.decision === 'reject' ? 'required' : 'optional'}
        reasonLabel={kycDialog?.decision === 'approve' ? 'Review note' : 'Rejection reason'}
        reasonMaxLength={500}
        tone={kycDialog?.decision === 'reject' ? 'danger' : 'primary'}
        onClose={() => setKycDialog(null)}
        onConfirm={async ({ reason }) => {
          if (!kycDialog) return;
          await kycAction.mutateAsync({ kycId: kycDialog.kyc.id, decision: kycDialog.decision, reason });
        }}
      />
    </div>
  );
}
