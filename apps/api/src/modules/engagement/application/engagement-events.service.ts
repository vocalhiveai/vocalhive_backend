import { Inject, Injectable } from '@nestjs/common';
import { REALTIME_REDIS_CHANNEL, realtimeMessageSchema } from '@vocalhive/contracts';
import type { Logger } from 'pino';
import { OutboxService, type OutboxWriter } from '../../../platform/application/outbox.service.js';
import { APP_LOGGER } from '../../../platform/infrastructure/logger.js';
import { RedisService } from '../../../platform/infrastructure/redis.service.js';

export interface EngagementNotificationInput {
  eventType: string;
  aggregateType: string;
  aggregateId: string;
  userId: string;
  title: string;
  body: string;
  deepLink?: string;
  templateKey?: string;
}

/** Queues engagement notifications in the outbox and publishes livestream viewer updates. */
@Injectable()
export class EngagementEventsService {
  constructor(
    private readonly outbox: OutboxService,
    private readonly redis: RedisService,
    @Inject(APP_LOGGER) private readonly logger: Logger,
  ) {}

  async queueNotification(tx: OutboxWriter, input: EngagementNotificationInput): Promise<string> {
    const { id } = await this.outbox.write(tx, {
      eventType: input.eventType,
      aggregateType: input.aggregateType,
      aggregateId: input.aggregateId,
      payload: {
        queue: 'notifications.send',
        jobName: 'send',
        data: {
          userId: input.userId,
          channel: 'in_app',
          title: input.title,
          body: input.body,
          ...(input.deepLink ? { deepLink: input.deepLink } : {}),
          ...(input.templateKey ? { templateKey: input.templateKey } : {}),
        },
      },
    });
    return id;
  }

  async wake(outboxId: string): Promise<void> {
    if (outboxId) await this.outbox.wake(outboxId);
  }

  async publishViewerCount(livestreamId: string, viewerCount: number, status: string): Promise<void> {
    const message = realtimeMessageSchema.safeParse({
      rooms: ['live:events'],
      event: 'livestream.viewers',
      data: { livestreamId, viewerCount, status },
    });
    if (!message.success) {
      this.logger.warn({ livestreamId }, 'Livestream viewer event does not match the realtime contract');
      return;
    }
    try {
      await this.redis.client.publish(REALTIME_REDIS_CHANNEL, JSON.stringify(message.data));
    } catch (error) {
      // The stream state is saved; a Redis outage must not fail the caller.
      this.logger.warn(
        { livestreamId, err: error instanceof Error ? error.message : String(error) },
        'Could not publish livestream.viewers',
      );
    }
  }
}
