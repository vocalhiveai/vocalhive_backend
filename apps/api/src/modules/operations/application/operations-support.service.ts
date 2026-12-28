import { Injectable } from '@nestjs/common';
import {
  adminUsers,
  and,
  asc,
  cannedReplies,
  count,
  desc,
  eq,
  helpArticles,
  ilike,
  or,
  sql,
  supportTicketMessages,
  supportTickets,
  users,
  uuidv7,
  type SQL,
} from '@vocalhive/db';
import type {
  CannedRepliesQuery,
  CannedReplyCreate,
  CannedReplyUpdate,
  HelpArticleCreate,
  HelpArticlesQuery,
  HelpArticleUpdate,
  SupportTicketReply,
  SupportTicketsQuery,
  SupportTicketUpdate,
} from '@vocalhive/contracts';
import type { RequestActor } from '../../../platform/api/auth-metadata.js';
import { KernelError } from '../../../platform/domain/errors.js';
import { DatabaseService } from '../../../platform/infrastructure/database.service.js';
import { OperationsEventsService } from './operations-events.service.js';
import { escapeLike, isoText, pageMeta, toNumber } from './operations-query.js';

function mapTicket(ticket: typeof supportTickets.$inferSelect, userName: string, userEmail: string | null, userHandle: string, assigneeName: string | null) {
  const ageHours = Math.max(0, Math.floor((Date.now() - ticket.createdAt.getTime()) / 3_600_000));
  return {
    id: ticket.id,
    reference: ticket.reference,
    userId: ticket.userId,
    userName,
    userEmail,
    userHandle,
    subject: ticket.subject,
    category: ticket.category,
    priority: ticket.priority,
    status: ticket.status,
    assigneeId: ticket.assigneeId,
    assigneeName,
    linkedType: ticket.linkedType,
    linkedId: ticket.linkedId,
    firstResponseAt: isoText(ticket.firstResponseAt),
    resolvedAt: isoText(ticket.resolvedAt),
    ageHours,
    createdAt: ticket.createdAt.toISOString(),
    updatedAt: ticket.updatedAt.toISOString(),
  };
}

/** Support dashboard, canned replies, help centre articles and ticket threads (build.md Phase 13). */
@Injectable()
export class OperationsSupportService {
  constructor(
    private readonly database: DatabaseService,
    private readonly events: OperationsEventsService,
  ) {}

  async overview() {
    const rows = await this.database.db.execute<{
      open_tickets: number;
      pending_tickets: number;
      resolved_tickets: number;
      closed_tickets: number;
      total_tickets: number;
      first_response_minutes: string | null;
      resolution_minutes: string | null;
      urgent_open: number;
    }>(sql`
      SELECT
        count(*) FILTER (WHERE status = 'open')::int AS open_tickets,
        count(*) FILTER (WHERE status = 'pending')::int AS pending_tickets,
        count(*) FILTER (WHERE status = 'resolved')::int AS resolved_tickets,
        count(*) FILTER (WHERE status = 'closed')::int AS closed_tickets,
        count(*)::int AS total_tickets,
        round(avg(extract(epoch FROM (first_response_at - created_at)) / 60.0) FILTER (WHERE first_response_at IS NOT NULL))::text AS first_response_minutes,
        round(avg(extract(epoch FROM (resolved_at - created_at)) / 60.0) FILTER (WHERE resolved_at IS NOT NULL))::text AS resolution_minutes,
        count(*) FILTER (WHERE priority = 'urgent' AND status IN ('open','pending'))::int AS urgent_open
      FROM support_tickets
    `);
    const kpi = rows[0];
    const resolved = toNumber(kpi?.resolved_tickets) + toNumber(kpi?.closed_tickets);
    return {
      kpis: {
        openTickets: toNumber(kpi?.open_tickets),
        pendingTickets: toNumber(kpi?.pending_tickets),
        resolvedTickets: resolved,
        totalTickets: toNumber(kpi?.total_tickets),
        urgentOpen: toNumber(kpi?.urgent_open),
        firstResponseMinutes: toNumber(kpi?.first_response_minutes),
        resolutionMinutes: toNumber(kpi?.resolution_minutes),
        csatPercent: null,
      },
    };
  }

