import { SetMetadata } from '@nestjs/common';

/** IAM metadata keys and route decorators (Phase 4). Guards live in the IAM module. */
export const IS_PUBLIC_KEY = 'vh:isPublic';
export const PERMISSION_KEY = 'vh:permission';
export const STEP_UP_KEY = 'vh:stepUp';
export const AUDIT_KEY = 'vh:audit';
export const SKIP_AUDIT_KEY = 'vh:skipAudit';

/** Mark a route or controller as reachable without an admin access token. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/** Require one permission key. The guard returns 403 FORBIDDEN when it is missing. */
export const RequirePermission = (permission: string) => SetMetadata(PERMISSION_KEY, permission);

/** Require a valid X-Step-Up-Token for the current admin (5-minute token). */
export const RequireStepUp = () => SetMetadata(STEP_UP_KEY, true);

export interface AuditMetadata {
  action: string;
  module: string;
  targetType?: string;
  targetIdParam?: string;
}

/** Name the audit action and target recorded by the global audit interceptor. */
export const AuditAction = (metadata: AuditMetadata) => SetMetadata(AUDIT_KEY, metadata);

/** Skip the automatic audit row (used when the service writes its own auth audit row). */
export const SkipAudit = () => SetMetadata(SKIP_AUDIT_KEY, true);

export interface RequestActor {
  adminId: string;
  email: string;
  fullName: string;
  roles: string[];
  permissions: string[];
  sessionId: string;
}

export interface RequestContextState {
  actor?: RequestActor;
  authSource?: 'bearer' | 'cookie';
  /** State captured before a mutation, when a service provides it. */
  auditBefore?: Record<string, unknown>;
}

const STATE_KEY = Symbol('vhRequestContext');

type ContextCarrier = { [STATE_KEY]?: RequestContextState };

/** Per-request IAM state attached to the Fastify request object. */
export function requestContext(request: unknown): RequestContextState {
  const carrier = request as ContextCarrier;
  carrier[STATE_KEY] ??= {};
  return carrier[STATE_KEY];
}

/** Read a cookie from a raw Cookie header. */
export function readCookie(header: string | string[] | undefined, name: string): string | undefined {
  const value = Array.isArray(header) ? header.join('; ') : header;
  if (!value) return undefined;
  for (const pair of value.split(';')) {
    const [cookieName, ...rest] = pair.trim().split('=');
    if (cookieName !== name) continue;
    try {
      const decoded = decodeURIComponent(rest.join('='));
      return decoded.length > 0 ? decoded : undefined;
    } catch {
      return undefined;
    }
  }
  return undefined;
}
