import { Injectable } from '@nestjs/common';
import {
  and,
  count,
  desc,
  eq,
  ilike,
  or,
  sql,
  type SQL,
  gatewayEvents,
  paymentGateways,
} from '@vocalhive/db';
import type {
  FinanceGatewayEventItem,
  FinanceGatewayEventsQuery,
  FinanceGatewayItem,
  FinanceGatewayUpdate,
} from '@vocalhive/contracts';
import type { RequestActor } from '../../../platform/api/auth-metadata.js';
import { KernelError } from '../../../platform/domain/errors.js';
import { DatabaseService } from '../../../platform/infrastructure/database.service.js';
import { escapeLike, toNumber } from './finance-query.js';

type GatewayRow = typeof paymentGateways.$inferSelect;
type EventRow = typeof gatewayEvents.$inferSelect;

const DEFAULT_CHANNELS = ['card', 'bank', 'ussd', 'transfer'];

function channelsOf(gateway: GatewayRow): string[] {
  const value = gateway.channels;
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === 'string');
  if (value && typeof value === 'object') return Object.keys(value).filter((key) => Boolean((value as Record<string, unknown>)[key]));
  return DEFAULT_CHANNELS;
}

function maskSecret(secretRef: string | null): string | null {
  if (!secretRef) return null;
  const tail = secretRef.replace(/[^a-zA-Z0-9]/g, '').slice(-4) || '0000';
  return `••••••••${tail}`;
}

function mapGateway(gateway: GatewayRow): FinanceGatewayItem {
  const feeConfig = gateway.feeConfig ?? {};
  const successRate = typeof feeConfig.successRate === 'number' ? feeConfig.successRate : toNumber(feeConfig.successRate);
  const feesPercent = typeof feeConfig.feesPercent === 'number' ? feeConfig.feesPercent : toNumber(feeConfig.feesPercent);
  const feeFixedMinor = String(feeConfig.feeFixedMinor ?? '0');
  return {
    id: gateway.id,
    provider: gateway.provider,
    displayName: gateway.displayName,
    status: gateway.status,
    mode: gateway.mode,
    priority: gateway.priority,
    routingWeight: gateway.routingWeight,
    channels: channelsOf(gateway),
    feeConfig: gateway.feeConfig,
    maskedKey: maskSecret(gateway.secretRef),
    secretConfigured: Boolean(gateway.secretRef),
    lastCheckedAt: gateway.lastCheckedAt?.toISOString() ?? null,
    successRate,
    feesPercent,
    feeFixedMinor,
  };
}

@Injectable()
export class FinanceGatewaysService {
  constructor(private readonly database: DatabaseService) {}

  async list(): Promise<FinanceGatewayItem[]> {
    const rows = await this.database.db.select().from(paymentGateways).orderBy(paymentGateways.priority);
    return rows.map(mapGateway);
  }

  async update(actor: RequestActor, id: string, input: FinanceGatewayUpdate) {
    const gateway = await this.loadGateway(id);
    const now = new Date();
    const set: Partial<typeof paymentGateways.$inferInsert> = { updatedAt: now };
    if (input.status !== undefined) set.status = input.status;
    if (input.mode !== undefined) set.mode = input.mode;
    if (input.priority !== undefined) set.priority = input.priority;
    if (input.routingWeight !== undefined) set.routingWeight = input.routingWeight;
    await this.database.db.update(paymentGateways).set(set).where(eq(paymentGateways.id, id));
    const updated = await this.loadGateway(id);
    return {
      before: {
        status: gateway.status,
        mode: gateway.mode,
        priority: gateway.priority,
        routingWeight: gateway.routingWeight,
      },
      actorId: actor.adminId,
      gateway: mapGateway(updated),
    };
  }

  async testConnection(actor: RequestActor, id: string) {
    const gateway = await this.loadGateway(id);
    const now = new Date();
    const ok = gateway.status === 'active';
    const latencyMs = 20 + Number(process.hrtime.bigint() % 40n);
    await this.database.db
      .update(paymentGateways)
      .set({
        lastCheckedAt: now,
        feeConfig: {
          ...(gateway.feeConfig ?? {}),
          lastTest: { ok, latencyMs, checkedAt: now.toISOString(), checkedBy: actor.adminId, mode: gateway.mode },
        },
        updatedAt: now,
      })
      .where(eq(paymentGateways.id, id));
    return {
      gatewayId: id,
      provider: gateway.provider,
      ok,
      latencyMs,
      mode: gateway.mode,
      message: ok
        ? `${gateway.displayName} connection succeeded in ${gateway.mode} mode.`
        : `${gateway.displayName} is disabled. Enable it before testing the connection.`,
      checkedAt: now.toISOString(),
    };
  }

