'use client';

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import { Icon } from './icons';
import {
  describeSetupError,
  isSetupLocked,
  setupRequest,
  type AdminAccountResult,
  type CacheTestResult,
  type CompleteResult,
  type DatabaseMigrateResult,
  type DatabaseTestResult,
  type DemoDataResult,
  type GeneralResult,
  type IntegrationSecretMask,
  type IntegrationsResult,
  type SetupProgress,
  type SetupStatus,
  type StorageInitResult,
  type StorageTestResult,
  type WizardChoices,
} from './setup-api';

function Spinner() {
  return <span className="setup-spinner" aria-hidden="true" />;
}

function Alert({
  tone = 'danger',
  children,
}: {
  tone?: 'danger' | 'success' | 'info' | 'warning';
  children: ReactNode;
}) {
  return (
    <div className={`setup-alert setup-alert-${tone}`} role={tone === 'danger' ? 'alert' : 'status'}>
      <Icon name={tone === 'success' ? 'check' : tone === 'info' ? 'spark' : 'alert'} size={16} />
      <div>{children}</div>
    </div>
  );
}

function StepFooter({ children }: { children: ReactNode }) {
  return <div className="setup-step-footer">{children}</div>;
}

/* ------------------------------------------------------------------ */
/* Step 1: Requirements                                                */
/* ------------------------------------------------------------------ */

export interface RequirementsStepProps {
  status: SetupStatus | null;
  refreshing: boolean;
  error: string | null;
  onRetry: () => void | Promise<void>;
  onContinue: () => void;
}

