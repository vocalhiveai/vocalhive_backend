import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AppEnv } from '@vocalhive/contracts';
import { repoRoot, sql, uuidv7, type Database } from '@vocalhive/db';
import nodemailer, { type Transporter } from 'nodemailer';
import type { Logger } from 'pino';

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function mailer(env: AppEnv): Transporter {
  return nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD ?? '' } : undefined,
    connectionTimeout: 5000,
    greetingTimeout: 5000,
    socketTimeout: 10_000,
  });
}

function localLogo(): Buffer | null {
  for (const candidate of [
    join(repoRoot, 'apps', 'web', 'public', 'assets', 'brand', 'vocalhive-logo-mark.svg'),
    join(process.cwd(), 'apps', 'web', 'public', 'assets', 'brand', 'vocalhive-logo-mark.svg'),
  ]) {
    if (existsSync(candidate)) return readFileSync(candidate);
  }
  return null;
}

function brandedEmail(title: string, body: string, link?: string): {
  html: string;
  attachments: Array<{ filename: string; content: Buffer; contentType: string; cid: string }>;
} {
  const logo = localLogo();
  const attachments = logo
    ? [{ filename: 'vocalhive-logo.svg', content: logo, contentType: 'image/svg+xml', cid: 'vocalhive-logo' }]
    : [];
  const image = logo ? '<img src="cid:vocalhive-logo" alt="VocalHive" width="44" height="44" style="display:block;margin-bottom:12px" />' : '';
  const linkHtml = link ? `<p style="margin:18px 0 0"><a href="${escapeHtml(link)}" style="color:#1b57d0">Open in the console</a></p>` : '';
  return {
    html: `<!doctype html><html><body style="margin:0;padding:24px;background:#f4f6fc;font-family:Arial,sans-serif;color:#0f1f3d">
      <div style="max-width:620px;margin:0 auto;background:#fff;border:1px solid #e2e8f3;border-radius:14px;padding:28px">
        ${image}<h1 style="margin:0 0 12px;font-size:20px">${escapeHtml(title)}</h1>
        <div style="font-size:14px;line-height:1.6;color:#334155">${escapeHtml(body).replace(/\n/g, '<br />')}</div>
        ${linkHtml}<p style="margin:24px 0 0;font-size:12px;color:#64748b">VocalHive Super Admin</p>
      </div></body></html>`,
    attachments,
  };
}

async function sendEmail(env: AppEnv, to: string, subject: string, title: string, body: string, link?: string): Promise<string> {
  const template = brandedEmail(title, body, link);
  const info = await mailer(env).sendMail({
    from: env.MAIL_FROM,
    to,
    subject,
    html: template.html,
    text: body,
    attachments: template.attachments,
  });
  return info.messageId;
}

async function deliverStored(db: Database, env: AppEnv, deliveryId: string, logger: Logger): Promise<void> {
  const rows = await db.execute<{
    id: string;
    user_id: string;
    channel: string;
    status: string;
    email: string | null;
    title: string | null;
    body: string | null;
    deep_link: string | null;
  }>(sql`
    SELECT d.id, d.user_id, d.channel, d.status, u.email, n.title, n.body, n.deep_link
      FROM notification_deliveries d
      INNER JOIN users u ON u.id = d.user_id
      LEFT JOIN notifications n ON n.id = d.notification_id
     WHERE d.id = ${deliveryId}
     LIMIT 1
  `);
  const row = rows[0];
  if (!row) throw new Error(`Notification delivery ${deliveryId} not found`);
  if (row.status === 'sent') return;
  const title = row.title ?? 'VocalHive update';
  const body = row.body ?? 'You have a new notification.';
  try {
    let providerRef = `local-${row.channel}`;
    if (row.channel === 'email') {
      if (!row.email) throw new Error('User has no email address');
      providerRef = await sendEmail(env, row.email, title, title, body, row.deep_link ?? undefined);
    }
    await db.execute(sql`
      UPDATE notification_deliveries
         SET status = 'sent', provider_ref = ${providerRef}, failure_reason = null,
             attempts = attempts + 1, sent_at = now(), updated_at = now()
       WHERE id = ${deliveryId}
    `);
  } catch (error) {
    const message = (error instanceof Error ? error.message : String(error)).slice(0, 500);
    await db.execute(sql`
      UPDATE notification_deliveries
         SET status = 'failed', failure_reason = ${message}, attempts = attempts + 1, updated_at = now()
       WHERE id = ${deliveryId}
    `);
    logger.warn({ deliveryId, err: message }, 'Notification delivery failed');
    throw error;
  }
}

