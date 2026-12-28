import { createServer } from 'node:http';
import { defaultJobOptions, parseEnv, QUEUE_PREFIX, queueNames, type QueueName } from '@vocalhive/contracts';
import { createDb, loadEnv } from '@vocalhive/db';
import * as Sentry from '@sentry/node';
import { Job, Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import pino from 'pino';
import { WorkerMetrics } from './metrics.js';
import { dispatchOutboxEvents, resetStaleOutboxEvents } from './outbox.js';
import { runDailyRollups, runWorkerHealthCheck } from './overview-jobs.js';
import { runFinanceCheck, runRevenueDailyRollups } from './finance-jobs.js';
import {
  runDistributionAnalyticsSync,
  runDistributionRoyaltySync,
  runDistributionStatusSync,
  runStudioProviderPoll,
} from './content-jobs.js';
import {
  runMixhiveBookingExpire,
  runMixhiveBookingReminders,
  runMixhiveBookingSettlement,
  runMixhiveDjVerification,
} from './mixhive-jobs.js';
import {
  runNotificationRetry,
  runNotificationSend,
  runReportExport,
  runScheduledCampaigns,
  runScheduledReports,
} from './operations-jobs.js';

const SERVICE = 'vocalhive-worker';

async function main(): Promise<void> {
  loadEnv();
  const env = parseEnv(process.env);
  const logger = pino({
    name: SERVICE,
    level: env.LOG_LEVEL,
    base: { service: SERVICE, pid: process.pid },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: { paths: ['*.password', '*.secret', '*.token', '*.apiKey'], censor: '[REDACTED]' },
  });
  if (env.SENTRY_DSN) {
    Sentry.init({
      dsn: env.SENTRY_DSN,
      environment: env.SENTRY_ENVIRONMENT,
      release: 'vocalhive-worker@1.0.0',
      tracesSampleRate: 0,
    });
  }

  const { client: dbClient, db } = createDb(env.DATABASE_URL, { max: 10 });
  // Used for health pings and realtime publishes only, so commands must fail fast instead of hanging.
  const redis = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: 2,
    connectionName: 'vocalhive-worker',
  });
  redis.on('error', (error: Error) => logger.warn({ err: error.message }, 'Worker Redis error'));

  const metrics = new WorkerMetrics();

  // BullMQ producers used by the outbox dispatcher (outbox -> target queue).
  const queueClients: Redis[] = [];
  const workerClients: Redis[] = [];
  const queues = new Map<QueueName, Queue>();
  for (const queueName of queueNames) {
    const queueClient = new Redis(env.REDIS_URL, {
      // Queue producers fail fast when Redis is down; only Workers need unlimited retries.
      maxRetriesPerRequest: 2,
      connectionName: `vocalhive-worker-queue-${queueName}`,
    });
    queueClient.on('error', () => undefined);
    queueClients.push(queueClient);
    queues.set(
      queueName,
      new Queue(queueName, {
        prefix: QUEUE_PREFIX,
        connection: queueClient,
        defaultJobOptions: {
          ...defaultJobOptions,
          backoff: { ...defaultJobOptions.backoff },
        },
      }),
    );
  }

  const handlers = new Map<QueueName, (job: Job) => Promise<unknown>>();

  // The outbox dispatcher is the first real job: it publishes pending outbox rows to BullMQ or Socket.IO rooms.
  handlers.set('outbox.dispatch', async (job: Job) => {
    // Each scheduled sweep also recovers rows left in 'processing' by a crashed worker.
    if (job.name === 'sweep') {
      const stale = await resetStaleOutboxEvents(db);
      if (stale > 0) logger.warn({ stale }, 'Reset stale processing outbox events to pending');
    }
    const result = await dispatchOutboxEvents({
      db,
      limit: env.OUTBOX_BATCH_SIZE,
      maxAttempts: env.OUTBOX_MAX_ATTEMPTS,
      logger,
      realtime: {
        publish: async (channel, message) => {
          await redis.publish(channel, message);
        },
      },
      queue: {
        enqueue: async (queueName, jobName, data, outboxId) => {
          const queue = queues.get(queueName);
          if (!queue) throw new Error(`Unknown queue: ${queueName}`);
          await queue.add(jobName, data, { jobId: `outbox-${outboxId}` });
        },
      },
    });
    metrics.recordOutbox(result);
    if (result.fetched > 0) logger.info(result, 'Outbox dispatch run finished');
    return result;
  });

  handlers.set('overview.rollups', async () => runDailyRollups(db, logger, { days: 30, scope: 'overview' }));
  handlers.set('analytics.rollups', async () => runDailyRollups(db, logger, { days: 90, scope: 'analytics' }));
  handlers.set('governance.health-check', async () => runWorkerHealthCheck(db, redis, logger));
  handlers.set('finance.reconciliation', async (job: Job) => {
    if (job.name === 'revenue-rollups') return runRevenueDailyRollups(db, logger, { days: 30 });
    return runFinanceCheck(db, logger, 'reconciliation');
  });
  handlers.set('finance.ledger-check', async () => runFinanceCheck(db, logger, 'ledger_check'));
  handlers.set('studio.provider-poll', async () => runStudioProviderPoll(db, logger));
  handlers.set('distribution.status-sync', async () => runDistributionStatusSync(db, logger));
  handlers.set('distribution.analytics-sync', async () => runDistributionAnalyticsSync(db, logger));
  handlers.set('distribution.royalty-sync', async () => runDistributionRoyaltySync(db, logger));
  handlers.set('mixhive.booking-reminders', async () => runMixhiveBookingReminders(db, logger));
  handlers.set('mixhive.booking-settlement', async () => runMixhiveBookingSettlement(db, logger));
  handlers.set('mixhive.booking-expire', async () => runMixhiveBookingExpire(db, logger));
  handlers.set('mixhive.dj-verification', async () => runMixhiveDjVerification(db, logger));
  handlers.set('notifications.send', async (job: Job) =>
    job.name === 'scheduled-campaigns'
      ? runScheduledCampaigns(db, logger)
      : runNotificationSend(db, env, logger, (job.data ?? {}) as Record<string, unknown>),
  );
  handlers.set('notifications.retry', async (job: Job) => runNotificationRetry(db, env, logger, (job.data ?? {}) as Record<string, unknown>));
  handlers.set('reports.exports', async (job: Job) => runReportExport(db, logger, (job.data ?? {}) as Record<string, unknown>));
  handlers.set('reports.scheduled', async () => runScheduledReports(db, env, logger));

  // Fail loudly while a queue has no processor yet, so the job is kept and retried,
  // not silently marked complete and lost.
  const defaultHandler = async (job: Job): Promise<unknown> => {
    throw new Error(`No processor registered for queue ${job.queueName} (job ${job.name})`);
  };

  const workers: Worker[] = [];
  for (const queueName of queueNames) {
    const workerClient = new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: null,
      connectionName: `vocalhive-worker-${queueName}`,
    });
    workerClient.on('error', () => undefined);
    workerClients.push(workerClient);
    const worker = new Worker(
      queueName,
      async (job: Job) => {
        const started = process.hrtime.bigint();
        const handler = handlers.get(queueName) ?? defaultHandler;
        try {
          const result = await handler(job);
          metrics.recordJob(queueName, job.name, 'completed', Number(process.hrtime.bigint() - started) / 1e9);
          return result;
        } catch (error) {
          metrics.recordJob(queueName, job.name, 'failed', Number(process.hrtime.bigint() - started) / 1e9);
          logger.error(
            { queue: queueName, jobName: job.name, jobId: job.id, err: error instanceof Error ? error.message : String(error) },
            'Job failed',
          );
          throw error;
        }
      },
      {
        prefix: QUEUE_PREFIX,
        connection: workerClient,
        concurrency: 5,
      },
    );
    // Without an 'error' listener, a worker error event would crash the process.
    worker.on('error', (error: Error) => {
      logger.error({ queue: queueName, err: error.message }, 'Worker error');
    });
    workers.push(worker);
  }

  const stale = await resetStaleOutboxEvents(db);
  if (stale > 0) logger.warn({ stale }, 'Reset stale processing outbox events to pending');

  // Repeatable sweep so pending outbox rows are delivered even without an API wake-up.
  const outboxQueue = queues.get('outbox.dispatch');
  if (!outboxQueue) throw new Error('outbox.dispatch queue is missing');
  await outboxQueue.upsertJobScheduler(
    'outbox-sweep',
    { every: env.OUTBOX_SWEEP_INTERVAL_MS },
    {
      name: 'sweep',
      data: { source: 'scheduler' },
      opts: { removeOnComplete: 20, removeOnFail: 20 },
    },
  );

  const schedule = async (
    queueName: QueueName,
    schedulerId: string,
    everyMs: number,
    jobName: string,
  ): Promise<void> => {
    const queue = queues.get(queueName);
    if (!queue) throw new Error(`${queueName} queue is missing`);
    await queue.upsertJobScheduler(
      schedulerId,
      { every: everyMs },
      { name: jobName, data: { source: 'scheduler' }, opts: { removeOnComplete: 20, removeOnFail: 20 } },
    );
  };
  await schedule('overview.rollups', 'overview-rollups', 5 * 60_000, 'rollup');
  await schedule('analytics.rollups', 'analytics-rollups', 15 * 60_000, 'rollup');
  await schedule('governance.health-check', 'governance-health-check', 60_000, 'health-check');
  await schedule('finance.reconciliation', 'finance-reconciliation', 24 * 60 * 60_000, 'reconciliation');
  await schedule('finance.reconciliation', 'finance-revenue-rollups', 60 * 60_000, 'revenue-rollups');
  await schedule('finance.ledger-check', 'finance-ledger-check', 6 * 60 * 60_000, 'ledger-check');
  await schedule('studio.provider-poll', 'studio-provider-poll', 2 * 60_000, 'provider-poll');
  await schedule('distribution.status-sync', 'distribution-status-sync', 5 * 60_000, 'status-sync');
  await schedule('distribution.analytics-sync', 'distribution-analytics-sync', 15 * 60_000, 'analytics-sync');
  await schedule('distribution.royalty-sync', 'distribution-royalty-sync', 24 * 60 * 60_000, 'royalty-sync');
  await schedule('mixhive.booking-reminders', 'mixhive-booking-reminders', 15 * 60_000, 'booking-reminders');
  await schedule('mixhive.booking-settlement', 'mixhive-booking-settlement', 60 * 60_000, 'booking-settlement');
  await schedule('mixhive.booking-expire', 'mixhive-booking-expire', 30 * 60_000, 'booking-expire');
  await schedule('mixhive.dj-verification', 'mixhive-dj-verification', 30 * 60_000, 'dj-verification');
  await schedule('reports.scheduled', 'reports-scheduled', 5 * 60_000, 'scheduled');
  await schedule('notifications.send', 'notifications-scheduled', 60_000, 'scheduled-campaigns');

  const server = createServer((req, res) => {
    void (async () => {
      if (req.url === '/health') {
        let status = 'ok';
        let dbUp = true;
        let redisUp = true;
        try {
          await dbClient`SELECT 1`;
        } catch {
          dbUp = false;
        }
        try {
          await redis.ping();
        } catch {
          redisUp = false;
        }
        if (!dbUp || !redisUp) status = 'degraded';
        res.writeHead(status === 'ok' ? 200 : 503, { 'content-type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            status,
            service: SERVICE,
            timestamp: new Date().toISOString(),
            checks: { database: dbUp ? 'up' : 'down', redis: redisUp ? 'up' : 'down' },
            workers: workers.length,
            queues: queueNames.length,
          }),
        );
        return;
      }
      if (req.url === '/metrics') {
        await metrics.refreshDynamic(db, queues);
        const { contentType, body } = await metrics.render();
        res.writeHead(200, { 'content-type': contentType });
        res.end(body);
        return;
      }
      res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'Route not found' } }));
    })().catch((error: unknown) => {
      logger.error({ err: error instanceof Error ? error.message : String(error) }, 'Worker HTTP handler failed');
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: { code: 'INTERNAL_ERROR', message: 'Internal server error' } }));
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(env.WORKER_METRICS_PORT, env.HOST, () => resolve());
  });
  logger.info(
    { host: env.HOST, port: env.WORKER_METRICS_PORT, queues: queueNames.length },
    'VocalHive worker listening (health and metrics)',
  );

  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Worker shutting down');
    try {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await Promise.all(workers.map((worker) => worker.close().catch(() => undefined)));
      await Promise.all([...queues.values()].map((queue) => queue.close().catch(() => undefined)));
      await Promise.all(
        [...queueClients, ...workerClients].map((client) => client.quit().catch(() => client.disconnect())),
      );
      await redis.quit().catch(() => redis.disconnect());
      await dbClient.end({ timeout: 5 });
    } catch (error) {
      logger.error({ err: error instanceof Error ? error.message : String(error) }, 'Error during worker shutdown');
    } finally {
      process.exit(0);
    }
  };
  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.stack ?? error.message : error);
  Sentry.captureException(error);
  process.exitCode = 1;
});
