/** Shared API envelope and result types (build.md section 9.5). */

export interface AppError {
  code: string;
  message: string;
  details?: unknown;
  requestId?: string;
}

export type Result<T, E = AppError> = { ok: true; data: T } | { ok: false; error: E };

export interface ListMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface ApiEnvelope<T> {
  data: T;
  meta?: ListMeta | Record<string, unknown>;
}

export interface ApiErrorEnvelope {
  error: AppError;
}

export function ok<T>(data: T): Result<T, never> {
  return { ok: true, data };
}

export function err<E>(error: E): Result<never, E> {
  return { ok: false, error };
}