/** Process a notifications.send job (campaign delivery, retry or inline notification payload). */
export async function runNotificationSend(db: Database, env: AppEnv, logger: Logger, data: Record<string, unknown>): Promise<unknown> {
  if (typeof data.deliveryId === 'string') {
    await deliverStored(db, env, data.deliveryId, logger);
    return { deliveryId: data.deliveryId };
  }
  const userId = typeof data.userId === 'string' ? data.userId : '';
  if (!userId) return { skipped: true };
  const channel = typeof data.channel === 'string' ? data.channel : 'in_app';
  const title = typeof data.title === 'string' ? data.title : 'VocalHive update';
  const body = typeof data.body === 'string' ? data.body : '';
  const deepLink = typeof data.deepLink === 'string' ? data.deepLink : null;
  const templateKey = typeof data.templateKey === 'string' ? data.templateKey : null;
  const notificationId = uuidv7();
  const deliveryId = uuidv7();
  await db.execute(sql`
    INSERT INTO notifications (id, user_id, template_key, channel, title, body, deep_link)
    VALUES (${notificationId}, ${userId}, ${templateKey}, ${channel}, ${title}, ${body}, ${deepLink})
  `);
  await db.execute(sql`
    INSERT INTO notification_deliveries (id, notification_id, user_id, channel, status)
    VALUES (${deliveryId}, ${notificationId}, ${userId}, ${channel}, 'pending')
  `);
  await deliverStored(db, env, deliveryId, logger);
  return { notificationId, deliveryId };
}

/** Retry a failed delivery through the provider. */
export async function runNotificationRetry(db: Database, env: AppEnv, logger: Logger, data: Record<string, unknown>): Promise<unknown> {
  if (typeof data.deliveryId !== 'string') return { skipped: true };
  await deliverStored(db, env, data.deliveryId, logger);
  return { deliveryId: data.deliveryId };
}

/** Queue due scheduled campaigns and their deliveries through the outbox. */
export async function runScheduledCampaigns(db: Database, logger: Logger): Promise<unknown> {
  const due = await db.execute<{ id: string }>(sql`
    SELECT id FROM notification_campaigns
     WHERE status = 'scheduled' AND scheduled_at IS NOT NULL AND scheduled_at <= now()
     ORDER BY scheduled_at ASC LIMIT 20
  `);
  let campaigns = 0;
  let deliveries = 0;
  for (const item of due) {
    const result = await db.transaction(async (tx) => {
      const rows = await tx.execute<{
        id: string;
        title: string;
        body: string;
        channels: unknown;
        audience: unknown;
        deep_link: string | null;
      }>(sql`
        SELECT id, title, body, channels, audience, deep_link
          FROM notification_campaigns
         WHERE id = ${item.id} AND status = 'scheduled' AND scheduled_at <= now()
         FOR UPDATE SKIP LOCKED
      `);
      const campaign = rows[0];
      if (!campaign) return { campaign: false, deliveries: 0 };
      const channels = Array.isArray(campaign.channels) ? campaign.channels.filter((value): value is string => typeof value === 'string') : [];
      const audience = campaign.audience && typeof campaign.audience === 'object' ? (campaign.audience as Record<string, unknown>) : {};
      const segment = typeof audience.segment === 'string' ? audience.segment : 'all';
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
      const users = await tx.execute<{ id: string; email: string | null }>(sql`
        SELECT u.id, u.email FROM users u WHERE ${segmentFilter} ORDER BY u.created_at ASC LIMIT 500
      `);
      if (channels.length === 0 || users.length === 0) {
        await tx.execute(sql`
          UPDATE notification_campaigns
             SET status = 'failed', updated_at = now(),
                 stats = ${JSON.stringify({ reason: channels.length === 0 ? 'No channels selected' : 'No users in the selected audience' })}::jsonb
           WHERE id = ${campaign.id}
        `);
        return { campaign: true, deliveries: 0 };
      }
      const templateKey = typeof audience.templateKey === 'string' ? audience.templateKey : null;
      let created = 0;
      for (const user of users) {
        for (const channel of channels) {
          const notificationId = uuidv7();
          const deliveryId = uuidv7();
          await tx.execute(sql`
            INSERT INTO notifications (id, user_id, template_key, channel, title, body, deep_link)
            VALUES (${notificationId}, ${user.id}, ${templateKey}, ${channel}, ${campaign.title}, ${campaign.body}, ${campaign.deep_link})
          `);
          const missingEmail = channel === 'email' && !user.email;
          await tx.execute(sql`
            INSERT INTO notification_deliveries (id, notification_id, campaign_id, user_id, channel, status, failure_reason)
            VALUES (${deliveryId}, ${notificationId}, ${campaign.id}, ${user.id}, ${channel}, ${missingEmail ? 'failed' : 'pending'}, ${missingEmail ? 'User has no email address' : null})
          `);
          if (!missingEmail) {
            const payload = JSON.stringify({ queue: 'notifications.send', jobName: 'send', data: { deliveryId } });
            await tx.execute(sql`
              INSERT INTO outbox_events (id, event_type, aggregate_type, aggregate_id, payload)
              VALUES (${uuidv7()}, 'operations.notification.send', 'notification_delivery', ${deliveryId}, ${payload}::jsonb)
            `);
          }
          created += 1;
        }
      }
      await tx.execute(sql`
        UPDATE notification_campaigns
           SET status = 'sent', sent_at = now(), updated_at = now(),
               stats = ${JSON.stringify({ recipients: users.length, deliveries: created, channels, segment, source: 'schedule' })}::jsonb
         WHERE id = ${campaign.id}
      `);
      return { campaign: true, deliveries: created };
    });
    if (result.campaign) campaigns += 1;
    deliveries += result.deliveries;
  }
  if (campaigns > 0) logger.info({ campaigns, deliveries }, 'Scheduled campaigns queued');
  return { campaigns, deliveries };
}

