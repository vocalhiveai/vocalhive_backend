/**
 * Report a client error to Sentry when NEXT_PUBLIC_SENTRY_DSN is configured.
 * Uses the Sentry store endpoint directly so no extra browser SDK is required.
 */
export function reportClientError(error: Error & { digest?: string }): void {
  console.error('Console error boundary:', error);

  const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN?.trim();
  if (!dsn) return;

  try {
    const url = new URL(dsn);
    const projectId = url.pathname.replace(/^\/+/, '');
    if (!url.username || !projectId) return;
    const endpoint = `${url.protocol}//${url.host}/api/${projectId}/store/?sentry_key=${encodeURIComponent(
      url.username,
    )}&sentry_version=7`;
    const payload = {
      event_id: crypto.randomUUID().replace(/-/g, ''),
      timestamp: new Date().toISOString(),
      platform: 'javascript',
      level: 'error',
      environment: process.env.NODE_ENV,
      message: error.message,
      exception: {
        values: [{ type: error.name || 'Error', value: error.message, stacktrace: { frames: [] } }],
      },
      tags: { app: 'vocalhive-web', digest: error.digest ?? null },
    };
    void fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // A malformed DSN must not break the error boundary.
  }
}
