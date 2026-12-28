import { Injectable } from '@nestjs/common';
import {
  and,
  count,
  desc,
  eq,
  ilike,
  inArray,
  isNull,
  musicVideos,
  or,
  sql,
  users,
  type SQL,
} from '@vocalhive/db';
import type { StudioVideoItem, StudioVideosQuery } from '@vocalhive/contracts';
import type { RequestActor } from '../../../platform/api/auth-metadata.js';
import { KernelError } from '../../../platform/domain/errors.js';
import { DatabaseService } from '../../../platform/infrastructure/database.service.js';
import { StorageService } from '../../../platform/infrastructure/storage.service.js';
import { StudioProviderAdapter } from '../infrastructure/studio-provider.adapter.js';
import { StudioEventsService } from './studio-events.service.js';
import { escapeLike, toNumber } from './studio-query.js';

type VideoRow = typeof musicVideos.$inferSelect;
type UserRow = typeof users.$inferSelect;

/** Music video management: signed previews, publish, reject, retry and soft delete. */
@Injectable()
export class StudioVideosService {
  constructor(
    private readonly database: DatabaseService,
    private readonly storage: StorageService,
    private readonly adapter: StudioProviderAdapter,
    private readonly events: StudioEventsService,
  ) {}

  private async previewUrl(key: string | null): Promise<string | null> {
    if (!key) return null;
    try {
      return await this.storage.presignDownload('media', key);
    } catch {
      return null;
    }
  }

  private async mapVideo(row: VideoRow, user: UserRow): Promise<StudioVideoItem> {
    return {
      id: row.id,
      reference: row.reference,
      userId: row.userId,
      userName: user.fullName,
      userHandle: user.handle,
      generationId: row.generationId,
      modelKey: row.modelKey,
      style: row.style,
      status: row.status,
      coinCost: row.coinCost.toString(),
      outputUrl: row.outputUrl,
      previewUrl: await this.previewUrl(row.outputUrl),
      thumbnailUrl: row.thumbnailUrl,
      durationSeconds: row.durationSeconds,
      views: row.views.toString(),
      flagged: row.flagged,
      errorMessage: row.errorMessage,
      retryCount: row.retryCount,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      deletedAt: row.deletedAt?.toISOString() ?? null,
    };
  }

  private async loadVideo(id: string, includeDeleted = false): Promise<{ video: VideoRow; user: UserRow }> {
    const conditions: SQL[] = [eq(musicVideos.id, id)];
    if (!includeDeleted) conditions.push(isNull(musicVideos.deletedAt));
    const rows = await this.database.db
      .select({ video: musicVideos, user: users })
      .from(musicVideos)
      .innerJoin(users, eq(musicVideos.userId, users.id))
      .where(and(...conditions))
      .limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('VIDEO_NOT_FOUND', 'Music video not found', 404);
    return row;
  }

  private async item(id: string): Promise<StudioVideoItem> {
    const { video, user } = await this.loadVideo(id, true);
    return this.mapVideo(video, user);
  }

