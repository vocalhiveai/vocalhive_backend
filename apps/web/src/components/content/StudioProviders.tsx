'use client';

import { useState, type CSSProperties } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Plus, RefreshCw, ShieldCheck, Wifi } from 'lucide-react';
import { apiRequest, describeApiError } from '@/lib/api-client';
import type { StudioProviderItem } from '@/lib/contracts';
import { DataTable, ExportButton, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { ActionDialog, FormDialog, usePermissions } from '@/components/people/PeopleUi';
import { ContentCard, ContentStatusBadge, money, when } from './ContentUi';

type ProviderDialog =
  | { kind: 'status'; provider: StudioProviderItem }
  | { kind: 'edit'; provider: StudioProviderItem };

export default function StudioProviders() {
  const { can } = usePermissions();
  const canManage = can('content.ai_providers.manage');
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<ProviderDialog | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  const query = useQuery({
    queryKey: ['content', 'studio', 'providers'],
    queryFn: () => apiRequest<StudioProviderItem[]>('/studio/providers'),
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['content', 'studio'] });
  const updateMutation = useMutation({
    mutationFn: ({ id, body, stepUpToken }: { id: string; body: Record<string, unknown>; stepUpToken?: string }) =>
      apiRequest(`/studio/providers/${id}`, { method: 'PATCH', body, stepUpToken }),
    onSuccess: () => {
      toast.success('Provider updated');
      setDialog(null);
      void invalidate();
    },
  });
  const testMutation = useMutation({
    mutationFn: (id: string) => apiRequest<{ ok: boolean; latencyMs: number; message: string }>(`/studio/providers/${id}/test`, { method: 'POST', body: {} }),
    onSuccess: (result) => {
      toast[result.ok ? 'success' : 'error'](result.message);
      void invalidate();
    },
    onError: (error) => toast.error(describeApiError(error)),
  });
  const createMutation = useMutation({
    mutationFn: ({ body, stepUpToken }: { body: Record<string, unknown>; stepUpToken?: string }) =>
      apiRequest('/studio/providers', { method: 'POST', body, stepUpToken }),
    onSuccess: () => {
      toast.success('Provider added. It starts disabled.');
      setCreateOpen(false);
      void invalidate();
    },
  });

  const columns: DataTableColumn<StudioProviderItem>[] = [
    {
      key: 'name',
      header: 'Provider',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.name}</strong>
          <small className="ct-mono">{row.key}</small>
        </span>
      ),
    },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'maskedKey', header: 'API key', render: (row) => <span className="ct-mono">{row.maskedKey ?? 'Not configured'}</span> },
    { key: 'routingWeight', header: 'Routing weight', align: 'right', render: (row) => `${row.routingWeight}%` },
    { key: 'latencyMs', header: 'Latency', align: 'right', render: (row) => (row.latencyMs ? `${row.latencyMs} ms` : '—') },
    { key: 'successRate', header: 'Success rate', align: 'right', render: (row) => (row.successRate !== null ? `${row.successRate}%` : '—') },
    { key: 'costPerCallMinor', header: 'Cost / call', align: 'right', render: (row) => money(row.costPerCallMinor) },
    { key: 'lastCheckedAt', header: 'Last tested', render: (row) => when(row.lastCheckedAt) },
    {
      key: 'models',
      header: 'Models',
      render: (row) => `${row.models.length} model${row.models.length === 1 ? '' : 's'}`,
    },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: StudioProviderItem) => (
              <span className="ct-row-actions">
                <button
                  type="button"
                  className="console-btn console-btn-secondary"
                  onClick={() => testMutation.mutate(row.id)}
                  disabled={testMutation.isPending}
                >
                  <Wifi size={13} aria-hidden="true" /> Test
                </button>
                <button type="button" className="console-btn console-btn-secondary" onClick={() => setDialog({ kind: 'status', provider: row })}>
                  {row.status === 'active' ? 'Disable' : 'Enable'}
                </button>
                <button type="button" className="console-btn console-btn-secondary" onClick={() => setDialog({ kind: 'edit', provider: row })}>
                  Edit
                </button>
              </span>
            ),
          },
        ]
      : []),
  ];

  const providers = query.data ?? [];

  return (
    <div className="console-page" style={{ '--module-accent': '#6d3ee8' } as CSSProperties}>
      <PageHead
        eyebrow="Content · Vocal Studio"
        title="AI Providers"
        subtitle="Provider keys are masked. Routing weights decide how generation traffic is shared."
        actions={
          <>
            <Link className="console-btn console-btn-secondary" href="/content/vocal-studio">
              Back to Vocal Studio
            </Link>
            <button type="button" className="console-btn console-btn-secondary" onClick={() => void invalidate()}>
              <RefreshCw size={14} aria-hidden="true" /> Refresh
            </button>
            {canManage ? (
              <button type="button" className="console-btn console-btn-primary" onClick={() => setCreateOpen(true)}>
                <Plus size={14} aria-hidden="true" /> Add provider
              </button>
            ) : null}
          </>
        }
      />

      {query.isLoading ? (
        <OverviewLoading label="Loading AI providers…" />
      ) : query.isError ? (
        <OverviewError message={describeApiError(query.error)} onRetry={() => void query.refetch()} />
      ) : (
        <div style={{ display: 'grid', gap: 16 }}>
          <div className="ct-kv">
            <div><span>Active providers</span><strong>{providers.filter((provider) => provider.status === 'active').length}</strong></div>
            <div><span>Awaiting access</span><strong>{providers.filter((provider) => provider.status === 'awaiting_access').length}</strong></div>
            <div><span>Models in catalogue</span><strong>{providers.reduce((sum, provider) => sum + provider.models.length, 0)}</strong></div>
            <div><span>Masked keys</span><strong>{providers.filter((provider) => provider.secretConfigured).length}</strong></div>
          </div>
          <ContentCard title="Provider connections" subtitle="Mureka is active. Suno is awaiting access and has no endpoint.">
            <DataTable
              columns={columns}
              rows={providers}
              rowKey={(row) => row.id}
              emptyTitle="No AI providers"
              caption="AI providers"
            />
          </ContentCard>
          <ExportButton filename="ai-providers" columns={[{ key: 'name', header: 'Provider' }, { key: 'key', header: 'Key' }, { key: 'status', header: 'Status' }, { key: 'routingWeight', header: 'Routing weight' }, { key: 'maskedKey', header: 'Masked key' }]} rows={providers.map((provider) => ({ ...provider }))} />
        </div>
      )}

      <ActionDialog
        open={dialog?.kind === 'status'}
        title={dialog?.kind === 'status' ? `${dialog.provider.status === 'active' ? 'Disable' : 'Enable'} ${dialog.provider.name}` : ''}
        description="This changes how the provider is routed for Studio calls."
        confirmLabel={dialog?.kind === 'status' ? (dialog.provider.status === 'active' ? 'Disable provider' : 'Enable provider') : 'Continue'}
        requireStepUp
        tone={dialog?.kind === 'status' && dialog.provider.status === 'active' ? 'danger' : 'primary'}
        onClose={() => setDialog(null)}
        onConfirm={async ({ reason, stepUpToken }) => {
          if (dialog?.kind !== 'status') return;
          const next = dialog.provider.status === 'active' ? 'disabled' : 'active';
          await updateMutation.mutateAsync({
            id: dialog.provider.id,
            body: { status: next, reason: reason ?? 'Status change from console' },
            stepUpToken,
          });
        }}
      />

      <FormDialog
        key={dialog?.kind === 'edit' ? dialog.provider.id : 'no-edit'}
        open={dialog?.kind === 'edit'}
        title={dialog?.kind === 'edit' ? `Edit ${dialog.provider.name}` : 'Edit AI provider'}
        description="Update the base URL, routing weight or API key. High-risk provider changes need step-up verification."
        confirmLabel="Save provider"
        requireStepUp
        onClose={() => setDialog(null)}
        onSubmit={async (form, { stepUpToken }) => {
          if (dialog?.kind !== 'edit') return;
          const baseUrl = String(form.get('baseUrl') ?? '').trim();
          const apiKey = String(form.get('apiKey') ?? '').trim();
          await updateMutation.mutateAsync({
            id: dialog.provider.id,
            body: {
              routingWeight: Number(form.get('routingWeight') ?? dialog.provider.routingWeight),
              ...(baseUrl ? { baseUrl } : {}),
              ...(apiKey ? { apiKey } : {}),
              reason: String(form.get('reason') ?? ''),
            },
            stepUpToken,
          });
        }}
      >
        <label className="ct-field"><span>Base URL (optional)</span><input name="baseUrl" type="url" defaultValue={dialog?.kind === 'edit' ? dialog.provider.baseUrl ?? '' : ''} placeholder="https://api.example.test" /></label>
        <label className="ct-field"><span>API key (optional)</span><input name="apiKey" type="password" autoComplete="off" placeholder={dialog?.provider.secretConfigured ? 'Leave blank to keep the current key' : 'Stored as a masked secret'} /></label>
        <label className="ct-field"><span>Routing weight</span><input name="routingWeight" type="number" min={0} max={1000} required defaultValue={dialog?.kind === 'edit' ? dialog.provider.routingWeight : 100} /></label>
        <label className="ct-field"><span>Reason</span><textarea name="reason" rows={2} required minLength={2} /></label>
      </FormDialog>

      <FormDialog
        open={createOpen}
        title="Add AI provider"
        description="A new provider starts disabled. Test the connection before you enable it."
        confirmLabel="Add provider"
        requireStepUp
        onClose={() => setCreateOpen(false)}
        onSubmit={async (form, { stepUpToken }) => {
          await createMutation.mutateAsync({
            body: {
              key: String(form.get('key') ?? ''),
              name: String(form.get('name') ?? ''),
              baseUrl: String(form.get('baseUrl') ?? '') || undefined,
              routingWeight: Number(form.get('routingWeight') ?? 100),
              apiKey: String(form.get('apiKey') ?? '') || undefined,
              reason: String(form.get('reason') ?? ''),
            },
            stepUpToken,
          });
        }}
      >
        <label className="ct-field"><span>Provider key</span><input name="key" placeholder="e.g. suno" required minLength={2} /></label>
        <label className="ct-field"><span>Display name</span><input name="name" placeholder="e.g. Suno" required minLength={2} /></label>
        <label className="ct-field"><span>Base URL (optional)</span><input name="baseUrl" type="url" placeholder="https://api.example.test" /></label>
        <label className="ct-field"><span>API key (optional)</span><input name="apiKey" type="password" autoComplete="off" placeholder="Stored as a masked secret" /></label>
        <label className="ct-field"><span>Routing weight</span><input name="routingWeight" type="number" min={0} max={1000} defaultValue={100} /></label>
        <label className="ct-field"><span>Reason</span><textarea name="reason" rows={2} required minLength={2} /></label>
      </FormDialog>
      <p style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--text-muted)', fontSize: 12 }}>
        <ShieldCheck size={14} aria-hidden="true" /> High-risk provider changes need step-up verification and write an audit row.
      </p>
    </div>
  );
}
