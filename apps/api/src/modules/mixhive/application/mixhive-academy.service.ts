import { Injectable } from '@nestjs/common';
import { and, certificates, count, courses, desc, enrollments, eq, ilike, lessons, or, quizAttempts, quizzes, sql, users, uuidv7, type SQL } from '@vocalhive/db';
import type {
  MixhiveAcademyQuery,
  MixhiveCourseCreate,
  MixhiveCourseUpdate,
  MixhiveCoursesQuery,
  MixhiveLessonCreate,
} from '@vocalhive/contracts';
import type { RequestActor } from '../../../platform/api/auth-metadata.js';
import { KernelError } from '../../../platform/domain/errors.js';
import { DatabaseService } from '../../../platform/infrastructure/database.service.js';
import { MixhiveEventsService } from './mixhive-events.service.js';
import { escapeLike, isoText, pageMeta, toNumber } from './mixhive-query.js';

function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);
}

type CourseRow = typeof courses.$inferSelect;

/** Mixhive Academy courses, lessons, enrolments, quiz attempts and certificates. */
@Injectable()
export class MixhiveAcademyService {
  constructor(
    private readonly database: DatabaseService,
    private readonly events: MixhiveEventsService,
  ) {}

  private mapCourse(course: CourseRow) {
    return {
      id: course.id,
      slug: course.slug,
      title: course.title,
      description: course.description,
      level: course.level,
      priceMinor: course.priceMinor.toString(),
      currency: course.currency,
      status: course.status,
      lessonsCount: course.lessonsCount,
      createdAt: course.createdAt.toISOString(),
      updatedAt: course.updatedAt.toISOString(),
    };
  }

  private async getCourse(id: string) {
    const rows = await this.database.db.select().from(courses).where(eq(courses.id, id)).limit(1);
    const course = rows[0];
    if (!course) throw new KernelError('NOT_FOUND', 'Course not found', 404);
    return course;
  }

  async listCourses(query: MixhiveCoursesQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.status) filters.push(eq(courses.status, query.status));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const search = or(ilike(courses.title, pattern), ilike(courses.slug, pattern), ilike(courses.description, pattern));
      if (search) filters.push(search);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(courses).where(where),
      db
        .select()
        .from(courses)
        .where(where)
        .orderBy(desc(courses.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return { items: rows.map((course) => this.mapCourse(course)), meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize) };
  }

  async createCourse(actor: RequestActor, input: MixhiveCourseCreate) {
    const db = this.database.db;
    const slug = input.slug ?? slugify(input.title);
    if (!slug) throw new KernelError('VALIDATION_ERROR', 'Course slug could not be generated', 400);
    const existing = await db.select({ id: courses.id }).from(courses).where(eq(courses.slug, slug)).limit(1);
    if (existing[0]) throw new KernelError('CONFLICT', 'A course with this slug already exists', 409);
    const inserted = await db
      .insert(courses)
      .values({
        id: uuidv7(),
        slug,
        title: input.title,
        description: input.description ?? null,
        level: input.level,
        priceMinor: BigInt(input.priceMinor),
        status: input.status,
        createdBy: actor.adminId,
      })
      .returning();
    const course = inserted[0];
    if (!course) throw new KernelError('UNKNOWN', 'Could not create course', 500);
    return { before: { note: input.reason }, course: this.mapCourse(course) };
  }

  async updateCourse(id: string, input: MixhiveCourseUpdate) {
    const db = this.database.db;
    const existing = await this.getCourse(id);
    const changes: Partial<typeof courses.$inferInsert> = { updatedAt: new Date() };
    if (input.title !== undefined) changes.title = input.title;
    if (input.description !== undefined) changes.description = input.description;
    if (input.level !== undefined) changes.level = input.level;
    if (input.priceMinor !== undefined) changes.priceMinor = BigInt(input.priceMinor);
    const updated = await db.update(courses).set(changes).where(eq(courses.id, id)).returning();
    const course = updated[0];
    if (!course) throw new KernelError('UNKNOWN', 'Could not update course', 500);
    return { before: { title: existing.title, priceMinor: existing.priceMinor.toString(), note: input.reason }, course: this.mapCourse(course) };
  }

