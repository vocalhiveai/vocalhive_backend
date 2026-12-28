import { Inject, Injectable } from '@nestjs/common';
import { REALTIME_REDIS_CHANNEL, realtimeMessageSchema } from '@vocalhive/contracts';
import type { Logger } from 'pino';
import { OutboxService, type OutboxWriter } from '../../../platform/application/outbox.service.js';
import { APP_LOGGER } from '../../../platform/infrastructure/logger.js';
import { RedisService } from '../../../platform/infrastructure/redis.service.js';

export interface OperationsNotificationInput {
  eventType: string;
  aggregateType: string;
  aggregateId: string;
  userId: string;
  title: string;
  body: string;
  deepLink?: string;
  templateKey?: string;
  channel?: string;
}

/** Queues notifications and publishes support/dispute realtime updates. */
@Injectable()
export class OperationsEventsService {
  constructor(
    private readonly outbox: OutboxService,
    private readonly redis: RedisService,
    @Inject(APP_LOGGER) private readonly logger: Logger,
  ) {}

  async queueNotification(tx: OutboxWriter, input: OperationsNotificationInput): Promise<string> {
    const { id } = await this.outbox.write(tx, {
      eventType: input.eventType,
      aggregateType: input.aggregateType,
      aggregateId: input.aggregateId,
      payload: {
        queue: 'notifications.send',
        jobName: 'send',
        data: {
          userId: input.userId,
          channel: input.channel ?? 'in_app',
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

  async queueDelivery(tx: OutboxWriter, input: {
    eventType: string;
    aggregateId: string;
    queue: 'notifications.send' | 'notifications.retry';
    jobName: string;
    data: Record<string, unknown>;
  }): Promise<string> {
    const { id } = await this.outbox.write(tx, {
      eventType: input.eventType,
      aggregateType: 'notification_delivery',
      aggregateId: input.aggregateId,
      payload: { queue: input.queue, jobName: input.jobName, data: input.data },
    });
    return id;
  }

  async publishSupport(event: 'ticket.updated' | 'dispute.updated', data: Record<string, unknown>): Promise<void> {
    const message = realtimeMessageSchema.safeParse({ rooms: ['support:events'], event, data });
    if (!message.success) {
      this.logger.warn({ event }, 'Support event does not match the realtime contract');
      return;
    }
    try {
      await this.redis.client.publish(REALTIME_REDIS_CHANNEL, JSON.stringify(message.data));
    } catch (error) {
      this.logger.warn(
        { event, err: error instanceof Error ? error.message : String(error) },
        'Could not publish support realtime event',
      );
    }
  }
}
