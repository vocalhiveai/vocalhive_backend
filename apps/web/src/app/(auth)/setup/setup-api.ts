export interface SetupCheck {
  key: string;
  label: string;
  ok: boolean;
  detail: string;
  latencyMs?: number;
}

export interface SetupProgress {
  general: boolean;
  database: boolean;
  cache: boolean;
  storage: boolean;
  adminAccount: boolean;
  integrations: boolean;
  demoData: boolean;
  complete: boolean;
}

export const EMPTY_PROGRESS: SetupProgress = {
  general: false,
  database: false,
  cache: false,
  storage: false,
  adminAccount: false,
  integrations: false,
  demoData: false,
  complete: false,
};

export interface SetupStatus {
  installed: boolean;
  checks: SetupCheck[];
  requirementsMet: boolean;
  steps: SetupProgress;
  superAdminEmail: string | null;
}

export interface GeneralResult {
  platformName: string;
  adminUrl: string;
  supportEmail: string;
  defaultCurrency: string;
  timezone: string;
  locale: string;
  logoKey: string | null;
  logoUrl: string | null;
  steps: SetupProgress;
}

export interface DatabaseInfo {
  host: string;
  port: number;
  database: string;
  sslMode: string | null;
}

export interface MigrationInfo {
  applied: number;
  version: string | null;
}

export interface DatabaseTestResult {
  ok: true;
  database: DatabaseInfo;
  migrations: MigrationInfo;
}

export interface DatabaseMigrateResult {
  ok: true;
  appliedNow: number;
  migrations: MigrationInfo;
  database: DatabaseInfo;
  steps: SetupProgress;
}

export interface CacheTestResult {
  ok: true;
  redisLatencyMs: number;
  queueCount: number;
  queues: string[];
  steps: SetupProgress;
}

export interface StorageInitResult {
  ok: true;
  buckets: Record<string, string>;
  created: string[];
  existing: string[];
  steps: SetupProgress;
}

export interface StorageTestResult {
  ok: true;
  bucket: string;
  key: string;
  bytes: number;
  steps: SetupProgress;
}

export interface AdminAccountResult {
  id: string;
  email: string;
  fullName: string;
  status: string;
  roleKey: string;
  steps: SetupProgress;
}

export interface IntegrationSecretMask {
  name: string;
  lastFour: string | null;
  masked: string;
}

export interface IntegrationsResult {
  saved: string[];
  secrets: IntegrationSecretMask[];
  config: Record<string, unknown>;
  steps: SetupProgress;
}

export interface DemoDataResult {
  mode: 'empty';
  seeded: unknown;
  steps: SetupProgress;
}

export interface CompleteResult {
  installed: true;
  superAdminEmail: string;
  redirectTo: string;
  summary: Record<string, unknown>;
}

export interface WizardChoices {
  platformName?: string;
  adminUrl?: string;
  supportEmail?: string;
  defaultCurrency?: string;
  timezone?: string;
  locale?: string;
  databaseSummary?: string;
  cacheSummary?: string;
  storageSummary?: string;
  adminEmail?: string;
  adminName?: string;
  integrationsSummary?: string;
  demoMode?: 'empty';
}

export interface SetupStepMeta {
  id: string;
  title: string;
  short: string;
  description: string;
}

export const SETUP_STEPS: SetupStepMeta[] = [
  {
    id: 'requirements',
    title: 'Requirements',
    short: 'Requirements',
    description: 'Check that every service this installation needs is running and reachable.',
  },
  {
    id: 'general',
    title: 'General settings',
    short: 'General',
    description: 'Name the platform and set how the admin console and support contacts appear.',
  },
  {
    id: 'database',
    title: 'Database',
    short: 'Database',
    description: 'Confirm the PostgreSQL connection and bring the schema up to date.',
  },
  {
    id: 'cache',
    title: 'Cache and queues',
    short: 'Cache',
    description: 'Test Redis and confirm that all background job queues are registered.',
  },
  {
    id: 'storage',
    title: 'Storage',
    short: 'Storage',
    description: 'Create the four storage buckets and prove that objects can be written, read and deleted.',
  },
  {
    id: 'admin',
    title: 'Super Admin account',
    short: 'Super Admin',
    description: 'Create the first Super Admin. There are no default credentials.',
  },
  {
    id: 'integrations',
    title: 'Optional integrations',
    short: 'Integrations',
    description: 'Add payment, AI, email, SMS, error tracking and push credentials. Secrets are encrypted.',
  },
  {
    id: 'demo',
    title: 'Reference data',
    short: 'Data',
    description: 'Seed the reference data: roles, permissions, plans, currencies and system settings.',
  },
  {
    id: 'finish',
    title: 'Finish',
    short: 'Finish',
    description: 'Review the choices, run the final checks and lock the installation.',
  },
];

