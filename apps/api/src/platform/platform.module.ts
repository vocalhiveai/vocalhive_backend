import { Module } from '@nestjs/common';
import type { Logger } from 'pino';
import { ConfigService } from './infrastructure/config.service.js';
import { DatabaseService } from './infrastructure/database.service.js';
import { RedisService } from './infrastructure/redis.service.js';
import { MetricsService } from './infrastructure/metrics.service.js';
import { StorageService } from './infrastructure/storage.service.js';
import { MailService } from './infrastructure/mail.service.js';
import { QueueService } from './infrastructure/queue.service.js';
import { RealtimeGateway } from './infrastructure/realtime.gateway.js';
import { APP_LOGGER, createLogger } from './infrastructure/logger.js';
import { HealthService } from './application/health.service.js';
import { OutboxService } from './application/outbox.service.js';
import { HealthController } from './api/health.controller.js';
import { LivenessController } from './api/liveness.controller.js';
import { MetricsController } from './api/metrics.controller.js';

/**
 * Platform kernel (build.md section 9.1): config, DB, Redis, queues, S3, mail, metrics,
 * Sentry initialisation (in main.ts), health checks, outbox writer and Socket.IO gateway.
 */
@Module({
  controllers: [HealthController, LivenessController, MetricsController],
  providers: [
    ConfigService,
    {
      provide: APP_LOGGER,
      inject: [ConfigService],
      useFactory: (config: ConfigService): Logger => createLogger('vocalhive-api', config.get('LOG_LEVEL')),
    },
    DatabaseService,
    RedisService,
    MetricsService,
    StorageService,
    MailService,
    QueueService,
    HealthService,
    OutboxService,
    RealtimeGateway,
  ],
  exports: [
    ConfigService,
    APP_LOGGER,
    HealthService,
    DatabaseService,
    RedisService,
    MetricsService,
    StorageService,
    MailService,
    QueueService,
    OutboxService,
    RealtimeGateway,
  ],
})
export class PlatformModule {}