  async courseAction(id: string, action: 'publish' | 'archive', reason: string) {
    const db = this.database.db;
    const existing = await this.getCourse(id);
    if (action === 'publish') {
      if (existing.status === 'published') throw new KernelError('INVALID_STATE', 'Course is already published', 409);
      const publishedLessons = await db
        .select({ value: count() })
        .from(lessons)
        .where(and(eq(lessons.courseId, id), eq(lessons.isPublished, true)));
      if (toNumber(publishedLessons[0]?.value) === 0) {
        throw new KernelError('INVALID_STATE', 'Publish at least one lesson before publishing the course', 409);
      }
    } else if (existing.status === 'archived') {
      throw new KernelError('INVALID_STATE', 'Course is already archived', 409);
    }
    const status = action === 'publish' ? 'published' : 'archived';
    const updated = await db.update(courses).set({ status, updatedAt: new Date() }).where(eq(courses.id, id)).returning();
    const course = updated[0];
    if (!course) throw new KernelError('UNKNOWN', 'Could not update course status', 500);
    return { before: { status: existing.status, note: reason }, course: this.mapCourse(course) };
  }

  async createLesson(courseId: string, input: MixhiveLessonCreate) {
    const db = this.database.db;
    await this.getCourse(courseId);
    const orderRows = await db
      .select({ value: sql<number>`coalesce(max(${lessons.sortOrder}), -1)::int` })
      .from(lessons)
      .where(eq(lessons.courseId, courseId));
    const sortOrder = toNumber(orderRows[0]?.value) + 1;
    const id = uuidv7();
    await db.transaction(async (tx) => {
      await tx.insert(lessons).values({
        id,
        courseId,
        title: input.title,
        content: input.content ?? null,
        durationSeconds: input.durationSeconds,
        sortOrder,
        isPublished: input.isPublished,
      });
      await tx
        .update(courses)
        .set({ lessonsCount: sql`${courses.lessonsCount} + 1`, updatedAt: new Date() })
        .where(eq(courses.id, courseId));
    });
    const rows = await db.select().from(lessons).where(eq(lessons.id, id)).limit(1);
    const lesson = rows[0];
    if (!lesson) throw new KernelError('UNKNOWN', 'Could not create lesson', 500);
    return {
      before: { note: input.reason },
      lesson: {
        id: lesson.id,
        courseId: lesson.courseId,
        title: lesson.title,
        content: lesson.content,
        durationSeconds: lesson.durationSeconds,
        sortOrder: lesson.sortOrder,
        isPublished: lesson.isPublished,
        createdAt: lesson.createdAt.toISOString(),
      },
    };
  }

