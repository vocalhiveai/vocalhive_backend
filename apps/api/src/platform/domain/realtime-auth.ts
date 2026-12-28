import { createHmac, timingSafeEqual } from 'node:crypto';
import { KernelError } from './errors.js';

export interface RealtimeClaims {
  sub: string;
  permissions: string[];
  roles: string[];
  exp: number;
  sid?: string;
}

interface JwtHeader {
  alg?: unknown;
  typ?: unknown;
}

interface JwtPayload {
  sub?: unknown;
  exp?: unknown;
  iat?: unknown;
  permissions?: unknown;
  roles?: unknown;
  sid?: unknown;
  type?: unknown;
}

/**
 * Verify an HS256 access JWT for the /admin Socket.IO namespace.
 * The IAM module (Phase 4) issues these tokens with sub, permissions, roles and exp.
 */
const MAX_TOKEN_LENGTH = 4096;

export function verifyAccessToken(token: string, secret: string, nowSeconds = Math.floor(Date.now() / 1000)): RealtimeClaims {
  return verifyTypedToken(token, secret, 'access', nowSeconds);
}

/** Verify a short-lived step-up JWT (type "step_up"). */
export function verifyStepUpToken(token: string, secret: string, nowSeconds = Math.floor(Date.now() / 1000)): RealtimeClaims {
  return verifyTypedToken(token, secret, 'step_up', nowSeconds);
}

function verifyTypedToken(token: string, secret: string, expectedType: 'access' | 'step_up', nowSeconds: number): RealtimeClaims {
  if (token.length > MAX_TOKEN_LENGTH) throw unauthorized();
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    throw unauthorized();
  }
  const [encodedHeader, encodedPayload, encodedSignature] = parts;
  let header: JwtHeader;
  let payload: JwtPayload;
  try {
    header = JSON.parse(Buffer.from(encodedHeader, 'base64url').toString('utf8')) as JwtHeader;
    payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as JwtPayload;
  } catch {
    throw unauthorized();
  }
  if (header.alg !== 'HS256') throw unauthorized();

  const expected = createHmac('sha256', secret).update(`${encodedHeader}.${encodedPayload}`).digest();
  let actual: Buffer;
  try {
    actual = Buffer.from(encodedSignature, 'base64url');
  } catch {
    throw unauthorized();
  }
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    throw unauthorized();
  }

  if (expectedType === 'access' && payload.type !== undefined && payload.type !== 'access') throw unauthorized();
  if (expectedType === 'step_up' && payload.type !== 'step_up') throw unauthorized();
  if (typeof payload.sub !== 'string' || payload.sub.length === 0) throw unauthorized();
  if (typeof payload.exp !== 'number' || payload.exp <= nowSeconds) throw unauthorized();

  const permissions = Array.isArray(payload.permissions)
    ? payload.permissions.filter((value): value is string => typeof value === 'string')
    : [];
  const roles = Array.isArray(payload.roles) ? payload.roles.filter((value): value is string => typeof value === 'string') : [];

  return {
    sub: payload.sub,
    permissions,
    roles,
    exp: payload.exp,
    ...(typeof payload.sid === 'string' && payload.sid.length > 0 ? { sid: payload.sid } : {}),
  };
}

/** Read the access token from handshake auth, the Authorization header or the access cookie. */
export function extractAccessToken(handshake: {
  auth?: unknown;
  headers?: Record<string, string | string[] | undefined>;
}): string | undefined {
  const auth = handshake.auth as { token?: unknown } | undefined;
  if (auth && typeof auth.token === 'string' && auth.token.length > 0) return auth.token;

  const authorization = handshake.headers?.authorization;
  const headerValue = Array.isArray(authorization) ? authorization[0] : authorization;
  if (headerValue?.toLowerCase().startsWith('bearer ')) {
    const token = headerValue.slice(7).trim();
    if (token.length > 0) return token;
  }

  const cookie = handshake.headers?.cookie;
  const cookieValue = Array.isArray(cookie) ? cookie.join('; ') : cookie;
  if (cookieValue) {
    for (const pair of cookieValue.split(';')) {
      const [name, ...rest] = pair.trim().split('=');
      if (name === 'vh_access') {
        try {
          const value = decodeURIComponent(rest.join('='));
          if (value.length > 0) return value;
        } catch {
          // Malformed cookie encoding must not crash the connection handler.
          return undefined;
        }
      }
    }
  }
  return undefined;
}

function unauthorized(): KernelError {
  return new KernelError('UNAUTHORIZED', 'Authentication required', 401);
}
