import { Injectable } from '@nestjs/common';
import {
  and,
  bookings,
  count,
  desc,
  djApplications,
  djAvailabilityRules,
  djProfiles,
  djReviews,
  eq,
  gte,
  ilike,
  isNull,
  or,
  sql,
  users,
  uuidv7,
  type SQL,
} from '@vocalhive/db';
import type {
  MixhiveApplicationsQuery,
  MixhiveAvailabilityRuleCreate,
  MixhiveDjsQuery,
  MixhiveDjUpdate,
  MixhiveReviewsQuery,
} from '@vocalhive/contracts';
import type { RequestActor } from '../../../platform/api/auth-metadata.js';
import { KernelError } from '../../../platform/domain/errors.js';
import { DatabaseService } from '../../../platform/infrastructure/database.service.js';
import { StorageService } from '../../../platform/infrastructure/storage.service.js';
import { FinanceRevenueService } from '../../finance/application/finance-revenue.service.js';
import { MixhiveEventsService } from './mixhive-events.service.js';
import { dateText, escapeLike, isoText, pageMeta, toNumber } from './mixhive-query.js';

type ApplicationRow = typeof djApplications.$inferSelect;
type ProfileRow = typeof djProfiles.$inferSelect;

const APPLICATION_TRANSITIONS: Record<string, string[]> = {
  approve: ['submitted', 'under_review', 'more_info_required'],
  reject: ['submitted', 'under_review', 'more_info_required'],
  'request-info': ['submitted', 'under_review'],
  reopen: ['rejected', 'more_info_required'],
};