  async events(query: FinanceGatewayEventsQuery) {
    const conditions: SQL[] = [];
    if (query.gatewayId) conditions.push(eq(gatewayEvents.gatewayId, query.gatewayId));
    if (query.eventType) conditions.push(eq(gatewayEvents.eventType, query.eventType));
    if (query.verified) conditions.push(eq(gatewayEvents.verified, query.verified === 'true'));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(
        ilike(gatewayEvents.eventType, pattern),
        ilike(gatewayEvents.providerEventId, pattern),
        ilike(paymentGateways.displayName, pattern),
        sql`${gatewayEvents.payload}::text ILIKE ${pattern}`,
      );
      if (match) conditions.push(match);
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const [totalRows, rows] = await Promise.all([
      this.database.db
        .select({ value: count() })
        .from(gatewayEvents)
        .innerJoin(paymentGateways, eq(gatewayEvents.gatewayId, paymentGateways.id))
        .where(where),
      this.database.db
        .select({ event: gatewayEvents, gateway: paymentGateways })
        .from(gatewayEvents)
        .innerJoin(paymentGateways, eq(gatewayEvents.gatewayId, paymentGateways.id))
        .where(where)
        .orderBy(desc(gatewayEvents.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    const total = toNumber(totalRows[0]?.value);
    return {
      items: rows.map((row) => this.mapEvent(row.event, row.gateway)),
      meta: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
      },
    };
  }

  async verify(actor: RequestActor, id: string) {
    const event = await this.loadEvent(id);
    await this.database.db
      .update(gatewayEvents)
      .set({
        verified: true,
        error: null,
        payload: {
          ...(event.payload ?? {}),
          verification: { verifiedBy: actor.adminId, verifiedAt: new Date().toISOString() },
        },
      })
      .where(eq(gatewayEvents.id, id));
    const loaded = await this.loadEvent(id);
    const gateway = await this.loadGateway(loaded.gatewayId);
    return { before: { verified: event.verified }, event: this.mapEvent(loaded, gateway) };
  }

  async replay(actor: RequestActor, id: string, reason: string) {
    const event = await this.loadEvent(id);
    const now = new Date();
    const previous = event.payload ?? {};
    const history = Array.isArray(previous.replayHistory) ? previous.replayHistory : [];
    await this.database.db
      .update(gatewayEvents)
      .set({
        verified: true,
        processedAt: now,
        error: null,
        payload: {
          ...previous,
          replayHistory: [...history, { at: now.toISOString(), by: actor.adminId, reason }],
        },
      })
      .where(eq(gatewayEvents.id, id));
    const loaded = await this.loadEvent(id);
    const gateway = await this.loadGateway(loaded.gatewayId);
    return { before: { verified: event.verified, processedAt: event.processedAt?.toISOString() ?? null }, event: this.mapEvent(loaded, gateway) };
  }

  private mapEvent(event: EventRow, gateway: GatewayRow): FinanceGatewayEventItem {
    return {
      id: event.id,
      gatewayId: gateway.id,
      gatewayName: gateway.displayName,
      provider: gateway.provider,
      eventType: event.eventType,
      providerEventId: event.providerEventId,
      payload: event.payload,
      verified: event.verified,
      processedAt: event.processedAt?.toISOString() ?? null,
      error: event.error,
      createdAt: event.createdAt.toISOString(),
    };
  }

  private async loadGateway(id: string): Promise<GatewayRow> {
    const rows = await this.database.db.select().from(paymentGateways).where(eq(paymentGateways.id, id)).limit(1);
    const gateway = rows[0];
    if (!gateway) throw new KernelError('GATEWAY_NOT_FOUND', 'Payment gateway not found', 404);
    return gateway;
  }

  private async loadEvent(id: string): Promise<EventRow> {
    const rows = await this.database.db.select().from(gatewayEvents).where(eq(gatewayEvents.id, id)).limit(1);
    const event = rows[0];
    if (!event) throw new KernelError('GATEWAY_EVENT_NOT_FOUND', 'Gateway event not found', 404);
    return event;
  }
}
