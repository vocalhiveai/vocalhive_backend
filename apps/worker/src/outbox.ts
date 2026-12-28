import { REALTIME_REDIS_CHANNEL, outboxPayloadSchema, type QueueName } from '@vocalhive/contracts';
import { sql, type Database } from '@vocalhive/db';

export interface OutboxQueuePublisher {
  enqueue(queue: QueueName, jobName: string, data: Record<string, unknown>, outboxId: string): Promise<void>;
}

export interface OutboxRealtimePublisher {
  publish(channel: string, message: string): Promise<void>;
}

export interface OutboxLogger {
  debug?(details: Record<string, unknown>, message: string): void;
  info?(details: Record<string, unknown>, message: string): void;
  warn(details: Record<string, unknown>, message: string): void;
  error?(details: Record<string, unknown>, message: string): void;
}

export interface DispatchOptions {
  db: Database;
  realtime?: OutboxRealtimePublisher;
  queue?: OutboxQueuePublisher;
  limit?: number;
  maxAttempts?: number;
  logger?: OutboxLogger;
}

export interface DispatchResult {
  fetched: number;
  sent: number;
  failed: number;
}

interface ClaimedOutboxRow {
  [key: string]: unknown;
  id: string;
  event_type: string;
  aggregate_type: string;
  aggregate_id: string;
  payload: unknown;
  attempts: number;
}

/**
 * Mark stale 'processing' rows as pending again (a worker may have crashed mid-dispatch).
 * Run once at worker start-up.
 */
export async function resetStaleOutboxEvents(db: Database, staleSeconds = 600): Promise<number> {
  const rows = await db.execute<{ id: string }>(sql`
    UPDATE outbox_events
    SET status = 'pending', available_at = now(), updated_at = now()
    WHERE status = 'processing' AND updated_at < now() - (${staleSeconds} * interval '1 second')
    RETURNING id
  `);
  return rows.length;
}

function backoffSeconds(attempts: number): number {
  return Math.min(300, 2 ** Math.min(attempts, 8));
}

/**
 * Outbox dispatcher (build.md section 9.2): claims pending outbox_events rows,
 * publishes each payload to BullMQ and/or the realtime Redis channel, then marks it sent.
 * Failed rows are retried with exponential backoff until maxAttempts, then marked failed.
 * Safe to run concurrently from several workers (FOR UPDATE SKIP LOCKED).
 */
export async function dispatchOutboxEvents(options: DispatchOptions): Promise<DispatchResult> {
  const { db, realtime, queue, logger } = options;
  const limit = options.limit ?? 50;
  const maxAttempts = options.maxAttempts ?? 10;

  const claimed = await db.transaction(async (tx) =>
    tx.execute<ClaimedOutboxRow>(sql`
      UPDATE outbox_events
      SET status = 'processing', updated_at = now()
      WHERE id IN (
        SELECT id FROM outbox_events
        WHERE status = 'pending' AND available_at <= now()
        ORDER BY created_at ASC
        LIMIT ${limit}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id, event_type, aggregate_type, aggregate_id, payload, attempts
    `),
  );

  const result: DispatchResult = { fetched: claimed.length, sent: 0, failed: 0 };

  for (const row of claimed) {
    let contractError = false;
    try {
      const parsed = outboxPayloadSchema.safeParse(row.payload);
      if (!parsed.success) {
        contractError = true;
        throw new Error('Outbox payload does not match the contract');
      }
      const payload = parsed.data;

      if (payload.queue) {
        if (!queue) throw new Error(`No queue publisher configured for ${payload.queue}`);
        await queue.enqueue(
          payload.queue,
          payload.jobName ?? payload.queue,
          payload.data ?? {},
          row.id,
        );
      }
      if (payload.realtime) {
        if (!realtime) throw new Error('No realtime publisher configured');
        await realtime.publish(REALTIME_REDIS_CHANNEL, JSON.stringify(payload.realtime));
      }

      await db.execute(sql`
        UPDATE outbox_events
        SET status = 'sent', attempts = attempts + 1, processed_at = now(), last_error = null, updated_at = now()
        WHERE id = ${row.id}
      `);
      result.sent += 1;
      logger?.debug?.({ outboxId: row.id, eventType: row.event_type }, 'Outbox event dispatched');
    } catch (error) {
      const attempts = row.attempts + 1;
      // Keep last_error bounded so a huge provider response cannot bloat the outbox row.
      const message = (error instanceof Error ? error.message : String(error)).slice(0, 2000);
      // A bad payload or audience never becomes valid on retry, so fail it at once.
      const terminal = contractError || attempts >= maxAttempts;
      if (terminal) {
        await db.execute(sql`
          UPDATE outbox_events
          SET status = 'failed', attempts = ${attempts}, last_error = ${message}, updated_at = now()
          WHERE id = ${row.id}
        `);
      } else {
        const delay = backoffSeconds(row.attempts);
        await db.execute(sql`
          UPDATE outbox_events
          SET status = 'pending', attempts = ${attempts}, last_error = ${message},
              available_at = now() + (${delay} * interval '1 second'), updated_at = now()
          WHERE id = ${row.id}
        `);
      }
      result.failed += 1;
      logger?.warn(
        { outboxId: row.id, eventType: row.event_type, attempts, terminal, err: message },
        'Outbox event dispatch failed',
      );
    }
  }

  return result;
}

