import type { FastifyReply } from 'fastify';
import { COOKIE_NAMES } from '@vocalhive/contracts';
import type { ConfigService } from '../../../platform/infrastructure/config.service.js';
import type { AuthTokens } from '../application/auth.service.js';

function cookie(
  config: ConfigService,
  name: string,
  value: string,
  options: { httpOnly: boolean; path: string; maxAge: number },
): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${options.path}`,
    `Max-Age=${options.maxAge}`,
    'SameSite=Lax',
  ];
  if (options.httpOnly) parts.push('HttpOnly');
  if (config.get('NODE_ENV') === 'production') parts.push('Secure');
  const domain = config.get('COOKIE_DOMAIN');
  if (domain && domain !== 'localhost' && domain !== '127.0.0.1') parts.push(`Domain=${domain}`);
  return parts.join('; ');
}

/** Set the httpOnly access/refresh cookies plus the readable double-submit CSRF cookie. */
export function setAuthCookies(reply: FastifyReply, config: ConfigService, tokens: AuthTokens): void {
  // Path '/' lets the web server guard see an active session when the short access cookie has expired.
  const refreshPath = '/';
  reply.header('set-cookie', [
    cookie(config, COOKIE_NAMES.access, tokens.accessToken, {
      httpOnly: true,
      path: '/',
      maxAge: tokens.accessTokenExpiresIn,
    }),
    cookie(config, COOKIE_NAMES.refresh, tokens.refreshToken, {
      httpOnly: true,
      path: refreshPath,
      maxAge: tokens.refreshTokenExpiresIn,
    }),
    cookie(config, COOKIE_NAMES.csrf, tokens.csrfToken, {
      httpOnly: false,
      path: '/',
      maxAge: tokens.refreshTokenExpiresIn,
    }),
  ]);
}

export function clearAuthCookies(reply: FastifyReply, config: ConfigService): void {
  const refreshPath = '/';
  reply.header('set-cookie', [
    cookie(config, COOKIE_NAMES.access, '', { httpOnly: true, path: '/', maxAge: 0 }),
    cookie(config, COOKIE_NAMES.refresh, '', { httpOnly: true, path: refreshPath, maxAge: 0 }),
    cookie(config, COOKIE_NAMES.csrf, '', { httpOnly: false, path: '/', maxAge: 0 }),
  ]);
}
