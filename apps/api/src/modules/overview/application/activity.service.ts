import { Inject, Injectable } from '@nestjs/common';
import {
  REALTIME_REDIS_CHANNEL,
  realtimeMessageSchema,
  type ActivityCounters,
  type ActivityItem,
  type ActivityQuery,
  type ActivitySeverity,
  type ActivityType,
} from '@vocalhive/contracts';
import type { Logger } from 'pino';
import { APP_LOGGER } from '../../../platform/infrastructure/logger.js';
import { RedisService } from '../../../platform/infrastructure/redis.service.js';
import { OverviewRepository } from '../infrastructure/overview.repository.js';

export interface RecordActivityInput {
  type: ActivityType;
  severity?: ActivitySeverity;
  title: string;
  description?: string | null;
  entityType?: string | null;
  entityId?: string | null;
  metadata?: Record<string, unknown> | null;
}

/**
 * Activity feed writer and reader (build.md Phase 7).
 * Writes a row and pushes `overview.event` to the `overview:events` room through Redis.
 * Titles and metadata must never contain personal data.
 */
@Injectable()
export class ActivityService {
  constructor(
    private readonly repository: OverviewRepository,
    private readonly redis: RedisService,
    @Inject(APP_LOGGER) private readonly logger: Logger,
  ) {}

  async record(input: RecordActivityInput): Promise<ActivityItem> {
    const item = await this.repository.insertActivity({
      type: input.type,
      severity: input.severity ?? 'info',
      title: input.title,
      description: input.description ?? null,
      entityType: input.entityType ?? null,
      entityId: input.entityId ?? null,
      metadata: input.metadata ?? null,
    });
    await this.publish(item);
    return item;
  }

  async list(query: ActivityQuery): Promise<{
    items: ActivityItem[];
    meta: { page: number; pageSize: number; total: number; totalPages: number } & ActivityCounters;
  }> {
    const [{ items, total }, counters] = await Promise.all([
      this.repository.listActivity({
        page: query.page,
        pageSize: query.pageSize,
        ...(query.type ? { type: query.type } : {}),
        ...(query.severity ? { severity: query.severity } : {}),
        ...(query.search ? { search: query.search } : {}),
      }),
      this.repository.activityCounters(),
    ]);
    return {
      items,
      meta: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
        ...counters,
      },
    };
  }

  private async publish(item: ActivityItem): Promise<void> {
    const message = realtimeMessageSchema.safeParse({
      rooms: ['overview:events'],
      event: 'overview.event',
      data: {
        id: item.id,
        type: item.type,
        severity: item.severity,
        title: item.title,
        description: item.description,
        entityType: item.entityType,
        entityId: item.entityId,
        metadata: item.metadata,
        createdAt: item.createdAt,
      },
    });
    if (!message.success) {
      this.logger.warn({ activityId: item.id }, 'Activity event does not match the realtime contract');
      return;
    }
    try {
      await this.redis.client.publish(REALTIME_REDIS_CHANNEL, JSON.stringify(message.data));
    } catch (error) {
      // The feed row is saved; a Redis outage must not fail the caller.
      this.logger.warn(
        { activityId: item.id, err: error instanceof Error ? error.message : String(error) },
        'Could not publish overview.event',
      );
    }
  }
}
