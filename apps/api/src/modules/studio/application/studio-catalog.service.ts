import { Injectable } from '@nestjs/common';
import {
  aiModels,
  aiProviders,
  and,
  desc,
  eq,
  isNull,
  sql,
  usageQuotas,
  users,
  voiceProfiles,
} from '@vocalhive/db';
import type {
  StudioFeeRuleItem,
  StudioModelUpdate,
  StudioProviderCreate,
  StudioProviderItem,
  StudioProviderUpdate,
  StudioPricingUpdate,
  StudioQuotaItem,
  StudioQuotaUpdate,
  StudioVoiceProfileItem,
} from '@vocalhive/contracts';
import { KernelError } from '../../../platform/domain/errors.js';
import { DatabaseService } from '../../../platform/infrastructure/database.service.js';
import { FinanceRevenueService } from '../../finance/application/finance-revenue.service.js';
import { StudioProviderAdapter } from '../infrastructure/studio-provider.adapter.js';
import { maskSecret } from './studio-query.js';

type ProviderRow = typeof aiProviders.$inferSelect;
type ModelRow = typeof aiModels.$inferSelect;

function mapModel(row: ModelRow) {
  return {
    id: row.id,
    key: row.key,
    name: row.name,
    kind: row.kind,
    status: row.status,
    coinCost: row.coinCost?.toString() ?? null,
    sortOrder: row.sortOrder,
  };
}

function mapProvider(row: ProviderRow, models: ModelRow[]): StudioProviderItem {
  return {
    id: row.id,
    key: row.key,
    name: row.name,
    status: row.status,
    baseUrl: row.baseUrl,
    maskedKey: maskSecret(row.secretRef),
    secretConfigured: Boolean(row.secretRef),
    routingWeight: row.routingWeight,
    latencyMs: row.latencyMs,
    successRate: row.successRate === null ? null : Number(row.successRate),
    costPerCallMinor: row.costPerCallMinor?.toString() ?? null,
    lastCheckedAt: row.lastCheckedAt?.toISOString() ?? null,
    metadata: row.metadata,
    models: models.map(mapModel),
  };
}

/** Vocal Studio catalog: AI providers, models, pricing, voice profiles and usage quotas. */
@Injectable()
export class StudioCatalogService {
  constructor(
    private readonly database: DatabaseService,
    private readonly finance: FinanceRevenueService,
    private readonly adapter: StudioProviderAdapter,
  ) {}

  private async loadProvider(id: string): Promise<ProviderRow> {
    const rows = await this.database.db.select().from(aiProviders).where(eq(aiProviders.id, id)).limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('PROVIDER_NOT_FOUND', 'AI provider not found', 404);
    return row;
  }

  private async providerItem(id: string): Promise<StudioProviderItem> {
    const provider = await this.loadProvider(id);
    const models = await this.database.db
      .select()
      .from(aiModels)
      .where(eq(aiModels.providerId, id))
      .orderBy(aiModels.sortOrder, aiModels.name);
    return mapProvider(provider, models);
  }

  async listProviders(): Promise<StudioProviderItem[]> {
    const [providers, models] = await Promise.all([
      this.database.db.select().from(aiProviders).orderBy(aiProviders.name),
      this.database.db.select().from(aiModels).orderBy(aiModels.sortOrder, aiModels.name),
    ]);
    const byProvider = new Map<string, ModelRow[]>();
    for (const model of models) {
      const list = byProvider.get(model.providerId) ?? [];
      list.push(model);
      byProvider.set(model.providerId, list);
    }
    return providers.map((provider) => mapProvider(provider, byProvider.get(provider.id) ?? []));
  }

  async createProvider(input: StudioProviderCreate): Promise<StudioProviderItem> {
    const existing = await this.database.db
      .select({ id: aiProviders.id })
      .from(aiProviders)
      .where(eq(aiProviders.key, input.key))
      .limit(1);
    if (existing[0]) throw new KernelError('PROVIDER_EXISTS', 'An AI provider with this key already exists', 409);
    const inserted = await this.database.db
      .insert(aiProviders)
      .values({
        key: input.key,
        name: input.name,
        status: 'disabled',
        baseUrl: input.baseUrl ?? null,
        secretRef: input.apiKey ? `vault://ai-providers/${input.key}/${input.apiKey}` : null,
        routingWeight: input.routingWeight,
        metadata: { note: 'Added from the console. Test and enable when ready.' },
      })
      .returning();
    const row = inserted[0];
    if (!row) throw new KernelError('PROVIDER_CREATE_FAILED', 'Could not create the AI provider', 500);
    return mapProvider(row, []);
  }

