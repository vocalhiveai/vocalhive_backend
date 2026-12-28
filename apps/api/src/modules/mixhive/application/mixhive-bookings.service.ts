import { Injectable } from '@nestjs/common';
import {
  and,
  bookingAgreements,
  bookingEvents,
  bookingQuotes,
  bookings,
  count,
  desc,
  djProfiles,
  eq,
  ilike,
  inArray,
  isNull,
  or,
  users,
  uuidv7,
  type SQL,
} from '@vocalhive/db';
import type { MixhiveBookingsQuery, MixhivePricingUpdate } from '@vocalhive/contracts';
import type { RequestActor } from '../../../platform/api/auth-metadata.js';
import { KernelError } from '../../../platform/domain/errors.js';
import { DatabaseService } from '../../../platform/infrastructure/database.service.js';
import { FinanceLedgerService } from '../../finance/application/finance-ledger.service.js';
import { FinanceRevenueService } from '../../finance/application/finance-revenue.service.js';
import { MixhiveEventsService } from './mixhive-events.service.js';
import { dateText, escapeLike, isoText, pageMeta, toNumber } from './mixhive-query.js';

const VIEW_STATUSES: Record<string, string[]> = {
  requests: ['draft', 'requested', 'awaiting_payment'],
  quotes: ['quoted', 'negotiating', 'agreed'],
  active: ['paid', 'confirmed', 'in_progress'],
  completed: ['completed'],
  cancelled: ['cancelled', 'declined', 'expired'],
  disputes: ['disputed'],
};

const CANCELLABLE = ['draft', 'requested', 'quoted', 'negotiating', 'agreed', 'awaiting_payment', 'paid', 'confirmed', 'in_progress'];
const REFUNDABLE = ['paid', 'confirmed', 'in_progress', 'completed', 'disputed'];
const EARNINGS_RELEASABLE = ['confirmed', 'in_progress', 'completed'];

type BookingRow = typeof bookings.$inferSelect;
type ProfileRow = typeof djProfiles.$inferSelect;
type CustomerRow = typeof users.$inferSelect;

