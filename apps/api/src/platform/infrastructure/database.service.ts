import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { createDb, type Database } from '@vocalhive/db';
import type { Logger } from 'pino';
import { ConfigService } from './config.service.js';
import { APP_LOGGER } from './logger.js';

/** Drizzle client and postgres.js pool owned by the API process. */
@Injectable()
export class DatabaseService implements OnApplicationShutdown {
  readonly db: Database;
  readonly client: ReturnType<typeof createDb>['client'];
  readonly poolMax = 10;

  constructor(
    config: ConfigService,
    @Inject(APP_LOGGER) private readonly logger: Logger,
  ) {
    const created = createDb(config.get('DATABASE_URL'), { max: this.poolMax });
    this.client = created.client;
    this.db = created.db;
  }

  async ping(): Promise<void> {
    await this.client`SELECT 1`;
  }

  async onApplicationShutdown(): Promise<void> {
    this.logger.info('Closing database pool');
    await this.client.end({ timeout: 5 });
  }
}
