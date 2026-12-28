import { Inject, Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import type { Logger } from 'pino';
import { DatabaseService } from '../infrastructure/database.service.js';
import { RedisService } from '../infrastructure/redis.service.js';
import { StorageService } from '../infrastructure/storage.service.js';
import { MailService } from '../infrastructure/mail.service.js';
import { QueueService } from '../infrastructure/queue.service.js';
import { errorMessage } from '../domain/errors.js';
import { APP_LOGGER } from '../infrastructure/logger.js';

export type ServiceStatus = 'up' | 'down';

export interface ServiceCheck {
  status: ServiceStatus;
  latencyMs: number;
  detail?: string;
}

export interface HealthReport {
  status: 'ok' | 'degraded' | 'down';
  service: 'vocalhive-api';
  version: string;
  timestamp: string;
  uptimeSeconds: number;
  services: {
    database: ServiceCheck;
    redis: ServiceCheck;
    storage: ServiceCheck;
    mail: ServiceCheck;
    queues: ServiceCheck;
  };
}

const CHECK_TIMEOUT_MS = 10_000;
export const SERVICE_VERSION = '1.0.0';

async function timedCheck(run: () => Promise<unknown>): Promise<ServiceCheck> {
  const started = process.hrtime.bigint();
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      run(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Check timed out after ${CHECK_TIMEOUT_MS} ms`)), CHECK_TIMEOUT_MS);
      }),
    ]);
    return {
      status: 'up',
      latencyMs: Math.round(Number(process.hrtime.bigint() - started) / 1e6),
    };
  } catch (error) {
    return {
      status: 'down',
      latencyMs: Math.round(Number(process.hrtime.bigint() - started) / 1e6),
      detail: errorMessage(error),
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Health checks for every service the API depends on. */
@Injectable()
export class HealthService implements OnApplicationBootstrap {
  constructor(
    private readonly database: DatabaseService,
    private readonly redis: RedisService,
    private readonly storage: StorageService,
    private readonly mail: MailService,
    private readonly queues: QueueService,
    @Inject(APP_LOGGER) private readonly logger: Logger,
  ) {}

  /**
   * Open the database, Redis, queue and SMTP connections before the API starts listening,
   * so the first health request does not pay for cold connection setup.
   */
  async onApplicationBootstrap(): Promise<void> {
    const started = Date.now();
    const { report } = await this.check();
    const down = Object.entries(report.services)
      .filter(([, check]) => check.status === 'down')
      .map(([name]) => name);
    const durationMs = Date.now() - started;
    if (down.length > 0) {
      this.logger.warn({ down, durationMs }, 'Health dependency warm-up finished with services down');
    } else {
      this.logger.info({ durationMs }, 'Health dependencies warmed');
    }
  }

  async check(): Promise<{ httpStatus: number; report: HealthReport }> {
    const [database, redis, storage, mail, queues] = await Promise.all([
      timedCheck(() => this.database.ping()),
      timedCheck(() => this.redis.ping()),
      timedCheck(() => this.storage.ping()),
      timedCheck(() => this.mail.verify()),
      timedCheck(() => this.queues.ping()),
    ]);
    const services = { database, redis, storage, mail, queues };
    const coreDown = database.status === 'down' || redis.status === 'down';
    const anyDown = Object.values(services).some((service) => service.status === 'down');
    const status: HealthReport['status'] = coreDown ? 'down' : anyDown ? 'degraded' : 'ok';
    return {
      httpStatus: coreDown ? 503 : 200,
      report: {
        status,
        service: 'vocalhive-api',
        version: SERVICE_VERSION,
        timestamp: new Date().toISOString(),
        uptimeSeconds: Math.round(process.uptime()),
        services,
      },
    };
  }
}