/** Mixhive DJ applications, profiles, availability rules, reviews and analytics. */
@Injectable()
export class MixhiveDjsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly storage: StorageService,
    private readonly revenue: FinanceRevenueService,
    private readonly events: MixhiveEventsService,
  ) {}

  private async signedDocument(key: string): Promise<{ key: string; url: string | null }> {
    try {
      return { key, url: await this.storage.presignDownload('private', key, 600) };
    } catch {
      return { key, url: null };
    }
  }

  private async mapApplication(application: ApplicationRow, user: typeof users.$inferSelect) {
    const documents = await Promise.all((application.documentUrls ?? []).map((key) => this.signedDocument(key)));
    const selfie = application.selfieUrl ? await this.signedDocument(application.selfieUrl) : null;
    return {
      id: application.id,
      userId: application.userId,
      applicantName: user.fullName,
      applicantHandle: user.handle,
      applicantEmail: user.email,
      status: application.status,
      stageName: application.stageName,
      yearsExperience: application.yearsExperience,
      bio: application.bio,
      documentUrls: application.documentUrls ?? [],
      signedDocuments: documents,
      selfieUrl: application.selfieUrl,
      signedSelfie: selfie,
      reviewNote: application.reviewNote,
      reviewedBy: application.reviewedBy,
      submittedAt: isoText(application.submittedAt),
      reviewedAt: isoText(application.reviewedAt),
      createdAt: application.createdAt.toISOString(),
      updatedAt: application.updatedAt.toISOString(),
    };
  }

  private async getApplicationItem(id: string) {
    const rows = await this.database.db
      .select({ application: djApplications, user: users })
      .from(djApplications)
      .innerJoin(users, eq(djApplications.userId, users.id))
      .where(eq(djApplications.id, id))
      .limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('NOT_FOUND', 'DJ application not found', 404);
    return this.mapApplication(row.application, row.user);
  }

  async listApplications(query: MixhiveApplicationsQuery) {
    const db = this.database.db;
    const filters: SQL[] = [isNull(djApplications.deletedAt)];
    if (query.status) filters.push(eq(djApplications.status, query.status));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const search = or(
        ilike(djApplications.stageName, pattern),
        ilike(users.fullName, pattern),
        ilike(users.handle, pattern),
        ilike(users.email, pattern),
      );
      if (search) filters.push(search);
    }
    const where = and(...filters);
    const [totalRows, rows] = await Promise.all([
      db
        .select({ value: count() })
        .from(djApplications)
        .innerJoin(users, eq(djApplications.userId, users.id))
        .where(where),
      db
        .select({ application: djApplications, user: users })
        .from(djApplications)
        .innerJoin(users, eq(djApplications.userId, users.id))
        .where(where)
        .orderBy(desc(djApplications.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    const items = await Promise.all(rows.map((row) => this.mapApplication(row.application, row.user)));
    return { items, meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize) };
  }

  async applicationAction(actor: RequestActor, id: string, action: keyof typeof APPLICATION_TRANSITIONS | string, reason: string) {
    if (!APPLICATION_TRANSITIONS[action]) throw new KernelError('VALIDATION_ERROR', 'Unsupported application action', 400);
    const db = this.database.db;
    const rows = await db.select().from(djApplications).where(eq(djApplications.id, id)).limit(1);
    const existing = rows[0];
    if (!existing || existing.deletedAt) throw new KernelError('NOT_FOUND', 'DJ application not found', 404);
    if (!APPLICATION_TRANSITIONS[action].includes(existing.status)) {
      throw new KernelError('INVALID_STATE', `Cannot ${action} an application in ${existing.status} status`, 409);
    }
    const userRows = await db.select().from(users).where(eq(users.id, existing.userId)).limit(1);
    const applicant = userRows[0];
    if (!applicant) throw new KernelError('NOT_FOUND', 'Applicant account not found', 404);

    const nextStatus =
      action === 'approve'
        ? 'approved'
        : action === 'reject'
          ? 'rejected'
          : action === 'request-info'
            ? 'more_info_required'
            : 'under_review';
    const now = new Date();
    let outboxId = '';
    let title = '';
    let body = '';
    if (action === 'approve') {
      title = 'DJ application approved';
      body = 'Your Mixhive DJ profile is now active and verified.';
    } else if (action === 'reject') {
      title = 'DJ application rejected';
      body = `Your Mixhive DJ application was rejected: ${reason}`;
    } else if (action === 'request-info') {
      title = 'More information needed';
      body = `Please update your Mixhive DJ application: ${reason}`;
    } else {
      title = 'DJ application reopened';
      body = 'Your Mixhive DJ application is under review again.';
    }

    await db.transaction(async (tx) => {
      await tx
        .update(djApplications)
        .set({ status: nextStatus, reviewNote: reason, reviewedBy: actor.adminId, reviewedAt: now, updatedAt: now })
        .where(eq(djApplications.id, existing.id));

      if (action === 'approve') {
        const profileRows = await tx.select().from(djProfiles).where(eq(djProfiles.userId, existing.userId)).limit(1);
        const existingProfile = profileRows[0];
        if (existingProfile) {
          await tx
            .update(djProfiles)
            .set({
              applicationId: existing.id,
              stageName: existing.stageName ?? existingProfile.stageName,
              bio: existing.bio ?? existingProfile.bio,
              verificationStatus: 'verified',
              status: 'active',
              updatedAt: now,
            })
            .where(eq(djProfiles.id, existingProfile.id));
        } else {
          const rules = await this.revenue.mixhivePricingRules();
          const amountFor = (key: string) => BigInt(rules.find((rule) => rule.key === key)?.amountMinor ?? '0');
          await tx.insert(djProfiles).values({
            id: uuidv7(),
            userId: existing.userId,
            applicationId: existing.id,
            stageName: existing.stageName ?? applicant.fullName,
            bio: existing.bio,
            country: 'NG',
            hourlyRateVirtualMinor: amountFor('mixhive.hourly_virtual'),
            hourlyRatePhysicalMinor: amountFor('mixhive.hourly_physical'),
            hourlyRateHybridMinor: amountFor('mixhive.hourly_hybrid'),
            currency: 'NGN',
            verificationStatus: 'verified',
            status: 'active',
            isSample: false,
          });
        }
      }
      outboxId = await this.events.queueNotification(tx, {
        eventType: action === 'approve' ? 'mixhive.dj.approved' : `mixhive.dj.${action}`,
        aggregateType: 'dj_application',
        aggregateId: existing.id,
        userId: existing.userId,
        title,
        body,
      });
    });
    await this.events.wake(outboxId);
    return { before: { status: existing.status }, application: await this.getApplicationItem(existing.id) };
  }

  private mapProfile(profile: ProfileRow, user: typeof users.$inferSelect) {
    return {
      id: profile.id,
      userId: profile.userId,
      applicationId: profile.applicationId,
      stageName: profile.stageName,
      ownerName: user.fullName,
      ownerHandle: user.handle,
      ownerEmail: user.email,
      bio: profile.bio,
      city: profile.city,
      country: profile.country,
      hourlyRateVirtualMinor: profile.hourlyRateVirtualMinor.toString(),
      hourlyRatePhysicalMinor: profile.hourlyRatePhysicalMinor.toString(),
      hourlyRateHybridMinor: profile.hourlyRateHybridMinor.toString(),
      currency: profile.currency,
      verificationStatus: profile.verificationStatus,
      status: profile.status,
      rating: profile.rating,
      totalBookings: profile.totalBookings,
      followers: profile.followers,
      createdAt: profile.createdAt.toISOString(),
      updatedAt: profile.updatedAt.toISOString(),
    };
  }

  async listProfiles(query: MixhiveDjsQuery) {
    const db = this.database.db;
    const filters: SQL[] = [isNull(djProfiles.deletedAt)];
    if (query.status) filters.push(eq(djProfiles.status, query.status));
    if (query.verificationStatus) filters.push(eq(djProfiles.verificationStatus, query.verificationStatus));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const search = or(
        ilike(djProfiles.stageName, pattern),
        ilike(users.fullName, pattern),
        ilike(users.handle, pattern),
        ilike(djProfiles.city, pattern),
      );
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
        .orderBy(desc(djProfiles.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map((row) => this.mapProfile(row.profile, row.user)),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async updateProfile(id: string, input: MixhiveDjUpdate) {
    const db = this.database.db;
    const rows = await db.select().from(djProfiles).where(eq(djProfiles.id, id)).limit(1);
    const existing = rows[0];
    if (!existing || existing.deletedAt) throw new KernelError('NOT_FOUND', 'DJ profile not found', 404);
    if (input.status === 'active' && existing.verificationStatus !== 'verified') {
      throw new KernelError('INVALID_STATE', 'Verify the DJ before activating the profile', 409);
    }
    const changes: Partial<typeof djProfiles.$inferInsert> = { updatedAt: new Date() };
    if (input.status !== undefined) changes.status = input.status;
    if (input.verificationStatus !== undefined) changes.verificationStatus = input.verificationStatus;
    if (input.bio !== undefined) changes.bio = input.bio;
    if (input.city !== undefined) changes.city = input.city;
    const updated = await db.update(djProfiles).set(changes).where(eq(djProfiles.id, id)).returning();
    const profile = updated[0];
    if (!profile) throw new KernelError('NOT_FOUND', 'DJ profile not found', 404);
    const userRows = await db.select().from(users).where(eq(users.id, profile.userId)).limit(1);
    const user = userRows[0];
    if (!user) throw new KernelError('NOT_FOUND', 'DJ account not found', 404);
    return { before: { status: existing.status, verificationStatus: existing.verificationStatus }, dj: this.mapProfile(profile, user) };
  }

  async listAvailability(djId?: string) {
    const db = this.database.db;
    const ruleFilters: SQL[] = [];
    if (djId) ruleFilters.push(eq(djAvailabilityRules.djId, djId));
    const rules = await db
      .select({ rule: djAvailabilityRules, profile: djProfiles, user: users })
      .from(djAvailabilityRules)
      .innerJoin(djProfiles, eq(djAvailabilityRules.djId, djProfiles.id))
      .innerJoin(users, eq(djProfiles.userId, users.id))
      .where(ruleFilters.length ? and(...ruleFilters) : undefined)
      .orderBy(djAvailabilityRules.dayOfWeek, djAvailabilityRules.startTime);
    const today = new Date().toISOString().slice(0, 10);
    const blockFilters: SQL[] = [gte(bookings.eventDate, today), sql`${bookings.status} not in ('cancelled', 'declined')`];
    if (djId) blockFilters.push(eq(bookings.djId, djId));
    const blocks = await db
      .select({ booking: bookings, profile: djProfiles })
      .from(bookings)
      .innerJoin(djProfiles, eq(bookings.djId, djProfiles.id))
      .where(and(...blockFilters))
      .orderBy(bookings.eventDate)
      .limit(80);
    return {
      rules: rules.map(({ rule, profile, user }) => ({
        id: rule.id,
        djId: rule.djId,
        djName: profile.stageName,
        ownerName: user.fullName,
        dayOfWeek: rule.dayOfWeek,
        startTime: rule.startTime,
        endTime: rule.endTime,
        isActive: rule.isActive,
        createdAt: rule.createdAt.toISOString(),
      })),
      blocks: blocks.map(({ booking, profile }) => ({
        id: booking.id,
        reference: booking.reference,
        djId: booking.djId,
        djName: profile.stageName,
        eventDate: dateText(booking.eventDate),
        startTime: booking.startTime,
        endTime: booking.endTime,
        status: booking.status,
        venue: booking.venue,
      })),
    };
  }

  async createAvailabilityRule(input: MixhiveAvailabilityRuleCreate) {
    const db = this.database.db;
    const profileRows = await db.select().from(djProfiles).where(eq(djProfiles.id, input.djId)).limit(1);
    const profile = profileRows[0];
    if (!profile || profile.deletedAt) throw new KernelError('NOT_FOUND', 'DJ profile not found', 404);
    const inserted = await db
      .insert(djAvailabilityRules)
      .values({
        id: uuidv7(),
        djId: input.djId,
        dayOfWeek: input.dayOfWeek,
        startTime: input.startTime,
        endTime: input.endTime,
        isActive: input.isActive,
      })
      .returning();
    const rule = inserted[0];
    if (!rule) throw new KernelError('UNKNOWN', 'Could not create availability rule', 500);
    const owners = await db.select().from(users).where(eq(users.id, profile.userId)).limit(1);
    return {
      id: rule.id,
      djId: rule.djId,
      djName: profile.stageName,
      ownerName: owners[0]?.fullName ?? '',
      dayOfWeek: rule.dayOfWeek,
      startTime: rule.startTime,
      endTime: rule.endTime,
      isActive: rule.isActive,
      createdAt: rule.createdAt.toISOString(),
    };
  }

  async updateAvailabilityRule(id: string, isActive: boolean) {
    const db = this.database.db;
    const rows = await db.select().from(djAvailabilityRules).where(eq(djAvailabilityRules.id, id)).limit(1);
    const existing = rows[0];
    if (!existing) throw new KernelError('NOT_FOUND', 'Availability rule not found', 404);
    const updated = await db
      .update(djAvailabilityRules)
      .set({ isActive, updatedAt: new Date() })
      .where(eq(djAvailabilityRules.id, id))
      .returning();
    const rule = updated[0];
    if (!rule) throw new KernelError('UNKNOWN', 'Could not update availability rule', 500);
    const profileRows = await db
      .select({ profile: djProfiles, user: users })
      .from(djProfiles)
      .innerJoin(users, eq(djProfiles.userId, users.id))
      .where(eq(djProfiles.id, rule.djId))
      .limit(1);
    return {
      before: { isActive: existing.isActive },
      rule: {
        id: rule.id,
        djId: rule.djId,
        djName: profileRows[0]?.profile.stageName ?? '',
        ownerName: profileRows[0]?.user.fullName ?? '',
        dayOfWeek: rule.dayOfWeek,
        startTime: rule.startTime,
        endTime: rule.endTime,
        isActive: rule.isActive,
        createdAt: rule.createdAt.toISOString(),
      },
    };
  }

  private mapReview(
    review: typeof djReviews.$inferSelect,
    profile: { stageName: string } | null,
    reviewer: { fullName: string; handle: string } | null,
  ) {
    return {
      id: review.id,
      djId: review.djId,
      djName: profile?.stageName ?? '',
      bookingId: review.bookingId,
      reviewerUserId: review.reviewerUserId,
      reviewerName: reviewer?.fullName ?? '',
      reviewerHandle: reviewer?.handle ?? '',
      rating: review.rating,
      comment: review.comment,
      status: review.status,
      createdAt: review.createdAt.toISOString(),
    };
  }

  async listReviews(query: MixhiveReviewsQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.status) filters.push(eq(djReviews.status, query.status));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const search = or(ilike(djProfiles.stageName, pattern), ilike(users.fullName, pattern), ilike(djReviews.comment, pattern));
      if (search) filters.push(search);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db
        .select({ value: count() })
        .from(djReviews)
        .innerJoin(djProfiles, eq(djReviews.djId, djProfiles.id))
        .innerJoin(users, eq(djReviews.reviewerUserId, users.id))
        .where(where),
      db
        .select({ review: djReviews, profile: djProfiles, reviewer: users })
        .from(djReviews)
        .innerJoin(djProfiles, eq(djReviews.djId, djProfiles.id))
        .innerJoin(users, eq(djReviews.reviewerUserId, users.id))
        .where(where)
        .orderBy(desc(djReviews.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map((row) => this.mapReview(row.review, row.profile, row.reviewer)),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async moderateReview(id: string, action: 'publish' | 'hide' | 'remove', reason: string) {
    const db = this.database.db;
    const rows = await db.select().from(djReviews).where(eq(djReviews.id, id)).limit(1);
    const existing = rows[0];
    if (!existing) throw new KernelError('NOT_FOUND', 'DJ review not found', 404);
    const status = action === 'publish' ? 'published' : action === 'hide' ? 'hidden' : 'removed';
    const [updated] = await db
      .update(djReviews)
      .set({ status, updatedAt: new Date() })
      .where(eq(djReviews.id, id))
      .returning();
    if (!updated) throw new KernelError('UNKNOWN', 'Could not moderate review', 500);
    const avgRows = await db
      .select({ average: sql<string>`coalesce(avg(${djReviews.rating}), 0)` })
      .from(djReviews)
      .where(and(eq(djReviews.djId, existing.djId), eq(djReviews.status, 'published')));
    const average = Number(avgRows[0]?.average ?? 0);
    await db
      .update(djProfiles)
      .set({ rating: average > 0 ? average.toFixed(2) : null, updatedAt: new Date() })
      .where(eq(djProfiles.id, existing.djId));
    const itemRows = await db
      .select({ review: djReviews, profile: djProfiles, reviewer: users })
      .from(djReviews)
      .innerJoin(djProfiles, eq(djReviews.djId, djProfiles.id))
      .innerJoin(users, eq(djReviews.reviewerUserId, users.id))
      .where(eq(djReviews.id, id))
      .limit(1);
    const item = itemRows[0];
    return {
      before: { status: existing.status, note: reason },
      review: item ? this.mapReview(item.review, item.profile, item.reviewer) : this.mapReview(updated, null, null),
    };
  }

  async analytics() {
    const db = this.database.db;
    const rows = await db.execute<{
      id: string;
      stage_name: string;
      owner_name: string;
      status: string;
      verification_status: string;
      rating: string;
      total_bookings: number;
      bookings_count: number;
      completed_value_minor: string;
      reviews_count: number;
    }>(sql`
      SELECT p.id, p.stage_name, u.full_name AS owner_name, p.status, p.verification_status,
             COALESCE(p.rating, 0)::text AS rating, p.total_bookings,
             COUNT(DISTINCT b.id)::int AS bookings_count,
             COALESCE(SUM(CASE WHEN b.status = 'completed' THEN b.amount_minor ELSE 0 END), 0)::text AS completed_value_minor,
             COUNT(DISTINCT r.id)::int AS reviews_count
        FROM dj_profiles p
        JOIN users u ON u.id = p.user_id
        LEFT JOIN bookings b ON b.dj_id = p.id AND b.deleted_at IS NULL
        LEFT JOIN dj_reviews r ON r.dj_id = p.id AND r.status = 'published'
       WHERE p.deleted_at IS NULL
       GROUP BY p.id, u.full_name
       ORDER BY p.total_bookings DESC, p.stage_name
       LIMIT 100
    `);
    const items = rows.map((row) => ({
      id: row.id,
      stageName: row.stage_name,
      ownerName: row.owner_name,
      status: row.status,
      verificationStatus: row.verification_status,
      rating: row.rating,
      totalBookings: Number(row.total_bookings ?? 0),
      bookingsCount: Number(row.bookings_count ?? 0),
      completedValueMinor: row.completed_value_minor,
      reviewsCount: Number(row.reviews_count ?? 0),
    }));
    return {
      items,
      totals: {
        djs: items.length,
        verified: items.filter((item) => item.verificationStatus === 'verified').length,
        bookings: items.reduce((sum, item) => sum + item.bookingsCount, 0),
        completedValueMinor: items.reduce((sum, item) => sum + BigInt(item.completedValueMinor), 0n).toString(),
      },
    };
  }
}