  async listEnrolments(query: MixhiveAcademyQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.status) filters.push(eq(enrollments.status, query.status));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const search = or(ilike(courses.title, pattern), ilike(users.fullName, pattern), ilike(users.email, pattern));
      if (search) filters.push(search);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db
        .select({ value: count() })
        .from(enrollments)
        .innerJoin(courses, eq(enrollments.courseId, courses.id))
        .innerJoin(users, eq(enrollments.userId, users.id))
        .where(where),
      db
        .select({ enrollment: enrollments, courseTitle: courses.title, user: users })
        .from(enrollments)
        .innerJoin(courses, eq(enrollments.courseId, courses.id))
        .innerJoin(users, eq(enrollments.userId, users.id))
        .where(where)
        .orderBy(desc(enrollments.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map(({ enrollment, courseTitle, user }) => ({
        id: enrollment.id,
        courseId: enrollment.courseId,
        courseTitle,
        userId: enrollment.userId,
        userName: user.fullName,
        userEmail: user.email,
        status: enrollment.status,
        progressPercent: enrollment.progressPercent,
        completedAt: isoText(enrollment.completedAt),
        createdAt: enrollment.createdAt.toISOString(),
      })),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async listQuizAttempts(query: MixhiveAcademyQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.status === 'passed') filters.push(eq(quizAttempts.passed, true));
    if (query.status === 'failed') filters.push(eq(quizAttempts.passed, false));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const search = or(ilike(quizzes.title, pattern), ilike(courses.title, pattern), ilike(users.fullName, pattern));
      if (search) filters.push(search);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db
        .select({ value: count() })
        .from(quizAttempts)
        .innerJoin(quizzes, eq(quizAttempts.quizId, quizzes.id))
        .innerJoin(lessons, eq(quizzes.lessonId, lessons.id))
        .innerJoin(courses, eq(lessons.courseId, courses.id))
        .innerJoin(users, eq(quizAttempts.userId, users.id))
        .where(where),
      db
        .select({
          attempt: quizAttempts,
          quizTitle: quizzes.title,
          courseTitle: courses.title,
          user: users,
        })
        .from(quizAttempts)
        .innerJoin(quizzes, eq(quizAttempts.quizId, quizzes.id))
        .innerJoin(lessons, eq(quizzes.lessonId, lessons.id))
        .innerJoin(courses, eq(lessons.courseId, courses.id))
        .innerJoin(users, eq(quizAttempts.userId, users.id))
        .where(where)
        .orderBy(desc(quizAttempts.attemptedAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map(({ attempt, quizTitle, courseTitle, user }) => ({
        id: attempt.id,
        quizId: attempt.quizId,
        quizTitle,
        courseTitle,
        userId: attempt.userId,
        userName: user.fullName,
        scorePercent: attempt.scorePercent,
        passed: attempt.passed,
        attemptedAt: attempt.attemptedAt.toISOString(),
      })),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  private mapCertificate(
    certificate: typeof certificates.$inferSelect,
    courseTitle: string | null,
    user: { fullName: string; email: string | null } | null,
  ) {
    return {
      id: certificate.id,
      enrollmentId: certificate.enrollmentId,
      courseId: certificate.courseId,
      courseTitle: courseTitle ?? '',
      userId: certificate.userId,
      userName: user?.fullName ?? '',
      userEmail: user?.email ?? '',
      code: certificate.code,
      issuedAt: certificate.issuedAt.toISOString(),
      status: certificate.status,
    };
  }

  async listCertificates(query: MixhiveAcademyQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.status) filters.push(eq(certificates.status, query.status));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const search = or(ilike(certificates.code, pattern), ilike(courses.title, pattern), ilike(users.fullName, pattern));
      if (search) filters.push(search);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db
        .select({ value: count() })
        .from(certificates)
        .innerJoin(courses, eq(certificates.courseId, courses.id))
        .innerJoin(users, eq(certificates.userId, users.id))
        .where(where),
      db
        .select({ certificate: certificates, courseTitle: courses.title, user: users })
        .from(certificates)
        .innerJoin(courses, eq(certificates.courseId, courses.id))
        .innerJoin(users, eq(certificates.userId, users.id))
        .where(where)
        .orderBy(desc(certificates.issuedAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map((row) => this.mapCertificate(row.certificate, row.courseTitle, row.user)),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async verifyCertificate(code: string) {
    const rows = await this.database.db
      .select({ certificate: certificates, courseTitle: courses.title, user: users })
      .from(certificates)
      .innerJoin(courses, eq(certificates.courseId, courses.id))
      .innerJoin(users, eq(certificates.userId, users.id))
      .where(eq(certificates.code, code))
      .limit(1);
    const row = rows[0];
    if (!row) return { valid: false, certificate: null };
    return {
      valid: row.certificate.status === 'valid',
      certificate: this.mapCertificate(row.certificate, row.courseTitle, row.user),
    };
  }

  async retakeCertificate(id: string, reason: string) {
    const db = this.database.db;
    const rows = await db
      .select({ certificate: certificates, courseTitle: courses.title, user: users })
      .from(certificates)
      .innerJoin(courses, eq(certificates.courseId, courses.id))
      .innerJoin(users, eq(certificates.userId, users.id))
      .where(eq(certificates.id, id))
      .limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('NOT_FOUND', 'Certificate not found', 404);
    if (row.certificate.status !== 'valid') throw new KernelError('INVALID_STATE', 'Only a valid certificate can be reset for a retake', 409);
    const enrollmentRows = row.certificate.enrollmentId
      ? await db.select().from(enrollments).where(eq(enrollments.id, row.certificate.enrollmentId)).limit(1)
      : await db
          .select()
          .from(enrollments)
          .where(and(eq(enrollments.courseId, row.certificate.courseId), eq(enrollments.userId, row.certificate.userId)))
          .limit(1);
    const enrollment = enrollmentRows[0];
    const now = new Date();
    let outboxId = '';
    await db.transaction(async (tx) => {
      await tx.update(certificates).set({ status: 'revoked', updatedAt: now }).where(eq(certificates.id, id));
      if (enrollment) {
        await tx
          .update(enrollments)
          .set({ status: 'in_progress', progressPercent: 0, completedAt: null, updatedAt: now })
          .where(eq(enrollments.id, enrollment.id));
      }
      outboxId = await this.events.queueNotification(tx, {
        eventType: 'mixhive.academy.retake_required',
        aggregateType: 'certificate',
        aggregateId: id,
        userId: row.certificate.userId,
        title: 'Academy certificate reset',
        body: `Your certificate for ${row.courseTitle} was reset for a retake: ${reason}`,
      });
    });
    await this.events.wake(outboxId);
    const updated = await db.select().from(certificates).where(eq(certificates.id, id)).limit(1);
    const certificate = updated[0] ?? { ...row.certificate, status: 'revoked' };
    return {
      before: { status: row.certificate.status, enrollmentId: enrollment?.id ?? null },
      certificate: this.mapCertificate(certificate, row.courseTitle, row.user),
    };
  }
}
