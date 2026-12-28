import { Inject, Injectable } from '@nestjs/common';
import { outboxPayloadSchema, type OutboxPayload } from '@vocalhive/contracts';
import { outboxEvents, type Database } from '@vocalhive/db';
import type { Logger } from 'pino';
import { APP_LOGGER } from '../infrastructure/logger.js';
import { DatabaseService } from '../infrastructure/database.service.js';
import { QueueService } from '../infrastructure/queue.service.js';

/** Drizzle client or transaction; both can insert an outbox row. */
export type OutboxWriter = Pick<Database, 'insert'>;

export interface OutboxWriteInput {
  eventType: string;
  aggregateType: string;
  aggregateId: string;
  payload: OutboxPayload;
  availableAt?: Date;
}

export interface OutboxWriteResult {
  id: string;
}

/**
 * Outbox writer (build.md section 9.2).
 * Call write(tx, input) in the same database transaction as the business change,
 * then call wake(outboxId) after the transaction commits so the worker dispatches it at once.
 * The worker also sweeps pending rows every few seconds, so wake() is only an optimisation.
 */
@Injectable()
export class OutboxService {
  constructor(
    private readonly database: DatabaseService,
    private readonly queues: QueueService,
    @Inject(APP_LOGGER) private readonly logger: Logger,
  ) {}

  async write(tx: OutboxWriter, input: OutboxWriteInput): Promise<OutboxWriteResult> {
    const payload = outboxPayloadSchema.parse(input.payload);
    const rows = await tx
      .insert(outboxEvents)
      .values({
        eventType: input.eventType,
        aggregateType: input.aggregateType,
        aggregateId: input.aggregateId,
        payload,
        availableAt: input.availableAt ?? new Date(),
      })
      .returning({ id: outboxEvents.id });
    const row = rows[0];
    if (!row) throw new Error('Outbox insert returned no row');
    return { id: row.id };
  }

  /** Best-effort nudge for the worker. Failures are logged; the periodic sweep still delivers the row. */
  async wake(outboxId: string): Promise<void> {
    try {
      await this.queues.enqueue(
        'outbox.dispatch',
        'dispatch',
        { outboxId },
        { jobId: `outbox-wake-${outboxId}` },
      );
    } catch (error) {
      this.logger.warn(
        { outboxId, err: error instanceof Error ? error.message : String(error) },
        'Could not wake the outbox dispatcher; the sweep will pick up the event',
      );
    }
  }

  /** Insert an outbox row and wake the dispatcher. Use only when the insert is not part of a larger transaction. */
  async writeAndWake(input: OutboxWriteInput): Promise<OutboxWriteResult> {
    const result = await this.write(this.database.db, input);
    await this.wake(result.id);
    return result;
  }
}
