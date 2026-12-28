import { Injectable } from '@nestjs/common';
import {
  and,
  businessProfiles,
  corporateEvents,
  count,
  desc,
  djProfiles,
  djReviews,
  eq,
  ilike,
  invoices,
  or,
  rescueRequests,
  users,
  uuidv7,
  type SQL,
} from '@vocalhive/db';
import type {
  MixhiveAcademyQuery,
  MixhiveBusinessProfilesQuery,
  MixhiveBusinessProfileUpdate,
  MixhiveCorporateEventCreate,
  MixhiveCorporateEventUpdate,
  MixhiveCorporateEventsQuery,
  MixhiveInvoiceCreate,
  MixhiveInvoicesQuery,
  MixhiveRescueAssign,
  MixhiveRescueQuery,
} from '@vocalhive/contracts';
import { KernelError } from '../../../platform/domain/errors.js';
import { DatabaseService } from '../../../platform/infrastructure/database.service.js';
import { MixhiveEventsService } from './mixhive-events.service.js';
import { dateText, escapeLike, isoText, pageMeta, toNumber } from './mixhive-query.js';

const EVENT_TRANSITIONS: Record<string, string[]> = {
  draft: ['confirmed', 'cancelled'],
  confirmed: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
};

const RESCUE_TRANSITIONS: Record<string, string[]> = {
  submitted: ['matching', 'cancelled'],
  matching: ['assigned', 'cancelled'],
  assigned: ['resolved', 'cancelled', 'matching'],
  resolved: [],
  cancelled: [],
};

/** Mixhive Business (profiles, corporate events, invoices) and Rescue (requests, candidates, reviews). */
@Injectable()
export class MixhiveBusinessRescueService {
  constructor(
    private readonly database: DatabaseService,
    private readonly events: MixhiveEventsService,
  ) {}

  private mapBusiness(
    profile: typeof businessProfiles.$inferSelect,
    user: { fullName: string; email: string | null; handle: string },
  ) {
    return {
      id: profile.id,
      userId: profile.userId,
      ownerName: user.fullName,
      ownerEmail: user.email ?? '',
      ownerHandle: user.handle,
      companyName: profile.companyName,
      contactName: profile.contactName,
      email: profile.email,
      phone: profile.phone,
      status: profile.status,
      creditTermsDays: profile.creditTermsDays,
      createdAt: profile.createdAt.toISOString(),
    };
  }

