'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { RefreshCw, Save, Upload } from 'lucide-react';
import { apiRequest, describeApiError } from '@/lib/api-client';
import { DataTable, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { ActionDialog, FormDialog } from '@/components/people/PeopleUi';
import {
  PlatformStatusBadge,
  PlatformTabs,
  resolvePlatformTab,
} from './PlatformUi';

const TABS = [
  { key: 'general', label: 'General' },
  { key: 'branding', label: 'Branding' },
  { key: 'localization', label: 'Localization' },
  { key: 'feature-flags', label: 'Feature Flags' },
  { key: 'payments', label: 'Payments' },
  { key: 'email-sms', label: 'Email & SMS' },
  { key: 'storage', label: 'Storage' },
  { key: 'maintenance', label: 'Maintenance' },
] as const;
type TabKey = (typeof TABS)[number]['key'];

const CATEGORY_BY_TAB: Record<Exclude<TabKey, 'feature-flags'>, string> = {
  general: 'general',
  branding: 'branding',
  localization: 'localization',
  payments: 'payments',
  'email-sms': 'email_sms',
  storage: 'storage',
  maintenance: 'maintenance',
};

interface SettingItem {
  key: string;
  label: string;
  category: string;
  value: unknown;
  updatedAt: string;
  updatedBy: string | null;
}

interface FeatureFlag {
  id: string;
  key: string;
  description: string | null;
  enabled: boolean;
  updatedAt: string;
}

interface SettingsResponse {
  settings: Record<string, Record<string, unknown>>;
  items: SettingItem[];
  featureFlags: FeatureFlag[];
  twoFactorPolicy: { enforceForAll: boolean; enforceForRoles: string[] };
}

function toInputValue(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (Array.isArray(value)) return value.join(', ');
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function fromInputValue(original: unknown, input: string): unknown {
  if (typeof original === 'boolean') return input === 'true';
  if (typeof original === 'number') {
    const parsed = Number(input);
    if (input.trim() === '' || !Number.isFinite(parsed)) throw new Error('Enter a valid number.');
    return parsed;
  }
  if (Array.isArray(original)) {
    return input
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  }
  if (original !== null && typeof original === 'object') {
    try {
      return JSON.parse(input) as unknown;
    } catch {
      throw new Error('Enter valid JSON for this setting.');
    }
  }
  return input;
}

function readFileBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read the selected file.'));
    reader.readAsDataURL(file);
  });
}

