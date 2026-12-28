import { Injectable } from '@nestjs/common';
import {
  aiProviders,
  and,
  count,
  desc,
  eq,
  generationEvents,
  ilike,
  or,
  sql,
  users,
  vocalStudioGenerations,
  type SQL,
} from '@vocalhive/db';
import type {
  StudioGenerationDetail,
  StudioGenerationListItem,
  StudioGenerationsQuery,
  StudioOverview,
} from '@vocalhive/contracts';
import type { RequestActor } from '../../../platform/api/auth-metadata.js';
import { KernelError } from '../../../platform/domain/errors.js';
import { DatabaseService } from '../../../platform/infrastructure/database.service.js';
import { StorageService } from '../../../platform/infrastructure/storage.service.js';
import { FinanceLedgerService } from '../../finance/application/finance-ledger.service.js';
import { FinanceRevenueService } from '../../finance/application/finance-revenue.service.js';
import { StudioProviderAdapter } from '../infrastructure/studio-provider.adapter.js';
import { StudioEventsService } from './studio-events.service.js';
import { dateKey, escapeLike, startOfUtcDay, toNumber } from './studio-query.js';

type GenerationRow = typeof vocalStudioGenerations.$inferSelect;
type UserRow = typeof users.$inferSelect;
type ProviderRow = typeof aiProviders.$inferSelect;

const REFUND_KEY_PREFIX = 'studio-generation-refund:';

