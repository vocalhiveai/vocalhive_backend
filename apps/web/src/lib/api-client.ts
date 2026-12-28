export interface AdminRole {
  id: string;
  key: string;
  name: string;
}

export interface AuthAdmin {
  id: string;
  email: string;
  fullName: string;
  status: string;
  totpEnabled?: boolean;
  lastLoginAt?: string | null;
  roles: AdminRole[];
}

export interface LoginResult {
  accessToken: string;
  refreshToken: string;
  csrfToken: string;
  accessTokenExpiresIn: number;
  refreshTokenExpiresIn: number;
  tokenType: 'Bearer';
  admin: AuthAdmin & { permissions: string[] };
}

export interface MeResult {
  admin: AuthAdmin;
  permissions: string[];
  sessionId: string;
  twoFactorEnabled: boolean;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;
  readonly requestId?: string;

  constructor(
    message: string,
    options: { status: number; code: string; details?: Record<string, unknown>; requestId?: string },
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = options.status;
    this.code = options.code;
    this.details = options.details;
    this.requestId = options.requestId;
  }
}

const CSRF_COOKIE = 'vh_csrf';

function apiBase(): string {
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

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const prefix = `${name}=`;
  for (const part of document.cookie.split(';')) {
    const item = part.trim();
    if (item.startsWith(prefix)) return decodeURIComponent(item.slice(prefix.length));
  }
  return null;
}

let refreshInFlight: Promise<boolean> | null = null;

/** Rotate the refresh token once. Concurrent 401 responses share the same request. */
async function refreshSession(): Promise<boolean> {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      try {
        const csrf = readCookie(CSRF_COOKIE);
        const response = await fetch(`${apiBase()}/admin/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
          cache: 'no-store',
          headers: {
            accept: 'application/json',
            'content-type': 'application/json',
            ...(csrf ? { 'x-csrf-token': csrf } : {}),
          },
          body: '{}',
        });
        return response.ok;
      } catch {
        return false;
      }
    })().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  timeoutMs?: number;
  /** Short-lived token from a step-up auth challenge, sent as X-Step-Up-Token. */
  stepUpToken?: string;
}

async function apiRequestEnvelope<T, M = undefined>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<{ data: T; meta: M | undefined }> {
  const method = options.method ?? 'GET';
  const skipRefresh = path === '/auth/login' || path === '/auth/refresh';

  async function send(): Promise<Response> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 60_000);
    const headers: Record<string, string> = {
      accept: 'application/json',
    };
    if (options.body !== undefined) headers['content-type'] = 'application/json';
    if (options.stepUpToken) headers['x-step-up-token'] = options.stepUpToken;
    if (method !== 'GET') {
      const csrf = readCookie(CSRF_COOKIE);
      if (csrf) headers['x-csrf-token'] = csrf;
    }
    try {
      return await fetch(`${apiBase()}/admin${path}`, {
        method,
        headers,
        credentials: 'include',
        cache: 'no-store',
        signal: controller.signal,
        ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      });
    } catch (error) {
      const aborted = error instanceof DOMException && error.name === 'AbortError';
      throw new ApiError(
        aborted
          ? 'The request timed out. Check that the API is running and try again.'
          : 'Cannot reach the API. Check that the stack is running and try again.',
        { status: 0, code: 'NETWORK_ERROR' },
      );
    } finally {
      clearTimeout(timeout);
    }
  }

  let response = await send();
  if (response.status === 401 && !skipRefresh && (await refreshSession())) {
    response = await send();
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
    throw new ApiError(
      typeof errorBody?.message === 'string' && errorBody.message.length > 0
        ? errorBody.message
        : `The API returned HTTP ${response.status}.`,
      {
        status: response.status,
        code: typeof errorBody?.code === 'string' ? errorBody.code : `HTTP_${response.status}`,
        details: asRecord(errorBody?.details) ?? undefined,
        requestId: typeof errorBody?.requestId === 'string' ? errorBody.requestId : undefined,
      },
    );
  }

  const body = asRecord(payload);
  if (!body || body.data === undefined) {
    throw new ApiError('The API returned an unexpected response.', {
      status: response.status,
      code: 'INVALID_RESPONSE',
    });
  }
  return { data: body.data as T, meta: body.meta as M | undefined };
}

export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const { data } = await apiRequestEnvelope<T>(path, options);
  return data;
}

export interface ListMeta {
  page?: number;
  pageSize?: number;
  total?: number;
  totalPages?: number;
  nextCursor?: string | null;
  [key: string]: unknown;
}

export interface ListResult<T> {
  items: T[];
  meta: ListMeta;
}

export interface ListOptions extends ApiRequestOptions {
  page?: number;
  pageSize?: number;
  search?: string;
  sort?: string;
  filters?: Record<string, string | number | boolean | undefined | null>;
}

/** Call an API list endpoint and return both the rows and the pagination meta. */
export async function apiList<T>(path: string, options: ListOptions = {}): Promise<ListResult<T>> {
  const { page, pageSize, search, sort, filters, ...requestOptions } = options;
  const params = new URLSearchParams();
  if (page !== undefined) params.set('page', String(page));
  if (pageSize !== undefined) params.set('pageSize', String(pageSize));
  if (search) params.set('search', search);
  if (sort) params.set('sort', sort);
  if (filters) {
    for (const [key, value] of Object.entries(filters)) {
      if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
    }
  }
  const query = params.toString();
  const { data, meta } = await apiRequestEnvelope<T[], ListMeta>(
    query ? `${path}?${query}` : path,
    requestOptions,
  );
  return { items: data, meta: meta ?? {} };
}

export function describeApiError(error: unknown): string {
  if (error instanceof ApiError) {
    let message = error.message;
    if (error.code === 'RATE_LIMITED') {
      const retry = error.details?.retryAfterSeconds;
      if (typeof retry === 'number') message = `${message} Try again in ${retry} seconds.`;
    }
    if (error.code === 'ACCOUNT_LOCKED' && typeof error.details?.lockedUntil === 'string') {
      const until = new Date(error.details.lockedUntil);
      if (!Number.isNaN(until.getTime())) message = `${message} Try again after ${until.toLocaleTimeString()}.`;
    }
    if (error.requestId) message = `${message} (request ${error.requestId})`;
    return message;
  }
  if (error instanceof Error && error.message.length > 0) return error.message;
  return 'Something went wrong. Try again.';
}