  async listBusinessProfiles(query: MixhiveBusinessProfilesQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.status) filters.push(eq(businessProfiles.status, query.status));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const search = or(
        ilike(businessProfiles.companyName, pattern),
        ilike(businessProfiles.contactName, pattern),
        ilike(businessProfiles.email, pattern),
        ilike(users.fullName, pattern),
      );
      if (search) filters.push(search);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(businessProfiles).innerJoin(users, eq(businessProfiles.userId, users.id)).where(where),
      db
        .select({ profile: businessProfiles, user: users })
        .from(businessProfiles)
        .innerJoin(users, eq(businessProfiles.userId, users.id))
        .where(where)
        .orderBy(desc(businessProfiles.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map((row) => this.mapBusiness(row.profile, row.user)),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async updateBusinessProfile(id: string, input: MixhiveBusinessProfileUpdate) {
    const db = this.database.db;
    const rows = await db
      .select({ profile: businessProfiles, user: users })
      .from(businessProfiles)
      .innerJoin(users, eq(businessProfiles.userId, users.id))
      .where(eq(businessProfiles.id, id))
      .limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('NOT_FOUND', 'Business profile not found', 404);
    const changes: Partial<typeof businessProfiles.$inferInsert> = { updatedAt: new Date() };
    if (input.status !== undefined) changes.status = input.status;
    if (input.creditTermsDays !== undefined) changes.creditTermsDays = input.creditTermsDays;
    const updated = await db.update(businessProfiles).set(changes).where(eq(businessProfiles.id, id)).returning();
    const profile = updated[0];
    if (!profile) throw new KernelError('UNKNOWN', 'Could not update business profile', 500);
    return { before: { status: row.profile.status, creditTermsDays: row.profile.creditTermsDays }, profile: this.mapBusiness(profile, row.user) };
  }

  private mapCorporateEvent(event: typeof corporateEvents.$inferSelect, businessName: string) {
    return {
      id: event.id,
      businessProfileId: event.businessProfileId,
      businessName,
      bookingId: event.bookingId,
      title: event.title,
      description: event.description,
      eventDate: dateText(event.eventDate),
      status: event.status,
      amountMinor: event.amountMinor?.toString() ?? null,
      currency: event.currency,
      createdAt: event.createdAt.toISOString(),
    };
  }

  async listCorporateEvents(query: MixhiveCorporateEventsQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.status) filters.push(eq(corporateEvents.status, query.status));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const search = or(
        ilike(corporateEvents.title, pattern),
        ilike(corporateEvents.description, pattern),
        ilike(businessProfiles.companyName, pattern),
      );
      if (search) filters.push(search);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db
        .select({ value: count() })
        .from(corporateEvents)
        .innerJoin(businessProfiles, eq(corporateEvents.businessProfileId, businessProfiles.id))
        .where(where),
      db
        .select({ event: corporateEvents, businessName: businessProfiles.companyName })
        .from(corporateEvents)
        .innerJoin(businessProfiles, eq(corporateEvents.businessProfileId, businessProfiles.id))
        .where(where)
        .orderBy(desc(corporateEvents.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map((row) => this.mapCorporateEvent(row.event, row.businessName)),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async createCorporateEvent(input: MixhiveCorporateEventCreate) {
    const db = this.database.db;
    const profileRows = await db.select().from(businessProfiles).where(eq(businessProfiles.id, input.businessProfileId)).limit(1);
    const profile = profileRows[0];
    if (!profile) throw new KernelError('VALIDATION_ERROR', 'Business profile not found', 400);
    const id = uuidv7();
    const inserted = await db
      .insert(corporateEvents)
      .values({
        id,
        businessProfileId: input.businessProfileId,
        title: input.title,
        description: input.description ?? null,
        eventDate: input.eventDate ?? null,
        status: 'draft',
        amountMinor: input.amountMinor !== undefined ? BigInt(input.amountMinor) : null,
        currency: input.currency.toUpperCase(),
      })
      .returning();
    const event = inserted[0];
    if (!event) throw new KernelError('UNKNOWN', 'Could not create corporate event', 500);
    return { before: { note: input.reason }, event: this.mapCorporateEvent(event, profile.companyName) };
  }

  async updateCorporateEvent(id: string, input: MixhiveCorporateEventUpdate) {
    const db = this.database.db;
    const rows = await db
      .select({ event: corporateEvents, businessName: businessProfiles.companyName })
      .from(corporateEvents)
      .innerJoin(businessProfiles, eq(corporateEvents.businessProfileId, businessProfiles.id))
      .where(eq(corporateEvents.id, id))
      .limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('NOT_FOUND', 'Corporate event not found', 404);
    if (input.status && input.status !== row.event.status && !EVENT_TRANSITIONS[row.event.status]?.includes(input.status)) {
      throw new KernelError('INVALID_STATE', `Cannot move a corporate event from ${row.event.status} to ${input.status}`, 409);
    }
    const changes: Partial<typeof corporateEvents.$inferInsert> = { updatedAt: new Date() };
    if (input.title !== undefined) changes.title = input.title;
    if (input.description !== undefined) changes.description = input.description;
    if (input.eventDate !== undefined) changes.eventDate = input.eventDate;
    if (input.status !== undefined) changes.status = input.status;
    if (input.amountMinor !== undefined) changes.amountMinor = BigInt(input.amountMinor);
    const updated = await db.update(corporateEvents).set(changes).where(eq(corporateEvents.id, id)).returning();
    const event = updated[0];
    if (!event) throw new KernelError('UNKNOWN', 'Could not update corporate event', 500);
    return {
      before: { status: row.event.status, title: row.event.title, note: input.reason },
      event: this.mapCorporateEvent(event, row.businessName),
    };
  }

  private mapInvoice(invoice: typeof invoices.$inferSelect, businessName: string) {
    return {
      id: invoice.id,
      reference: invoice.reference,
      businessProfileId: invoice.businessProfileId,
      businessName,
      corporateEventId: invoice.corporateEventId,
      issuedTo: invoice.issuedTo,
      amountMinor: invoice.amountMinor.toString(),
      currency: invoice.currency,
      status: invoice.status,
      dueDate: dateText(invoice.dueDate),
      issuedAt: isoText(invoice.issuedAt),
      paidAt: isoText(invoice.paidAt),
      snapshot: invoice.snapshot,
      createdAt: invoice.createdAt.toISOString(),
    };
  }

  async listInvoices(query: MixhiveInvoicesQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.status) filters.push(eq(invoices.status, query.status));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const search = or(
        ilike(invoices.reference, pattern),
        ilike(invoices.issuedTo, pattern),
        ilike(businessProfiles.companyName, pattern),
      );
      if (search) filters.push(search);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(invoices).innerJoin(businessProfiles, eq(invoices.businessProfileId, businessProfiles.id)).where(where),
      db
        .select({ invoice: invoices, businessName: businessProfiles.companyName })
        .from(invoices)
        .innerJoin(businessProfiles, eq(invoices.businessProfileId, businessProfiles.id))
        .where(where)
        .orderBy(desc(invoices.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map((row) => this.mapInvoice(row.invoice, row.businessName)),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  private async nextInvoiceReference(): Promise<string> {
    const rows = await this.database.db
      .select({ reference: invoices.reference })
      .from(invoices)
      .orderBy(desc(invoices.reference))
      .limit(1);
    const latest = rows[0]?.reference ?? '';
    const match = /(\d+)$/.exec(latest);
    const next = match ? Number(match[1]) + 1 : 1;
    return `MH-INV-${new Date().getUTCFullYear()}-${String(next).padStart(6, '0')}`;
  }

  async createInvoice(input: MixhiveInvoiceCreate) {
    const db = this.database.db;
    const profiles = await db.select().from(businessProfiles).where(eq(businessProfiles.id, input.businessProfileId)).limit(1);
    const profile = profiles[0];
    if (!profile) throw new KernelError('VALIDATION_ERROR', 'Business profile not found', 400);
    if (input.corporateEventId) {
      const events = await db
        .select({ id: corporateEvents.id })
        .from(corporateEvents)
        .where(and(eq(corporateEvents.id, input.corporateEventId), eq(corporateEvents.businessProfileId, input.businessProfileId)))
        .limit(1);
      if (!events[0]) throw new KernelError('VALIDATION_ERROR', 'Corporate event does not belong to this business profile', 400);
    }
    const reference = await this.nextInvoiceReference();
    const inserted = await db
      .insert(invoices)
      .values({
        id: uuidv7(),
        reference,
        businessProfileId: input.businessProfileId,
        corporateEventId: input.corporateEventId ?? null,
        issuedTo: input.issuedTo,
        amountMinor: BigInt(input.amountMinor),
        currency: input.currency.toUpperCase(),
        status: 'draft',
        dueDate: input.dueDate ?? null,
        snapshot: { reason: input.reason },
      })
      .returning();
    const invoice = inserted[0];
    if (!invoice) throw new KernelError('UNKNOWN', 'Could not create invoice', 500);
    return { before: { note: input.reason }, invoice: this.mapInvoice(invoice, profile.companyName) };
  }

  async invoiceAction(id: string, action: 'issue' | 'mark-paid' | 'void') {
    const db = this.database.db;
    const rows = await db
      .select({ invoice: invoices, businessName: businessProfiles.companyName })
      .from(invoices)
      .innerJoin(businessProfiles, eq(invoices.businessProfileId, businessProfiles.id))
      .where(eq(invoices.id, id))
      .limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('NOT_FOUND', 'Invoice not found', 404);
    const current = row.invoice.status;
    const now = new Date();
    const changes: Partial<typeof invoices.$inferInsert> = { updatedAt: now };
    if (action === 'issue') {
      if (!['draft', 'overdue'].includes(current)) throw new KernelError('INVALID_STATE', 'Only draft or overdue invoices can be issued', 409);
      changes.status = 'issued';
      changes.issuedAt = now;
    } else if (action === 'mark-paid') {
      if (!['issued', 'overdue'].includes(current)) throw new KernelError('INVALID_STATE', 'Only issued or overdue invoices can be marked paid', 409);
      changes.status = 'paid';
      changes.paidAt = now;
    } else {
      if (!['draft', 'issued', 'overdue'].includes(current)) throw new KernelError('INVALID_STATE', 'Only unpaid invoices can be voided', 409);
      changes.status = 'void';
    }
    const updated = await db.update(invoices).set(changes).where(eq(invoices.id, id)).returning();
    const invoice = updated[0];
    if (!invoice) throw new KernelError('UNKNOWN', 'Could not update invoice', 500);
    return { before: { status: current }, invoice: this.mapInvoice(invoice, row.businessName) };
  }

  private mapRescue(
    request: typeof rescueRequests.$inferSelect,
    customer: { fullName: string; handle: string },
    djName: string | null,
  ) {
    return {
      id: request.id,
      reference: request.reference,
      userId: request.userId,
      customerName: customer.fullName,
      customerHandle: customer.handle,
      bookingId: request.bookingId,
      venue: request.venue,
      eventDate: dateText(request.eventDate),
      issue: request.issue,
      status: request.status,
      assignedDjId: request.assignedDjId,
      assignedDjName: djName,
      feeMinor: request.feeMinor?.toString() ?? null,
      currency: request.currency,
      candidateCount: request.candidateCount,
      createdAt: request.createdAt.toISOString(),
      updatedAt: request.updatedAt.toISOString(),
    };
  }

  private async getRescue(id: string) {
    const rows = await this.database.db
      .select({ request: rescueRequests, customer: users, djName: djProfiles.stageName })
      .from(rescueRequests)
      .innerJoin(users, eq(rescueRequests.userId, users.id))
      .leftJoin(djProfiles, eq(rescueRequests.assignedDjId, djProfiles.id))
      .where(eq(rescueRequests.id, id))
      .limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('NOT_FOUND', 'Rescue request not found', 404);
    return {
      request: row.request,
      customer: row.customer,
      djName: row.djName,
      item: this.mapRescue(row.request, row.customer, row.djName),
    };
  }

  async listRescue(query: MixhiveRescueQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.status) filters.push(eq(rescueRequests.status, query.status));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const search = or(
        ilike(rescueRequests.reference, pattern),
        ilike(rescueRequests.venue, pattern),
        ilike(rescueRequests.issue, pattern),
        ilike(users.fullName, pattern),
      );
      if (search) filters.push(search);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db
        .select({ value: count() })
        .from(rescueRequests)
        .innerJoin(users, eq(rescueRequests.userId, users.id))
        .where(where),
      db
        .select({ request: rescueRequests, customer: users, djName: djProfiles.stageName })
        .from(rescueRequests)
        .innerJoin(users, eq(rescueRequests.userId, users.id))
        .leftJoin(djProfiles, eq(rescueRequests.assignedDjId, djProfiles.id))
        .where(where)
        .orderBy(desc(rescueRequests.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map((row) => this.mapRescue(row.request, row.customer, row.djName)),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async listRescueCandidates(query: MixhiveAcademyQuery) {
    const db = this.database.db;
    const filters: SQL[] = [eq(djProfiles.status, 'active'), eq(djProfiles.verificationStatus, 'verified')];
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const search = or(ilike(djProfiles.stageName, pattern), ilike(users.fullName, pattern), ilike(djProfiles.city, pattern));
      if (search) filters.push(search);
    }
    const where = and(...filters);
    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(djProfiles).innerJoin(users, eq(djProfiles.userId, users.id)).where(where),
      db
        .select({ profile: djProfiles, user: users })
        .from(djProfiles)
        .innerJoin(users, eq(djProfiles.userId, users.id))
        .where(where)
        .orderBy(desc(djProfiles.rating), desc(djProfiles.totalBookings))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map(({ profile, user }) => ({
        id: profile.id,
        stageName: profile.stageName,
        ownerName: user.fullName,
        city: profile.city,
        country: profile.country,
        rating: profile.rating,
        totalBookings: profile.totalBookings,
        hourlyRatePhysicalMinor: profile.hourlyRatePhysicalMinor.toString(),
        hourlyRateVirtualMinor: profile.hourlyRateVirtualMinor.toString(),
        currency: profile.currency,
        status: profile.status,
        verificationStatus: profile.verificationStatus,
      })),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async assignRescue(id: string, input: MixhiveRescueAssign) {
    const db = this.database.db;
    const existing = await this.getRescue(id);
    if (!['submitted', 'matching', 'assigned'].includes(existing.request.status)) {
      throw new KernelError('INVALID_STATE', `Cannot assign a DJ to a rescue request in ${existing.request.status} status`, 409);
    }
    const profileRows = await db.select().from(djProfiles).where(eq(djProfiles.id, input.djId)).limit(1);
    const profile = profileRows[0];
    if (!profile || profile.status !== 'active' || profile.verificationStatus !== 'verified') {
      throw new KernelError('VALIDATION_ERROR', 'Choose an active, verified DJ', 400);
    }
    const activeCandidates = await db
      .select({ value: count() })
      .from(djProfiles)
      .where(and(eq(djProfiles.status, 'active'), eq(djProfiles.verificationStatus, 'verified')));
    const feeMinor = input.feeMinor !== undefined ? BigInt(input.feeMinor) : profile.hourlyRatePhysicalMinor;
    const now = new Date();
    let outboxId = '';
    await db.transaction(async (tx) => {
      await tx
        .update(rescueRequests)
        .set({
          status: 'assigned',
          assignedDjId: input.djId,
          feeMinor,
          candidateCount: toNumber(activeCandidates[0]?.value),
          updatedAt: now,
        })
        .where(eq(rescueRequests.id, id));
      outboxId = await this.events.queueNotification(tx, {
        eventType: 'mixhive.rescue.assigned',
        aggregateType: 'rescue_request',
        aggregateId: id,
        userId: existing.request.userId,
        title: 'Rescue DJ assigned',
        body: `${profile.stageName} was assigned to rescue request ${existing.request.reference}: ${input.reason}`,
      });
    });
    await this.events.wake(outboxId);
    return { before: { status: existing.request.status }, request: (await this.getRescue(id)).item };
  }

  async updateRescueStatus(id: string, status: string, reason: string) {
    const db = this.database.db;
    const existing = await this.getRescue(id);
    if (status !== existing.request.status && !RESCUE_TRANSITIONS[existing.request.status]?.includes(status)) {
      throw new KernelError('INVALID_STATE', `Cannot move a rescue request from ${existing.request.status} to ${status}`, 409);
    }
    if (status === 'assigned' && !existing.request.assignedDjId) {
      throw new KernelError('VALIDATION_ERROR', 'Assign a DJ before marking the request as assigned', 400);
    }
    const now = new Date();
    let outboxId = '';
    await db.transaction(async (tx) => {
      await tx.update(rescueRequests).set({ status, updatedAt: now }).where(eq(rescueRequests.id, id));
      outboxId = await this.events.queueNotification(tx, {
        eventType: `mixhive.rescue.${status}`,
        aggregateType: 'rescue_request',
        aggregateId: id,
        userId: existing.request.userId,
        title: 'Rescue request updated',
        body: `Rescue request ${existing.request.reference} is now ${status}: ${reason}`,
      });
    });
    await this.events.wake(outboxId);
    return { before: { status: existing.request.status }, request: (await this.getRescue(id)).item };
  }

  async listRescueReviews(query: MixhiveAcademyQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.status) filters.push(eq(djReviews.status, query.status));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const search = or(
        ilike(rescueRequests.reference, pattern),
        ilike(djProfiles.stageName, pattern),
        ilike(users.fullName, pattern),
        ilike(djReviews.comment, pattern),
      );
      if (search) filters.push(search);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db
        .select({ value: count() })
        .from(rescueRequests)
        .innerJoin(djReviews, eq(djReviews.bookingId, rescueRequests.bookingId))
        .innerJoin(djProfiles, eq(djReviews.djId, djProfiles.id))
        .innerJoin(users, eq(djReviews.reviewerUserId, users.id))
        .where(where),
      db
        .select({ review: djReviews, profile: djProfiles, reviewer: users, rescueReference: rescueRequests.reference })
        .from(rescueRequests)
        .innerJoin(djReviews, eq(djReviews.bookingId, rescueRequests.bookingId))
        .innerJoin(djProfiles, eq(djReviews.djId, djProfiles.id))
        .innerJoin(users, eq(djReviews.reviewerUserId, users.id))
        .where(where)
        .orderBy(desc(djReviews.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map(({ review, profile, reviewer, rescueReference }) => ({
        id: review.id,
        rescueReference,
        djId: review.djId,
        djName: profile.stageName,
        bookingId: review.bookingId,
        reviewerUserId: review.reviewerUserId,
        reviewerName: reviewer.fullName,
        reviewerHandle: reviewer.handle,
        rating: review.rating,
        comment: review.comment,
        status: review.status,
        createdAt: review.createdAt.toISOString(),
      })),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }
}
