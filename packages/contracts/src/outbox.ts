import { z } from 'zod';
import { queueNames } from './queues.js';
import { realtimeMessageSchema } from './realtime.js';

/**
 * Payload of an outbox_events row (build.md section 9.2).
 * A row targets a BullMQ queue, a realtime message, or both.
 */
export const outboxPayloadSchema = z
  .object({
    queue: z.enum(queueNames).optional(),
    jobName: z.string().min(1).max(120).optional(),
    data: z.record(z.string(), z.unknown()).optional(),
    realtime: realtimeMessageSchema.optional(),
  })
  .strict()
  .refine((value) => value.queue !== undefined || value.realtime !== undefined, {
    message: 'Outbox payload must target a queue or realtime',
  })
  .refine((value) => value.jobName === undefined || value.queue !== undefined, {
    message: 'jobName requires a queue target',
  });

export type OutboxPayload = z.infer<typeof outboxPayloadSchema>;

export const OUTBOX_STATUSES = ['pending', 'processing', 'sent', 'failed'] as const;
export type OutboxStatus = (typeof OUTBOX_STATUSES)[number];
