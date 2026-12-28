import { Injectable } from '@nestjs/common';
import type {
  HealthOverview,
  HealthServiceCard,
  HealthStatus,
  UptimeDay,
} from '@vocalhive/contracts';
import {
  HealthService,
  type HealthReport,
  type ServiceCheck,
} from '../../../platform/application/health.service.js';
import { RealtimeGateway } from '../../../platform/infrastructure/realtime.gateway.js';
import { OverviewRepository, type HealthExtras } from '../infrastructure/overview.repository.js';

const DAY_MS = 86_400_000;

function startOfUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

interface LiveCheck {
  key: string;
  label: string;
  status: HealthStatus;
  latencyMs: number;
  detail: string | null;
}

const HEALTH_SERVICES: Array<{ key: string; label: string; service: keyof HealthReport['services'] }> = [
  { key: 'database', label: 'PostgreSQL', service: 'database' },
  { key: 'redis', label: 'Redis', service: 'redis' },
  { key: 'queues', label: 'Queues', service: 'queues' },
  { key: 'storage', label: 'S3 storage', service: 'storage' },
  { key: 'mail', label: 'Email', service: 'mail' },
];

function toHealthStatus(check: ServiceCheck): HealthStatus {
  return check.status === 'up' ? 'up' : 'down';
}

/**
 * System Health (build.md Phase 7): live checks for API, PostgreSQL, Redis, queues,
 * S3 storage, email, payment gateways, AI providers and the socket gateway.
 * Uptime and response times come from `system_checks`; incidents come from `incidents`.
 */
@Injectable()
export class OverviewHealthService {
  constructor(
    private readonly checks: HealthService,
    private readonly realtime: RealtimeGateway,
    private readonly repository: OverviewRepository,
  ) {}

  async overview(): Promise<HealthOverview> {
    const started = performance.now();
    const [{ report }, extras] = await Promise.all([this.checks.check(), this.repository.healthExtras()]);
    const cards = this.buildCards(report, extras, Math.max(1, Math.round(performance.now() - started)));
    return this.compose(cards, extras);
  }

  /** Run live checks, store one `system_checks` row per service, then return the fresh snapshot. */
  async runChecks(): Promise<HealthOverview> {
    const started = performance.now();
    const [{ report }, initialExtras] = await Promise.all([this.checks.check(), this.repository.healthExtras()]);
    const cards = this.buildCards(report, initialExtras, Math.max(1, Math.round(performance.now() - started)));
    const checkedAt = new Date();
    await this.repository.insertSystemChecks(
      cards.map((card) => ({
        service: card.key,
        status: card.status,
        latencyMs: Math.round(card.latencyMs),
        details: { source: 'api', triggeredBy: 'manual' },
        checkedAt,
      })),
    );
    return this.compose(cards, await this.repository.healthExtras());
  }

  private buildCards(report: HealthReport, extras: HealthExtras, apiLatencyMs: number): LiveCheck[] {
    const databaseUp = report.services.database.status === 'up';
    const activeStatus = (count: number): HealthStatus => (databaseUp ? (count > 0 ? 'up' : 'degraded') : 'down');
    const socketReady = this.realtime.isReady();

    return [
      {
        key: 'api',
        label: 'API',
        status: 'up',
        latencyMs: apiLatencyMs,
        detail: `Version ${report.version}`,
      },
      ...HEALTH_SERVICES.map(({ key, label, service }) => {
        const check = report.services[service];
        return {
          key,
          label,
          status: toHealthStatus(check),
          latencyMs: check.latencyMs,
          detail: check.detail ?? null,
        };
      }),
      {
        key: 'gateways',
        label: 'Payment gateways',
        status: activeStatus(extras.gatewaysActive),
        latencyMs: apiLatencyMs,
        detail: extras.gatewaysActive > 0 ? `${extras.gatewaysActive} active` : 'No active gateway configured',
      },
      {
        key: 'ai_providers',
        label: 'AI providers',
        status: activeStatus(extras.aiProvidersActive),
        latencyMs: apiLatencyMs,
        detail: extras.aiProvidersActive > 0 ? `${extras.aiProvidersActive} active` : 'No active AI provider configured',
      },
      {
        key: 'socket',
        label: 'Socket gateway',
        status: socketReady ? 'up' : 'down',
        latencyMs: socketReady ? report.services.redis.latencyMs : 0,
        detail: socketReady ? null : 'Socket gateway is not ready',
      },
    ];
  }

  private compose(live: LiveCheck[], extras: HealthExtras): HealthOverview {
    const cards: HealthServiceCard[] = live.map((card) => ({
      ...card,
      uptime30d: extras.uptimeByService.get(card.key) ?? null,
    }));

    const coreDown = cards.some((card) => ['api', 'database', 'redis'].includes(card.key) && card.status === 'down');
    const anyIssue = cards.some((card) => card.status !== 'up');
    const status: HealthOverview['status'] = coreDown ? 'down' : anyIssue ? 'degraded' : 'ok';

    const today = startOfUtcDay(new Date());
    const uptime: UptimeDay[] = [];
    for (let offset = 29; offset >= 0; offset -= 1) {
      const day = new Date(today.getTime() - offset * DAY_MS).toISOString().slice(0, 10);
      const row = extras.uptimeDays.get(day);
      if (!row) {
        uptime.push({ date: day, status: 'unknown', uptimePercent: null });
      } else {
        const dayStatus: UptimeDay['status'] =
          row.uptimePercent >= 99 ? 'up' : row.uptimePercent >= 90 ? 'degraded' : 'down';
        uptime.push({ date: day, status: dayStatus, uptimePercent: row.uptimePercent });
      }
    }

    return {
      generatedAt: new Date().toISOString(),
      status,
      services: cards,
      uptime,
      responseTimes: extras.responseTimes,
      incidents: extras.incidents,
    };
  }
}