/** Process a queued report export row (the API normally completes exports inline). */
export async function runReportExport(db: Database, logger: Logger, data: Record<string, unknown>): Promise<unknown> {
  if (typeof data.exportId !== 'string') return { skipped: true };
  const rows = await db.execute<{ id: string; status: string; file_name: string | null }>(sql`
    SELECT id, status, file_name FROM report_exports WHERE id = ${data.exportId} LIMIT 1
  `);
  const row = rows[0];
  if (!row) return { skipped: true };
  if (row.status === 'completed') return { exportId: row.id, status: row.status };
  await db.execute(sql`
    UPDATE report_exports SET status = 'completed', completed_at = now() WHERE id = ${row.id}
  `);
  logger.info({ exportId: row.id }, 'Report export completed');
  return { exportId: row.id, status: 'completed' };
}

function nextRunFor(schedule: string, from = new Date()): Date {
  const next = new Date(from);
  if (schedule === 'weekly') next.setUTCDate(next.getUTCDate() + 7);
  else if (schedule === 'monthly') next.setUTCMonth(next.getUTCMonth() + 1);
  else next.setUTCDate(next.getUTCDate() + 1);
  return next;
}

/** Send due scheduled report emails with the local brand mark embedded. */
export async function runScheduledReports(db: Database, env: AppEnv, logger: Logger): Promise<unknown> {
  const due = await db.execute<{
    id: string;
    report_key: string;
    format: string;
    schedule: string;
    recipients: unknown;
    params: unknown;
  }>(sql`
    SELECT id, report_key, format, schedule, recipients, params
      FROM scheduled_reports
     WHERE is_active = true AND next_run_at IS NOT NULL AND next_run_at <= now()
     ORDER BY next_run_at ASC
     LIMIT 20
  `);
  let sent = 0;
  const appBase = (process.env.NEXT_PUBLIC_APP_URL ?? 'http://127.0.0.1:3000').replace(/\/+$/, '');
  for (const row of due) {
    const recipients = Array.isArray(row.recipients) ? row.recipients.filter((item): item is string => typeof item === 'string') : [];
    const params = row.params && typeof row.params === 'object' ? (row.params as Record<string, unknown>) : {};
    const query = new URLSearchParams({ report: row.report_key });
    if (typeof params.from === 'string') query.set('from', params.from);
    if (typeof params.to === 'string') query.set('to', params.to);
    const link = `${appBase}/platform/reports?${query.toString()}`;
    const subject = `Scheduled ${row.report_key} report (${row.format.toUpperCase()})`;
    const body = `Your scheduled ${row.report_key} report is ready. Open the report hub to view the latest data and export it.`;
    let delivered = false;
    for (const recipient of recipients) {
      try {
        await sendEmail(env, recipient, subject, `Scheduled report: ${row.report_key}`, body, link);
        delivered = true;
      } catch (error) {
        logger.warn({ reportId: row.id, recipient, err: error instanceof Error ? error.message : String(error) }, 'Scheduled report email failed');
      }
    }
    await db.execute(sql`
      UPDATE scheduled_reports
         SET last_run_at = now(), next_run_at = ${nextRunFor(row.schedule)}, updated_at = now()
       WHERE id = ${row.id}
    `);
    if (delivered) sent += 1;
  }
  if (due.length > 0) logger.info({ due: due.length, sent }, 'Scheduled report run finished');
  return { due: due.length, sent };
}
