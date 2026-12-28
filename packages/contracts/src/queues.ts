/**
 * BullMQ queue names and job defaults (build.md section 9.5).
 * The API registers producers for every queue; the worker reads this list to start consumers.
 */
export const queueNames = [
  'outbox.dispatch',
  'overview.rollups',
  'analytics.rollups',
  'reports.exports',
  'reports.scheduled',
  'notifications.send',
  'notifications.retry',
  'billing.renewals',
  'billing.expiry',
  'finance.reconciliation',
  'finance.ledger-check',
  'mixhive.booking-reminders',
  'mixhive.booking-settlement',
  'mixhive.booking-expire',
  'mixhive.dj-verification',
  'studio.provider-poll',
  'distribution.status-sync',
  'distribution.analytics-sync',
  'distribution.royalty-sync',
  'governance.health-check',
  'governance.retention',
] as const;

export type QueueName = (typeof queueNames)[number];

export const QUEUE_PREFIX = 'vocalhive';

/** Default job options shared by API producers and worker schedulers. */
export const defaultJobOptions = {
  attempts: 5,
  backoff: { type: 'exponential', delay: 2000 },
  removeOnComplete: { age: 3600, count: 1000 },
  removeOnFail: { age: 24 * 3600, count: 1000 },
} as const;

export function isQueueName(value: unknown): value is QueueName {
  return typeof value === 'string' && (queueNames as readonly string[]).includes(value);
}