  async list(query: StudioVideosQuery) {
    const conditions: SQL[] = [isNull(musicVideos.deletedAt)];
    if (query.view === 'processing') conditions.push(inArray(musicVideos.status, ['queued', 'processing']));
    if (query.view === 'published') conditions.push(eq(musicVideos.status, 'published'));
    if (query.view === 'reported') conditions.push(eq(musicVideos.flagged, true));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(
        ilike(musicVideos.reference, pattern),
        ilike(musicVideos.style, pattern),
        ilike(musicVideos.modelKey, pattern),
        ilike(users.fullName, pattern),
        ilike(users.handle, pattern),
      );
      if (match) conditions.push(match);
    }
    const where = and(...conditions);
    const [totalRows, statsRows, rows] = await Promise.all([
      this.database.db
        .select({ value: count() })
        .from(musicVideos)
        .innerJoin(users, eq(musicVideos.userId, users.id))
        .where(where),
      this.database.db.execute<{ total: number; processing: number; published: number; reported: number }>(sql`
        SELECT count(*)::int AS total,
               count(*) FILTER (WHERE status IN ('queued', 'processing'))::int AS processing,
               count(*) FILTER (WHERE status = 'published')::int AS published,
               count(*) FILTER (WHERE flagged = true)::int AS reported
          FROM music_videos WHERE deleted_at IS NULL
      `),
      this.database.db
        .select({ video: musicVideos, user: users })
        .from(musicVideos)
        .innerJoin(users, eq(musicVideos.userId, users.id))
        .where(where)
        .orderBy(desc(musicVideos.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    const total = toNumber(totalRows[0]?.value);
    const stats = statsRows[0];
    return {
      items: await Promise.all(rows.map(({ video, user }) => this.mapVideo(video, user))),
      meta: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
        stats: {
          total: toNumber(stats?.total),
          processing: toNumber(stats?.processing),
          published: toNumber(stats?.published),
          reported: toNumber(stats?.reported),
        },
      },
    };
  }

  async detail(id: string): Promise<StudioVideoItem> {
    return this.item(id);
  }

  private async commitVideoAction(
    id: string,
    video: VideoRow,
    user: UserRow,
    patch: Partial<typeof musicVideos.$inferInsert>,
    notification: { eventType: string; templateKey: string; title: string; body: string },
  ): Promise<StudioVideoItem> {
    let outboxId = '';
    await this.database.db.transaction(async (tx) => {
      await tx.update(musicVideos).set(patch).where(eq(musicVideos.id, id));
      outboxId = await this.events.queueNotification(tx, {
        ...notification,
        aggregateType: 'music_video',
        aggregateId: id,
        userId: video.userId,
      });
    });
    await this.events.wake(outboxId);
    return this.mapVideo({ ...video, ...patch } as VideoRow, user);
  }

  async publish(actor: RequestActor, id: string, reason: string) {
    const { video, user } = await this.loadVideo(id);
    if (video.status !== 'completed') {
      throw new KernelError(
        'VIDEO_INVALID_TRANSITION',
        `Only a completed video can be published. Current status: ${video.status}`,
        409,
      );
    }
    if (video.flagged) {
      throw new KernelError('VIDEO_FLAGGED', 'A flagged video cannot be published until the flag is cleared', 409);
    }
    const updatedAt = new Date();
    const item = await this.commitVideoAction(
      id,
      video,
      user,
      { status: 'published', updatedAt },
      {
        eventType: 'studio.music_video.published',
        templateKey: 'music_video_published',
        title: 'Your music video is published',
        body: `Music video ${video.reference} is now published.`,
      },
    );
    return {
      before: { status: video.status, flagged: video.flagged, actorId: actor.adminId, reason },
      video: item,
    };
  }

  async reject(actor: RequestActor, id: string, reason: string) {
    const { video, user } = await this.loadVideo(id);
    if (video.status === 'rejected') {
      throw new KernelError('VIDEO_INVALID_TRANSITION', 'This music video is already rejected', 409);
    }
    const errorMessage = `Rejected by admin: ${reason}`;
    const item = await this.commitVideoAction(
      id,
      video,
      user,
      { status: 'rejected', errorMessage, updatedAt: new Date() },
      {
        eventType: 'studio.music_video.rejected',
        templateKey: 'music_video_rejected',
        title: 'Your music video was rejected',
        body: `Music video ${video.reference} was rejected. Reason: ${reason}`,
      },
    );
    return { before: { status: video.status, actorId: actor.adminId }, video: item };
  }

  async retry(actor: RequestActor, id: string, reason: string) {
    const { video, user } = await this.loadVideo(id);
    if (!['failed', 'rejected'].includes(video.status)) {
      throw new KernelError(
        'VIDEO_INVALID_TRANSITION',
        `Only a failed or rejected video can be retried. Current status: ${video.status}`,
        409,
      );
    }
    const result = await this.adapter.submitMusicVideo({
      reference: video.reference,
      featureType: 'video',
      modelKey: video.modelKey,
      prompt: video.style,
    });
    const errorMessage = result.ok ? null : result.error ?? 'Mock video provider failed';
    const patch = {
      status: result.ok ? 'completed' : 'failed',
      outputUrl: result.ok ? result.outputKey ?? null : video.outputUrl,
      durationSeconds: result.ok ? result.durationSeconds ?? video.durationSeconds : video.durationSeconds,
      errorMessage,
      retryCount: video.retryCount + 1,
      updatedAt: new Date(),
    };
    const item = await this.commitVideoAction(id, video, user, patch, {
      eventType: result.ok ? 'studio.music_video.retry_completed' : 'studio.music_video.retry_failed',
      templateKey: 'music_video_retry',
      title: result.ok ? 'Your music video is ready' : 'Your music video retry failed',
      body: result.ok
        ? `Music video ${video.reference} completed on retry.`
        : `Music video ${video.reference} failed again: ${errorMessage ?? 'Unknown error'}`,
    });
    return {
      before: { status: video.status, retryCount: video.retryCount, actorId: actor.adminId, reason },
      video: item,
    };
  }

  async remove(actor: RequestActor, id: string, reason: string) {
    const { video, user } = await this.loadVideo(id);
    const now = new Date();
    const item = await this.commitVideoAction(
      id,
      video,
      user,
      { deletedAt: now, updatedAt: now },
      {
        eventType: 'studio.music_video.removed',
        templateKey: 'music_video_removed',
        title: 'Your music video was removed',
        body: `Music video ${video.reference} was removed. Reason: ${reason}`,
      },
    );
    return {
      before: { status: video.status, deletedAt: null, actorId: actor.adminId, reason },
      video: item,
    };
  }
}
