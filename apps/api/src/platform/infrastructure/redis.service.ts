import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { Redis } from 'ioredis';
import type { Logger } from 'pino';
import { ConfigService } from './config.service.js';
import { APP_LOGGER } from './logger.js';

/** Shared Redis client for cache, pub/sub and rate limits. Connects on first command. */
@Injectable()
export class RedisService implements OnApplicationShutdown {
  readonly client: Redis;

  constructor(
    config: ConfigService,
    @Inject(APP_LOGGER) private readonly logger: Logger,
  ) {
    this.client = new Redis(config.get('REDIS_URL'), {
      lazyConnect: true,
      maxRetriesPerRequest: 2,
      connectionName: 'vocalhive-api',
      retryStrategy: (times) => Math.min(times * 200, 2000),
    });
    this.client.on('error', (error: Error) => {
      this.logger.warn({ err: error.message }, 'Redis client error');
    });
  }

  async ping(): Promise<number> {
    if (this.client.status === 'wait') await this.client.connect();
    const started = process.hrtime.bigint();
    const reply = await this.client.ping();
    if (reply !== 'PONG') throw new Error(`Unexpected Redis ping reply: ${reply}`);
    return Number(process.hrtime.bigint() - started) / 1e6;
  }

  async onApplicationShutdown(): Promise<void> {
    this.logger.info('Closing Redis client');
    if (this.client.status === 'wait' || this.client.status === 'end') {
      this.client.disconnect();
      return;
    }
    try {
      await this.client.quit();
    } catch {
      this.client.disconnect();
    }
  }
}
