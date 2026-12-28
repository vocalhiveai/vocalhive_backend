import { Injectable } from '@nestjs/common';
import { OutboxService, type OutboxWriter } from '../../../platform/application/outbox.service.js';

/** Writes moderation decision notifications to the outbox in the same transaction as the decision. */
@Injectable()
export class ModerationEventsService {
  constructor(private readonly outbox: OutboxService) {}

  async queueDecisionNotification(
    tx: OutboxWriter,
    input: {
      caseId: string;
      caseNumber: string;
      userId: string | null;
      action: string;
      reason: string;
    },
  ): Promise<string | null> {
    if (!input.userId) return null;
    const actionLabel = input.action.replace(/_/g, ' ');
    const title =
      input.action === 'suspend'
        ? 'Your account was suspended after moderation review'
        : 'Your moderation report was reviewed';
    const { id } = await this.outbox.write(tx, {
      eventType: 'moderation.case.action',
      aggregateType: 'moderation_case',
      aggregateId: input.caseId,
      payload: {
        queue: 'notifications.send',
        jobName: 'send',
        data: {
          userId: input.userId,
          channel: 'in_app',
          title,
          body: `Case ${input.caseNumber}: action ${actionLabel}. Reason: ${input.reason}`,
          templateKey: 'moderation_case_action',
        },
      },
    });
    return id;
  }

  async wake(outboxIds: Array<string | null>): Promise<void> {
    for (const id of outboxIds) {
      if (id) await this.outbox.wake(id);
    }
  }
}