/** Vocal Studio generations, overview stats and lifecycle actions. */
@Injectable()
export class StudioGenerationsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly storage: StorageService,
    private readonly ledger: FinanceLedgerService,
    private readonly revenue: FinanceRevenueService,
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

  private async mapItems(
    rows: Array<{ generation: GenerationRow; user: UserRow; provider: ProviderRow | null }>,
  ): Promise<StudioGenerationListItem[]> {
    const refundedKeys = await this.ledger.existingTransactionKeys(
      rows.map((row) => `${REFUND_KEY_PREFIX}${row.generation.id}`),
    );
    return Promise.all(
      rows.map(async ({ generation, user, provider }) => ({
        id: generation.id,
        reference: generation.reference,
        userId: generation.userId,
        userName: user.fullName,
        userHandle: user.handle,
        providerId: generation.providerId,
        providerName: provider?.name ?? null,
        modelKey: generation.modelKey,
        featureType: generation.featureType,
        status: generation.status,
        prompt: generation.prompt,
        coinCost: generation.coinCost.toString(),
        flagged: generation.flagged,
        durationSeconds: generation.durationSeconds,
        errorMessage: generation.errorMessage,
        resultUrl: generation.resultUrl,
        previewUrl: await this.previewUrl(generation.resultUrl),
        refunded: refundedKeys.has(`${REFUND_KEY_PREFIX}${generation.id}`),
        startedAt: generation.startedAt?.toISOString() ?? null,
        completedAt: generation.completedAt?.toISOString() ?? null,
        createdAt: generation.createdAt.toISOString(),
      })),
    );
  }

  private async loadGeneration(id: string): Promise<GenerationRow> {
    const rows = await this.database.db
      .select()
      .from(vocalStudioGenerations)
      .where(eq(vocalStudioGenerations.id, id))
      .limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('GENERATION_NOT_FOUND', 'Vocal Studio generation not found', 404);
    return row;
  }

  private async providerFor(generation: GenerationRow): Promise<ProviderRow | null> {
    if (generation.providerId) {
      const rows = await this.database.db
        .select()
        .from(aiProviders)
        .where(eq(aiProviders.id, generation.providerId))
        .limit(1);
      if (rows[0]) return rows[0];
    }
    const fallback = await this.database.db.select().from(aiProviders).where(eq(aiProviders.key, 'mureka')).limit(1);
    return fallback[0] ?? null;
  }

  async list(query: StudioGenerationsQuery) {
    const conditions: SQL[] = [];
    if (query.featureType) conditions.push(eq(vocalStudioGenerations.featureType, query.featureType));
    if (query.status) conditions.push(eq(vocalStudioGenerations.status, query.status));
    if (query.flagged) conditions.push(eq(vocalStudioGenerations.flagged, query.flagged === 'true'));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(
        ilike(vocalStudioGenerations.reference, pattern),
        ilike(vocalStudioGenerations.prompt, pattern),
        ilike(users.fullName, pattern),
        ilike(users.handle, pattern),
      );
      if (match) conditions.push(match);
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const [totalRows, statsRows, rows] = await Promise.all([
      this.database.db
        .select({ value: count() })
        .from(vocalStudioGenerations)
        .innerJoin(users, eq(vocalStudioGenerations.userId, users.id))
        .where(where),
      this.database.db.execute<{
        total: number;
        completed: number;
        failed: number;
        in_progress: number;
        flagged: number;
        coins_spent: string;
      }>(sql`
        SELECT count(*)::int AS total,
               count(*) FILTER (WHERE status = 'completed')::int AS completed,
               count(*) FILTER (WHERE status IN ('failed', 'timed_out', 'cancelled'))::int AS failed,
               count(*) FILTER (WHERE status IN ('validating', 'queued', 'generating', 'processing_audio', 'preparing_results'))::int AS in_progress,
               count(*) FILTER (WHERE flagged = true)::int AS flagged,
               COALESCE(SUM(coin_cost), 0)::text AS coins_spent
          FROM vocal_studio_generations
      `),
      this.database.db
        .select({ generation: vocalStudioGenerations, user: users, provider: aiProviders })
        .from(vocalStudioGenerations)
        .innerJoin(users, eq(vocalStudioGenerations.userId, users.id))
        .leftJoin(aiProviders, eq(vocalStudioGenerations.providerId, aiProviders.id))
        .where(where)
        .orderBy(desc(vocalStudioGenerations.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    const total = toNumber(totalRows[0]?.value);
    const stats = statsRows[0];
    return {
      items: await this.mapItems(rows),
      meta: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
        stats: {
          total: toNumber(stats?.total),
          completed: toNumber(stats?.completed),
          failed: toNumber(stats?.failed),
          inProgress: toNumber(stats?.in_progress),
          flagged: toNumber(stats?.flagged),
          coinsSpent: stats?.coins_spent ?? '0',
        },
      },
    };
  }

  async detail(id: string): Promise<StudioGenerationDetail> {
    const rows = await this.database.db
      .select({ generation: vocalStudioGenerations, user: users, provider: aiProviders })
      .from(vocalStudioGenerations)
      .innerJoin(users, eq(vocalStudioGenerations.userId, users.id))
      .leftJoin(aiProviders, eq(vocalStudioGenerations.providerId, aiProviders.id))
      .where(eq(vocalStudioGenerations.id, id))
      .limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('GENERATION_NOT_FOUND', 'Vocal Studio generation not found', 404);
    const [items, eventRows] = await Promise.all([
      this.mapItems([row]),
      this.database.db
        .select()
        .from(generationEvents)
        .where(eq(generationEvents.generationId, id))
        .orderBy(generationEvents.createdAt),
    ]);
    const item = items[0];
    if (!item) throw new KernelError('GENERATION_NOT_FOUND', 'Vocal Studio generation not found', 404);
    return {
      ...item,
      params: row.generation.params,
      holdId: row.generation.holdId,
      events: eventRows.map((event) => ({
        id: event.id,
        fromStatus: event.fromStatus,
        toStatus: event.toStatus,
        message: event.message,
        createdAt: event.createdAt.toISOString(),
      })),
    };
  }

  async overview(): Promise<StudioOverview> {
    const db = this.database.db;
    const today = startOfUtcDay(new Date());
    const start = new Date(today.getTime() - 29 * 86_400_000);
    const startIso = start.toISOString();
    const [kpiRows, trendRows, modelRows, featureRows, queueRows, flaggedRows, fees] = await Promise.all([
      db.execute<{
        generations: number;
        active_users: number;
        coins_spent: string;
        ai_cost_minor: string;
      }>(sql`
        SELECT count(*)::int AS generations,
               count(DISTINCT user_id)::int AS active_users,
               COALESCE(SUM(coin_cost), 0)::text AS coins_spent,
               COALESCE(SUM(COALESCE(p.cost_per_call_minor, 0)), 0)::text AS ai_cost_minor
          FROM vocal_studio_generations g
          LEFT JOIN ai_providers p ON p.id = g.provider_id
         WHERE g.created_at >= ${startIso}
      `),
      db.execute<{ day: string; count: number; coins: string }>(sql`
        SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
               count(*)::int AS count,
               COALESCE(SUM(coin_cost), 0)::text AS coins
          FROM vocal_studio_generations
         WHERE created_at >= ${startIso}
         GROUP BY 1
      `),
      db.execute<{ model_key: string; count: number; coins: string }>(sql`
        SELECT COALESCE(model_key, 'unknown') AS model_key, count(*)::int AS count,
               COALESCE(SUM(coin_cost), 0)::text AS coins
          FROM vocal_studio_generations
         WHERE created_at >= ${startIso}
         GROUP BY 1 ORDER BY count DESC, model_key LIMIT 6
      `),
      db.execute<{ feature_type: string; count: number; coins: string }>(sql`
        SELECT feature_type, count(*)::int AS count, COALESCE(SUM(coin_cost), 0)::text AS coins
          FROM vocal_studio_generations
         WHERE created_at >= ${startIso}
         GROUP BY 1 ORDER BY count DESC
      `),
      db.execute<{ queued: number; processing: number; failed: number; completed: number }>(sql`
        SELECT count(*) FILTER (WHERE status IN ('validating', 'queued'))::int AS queued,
               count(*) FILTER (WHERE status IN ('generating', 'processing_audio', 'preparing_results'))::int AS processing,
               count(*) FILTER (WHERE status IN ('failed', 'timed_out'))::int AS failed,
               count(*) FILTER (WHERE status = 'completed')::int AS completed
          FROM vocal_studio_generations
      `),
      db
        .select({ generation: vocalStudioGenerations, user: users, provider: aiProviders })
        .from(vocalStudioGenerations)
        .innerJoin(users, eq(vocalStudioGenerations.userId, users.id))
        .leftJoin(aiProviders, eq(vocalStudioGenerations.providerId, aiProviders.id))
        .where(eq(vocalStudioGenerations.flagged, true))
        .orderBy(desc(vocalStudioGenerations.createdAt))
        .limit(5),
      this.revenue.studioPricingRules() as Promise<Array<{ key: string; coinAmount: string | null; amountMinor: string | null }>>,
    ]);

    const kpi = kpiRows[0];
    const coinsSpent = BigInt(kpi?.coins_spent ?? '0');
    const aiCost = BigInt(kpi?.ai_cost_minor ?? '0');
    const rate = fees.find((fee) => fee.key === 'studio.coin_to_ngn_rate');
    const rateCoins = BigInt(rate?.coinAmount ?? '0');
    const rateMinor = BigInt(rate?.amountMinor ?? '0');
    const estimatedValue = rateCoins > 0n ? (coinsSpent * rateMinor) / rateCoins : 0n;
    const trendMap = new Map(trendRows.map((row) => [row.day, row]));
    const generationTrend: StudioOverview['generationTrend'] = [];
    for (let offset = 0; offset < 30; offset += 1) {
      const day = dateKey(new Date(start.getTime() + offset * 86_400_000));
      const row = trendMap.get(day);
      generationTrend.push({ date: day, count: toNumber(row?.count), coins: row?.coins ?? '0' });
    }
    const queue = queueRows[0];
    return {
      kpis: {
        generations30d: toNumber(kpi?.generations),
        activeUsers: toNumber(kpi?.active_users),
        coinsSpent: coinsSpent.toString(),
        aiCostMinor: aiCost.toString(),
        estimatedValueMinor: estimatedValue.toString(),
        marginMinor: (estimatedValue - aiCost).toString(),
      },
      generationTrend,
      topModels: modelRows.map((row) => ({ modelKey: row.model_key, count: toNumber(row.count), coins: row.coins })),
      featureUsage: featureRows.map((row) => ({
        featureType: row.feature_type,
        count: toNumber(row.count),
        coins: row.coins,
      })),
      queueHealth: {
        queued: toNumber(queue?.queued),
        processing: toNumber(queue?.processing),
        failed: toNumber(queue?.failed),
        completed: toNumber(queue?.completed),
      },
      flaggedOutput: await this.mapItems(flaggedRows),
    };
  }

  async retry(actor: RequestActor, id: string, reason: string) {
    const generation = await this.loadGeneration(id);
    if (!['failed', 'timed_out', 'cancelled'].includes(generation.status)) {
      throw new KernelError(
        'GENERATION_INVALID_TRANSITION',
        `Only a failed, timed out or cancelled generation can be retried. Current status: ${generation.status}`,
        409,
      );
    }
    const provider = await this.providerFor(generation);
    if (!provider || provider.status !== 'active') {
      throw new KernelError('PROVIDER_UNAVAILABLE', 'The AI provider for this generation is not active', 409);
    }
    const holdState = await this.ledger.holdState('studio_generation', generation.id);
    const result = await this.adapter.submitGeneration({
      reference: generation.reference,
      featureType: generation.featureType,
      modelKey: generation.modelKey,
      prompt: generation.prompt,
    });
    const now = new Date();
    let outboxId = '';
    await this.database.db.transaction(async (tx) => {
      if (result.ok) {
        await tx
          .update(vocalStudioGenerations)
          .set({
            status: 'completed',
            resultUrl: result.outputKey ?? null,
            errorMessage: null,
            durationSeconds: result.durationSeconds ?? generation.durationSeconds,
            startedAt: generation.startedAt ?? now,
            completedAt: now,
            updatedAt: now,
          })
          .where(eq(vocalStudioGenerations.id, generation.id));
        await tx.insert(generationEvents).values({
          generationId: generation.id,
          fromStatus: generation.status,
          toStatus: 'completed',
          message: `Retry completed by admin: ${reason}`,
          metadata: { actorId: actor.adminId, mockProvider: provider.key },
        });
        await this.ledger.settleHold(tx, 'studio_generation', generation.id, 'captured');
        outboxId = await this.events.queueNotification(tx, {
          eventType: 'studio.generation.completed',
          aggregateType: 'generation',
          aggregateId: generation.id,
          userId: generation.userId,
          templateKey: 'studio_generation_completed',
          title: 'Your Vocal Studio generation is ready',
          body: `Generation ${generation.reference} completed on retry.`,
        });
      } else {
        const error = result.error ?? 'Provider generation failed';
        await tx
          .update(vocalStudioGenerations)
          .set({ status: 'failed', errorMessage: error, resultUrl: null, updatedAt: now })
          .where(eq(vocalStudioGenerations.id, generation.id));
        await tx.insert(generationEvents).values({
          generationId: generation.id,
          fromStatus: generation.status,
          toStatus: 'failed',
          message: `Retry failed: ${error}`,
          metadata: { actorId: actor.adminId, reason },
        });
        if (holdState === 'held') {
          await this.ledger.settleHold(tx, 'studio_generation', generation.id, 'released');
        }
        outboxId = await this.events.queueNotification(tx, {
          eventType: 'studio.generation.failed',
          aggregateType: 'generation',
          aggregateId: generation.id,
          userId: generation.userId,
          templateKey: 'studio_generation_failed',
          title: 'Your Vocal Studio generation failed',
          body: `Generation ${generation.reference} failed again: ${error}`,
        });
      }
    });
    if (!result.ok && holdState === 'captured' && generation.coinCost > 0n) {
      await this.ledger.refundCoins({
        userId: generation.userId,
        amountMinor: generation.coinCost,
        reference: `GEN-REFUND-${generation.reference}`,
        idempotencyKey: `${REFUND_KEY_PREFIX}${generation.id}`,
        reason: `Refund for failed generation ${generation.reference}: ${reason}`,
        metadata: { generationId: generation.id, reference: generation.reference, actorId: actor.adminId },
      });
    }
    await this.events.wake(outboxId);
    return {
      before: { status: generation.status, errorMessage: generation.errorMessage },
      generation: await this.detail(generation.id),
    };
  }

  async setFlagged(actor: RequestActor, id: string, flagged: boolean, reason: string) {
    const generation = await this.loadGeneration(id);
    await this.database.db.transaction(async (tx) => {
      await tx
        .update(vocalStudioGenerations)
        .set({ flagged, updatedAt: new Date() })
        .where(eq(vocalStudioGenerations.id, id));
      await tx.insert(generationEvents).values({
        generationId: id,
        fromStatus: generation.status,
        toStatus: generation.status,
        message: `${flagged ? 'Flagged' : 'Unflagged'} by admin: ${reason}`,
        metadata: { actorId: actor.adminId, flagged },
      });
    });
    return {
      before: { flagged: generation.flagged },
      generation: await this.detail(id),
    };
  }

  async remove(actor: RequestActor, id: string, reason: string) {
    const generation = await this.loadGeneration(id);
    if (generation.status === 'cancelled') {
      throw new KernelError('GENERATION_INVALID_TRANSITION', 'This generation is already removed', 409);
    }
    const now = new Date();
    let outboxId = '';
    await this.database.db.transaction(async (tx) => {
      await tx
        .update(vocalStudioGenerations)
        .set({
          status: 'cancelled',
          resultUrl: null,
          flagged: false,
          errorMessage: `Removed by admin: ${reason}`,
          updatedAt: now,
        })
        .where(eq(vocalStudioGenerations.id, id));
      await tx.insert(generationEvents).values({
        generationId: id,
        fromStatus: generation.status,
        toStatus: 'cancelled',
        message: `Removed by admin: ${reason}`,
        metadata: { actorId: actor.adminId },
      });
      outboxId = await this.events.queueNotification(tx, {
        eventType: 'studio.generation.removed',
        aggregateType: 'generation',
        aggregateId: id,
        userId: generation.userId,
        templateKey: 'studio_generation_removed',
        title: 'A Vocal Studio generation was removed',
        body: `Generation ${generation.reference} was removed. Reason: ${reason}`,
      });
    });
    await this.events.wake(outboxId);
    return {
      before: { status: generation.status, resultUrl: generation.resultUrl, flagged: generation.flagged },
      generation: await this.detail(id),
    };
  }

  async refund(actor: RequestActor, id: string, reason: string) {
    const generation = await this.loadGeneration(id);
    if (generation.coinCost <= 0n) {
      throw new KernelError('GENERATION_NOT_REFUNDABLE', 'This generation has no coin cost to refund', 409);
    }
    const existing = await this.ledger.existingTransactionKeys([`${REFUND_KEY_PREFIX}${id}`]);
    if (existing.has(`${REFUND_KEY_PREFIX}${id}`)) {
      throw new KernelError('GENERATION_ALREADY_REFUNDED', 'Coins for this generation were already refunded', 409);
    }
    const refund = await this.ledger.refundCoins({
      userId: generation.userId,
      amountMinor: generation.coinCost,
      reference: `GEN-REFUND-${generation.reference}`,
      idempotencyKey: `${REFUND_KEY_PREFIX}${id}`,
      reason: `Refund for generation ${generation.reference}: ${reason}`,
      metadata: { generationId: id, reference: generation.reference, actorId: actor.adminId, manual: true },
    });
    let outboxId = '';
    await this.database.db.transaction(async (tx) => {
      await tx.insert(generationEvents).values({
        generationId: id,
        fromStatus: generation.status,
        toStatus: generation.status,
        message: `Coins refunded by admin: ${reason}`,
        metadata: { actorId: actor.adminId, transactionId: refund.transactionId },
      });
      outboxId = await this.events.queueNotification(tx, {
        eventType: 'studio.generation.refunded',
        aggregateType: 'generation',
        aggregateId: id,
        userId: generation.userId,
        templateKey: 'studio_generation_refunded',
        title: 'Your V-Coins were refunded',
        body: `${generation.coinCost.toString()} V-Coins were returned for generation ${generation.reference}. Reason: ${reason}`,
      });
    });
    await this.events.wake(outboxId);
    return {
      before: { status: generation.status, coinCost: generation.coinCost.toString(), refunded: false },
      generation: await this.detail(id),
      refundTransactionId: refund.transactionId,
    };
  }
}