export class SetupApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;
  readonly requestId?: string;

  constructor(
    message: string,
    options: { status: number; code: string; details?: Record<string, unknown>; requestId?: string },
  ) {
    super(message);
    this.name = 'SetupApiError';
    this.status = options.status;
    this.code = options.code;
    this.details = options.details;
    this.requestId = options.requestId;
  }
}

function resolveApiBase(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL?.trim();
  if (configured) return configured.replace(/\/+$/, '');
  if (typeof window !== 'undefined' && window.location.port === '3000') {
    return 'http://localhost:4000/api/v1';
  }
  return '/api/v1';
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export async function setupRequest<T>(
  path: string,
  token: string,
  options: { method?: 'GET' | 'POST'; body?: unknown; timeoutMs?: number } = {},
): Promise<T> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), options.timeoutMs ?? 60_000);
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = {
    accept: 'application/json',
    'x-setup-token': token,
  };
  if (options.body !== undefined) headers['content-type'] = 'application/json';

  let response: Response;
  try {
    response = await fetch(`${resolveApiBase()}/admin/setup${path}`, {
      method,
      headers,
      cache: 'no-store',
      signal: controller.signal,
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    });
  } catch (error) {
    window.clearTimeout(timeout);
    const aborted = error instanceof DOMException && error.name === 'AbortError';
    throw new SetupApiError(
      aborted
        ? 'The request timed out. Check that the API is running and try again.'
        : 'Cannot reach the API. Check that the stack is running and try again.',
      { status: 0, code: 'NETWORK_ERROR' },
    );
  } finally {
    window.clearTimeout(timeout);
  }

  let payload: unknown = null;
  const text = await response.text();
  if (text.length > 0) {
    try {
      payload = JSON.parse(text) as unknown;
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const body = asRecord(payload);
    const errorBody = asRecord(body?.error);
    const message =
      typeof errorBody?.message === 'string' && errorBody.message.length > 0
        ? errorBody.message
        : `The API returned HTTP ${response.status}.`;
    throw new SetupApiError(message, {
      status: response.status,
      code: typeof errorBody?.code === 'string' ? errorBody.code : `HTTP_${response.status}`,
      details: asRecord(errorBody?.details) ?? undefined,
      requestId: typeof errorBody?.requestId === 'string' ? errorBody.requestId : undefined,
    });
  }

  const body = asRecord(payload);
  if (!body || body.data === undefined) {
    throw new SetupApiError('The API returned an unexpected response.', {
      status: response.status,
      code: 'INVALID_RESPONSE',
    });
  }
  return body.data as T;
}

export function isSetupLocked(error: unknown): boolean {
  return error instanceof SetupApiError && error.code === 'INSTALLATION_LOCKED';
}

export function describeSetupError(error: unknown): string {
  if (error instanceof SetupApiError) {
    let message = error.message;
    if (error.code === 'RATE_LIMITED') {
      const retry = error.details?.retryAfterSeconds;
      if (typeof retry === 'number') message = `${message} Try again in ${retry} seconds.`;
    }
    if (error.code === 'VALIDATION_ERROR' && Array.isArray(error.details?.issues)) {
      const parts = (error.details.issues as unknown[])
        .map((issue) => {
          const item = asRecord(issue);
          const path = Array.isArray(item?.path) ? item.path.join('.') : '';
          const text = typeof item?.message === 'string' ? item.message : '';
          return [path, text].filter(Boolean).join(': ');
        })
        .filter((part) => part.length > 0);
      if (parts.length > 0) message = `${message} ${parts.join('; ')}`;
    }
    if (error.requestId) message = `${message} (request ${error.requestId})`;
    return message;
  }
  if (error instanceof Error && error.message.length > 0) return error.message;
  return 'Something went wrong. Try again.';
}
