import { sql, uuidv7, type Database } from '@vocalhive/db';

export interface MixhiveJobLogger {
  info(details: Record<string, unknown>, message: string): void;
  warn(details: Record<string, unknown>, message: string): void;
}

/** Remind customers about confirmed bookings that happen within the next two days. */
export async function runMixhiveBookingReminders(db: Database, logger: MixhiveJobLogger): Promise<{ reminders: number }> {
  const started = Date.now();
  const rows = await db.execute<{ id: string; reference: string; status: string; event_date: string }>(sql`
    SELECT b.id, b.reference, b.status, b.event_date::text AS event_date
      FROM bookings b
     WHERE b.deleted_at IS NULL
       AND b.status IN ('paid', 'confirmed')
       AND b.event_date >= current_date
       AND b.event_date <= current_date + interval '2 days'
       AND NOT EXISTS (
         SELECT 1 FROM booking_events e
          WHERE e.booking_id = b.id AND e.note LIKE 'Reminder sent%'
       )
     ORDER BY b.event_date ASC
     LIMIT 100
  `);
  for (const booking of rows) {
    await db.execute(sql`
      INSERT INTO booking_events (id, booking_id, from_status, to_status, note, actor_id, created_at)
      VALUES (${uuidv7()}::uuid, ${booking.id}::uuid, ${booking.status}, ${booking.status},
              ${`Reminder sent for booking ${booking.reference} on ${booking.event_date}`}, NULL, now())
    `);
  }
  const result = { reminders: rows.length, durationMs: Date.now() - started };
  logger.info(result, 'Mixhive booking reminders finished');
  return { reminders: rows.length };
}

/** Complete bookings whose event date has passed and note the current commission rule. */
export async function runMixhiveBookingSettlement(db: Database, logger: MixhiveJobLogger): Promise<{ settled: number }> {
  const started = Date.now();
  const ruleRows = await db.execute<{ rate_percent: string | null }>(sql`
    SELECT rate_percent::text AS rate_percent
      FROM fee_rules
     WHERE key = 'mixhive.commission'
     LIMIT 1
  `);
  const commission = ruleRows[0]?.rate_percent ?? '0';
  const rows = await db.execute<{ id: string; status: string }>(sql`
    SELECT id, status
      FROM bookings
     WHERE deleted_at IS NULL
       AND status IN ('confirmed', 'in_progress')
       AND event_date IS NOT NULL
       AND event_date < current_date
     ORDER BY event_date ASC
     LIMIT 100
  `);
  for (const booking of rows) {
    await db.transaction(async (tx) => {
      await tx.execute(sql`
        UPDATE bookings SET status = 'completed', updated_at = now()
         WHERE id = ${booking.id}::uuid
      `);
      await tx.execute(sql`
        INSERT INTO booking_events (id, booking_id, from_status, to_status, note, actor_id, created_at)
        VALUES (${uuidv7()}::uuid, ${booking.id}::uuid, ${booking.status}, 'completed',
                ${`Auto-settled after event date (commission rule ${commission}%)`}, NULL, now())
      `);
    });
  }
  const result = { settled: rows.length, commissionPercent: commission, durationMs: Date.now() - started };
  logger.info(result, 'Mixhive booking settlement finished');
  return { settled: rows.length };
}

/** Expire stale quotes and unpaid bookings whose event date has passed. */
export async function runMixhiveBookingExpire(db: Database, logger: MixhiveJobLogger): Promise<{ quotes: number; bookings: number }> {
  const started = Date.now();
  const expiredQuotes = await db.execute<{ id: string }>(sql`
    UPDATE booking_quotes
       SET status = 'expired', updated_at = now()
     WHERE status IN ('draft', 'sent', 'active')
       AND expires_at IS NOT NULL
       AND expires_at < now()
    RETURNING id
  `);
  const rows = await db.execute<{ id: string; status: string }>(sql`
    SELECT id, status
      FROM bookings
     WHERE deleted_at IS NULL
       AND status IN ('draft', 'requested', 'quoted', 'negotiating', 'agreed', 'awaiting_payment')
       AND event_date IS NOT NULL
       AND event_date < current_date
     ORDER BY event_date ASC
     LIMIT 100
  `);
  for (const booking of rows) {
    await db.transaction(async (tx) => {
      await tx.execute(sql`
        UPDATE bookings SET status = 'expired', updated_at = now()
         WHERE id = ${booking.id}::uuid
      `);
      await tx.execute(sql`
        INSERT INTO booking_events (id, booking_id, from_status, to_status, note, actor_id, created_at)
        VALUES (${uuidv7()}::uuid, ${booking.id}::uuid, ${booking.status}, 'expired',
                'Booking expired automatically because the event date passed', NULL, now())
      `);
    });
  }
  const result = { quotes: expiredQuotes.length, bookings: rows.length, durationMs: Date.now() - started };
  logger.info(result, 'Mixhive booking expiry finished');
  return { quotes: expiredQuotes.length, bookings: rows.length };
}

/** Move submitted DJ applications with complete documents into review. */
export async function runMixhiveDjVerification(db: Database, logger: MixhiveJobLogger): Promise<{ moved: number }> {
  const started = Date.now();
  const rows = await db.execute<{ id: string }>(sql`
    UPDATE dj_applications
       SET status = 'under_review',
           review_note = 'Verification checks started by scheduler',
           updated_at = now()
     WHERE deleted_at IS NULL
       AND status = 'submitted'
       AND document_urls IS NOT NULL
       AND jsonb_array_length(document_urls) > 0
       AND selfie_url IS NOT NULL
       AND submitted_at IS NOT NULL
       AND submitted_at < now() - interval '1 hour'
    RETURNING id
  `);
  const result = { moved: rows.length, durationMs: Date.now() - started };
  logger.info(result, 'Mixhive DJ verification finished');
  return { moved: rows.length };
}
