import { createHmac } from 'node:crypto';

export interface JwtPayload {
  sub: string;
  type: 'access' | 'step_up';
  sid?: string;
  permissions?: string[];
  roles?: string[];
  jti?: string;
}

/** Sign an HS256 JWT compatible with platform verifyAccessToken / verifyStepUpToken. */
export function signJwt(payload: JwtPayload, secret: string, ttlSeconds: number, nowSeconds = Math.floor(Date.now() / 1000)): string {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const header = encode({ alg: 'HS256', typ: 'JWT' });
  const body = encode({ ...payload, iat: nowSeconds, exp: nowSeconds + ttlSeconds });
  const signature = createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${signature}`;
}
