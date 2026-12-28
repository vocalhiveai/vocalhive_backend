'use client';

import { useState, type CSSProperties } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowLeft, FileText, RefreshCw, Star } from 'lucide-react';
import { apiRequest, describeApiError } from '@/lib/api-client';
import type { PeopleCreatorDetail } from '@/lib/contracts';
import { DataTable, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { formatDateTime, formatDay, formatMinor, formatNumber } from '@/components/overview/format';
import { ActionDialog, InitialsAvatar, PeopleKpi, PeopleStatusBadge, usePermissions } from './PeopleUi';

type CreatorAction = 'verify' | 'reject' | 'suspend' | 'feature';

export default function PeopleCreatorDetail({ creatorId }: { creatorId: string }) {
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const [dialog, setDialog] = useState<CreatorAction | null>(null);

  const query = useQuery({
    queryKey: ['people', 'creator', creatorId],
    queryFn: () => apiRequest<PeopleCreatorDetail>(`/people/creators/${creatorId}`),
  });

  const mutation = useMutation({
    mutationFn: (input: { action: CreatorAction; reason?: string; featured?: boolean }) => {
      const body =
        input.action === 'feature'
          ? { featured: input.featured ?? true }
          : input.action === 'verify'
            ? {}
            : { reason: input.reason };
      return apiRequest<PeopleCreatorDetail>(`/people/creators/${creatorId}/${input.action}`, {
        method: 'POST',
        body,
      });
    },
    onSuccess: (_, variables) => {
      const labels: Record<CreatorAction, string> = {
        verify: 'Creator verified.',
        reject: 'Creator rejected.',
        suspend: 'Creator suspended.',
        feature: variables.featured ? 'Creator featured.' : 'Creator unfeatured.',
      };
      toast.success(labels[variables.action]);
      void queryClient.invalidateQueries({ queryKey: ['people', 'creator', creatorId] });
      void queryClient.invalidateQueries({ queryKey: ['people', 'creators'] });
    },
  });

  if (query.isLoading) return <OverviewLoading label="Loading creator profile…" />;
  if (query.isError || !query.data) {
    return (
      <div className="console-page">
        <OverviewError message={describeApiError(query.error)} onRetry={() => void query.refetch()} />
      </div>
    );
  }

  const creator = query.data;
  const canManage = can('people.creators.manage');
  const fullName = creator.displayName;

  const payoutColumns: DataTableColumn<PeopleCreatorDetail['payouts'][number]>[] = [
    { key: 'reference', header: 'Payout', render: (row) => <span className="ov-mono">{row.reference}</span> },
    {
      key: 'amountMinor',
      header: 'Amount',
      align: 'right',
      render: (row) => formatMinor(Number(row.amountMinor), row.currency),
    },
    { key: 'status', header: 'Status', render: (row) => <PeopleStatusBadge status={row.status} /> },
    { key: 'createdAt', header: 'Requested', render: (row) => <span className="ov-mono">{formatDateTime(row.createdAt)}</span> },
    { key: 'paidAt', header: 'Paid', render: (row) => (row.paidAt ? <span className="ov-mono">{formatDateTime(row.paidAt)}</span> : '—') },
  ];

  const trackColumns: DataTableColumn<PeopleCreatorDetail['tracks'][number]>[] = [
    { key: 'title', header: 'Track', render: (row) => <strong>{row.title}</strong> },
    { key: 'status', header: 'Status', render: (row) => <PeopleStatusBadge status={row.status} /> },
    { key: 'streamCount', header: 'Streams', align: 'right', render: (row) => formatNumber(Number(row.streamCount)) },
    { key: 'createdAt', header: 'Created', render: (row) => <span className="ov-mono">{formatDateTime(row.createdAt)}</span> },
  ];

  const dialogCopy: Record<CreatorAction, { title: string; description: string; label: string; mode: 'required' | 'none'; tone: 'primary' | 'danger' }> = {
    verify: {
      title: `Verify ${fullName}`,
      description: 'The creator can publish and earn on VocalHive.',
      label: 'Verify creator',
      mode: 'none',
      tone: 'primary',
    },
    reject: {
      title: `Reject ${fullName}`,
      description: 'The applicant sees this reason in their creator application.',
      label: 'Reject creator',
      mode: 'required',
      tone: 'danger',
    },
    suspend: {
      title: `Suspend ${fullName}`,
      description: 'Suspension blocks the creator from active earning and publishing.',
      label: 'Suspend creator',
      mode: 'required',
      tone: 'danger',
    },
    feature: {
      title: creator.featured ? `Unfeature ${fullName}` : `Feature ${fullName}`,
      description: creator.featured ? 'Remove this creator from featured placements.' : 'Show this creator in featured placements.',
      label: creator.featured ? 'Unfeature creator' : 'Feature creator',
      mode: 'none',
      tone: 'primary',
    },
  };

  return (
    <div className="console-page" style={{ '--module-accent': '#6d3ee8' } as CSSProperties}>
      <PageHead
        eyebrow="People & Access · Creator detail"
        title={fullName}
        subtitle={`@${creator.handle} · ${creator.creatorType} · joined ${formatDay(creator.createdAt.slice(0, 10))}`}
        actions={
          <>
            <Link href="/people/creators" className="console-btn console-btn-secondary">
              <ArrowLeft size={14} aria-hidden="true" /> Back to creators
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
                {creator.status !== 'verified' ? (
                  <button type="button" className="console-btn console-btn-primary" onClick={() => setDialog('verify')}>
                    Verify
                  </button>
                ) : null}
                {creator.status !== 'rejected' ? (
                  <button type="button" className="console-btn console-btn-danger" onClick={() => setDialog('reject')}>
                    Reject
                  </button>
                ) : null}
                {creator.status !== 'suspended' ? (
                  <button type="button" className="console-btn console-btn-danger" onClick={() => setDialog('suspend')}>
                    Suspend
                  </button>
                ) : null}
                <button type="button" className="console-btn console-btn-secondary" onClick={() => setDialog('feature')}>
                  <Star size={14} aria-hidden="true" /> {creator.featured ? 'Unfeature' : 'Feature'}
                </button>
              </>
            ) : null}
          </>
        }
      />

      <section className="pp-profile-grid" aria-label="Creator profile and earnings">
        <article className="pp-card">
          <div className="pp-profile-hero">
            <div className="pp-profile-identity">
              <InitialsAvatar name={fullName} size={54} />
              <div>
                <h2>{fullName}</h2>
                <p>@{creator.handle} · {creator.email ?? 'No email'}</p>
              </div>
            </div>
            <div className="pp-chips">
              <PeopleStatusBadge status={creator.status} />
              {creator.featured ? <span className="pp-wallet-chip"><Star size={11} aria-hidden="true" /> Featured</span> : null}
              <span className="pp-wallet-chip">KYC Tier {creator.profile.kycTier}</span>
              {creator.isSample ? <span className="pp-sample-pill">Sample data</span> : null}
            </div>
            {creator.rejectionReason ? <p className="ov-inline-error">{creator.rejectionReason}</p> : null}
            <dl className="pp-meta-grid">
              <div><dt>Creator type</dt><dd>{creator.creatorType}</dd></div>
              <div><dt>Verified</dt><dd>{creator.verifiedAt ? formatDateTime(creator.verifiedAt) : 'Not verified'}</dd></div>
              <div><dt>Email verified</dt><dd>{creator.profile.emailVerifiedAt ? formatDateTime(creator.profile.emailVerifiedAt) : 'No'}</dd></div>
              <div><dt>Phone verified</dt><dd>{creator.profile.phoneVerifiedAt ? formatDateTime(creator.profile.phoneVerifiedAt) : 'No'}</dd></div>
              <div><dt>Location</dt><dd>{[creator.profile.city, creator.profile.region, creator.profile.country].filter(Boolean).join(', ') || '—'}</dd></div>
              <div><dt>Bio</dt><dd>{creator.profile.bio ?? '—'}</dd></div>
            </dl>
          </div>
        </article>
        <div className="pp-stack">
          <section className="ov-kpi-grid ov-kpi-grid-small" aria-label="Earnings and audience">
            <PeopleKpi label="Total earnings" value={formatMinor(Number(creator.totalEarningsMinor), creator.currency)} color="#0b815a" />
            <PeopleKpi label="Paid out" value={formatMinor(Number(creator.earnings.paidPayoutsMinor), creator.currency)} color="#2f5be0" />
            <PeopleKpi label="Pending payouts" value={formatMinor(Number(creator.earnings.pendingPayoutsMinor), creator.currency)} color="#d97706" />
            <PeopleKpi label="Followers" value={formatNumber(creator.audience.followersCount)} color="#6d3ee8" />
          </section>
          <article className="pp-card">
            <div className="pp-card-head">
              <div>
                <h2>Gift statistics</h2>
                <p>Gifts received from fans and livestream viewers.</p>
              </div>
            </div>
            <dl className="pp-meta-grid">
              <div><dt>Gifts received</dt><dd>{formatNumber(creator.giftStats.giftsReceivedCount)}</dd></div>
              <div><dt>Coins received</dt><dd>{formatNumber(Number(creator.giftStats.coinsReceived))} coins</dd></div>
              <div><dt>Payout count</dt><dd>{formatNumber(creator.earnings.payoutCount)}</dd></div>
              <div><dt>Audience</dt><dd>{[creator.audience.city, creator.audience.region, creator.audience.country].filter(Boolean).join(', ') || '—'}</dd></div>
            </dl>
          </article>
        </div>
      </section>

      <section className="pp-card" aria-label="Creator payouts">
        <div className="pp-card-head">
          <div>
            <h2>Payouts</h2>
            <p>Recent payout requests for this creator.</p>
          </div>
          <Link href="/people/creator-payouts" className="ov-inline-link">
            Open creator payouts
          </Link>
        </div>
        <DataTable
          columns={payoutColumns}
          rows={creator.payouts}
          rowKey={(row) => row.id}
          density="compact"
          caption="Creator payouts"
          emptyTitle="No payouts yet"
          emptyDescription="Payout requests appear here after the creator requests a withdrawal."
        />
      </section>

      <section className="pp-detail-grid" aria-label="Tracks and verification">
        <article className="pp-card">
          <div className="pp-card-head">
            <div>
              <h2>Tracks and content</h2>
              <p>Latest music owned by this creator.</p>
            </div>
          </div>
          <DataTable
            columns={trackColumns}
            rows={creator.tracks}
            rowKey={(row) => row.id}
            density="compact"
            caption="Creator tracks"
            emptyTitle="No tracks yet"
            emptyDescription="Published and draft tracks appear here."
          />
        </article>
        <article className="pp-card">
          <div className="pp-card-head">
            <div>
              <h2>Verification documents</h2>
              <p>Signed links to the creator KYC documents.</p>
            </div>
          </div>
          {creator.kycVerifications.length === 0 ? (
            <p className="pp-empty-note">No KYC submissions for this creator.</p>
          ) : (
            creator.kycVerifications.map((kyc) => (
              <div key={kyc.id} className="pp-kyc-card">
                <div className="pp-kyc-head">
                  <strong>Tier {kyc.tier} · {kyc.bvnMasked ?? 'No BVN'}</strong>
                  <PeopleStatusBadge status={kyc.status} />
                </div>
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
                ) : (
                  <p className="pp-muted">No document files attached.</p>
                )}
                <small className="pp-muted">
                  Submitted {formatDateTime(kyc.createdAt)}
                  {kyc.reviewedAt ? ` · reviewed ${formatDateTime(kyc.reviewedAt)}` : ''}
                </small>
              </div>
            ))
          )}
        </article>
      </section>

      <ActionDialog
        open={dialog !== null}
        title={dialog ? dialogCopy[dialog].title : ''}
        description={dialog ? dialogCopy[dialog].description : undefined}
        confirmLabel={dialog ? dialogCopy[dialog].label : 'Confirm'}
        reasonMode={dialog ? dialogCopy[dialog].mode : 'none'}
        reasonLabel={dialog === 'reject' ? 'Rejection reason' : 'Suspension reason'}
        tone={dialog ? dialogCopy[dialog].tone : 'primary'}
        onClose={() => setDialog(null)}
        onConfirm={async ({ reason }) => {
          if (!dialog) return;
          await mutation.mutateAsync({
            action: dialog,
            reason,
            ...(dialog === 'feature' ? { featured: !creator.featured } : {}),
          });
        }}
      />
    </div>
  );
}
