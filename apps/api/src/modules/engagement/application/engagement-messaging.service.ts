import { Injectable } from '@nestjs/common';
import {
  and,
  blocks,
  comments,
  conversations,
  count,
  desc,
  eq,
  groups,
  ilike,
  inArray,
  livestreams,
  or,
  socialReports,
  sql,
  userStatusHistory,
  users,
  uuidv7,
  type SQL,
} from '@vocalhive/db';
import type {
  BlocksQuery,
  CommentsQuery,
  ConversationsQuery,
  GroupsQuery,
  SocialReportsQuery,
} from '@vocalhive/contracts';
import type { RequestActor } from '../../../platform/api/auth-metadata.js';
import { KernelError } from '../../../platform/domain/errors.js';
import { DatabaseService } from '../../../platform/infrastructure/database.service.js';
import { escapeLike, isoText, pageMeta, toNumber } from './engagement-query.js';

type UserSummary = { id: string; fullName: string; handle: string; status: string };
type ReportRow = typeof socialReports.$inferSelect;

/** Messaging and social moderation (build.md Phase 12). Only flagged or reported excerpts are shown. */
@Injectable()
export class EngagementMessagingService {
  constructor(private readonly database: DatabaseService) {}

  private async userMap(ids: string[]): Promise<Map<string, UserSummary>> {
    const unique = [...new Set(ids)];
    if (!unique.length) return new Map();
    const rows = await this.database.db
      .select({ id: users.id, fullName: users.fullName, handle: users.handle, status: users.status })
      .from(users)
      .where(inArray(users.id, unique));
    return new Map(rows.map((row) => [row.id, row]));
  }

  async overview() {
    const rows = await this.database.db.execute<{
      conversations: number;
      active_conversations: number;
      groups: number;
      flagged_comments: number;
      open_reports: number;
      blocks: number;
      messages: number;
    }>(sql`
      SELECT
        (SELECT count(*) FROM conversations)::int AS conversations,
        (SELECT count(*) FROM conversations WHERE status = 'active')::int AS active_conversations,
        (SELECT count(*) FROM groups)::int AS groups,
        (SELECT count(*) FROM comments WHERE status = 'flagged')::int AS flagged_comments,
        (SELECT count(*) FROM social_reports WHERE status IN ('open','under_review'))::int AS open_reports,
        (SELECT count(*) FROM blocks)::int AS blocks,
        (SELECT COALESCE(sum(message_count), 0)::int FROM conversations) AS messages
    `);
    const kpi = rows[0];
    return {
      kpis: {
        conversations: toNumber(kpi?.conversations),
        activeConversations: toNumber(kpi?.active_conversations),
        groups: toNumber(kpi?.groups),
        flaggedComments: toNumber(kpi?.flagged_comments),
        openReports: toNumber(kpi?.open_reports),
        blocks: toNumber(kpi?.blocks),
        messages: toNumber(kpi?.messages),
      },
    };
  }

