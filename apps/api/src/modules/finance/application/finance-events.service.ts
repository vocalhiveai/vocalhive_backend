import { Injectable } from '@nestjs/common';
import { OutboxService, type OutboxWriter } from '../../../platform/application/outbox.service.js';

export interface FinanceNotificationInput {
  eventType: string;
  aggregateType: 'wallet' | 'withdrawal' | 'bill_payment' | 'gateway';
  aggregateId: string;
  userId: string | null;
  title: string;
  body: string;
  deepLink?: string;
  templateKey?: string;
}

/** Writes finance notifications and realtime events to the outbox in the same transaction as the action. */
@Injectable()
export class FinanceEventsService {
  constructor(private readonly outbox: OutboxService) {}

  async queueNotification(tx: OutboxWriter, input: FinanceNotificationInput): Promise<string> {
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
    if (!outboxId) return;
    await this.outbox.wake(outboxId);
  }
}
