import type { QueueName } from '@vocalhive/contracts';
import { sql, type Database } from '@vocalhive/db';
import type { Queue } from 'bullmq';
import { Counter, Gauge, Histogram, Registry, collectDefaultMetrics } from 'prom-client';
import type { DispatchResult } from './outbox.js';

/** Prometheus metrics served by the worker on WORKER_METRICS_PORT (build.md section 9.5). */
export class WorkerMetrics {
  private readonly register = new Registry();
  private readonly up: Gauge;
  private readonly queueDepth: Gauge<'queue' | 'state'>;
  private readonly jobDuration: Histogram<'queue' | 'job'>;
  private readonly jobsTotal: Counter<'queue' | 'job' | 'status'>;
  private readonly outboxProcessed: Counter<'status'>;
  private readonly outboxPending: Gauge;
  private readonly outboxLag: Gauge;
  private readonly failedPayouts: Gauge;

  constructor() {
    collectDefaultMetrics({ register: this.register });
    this.up = new Gauge({
      name: 'vocalhive_worker_up',
      help: 'Worker process is up (1 = up).',
      registers: [this.register],
    });
    this.up.set(1);
    this.queueDepth = new Gauge({
      name: 'queue_depth',
      help: 'BullMQ jobs per queue and state.',
      labelNames: ['queue', 'state'],
      registers: [this.register],
    });
    this.jobDuration = new Histogram({
      name: 'job_duration_seconds',
      help: 'BullMQ job duration in seconds.',
      labelNames: ['queue', 'job'],
      buckets: [0.01, 0.05, 0.1, 0.5, 1, 5, 15, 60, 300],
      registers: [this.register],
    });
    this.jobsTotal = new Counter({
      name: 'jobs_total',
      help: 'BullMQ jobs finished, by queue, job name and status.',
      labelNames: ['queue', 'job', 'status'],
      registers: [this.register],
    });
    this.outboxProcessed = new Counter({
      name: 'outbox_events_dispatched_total',
      help: 'Outbox events handled by the dispatcher, by result.',
      labelNames: ['status'],
      registers: [this.register],
    });
    this.outboxPending = new Gauge({
      name: 'outbox_pending',
      help: 'Outbox events waiting to be dispatched.',
      registers: [this.register],
    });
    this.outboxLag = new Gauge({
      name: 'outbox_lag_seconds',
      help: 'Age in seconds of the oldest pending outbox event.',
      registers: [this.register],
    });
    this.failedPayouts = new Gauge({
      name: 'withdrawals_failed_24h',
      help: 'Withdrawals in the failed state updated in the last 24 hours.',
      registers: [this.register],
    });
  }

  recordJob(queue: string, job: string, status: 'completed' | 'failed', durationSeconds: number): void {
    this.jobsTotal.inc({ queue, job, status });
    this.jobDuration.observe({ queue, job }, durationSeconds);
  }

  recordOutbox(result: DispatchResult): void {
    if (result.sent > 0) this.outboxProcessed.inc({ status: 'sent' }, result.sent);
    if (result.failed > 0) this.outboxProcessed.inc({ status: 'failed' }, result.failed);
  }

  async refreshDynamic(db: Database, queues: Map<QueueName, Queue>): Promise<void> {
    try {
      const outbox = await db.execute<{ pending: string; lag: string }>(sql`
        SELECT count(*)::text AS pending,
               COALESCE(EXTRACT(EPOCH FROM (now() - min(created_at))), 0)::text AS lag
        FROM outbox_events WHERE status = 'pending'
      `);
      this.outboxPending.set(Number(outbox[0]?.pending ?? '0'));
      this.outboxLag.set(Number(outbox[0]?.lag ?? '0'));
      const failed = await db.execute<{ count: string }>(sql`
        SELECT count(*)::text AS count FROM withdrawals
        WHERE status = 'failed' AND updated_at > now() - interval '24 hours'
      `);
      this.failedPayouts.set(Number(failed[0]?.count ?? '0'));
    } catch {
      // Keep previous gauge values when the database is down.
    }
    await Promise.all(
      [...queues.entries()].map(async ([name, queue]) => {
        try {
          const counts = await queue.getJobCounts();
          for (const [state, count] of Object.entries(counts)) {
            this.queueDepth.set({ queue: name, state }, count);
          }
        } catch {
          // Keep previous gauge values when Redis is down.
        }
      }),
    );
  }

  async render(): Promise<{ contentType: string; body: string }> {
    return { contentType: this.register.contentType, body: await this.register.metrics() };
  }
}