  async listConversations(query: ConversationsQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.status) filters.push(eq(conversations.status, query.status));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      filters.push(
        sql`EXISTS (
          SELECT 1 FROM users u
          WHERE (u.id = ${conversations.userAId} OR u.id = ${conversations.userBId})
            AND (u.full_name ILIKE ${pattern} OR u.handle ILIKE ${pattern})
        )`,
      );
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(conversations).where(where),
      db
        .select()
        .from(conversations)
        .where(where)
        .orderBy(desc(conversations.lastMessageAt), desc(conversations.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    const people = await this.userMap(rows.flatMap((row) => [row.userAId, row.userBId]));
    return {
      items: rows.map((row) => ({
        id: row.id,
        userAId: row.userAId,
        userAName: people.get(row.userAId)?.fullName ?? 'Unknown user',
        userAHandle: people.get(row.userAId)?.handle ?? 'unknown',
        userBId: row.userBId,
        userBName: people.get(row.userBId)?.fullName ?? 'Unknown user',
        userBHandle: people.get(row.userBId)?.handle ?? 'unknown',
        lastMessageAt: isoText(row.lastMessageAt),
        messageCount: row.messageCount,
        flaggedCount: row.flaggedCount,
        status: row.status,
        createdAt: row.createdAt.toISOString(),
      })),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async conversationDetail(id: string) {
    const db = this.database.db;
    const rows = await db.select().from(conversations).where(eq(conversations.id, id)).limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('NOT_FOUND', 'Conversation not found', 404);
    const people = await this.userMap([row.userAId, row.userBId]);
    const participantIds = [row.userAId, row.userBId];
    const [reportRows, commentRows] = await Promise.all([
      db
        .select()
        .from(socialReports)
        .where(and(eq(socialReports.targetType, 'conversation'), eq(socialReports.targetId, id)))
        .orderBy(desc(socialReports.createdAt)),
      db
        .select()
        .from(comments)
        .where(and(inArray(comments.userId, participantIds), sql`${comments.status} IN ('flagged','hidden','removed')`))
        .orderBy(desc(comments.createdAt))
        .limit(50),
    ]);
    return {
      conversation: {
        id: row.id,
        userAId: row.userAId,
        userAName: people.get(row.userAId)?.fullName ?? 'Unknown user',
        userAHandle: people.get(row.userAId)?.handle ?? 'unknown',
        userBId: row.userBId,
        userBName: people.get(row.userBId)?.fullName ?? 'Unknown user',
        userBHandle: people.get(row.userBId)?.handle ?? 'unknown',
        lastMessageAt: isoText(row.lastMessageAt),
        messageCount: row.messageCount,
        flaggedCount: row.flaggedCount,
        status: row.status,
        createdAt: row.createdAt.toISOString(),
      },
      note: 'Only flagged comments and reported excerpts are shown. Private message bodies are not exposed.',
      excerpts: [
        ...reportRows.map((report) => ({
          id: report.id,
          source: 'social_report',
          excerpt: report.details?.trim() || report.reason,
          reason: report.reason,
          status: report.status,
          createdAt: report.createdAt.toISOString(),
        })),
        ...commentRows.map((comment) => ({
          id: comment.id,
          source: 'flagged_comment',
          excerpt: comment.body,
          reason: `Comment marked ${comment.status}`,
          status: comment.status,
          createdAt: comment.createdAt.toISOString(),
        })),
      ],
    };
  }

  async conversationAction(id: string, action: 'restrict' | 'close' | 'reopen', reason: string) {
    const db = this.database.db;
    const existingRows = await db.select().from(conversations).where(eq(conversations.id, id)).limit(1);
    const existing = existingRows[0];
    if (!existing) throw new KernelError('NOT_FOUND', 'Conversation not found', 404);
    const status = action === 'restrict' ? 'restricted' : action === 'close' ? 'closed' : 'active';
    const updated = await db.update(conversations).set({ status }).where(eq(conversations.id, id)).returning();
    const conversation = updated[0];
    if (!conversation) throw new KernelError('UNKNOWN', 'Could not update conversation', 500);
    return { before: { status: existing.status, note: reason }, conversation: { id, status: conversation.status } };
  }

  async listGroups(query: GroupsQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.status) filters.push(eq(groups.status, query.status));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(ilike(groups.name, pattern), ilike(groups.description, pattern), ilike(users.fullName, pattern), ilike(users.handle, pattern));
      if (match) filters.push(match);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(groups).innerJoin(users, eq(groups.ownerUserId, users.id)).where(where),
      db
        .select({ group: groups, ownerName: users.fullName, ownerHandle: users.handle })
        .from(groups)
        .innerJoin(users, eq(groups.ownerUserId, users.id))
        .where(where)
        .orderBy(desc(groups.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map(({ group, ownerName, ownerHandle }) => ({
        id: group.id,
        name: group.name,
        description: group.description,
        ownerUserId: group.ownerUserId,
        ownerName,
        ownerHandle,
        memberCount: group.memberCount,
        status: group.status,
        createdAt: group.createdAt.toISOString(),
      })),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async updateGroup(id: string, status: 'active' | 'suspended' | 'archived', reason: string) {
    const db = this.database.db;
    const existingRows = await db.select().from(groups).where(eq(groups.id, id)).limit(1);
    const existing = existingRows[0];
    if (!existing) throw new KernelError('NOT_FOUND', 'Group not found', 404);
    const updated = await db.update(groups).set({ status, updatedAt: new Date() }).where(eq(groups.id, id)).returning();
    const group = updated[0];
    if (!group) throw new KernelError('UNKNOWN', 'Could not update group', 500);
    return {
      before: { status: existing.status, note: reason },
      group: {
        id: group.id,
        name: group.name,
        description: group.description,
        ownerUserId: group.ownerUserId,
        memberCount: group.memberCount,
        status: group.status,
        createdAt: group.createdAt.toISOString(),
      },
    };
  }

  async listComments(query: CommentsQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.status) filters.push(eq(comments.status, query.status));
    if (query.targetType) filters.push(eq(comments.targetType, query.targetType));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(ilike(comments.body, pattern), ilike(users.fullName, pattern), ilike(users.handle, pattern), ilike(comments.targetType, pattern));
      if (match) filters.push(match);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(comments).innerJoin(users, eq(comments.userId, users.id)).where(where),
      db
        .select({ comment: comments, authorName: users.fullName, authorHandle: users.handle })
        .from(comments)
        .innerJoin(users, eq(comments.userId, users.id))
        .where(where)
        .orderBy(desc(comments.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map(({ comment, authorName, authorHandle }) => ({
        id: comment.id,
        userId: comment.userId,
        authorName,
        authorHandle,
        targetType: comment.targetType,
        targetId: comment.targetId,
        body: comment.body,
        status: comment.status,
        reportCount: comment.reportCount,
        removedAt: isoText(comment.removedAt),
        createdAt: comment.createdAt.toISOString(),
      })),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async moderateComment(actor: RequestActor, id: string, action: 'flag' | 'hide' | 'remove' | 'restore' | 'dismiss', reason: string) {
    const db = this.database.db;
    const existingRows = await db.select().from(comments).where(eq(comments.id, id)).limit(1);
    const existing = existingRows[0];
    if (!existing) throw new KernelError('NOT_FOUND', 'Comment not found', 404);
    const now = new Date();
    const status = action === 'flag' ? 'flagged' : action === 'hide' ? 'hidden' : action === 'remove' ? 'removed' : 'visible';
    const removed = action === 'hide' || action === 'remove';
    const updated = await db
      .update(comments)
      .set({
        status,
        removedBy: removed ? actor.adminId : null,
        removedAt: removed ? now : null,
      })
      .where(eq(comments.id, id))
      .returning();
    const comment = updated[0];
    if (!comment) throw new KernelError('UNKNOWN', 'Could not moderate comment', 500);
    return {
      before: { status: existing.status, note: reason, actorId: actor.adminId },
      comment: {
        id: comment.id,
        userId: comment.userId,
        targetType: comment.targetType,
        targetId: comment.targetId,
        body: comment.body,
        status: comment.status,
        reportCount: comment.reportCount,
        removedAt: isoText(comment.removedAt),
        createdAt: comment.createdAt.toISOString(),
      },
    };
  }

  private async targetExcerpts(rows: ReportRow[]): Promise<Map<string, string>> {
    const db = this.database.db;
    const idsByType = new Map<string, string[]>();
    for (const row of rows) {
      const list = idsByType.get(row.targetType) ?? [];
      list.push(row.targetId);
      idsByType.set(row.targetType, list);
    }
    const result = new Map<string, string>();
    const commentIds = idsByType.get('comment') ?? [];
    if (commentIds.length) {
      const found = await db.select({ id: comments.id, body: comments.body }).from(comments).where(inArray(comments.id, commentIds));
      for (const item of found) result.set(`comment:${item.id}`, item.body);
    }
    const streamIds = idsByType.get('livestream') ?? [];
    if (streamIds.length) {
      const found = await db.select({ id: livestreams.id, title: livestreams.title }).from(livestreams).where(inArray(livestreams.id, streamIds));
      for (const item of found) result.set(`livestream:${item.id}`, item.title);
    }
    const groupIds = idsByType.get('group') ?? [];
    if (groupIds.length) {
      const found = await db.select({ id: groups.id, name: groups.name }).from(groups).where(inArray(groups.id, groupIds));
      for (const item of found) result.set(`group:${item.id}`, item.name);
    }
    const conversationIds = idsByType.get('conversation') ?? [];
    for (const id of conversationIds) result.set(`conversation:${id}`, 'Conversation reported. Private message body hidden.');
    return result;
  }

  private async mapReports(rows: ReportRow[]) {
    const excerpts = await this.targetExcerpts(rows);
    const reporters = await this.userMap(rows.map((row) => row.reporterUserId));
    return rows.map((row) => ({
      id: row.id,
      reporterUserId: row.reporterUserId,
      reporterName: reporters.get(row.reporterUserId)?.fullName ?? 'Unknown user',
      reporterHandle: reporters.get(row.reporterUserId)?.handle ?? 'unknown',
      targetType: row.targetType,
      targetId: row.targetId,
      targetExcerpt: excerpts.get(`${row.targetType}:${row.targetId}`) ?? 'Reported content is no longer available.',
      reason: row.reason,
      details: row.details,
      status: row.status,
      actionTaken: row.actionTaken,
      resolvedAt: isoText(row.resolvedAt),
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async listReports(query: SocialReportsQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.status) filters.push(eq(socialReports.status, query.status));
    if (query.targetType) filters.push(eq(socialReports.targetType, query.targetType));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(ilike(socialReports.reason, pattern), ilike(socialReports.details, pattern), ilike(socialReports.targetType, pattern));
      if (match) filters.push(match);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(socialReports).where(where),
      db
        .select()
        .from(socialReports)
        .where(where)
        .orderBy(desc(socialReports.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return { items: await this.mapReports(rows), meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize) };
  }

  private async suspendUser(
    tx: Parameters<Parameters<typeof this.database.db.transaction>[0]>[0],
    userId: string,
    reason: string,
    actorId: string,
  ) {
    const rows = await tx.select().from(users).where(eq(users.id, userId)).limit(1);
    const user = rows[0];
    if (!user || user.status === 'suspended') return;
    const now = new Date();
    await tx
      .update(users)
      .set({ status: 'suspended', suspendedAt: now, suspensionReason: reason, updatedAt: now })
      .where(eq(users.id, user.id));
    await tx.insert(userStatusHistory).values({
      id: uuidv7(),
      userId: user.id,
      fromStatus: user.status,
      toStatus: 'suspended',
      reason: `Social report action: ${reason}`,
      actorId,
    });
  }

  async reportAction(actor: RequestActor, id: string, action: 'warn' | 'hide' | 'remove' | 'suspend' | 'dismiss', reason: string) {
    const db = this.database.db;
    const existingRows = await db.select().from(socialReports).where(eq(socialReports.id, id)).limit(1);
    const existing = existingRows[0];
    if (!existing) throw new KernelError('NOT_FOUND', 'Social report not found', 404);
    if (!['open', 'under_review'].includes(existing.status)) {
      throw new KernelError('INVALID_STATE', 'Only open or under-review reports can be actioned', 409);
    }
    const now = new Date();
    const status = action === 'dismiss' ? 'dismissed' : 'resolved';
    await db.transaction(async (tx) => {
      await tx
        .update(socialReports)
        .set({ status, actionTaken: action, resolvedBy: actor.adminId, resolvedAt: now })
        .where(eq(socialReports.id, id));
      if (existing.targetType === 'comment') {
        const commentRows = await tx.select().from(comments).where(eq(comments.id, existing.targetId)).limit(1);
        const comment = commentRows[0];
        if (comment && (action === 'hide' || action === 'remove')) {
          await tx
            .update(comments)
            .set({ status: action === 'hide' ? 'hidden' : 'removed', removedBy: actor.adminId, removedAt: now })
            .where(eq(comments.id, comment.id));
        }
        if (comment && action === 'suspend') {
          await this.suspendUser(tx, comment.userId, reason, actor.adminId);
        }
      }
      if (action === 'suspend' && existing.targetType === 'user') {
        await this.suspendUser(tx, existing.targetId, reason, actor.adminId);
      }
    });
    const updatedRows = await db.select().from(socialReports).where(eq(socialReports.id, id)).limit(1);
    const report = updatedRows[0];
    if (!report) throw new KernelError('UNKNOWN', 'Could not update social report', 500);
    const [mapped] = await this.mapReports([report]);
    return { before: { status: existing.status, actionTaken: existing.actionTaken, note: reason }, report: mapped };
  }

  async listBlocks(query: BlocksQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      filters.push(
        sql`EXISTS (
          SELECT 1 FROM users u
          WHERE (u.id = ${blocks.blockerUserId} OR u.id = ${blocks.blockedUserId})
            AND (u.full_name ILIKE ${pattern} OR u.handle ILIKE ${pattern})
        )`,
      );
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(blocks).where(where),
      db
        .select()
        .from(blocks)
        .where(where)
        .orderBy(desc(blocks.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    const people = await this.userMap(rows.flatMap((row) => [row.blockerUserId, row.blockedUserId]));
    return {
      items: rows.map((row) => ({
        id: row.id,
        blockerUserId: row.blockerUserId,
        blockerName: people.get(row.blockerUserId)?.fullName ?? 'Unknown user',
        blockerHandle: people.get(row.blockerUserId)?.handle ?? 'unknown',
        blockedUserId: row.blockedUserId,
        blockedName: people.get(row.blockedUserId)?.fullName ?? 'Unknown user',
        blockedHandle: people.get(row.blockedUserId)?.handle ?? 'unknown',
        reason: row.reason,
        createdAt: row.createdAt.toISOString(),
      })),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async removeBlock(id: string, reason: string) {
    const db = this.database.db;
    const rows = await db.select().from(blocks).where(eq(blocks.id, id)).limit(1);
    const existing = rows[0];
    if (!existing) throw new KernelError('NOT_FOUND', 'Block not found', 404);
    await db.delete(blocks).where(eq(blocks.id, id));
    return { before: { blockerUserId: existing.blockerUserId, blockedUserId: existing.blockedUserId, note: reason }, removed: true };
  }
}
