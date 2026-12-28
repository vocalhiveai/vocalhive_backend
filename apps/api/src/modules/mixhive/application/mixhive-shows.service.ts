import { Injectable } from '@nestjs/common';
import {
  and,
  bookings,
  count,
  desc,
  djProfiles,
  djShows,
  eq,
  ilike,
  inArray,
  or,
  physicalEvents,
  songRequests,
  sql,
  stageSessions,
  users,
  venueReceivers,
  type SQL,
} from '@vocalhive/db';
import type {
  MixhivePhysicalEventsQuery,
  MixhiveReceiversQuery,
  MixhiveShowsQuery,
  MixhiveSongRequestsQuery,
  MixhiveStageSessionsQuery,
} from '@vocalhive/contracts';
import type { RequestActor } from '../../../platform/api/auth-metadata.js';
import { KernelError } from '../../../platform/domain/errors.js';
import { DatabaseService } from '../../../platform/infrastructure/database.service.js';
import { MixhiveEventsService } from './mixhive-events.service.js';
import { dateText, escapeLike, isoText, pageMeta, toNumber } from './mixhive-query.js';

type ShowRow = typeof djShows.$inferSelect;

/** Mixhive live DJ shows, song requests, stage sessions, venue receivers and physical events. */
@Injectable()
export class MixhiveShowsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly events: MixhiveEventsService,
  ) {}

  private mapShow(show: ShowRow, profile: typeof djProfiles.$inferSelect) {
    return {
      id: show.id,
      djId: show.djId,
      djName: profile.stageName,
      title: show.title,
      description: show.description,
      status: show.status,
      scheduledAt: isoText(show.scheduledAt),
      startedAt: isoText(show.startedAt),
      endedAt: isoText(show.endedAt),
      viewerCount: show.viewerCount,
      peakViewers: show.peakViewers,
      createdAt: show.createdAt.toISOString(),
    };
  }

  private async getShow(id: string) {
    const rows = await this.database.db
      .select({ show: djShows, profile: djProfiles })
      .from(djShows)
      .innerJoin(djProfiles, eq(djShows.djId, djProfiles.id))
      .where(eq(djShows.id, id))
      .limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('NOT_FOUND', 'DJ show not found', 404);
    return row;
  }

  async listShows(query: MixhiveShowsQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.status) filters.push(eq(djShows.status, query.status));
    if (query.view === 'live') filters.push(eq(djShows.status, 'live'));
    if (query.view === 'scheduled') filters.push(eq(djShows.status, 'scheduled'));
    if (query.view === 'history') filters.push(inArray(djShows.status, ['ended', 'cancelled']));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const search = or(ilike(djShows.title, pattern), ilike(djProfiles.stageName, pattern));
      if (search) filters.push(search);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(djShows).innerJoin(djProfiles, eq(djShows.djId, djProfiles.id)).where(where),
      db
        .select({ show: djShows, profile: djProfiles })
        .from(djShows)
        .innerJoin(djProfiles, eq(djShows.djId, djProfiles.id))
        .where(where)
        .orderBy(desc(djShows.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map((row) => this.mapShow(row.show, row.profile)),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async endShow(actor: RequestActor, id: string, reason: string) {
    const db = this.database.db;
    const { show, profile } = await this.getShow(id);
    if (show.status !== 'live') throw new KernelError('INVALID_STATE', 'Only a live show can be ended', 409);
    const now = new Date();
    const peak = Math.max(show.peakViewers, show.viewerCount);
    let outboxId = '';
    await db.transaction(async (tx) => {
      await tx
        .update(djShows)
        .set({ status: 'ended', endedAt: now, viewerCount: 0, peakViewers: peak, updatedAt: now })
        .where(eq(djShows.id, id));
      outboxId = await this.events.queueNotification(tx, {
        eventType: 'mixhive.show.ended',
        aggregateType: 'dj_show',
        aggregateId: id,
        userId: profile.userId,
        title: 'Live show ended',
        body: `Your live show "${show.title}" was ended by an admin: ${reason}`,
      });
    });
    await this.events.wake(outboxId);
    return {
      before: { status: show.status, note: reason, actorId: actor.adminId },
      show: this.mapShow({ ...show, status: 'ended', endedAt: now, viewerCount: 0, peakViewers: peak, updatedAt: now }, profile),
    };
  }

  async showReports() {
    const db = this.database.db;
    const [totalsRows, showRows, requestRows] = await Promise.all([
      db
        .select({
          totalShows: count(),
          liveShows: sql<number>`count(*) filter (where ${djShows.status} = 'live')::int`,
          endedShows: sql<number>`count(*) filter (where ${djShows.status} = 'ended')::int`,
          peakViewers: sql<number>`coalesce(max(${djShows.peakViewers}), 0)::int`,
          totalViewers: sql<number>`coalesce(sum(${djShows.peakViewers}), 0)::int`,
        })
        .from(djShows),
      db
        .select({ show: djShows, profile: djProfiles })
        .from(djShows)
        .innerJoin(djProfiles, eq(djShows.djId, djProfiles.id))
        .orderBy(desc(djShows.peakViewers))
        .limit(10),
      db
        .select({
          totalRequests: count(),
          pending: sql<number>`count(*) filter (where ${songRequests.status} = 'pending')::int`,
          played: sql<number>`count(*) filter (where ${songRequests.status} = 'played')::int`,
        })
        .from(songRequests),
    ]);
    const totals = totalsRows[0];
    const requests = requestRows[0];
    return {
      kpis: {
        totalShows: toNumber(totals?.totalShows),
        liveShows: toNumber(totals?.liveShows),
        endedShows: toNumber(totals?.endedShows),
        peakViewers: toNumber(totals?.peakViewers),
        totalViewers: toNumber(totals?.totalViewers),
        totalRequests: toNumber(requests?.totalRequests),
        pendingRequests: toNumber(requests?.pending),
        playedRequests: toNumber(requests?.played),
      },
      topShows: showRows.map((row) => this.mapShow(row.show, row.profile)),
    };
  }

  async listSongRequests(query: MixhiveSongRequestsQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.status) filters.push(eq(songRequests.status, query.status));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const search = or(
        ilike(songRequests.songTitle, pattern),
        ilike(songRequests.dedication, pattern),
        ilike(users.fullName, pattern),
        ilike(djShows.title, pattern),
      );
      if (search) filters.push(search);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db
        .select({ value: count() })
        .from(songRequests)
        .innerJoin(djShows, eq(songRequests.showId, djShows.id))
        .innerJoin(users, eq(songRequests.userId, users.id))
        .where(where),
      db
        .select({ request: songRequests, showTitle: djShows.title, user: users })
        .from(songRequests)
        .innerJoin(djShows, eq(songRequests.showId, djShows.id))
        .innerJoin(users, eq(songRequests.userId, users.id))
        .where(where)
        .orderBy(desc(songRequests.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map(({ request, showTitle, user }) => ({
        id: request.id,
        showId: request.showId,
        showTitle,
        userId: request.userId,
        requesterName: user.fullName,
        songTitle: request.songTitle,
        dedication: request.dedication,
        status: request.status,
        createdAt: request.createdAt.toISOString(),
      })),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async updateSongRequest(id: string, status: string, reason: string) {
    const db = this.database.db;
    const rows = await db
      .select({ request: songRequests, showTitle: djShows.title, user: users })
      .from(songRequests)
      .innerJoin(djShows, eq(songRequests.showId, djShows.id))
      .innerJoin(users, eq(songRequests.userId, users.id))
      .where(eq(songRequests.id, id))
      .limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('NOT_FOUND', 'Song request not found', 404);
    const allowed: Record<string, string[]> = {
      pending: ['queued', 'played', 'declined'],
      queued: ['played', 'declined'],
      played: [],
      declined: [],
    };
    if (!allowed[row.request.status]?.includes(status)) {
      throw new KernelError('INVALID_STATE', `Cannot move a song request from ${row.request.status} to ${status}`, 409);
    }
    await db.update(songRequests).set({ status }).where(eq(songRequests.id, id));
    return {
      before: { status: row.request.status, note: reason },
      request: {
        id: row.request.id,
        showId: row.request.showId,
        showTitle: row.showTitle,
        userId: row.request.userId,
        requesterName: row.user.fullName,
        songTitle: row.request.songTitle,
        dedication: row.request.dedication,
        status,
        createdAt: row.request.createdAt.toISOString(),
      },
    };
  }

  async listStageSessions(query: MixhiveStageSessionsQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.type) filters.push(eq(stageSessions.type, query.type));
    if (query.status) filters.push(eq(stageSessions.status, query.status));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const search = or(
        ilike(djProfiles.stageName, pattern),
        ilike(bookings.reference, pattern),
        ilike(venueReceivers.name, pattern),
      );
      if (search) filters.push(search);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db
        .select({ value: count() })
        .from(stageSessions)
        .leftJoin(djProfiles, eq(stageSessions.djId, djProfiles.id))
        .leftJoin(bookings, eq(stageSessions.bookingId, bookings.id))
        .leftJoin(venueReceivers, eq(stageSessions.venueReceiverId, venueReceivers.id))
        .where(where),
      db
        .select({
          session: stageSessions,
          djName: djProfiles.stageName,
          bookingReference: bookings.reference,
          receiverName: venueReceivers.name,
        })
        .from(stageSessions)
        .leftJoin(djProfiles, eq(stageSessions.djId, djProfiles.id))
        .leftJoin(bookings, eq(stageSessions.bookingId, bookings.id))
        .leftJoin(venueReceivers, eq(stageSessions.venueReceiverId, venueReceivers.id))
        .where(where)
        .orderBy(desc(stageSessions.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map(({ session, djName, bookingReference, receiverName }) => ({
        id: session.id,
        bookingId: session.bookingId,
        bookingReference,
        djId: session.djId,
        djName,
        venueReceiverId: session.venueReceiverId,
        receiverName,
        type: session.type,
        status: session.status,
        startedAt: isoText(session.startedAt),
        endedAt: isoText(session.endedAt),
        quality: session.quality,
        createdAt: session.createdAt.toISOString(),
      })),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async stageSessionAction(id: string, action: 'start' | 'end' | 'cancel') {
    const db = this.database.db;
    const rows = await db
      .select({
        session: stageSessions,
        djName: djProfiles.stageName,
        bookingReference: bookings.reference,
        receiverName: venueReceivers.name,
      })
      .from(stageSessions)
      .leftJoin(djProfiles, eq(stageSessions.djId, djProfiles.id))
      .leftJoin(bookings, eq(stageSessions.bookingId, bookings.id))
      .leftJoin(venueReceivers, eq(stageSessions.venueReceiverId, venueReceivers.id))
      .where(eq(stageSessions.id, id))
      .limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('NOT_FOUND', 'Stage session not found', 404);
    const now = new Date();
    let nextStatus!: string;
    const changes: Partial<typeof stageSessions.$inferInsert> = {};
    if (action === 'start') {
      if (row.session.status !== 'scheduled') throw new KernelError('INVALID_STATE', 'Only a scheduled session can start', 409);
      nextStatus = 'live';
      changes.status = 'live';
      changes.startedAt = now;
    } else if (action === 'end') {
      if (row.session.status !== 'live') throw new KernelError('INVALID_STATE', 'Only a live session can end', 409);
      nextStatus = 'ended';
      changes.status = 'ended';
      changes.endedAt = now;
    } else {
      if (!['scheduled', 'live'].includes(row.session.status)) {
        throw new KernelError('INVALID_STATE', 'Only a scheduled or live session can be cancelled', 409);
      }
      nextStatus = 'cancelled';
      changes.status = 'cancelled';
      changes.endedAt = now;
    }
    await db.update(stageSessions).set(changes).where(eq(stageSessions.id, id));
    return {
      before: { status: row.session.status },
      session: {
        id: row.session.id,
        bookingId: row.session.bookingId,
        bookingReference: row.bookingReference,
        djId: row.session.djId,
        djName: row.djName,
        venueReceiverId: row.session.venueReceiverId,
        receiverName: row.receiverName,
        type: row.session.type,
        status: nextStatus,
        startedAt: isoText(nextStatus === 'scheduled' ? row.session.startedAt : changes.startedAt ?? row.session.startedAt),
        endedAt: isoText(changes.endedAt ?? row.session.endedAt),
        quality: row.session.quality,
        createdAt: row.session.createdAt.toISOString(),
      },
    };
  }

  async listReceivers(query: MixhiveReceiversQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.status) filters.push(eq(venueReceivers.status, query.status));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const search = or(
        ilike(venueReceivers.name, pattern),
        ilike(venueReceivers.location, pattern),
        ilike(djProfiles.stageName, pattern),
      );
      if (search) filters.push(search);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db
        .select({ value: count() })
        .from(venueReceivers)
        .leftJoin(djProfiles, eq(venueReceivers.djId, djProfiles.id))
        .where(where),
      db
        .select({ receiver: venueReceivers, djName: djProfiles.stageName })
        .from(venueReceivers)
        .leftJoin(djProfiles, eq(venueReceivers.djId, djProfiles.id))
        .where(where)
        .orderBy(desc(venueReceivers.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map(({ receiver, djName }) => ({
        id: receiver.id,
        djId: receiver.djId,
        djName,
        name: receiver.name,
        location: receiver.location,
        status: receiver.status,
        lastSeenAt: isoText(receiver.lastSeenAt),
        tokenSuffix: receiver.token ? receiver.token.slice(-4) : null,
        createdAt: receiver.createdAt.toISOString(),
      })),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async updateReceiver(id: string, status: string, reason: string) {
    const db = this.database.db;
    const rows = await db
      .select({ receiver: venueReceivers, djName: djProfiles.stageName })
      .from(venueReceivers)
      .leftJoin(djProfiles, eq(venueReceivers.djId, djProfiles.id))
      .where(eq(venueReceivers.id, id))
      .limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('NOT_FOUND', 'Venue receiver not found', 404);
    const now = new Date();
    const [updated] = await db
      .update(venueReceivers)
      .set({ status, lastSeenAt: status === 'active' ? now : row.receiver.lastSeenAt, updatedAt: now })
      .where(eq(venueReceivers.id, id))
      .returning();
    if (!updated) throw new KernelError('UNKNOWN', 'Could not update venue receiver', 500);
    return {
      before: { status: row.receiver.status, note: reason },
      receiver: {
        id: updated.id,
        djId: updated.djId,
        djName: row.djName,
        name: updated.name,
        location: updated.location,
        status: updated.status,
        lastSeenAt: isoText(updated.lastSeenAt),
        tokenSuffix: updated.token ? updated.token.slice(-4) : null,
        createdAt: updated.createdAt.toISOString(),
      },
    };
  }

  async listPhysicalEvents(query: MixhivePhysicalEventsQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.status) filters.push(eq(physicalEvents.status, query.status));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const search = or(
        ilike(physicalEvents.title, pattern),
        ilike(physicalEvents.venue, pattern),
        ilike(physicalEvents.address, pattern),
        ilike(bookings.reference, pattern),
      );
      if (search) filters.push(search);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(physicalEvents).leftJoin(bookings, eq(physicalEvents.bookingId, bookings.id)).where(where),
      db
        .select({ event: physicalEvents, bookingReference: bookings.reference })
        .from(physicalEvents)
        .leftJoin(bookings, eq(physicalEvents.bookingId, bookings.id))
        .where(where)
        .orderBy(desc(physicalEvents.eventDate))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map(({ event, bookingReference }) => ({
        id: event.id,
        bookingId: event.bookingId,
        bookingReference,
        title: event.title,
        venue: event.venue,
        address: event.address,
        eventDate: dateText(event.eventDate),
        status: event.status,
        checklist: event.checklist,
        createdAt: event.createdAt.toISOString(),
      })),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async updatePhysicalEvent(id: string, status: string, reason: string) {
    const db = this.database.db;
    const rows = await db
      .select({ event: physicalEvents, bookingReference: bookings.reference })
      .from(physicalEvents)
      .leftJoin(bookings, eq(physicalEvents.bookingId, bookings.id))
      .where(eq(physicalEvents.id, id))
      .limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('NOT_FOUND', 'Physical event not found', 404);
    const allowed: Record<string, string[]> = {
      planned: ['in_progress', 'cancelled'],
      in_progress: ['completed', 'cancelled'],
      completed: [],
      cancelled: [],
    };
    if (!allowed[row.event.status]?.includes(status)) {
      throw new KernelError('INVALID_STATE', `Cannot move a physical event from ${row.event.status} to ${status}`, 409);
    }
    const now = new Date();
    const [updated] = await db.update(physicalEvents).set({ status, updatedAt: now }).where(eq(physicalEvents.id, id)).returning();
    if (!updated) throw new KernelError('UNKNOWN', 'Could not update physical event', 500);
    return {
      before: { status: row.event.status, note: reason },
      event: {
        id: updated.id,
        bookingId: updated.bookingId,
        bookingReference: row.bookingReference,
        title: updated.title,
        venue: updated.venue,
        address: updated.address,
        eventDate: dateText(updated.eventDate),
        status: updated.status,
        checklist: updated.checklist,
        createdAt: updated.createdAt.toISOString(),
      },
    };
  }
}
