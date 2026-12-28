import { randomUUID } from 'node:crypto';
import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import {
  QUEUE_PREFIX,
  defaultJobOptions,
  queueNames,
  type QueueName,
} from '@vocalhive/contracts';
import { Queue, type JobsOptions } from 'bullmq';
import { Redis } from 'ioredis';
import type { Logger } from 'pino';
import { ConfigService } from './config.service.js';
import { APP_LOGGER } from './logger.js';
import { KernelError } from '../domain/errors.js';

export interface EnqueueOptions {
  jobId?: string;
  delayMs?: number;
}

/**
 * BullMQ queue registration and producers for all queues in section 9.5.
 * Queues are created lazily so the OpenAPI export script never opens Redis connections.
 */
@Injectable()
export class QueueService implements OnApplicationShutdown {
  private queues?: Map<QueueName, Queue>;
  private clients: Redis[] = [];
  private readonly redisUrl: string;

  constructor(
    config: ConfigService,
    @Inject(APP_LOGGER) private readonly logger: Logger,
  ) {
    this.redisUrl = config.get('REDIS_URL');
  }

  private ensureQueues(): Map<QueueName, Queue> {
    if (this.queues) return this.queues;
    const map = new Map<QueueName, Queue>();
    for (const name of queueNames) {
      const client = new Redis(this.redisUrl, {
        // Queue producers fail fast when Redis is down; only Workers need unlimited retries.
        maxRetriesPerRequest: 2,
        connectionName: `vocalhive-api-${name}`,
      });
      client.on('error', () => undefined);
      this.clients.push(client);
      map.set(
        name,
        new Queue(name, {
          prefix: QUEUE_PREFIX,
          connection: client,
          defaultJobOptions: {
            ...defaultJobOptions,
            backoff: { ...defaultJobOptions.backoff },
          },
        }),
      );
    }
    this.queues = map;
    return map;
  }

  listQueues(): QueueName[] {
    return [...queueNames];
  }

  /** Add a job to a registered queue. Returns the BullMQ job id. */
  async enqueue<T extends Record<string, unknown>>(
    queueName: QueueName,
    jobName: string,
    data: T,
    options: EnqueueOptions = {},
  ): Promise<string> {
    const queue = this.ensureQueues().get(queueName);
    if (!queue) throw new Error(`Unknown queue: ${queueName}`);
    const jobOptions: JobsOptions = {
      ...(options.jobId ? { jobId: options.jobId } : {}),
      ...(options.delayMs ? { delay: options.delayMs } : {}),
    };
    const job = await queue.add(jobName, data, jobOptions);
    return job.id ?? randomUUID();
  }

  /** Round-trip check that BullMQ can reach Redis. */
  async ping(): Promise<void> {
    const queue = this.ensureQueues().get('outbox.dispatch');
    if (!queue) throw new Error('outbox.dispatch queue is not registered');
    await queue.getJobCounts('waiting', 'active', 'delayed', 'failed');
  }

  async getCounts(): Promise<Record<string, Record<string, number>>> {
    const result: Record<string, Record<string, number>> = {};
    const entries = [...this.ensureQueues().entries()];
    await Promise.all(
      entries.map(async ([name, queue]) => {
        result[name] = await queue.getJobCounts();
      }),
    );
    return result;
  }

  private queueOf(queueName: string): Queue {
    if (!(queueNames as readonly string[]).includes(queueName)) {
      throw new KernelError('VALIDATION_ERROR', `Unknown queue: ${queueName}`, 400);
    }
    const queue = this.ensureQueues().get(queueName as QueueName);
    if (!queue) throw new KernelError('VALIDATION_ERROR', `Unknown queue: ${queueName}`, 400);
    return queue;
  }

  async listJobs(
    queueName: string,
    state: 'failed' | 'completed' | 'delayed' | 'active' | 'waiting',
    limit: number,
  ): Promise<
    Array<{
      id: string;
      name: string;
      attemptsMade: number;
      failedReason: string | null;
      data: unknown;
      timestamp: number;
      processedOn: number | null;
      finishedOn: number | null;
    }>
  > {
    const queue = this.queueOf(queueName);
    const jobs = await queue.getJobs([state], 0, Math.max(0, limit - 1), true);
    return jobs.map((job) => ({
      id: String(job.id ?? ''),
      name: job.name,
      attemptsMade: job.attemptsMade,
      failedReason: job.failedReason ?? null,
      data: job.data,
      timestamp: job.timestamp,
      processedOn: job.processedOn ?? null,
      finishedOn: job.finishedOn ?? null,
    }));
  }

  async retryFailedJob(queueName: string, jobId: string): Promise<void> {
    const queue = this.queueOf(queueName);
    const job = await queue.getJob(jobId);
    if (!job) throw new KernelError('NOT_FOUND', 'Queue job not found', 404);
    await job.retry('failed');
  }

  async drainFailedJobs(queueName: string): Promise<number> {
    const queue = this.queueOf(queueName);
    const failed = await queue.getJobs(['failed'], 0, 999, true);
    let removed = 0;
    for (const job of failed) {
      try {
        await job.remove();
        removed += 1;
      } catch {
        // A job that changed state between read and remove is skipped.
      }
    }
    return removed;
  }

  async onApplicationShutdown(): Promise<void> {
    if (!this.queues) return;
    this.logger.info('Closing BullMQ queue producers');
    await Promise.all([...this.queues.values()].map((queue) => queue.close().catch(() => undefined)));
    await Promise.all(this.clients.map((client) => client.quit().catch(() => client.disconnect())));
    this.clients = [];
    this.queues = undefined;
  }
}
