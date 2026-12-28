import type { NextConfig } from 'next';

function originOf(value: string | undefined): string {
  const trimmed = value?.trim();
  if (!trimmed || trimmed.startsWith('/')) return '';
  try {
    return new URL(trimmed).origin;
  } catch {
    return '';
  }
}

const isDev = process.env.NODE_ENV === 'development';
const s3Public = originOf(process.env.NEXT_PUBLIC_S3_PUBLIC_URL) || 'http://localhost:9000';
const configuredApiUrl = process.env.NEXT_PUBLIC_API_URL?.trim() ?? '';
const apiOrigin = originOf(configuredApiUrl);
const apiSocketOrigin = apiOrigin ? apiOrigin.replace(/^http/, 'ws') : '';
// When no API URL is set at build time, the browser client falls back to the local API on port 4000.
const fallbackApiOrigins =
  configuredApiUrl.length === 0 ? 'http://localhost:4000 http://127.0.0.1:4000 ws://localhost:4000 ws://127.0.0.1:4000' : '';
const sentryOrigin = originOf(process.env.NEXT_PUBLIC_SENTRY_DSN);

// Next.js hydration and its RSC flight payload use inline scripts. Dev also needs eval.
const scriptSrc = ["'self'", "'unsafe-inline'", isDev ? "'unsafe-eval'" : ''].filter(Boolean).join(' ');
const connectSrc = [
  "'self'",
  apiOrigin,
  apiSocketOrigin,
  fallbackApiOrigins,
  sentryOrigin,
  isDev ? 'http://localhost:4000 http://127.0.0.1:4000 ws://localhost:3000 ws://127.0.0.1:3000' : '',
]
  .filter(Boolean)
  .join(' ');
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src ${scriptSrc}`,
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  `img-src 'self' data: blob: ${s3Public}`,
  `connect-src ${connectSrc}`,
  "frame-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: contentSecurityPolicy },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Ship source maps so Sentry (or a self-hosted error tracker) can symbolicate web stack traces.
  productionBrowserSourceMaps: true,
  // Docker images use the self-contained server in .next/standalone (infra/docker/web.Dockerfile).
  output: 'standalone',
  async headers() {
    return [{ source: '/(.*)', headers: securityHeaders }];
  },
};

export default nextConfig;
