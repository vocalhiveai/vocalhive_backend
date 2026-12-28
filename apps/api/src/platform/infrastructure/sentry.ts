import * as Sentry from '@sentry/node';
import type { AppEnv } from '@vocalhive/contracts';

/** Initialise Sentry when SENTRY_DSN is set. Without a DSN, capture calls are no-ops. */
export function initSentry(env: AppEnv, service: string): boolean {
  if (!env.SENTRY_DSN) return false;
  Sentry.init({
    dsn: env.SENTRY_DSN,
    environment: env.SENTRY_ENVIRONMENT,
    release: `vocalhive-${service}@1.0.0`,
    tracesSampleRate: 0,
    initialScope: { tags: { service } },
  });
  return true;
}

export { Sentry };
