import { Injectable } from '@nestjs/common';
import {
  and,
  asc,
  count,
  desc,
  eq,
  ilike,
  notificationCampaigns,
  notificationDeliveries,
  notificationTemplates,
  notifications,
  or,
  sql,
  users,
  uuidv7,
  type SQL,
} from '@vocalhive/db';
import type {
  NotificationCampaignCreate,
  NotificationCampaignsQuery,
  NotificationDeliveriesQuery,
  NotificationTemplateCreate,
  NotificationTemplateUpdate,
  NotificationTemplatesQuery,
} from '@vocalhive/contracts';
import type { RequestActor } from '../../../platform/api/auth-metadata.js';
import { KernelError } from '../../../platform/domain/errors.js';
import { DatabaseService } from '../../../platform/infrastructure/database.service.js';
import { MailService } from '../../../platform/infrastructure/mail.service.js';
import { OperationsEventsService } from './operations-events.service.js';
import { brandedEmailHtml } from './operations-mail.js';
import { escapeLike, isoText, pageMeta, toNumber } from './operations-query.js';

type CampaignRow = typeof notificationCampaigns.$inferSelect;
type TemplateRow = typeof notificationTemplates.$inferSelect;

function parseChannels(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function mapCampaign(campaign: CampaignRow) {
  const audience = campaign.audience && typeof campaign.audience === 'object' ? (campaign.audience as Record<string, unknown>) : {};
  return {
    id: campaign.id,
    title: campaign.title,
    body: campaign.body,
    channels: parseChannels(campaign.channels),
    audience: { segment: String(audience.segment ?? 'all'), templateKey: audience.templateKey ? String(audience.templateKey) : null },
    deepLink: campaign.deepLink,
    status: campaign.status,
    scheduledAt: isoText(campaign.scheduledAt),
    sentAt: isoText(campaign.sentAt),
    createdBy: campaign.createdBy,
    stats: campaign.stats ?? {},
    createdAt: campaign.createdAt.toISOString(),
    updatedAt: campaign.updatedAt.toISOString(),
  };
}

function mapTemplate(template: TemplateRow) {
  return {
    id: template.id,
    key: template.key,
    name: template.name,
    channel: template.channel,
    subject: template.subject,
    body: template.body,
    variables: Array.isArray(template.variables) ? template.variables : [],
    status: template.status,
    createdAt: template.createdAt.toISOString(),
    updatedAt: template.updatedAt.toISOString(),
  };
}

/** Notification overview, compose, campaigns, templates, delivery logs and test sends (build.md Phase 13). */
@Injectable()
export class OperationsNotificationsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly mail: MailService,
    private readonly events: OperationsEventsService,
  ) {}

  async overview() {
    const rows = await this.database.db.execute<{
      sent_7d: number;
      failed_7d: number;
      pending: number;
      notifications_7d: number;
      read_7d: number;
      campaigns: number;
      templates: number;
    }>(sql`
      SELECT
        (SELECT count(*) FROM notification_deliveries WHERE status = 'sent' AND created_at >= now() - interval '7 days')::int AS sent_7d,
        (SELECT count(*) FROM notification_deliveries WHERE status = 'failed' AND created_at >= now() - interval '7 days')::int AS failed_7d,
        (SELECT count(*) FROM notification_deliveries WHERE status = 'pending')::int AS pending,
        (SELECT count(*) FROM notifications WHERE created_at >= now() - interval '7 days')::int AS notifications_7d,
        (SELECT count(*) FROM notifications WHERE is_read = true AND created_at >= now() - interval '7 days')::int AS read_7d,
        (SELECT count(*) FROM notification_campaigns)::int AS campaigns,
        (SELECT count(*) FROM notification_templates)::int AS templates
    `);
    const kpi = rows[0];
    const sent7d = toNumber(kpi?.sent_7d);
    const notifications7d = toNumber(kpi?.notifications_7d);
    const read7d = toNumber(kpi?.read_7d);
    return {
      kpis: {
        sent7d,
        delivered7d: sent7d,
        failed7d: toNumber(kpi?.failed_7d),
        pending: toNumber(kpi?.pending),
        openRate: notifications7d > 0 ? Number(((read7d / notifications7d) * 100).toFixed(2)) : 0,
        campaigns: toNumber(kpi?.campaigns),
        templates: toNumber(kpi?.templates),
      },
    };
  }

  async listCampaigns(query: NotificationCampaignsQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.status) filters.push(eq(notificationCampaigns.status, query.status));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(ilike(notificationCampaigns.title, pattern), ilike(notificationCampaigns.body, pattern));
      if (match) filters.push(match);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(notificationCampaigns).where(where),
      db
        .select()
        .from(notificationCampaigns)
        .where(where)
        .orderBy(desc(notificationCampaigns.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return { items: rows.map(mapCampaign), meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize) };
  }

  private async audienceUsers(segment: string): Promise<Array<{ id: string; email: string | null; fullName: string }>> {
    const segmentFilter =
      segment === 'active'
        ? sql`u.status = 'active' AND u.deleted_at IS NULL`
        : segment === 'new_users'
          ? sql`u.created_at >= now() - interval '30 days' AND u.deleted_at IS NULL`
          : segment === 'creators'
            ? sql`EXISTS (SELECT 1 FROM creators c WHERE c.user_id = u.id AND c.deleted_at IS NULL)`
            : segment === 'subscribers'
              ? sql`EXISTS (SELECT 1 FROM subscriptions s WHERE s.user_id = u.id AND s.status IN ('active','trialing'))`
              : sql`u.deleted_at IS NULL`;
    return this.database.db.execute<{ id: string; email: string | null; full_name: string }>(sql`
      SELECT u.id, u.email, u.full_name FROM users u WHERE ${segmentFilter} ORDER BY u.created_at ASC LIMIT 500
    `).then((rows) => rows.map((row) => ({ id: row.id, email: row.email, fullName: row.full_name })));
  }

  async createCampaign(actor: RequestActor, input: NotificationCampaignCreate) {
    const db = this.database.db;
    if (input.mode === 'schedule' && input.scheduledAt && input.scheduledAt.getTime() <= Date.now()) {
      throw new KernelError('VALIDATION_ERROR', 'Schedule time must be in the future', 400);
    }
    const inserted = await db
      .insert(notificationCampaigns)
      .values({
        id: uuidv7(),
        title: input.title,
        body: input.body,
        channels: input.channels as unknown as Record<string, unknown>,
        audience: { segment: input.audience.segment, ...(input.templateKey ? { templateKey: input.templateKey } : {}) },
        deepLink: input.deepLink ?? null,
        status: input.mode === 'schedule' ? 'scheduled' : 'draft',
        scheduledAt: input.mode === 'schedule' ? (input.scheduledAt ?? null) : null,
        createdBy: actor.adminId,
      })
      .returning();
    let campaign = inserted[0];
    if (!campaign) throw new KernelError('UNKNOWN', 'Could not create campaign', 500);
    if (input.mode === 'now') {
      campaign = await this.sendCampaign(actor, campaign, input.reason);
    }
    return { before: { note: input.reason }, campaign: mapCampaign(campaign) };
  }

  async campaignAction(actor: RequestActor, id: string, action: 'send' | 'cancel', reason: string) {
    const rows = await this.database.db.select().from(notificationCampaigns).where(eq(notificationCampaigns.id, id)).limit(1);
    const existing = rows[0];
    if (!existing) throw new KernelError('NOT_FOUND', 'Campaign not found', 404);
    if (action === 'cancel') {
      if (!['draft', 'scheduled'].includes(existing.status)) {
        throw new KernelError('CONFLICT', `Campaign is already ${existing.status}`, 409);
      }
      const updated = await this.database.db
        .update(notificationCampaigns)
        .set({ status: 'cancelled', updatedAt: new Date() })
        .where(eq(notificationCampaigns.id, id))
        .returning();
      const campaign = updated[0];
      if (!campaign) throw new KernelError('UNKNOWN', 'Could not cancel campaign', 500);
      return { before: { status: existing.status, note: reason }, campaign: mapCampaign(campaign) };
    }
    if (!['draft', 'scheduled'].includes(existing.status)) {
      throw new KernelError('CONFLICT', `Campaign is already ${existing.status}`, 409);
    }
    const campaign = await this.sendCampaign(actor, existing, reason);
    return { before: { status: existing.status, note: reason }, campaign: mapCampaign(campaign) };
  }

  private async sendCampaign(actor: RequestActor, existing: CampaignRow, reason: string): Promise<CampaignRow> {
    const id = existing.id;
    const channels = parseChannels(existing.channels);
    if (channels.length === 0) throw new KernelError('VALIDATION_ERROR', 'Choose at least one channel', 400);
    const audience = existing.audience && typeof existing.audience === 'object' ? (existing.audience as Record<string, unknown>) : {};
    const segment = String(audience.segment ?? 'all');
    const userRows = await this.audienceUsers(segment);
    if (userRows.length === 0) throw new KernelError('CONFLICT', 'The selected audience has no users', 409);
    const outboxIds: string[] = [];
    let deliveryCount = 0;
    const updated = await this.database.db.transaction(async (tx) => {
      const now = new Date();
      const notificationRows: Array<{ id: string; userId: string; channel: string; email: string | null }> = [];
      for (const user of userRows) {
        for (const channel of channels) {
          notificationRows.push({ id: uuidv7(), userId: user.id, channel, email: user.email });
        }
      }
      await tx.insert(notifications).values(
        notificationRows.map((row) => ({
          id: row.id,
          userId: row.userId,
          templateKey: audience.templateKey ? String(audience.templateKey) : null,
          channel: row.channel,
          title: existing.title,
          body: existing.body,
          deepLink: existing.deepLink,
        })),
      );
      for (const row of notificationRows) {
        const needsEmail = row.channel === 'email' && !row.email;
        const deliveryId = uuidv7();
        await tx.insert(notificationDeliveries).values({
          id: deliveryId,
          notificationId: row.id,
          campaignId: id,
          userId: row.userId,
          channel: row.channel,
          status: needsEmail ? 'failed' : 'pending',
          failureReason: needsEmail ? 'User has no email address' : null,
        });
        if (!needsEmail) {
          const outboxId = await this.events.queueDelivery(tx, {
            eventType: 'operations.notification.send',
            aggregateId: deliveryId,
            queue: 'notifications.send',
            jobName: 'send',
            data: { deliveryId },
          });
          outboxIds.push(outboxId);
        }
        deliveryCount += 1;
      }
      const rows = await tx
        .update(notificationCampaigns)
        .set({
          status: 'sent',
          sentAt: now,
          stats: { recipients: userRows.length, deliveries: deliveryCount, channels, segment, actorId: actor.adminId, reason },
          updatedAt: now,
        })
        .where(eq(notificationCampaigns.id, id))
        .returning();
      return rows[0];
    });
    for (const outboxId of outboxIds) await this.events.wake(outboxId);
    if (!updated) throw new KernelError('UNKNOWN', 'Could not send campaign', 500);
    return updated;
  }

  async testSend(actor: RequestActor, input: { email: string; title: string; body: string; templateKey?: string; reason: string }) {
    const db = this.database.db;
    const userRows = await db.execute<{ id: string }>(sql`
      SELECT id FROM users WHERE lower(email) = lower(${input.email}) AND deleted_at IS NULL LIMIT 1
    `);
    let userId = userRows[0]?.id;
    if (!userId) {
      const fallback = await db.select({ id: users.id }).from(users).where(sql`${users.deletedAt} IS NULL`).orderBy(asc(users.createdAt)).limit(1);
      userId = fallback[0]?.id;
    }
    if (!userId) throw new KernelError('NOT_FOUND', 'No user exists to attach the test delivery to', 404);
    const notificationId = uuidv7();
    const deliveryId = uuidv7();
    await db.insert(notifications).values({
      id: notificationId,
      userId,
      templateKey: input.templateKey ?? null,
      channel: 'email',
      title: input.title,
      body: input.body,
    });
    const template = brandedEmailHtml({ title: input.title, body: input.body });
    try {
      const result = await this.mail.send({
        to: input.email,
        subject: input.title,
        html: template.html,
        text: input.body,
        attachments: template.attachments,
      });
      await db.insert(notificationDeliveries).values({
        id: deliveryId,
        notificationId,
        userId,
        channel: 'email',
        status: 'sent',
        providerRef: result.messageId,
        attempts: 1,
        sentAt: new Date(),
      });
      return { deliveryId, messageId: result.messageId, to: input.email, sentBy: actor.adminId };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await db.insert(notificationDeliveries).values({
        id: deliveryId,
        notificationId,
        userId,
        channel: 'email',
        status: 'failed',
        failureReason: message.slice(0, 500),
        attempts: 1,
      });
      throw new KernelError('MAIL_FAILED', 'Test notification could not be sent. Check the mail server.', 502);
    }
  }

  async listTemplates(query: NotificationTemplatesQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.channel) filters.push(eq(notificationTemplates.channel, query.channel));
    if (query.status) filters.push(eq(notificationTemplates.status, query.status));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(ilike(notificationTemplates.name, pattern), ilike(notificationTemplates.key, pattern), ilike(notificationTemplates.subject, pattern));
      if (match) filters.push(match);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(notificationTemplates).where(where),
      db
        .select()
        .from(notificationTemplates)
        .where(where)
        .orderBy(asc(notificationTemplates.name))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return { items: rows.map(mapTemplate), meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize) };
  }

  async createTemplate(input: NotificationTemplateCreate) {
    const db = this.database.db;
    const clash = await db.select({ id: notificationTemplates.id }).from(notificationTemplates).where(eq(notificationTemplates.key, input.key)).limit(1);
    if (clash[0]) throw new KernelError('CONFLICT', 'A template with this key already exists', 409);
    const inserted = await db
      .insert(notificationTemplates)
      .values({
        id: uuidv7(),
        key: input.key,
        name: input.name,
        channel: input.channel,
        subject: input.subject ?? null,
        body: input.body,
        variables: input.variables as unknown as Record<string, unknown>,
        status: input.status,
      })
      .returning();
    const template = inserted[0];
    if (!template) throw new KernelError('UNKNOWN', 'Could not create template', 500);
    return { before: { note: input.reason }, template: mapTemplate(template) };
  }

  async updateTemplate(id: string, input: NotificationTemplateUpdate) {
    const db = this.database.db;
    const rows = await db.select().from(notificationTemplates).where(eq(notificationTemplates.id, id)).limit(1);
    const existing = rows[0];
    if (!existing) throw new KernelError('NOT_FOUND', 'Notification template not found', 404);
    const changes: Partial<typeof notificationTemplates.$inferInsert> = { updatedAt: new Date() };
    if (input.name !== undefined) changes.name = input.name;
    if (input.channel !== undefined) changes.channel = input.channel;
    if (input.subject !== undefined) changes.subject = input.subject;
    if (input.body !== undefined) changes.body = input.body;
    if (input.variables !== undefined) changes.variables = input.variables as unknown as Record<string, unknown>;
    if (input.status !== undefined) changes.status = input.status;
    const updated = await db.update(notificationTemplates).set(changes).where(eq(notificationTemplates.id, id)).returning();
    const template = updated[0];
    if (!template) throw new KernelError('UNKNOWN', 'Could not update template', 500);
    return { before: { name: existing.name, status: existing.status, note: input.reason }, template: mapTemplate(template) };
  }

  async listDeliveries(query: NotificationDeliveriesQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.status) filters.push(eq(notificationDeliveries.status, query.status));
    if (query.channel) filters.push(eq(notificationDeliveries.channel, query.channel));
    if (query.campaignId) filters.push(eq(notificationDeliveries.campaignId, query.campaignId));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(
        ilike(users.fullName, pattern),
        ilike(users.email, pattern),
        ilike(notificationDeliveries.failureReason, pattern),
        ilike(notificationCampaigns.title, pattern),
        sql`${notificationDeliveries.id}::text ILIKE ${pattern}`,
      );
      if (match) filters.push(match);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db
        .select({ value: count() })
        .from(notificationDeliveries)
        .innerJoin(users, eq(notificationDeliveries.userId, users.id))
        .leftJoin(notificationCampaigns, eq(notificationDeliveries.campaignId, notificationCampaigns.id))
        .where(where),
      db
        .select({
          delivery: notificationDeliveries,
          userName: users.fullName,
          userEmail: users.email,
          campaignTitle: notificationCampaigns.title,
        })
        .from(notificationDeliveries)
        .innerJoin(users, eq(notificationDeliveries.userId, users.id))
        .leftJoin(notificationCampaigns, eq(notificationDeliveries.campaignId, notificationCampaigns.id))
        .where(where)
        .orderBy(desc(notificationDeliveries.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map((row) => ({
        id: row.delivery.id,
        notificationId: row.delivery.notificationId,
        campaignId: row.delivery.campaignId,
        campaignTitle: row.campaignTitle,
        userId: row.delivery.userId,
        userName: row.userName,
        userEmail: row.userEmail,
        channel: row.delivery.channel,
        status: row.delivery.status,
        providerRef: row.delivery.providerRef,
        failureReason: row.delivery.failureReason,
        attempts: row.delivery.attempts,
        sentAt: isoText(row.delivery.sentAt),
        createdAt: row.delivery.createdAt.toISOString(),
      })),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async retryDelivery(id: string) {
    const db = this.database.db;
    const rows = await db.select().from(notificationDeliveries).where(eq(notificationDeliveries.id, id)).limit(1);
    const existing = rows[0];
    if (!existing) throw new KernelError('NOT_FOUND', 'Delivery not found', 404);
    if (existing.status !== 'failed') {
      throw new KernelError('CONFLICT', 'Only failed deliveries can be retried', 409);
    }
    let outboxId = '';
    const updated = await db.transaction(async (tx) => {
      const next = await tx
        .update(notificationDeliveries)
        .set({ status: 'pending', failureReason: null, updatedAt: new Date() })
        .where(eq(notificationDeliveries.id, id))
        .returning();
      outboxId = await this.events.queueDelivery(tx, {
        eventType: 'operations.notification.retry',
        aggregateId: id,
        queue: 'notifications.retry',
        jobName: 'retry',
        data: { deliveryId: id },
      });
      return next[0];
    });
    await this.events.wake(outboxId);
    if (!updated) throw new KernelError('UNKNOWN', 'Could not retry delivery', 500);
    return {
      before: { status: existing.status, failureReason: existing.failureReason },
      delivery: { id: updated.id, status: updated.status, attempts: updated.attempts, channel: updated.channel },
    };
  }
}
