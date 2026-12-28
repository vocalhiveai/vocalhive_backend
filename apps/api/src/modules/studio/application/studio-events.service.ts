import { Injectable } from '@nestjs/common';
import { OutboxService, type OutboxWriter } from '../../../platform/application/outbox.service.js';

export interface StudioNotificationInput {
  eventType: string;
  aggregateType: 'generation' | 'music_video' | 'voice_profile';
  aggregateId: string;
  userId: string;
  title: string;
  body: string;
  templateKey?: string;
}

/** Writes Studio user notifications to the outbox in the same transaction as the action. */
@Injectable()
export class StudioEventsService {
  constructor(private readonly outbox: OutboxService) {}

  async queueNotification(tx: OutboxWriter, input: StudioNotificationInput): Promise<string> {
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
          ...(input.templateKey ? { templateKey: input.templateKey } : {}),
        },
      },
    });
    return id;
  }

  async wake(outboxId: string): Promise<void> {
    if (outboxId) await this.outbox.wake(outboxId);
  }
}