  async listCannedReplies(query: CannedRepliesQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.category) filters.push(eq(cannedReplies.category, query.category));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(ilike(cannedReplies.title, pattern), ilike(cannedReplies.body, pattern), ilike(cannedReplies.category, pattern));
      if (match) filters.push(match);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(cannedReplies).where(where),
      db
        .select()
        .from(cannedReplies)
        .where(where)
        .orderBy(asc(cannedReplies.title))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map((reply) => ({
        id: reply.id,
        title: reply.title,
        body: reply.body,
        category: reply.category,
        isActive: reply.isActive,
        createdBy: reply.createdBy,
        createdAt: reply.createdAt.toISOString(),
        updatedAt: reply.updatedAt.toISOString(),
      })),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async createCannedReply(actor: RequestActor, input: CannedReplyCreate) {
    const inserted = await this.database.db
      .insert(cannedReplies)
      .values({
        id: uuidv7(),
        title: input.title,
        body: input.body,
        category: input.category ?? null,
        createdBy: actor.adminId,
        isActive: true,
      })
      .returning();
    const reply = inserted[0];
    if (!reply) throw new KernelError('UNKNOWN', 'Could not create canned reply', 500);
    return { before: { note: input.reason }, reply: { id: reply.id, title: reply.title, category: reply.category, isActive: reply.isActive } };
  }

  async updateCannedReply(id: string, input: CannedReplyUpdate) {
    const db = this.database.db;
    const rows = await db.select().from(cannedReplies).where(eq(cannedReplies.id, id)).limit(1);
    const existing = rows[0];
    if (!existing) throw new KernelError('NOT_FOUND', 'Canned reply not found', 404);
    const changes: Partial<typeof cannedReplies.$inferInsert> = { updatedAt: new Date() };
    if (input.title !== undefined) changes.title = input.title;
    if (input.body !== undefined) changes.body = input.body;
    if (input.category !== undefined) changes.category = input.category;
    if (input.isActive !== undefined) changes.isActive = input.isActive;
    const updated = await db.update(cannedReplies).set(changes).where(eq(cannedReplies.id, id)).returning();
    const reply = updated[0];
    if (!reply) throw new KernelError('UNKNOWN', 'Could not update canned reply', 500);
    return {
      before: { title: existing.title, category: existing.category, isActive: existing.isActive, note: input.reason },
      reply: { id: reply.id, title: reply.title, category: reply.category, isActive: reply.isActive },
    };
  }

  async listHelpArticles(query: HelpArticlesQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.category) filters.push(eq(helpArticles.category, query.category));
    if (query.status) filters.push(eq(helpArticles.status, query.status));
    if (query.faq !== undefined) filters.push(eq(helpArticles.isFaq, query.faq));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(ilike(helpArticles.title, pattern), ilike(helpArticles.excerpt, pattern), ilike(helpArticles.body, pattern), ilike(helpArticles.slug, pattern));
      if (match) filters.push(match);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(helpArticles).where(where),
      db
        .select()
        .from(helpArticles)
        .where(where)
        .orderBy(asc(helpArticles.sortOrder), asc(helpArticles.title))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map((article) => ({
        id: article.id,
        slug: article.slug,
        title: article.title,
        category: article.category,
        excerpt: article.excerpt,
        body: article.body,
        isFaq: article.isFaq,
        status: article.status,
        sortOrder: article.sortOrder,
        createdAt: article.createdAt.toISOString(),
        updatedAt: article.updatedAt.toISOString(),
      })),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async createHelpArticle(input: HelpArticleCreate) {
    const db = this.database.db;
    const clash = await db.select({ id: helpArticles.id }).from(helpArticles).where(eq(helpArticles.slug, input.slug)).limit(1);
    if (clash[0]) throw new KernelError('CONFLICT', 'An article with this slug already exists', 409);
    const inserted = await db
      .insert(helpArticles)
      .values({
        id: uuidv7(),
        slug: input.slug,
        title: input.title,
        category: input.category,
        excerpt: input.excerpt ?? null,
        body: input.body,
        isFaq: input.isFaq,
        status: input.status,
        sortOrder: input.sortOrder,
      })
      .returning();
    const article = inserted[0];
    if (!article) throw new KernelError('UNKNOWN', 'Could not create help article', 500);
    return { before: { note: input.reason }, article: { id: article.id, slug: article.slug, title: article.title, status: article.status } };
  }

  async updateHelpArticle(id: string, input: HelpArticleUpdate) {
    const db = this.database.db;
    const rows = await db.select().from(helpArticles).where(eq(helpArticles.id, id)).limit(1);
    const existing = rows[0];
    if (!existing) throw new KernelError('NOT_FOUND', 'Help article not found', 404);
    const changes: Partial<typeof helpArticles.$inferInsert> = { updatedAt: new Date() };
    if (input.title !== undefined) changes.title = input.title;
    if (input.category !== undefined) changes.category = input.category;
    if (input.excerpt !== undefined) changes.excerpt = input.excerpt;
    if (input.body !== undefined) changes.body = input.body;
    if (input.isFaq !== undefined) changes.isFaq = input.isFaq;
    if (input.status !== undefined) changes.status = input.status;
    if (input.sortOrder !== undefined) changes.sortOrder = input.sortOrder;
    const updated = await db.update(helpArticles).set(changes).where(eq(helpArticles.id, id)).returning();
    const article = updated[0];
    if (!article) throw new KernelError('UNKNOWN', 'Could not update help article', 500);
    return {
      before: { title: existing.title, status: existing.status, note: input.reason },
      article: { id: article.id, slug: article.slug, title: article.title, status: article.status, isFaq: article.isFaq },
    };
  }