  async updateProvider(id: string, input: StudioProviderUpdate) {
    const existing = await this.loadProvider(id);
    const before = {
      status: existing.status,
      routingWeight: existing.routingWeight,
      baseUrl: existing.baseUrl,
      maskedKey: maskSecret(existing.secretRef),
    };
    const patch: Partial<typeof aiProviders.$inferInsert> = { updatedAt: new Date() };
    if (input.status !== undefined) patch.status = input.status;
    if (input.routingWeight !== undefined) patch.routingWeight = input.routingWeight;
    if (input.baseUrl !== undefined) patch.baseUrl = input.baseUrl;
    if (input.apiKey !== undefined) patch.secretRef = `vault://ai-providers/${existing.key}/${input.apiKey}`;
    await this.database.db.update(aiProviders).set(patch).where(eq(aiProviders.id, id));
    return { before, provider: await this.providerItem(id) };
  }

  async testProvider(id: string) {
    const provider = await this.loadProvider(id);
    const result =
      provider.status !== 'active'
        ? { ok: false, latencyMs: 0, message: `Provider is ${provider.status.replace(/_/g, ' ')}, not active` }
        : await this.adapter.testConnection({
            key: provider.key,
            status: provider.status,
            baseUrl: provider.baseUrl,
            latencyMs: provider.latencyMs,
          });
    await this.database.db
      .update(aiProviders)
      .set({
        lastCheckedAt: new Date(),
        ...(result.ok ? { latencyMs: result.latencyMs || provider.latencyMs } : {}),
        updatedAt: new Date(),
      })
      .where(eq(aiProviders.id, id));
    return {
      ok: result.ok,
      latencyMs: result.ok ? result.latencyMs : 0,
      message: result.message,
      provider: await this.providerItem(id),
    };
  }

  async updateModel(id: string, input: StudioModelUpdate) {
    const rows = await this.database.db.select().from(aiModels).where(eq(aiModels.id, id)).limit(1);
    const existing = rows[0];
    if (!existing) throw new KernelError('MODEL_NOT_FOUND', 'AI model not found', 404);
    await this.database.db
      .update(aiModels)
      .set({ status: input.status, updatedAt: new Date() })
      .where(eq(aiModels.id, id));
    const updated = await this.database.db.select().from(aiModels).where(eq(aiModels.id, id)).limit(1);
    return {
      before: { key: existing.key, status: existing.status },
      model: updated[0] ? mapModel(updated[0]) : mapModel(existing),
    };
  }

  async pricing() {
    const [providers, fees] = await Promise.all([
      this.listProviders(),
      this.finance.studioPricingRules() as Promise<StudioFeeRuleItem[]>,
    ]);
    const models = providers.flatMap((provider) =>
      provider.models.map((model) => ({
        ...model,
        providerId: provider.id,
        providerName: provider.name,
        providerStatus: provider.status,
      })),
    );
    const coinRateRule = fees.find((fee) => fee.key === 'studio.coin_to_ngn_rate') ?? null;
    const distributionFee = fees.find((fee) => fee.key === 'distribution.service_fee') ?? null;
    return {
      fees,
      models,
      coinRate: coinRateRule
        ? {
            key: coinRateRule.key,
            coins: coinRateRule.coinAmount ?? '0',
            amountMinor: coinRateRule.amountMinor ?? '0',
            currency: coinRateRule.currency,
            description: coinRateRule.description,
          }
        : null,
      distributionFeeCoins: distributionFee?.coinAmount ?? '2000',
    };
  }

  async updatePricing(key: string, input: StudioPricingUpdate) {
    const result = await this.finance.updateCoinPrice(key, BigInt(input.coinAmount));
    if (!result) throw new KernelError('PRICING_NOT_EDITABLE', 'This coin price cannot be edited here', 404);
    return result;
  }

  private mapVoiceProfile(profile: typeof voiceProfiles.$inferSelect, user: typeof users.$inferSelect): StudioVoiceProfileItem {
    return {
      id: profile.id,
      userId: profile.userId,
      userName: user.fullName,
      userHandle: user.handle,
      name: profile.name,
      status: profile.status,
      consent: profile.consent,
      consentAt: profile.consentAt?.toISOString() ?? null,
      sampleUrl: profile.sampleUrl,
      modelRef: profile.modelRef,
      createdAt: profile.createdAt.toISOString(),
      deletedAt: profile.deletedAt?.toISOString() ?? null,
    };
  }