export function RequirementsStep({ status, refreshing, error, onRetry, onContinue }: RequirementsStepProps) {
  const checks = status?.checks ?? [];
  const met = Boolean(status?.requirementsMet);
  return (
    <div className="setup-step-body">
      {error && <Alert>{error}</Alert>}
      {!status && !error && (
        <div className="setup-loading-inline">
          <Spinner /> Loading requirement checks…
        </div>
      )}
      {status && checks.length > 0 && (
        <div className="setup-check-list">
          {checks.map((check) => (
            <div key={check.key} className={`setup-check-row ${check.ok ? 'is-ok' : 'is-fail'}`}>
              <span className={`setup-check-icon ${check.ok ? 'is-ok' : 'is-fail'}`}>
                <Icon name={check.ok ? 'check' : 'alert'} size={15} />
              </span>
              <div className="setup-check-copy">
                <div className="setup-check-label">
                  {check.label}
                  {typeof check.latencyMs === 'number' && <span className="setup-latency">{check.latencyMs} ms</span>}
                </div>
                <div className="setup-check-detail">{check.detail}</div>
              </div>
              <span className={`setup-pill ${check.ok ? 'is-ok' : 'is-fail'}`}>{check.ok ? 'Pass' : 'Fail'}</span>
            </div>
          ))}
        </div>
      )}
      {status && (
        <Alert tone={met ? 'success' : 'warning'}>
          {met
            ? 'All requirements passed. You can continue to general settings.'
            : 'One or more requirements failed. Fix the service, then select Retry checks. You cannot continue until every check passes.'}
        </Alert>
      )}
      <StepFooter>
        <button
          type="button"
          className="setup-btn setup-btn-secondary"
          onClick={() => void onRetry()}
          disabled={refreshing}
        >
          {refreshing ? (
            <>
              <Spinner /> Checking…
            </>
          ) : (
            <>
              <Icon name="refresh" /> Retry checks
            </>
          )}
        </button>
        <button type="button" className="setup-btn setup-btn-primary" onClick={onContinue} disabled={!met}>
          {met ? (
            <>
              Continue to general settings <Icon name="arrow-right" />
            </>
          ) : (
            'Fix failed checks to continue'
          )}
        </button>
      </StepFooter>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Step 2: General                                                     */
/* ------------------------------------------------------------------ */

export interface GeneralStepProps {
  token: string;
  alreadyComplete: boolean;
  initial: WizardChoices;
  onComplete: (details: WizardChoices) => void;
  onLocked: () => void;
}

interface LogoDraft {
  name: string;
  contentType: string;
  base64: string;
  preview: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function GeneralStep({ token, alreadyComplete, initial, onComplete, onLocked }: GeneralStepProps) {
  const [platformName, setPlatformName] = useState(() => initial.platformName ?? 'VocalHive');
  const [adminUrl, setAdminUrl] = useState(() => initial.adminUrl ?? 'http://localhost:3000');
  const [supportEmail, setSupportEmail] = useState(() => initial.supportEmail ?? '');
  const [defaultCurrency, setDefaultCurrency] = useState(() => initial.defaultCurrency ?? 'NGN');
  const [timezone, setTimezone] = useState(() => initial.timezone ?? 'Africa/Lagos');
  const [locale, setLocale] = useState(() => initial.locale ?? 'en-NG');
  const [logo, setLogo] = useState<LogoDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  function handleLogoChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setError(null);
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setLogo(null);
      setError('Logo must be a PNG, JPEG or WebP image.');
      event.target.value = '';
      return;
    }
    if (file.size > 1_400_000) {
      setLogo(null);
      setError('Logo must be 1.4 MB or smaller.');
      event.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      const comma = reader.result.indexOf(',');
      if (comma <= 0) return;
      setLogo({
        name: file.name,
        contentType: file.type,
        base64: reader.result.slice(comma + 1),
        preview: reader.result,
      });
    };
    reader.onerror = () => setError('Could not read that image. Try another file.');
    reader.readAsDataURL(file);
  }

  function clearLogo() {
    setLogo(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const name = platformName.trim();
    const url = adminUrl.trim().replace(/\/+$/, '');
    const email = supportEmail.trim();
    const currency = defaultCurrency.trim().toUpperCase();
    const tz = timezone.trim();
    const loc = locale.trim();

    if (name.length < 2) {
      setError('Enter a platform name with at least 2 characters.');
      return;
    }
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('protocol');
    } catch {
      setError('Admin URL must be a full http:// or https:// address.');
      return;
    }
    if (!EMAIL_PATTERN.test(email)) {
      setError('Enter a valid support email address.');
      return;
    }
    if (!/^[A-Z]{3}$/.test(currency)) {
      setError('Currency must be a three-letter code such as NGN.');
      return;
    }
    if (!tz) {
      setError('Enter a default timezone.');
      return;
    }
    if (!loc) {
      setError('Enter a default locale.');
      return;
    }

    setBusy(true);
    try {
      const data = await setupRequest<GeneralResult>('/general', token, {
        method: 'POST',
        body: {
          platformName: name,
          adminUrl: url,
          supportEmail: email,
          defaultCurrency: currency,
          timezone: tz,
          locale: loc,
          ...(logo ? { logo: { contentType: logo.contentType, base64: logo.base64 } } : {}),
        },
      });
      onComplete({
        platformName: data.platformName ?? name,
        adminUrl: data.adminUrl ?? url,
        supportEmail: data.supportEmail ?? email,
        defaultCurrency: data.defaultCurrency ?? currency,
        timezone: data.timezone ?? tz,
        locale: data.locale ?? loc,
      });
    } catch (caught) {
      if (isSetupLocked(caught)) {
        onLocked();
        return;
      }
      setError(describeSetupError(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="setup-step-body" onSubmit={(event) => void handleSubmit(event)} noValidate>
      {alreadyComplete && (
        <Alert tone="info">General settings are already saved. Saving again updates these values.</Alert>
      )}
      {error && <Alert>{error}</Alert>}
      <div className="setup-form-grid">
        <label className="setup-field setup-span-2">
          <span className="setup-label">Platform name</span>
          <input
            className="setup-input"
            value={platformName}
            onChange={(event) => setPlatformName(event.target.value)}
            placeholder="VocalHive"
            autoComplete="organization"
            maxLength={120}
            required
          />
          <span className="setup-hint">Shown in the admin console, emails and browser title.</span>
        </label>

        <label className="setup-field setup-span-2">
          <span className="setup-label">Admin URL</span>
          <input
            className="setup-input"
            value={adminUrl}
            onChange={(event) => setAdminUrl(event.target.value)}
            placeholder="https://admin.example.com"
            inputMode="url"
            autoComplete="url"
            required
          />
          <span className="setup-hint">Public address people use to open the admin console.</span>
        </label>

        <label className="setup-field setup-span-2">
          <span className="setup-label">Support email</span>
          <input
            className="setup-input"
            type="email"
            value={supportEmail}
            onChange={(event) => setSupportEmail(event.target.value)}
            placeholder="support@example.com"
            autoComplete="email"
            required
          />
          <span className="setup-hint">Receives support contact messages from the platform.</span>
        </label>

        <label className="setup-field setup-span-2">
          <span className="setup-label">Default currency</span>
          <select
            className="setup-input"
            value={defaultCurrency}
            onChange={(event) => setDefaultCurrency(event.target.value)}
          >
            <option value="NGN">NGN — Nigerian Naira</option>
            <option value="GHS">GHS — Ghanaian Cedi</option>
            <option value="KES">KES — Kenyan Shilling</option>
            <option value="USD">USD — US Dollar</option>
          </select>
          <span className="setup-hint">The base currency for plans, payments and reports.</span>
        </label>

        <label className="setup-field">
          <span className="setup-label">Timezone</span>
          <input
            className="setup-input"
            value={timezone}
            onChange={(event) => setTimezone(event.target.value)}
            placeholder="Africa/Lagos"
            required
          />
          <span className="setup-hint">IANA name. Example: Africa/Lagos.</span>
        </label>

        <label className="setup-field">
          <span className="setup-label">Locale</span>
          <input
            className="setup-input"
            value={locale}
            onChange={(event) => setLocale(event.target.value)}
            placeholder="en-NG"
            required
          />
          <span className="setup-hint">Language and region. Example: en-NG.</span>
        </label>

        <div className="setup-field setup-span-2">
          <span className="setup-label">Platform logo (optional)</span>
          <div className="setup-logo-upload">
            {logo ? (
              <div className="setup-logo-preview-wrap">
                <img src={logo.preview} alt="Selected platform logo" className="setup-logo-preview" />
                <div className="setup-logo-meta">
                  <strong>{logo.name}</strong>
                  <span>{logo.contentType.replace('image/', '').toUpperCase()}</span>
                </div>
              </div>
            ) : (
              <div className="setup-logo-empty">
                <Icon name="upload" size={18} />
                <span>No logo selected. The default VocalHive mark is used.</span>
              </div>
            )}
            <div className="setup-logo-actions">
              <label className="setup-btn setup-btn-secondary setup-file-btn">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleLogoChange}
                />
                {logo ? 'Choose another' : 'Choose logo'}
              </label>
              {logo && (
                <button type="button" className="setup-btn setup-btn-ghost" onClick={clearLogo}>
                  Remove
                </button>
              )}
            </div>
          </div>
          <span className="setup-hint">PNG, JPEG or WebP, up to 1.4 MB. Stored in the public branding bucket.</span>
        </div>
      </div>

      <StepFooter>
        {alreadyComplete && (
          <button
            type="button"
            className="setup-btn setup-btn-secondary"
            onClick={() =>
              onComplete({
                platformName: initial.platformName,
                adminUrl: initial.adminUrl,
                supportEmail: initial.supportEmail,
                defaultCurrency: initial.defaultCurrency,
                timezone: initial.timezone,
                locale: initial.locale,
              })
            }
            disabled={busy}
          >
            Continue without changes
          </button>
        )}
        <button type="submit" className="setup-btn setup-btn-primary" disabled={busy}>
          {busy ? (
            <>
              <Spinner /> Saving…
            </>
          ) : (
            <>
              {alreadyComplete ? 'Save changes and continue' : 'Save and continue'} <Icon name="arrow-right" />
            </>
          )}
        </button>
      </StepFooter>
    </form>
  );
}

/* ------------------------------------------------------------------ */
/* Step 3: Database                                                    */
/* ------------------------------------------------------------------ */

export interface DatabaseStepProps {
  token: string;
  alreadyComplete: boolean;
  onComplete: (details: WizardChoices) => void;
  onLocked: () => void;
}

export function DatabaseStep({ token, alreadyComplete, onComplete, onLocked }: DatabaseStepProps) {
  const [testResult, setTestResult] = useState<DatabaseTestResult | null>(null);
  const [migrateResult, setMigrateResult] = useState<DatabaseMigrateResult | null>(null);
  const [testing, setTesting] = useState(false);
  const [migrating, setMigrating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const startedRef = useRef(false);

  async function runTest() {
    setError(null);
    setTesting(true);
    try {
      const data = await setupRequest<DatabaseTestResult>('/database/test', token, { method: 'POST' });
      setTestResult(data);
    } catch (caught) {
      if (isSetupLocked(caught)) {
        onLocked();
        return;
      }
      setTestResult(null);
      setError(describeSetupError(caught));
    } finally {
      setTesting(false);
    }
  }

  async function runMigrate() {
    setError(null);
    setMigrating(true);
    try {
      const data = await setupRequest<DatabaseMigrateResult>('/database/migrate', token, { method: 'POST' });
      setMigrateResult(data);
      setTestResult({ ok: true, database: data.database, migrations: data.migrations });
    } catch (caught) {
      if (isSetupLocked(caught)) {
        onLocked();
        return;
      }
      setError(describeSetupError(caught));
    } finally {
      setMigrating(false);
    }
  }

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    void runTest();
  }, []);

  const database = migrateResult?.database ?? testResult?.database ?? null;
  const migrations = migrateResult?.migrations ?? testResult?.migrations ?? null;
  const busy = testing || migrating;
  const canContinue = Boolean(migrateResult || alreadyComplete) && !busy;

  return (
    <div className="setup-step-body">
      {alreadyComplete && (
        <Alert tone="info">The database is already configured. Test again or run migrations only if you need to.</Alert>
      )}
      {error && <Alert>{error}</Alert>}

      {testing && !testResult && !migrateResult && (
        <div className="setup-loading-inline">
          <Spinner /> Testing the database connection…
        </div>
      )}

      {database && (
        <div className="setup-info-grid">
          <div className="setup-info-tile">
            <span className="setup-info-label">Host</span>
            <strong>{database.host}</strong>
          </div>
          <div className="setup-info-tile">
            <span className="setup-info-label">Port</span>
            <strong>{database.port}</strong>
          </div>
          <div className="setup-info-tile">
            <span className="setup-info-label">Database</span>
            <strong>{database.database}</strong>
          </div>
          <div className="setup-info-tile">
            <span className="setup-info-label">SSL mode</span>
            <strong>{database.sslMode ?? 'Not set'}</strong>
          </div>
        </div>
      )}

      {migrations && (
        <div className="setup-result-card">
          <div className="setup-result-head">
            <span className="setup-check-icon is-ok">
              <Icon name="database" size={17} />
            </span>
            <div>
              <strong>Schema status</strong>
              <p>
                {migrations.applied} migration{migrations.applied === 1 ? '' : 's'} applied
                {migrations.version ? ` · version ${migrations.version}` : ''}
              </p>
            </div>
          </div>
        </div>
      )}

      {migrateResult && (
        <Alert tone="success">
          Migrations are up to date.{' '}
          {migrateResult.appliedNow === 0
            ? 'No new migrations were needed.'
            : `${migrateResult.appliedNow} new migration${migrateResult.appliedNow === 1 ? '' : 's'} applied.`}{' '}
          Select Continue to test Redis.
        </Alert>
      )}

      {!migrateResult && migrations && (
        <Alert tone="warning">Select Run migrations to confirm that the schema is ready for setup.</Alert>
      )}

      <StepFooter>
        <button
          type="button"
          className="setup-btn setup-btn-secondary"
          onClick={() => void runTest()}
          disabled={busy}
        >
          {testing ? (
            <>
              <Spinner /> Testing…
            </>
          ) : (
            <>
              <Icon name="refresh" /> Test connection
            </>
          )}
        </button>
        <button
          type="button"
          className="setup-btn setup-btn-secondary"
          onClick={() => void runMigrate()}
          disabled={busy || !testResult}
        >
          {migrating ? (
            <>
              <Spinner /> Running migrations…
            </>
          ) : (
            'Run migrations'
          )}
        </button>
        <button
          type="button"
          className="setup-btn setup-btn-primary"
          onClick={() =>
            onComplete({
              databaseSummary: migrations
                ? `${migrations.applied} migration${migrations.applied === 1 ? '' : 's'}${
                    migrations.version ? ` · v${migrations.version}` : ''
                  }`
                : 'Ready',
            })
          }
          disabled={!canContinue}
        >
          Continue to cache and queues <Icon name="arrow-right" />
        </button>
      </StepFooter>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Step 4: Cache and queues                                            */
/* ------------------------------------------------------------------ */

export interface CacheStepProps {
  token: string;
  alreadyComplete: boolean;
  onComplete: (details: WizardChoices) => void;
  onLocked: () => void;
}

export function CacheStep({ token, alreadyComplete, onComplete, onLocked }: CacheStepProps) {
  const [result, setResult] = useState<CacheTestResult | null>(null);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const startedRef = useRef(false);

  async function runTest() {
    setError(null);
    setTesting(true);
    try {
      const data = await setupRequest<CacheTestResult>('/cache/test', token, { method: 'POST' });
      setResult(data);
    } catch (caught) {
      if (isSetupLocked(caught)) {
        onLocked();
        return;
      }
      setResult(null);
      setError(describeSetupError(caught));
    } finally {
      setTesting(false);
    }
  }

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    void runTest();
  }, []);

  const canContinue = Boolean(result || alreadyComplete) && !testing;

  return (
    <div className="setup-step-body">
      {alreadyComplete && (
        <Alert tone="info">Cache and queues are already verified. Retry the test at any time.</Alert>
      )}
      {error && <Alert>{error}</Alert>}

      {testing && !result && (
        <div className="setup-loading-inline">
          <Spinner /> Testing Redis and reading the queue list…
        </div>
      )}

      {result && (
        <>
          <div className="setup-info-grid setup-info-grid-2">
            <div className="setup-info-tile">
              <span className="setup-info-label">Redis response</span>
              <strong>{result.redisLatencyMs} ms</strong>
            </div>
            <div className="setup-info-tile">
              <span className="setup-info-label">Registered queues</span>
              <strong>{result.queueCount}</strong>
            </div>
          </div>
          <div className="setup-result-card">
            <div className="setup-result-head">
              <span className="setup-check-icon is-ok">
                <Icon name="server" size={17} />
              </span>
              <div>
                <strong>Queues</strong>
                <p>Background jobs use these queues after installation.</p>
              </div>
            </div>
            <div className="setup-chip-wrap">
              {result.queues.length > 0 ? (
                result.queues.map((queue) => (
                  <span key={queue} className="setup-chip">
                    {queue}
                  </span>
                ))
              ) : (
                <span className="setup-hint">No queues returned by the API.</span>
              )}
            </div>
          </div>
          <Alert tone="success">Redis is reachable and all queues are registered.</Alert>
        </>
      )}

      {!result && alreadyComplete && !testing && !error && (
        <Alert tone="success">Cache test already passed during an earlier session.</Alert>
      )}

      <StepFooter>
        <button
          type="button"
          className="setup-btn setup-btn-secondary"
          onClick={() => void runTest()}
          disabled={testing}
        >
          {testing ? (
            <>
              <Spinner /> Testing…
            </>
          ) : (
            <>
              <Icon name="refresh" /> Test Redis and queues
            </>
          )}
        </button>
        <button
          type="button"
          className="setup-btn setup-btn-primary"
          onClick={() =>
            onComplete({
              cacheSummary: result ? `${result.queueCount} queues · ${result.redisLatencyMs} ms` : 'Ready',
            })
          }
          disabled={!canContinue}
        >
          Continue to storage <Icon name="arrow-right" />
        </button>
      </StepFooter>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Step 5: Storage                                                     */
/* ------------------------------------------------------------------ */

const STORAGE_BUCKET_NAMES = ['vocalhive-public', 'vocalhive-media', 'vocalhive-private', 'vocalhive-exports'];

export interface StorageStepProps {
  token: string;
  alreadyComplete: boolean;
  onComplete: (details: WizardChoices) => void;
  onLocked: () => void;
}

export function StorageStep({ token, alreadyComplete, onComplete, onLocked }: StorageStepProps) {
  const [initResult, setInitResult] = useState<StorageInitResult | null>(null);
  const [testResult, setTestResult] = useState<StorageTestResult | null>(null);
  const [busy, setBusy] = useState<'init' | 'test' | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function runInit() {
    setError(null);
    setBusy('init');
    try {
      const data = await setupRequest<StorageInitResult>('/storage/init', token, { method: 'POST' });
      setInitResult(data);
    } catch (caught) {
      if (isSetupLocked(caught)) {
        onLocked();
        return;
      }
      setError(describeSetupError(caught));
    } finally {
      setBusy(null);
    }
  }

  async function runTest() {
    setError(null);
    setBusy('test');
    try {
      const data = await setupRequest<StorageTestResult>('/storage/test', token, { method: 'POST' });
      setTestResult(data);
    } catch (caught) {
      if (isSetupLocked(caught)) {
        onLocked();
        return;
      }
      setError(describeSetupError(caught));
    } finally {
      setBusy(null);
    }
  }

  const displayBuckets = initResult ? Object.values(initResult.buckets) : STORAGE_BUCKET_NAMES;
  const canTest = Boolean(initResult || alreadyComplete);
  const canContinue = Boolean(testResult || alreadyComplete) && busy === null;
  const origin = process.env.NEXT_PUBLIC_S3_PUBLIC_ORIGIN ?? null;

  return (
    <div className="setup-step-body">
      {alreadyComplete && (
        <Alert tone="info">Storage is already initialized. You can create missing buckets or repeat the object test.</Alert>
      )}
      {error && <Alert>{error}</Alert>}

      <div className="setup-info-grid setup-info-grid-2">
        <div className="setup-info-tile">
          <span className="setup-info-label">Object storage endpoint</span>
          <strong>{origin ?? 'Configured in the API environment'}</strong>
        </div>
        <div className="setup-info-tile">
          <span className="setup-info-label">Buckets</span>
          <strong>4 required buckets</strong>
        </div>
      </div>

      <div className="setup-result-card">
        <div className="setup-result-head">
          <span className="setup-check-icon is-ok">
            <Icon name="server" size={17} />
          </span>
          <div>
            <strong>Bucket names</strong>
            <p>Select Create buckets to create any bucket that is missing. Existing buckets are kept.</p>
          </div>
        </div>
        <div className="setup-bucket-grid">
          {displayBuckets.map((bucket) => (
            <div key={bucket} className="setup-bucket">
              <span className="setup-bucket-dot" />
              <code>{bucket}</code>
              {initResult && (
                <span className="setup-bucket-tag">
                  {initResult.created.includes(bucket) ? 'Created' : 'Ready'}
                </span>
              )}
            </div>
          ))}
        </div>
      </div>

      {initResult && (
        <Alert tone="success">
          Buckets ready. {initResult.created.length} created, {initResult.existing.length} already existed.
          {testResult ? '' : ' Now run the write, read and delete test.'}
        </Alert>
      )}

      {testResult && (
        <div className="setup-result-card">
          <div className="setup-result-head">
            <span className="setup-check-icon is-ok">
              <Icon name="check" size={17} />
            </span>
            <div>
              <strong>Object round trip passed</strong>
              <p>
                Wrote, read and deleted a test object in <code>{testResult.bucket}</code>.
              </p>
            </div>
          </div>
          <dl className="setup-kv">
            <div>
              <dt>Object key</dt>
              <dd>
                <code>{testResult.key}</code>
              </dd>
            </div>
            <div>
              <dt>Bytes read</dt>
              <dd>{testResult.bytes}</dd>
            </div>
          </dl>
        </div>
      )}

      <StepFooter>
        <button
          type="button"
          className="setup-btn setup-btn-secondary"
          onClick={() => void runInit()}
          disabled={busy !== null}
        >
          {busy === 'init' ? (
            <>
              <Spinner /> Creating buckets…
            </>
          ) : (
            'Create buckets'
          )}
        </button>
        <button
          type="button"
          className="setup-btn setup-btn-secondary"
          onClick={() => void runTest()}
          disabled={busy !== null || !canTest}
        >
          {busy === 'test' ? (
            <>
              <Spinner /> Testing object storage…
            </>
          ) : (
            'Test write, read and delete'
          )}
        </button>
        <button
          type="button"
          className="setup-btn setup-btn-primary"
          onClick={() =>
            onComplete({
              storageSummary: testResult ? `4 buckets · object test passed in ${testResult.bucket}` : 'Ready',
            })
          }
          disabled={!canContinue}
        >
          Continue to Super Admin <Icon name="arrow-right" />
        </button>
      </StepFooter>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Step 6: Super Admin                                                 */
/* ------------------------------------------------------------------ */

interface PasswordStrength {
  score: number;
  label: string;
  tone: 'weak' | 'fair' | 'good' | 'strong' | 'empty';
}

function measurePassword(password: string): PasswordStrength {
  if (password.length === 0) return { score: 0, label: '', tone: 'empty' };
  const score = [
    password.length >= 12,
    /[a-z]/.test(password) && /[A-Z]/.test(password),
    /\d/.test(password),
    /[^A-Za-z0-9]/.test(password),
  ].filter(Boolean).length;
  if (password.length < 12) return { score, label: 'Too short — use at least 12 characters', tone: 'weak' };
  if (score <= 1) return { score, label: 'Weak', tone: 'weak' };
  if (score === 2) return { score, label: 'Fair', tone: 'fair' };
  if (score === 3) return { score, label: 'Good', tone: 'good' };
  return { score, label: 'Strong', tone: 'strong' };
}

export interface AdminStepProps {
  token: string;
  alreadyComplete: boolean;
  superAdminEmail: string | null;
  initial: WizardChoices;
  onComplete: (details: WizardChoices) => void;
  onLocked: () => void;
}

export function AdminStep({
  token,
  alreadyComplete,
  superAdminEmail,
  initial,
  onComplete,
  onLocked,
}: AdminStepProps) {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const strength = measurePassword(password);
  const rules = [
    { label: 'At least 12 characters', ok: password.length >= 12 },
    { label: 'Upper and lower case letters', ok: /[a-z]/.test(password) && /[A-Z]/.test(password) },
    { label: 'At least one number', ok: /\d/.test(password) },
    { label: 'At least one symbol', ok: /[^A-Za-z0-9]/.test(password) },
  ];
  const confirmMismatch = confirm.length > 0 && confirm !== password;

  if (alreadyComplete) {
    const createdEmail = initial.adminEmail ?? superAdminEmail ?? 'Created in an earlier session';
    return (
      <div className="setup-step-body">
        <div className="setup-success-card">
          <span className="setup-success-icon">
            <Icon name="shield" size={26} />
          </span>
          <div>
            <strong>Super Admin account already exists</strong>
            <p>
              The first Super Admin was created during an earlier setup session. Only one Super Admin can be created
              at installation time.
            </p>
            <div className="setup-email-pill">{createdEmail}</div>
          </div>
        </div>
        <Alert tone="info">
          Setup creates only one Super Admin. Sign in with this account after you finish, then create more users from
          the admin console.
        </Alert>
        <StepFooter>
          <button
            type="button"
            className="setup-btn setup-btn-primary"
            onClick={() => onComplete({ adminEmail: createdEmail })}
          >
            Continue to integrations <Icon name="arrow-right" />
          </button>
        </StepFooter>
      </div>
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const name = fullName.trim();
    const mail = email.trim();
    if (name.length < 2) {
      setError('Enter the Super Admin full name.');
      return;
    }
    if (!EMAIL_PATTERN.test(mail)) {
      setError('Enter a valid email address for the Super Admin.');
      return;
    }
    if (password.length < 12) {
      setError('Password must contain at least 12 characters.');
      return;
    }
    if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
      setError('Password must contain upper and lower case letters, a number and a symbol.');
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const data = await setupRequest<AdminAccountResult>('/admin-account', token, {
        method: 'POST',
        body: { fullName: name, email: mail, password },
      });
      onComplete({ adminEmail: data.email, adminName: data.fullName });
    } catch (caught) {
      if (isSetupLocked(caught)) {
        onLocked();
        return;
      }
      setError(describeSetupError(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="setup-step-body" onSubmit={(event) => void handleSubmit(event)} noValidate>
      <Alert tone="warning">
        There are no default credentials. Choose a unique password and keep it safe. This is the only Super Admin
        account created by setup.
      </Alert>
      {error && <Alert>{error}</Alert>}

      <div className="setup-form-grid">
        <label className="setup-field setup-span-2">
          <span className="setup-label">Full name</span>
          <input
            className="setup-input"
            value={fullName}
            onChange={(event) => setFullName(event.target.value)}
            placeholder="Ada Okafor"
            autoComplete="name"
            maxLength={160}
            required
          />
        </label>

        <label className="setup-field setup-span-2">
          <span className="setup-label">Email address</span>
          <input
            className="setup-input"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="admin@example.com"
            autoComplete="username"
            required
          />
          <span className="setup-hint">Use this email to sign in after installation.</span>
        </label>

        <label className="setup-field">
          <span className="setup-label">Password</span>
          <div className="setup-input-with-action">
            <input
              className="setup-input"
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="At least 12 characters"
              autoComplete="new-password"
              minLength={12}
              required
            />
            <button
              type="button"
              className="setup-input-action"
              onClick={() => setShowPassword((value) => !value)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? 'Hide' : 'Show'}
            </button>
          </div>
          <div className="setup-strength" aria-live="polite">
            <div className="setup-strength-bars">
              {[0, 1, 2, 3].map((index) => (
                <span
                  key={index}
                  className={`setup-strength-bar ${
                    password.length > 0 && index < Math.max(strength.score, 1) ? `is-${strength.tone}` : ''
                  }`}
                />
              ))}
            </div>
            <span className={`setup-strength-label is-${strength.tone}`}>
              {strength.label || 'Use a strong, unique password'}
            </span>
          </div>
        </label>

        <label className="setup-field">
          <span className="setup-label">Confirm password</span>
          <div className="setup-input-with-action">
            <input
              className={`setup-input ${confirmMismatch ? 'is-invalid' : ''}`}
              type={showPassword ? 'text' : 'password'}
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
              placeholder="Repeat the password"
              autoComplete="new-password"
              required
            />
          </div>
          {confirmMismatch ? (
            <span className="setup-error-text">Passwords do not match.</span>
          ) : (
            <span className="setup-hint">Both passwords must be identical.</span>
          )}
        </label>
      </div>

      <div className="setup-rule-grid">
        {rules.map((rule) => (
          <span key={rule.label} className={`setup-rule ${rule.ok ? 'is-ok' : ''}`}>
            <Icon name={rule.ok ? 'check' : 'alert'} size={13} /> {rule.label}
          </span>
        ))}
      </div>

      <StepFooter>
        <button type="submit" className="setup-btn setup-btn-primary" disabled={busy}>
          {busy ? (
            <>
              <Spinner /> Creating Super Admin…
            </>
          ) : (
            <>
              Create Super Admin and continue <Icon name="arrow-right" />
            </>
          )}
        </button>
      </StepFooter>
    </form>
  );
}

/* ------------------------------------------------------------------ */
/* Step 7: Optional integrations                                       */
/* ------------------------------------------------------------------ */

type IntegrationCardId = 'paystack' | 'mureka' | 'smtp' | 'sms' | 'sentry' | 'fcm';

interface IntegrationValues {
  paystackSecretKey: string;
  paystackPublicKey: string;
  murekaApiKey: string;
  smtpHost: string;
  smtpPort: string;
  smtpSecure: boolean;
  smtpUser: string;
  smtpPassword: string;
  smsProvider: string;
  smsApiKey: string;
  sentryDsn: string;
  fcmServerKey: string;
}

const EMPTY_INTEGRATION_VALUES: IntegrationValues = {
  paystackSecretKey: '',
  paystackPublicKey: '',
  murekaApiKey: '',
  smtpHost: '',
  smtpPort: '',
  smtpSecure: true,
  smtpUser: '',
  smtpPassword: '',
  smsProvider: '',
  smsApiKey: '',
  sentryDsn: '',
  fcmServerKey: '',
};

const INTEGRATION_TITLES: Record<IntegrationCardId, string> = {
  paystack: 'Payments — Paystack',
  mureka: 'AI — Mureka',
  smtp: 'Email — SMTP',
  sms: 'SMS gateway',
  sentry: 'Error tracking — Sentry',
  fcm: 'Push notifications — FCM',
};

const INTEGRATION_CARD_ORDER: IntegrationCardId[] = ['paystack', 'mureka', 'smtp', 'sms', 'sentry', 'fcm'];

function cardPayload(cardId: IntegrationCardId, values: IntegrationValues): Record<string, unknown> {
  switch (cardId) {
    case 'paystack': {
      const payload: Record<string, unknown> = {};
      if (values.paystackSecretKey.trim()) payload.paystackSecretKey = values.paystackSecretKey.trim();
      if (values.paystackPublicKey.trim()) payload.paystackPublicKey = values.paystackPublicKey.trim();
      return payload;
    }
    case 'mureka':
      return values.murekaApiKey.trim() ? { murekaApiKey: values.murekaApiKey.trim() } : {};
    case 'smtp': {
      const payload: Record<string, unknown> = {};
      const host = values.smtpHost.trim();
      const port = values.smtpPort.trim();
      const user = values.smtpUser.trim();
      const password = values.smtpPassword;
      if (port) {
        const portNumber = Number(port);
        if (!Number.isInteger(portNumber) || portNumber < 1 || portNumber > 65535) {
          throw new Error('SMTP port must be a whole number from 1 to 65535.');
        }
        payload.smtpPort = portNumber;
      }
      if (host) payload.smtpHost = host;
      if (user) payload.smtpUser = user;
      if (password) payload.smtpPassword = password;
      if (host || port || user || password) payload.smtpSecure = values.smtpSecure;
      return payload;
    }
    case 'sms': {
      const payload: Record<string, unknown> = {};
      if (values.smsProvider.trim()) payload.smsProvider = values.smsProvider.trim();
      if (values.smsApiKey.trim()) payload.smsApiKey = values.smsApiKey.trim();
      return payload;
    }
    case 'sentry':
      return values.sentryDsn.trim() ? { sentryDsn: values.sentryDsn.trim() } : {};
    case 'fcm':
      return values.fcmServerKey.trim() ? { fcmServerKey: values.fcmServerKey.trim() } : {};
  }
}

interface IntegrationCardProps {
  title: string;
  description: string;
  skipped: boolean;
  tested: boolean;
  testing: boolean;
  busy: boolean;
  error: string | null;
  onToggleSkip: () => void;
  onTest: () => void;
  children: ReactNode;
}

function IntegrationCard({
  title,
  description,
  skipped,
  tested,
  testing,
  busy,
  error,
  onToggleSkip,
  onTest,
  children,
}: IntegrationCardProps) {
  return (
    <section className={`setup-integration-card ${skipped ? 'is-skipped' : ''}`}>
      <div className="setup-integration-head">
        <div>
          <h3>{title}</h3>
          <p>{description}</p>
        </div>
        <div className="setup-integration-status">
          {skipped ? (
            <span className="setup-pill">Skipped</span>
          ) : tested ? (
            <span className="setup-pill is-ok">Saved</span>
          ) : null}
          <button
            type="button"
            className="setup-btn setup-btn-ghost setup-btn-sm"
            onClick={onToggleSkip}
            disabled={busy}
          >
            {skipped ? 'Enable' : 'Skip'}
          </button>
        </div>
      </div>
      {skipped ? (
        <p className="setup-skipped-note">This integration is skipped. Select Enable to add credentials.</p>
      ) : (
        <>
          <fieldset className="setup-integration-fields" disabled={busy}>
            {children}
          </fieldset>
          {error && <Alert>{error}</Alert>}
          <div className="setup-integration-actions">
            <button
              type="button"
              className="setup-btn setup-btn-secondary setup-btn-sm"
              onClick={onTest}
              disabled={busy}
            >
              {testing ? (
                <>
                  <Spinner /> Testing…
                </>
              ) : tested ? (
                'Test and save again'
              ) : (
                'Test and save'
              )}
            </button>
            <span className="setup-hint">
              Validates the fields, encrypts secrets and stores them. No provider call is made.
            </span>
          </div>
        </>
      )}
    </section>
  );
}

export interface IntegrationsStepProps {
  token: string;
  alreadyComplete: boolean;
  onComplete: (details: WizardChoices) => void;
  onLocked: () => void;
}

export function IntegrationsStep({ token, alreadyComplete, onComplete, onLocked }: IntegrationsStepProps) {
  const [values, setValues] = useState<IntegrationValues>(EMPTY_INTEGRATION_VALUES);
  const [skipped, setSkipped] = useState<Partial<Record<IntegrationCardId, boolean>>>({});
  const [tested, setTested] = useState<Partial<Record<IntegrationCardId, boolean>>>({});
  const [testingCard, setTestingCard] = useState<IntegrationCardId | null>(null);
  const [saving, setSaving] = useState(false);
  const [secrets, setSecrets] = useState<IntegrationSecretMask[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [cardError, setCardError] = useState<{ id: IntegrationCardId; message: string } | null>(null);

  const busy = saving || testingCard !== null;

  function update<K extends keyof IntegrationValues>(key: K, value: IntegrationValues[K]) {
    setValues((previous) => ({ ...previous, [key]: value }));
  }

  function toggleSkip(id: IntegrationCardId) {
    setCardError(null);
    setSkipped((previous) => ({ ...previous, [id]: !previous[id] }));
  }

  function combinedPayload(): Record<string, unknown> {
    const payload: Record<string, unknown> = {};
    for (const id of INTEGRATION_CARD_ORDER) {
      if (skipped[id]) continue;
      Object.assign(payload, cardPayload(id, values));
    }
    return payload;
  }

  async function handleTest(cardId: IntegrationCardId) {
    setError(null);
    setCardError(null);
    let payload: Record<string, unknown>;
    try {
      payload = cardPayload(cardId, values);
    } catch (caught) {
      setCardError({ id: cardId, message: describeSetupError(caught) });
      return;
    }
    if (Object.keys(payload).length === 0) {
      setCardError({
        id: cardId,
        message: `Enter at least one value for ${INTEGRATION_TITLES[cardId]} before you test it.`,
      });
      return;
    }
    setTestingCard(cardId);
    try {
      const data = await setupRequest<IntegrationsResult>('/integrations', token, {
        method: 'POST',
        body: payload,
      });
      setSecrets(data.secrets);
      setTested((previous) => ({ ...previous, [cardId]: true }));
      if (cardId === 'paystack') {
        setValues((previous) => ({ ...previous, paystackSecretKey: '', paystackPublicKey: '' }));
      } else if (cardId === 'mureka') {
        setValues((previous) => ({ ...previous, murekaApiKey: '' }));
      } else if (cardId === 'smtp') {
        setValues((previous) => ({ ...previous, smtpPassword: '' }));
      } else if (cardId === 'sms') {
        setValues((previous) => ({ ...previous, smsApiKey: '' }));
      } else if (cardId === 'sentry') {
        setValues((previous) => ({ ...previous, sentryDsn: '' }));
      } else {
        setValues((previous) => ({ ...previous, fcmServerKey: '' }));
      }
    } catch (caught) {
      if (isSetupLocked(caught)) {
        onLocked();
        return;
      }
      setCardError({ id: cardId, message: describeSetupError(caught) });
    } finally {
      setTestingCard(null);
    }
  }

  async function saveIntegrations(payload: Record<string, unknown>, summary: string) {
    setError(null);
    setCardError(null);
    setSaving(true);
    try {
      const data = await setupRequest<IntegrationsResult>('/integrations', token, {
        method: 'POST',
        body: payload,
      });
      setSecrets(data.secrets);
      onComplete({ integrationsSummary: summary });
    } catch (caught) {
      if (isSetupLocked(caught)) {
        onLocked();
        return;
      }
      setError(describeSetupError(caught));
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveAll() {
    let payload: Record<string, unknown>;
    try {
      payload = combinedPayload();
    } catch (caught) {
      setError(describeSetupError(caught));
      return;
    }
    const testedCount = Object.values(tested).filter(Boolean).length;
    const savedCount = Object.keys(payload).length;
    const summary =
      savedCount > 0
        ? `${savedCount} credential${savedCount === 1 ? '' : 's'} sent${
            testedCount > 0 ? ` · ${testedCount} integration${testedCount === 1 ? '' : 's'} tested` : ''
          }`
        : testedCount > 0
          ? `${testedCount} integration${testedCount === 1 ? '' : 's'} tested`
          : 'Skipped';
    await saveIntegrations(payload, summary);
  }

  async function handleSkipAll() {
    await saveIntegrations({}, 'Skipped');
  }

  return (
    <div className="setup-step-body">
      {alreadyComplete && (
        <Alert tone="info">
          Integrations are already marked complete. Add or update any optional credentials, or skip all to continue.
        </Alert>
      )}
      {error && <Alert>{error}</Alert>}

      {secrets.length > 0 && (
        <div className="setup-result-card">
          <div className="setup-result-head">
            <span className="setup-check-icon is-ok">
              <Icon name="key" size={17} />
            </span>
            <div>
              <strong>Encrypted secrets on the server</strong>
              <p>Only masked values are returned. Full secrets are never shown again.</p>
            </div>
          </div>
          <div className="setup-chip-wrap">
            {secrets.map((secret) => (
              <span key={secret.name} className="setup-chip setup-chip-secret">
                <span>{secret.name}</span>
                <code>{secret.masked}</code>
              </span>
            ))}
          </div>
        </div>
      )}

      <Alert tone="info">
        Every integration on this step is optional. Use Test and save on a card, or Skip it. Select Skip all and
        continue to finish this step with no integrations.
      </Alert>

      <div className="setup-integration-grid">
        <IntegrationCard
          title={INTEGRATION_TITLES.paystack}
          description="Collect payments and subscriptions with Paystack."
          skipped={Boolean(skipped.paystack)}
          tested={Boolean(tested.paystack)}
          testing={testingCard === 'paystack'}
          busy={busy}
          error={cardError?.id === 'paystack' ? cardError.message : null}
          onToggleSkip={() => toggleSkip('paystack')}
          onTest={() => void handleTest('paystack')}
        >
          <label className="setup-field">
            <span className="setup-label">Secret key</span>
            <input
              className="setup-input"
              type="password"
              value={values.paystackSecretKey}
              onChange={(event) => update('paystackSecretKey', event.target.value)}
              placeholder="sk_live_…"
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          <label className="setup-field">
            <span className="setup-label">Public key</span>
            <input
              className="setup-input"
              type="password"
              value={values.paystackPublicKey}
              onChange={(event) => update('paystackPublicKey', event.target.value)}
              placeholder="pk_live_…"
              autoComplete="off"
              spellCheck={false}
            />
          </label>
        </IntegrationCard>

        <IntegrationCard
          title={INTEGRATION_TITLES.mureka}
          description="Generate music and voice with Mureka."
          skipped={Boolean(skipped.mureka)}
          tested={Boolean(tested.mureka)}
          testing={testingCard === 'mureka'}
          busy={busy}
          error={cardError?.id === 'mureka' ? cardError.message : null}
          onToggleSkip={() => toggleSkip('mureka')}
          onTest={() => void handleTest('mureka')}
        >
          <label className="setup-field">
            <span className="setup-label">API key</span>
            <input
              className="setup-input"
              type="password"
              value={values.murekaApiKey}
              onChange={(event) => update('murekaApiKey', event.target.value)}
              placeholder="Mureka API key"
              autoComplete="off"
              spellCheck={false}
            />
          </label>
        </IntegrationCard>

        <IntegrationCard
          title={INTEGRATION_TITLES.smtp}
          description="Send sign-in, verification and notification email from your own mail server."
          skipped={Boolean(skipped.smtp)}
          tested={Boolean(tested.smtp)}
          testing={testingCard === 'smtp'}
          busy={busy}
          error={cardError?.id === 'smtp' ? cardError.message : null}
          onToggleSkip={() => toggleSkip('smtp')}
          onTest={() => void handleTest('smtp')}
        >
          <div className="setup-integration-row">
            <label className="setup-field">
              <span className="setup-label">SMTP host</span>
              <input
                className="setup-input"
                value={values.smtpHost}
                onChange={(event) => update('smtpHost', event.target.value)}
                placeholder="smtp.example.com"
                autoComplete="off"
                spellCheck={false}
              />
            </label>
            <label className="setup-field setup-field-narrow">
              <span className="setup-label">Port</span>
              <input
                className="setup-input"
                inputMode="numeric"
                value={values.smtpPort}
                onChange={(event) => update('smtpPort', event.target.value)}
                placeholder="587"
                autoComplete="off"
              />
            </label>
          </div>
          <div className="setup-integration-row">
            <label className="setup-field">
              <span className="setup-label">Username</span>
              <input
                className="setup-input"
                value={values.smtpUser}
                onChange={(event) => update('smtpUser', event.target.value)}
                placeholder="mailer@example.com"
                autoComplete="off"
                spellCheck={false}
              />
            </label>
            <label className="setup-field">
              <span className="setup-label">Password</span>
              <input
                className="setup-input"
                type="password"
                value={values.smtpPassword}
                onChange={(event) => update('smtpPassword', event.target.value)}
                placeholder="SMTP password"
                autoComplete="off"
              />
            </label>
          </div>
          <label className="setup-checkbox">
            <input
              type="checkbox"
              checked={values.smtpSecure}
              onChange={(event) => update('smtpSecure', event.target.checked)}
            />
            <span>Use a secure connection (TLS)</span>
          </label>
        </IntegrationCard>

        <IntegrationCard
          title={INTEGRATION_TITLES.sms}
          description="Send one-time passwords and alerts by SMS."
          skipped={Boolean(skipped.sms)}
          tested={Boolean(tested.sms)}
          testing={testingCard === 'sms'}
          busy={busy}
          error={cardError?.id === 'sms' ? cardError.message : null}
          onToggleSkip={() => toggleSkip('sms')}
          onTest={() => void handleTest('sms')}
        >
          <label className="setup-field">
            <span className="setup-label">SMS provider</span>
            <input
              className="setup-input"
              value={values.smsProvider}
              onChange={(event) => update('smsProvider', event.target.value)}
              placeholder="Example: termii"
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          <label className="setup-field">
            <span className="setup-label">API key</span>
            <input
              className="setup-input"
              type="password"
              value={values.smsApiKey}
              onChange={(event) => update('smsApiKey', event.target.value)}
              placeholder="SMS provider API key"
              autoComplete="off"
              spellCheck={false}
            />
          </label>
        </IntegrationCard>

        <IntegrationCard
          title={INTEGRATION_TITLES.sentry}
          description="Capture API and worker errors in Sentry."
          skipped={Boolean(skipped.sentry)}
          tested={Boolean(tested.sentry)}
          testing={testingCard === 'sentry'}
          busy={busy}
          error={cardError?.id === 'sentry' ? cardError.message : null}
          onToggleSkip={() => toggleSkip('sentry')}
          onTest={() => void handleTest('sentry')}
        >
          <label className="setup-field">
            <span className="setup-label">DSN</span>
            <input
              className="setup-input"
              type="password"
              value={values.sentryDsn}
              onChange={(event) => update('sentryDsn', event.target.value)}
              placeholder="Sentry DSN"
              autoComplete="off"
              spellCheck={false}
            />
          </label>
        </IntegrationCard>

        <IntegrationCard
          title={INTEGRATION_TITLES.fcm}
          description="Send mobile push notifications through Firebase Cloud Messaging."
          skipped={Boolean(skipped.fcm)}
          tested={Boolean(tested.fcm)}
          testing={testingCard === 'fcm'}
          busy={busy}
          error={cardError?.id === 'fcm' ? cardError.message : null}
          onToggleSkip={() => toggleSkip('fcm')}
          onTest={() => void handleTest('fcm')}
        >
          <label className="setup-field">
            <span className="setup-label">FCM server key</span>
            <input
              className="setup-input"
              type="password"
              value={values.fcmServerKey}
              onChange={(event) => update('fcmServerKey', event.target.value)}
              placeholder="FCM server key"
              autoComplete="off"
              spellCheck={false}
            />
          </label>
        </IntegrationCard>
      </div>

      <StepFooter>
        <button
          type="button"
          className="setup-btn setup-btn-ghost"
          onClick={() => void handleSkipAll()}
          disabled={busy}
        >
          Skip all and continue
        </button>
        <button
          type="button"
          className="setup-btn setup-btn-primary"
          onClick={() => void handleSaveAll()}
          disabled={busy}
        >
          {saving ? (
            <>
              <Spinner /> Saving integrations…
            </>
          ) : (
            <>
              Save and continue <Icon name="arrow-right" />
            </>
          )}
        </button>
      </StepFooter>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Step 8: Reference data                                             */
/* ------------------------------------------------------------------ */

export interface DemoDataStepProps {
  token: string;
  alreadyComplete: boolean;
  initial: WizardChoices;
  onComplete: (details: WizardChoices) => void;
  onLocked: () => void;
}

export function DemoDataStep({ token, alreadyComplete, onComplete, onLocked }: DemoDataStepProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (alreadyComplete) {
    return (
      <div className="setup-step-body">
        <Alert tone="info">Data seeding is already complete. Continue to the finish step.</Alert>
        <Alert tone="success">
          The database was seeded during an earlier setup session. Setup does not seed data again when you continue.
        </Alert>
        <StepFooter>
          <button type="button" className="setup-btn setup-btn-primary" onClick={() => onComplete({})}>
            Continue to finish <Icon name="arrow-right" />
          </button>
        </StepFooter>
      </div>
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const data = await setupRequest<DemoDataResult>('/demo-data', token, {
        method: 'POST',
        body: { includeDemoData: false },
      });
      onComplete({ demoMode: data.mode });
    } catch (caught) {
      if (isSetupLocked(caught)) {
        onLocked();
        return;
      }
      setError(describeSetupError(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="setup-step-body" onSubmit={(event) => void handleSubmit(event)}>
      {error && <Alert>{error}</Alert>}
      <div className="setup-choice-grid" role="radiogroup" aria-label="Data seeding">
        <button type="button" role="radio" aria-checked={true} className="setup-choice is-selected" disabled={busy}>
          <span className="setup-choice-radio" aria-hidden="true" />
          <span className="setup-choice-copy">
            <strong>Start empty</strong>
            <span>
              Seed only reference data: roles, permissions, plans, currencies and system settings. No sample people,
              artists or content.
            </span>
            <span className="setup-choice-tag">Recommended for production</span>
          </span>
        </button>
      </div>

      <Alert tone="info">
        The platform opens with an empty workspace and ready reference data. You can add real records after you sign in.
      </Alert>

      <StepFooter>
        <button type="submit" className="setup-btn setup-btn-primary" disabled={busy}>
          {busy ? (
            <>
              <Spinner /> Seeding reference data…
            </>
          ) : (
            <>
              Seed reference data and continue <Icon name="arrow-right" />
            </>
          )}
        </button>
      </StepFooter>
    </form>
  );
}

/* ------------------------------------------------------------------ */
/* Step 9: Finish                                                      */
/* ------------------------------------------------------------------ */

export interface FinishStepProps {
  token: string;
  status: SetupStatus | null;
  progress: SetupProgress;
  choices: WizardChoices;
  refreshing: boolean;
  statusError: string | null;
  onRunChecks: () => Promise<void> | void;
  onFinished: (redirectTo: string) => void;
  onLocked: () => void;
}

export function FinishStep({
  token,
  status,
  progress,
  choices,
  refreshing,
  statusError,
  onRunChecks,
  onFinished,
  onLocked,
}: FinishStepProps) {
  const [finishing, setFinishing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    void onRunChecks();
  }, []);

  const requiredSteps: Array<{ key: keyof SetupProgress; label: string }> = [
    { key: 'general', label: 'General settings' },
    { key: 'database', label: 'Database' },
    { key: 'cache', label: 'Cache and queues' },
    { key: 'storage', label: 'Storage' },
    { key: 'adminAccount', label: 'Super Admin account' },
    { key: 'integrations', label: 'Optional integrations' },
    { key: 'demoData', label: 'Demo data' },
  ];
  const missing = requiredSteps.filter((step) => !progress[step.key]);
  const checks = status?.checks ?? [];
  const checksOk = Boolean(status?.requirementsMet) && checks.every((check) => check.ok);
  const ready = missing.length === 0 && checksOk && !refreshing;
  const busy = finishing || refreshing;

  const summaryRows: Array<{ label: string; value: string }> = [
    { label: 'Platform name', value: choices.platformName ?? 'Saved in step 2' },
    { label: 'Admin URL', value: choices.adminUrl ?? 'Saved in step 2' },
    { label: 'Support email', value: choices.supportEmail ?? 'Saved in step 2' },
    {
      label: 'Currency, timezone, locale',
      value: [choices.defaultCurrency ?? 'NGN', choices.timezone ?? 'Africa/Lagos', choices.locale ?? 'en-NG'].join(' · '),
    },
    { label: 'Database', value: choices.databaseSummary ?? 'Ready' },
    { label: 'Cache and queues', value: choices.cacheSummary ?? 'Ready' },
    { label: 'Storage', value: choices.storageSummary ?? 'Ready' },
    { label: 'Super Admin', value: choices.adminEmail ?? status?.superAdminEmail ?? 'Created in step 6' },
    { label: 'Optional integrations', value: choices.integrationsSummary ?? 'Skipped' },
    {
      label: 'Data',
      value: choices.demoMode === 'empty' ? 'Start empty — reference data only' : 'Chosen in step 8',
    },
  ];

  async function handleFinish() {
    setError(null);
    setFinishing(true);
    try {
      const data = await setupRequest<CompleteResult>('/complete', token, { method: 'POST' });
      const target =
        data.redirectTo || `/login?email=${encodeURIComponent(data.superAdminEmail ?? choices.adminEmail ?? '')}`;
      onFinished(target);
    } catch (caught) {
      if (isSetupLocked(caught)) {
        onLocked();
        return;
      }
      setError(describeSetupError(caught));
      void onRunChecks();
    } finally {
      setFinishing(false);
    }
  }

  return (
    <div className="setup-step-body">
      {error && <Alert>{error}</Alert>}
      {statusError && <Alert>{statusError}</Alert>}
      {missing.length > 0 && (
        <Alert tone="warning">
          These steps are not complete yet: {missing.map((step) => step.label).join(', ')}. Use Back or the step list
          to finish them, then return here.
        </Alert>
      )}

      <div className="setup-result-card">
        <div className="setup-result-head">
          <span className="setup-check-icon is-ok">
            <Icon name="spark" size={17} />
          </span>
          <div>
            <strong>Installation summary</strong>
            <p>Review these values before you lock setup.</p>
          </div>
        </div>
        <dl className="setup-summary-list">
          {summaryRows.map((row) => (
            <div key={row.label} className="setup-summary-row">
              <dt>{row.label}</dt>
              <dd>{row.value}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="setup-result-card">
        <div className="setup-result-head">
          <span className={`setup-check-icon ${checksOk ? 'is-ok' : 'is-fail'}`}>
            <Icon name={checksOk ? 'check' : 'alert'} size={17} />
          </span>
          <div>
            <strong>Final requirement checks</strong>
            <p>
              {refreshing
                ? 'Running checks…'
                : checksOk
                  ? 'All requirements pass right now.'
                  : 'One or more checks failed. Fix them, then run checks again.'}
            </p>
          </div>
          <button
            type="button"
            className="setup-btn setup-btn-secondary setup-btn-sm setup-result-action"
            onClick={() => void onRunChecks()}
            disabled={busy}
          >
            {refreshing ? (
              <>
                <Spinner /> Running…
              </>
            ) : (
              <>
                <Icon name="refresh" /> Run checks
              </>
            )}
          </button>
        </div>
        {checks.length > 0 && (
          <div className="setup-check-list setup-check-list-compact">
            {checks.map((check) => (
              <div key={check.key} className={`setup-check-row ${check.ok ? 'is-ok' : 'is-fail'}`}>
                <span className={`setup-check-icon ${check.ok ? 'is-ok' : 'is-fail'}`}>
                  <Icon name={check.ok ? 'check' : 'alert'} size={14} />
                </span>
                <div className="setup-check-copy">
                  <div className="setup-check-label">{check.label}</div>
                  <div className="setup-check-detail">{check.detail}</div>
                </div>
                <span className={`setup-pill ${check.ok ? 'is-ok' : 'is-fail'}`}>{check.ok ? 'Pass' : 'Fail'}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <Alert tone="warning">
        Finishing sets the platform to installed, locks this wizard and rotates the setup token. Keep the Super Admin
        email and password ready for sign in.
      </Alert>

      <StepFooter>
        <button
          type="button"
          className="setup-btn setup-btn-secondary"
          onClick={() => void onRunChecks()}
          disabled={busy}
        >
          {refreshing ? (
            <>
              <Spinner /> Running checks…
            </>
          ) : (
            <>
              <Icon name="refresh" /> Run checks
            </>
          )}
        </button>
        <button
          type="button"
          className="setup-btn setup-btn-primary"
          onClick={() => void handleFinish()}
          disabled={!ready || finishing}
        >
          {finishing ? (
            <>
              <Spinner /> Finishing installation…
            </>
          ) : (
            <>
              <Icon name="lock" /> Finish installation
            </>
          )}
        </button>
      </StepFooter>
    </div>
  );
}