  async listTickets(query: SupportTicketsQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.status) filters.push(eq(supportTickets.status, query.status));
    if (query.priority) filters.push(eq(supportTickets.priority, query.priority));
    if (query.category) filters.push(eq(supportTickets.category, query.category));
    if (query.assigneeId) filters.push(eq(supportTickets.assigneeId, query.assigneeId));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(
        ilike(supportTickets.reference, pattern),
        ilike(supportTickets.subject, pattern),
        ilike(supportTickets.category, pattern),
        ilike(users.fullName, pattern),
        ilike(users.email, pattern),
        ilike(users.handle, pattern),
      );
      if (match) filters.push(match);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db
        .select({ value: count() })
        .from(supportTickets)
        .innerJoin(users, eq(supportTickets.userId, users.id))
        .where(where),
      db
        .select({
          ticket: supportTickets,
          userName: users.fullName,
          userEmail: users.email,
          userHandle: users.handle,
          assigneeName: adminUsers.fullName,
        })
        .from(supportTickets)
        .innerJoin(users, eq(supportTickets.userId, users.id))
        .leftJoin(adminUsers, eq(supportTickets.assigneeId, adminUsers.id))
        .where(where)
        .orderBy(desc(supportTickets.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map((row) => mapTicket(row.ticket, row.userName, row.userEmail, row.userHandle, row.assigneeName)),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  private async loadTicket(id: string) {
    const rows = await this.database.db
      .select({
        ticket: supportTickets,
        userName: users.fullName,
        userEmail: users.email,
        userHandle: users.handle,
        assigneeName: adminUsers.fullName,
      })
      .from(supportTickets)
      .innerJoin(users, eq(supportTickets.userId, users.id))
      .leftJoin(adminUsers, eq(supportTickets.assigneeId, adminUsers.id))
      .where(eq(supportTickets.id, id))
      .limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('NOT_FOUND', 'Support ticket not found', 404);
    return row;
  }

  private async linkedRecord(type: string | null, id: string | null): Promise<Record<string, unknown> | null> {
    if (!type || !id) return null;
    if (type === 'booking') {
      const rows = await this.database.db.execute<{ reference: string; status: string; amount_minor: string; currency: string; event_date: string | null }>(sql`
        SELECT reference, status, amount_minor::text AS amount_minor, currency, event_date::text AS event_date FROM bookings WHERE id = ${id} LIMIT 1
      `);
      const row = rows[0];
      return row
        ? { type, id, label: row.reference, status: row.status, amountMinor: row.amount_minor, currency: row.currency, meta: { eventDate: row.event_date } }
        : null;
    }
    if (type === 'wallet') {
      const rows = await this.database.db.execute<{ wallet_code: string; kind: string; currency: string; balance_minor: string; status: string }>(sql`
        SELECT wallet_code, kind, currency, balance_minor::text AS balance_minor, status FROM wallets WHERE id::text = ${id} OR wallet_code = ${id} LIMIT 1
      `);
      const row = rows[0];
      return row
        ? { type, id, label: row.wallet_code, status: row.status, amountMinor: row.balance_minor, currency: row.currency, meta: { kind: row.kind } }
        : null;
    }
    if (type === 'withdrawal') {
      const rows = await this.database.db.execute<{ reference: string; status: string; amount_minor: string; currency: string }>(sql`
        SELECT reference, status, amount_minor::text AS amount_minor, currency FROM withdrawals WHERE id::text = ${id} OR reference = ${id} LIMIT 1
      `);
      const row = rows[0];
      return row ? { type, id, label: row.reference, status: row.status, amountMinor: row.amount_minor, currency: row.currency } : null;
    }
    if (type === 'bill_payment') {
      const rows = await this.database.db.execute<{ reference: string; status: string; amount_minor: string; currency: string }>(sql`
        SELECT reference, status, amount_minor::text AS amount_minor, currency FROM bill_payments WHERE id::text = ${id} OR reference = ${id} LIMIT 1
      `);
      const row = rows[0];
      return row ? { type, id, label: row.reference, status: row.status, amountMinor: row.amount_minor, currency: row.currency } : null;
    }
    return null;
  }

  async ticketDetail(id: string) {
    const loaded = await this.loadTicket(id);
    const ticket = loaded.ticket;
    const db = this.database.db;
    const messages = await db
      .select({
        id: supportTicketMessages.id,
        authorType: supportTicketMessages.authorType,
        authorId: supportTicketMessages.authorId,
        body: supportTicketMessages.body,
        attachments: supportTicketMessages.attachments,
        isInternalNote: supportTicketMessages.isInternalNote,
        createdAt: supportTicketMessages.createdAt,
      })
      .from(supportTicketMessages)
      .where(eq(supportTicketMessages.ticketId, id))
      .orderBy(asc(supportTicketMessages.createdAt));
    const assignees = await db
      .select({ id: adminUsers.id, fullName: adminUsers.fullName, email: adminUsers.email })
      .from(adminUsers)
      .orderBy(asc(adminUsers.fullName))
      .limit(100);
    return {
      ticket: mapTicket(ticket, loaded.userName, loaded.userEmail, loaded.userHandle, loaded.assigneeName),
      messages: messages.map((message) => ({
        id: message.id,
        authorType: message.authorType,
        authorId: message.authorId,
        body: message.body,
        attachments: Array.isArray(message.attachments) ? message.attachments : [],
        isInternalNote: message.isInternalNote,
        createdAt: message.createdAt.toISOString(),
      })),
      linked: await this.linkedRecord(ticket.linkedType, ticket.linkedId),
      assignees,
    };
  }

  async replyTicket(actor: RequestActor, id: string, input: SupportTicketReply) {
    const loaded = await this.loadTicket(id);
    const existing = loaded.ticket;
    const isInternal = input.isInternalNote;
    const nextStatus = isInternal ? existing.status : (input.status ?? (existing.status === 'resolved' || existing.status === 'closed' ? existing.status : 'pending'));
    const now = new Date();
    let outboxId = '';
    await this.database.db.transaction(async (tx) => {
      await tx.insert(supportTicketMessages).values({
        id: uuidv7(),
        ticketId: id,
        authorType: 'admin',
        authorId: actor.adminId,
        body: input.body,
        isInternalNote: isInternal,
      });
      const changes: Partial<typeof supportTickets.$inferInsert> = { status: nextStatus, updatedAt: now };
      if (!isInternal && !existing.firstResponseAt) changes.firstResponseAt = now;
      if (nextStatus === 'resolved' || nextStatus === 'closed') changes.resolvedAt = existing.resolvedAt ?? now;
      else changes.resolvedAt = null;
      await tx.update(supportTickets).set(changes).where(eq(supportTickets.id, id));
      if (!isInternal) {
        outboxId = await this.events.queueNotification(tx, {
          eventType: 'operations.support.reply',
          aggregateType: 'support_ticket',
          aggregateId: id,
          userId: existing.userId,
          title: `Support replied to ${existing.reference}`,
          body: input.body.slice(0, 180),
          deepLink: `/operations/support/tickets/${id}`,
          templateKey: 'support_reply',
        });
      }
    });
    if (outboxId) await this.events.wake(outboxId);
    await this.events.publishSupport('ticket.updated', { ticketId: id, status: nextStatus });
    const detail = await this.ticketDetail(id);
    return {
      before: { status: existing.status, priority: existing.priority, assigneeId: existing.assigneeId, note: input.body },
      ticket: detail.ticket,
      messages: detail.messages,
    };
  }

  async updateTicket(actor: RequestActor, id: string, input: SupportTicketUpdate) {
    const loaded = await this.loadTicket(id);
    const existing = loaded.ticket;
    const changes: Partial<typeof supportTickets.$inferInsert> = { updatedAt: new Date() };
    if (input.status !== undefined) {
      changes.status = input.status;
      changes.resolvedAt = input.status === 'resolved' || input.status === 'closed' ? (existing.resolvedAt ?? new Date()) : null;
    }
    if (input.priority !== undefined) changes.priority = input.priority;
    if (input.assigneeId !== undefined) changes.assigneeId = input.assigneeId;
    const updatedRows = await this.database.db.update(supportTickets).set(changes).where(eq(supportTickets.id, id)).returning();
    if (!updatedRows[0]) throw new KernelError('UNKNOWN', 'Could not update ticket', 500);
    const detail = await this.ticketDetail(id);
    await this.events.publishSupport('ticket.updated', { ticketId: id, status: detail.ticket.status, priority: detail.ticket.priority });
    return {
      before: { status: existing.status, priority: existing.priority, assigneeId: existing.assigneeId, note: input.reason },
      ticket: detail.ticket,
      updatedBy: actor.adminId,
    };
  }
}