  async listVoiceProfiles(): Promise<StudioVoiceProfileItem[]> {
    const rows = await this.database.db
      .select({ profile: voiceProfiles, user: users })
      .from(voiceProfiles)
      .innerJoin(users, eq(voiceProfiles.userId, users.id))
      .where(isNull(voiceProfiles.deletedAt))
      .orderBy(desc(voiceProfiles.createdAt));
    return rows.map(({ profile, user }) => this.mapVoiceProfile(profile, user));
  }

  async removeVoiceProfile(id: string, reason: string) {
    const rows = await this.database.db
      .select({ profile: voiceProfiles, user: users })
      .from(voiceProfiles)
      .innerJoin(users, eq(voiceProfiles.userId, users.id))
      .where(and(eq(voiceProfiles.id, id), isNull(voiceProfiles.deletedAt)))
      .limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('VOICE_PROFILE_NOT_FOUND', 'Voice profile not found', 404);
    const now = new Date();
    const updated = await this.database.db
      .update(voiceProfiles)
      .set({ status: 'deleted', deletedAt: now, updatedAt: now })
      .where(eq(voiceProfiles.id, id))
      .returning();
    return {
      before: { status: row.profile.status, deletedAt: null, reason },
      profile: this.mapVoiceProfile(updated[0] ?? { ...row.profile, status: 'deleted', deletedAt: now, updatedAt: now }, row.user),
    };
  }

  private mapQuota(quota: typeof usageQuotas.$inferSelect, user: typeof users.$inferSelect | null): StudioQuotaItem {
    return {
      id: quota.id,
      scope: quota.scope,
      userId: quota.userId,
      userName: user?.fullName ?? null,
      featureType: quota.featureType,
      dailyLimit: quota.dailyLimit?.toString() ?? null,
      monthlyLimit: quota.monthlyLimit?.toString() ?? null,
      usedToday: quota.usedToday.toString(),
      usedThisMonth: quota.usedThisMonth.toString(),
      periodStart: quota.periodStart ?? null,
    };
  }

  private quotaQuery() {
    return this.database.db
      .select({ quota: usageQuotas, user: users })
      .from(usageQuotas)
      .leftJoin(users, eq(usageQuotas.userId, users.id));
  }

  async quotas() {
    const [rows, providerSpend] = await Promise.all([
      this.quotaQuery().orderBy(desc(usageQuotas.createdAt)),
      this.database.db.execute<{
        provider_id: string;
        provider_name: string;
        provider_status: string;
        success_rate: string | null;
        spend_minor: string;
        calls: number;
      }>(sql`
        SELECT p.id AS provider_id, p.name AS provider_name, p.status AS provider_status,
               p.success_rate::text AS success_rate,
               COALESCE(SUM(p.cost_per_call_minor) FILTER (WHERE g.id IS NOT NULL), 0)::text AS spend_minor,
               count(g.id)::int AS calls
          FROM ai_providers p
          LEFT JOIN vocal_studio_generations g
            ON g.provider_id = p.id AND g.created_at >= now() - interval '30 days'
         GROUP BY p.id, p.name, p.status, p.success_rate
         ORDER BY p.name
      `),
    ]);
    const items = rows.map(({ quota, user }) => this.mapQuota(quota, user));
    const alerts = providerSpend
      .filter((row) => row.provider_status !== 'active' || (row.success_rate !== null && Number(row.success_rate) < 95))
      .map((row) => ({
        providerId: row.provider_id,
        providerName: row.provider_name,
        status: row.provider_status,
        successRate: row.success_rate === null ? null : Number(row.success_rate),
        spendMinor: row.spend_minor,
        message:
          row.provider_status !== 'active'
            ? `${row.provider_name} is ${row.provider_status.replace(/_/g, ' ')} and has no active routing.`
            : `${row.provider_name} success rate is below 95%.`,
      }));
    return { items, alerts, providerSpend };
  }

  async updateQuota(id: string, input: StudioQuotaUpdate) {
    const rows = await this.quotaQuery().where(eq(usageQuotas.id, id)).limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('QUOTA_NOT_FOUND', 'Usage quota not found', 404);
    const patch: Partial<typeof usageQuotas.$inferInsert> = { updatedAt: new Date() };
    if (input.dailyLimit !== undefined) patch.dailyLimit = BigInt(input.dailyLimit);
    if (input.monthlyLimit !== undefined) patch.monthlyLimit = BigInt(input.monthlyLimit);
    const updated = await this.database.db
      .update(usageQuotas)
      .set(patch)
      .where(eq(usageQuotas.id, id))
      .returning();
    return {
      before: {
        dailyLimit: row.quota.dailyLimit?.toString() ?? null,
        monthlyLimit: row.quota.monthlyLimit?.toString() ?? null,
      },
      quota: this.mapQuota(updated[0] ?? row.quota, row.user),
    };
  }
}