export default function PlatformSettings() {
  const searchParams = useSearchParams();
  const activeTab = resolvePlatformTab(TABS, searchParams.get('tab'));
  const queryClient = useQueryClient();
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [saveOpen, setSaveOpen] = useState(false);
  const [flagAction, setFlagAction] = useState<FeatureFlag | null>(null);
  const [pendingUpload, setPendingUpload] = useState<{
    kind: 'logo' | 'favicon';
    fileName: string;
    contentType: string;
    dataBase64: string;
  } | null>(null);

  const settingsQuery = useQuery({
    queryKey: ['governance', 'settings'],
    queryFn: () => apiRequest<SettingsResponse>('/governance/settings'),
  });

  const category = activeTab === 'feature-flags' ? null : CATEGORY_BY_TAB[activeTab];
  const categoryValues = category ? (settingsQuery.data?.settings[category] ?? {}) : {};
  const categoryItems = category ? (settingsQuery.data?.items.filter((item) => item.category === category) ?? []) : [];
  const categoryKeys = category
    ? Array.from(new Set([...Object.keys(categoryValues), ...categoryItems.map((item) => item.key)]))
    : [];

  useEffect(() => {
    if (!category) return;
    const values: Record<string, string> = {};
    for (const key of categoryKeys) values[key] = toInputValue(categoryValues[key]);
    setFormValues(values);
  }, [activeTab, settingsQuery.dataUpdatedAt]);

  const saveSettings = useMutation({
    mutationFn: (input: { category: string; values: Record<string, unknown>; reason: string; stepUpToken?: string }) =>
      apiRequest<SettingsResponse>('/governance/settings', {
        method: 'PATCH',
        body: { category: input.category, values: input.values, reason: input.reason },
        stepUpToken: input.stepUpToken,
      }),
    onSuccess: () => {
      toast.success('Settings saved');
      void queryClient.invalidateQueries({ queryKey: ['governance', 'settings'] });
    },
    onError: (caught) => toast.error(describeApiError(caught)),
  });

  const toggleFlag = useMutation({
    mutationFn: (input: { key: string; enabled: boolean; reason: string; stepUpToken?: string }) =>
      apiRequest(`/governance/feature-flags/${input.key}`, {
        method: 'PATCH',
        body: { enabled: input.enabled, reason: input.reason },
        stepUpToken: input.stepUpToken,
      }),
    onSuccess: () => {
      toast.success('Feature flag saved');
      void queryClient.invalidateQueries({ queryKey: ['governance', 'settings'] });
    },
    onError: (caught) => toast.error(describeApiError(caught)),
  });

  const uploadAsset = useMutation({
    mutationFn: (input: {
      kind: 'logo' | 'favicon';
      fileName: string;
      contentType: string;
      dataBase64: string;
      reason: string;
      stepUpToken?: string;
    }) =>
      apiRequest<{ key: string; url: string; sizeBytes: number }>('/governance/settings/branding-asset', {
        method: 'POST',
        body: {
          kind: input.kind,
          fileName: input.fileName,
          contentType: input.contentType,
          dataBase64: input.dataBase64,
          reason: input.reason,
        },
        stepUpToken: input.stepUpToken,
      }),
    onSuccess: () => {
      toast.success('Brand asset uploaded to local storage');
      void queryClient.invalidateQueries({ queryKey: ['governance', 'settings'] });
    },
    onError: (caught) => toast.error(describeApiError(caught)),
  });

  async function onPickAsset(kind: 'logo' | 'favicon', file: File | undefined) {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      toast.error('Choose a PNG, JPEG or WebP image.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error('The image must be 5 MB or smaller.');
      return;
    }
    try {
      const dataBase64 = await readFileBase64(file);
      setPendingUpload({ kind, fileName: file.name, contentType: file.type, dataBase64 });
    } catch (caught) {
      toast.error(describeApiError(caught));
    }
  }

  const flagColumns: DataTableColumn<FeatureFlag>[] = [
    {
      key: 'key',
      header: 'Feature flag',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.key}</strong>
          <small>{row.description ?? 'No description'}</small>
        </span>
      ),
      sortable: true,
    },
    {
      key: 'enabled',
      header: 'Status',
      render: (row) => <PlatformStatusBadge status={row.enabled ? 'enabled' : 'disabled'} />,
    },
    {
      key: 'updatedAt',
      header: 'Updated',
      render: (row) => new Date(row.updatedAt).toLocaleString(),
      sortable: true,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => (
        <button type="button" className="console-btn console-btn-secondary" onClick={() => setFlagAction(row)}>
          {row.enabled ? 'Disable' : 'Enable'}
        </button>
      ),
    },
  ];

  if (settingsQuery.isLoading) return <OverviewLoading label="Loading system settings…" />;
  if (settingsQuery.isError || !settingsQuery.data) {
    return <OverviewError message={describeApiError(settingsQuery.error)} onRetry={() => void settingsQuery.refetch()} />;
  }
  const data = settingsQuery.data;

  return (
    <div className="console-page pf-page">
      <PageHead
        eyebrow="Platform · System Settings"
        title="System Settings"
        subtitle="General, branding, localization, feature flags, payments, messaging, storage and maintenance controls. Every change is audited and cached in Redis."
        actions={
          <button type="button" className="console-btn console-btn-secondary" onClick={() => void settingsQuery.refetch()}>
            <RefreshCw size={14} aria-hidden="true" /> Refresh
          </button>
        }
      />
      <PlatformTabs basePath="/platform/settings" tabs={TABS} />

      {activeTab === 'feature-flags' ? (
        <div className="pf-card">
          <div className="pf-card-head">
            <div>
              <h2>Feature flags</h2>
              <p>Toggle platform features. Changes take effect immediately after the cache is cleared.</p>
            </div>
          </div>
          <DataTable
            columns={flagColumns}
            rows={data.featureFlags}
            rowKey={(row) => row.id}
            emptyTitle="No feature flags"
            emptyDescription="Seed or create feature flags to control platform modules."
          />
        </div>
      ) : (
        <>
          {activeTab === 'branding' ? (
            <div className="pf-card">
              <div className="pf-card-head">
                <div>
                  <h2>Brand assets</h2>
                  <p>Uploads are stored in the local public bucket. Remote asset hosts are not allowed.</p>
                </div>
              </div>
              <div className="pf-grid">
                {(['logo', 'favicon'] as const).map((kind) => {
                  const key = kind === 'logo' ? 'logo_url' : 'favicon_url';
                  const current = typeof categoryValues[key] === 'string' ? String(categoryValues[key]) : '';
                  return (
                    <div className="pf-stack" key={kind}>
                      <div className="pf-brand-row">
                        <img className="pf-avatar-preview" src={current || (kind === 'logo' ? '/assets/brand/vocalhive-logo.svg' : '/favicon.ico')} alt="" />
                        <div>
                          <strong>{kind === 'logo' ? 'Brand logo' : 'Favicon'}</strong>
                          <small>{current || 'No file configured'}</small>
                        </div>
                      </div>
                      <label className="console-btn console-btn-secondary pf-inline" style={{ cursor: 'pointer' }}>
                        <Upload size={14} aria-hidden="true" /> Upload {kind}
                        <input
                          type="file"
                          className="pf-file-input"
                          accept="image/png,image/jpeg,image/webp"
                          aria-label={`Upload ${kind}`}
                          onChange={(event) => {
                            void onPickAsset(kind, event.target.files?.[0]);
                            event.target.value = '';
                          }}
                        />
                      </label>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div className="pf-card">
            <div className="pf-card-head">
              <div>
                <h2>{TABS.find((tab) => tab.key === activeTab)?.label} settings</h2>
                <p>Saving requires your password and a reason. Secrets are redacted in the audit log.</p>
              </div>
              <button type="button" className="console-btn console-btn-primary" onClick={() => setSaveOpen(true)} disabled={categoryKeys.length === 0}>
                <Save size={14} aria-hidden="true" /> Save changes
              </button>
            </div>
            {categoryKeys.length === 0 ? (
              <p className="pf-setting-note">No settings are seeded for this category yet.</p>
            ) : (
              <div className="pf-setting-grid">
                {categoryKeys.map((key) => {
                  const item = categoryItems.find((entry) => entry.key === key);
                  const original = categoryValues[key];
                  const value = formValues[key] ?? toInputValue(original);
                  const label = item?.label ?? key.replace(/_/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());
                  const fieldId = `setting-${key}`;
                  const set = (next: string) => setFormValues((previous) => ({ ...previous, [key]: next }));
                  if (typeof original === 'boolean') {
                    return (
                      <label className="pp-field" key={key} htmlFor={fieldId}>
                        <span>{label}</span>
                        <select id={fieldId} value={value} onChange={(event) => set(event.target.value)}>
                          <option value="true">Enabled</option>
                          <option value="false">Disabled</option>
                        </select>
                      </label>
                    );
                  }
                  if (original !== null && typeof original === 'object' && !Array.isArray(original)) {
                    return (
                      <label className="pp-field" key={key} htmlFor={fieldId}>
                        <span>{label} (JSON)</span>
                        <textarea id={fieldId} rows={4} value={value} onChange={(event) => set(event.target.value)} />
                      </label>
                    );
                  }
                  return (
                    <label className="pp-field" key={key} htmlFor={fieldId}>
                      <span>{label}{Array.isArray(original) ? ' (comma separated)' : ''}</span>
                      <input
                        id={fieldId}
                        type={typeof original === 'number' ? 'number' : 'text'}
                        value={value}
                        onChange={(event) => set(event.target.value)}
                      />
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}

      <FormDialog
        open={saveOpen}
        title={`Save ${TABS.find((tab) => tab.key === activeTab)?.label} settings`}
        description="This change is written to the audit log with before and after values."
        confirmLabel="Save settings"
        requireStepUp
        onClose={() => setSaveOpen(false)}
        onSubmit={async (form, options) => {
          if (!category) return;
          const values: Record<string, unknown> = {};
          for (const key of categoryKeys) {
            const original = categoryValues[key];
            values[key] = fromInputValue(original, formValues[key] ?? toInputValue(original));
          }
          const reason = String(form.get('reason') ?? '').trim();
          if (reason.length < 2) throw new Error('Enter a reason with at least 2 characters.');
          await saveSettings.mutateAsync({ category, values, reason, stepUpToken: options.stepUpToken });
        }}
      >
        <label className="pp-field">
          <span>Reason</span>
          <input name="reason" required minLength={2} maxLength={300} placeholder="Why are these settings changing?" />
        </label>
      </FormDialog>

      <FormDialog
        open={pendingUpload !== null}
        title={pendingUpload ? `Upload ${pendingUpload.kind}` : 'Upload brand asset'}
        description="The file is stored in the local S3 public bucket and the branding URL is updated."
        confirmLabel="Upload asset"
        requireStepUp
        onClose={() => setPendingUpload(null)}
        onSubmit={async (form, options) => {
          if (!pendingUpload) return;
          const reason = String(form.get('reason') ?? '').trim();
          if (reason.length < 2) throw new Error('Enter a reason with at least 2 characters.');
          await uploadAsset.mutateAsync({ ...pendingUpload, reason, stepUpToken: options.stepUpToken });
        }}
      >
        {pendingUpload ? (
          <p className="pf-setting-note">
            {pendingUpload.fileName} · {pendingUpload.contentType}
          </p>
        ) : null}
        <label className="pp-field">
          <span>Reason</span>
          <input name="reason" required minLength={2} maxLength={300} placeholder="Why is this brand asset changing?" />
        </label>
      </FormDialog>

      <ActionDialog
        open={flagAction !== null}
        title={flagAction ? `${flagAction.enabled ? 'Disable' : 'Enable'} ${flagAction.key}` : ''}
        description="Feature flag changes are audited and require step-up verification."
        confirmLabel={flagAction?.enabled ? 'Disable flag' : 'Enable flag'}
        requireStepUp
        tone={flagAction?.enabled ? 'danger' : 'primary'}
        onClose={() => setFlagAction(null)}
        onConfirm={async ({ reason, stepUpToken }) => {
          if (!flagAction) return;
          await toggleFlag.mutateAsync({ key: flagAction.key, enabled: !flagAction.enabled, reason: reason ?? '', stepUpToken });
        }}
      />
    </div>
  );
}
