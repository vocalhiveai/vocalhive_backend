import { Injectable } from '@nestjs/common';
import { Counter, Gauge, Histogram, Registry, collectDefaultMetrics } from 'prom-client';
import { DatabaseService } from './database.service.js';
import { QueueService } from './queue.service.js';

/**
 * Prometheus metrics for the API process (build.md section 9.5).
 * Names match infra/prometheus/alerts.yml: http_requests_total, http_request_duration_seconds_bucket.
 */
@Injectable()
export class MetricsService {
  private readonly register = new Registry();
  private readonly httpRequests: Counter<'method' | 'route' | 'status'>;
  private readonly httpDuration: Histogram<'method' | 'route' | 'status'>;
  private readonly queueDepth: Gauge<'queue' | 'state'>;
  private readonly dbPoolConnections: Gauge;
  private readonly dbPoolMax: Gauge;
  private readonly outboxPending: Gauge;
  private readonly outboxLag: Gauge;
  private readonly up: Gauge;

  constructor() {
    collectDefaultMetrics({ register: this.register });
    this.up = new Gauge({
      name: 'vocalhive_api_up',
      help: 'API process is up (1 = up).',
      registers: [this.register],
    });
    this.up.set(1);
    this.httpRequests = new Counter({
      name: 'http_requests_total',
      help: 'Total HTTP requests handled by the API.',
      labelNames: ['method', 'route', 'status'],
      registers: [this.register],
    });
    this.httpDuration = new Histogram({
      name: 'http_request_duration_seconds',
      help: 'HTTP request latency in seconds.',
      labelNames: ['method', 'route', 'status'],
      buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
      registers: [this.register],
    });
    this.queueDepth = new Gauge({
      name: 'queue_depth',
      help: 'BullMQ jobs per queue and state.',
      labelNames: ['queue', 'state'],
      registers: [this.register],
    });
    this.dbPoolConnections = new Gauge({
      name: 'db_pool_connections',
      help: 'PostgreSQL connections open to the application database.',
      registers: [this.register],
    });
    this.dbPoolMax = new Gauge({
      name: 'db_pool_max',
      help: 'Configured maximum connections in the API database pool.',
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
  }

  observeHttp(method: string, route: string, status: number, durationSeconds: number): void {
    const labels = { method, route, status: String(status) };
    this.httpRequests.inc(labels);
    this.httpDuration.observe(labels, durationSeconds);
  }

  async refreshDynamic(database: DatabaseService, queues: QueueService): Promise<void> {
    this.dbPoolMax.set(database.poolMax);
    try {
      const connections = await database.client<{ count: string }[]>`
        SELECT count(*)::text AS count FROM pg_stat_activity WHERE datname = current_database()
      `;
      this.dbPoolConnections.set(Number(connections[0]?.count ?? '0'));
    } catch {
      // The scrape still returns the other metrics when the database is down.
    }
    try {
      const outbox = await database.client<{ pending: string; lag: string }[]>`
        SELECT count(*)::text AS pending,
               COALESCE(EXTRACT(EPOCH FROM (now() - min(created_at))), 0)::text AS lag
        FROM outbox_events WHERE status = 'pending'
      `;
      this.outboxPending.set(Number(outbox[0]?.pending ?? '0'));
      this.outboxLag.set(Number(outbox[0]?.lag ?? '0'));
    } catch {
      // Keep the previous gauge values when the database is down.
    }
    try {
      const counts = await queues.getCounts();
      for (const [queue, states] of Object.entries(counts)) {
        for (const [state, count] of Object.entries(states)) {
          this.queueDepth.set({ queue, state }, count);
        }
      }
    } catch {
      // Keep the previous gauge values when Redis is down.
    }
  }

  async render(): Promise<{ contentType: string; body: string }> {
    return { contentType: this.register.contentType, body: await this.register.metrics() };
  }
}