/** Mixhive bookings, quotes, agreements, settlement events and pricing/fee settings. */
@Injectable()
export class MixhiveBookingsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly ledger: FinanceLedgerService,
    private readonly revenue: FinanceRevenueService,
    private readonly events: MixhiveEventsService,
  ) {}

  private mapBooking(booking: BookingRow, customer: CustomerRow, profile: ProfileRow) {
    return {
      id: booking.id,
      reference: booking.reference,
      customerUserId: booking.customerUserId,
      customerName: customer.fullName,
      customerHandle: customer.handle,
      customerEmail: customer.email,
      djId: booking.djId,
      djName: profile.stageName,
      djUserId: profile.userId,
      performanceType: booking.performanceType,
      eventCategory: booking.eventCategory,
      eventDate: dateText(booking.eventDate),
      startTime: booking.startTime,
      endTime: booking.endTime,
      venue: booking.venue,
      requirements: booking.requirements,
      status: booking.status,
      hourlyRateMinor: booking.hourlyRateMinor.toString(),
      amountMinor: booking.amountMinor.toString(),
      platformFeeMinor: booking.platformFeeMinor.toString(),
      depositPercent: booking.depositPercent,
      depositMinor: booking.depositMinor.toString(),
      currency: booking.currency,
      createdAt: booking.createdAt.toISOString(),
      updatedAt: booking.updatedAt.toISOString(),
    };
  }

  private async getBookingRow(id: string) {
    const rows = await this.database.db
      .select({ booking: bookings, customer: users, profile: djProfiles })
      .from(bookings)
      .innerJoin(users, eq(bookings.customerUserId, users.id))
      .innerJoin(djProfiles, eq(bookings.djId, djProfiles.id))
      .where(eq(bookings.id, id))
      .limit(1);
    const row = rows[0];
    if (!row || row.booking.deletedAt) throw new KernelError('NOT_FOUND', 'Booking not found', 404);
    return row;
  }

  async list(query: MixhiveBookingsQuery) {
    const db = this.database.db;
    const filters: SQL[] = [isNull(bookings.deletedAt)];
    if (query.status) filters.push(eq(bookings.status, query.status));
    if (query.view !== 'all' && VIEW_STATUSES[query.view]) {
      filters.push(inArray(bookings.status, VIEW_STATUSES[query.view]));
    }
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const search = or(
        ilike(bookings.reference, pattern),
        ilike(users.fullName, pattern),
        ilike(users.handle, pattern),
        ilike(djProfiles.stageName, pattern),
        ilike(bookings.eventCategory, pattern),
      );
      if (search) filters.push(search);
    }
    const where = and(...filters);
    const [totalRows, rows] = await Promise.all([
      db
        .select({ value: count() })
        .from(bookings)
        .innerJoin(users, eq(bookings.customerUserId, users.id))
        .innerJoin(djProfiles, eq(bookings.djId, djProfiles.id))
        .where(where),
      db
        .select({ booking: bookings, customer: users, profile: djProfiles })
        .from(bookings)
        .innerJoin(users, eq(bookings.customerUserId, users.id))
        .innerJoin(djProfiles, eq(bookings.djId, djProfiles.id))
        .where(where)
        .orderBy(desc(bookings.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map((row) => this.mapBooking(row.booking, row.customer, row.profile)),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async detail(id: string) {
    const db = this.database.db;
    const { booking, customer, profile } = await this.getBookingRow(id);
    const [quotes, events, agreements, holdState] = await Promise.all([
      db.select().from(bookingQuotes).where(eq(bookingQuotes.bookingId, id)).orderBy(desc(bookingQuotes.version)),
      db.select().from(bookingEvents).where(eq(bookingEvents.bookingId, id)).orderBy(desc(bookingEvents.createdAt)),
      db.select().from(bookingAgreements).where(eq(bookingAgreements.bookingId, id)).limit(1),
      this.ledger.holdState('mixhive_booking', id),
    ]);
    return {
      ...this.mapBooking(booking, customer, profile),
      holdState,
      quotes: quotes.map((quote) => ({
        id: quote.id,
        version: quote.version,
        hourlyRateMinor: quote.hourlyRateMinor.toString(),
        addOns: quote.addOns,
        subtotalMinor: quote.subtotalMinor.toString(),
        platformFeeMinor: quote.platformFeeMinor.toString(),
        totalMinor: quote.totalMinor.toString(),
        depositMinor: quote.depositMinor.toString(),
        currency: quote.currency,
        status: quote.status,
        expiresAt: isoText(quote.expiresAt),
        createdAt: quote.createdAt.toISOString(),
      })),
      agreement: agreements[0]
        ? {
            id: agreements[0].id,
            snapshot: agreements[0].snapshot,
            acceptedByCustomerAt: isoText(agreements[0].acceptedByCustomerAt),
            acceptedByDjAt: isoText(agreements[0].acceptedByDjAt),
            createdAt: agreements[0].createdAt.toISOString(),
          }
        : null,
      events: events.map((event) => ({
        id: event.id,
        fromStatus: event.fromStatus,
        toStatus: event.toStatus,
        note: event.note,
        actorId: event.actorId,
        createdAt: event.createdAt.toISOString(),
      })),
    };
  }

  private async transition(
    actor: RequestActor,
    id: string,
    nextStatus: string,
    note: string,
    allowed: string[],
    options?: { title?: string; body?: string; eventType?: string },
  ) {
    const db = this.database.db;
    const { booking, profile } = await this.getBookingRow(id);
    if (!allowed.includes(booking.status)) {
      throw new KernelError('INVALID_STATE', `Cannot change a booking in ${booking.status} status to ${nextStatus}`, 409);
    }
    const now = new Date();
    let outboxId = '';
    await db.transaction(async (tx) => {
      await tx.update(bookings).set({ status: nextStatus, updatedAt: now }).where(eq(bookings.id, id));
      await tx.insert(bookingEvents).values({
        id: uuidv7(),
        bookingId: id,
        fromStatus: booking.status,
        toStatus: nextStatus,
        note,
        actorId: actor.adminId,
        createdAt: now,
      });
      if (options?.title && options.body) {
        const customers = await tx.select({ userId: bookings.customerUserId }).from(bookings).where(eq(bookings.id, id)).limit(1);
        const customerId = customers[0]?.userId;
        if (customerId) {
          outboxId = await this.events.queueNotification(tx, {
            eventType: options.eventType ?? `mixhive.booking.${nextStatus}`,
            aggregateType: 'booking',
            aggregateId: id,
            userId: customerId,
            title: options.title,
            body: options.body,
          });
        } else {
          void profile;
        }
      }
    });
    if (outboxId) await this.events.wake(outboxId);
    return { before: { status: booking.status }, booking: await this.detail(id) };
  }

  async cancel(actor: RequestActor, id: string, reason: string) {
    return this.transition(actor, id, 'cancelled', `Booking cancelled: ${reason}`, CANCELLABLE, {
      eventType: 'mixhive.booking.cancelled',
      title: 'Booking cancelled',
      body: `Your Mixhive booking was cancelled: ${reason}`,
    });
  }

  async resolveDispute(actor: RequestActor, id: string, outcome: 'completed' | 'cancelled', reason: string) {
    const db = this.database.db;
    const { booking } = await this.getBookingRow(id);
    if (booking.status !== 'disputed') {
      throw new KernelError('INVALID_STATE', 'Only disputed bookings can be resolved', 409);
    }
    const now = new Date();
    let outboxId = '';
    await db.transaction(async (tx) => {
      await tx.update(bookings).set({ status: outcome, updatedAt: now }).where(eq(bookings.id, id));
      await tx.insert(bookingEvents).values({
        id: uuidv7(),
        bookingId: id,
        fromStatus: booking.status,
        toStatus: outcome,
        note: `Dispute resolved as ${outcome}: ${reason}`,
        actorId: actor.adminId,
        createdAt: now,
      });
      outboxId = await this.events.queueNotification(tx, {
        eventType: 'mixhive.booking.dispute_resolved',
        aggregateType: 'booking',
        aggregateId: id,
        userId: booking.customerUserId,
        title: 'Booking dispute resolved',
        body: `Your booking dispute was resolved as ${outcome}: ${reason}`,
      });
    });
    await this.events.wake(outboxId);
    return { before: { status: booking.status }, booking: await this.detail(id) };
  }

  async refund(actor: RequestActor, id: string, reason: string) {
    const db = this.database.db;
    const { booking } = await this.getBookingRow(id);
    if (!REFUNDABLE.includes(booking.status)) {
      throw new KernelError('INVALID_STATE', `Cannot refund a booking in ${booking.status} status`, 409);
    }
    const refundAmount = booking.depositMinor > 0n ? booking.depositMinor : booking.amountMinor;
    if (refundAmount <= 0n) throw new KernelError('VALIDATION_ERROR', 'Booking has no amount to refund', 400);
    const idempotencyKey = `mixhive-booking-refund:${booking.id}`;
    const existingKeys = await this.ledger.existingTransactionKeys([idempotencyKey]);
    if (existingKeys.has(idempotencyKey)) {
      throw new KernelError('CONFLICT', 'A refund was already issued for this booking', 409);
    }
    const refund = await this.ledger.refundCash({
      userId: booking.customerUserId,
      amountMinor: refundAmount,
      currency: booking.currency,
      reference: `REFUND-${booking.reference}`,
      idempotencyKey,
      reason,
      metadata: { bookingId: booking.id, source: 'mixhive_booking_refund' },
    });
    const now = new Date();
    let outboxId = '';
    await db.transaction(async (tx) => {
      await tx.update(bookings).set({ status: 'cancelled', updatedAt: now }).where(eq(bookings.id, id));
      await tx.insert(bookingEvents).values({
        id: uuidv7(),
        bookingId: id,
        fromStatus: booking.status,
        toStatus: 'cancelled',
        note: `Refund issued: ${refundAmount.toString()} ${booking.currency}. Reason: ${reason}`,
        actorId: actor.adminId,
        createdAt: now,
      });
      outboxId = await this.events.queueNotification(tx, {
        eventType: 'mixhive.booking.refunded',
        aggregateType: 'booking',
        aggregateId: id,
        userId: booking.customerUserId,
        title: 'Booking refund issued',
        body: `A refund of ${refundAmount.toString()} ${booking.currency} was sent to your cash wallet: ${reason}`,
      });
    });
    await this.events.wake(outboxId);
    return {
      before: { status: booking.status, refundAmountMinor: refundAmount.toString() },
      refund: {
        transactionId: refund.transactionId,
        amountMinor: refundAmount.toString(),
        currency: booking.currency,
        balanceMinor: refund.balanceMinor,
        replayed: refund.replayed,
      },
      booking: await this.detail(id),
    };
  }

  async releaseEarnings(actor: RequestActor, id: string, reason: string) {
    const db = this.database.db;
    const { booking, profile } = await this.getBookingRow(id);
    if (!EARNINGS_RELEASABLE.includes(booking.status)) {
      throw new KernelError('INVALID_STATE', `Cannot release earnings for a booking in ${booking.status} status`, 409);
    }
    const released = await db
      .select({ id: bookingEvents.id })
      .from(bookingEvents)
      .where(and(eq(bookingEvents.bookingId, id), ilike(bookingEvents.note, 'Earnings released%')))
      .limit(1);
    if (released[0]) throw new KernelError('CONFLICT', 'Earnings were already released for this booking', 409);
    const now = new Date();
    const nextStatus = booking.status === 'completed' ? booking.status : 'completed';
    let outboxId = '';
    await db.transaction(async (tx) => {
      await tx.update(bookings).set({ status: nextStatus, updatedAt: now }).where(eq(bookings.id, id));
      await tx.insert(bookingEvents).values({
        id: uuidv7(),
        bookingId: id,
        fromStatus: booking.status,
        toStatus: nextStatus,
        note: `Earnings released: ${reason}`,
        actorId: actor.adminId,
        createdAt: now,
      });
      outboxId = await this.events.queueNotification(tx, {
        eventType: 'mixhive.booking.earnings_released',
        aggregateType: 'booking',
        aggregateId: id,
        userId: profile.userId,
        title: 'Booking earnings released',
        body: `Earnings for booking ${booking.reference} were released.`,
      });
    });
    await this.events.wake(outboxId);
    return { before: { status: booking.status }, booking: await this.detail(id) };
  }

  async pricing() {
    return { items: await this.revenue.mixhivePricingRules() };
  }

  async updatePricing(key: string, input: MixhivePricingUpdate) {
    const result = await this.revenue.updateMixhiveRule(key, { ratePercent: input.ratePercent, amountMinor: input.amountMinor });
    if (!result) throw new KernelError('NOT_FOUND', 'Mixhive fee rule not found or the value type is not editable', 404);
    return result;
  }
}
