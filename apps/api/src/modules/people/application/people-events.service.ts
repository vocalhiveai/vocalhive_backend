import { Injectable } from '@nestjs/common';
import { OutboxService, type OutboxWriter } from '../../../platform/application/outbox.service.js';

export interface PeopleNotificationInput {
  eventType: string;
  aggregateType: 'user' | 'creator' | 'creator_payout';
  aggregateId: string;
  userId: string | null;
  title: string;
  body: string;
  deepLink?: string;
  templateKey?: string;
}

/** Writes the user notification as an outbox event in the same transaction as the People action. */
@Injectable()
export class PeopleEventsService {
  constructor(private readonly outbox: OutboxService) {}

  async queueNotification(tx: OutboxWriter, input: PeopleNotificationInput): Promise<string> {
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
    await this.outbox.wake(outboxId);
  }
}
