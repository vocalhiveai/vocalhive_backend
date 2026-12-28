import { Inject, Injectable } from '@nestjs/common';
import {
  type AlertRuleCreate,
  type AlertRuleUpdate,
  type BrandingAssetInput,
  type ErrorIssuesQuery,
  type GovernanceSettingCategory,
  type IncidentCreate,
  type IpAllowlistCreate,
  type LoginAttemptsQuery,
  type MonitoringQueueAction,
  type SecuritySessionsQuery,
  type TwoFactorPolicyInput,
} from '@vocalhive/contracts';
import {
  alertRules,
  and,
  asc,
  count,
  desc,
  eq,
  errorEvents,
  errorIssues,
  featureFlags,
  ilike,
  incidents,
  ipAllowlist,
  or,
  securityEvents,
  sql,
  systemSettings,
  uuidv7,
  type SQL,
} from '@vocalhive/db';
import type { Logger } from 'pino';
import type { RequestActor } from '../../../platform/api/auth-metadata.js';
import { KernelError } from '../../../platform/domain/errors.js';
import { assertUploadAllowed } from '../../../platform/domain/storage-policy.js';
import { HealthService } from '../../../platform/application/health.service.js';
import { ConfigService } from '../../../platform/infrastructure/config.service.js';
import { DatabaseService } from '../../../platform/infrastructure/database.service.js';
import { APP_LOGGER } from '../../../platform/infrastructure/logger.js';
import { QueueService } from '../../../platform/infrastructure/queue.service.js';
import { RealtimeGateway } from '../../../platform/infrastructure/realtime.gateway.js';
import { RedisService } from '../../../platform/infrastructure/redis.service.js';
import { StorageService } from '../../../platform/infrastructure/storage.service.js';
import { AdminSecurityService } from '../../iam/application/admin-security.service.js';

const SETTINGS_CACHE_KEY = 'vh:governance:settings';
const SETTINGS_CACHE_TTL_SECONDS = 60;
const TWO_FACTOR_SETTING_KEY = 'two_factor_policy';

const SETTING_LABELS: Record<string, string> = {
  platform_name: 'Platform name',
  support_email: 'Support email',
  default_currency: 'Default currency',
  timezone: 'Timezone',
  primary_color: 'Primary colour',
  logo_url: 'Logo URL',
  favicon_url: 'Favicon URL',
  wordmark_url: 'Wordmark URL',
  brand_tagline: 'Brand tagline',
  currencies: 'Currencies',
  languages: 'Languages',
  default_locale: 'Default locale',
  default_provider: 'Default provider',
  settlement_bank: 'Settlement bank',
  payout_delay_days: 'Payout delay (days)',
  webhook_url: 'Webhook URL',
  email_from_name: 'Email sender name',
  email_from_address: 'Email sender address',
  sms_sender_id: 'SMS sender ID',
  sms_provider: 'SMS provider',
  sms_webhook_url: 'SMS webhook URL',
  storage_driver: 'Storage driver',
  public_bucket: 'Public bucket',
  media_bucket: 'Media bucket',
  private_bucket: 'Private bucket',
  exports_bucket: 'Exports bucket',
  max_upload_mb: 'Max upload size (MB)',
  maintenance_mode: 'Maintenance mode',
  maintenance_message: 'Maintenance message',
  announcement_banner: 'Announcement banner',
  announcement_enabled: 'Show announcement banner',
  banner_link: 'Banner link',
};

function labelForKey(key: string): string {
  return SETTING_LABELS[key] ?? key.replace(/_/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());
}

function pageMeta(total: number, page: number, pageSize: number) {
  return { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function assertSafeSettingValue(key: string, value: unknown): void {
  if (typeof value !== 'string') return;
  if (!/(^|_)(url|endpoint|link)$/i.test(key)) return;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.startsWith('/')) return;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new KernelError('VALIDATION_ERROR', `${labelForKey(key)} must be a valid URL`, 400);
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new KernelError('VALIDATION_ERROR', `${labelForKey(key)} must use http or https`, 400);
  }
  if (parsed.username || parsed.password) {
    throw new KernelError('VALIDATION_ERROR', `${labelForKey(key)} must not contain credentials`, 400);
  }
  if (isPrivateHost(parsed.hostname)) {
    throw new KernelError('VALIDATION_ERROR', `${labelForKey(key)} must not point to a local or private network host`, 400);
  }
}

function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (host === 'localhost' || host === '::1' || host === '::' || host === '0.0.0.0' || host.endsWith('.local') || host.endsWith('.internal')) return true;
  if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host)) return true;
  const match = /^172\.(\d+)\./.exec(host);
  if (match && Number(match[1]) >= 16 && Number(match[1]) <= 31) return true;
  if (!host.includes(':')) return false;
  if (host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80:')) return true;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(host)?.[1];
  if (mapped) return isPrivateHost(mapped);
  const mappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host);
  if (mappedHex) {
    const high = Number.parseInt(mappedHex[1] ?? '0', 16);
    const low = Number.parseInt(mappedHex[2] ?? '0', 16);
    return isPrivateHost([high >> 8, high & 255, low >> 8, low & 255].join('.'));
  }
  return false;
}

export interface CachedSettings {
  settings: Record<string, Record<string, unknown>>;
  items: Array<{
    key: string;
    label: string;
    category: GovernanceSettingCategory;
    value: unknown;
    updatedAt: string;
    updatedBy: string | null;
  }>;
  featureFlags: Array<{
    id: string;
    key: string;
    description: string | null;
    enabled: boolean;
    rules: unknown;
    updatedAt: string;
  }>;
  twoFactorPolicy: { enforceForAll: boolean; enforceForRoles: string[] };
}

/** Governance module (build.md Phase 14): settings, security center, monitoring and error logs. */
@Injectable()
export class GovernanceService {
  constructor(
    private readonly database: DatabaseService,
    private readonly config: ConfigService,
    private readonly redis: RedisService,
    private readonly storage: StorageService,
    private readonly queues: QueueService,
    private readonly health: HealthService,
    private readonly realtime: RealtimeGateway,
    private readonly adminSecurity: AdminSecurityService,
    @Inject(APP_LOGGER) private readonly logger: Logger,
  ) {}

  private async invalidateSettingsCache(): Promise<void> {
    try {
      await this.redis.client.del(SETTINGS_CACHE_KEY);
    } catch {
      // Cache invalidation failure must not block saving settings.
    }
  }

  async getSettings(): Promise<CachedSettings> {
    try {
      const cached = await this.redis.client.get(SETTINGS_CACHE_KEY);
      if (cached) return JSON.parse(cached) as CachedSettings;
    } catch {
      // Redis down: read directly from the database.
    }
    const [rows, flags] = await Promise.all([
      this.database.db.select().from(systemSettings).orderBy(asc(systemSettings.category), asc(systemSettings.key)),
      this.database.db.select().from(featureFlags).orderBy(asc(featureFlags.key)),
    ]);
    const settings: Record<string, Record<string, unknown>> = {};
    const items = rows
      .filter((row) => row.category !== 'security' && !row.key.startsWith('security.'))
      .map((row) => {
        const category = row.category as GovernanceSettingCategory;
        settings[category] ??= {};
        // JSON settings may hold a scalar, array or object.
        const value = row.value as unknown;
        settings[category][row.key] = value;
        return {
          key: row.key,
          label: labelForKey(row.key),
          category,
          value,
          updatedAt: row.updatedAt.toISOString(),
          updatedBy: row.updatedBy,
        };
      });
    const rawPolicy = asRecord(rows.find((row) => row.key === TWO_FACTOR_SETTING_KEY)?.value);
    const result: CachedSettings = {
      settings,
      items,
      featureFlags: flags.map((flag) => ({
        id: flag.id,
        key: flag.key,
        description: flag.description,
        enabled: flag.enabled,
        rules: flag.rules,
        updatedAt: flag.updatedAt.toISOString(),
      })),
      twoFactorPolicy: {
        enforceForAll: rawPolicy.enforceForAll === true,
        enforceForRoles: Array.isArray(rawPolicy.enforceForRoles)
          ? rawPolicy.enforceForRoles.filter((value): value is string => typeof value === 'string')
          : [],
      },
    };
    try {
      await this.redis.client.set(SETTINGS_CACHE_KEY, JSON.stringify(result), 'EX', SETTINGS_CACHE_TTL_SECONDS);
    } catch {
      // Cache write failure does not affect the response.
    }
    return result;
  }

  async updateSettings(
    actor: RequestActor,
    input: { category: GovernanceSettingCategory; values: Record<string, unknown>; reason: string },
  ): Promise<{ data: CachedSettings; before: Record<string, unknown> }> {
    const current = await this.getSettings();
    const before = { ...(current.settings[input.category] ?? {}) };
    const entries = Object.entries(input.values).filter(([key]) => !key.startsWith('security.'));
    if (entries.length === 0) throw new KernelError('VALIDATION_ERROR', 'No settings were provided', 400);
    for (const [key, value] of entries) {
      if (!/^[a-z][a-z0-9_.-]{1,60}$/i.test(key)) {
        throw new KernelError('VALIDATION_ERROR', `Invalid setting key: ${key}`, 400);
      }
      assertSafeSettingValue(key, value);
    }
    const db = this.database.db;
    for (const [key, value] of entries) {
      await db.execute(sql`
        INSERT INTO system_settings (id, key, value, category, updated_by, created_at, updated_at)
        VALUES (${uuidv7()}::uuid, ${key}, ${JSON.stringify(value)}::jsonb, ${input.category}, ${actor.adminId}, now(), now())
        ON CONFLICT (key) DO UPDATE SET
          value = EXCLUDED.value,
          category = EXCLUDED.category,
          updated_by = EXCLUDED.updated_by,
          updated_at = now()
      `);
    }
    await this.invalidateSettingsCache();
    return { data: await this.getSettings(), before };
  }

  async updateFeatureFlag(
    actor: RequestActor,
    key: string,
    input: { enabled?: boolean; description?: string | null; reason: string },
  ): Promise<{ data: CachedSettings['featureFlags'][number]; before: Record<string, unknown> }> {
    const rows = await this.database.db.select().from(featureFlags).where(eq(featureFlags.key, key)).limit(1);
    const flag = rows[0];
    if (!flag) throw new KernelError('NOT_FOUND', 'Feature flag not found', 404);
    const before = { key: flag.key, enabled: flag.enabled, description: flag.description };
    const updated = await this.database.db
      .update(featureFlags)
      .set({
        ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        updatedBy: actor.adminId,
        updatedAt: new Date(),
      })
      .where(eq(featureFlags.id, flag.id))
      .returning();
    await this.invalidateSettingsCache();
    const next = updated[0];
    if (!next) throw new KernelError('INTERNAL_ERROR', 'Feature flag update failed', 500);
    return {
      data: {
        id: next.id,
        key: next.key,
        description: next.description,
        enabled: next.enabled,
        rules: next.rules,
        updatedAt: next.updatedAt.toISOString(),
      },
      before,
    };
  }

  async uploadBrandingAsset(
    actor: RequestActor,
    input: BrandingAssetInput,
  ): Promise<{ data: { key: string; url: string; contentType: string; sizeBytes: number }; before: Record<string, unknown> }> {
    const buffer = Buffer.from(input.dataBase64, 'base64');
    if (buffer.length === 0) throw new KernelError('VALIDATION_ERROR', 'The uploaded file is empty', 400);
    assertUploadAllowed('public', input.contentType, buffer.length);
    const extension = input.contentType === 'image/png' ? 'png' : input.contentType === 'image/webp' ? 'webp' : 'jpg';
    const key = `branding/${input.kind}-${uuidv7()}.${extension}`;
    await this.storage.putObject('public', key, buffer, input.contentType);
    const base = this.config.get('S3_PUBLIC_ORIGIN').replace(/\/+$/, '');
    const url = `${base}/${key}`;
    const settingKey = input.kind === 'logo' ? 'logo_url' : 'favicon_url';
    const current = await this.getSettings();
    const before = { [settingKey]: current.settings.branding?.[settingKey] ?? null };
    await this.database.db.execute(sql`
      INSERT INTO system_settings (id, key, value, category, updated_by, created_at, updated_at)
      VALUES (${uuidv7()}::uuid, ${settingKey}, ${JSON.stringify(url)}::jsonb, 'branding', ${actor.adminId}, now(), now())
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, category = 'branding', updated_by = EXCLUDED.updated_by, updated_at = now()
    `);
    await this.invalidateSettingsCache();
    return { data: { key, url, contentType: input.contentType, sizeBytes: buffer.length }, before };
  }

  // ---------------------------------------------------------------- Security center

  private async recordSecurityEvent(
    actor: RequestActor,
    type: string,
    severity: 'info' | 'warning' | 'critical',
    description: string,
    metadata?: Record<string, unknown>,
  ) {
    await this.database.db.insert(securityEvents).values({
      type,
      severity,
      actorId: actor.adminId,
      description,
      metadata: metadata ?? null,
    });
  }

  async securityOverview() {
    const [stats, events, allowlistRows, roles, settings] = await Promise.all([
      this.adminSecurity.overview(),
      this.database.db.select().from(securityEvents).orderBy(desc(securityEvents.createdAt)).limit(25),
      this.database.db.select({ value: count() }).from(ipAllowlist).where(eq(ipAllowlist.isActive, true)),
      this.adminSecurity.listRoleOptions(),
      this.getSettings(),
    ]);
    return {
      kpis: {
        ...stats,
        activeAllowlistRules: Number(allowlistRows[0]?.value ?? 0),
        securityEvents: events.length,
      },
      recentEvents: events.map((row) => ({
        id: row.id,
        type: row.type,
        severity: row.severity,
        actorId: row.actorId,
        description: row.description,
        ip: row.ip,
        metadata: row.metadata,
        createdAt: row.createdAt,
      })),
      twoFactorPolicy: settings.twoFactorPolicy,
      roles,
    };
  }

  listSessions(query: SecuritySessionsQuery) {
    return this.adminSecurity.listSessions(query);
  }

  async revokeSession(actor: RequestActor, id: string, reason: string) {
    const result = await this.adminSecurity.revokeSession(id);
    await this.recordSecurityEvent(actor, 'session.revoked', 'warning', `Admin session revoked: ${reason}`, { sessionId: id });
    return { data: result, before: { sessionId: id, status: 'active' } };
  }

  listLoginAttempts(query: LoginAttemptsQuery) {
    return this.adminSecurity.listLoginAttempts(query);
  }

  listIpAllowlist() {
    return this.database.db.select().from(ipAllowlist).orderBy(desc(ipAllowlist.createdAt));
  }

  async createIpAllowlist(actor: RequestActor, input: IpAllowlistCreate) {
    const existing = await this.database.db.select().from(ipAllowlist).where(eq(ipAllowlist.cidr, input.cidr)).limit(1);
    if (existing[0]) throw new KernelError('CONFLICT', 'This IP or CIDR rule already exists', 409);
    const inserted = await this.database.db
      .insert(ipAllowlist)
      .values({ cidr: input.cidr, label: input.label ?? null, isActive: input.isActive, createdBy: actor.adminId })
      .returning();
    await this.recordSecurityEvent(actor, 'allowlist.created', 'warning', `IP allowlist rule added: ${input.cidr} (${input.reason})`, {
      cidr: input.cidr,
    });
    const row = inserted[0];
    if (!row) throw new KernelError('INTERNAL_ERROR', 'Allowlist rule was not created', 500);
    return { data: row, before: null };
  }

  async updateIpAllowlist(actor: RequestActor, id: string, input: { cidr?: string; label?: string | null; isActive?: boolean; reason: string }) {
    const rows = await this.database.db.select().from(ipAllowlist).where(eq(ipAllowlist.id, id)).limit(1);
    const current = rows[0];
    if (!current) throw new KernelError('NOT_FOUND', 'Allowlist rule not found', 404);
    if (input.cidr !== undefined && input.cidr !== current.cidr) {
      const duplicate = await this.database.db.select({ id: ipAllowlist.id }).from(ipAllowlist).where(eq(ipAllowlist.cidr, input.cidr)).limit(1);
      if (duplicate[0]) throw new KernelError('CONFLICT', 'This IP or CIDR rule already exists', 409);
    }
    const before = { cidr: current.cidr, label: current.label, isActive: current.isActive };
    const updated = await this.database.db
      .update(ipAllowlist)
      .set({
        ...(input.cidr !== undefined ? { cidr: input.cidr } : {}),
        ...(input.label !== undefined ? { label: input.label } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        updatedAt: new Date(),
      })
      .where(eq(ipAllowlist.id, id))
      .returning();
    await this.recordSecurityEvent(actor, 'allowlist.updated', 'warning', `IP allowlist rule updated: ${input.reason}`, {
      cidr: input.cidr ?? current.cidr,
    });
    return { data: updated[0], before };
  }

  async deleteIpAllowlist(actor: RequestActor, id: string, reason: string) {
    const rows = await this.database.db.select().from(ipAllowlist).where(eq(ipAllowlist.id, id)).limit(1);
    const current = rows[0];
    if (!current) throw new KernelError('NOT_FOUND', 'Allowlist rule not found', 404);
    await this.database.db.delete(ipAllowlist).where(eq(ipAllowlist.id, id));
    await this.recordSecurityEvent(actor, 'allowlist.deleted', 'warning', `IP allowlist rule deleted: ${reason}`, {
      cidr: current.cidr,
    });
    return { data: { id, deleted: true }, before: { cidr: current.cidr, label: current.label, isActive: current.isActive } };
  }

  async updateTwoFactorPolicy(actor: RequestActor, input: TwoFactorPolicyInput) {
    const current = (await this.getSettings()).twoFactorPolicy;
    const value = { enforceForAll: input.enforceForAll, enforceForRoles: [...new Set(input.enforceForRoles)] };
    await this.database.db.execute(sql`
      INSERT INTO system_settings (id, key, value, category, updated_by, created_at, updated_at)
      VALUES (${uuidv7()}::uuid, ${TWO_FACTOR_SETTING_KEY}, ${JSON.stringify(value)}::jsonb, 'security', ${actor.adminId}, now(), now())
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, category = 'security', updated_by = EXCLUDED.updated_by, updated_at = now()
    `);
    await this.invalidateSettingsCache();
    await this.recordSecurityEvent(actor, '2fa_policy.updated', 'warning', `2FA policy updated: ${input.reason}`, value);
    return { data: value, before: current };
  }

  // ---------------------------------------------------------------- Monitoring

  async monitoringOverview() {
    const generatedAt = new Date().toISOString();
    let healthReport: Awaited<ReturnType<HealthService['check']>> | null = null;
    try {
      healthReport = await this.health.check();
    } catch (error) {
      this.logger.warn({ err: error instanceof Error ? error.message : String(error) }, 'Monitoring health check failed');
    }
    let queueCounts: Record<string, Record<string, number>> = {};
    let queueError: string | null = null;
    try {
      queueCounts = await this.queues.getCounts();
    } catch (error) {
      queueError = error instanceof Error ? error.message : 'Queue metrics unavailable';
    }
    const allQueues = this.queues.listQueues();
    const queues = allQueues.map((name) => {
      const counts = queueCounts[name] ?? {};
      return {
        name,
        waiting: Number(counts.waiting ?? 0),
        active: Number(counts.active ?? 0),
        delayed: Number(counts.delayed ?? 0),
        failed: Number(counts.failed ?? 0),
        completed: Number(counts.completed ?? 0),
        paused: Number(counts.paused ?? 0),
      };
    });

    let database = {
      status: 'down',
      connections: 0,
      maxConnections: 0,
      sizeBytes: '0',
      sizePretty: '—',
      latencyMs: 0,
      longRunning: [] as Array<{ pid: number; durationSeconds: number; query: string; state: string | null }>,
      error: null as string | null,
    };
    try {
      const started = Date.now();
      const stats = await this.database.db.execute<{
        connections: number;
        max_connections: number;
        size_bytes: string;
        size_pretty: string;
      }>(sql`
        SELECT
          (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database())::int AS connections,
          current_setting('max_connections')::int AS max_connections,
          pg_database_size(current_database())::text AS size_bytes,
          pg_size_pretty(pg_database_size(current_database())) AS size_pretty
      `);
      const longRunning = await this.database.db.execute<{
        pid: number;
        duration_seconds: number;
        query: string;
        state: string | null;
      }>(sql`
        SELECT pid, EXTRACT(EPOCH FROM (now() - query_start))::int AS duration_seconds, left(query, 400) AS query, state
        FROM pg_stat_activity
        WHERE datname = current_database() AND state = 'active'
          AND query_start < now() - interval '2 seconds' AND pid <> pg_backend_pid()
        ORDER BY query_start ASC LIMIT 10
      `);
      database = {
        status: 'up',
        connections: Number(stats[0]?.connections ?? 0),
        maxConnections: Number(stats[0]?.max_connections ?? 0),
        sizeBytes: String(stats[0]?.size_bytes ?? '0'),
        sizePretty: stats[0]?.size_pretty ?? '—',
        latencyMs: Date.now() - started,
        longRunning: longRunning.map((row) => ({
          pid: Number(row.pid),
          durationSeconds: Number(row.duration_seconds),
          query: row.query,
          state: row.state,
        })),
        error: null,
      };
    } catch (error) {
      database.error = error instanceof Error ? error.message : 'Database metrics unavailable';
    }

    let redisInfo: {
      status: string;
      version: string;
      usedMemoryHuman: string;
      connectedClients: number;
      hitRatePercent: number;
      uptimeSeconds: number;
      latencyMs: number;
      error: string | null;
    } = {
      status: 'down',
      version: '—',
      usedMemoryHuman: '—',
      connectedClients: 0,
      hitRatePercent: 0,
      uptimeSeconds: 0,
      latencyMs: 0,
      error: null,
    };
    try {
      const started = Date.now();
      await this.redis.ping();
      const raw = await this.redis.client.info();
      const info: Record<string, string> = {};
      for (const line of raw.split('\r\n')) {
        const index = line.indexOf(':');
        if (index > 0) info[line.slice(0, index)] = line.slice(index + 1).trim();
      }
      const hits = Number(info.keyspace_hits ?? 0);
      const misses = Number(info.keyspace_misses ?? 0);
      redisInfo = {
        status: 'up',
        version: info.redis_version ?? '—',
        usedMemoryHuman: info.used_memory_human ?? '—',
        connectedClients: Number(info.connected_clients ?? 0),
        hitRatePercent: hits + misses > 0 ? Math.round((hits / (hits + misses)) * 1000) / 10 : 0,
        uptimeSeconds: Number(info.uptime_in_seconds ?? 0),
        latencyMs: Date.now() - started,
        error: null,
      };
    } catch (error) {
      redisInfo.error = error instanceof Error ? error.message : 'Redis metrics unavailable';
    }

    const serviceLabelMap: Record<string, string> = {
      api: 'API',
      database: 'PostgreSQL',
      redis: 'Redis',
      storage: 'S3 storage',
      mail: 'Email',
      queues: 'Queues',
    };
    const services = [
      { key: 'api', label: 'API', status: 'up', latencyMs: 1, detail: `Version ${healthReport?.report.version ?? '1.0.0'}` },
      ...Object.entries(healthReport?.report.services ?? {}).map(([key, check]) => ({
        key,
        label: serviceLabelMap[key] ?? key,
        status: check.status,
        latencyMs: check.latencyMs,
        detail: check.detail ?? null,
      })),
      {
        key: 'socket',
        label: 'Socket gateway',
        status: this.realtime.isReady() ? 'up' : 'down',
        latencyMs: redisInfo.latencyMs,
        detail: this.realtime.isReady() ? 'Redis adapter connected' : 'Socket gateway is not ready',
      },
    ];
    const incidentRows = await this.database.db.select().from(incidents).orderBy(desc(incidents.startedAt)).limit(50);
    const totalFailed = queues.reduce((sum, queue) => sum + queue.failed, 0);
    const totalBacklog = queues.reduce((sum, queue) => sum + queue.waiting + queue.delayed, 0);
    const openIncidents = incidentRows.filter((incident) => incident.status !== 'resolved').length;
    const upServices = services.filter((service) => service.status === 'up').length;
    return {
      generatedAt,
      status: healthReport?.report.status ?? 'degraded',
      kpis: {
        servicesUp: upServices,
        servicesTotal: services.length,
        queueBacklog: totalBacklog,
        failedJobs: totalFailed,
        openIncidents,
        dbConnections: database.connections,
        redisHitRate: redisInfo.hitRatePercent,
      },
      services,
      queues,
      queueError,
      database,
      redis: redisInfo,
      incidents: incidentRows.map((row) => ({
        id: row.id,
        title: row.title,
        description: row.description,
        severity: row.severity,
        status: row.status,
        startedAt: row.startedAt,
        resolvedAt: row.resolvedAt,
        createdAt: row.createdAt,
      })),
      health: healthReport?.report ?? null,
    };
  }

  listQueueJobs(queue: string, query: { state: 'failed' | 'completed' | 'delayed' | 'active' | 'waiting'; limit: number }) {
    return this.queues.listJobs(queue, query.state, query.limit);
  }

  async queueAction(actor: RequestActor, queue: string, input: MonitoringQueueAction) {
    let affected: number;
    if (input.action === 'retry') {
      if (!input.jobId) throw new KernelError('VALIDATION_ERROR', 'jobId is required', 400);
      await this.queues.retryFailedJob(queue, input.jobId);
      affected = 1;
    } else {
      affected = await this.queues.drainFailedJobs(queue);
    }
    await this.recordSecurityEvent(
      actor,
      'queue.action',
      'info',
      `Queue ${queue}: ${input.action} (${input.reason})`,
      { queue, action: input.action, jobId: input.jobId ?? null, affected },
    );
    return { data: { queue, action: input.action, affected }, before: { queue, action: input.action } };
  }

  async createIncident(actor: RequestActor, input: IncidentCreate) {
    const inserted = await this.database.db
      .insert(incidents)
      .values({
        title: input.title,
        description: input.description ?? null,
        severity: input.severity,
        status: 'open',
        createdBy: actor.adminId,
      })
      .returning();
    return { data: inserted[0], before: null };
  }

  async updateIncident(id: string, input: { status: 'open' | 'monitoring' | 'resolved'; reason: string }) {
    const rows = await this.database.db.select().from(incidents).where(eq(incidents.id, id)).limit(1);
    const current = rows[0];
    if (!current) throw new KernelError('NOT_FOUND', 'Incident not found', 404);
    const resolvedAt = input.status === 'resolved' ? new Date() : null;
    const updated = await this.database.db
      .update(incidents)
      .set({ status: input.status, resolvedAt, updatedAt: new Date() })
      .where(eq(incidents.id, id))
      .returning();
    return { data: updated[0], before: { title: current.title, status: current.status, severity: current.severity } };
  }

  // ---------------------------------------------------------------- Error logs

  async listErrorIssues(query: ErrorIssuesQuery) {
    const conditions: SQL[] = [];
    if (query.status) conditions.push(eq(errorIssues.status, query.status));
    if (query.level) conditions.push(eq(errorIssues.level, query.level));
    if (query.service) conditions.push(eq(errorIssues.service, query.service));
    if (query.search) {
      const pattern = `%${query.search}%`;
      const match = or(ilike(errorIssues.title, pattern), ilike(errorIssues.fingerprint, pattern), ilike(errorIssues.service, pattern));
      if (match) conditions.push(match);
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const [totalRows, rows] = await Promise.all([
      this.database.db.select({ value: count() }).from(errorIssues).where(where),
      this.database.db
        .select()
        .from(errorIssues)
        .where(where)
        .orderBy(desc(errorIssues.lastSeenAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map((row) => ({
        id: row.id,
        fingerprint: row.fingerprint,
        title: row.title,
        level: row.level,
        service: row.service,
        count: row.count,
        firstSeenAt: row.firstSeenAt,
        lastSeenAt: row.lastSeenAt,
        status: row.status,
        assigneeId: row.assigneeId,
      })),
      meta: pageMeta(Number(totalRows[0]?.value ?? 0), query.page, query.pageSize),
    };
  }

  async getErrorIssue(id: string) {
    const rows = await this.database.db.select().from(errorIssues).where(eq(errorIssues.id, id)).limit(1);
    const issue = rows[0];
    if (!issue) throw new KernelError('NOT_FOUND', 'Error issue not found', 404);
    const events = await this.database.db
      .select()
      .from(errorEvents)
      .where(eq(errorEvents.issueId, id))
      .orderBy(desc(errorEvents.createdAt))
      .limit(50);
    return {
      issue: {
        id: issue.id,
        fingerprint: issue.fingerprint,
        title: issue.title,
        level: issue.level,
        service: issue.service,
        count: issue.count,
        firstSeenAt: issue.firstSeenAt,
        lastSeenAt: issue.lastSeenAt,
        status: issue.status,
        assigneeId: issue.assigneeId,
      },
      events: events.map((event) => ({
        id: event.id,
        issueId: event.issueId,
        message: event.message,
        stackTrace: event.stackTrace,
        requestId: event.requestId,
        userId: event.userId,
        url: event.url,
        metadata: event.metadata,
        createdAt: event.createdAt,
      })),
    };
  }

  async updateErrorIssue(id: string, input: { status?: string; assigneeId?: string | null; reason: string }) {
    const rows = await this.database.db.select().from(errorIssues).where(eq(errorIssues.id, id)).limit(1);
    const current = rows[0];
    if (!current) throw new KernelError('NOT_FOUND', 'Error issue not found', 404);
    const updated = await this.database.db
      .update(errorIssues)
      .set({
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.assigneeId !== undefined ? { assigneeId: input.assigneeId } : {}),
        updatedAt: new Date(),
      })
      .where(eq(errorIssues.id, id))
      .returning();
    return { data: updated[0], before: { status: current.status, assigneeId: current.assigneeId, title: current.title } };
  }

  async listErrorEvents(query: { page: number; pageSize: number; issueId?: string; search?: string }) {
    const conditions: SQL[] = [];
    if (query.issueId) conditions.push(eq(errorEvents.issueId, query.issueId));
    if (query.search) {
      const pattern = `%${query.search}%`;
      const match = or(ilike(errorEvents.message, pattern), ilike(errorEvents.requestId, pattern), ilike(errorEvents.url, pattern));
      if (match) conditions.push(match);
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const [totalRows, rows] = await Promise.all([
      this.database.db.select({ value: count() }).from(errorEvents).where(where),
      this.database.db
        .select({
          id: errorEvents.id,
          issueId: errorEvents.issueId,
          issueTitle: errorIssues.title,
          level: errorIssues.level,
          service: errorIssues.service,
          message: errorEvents.message,
          stackTrace: errorEvents.stackTrace,
          requestId: errorEvents.requestId,
          userId: errorEvents.userId,
          url: errorEvents.url,
          metadata: errorEvents.metadata,
          createdAt: errorEvents.createdAt,
        })
        .from(errorEvents)
        .leftJoin(errorIssues, eq(errorIssues.id, errorEvents.issueId))
        .where(where)
        .orderBy(desc(errorEvents.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return { items: rows, meta: pageMeta(Number(totalRows[0]?.value ?? 0), query.page, query.pageSize) };
  }

  async listAlertRules(query: { page: number; pageSize: number; search?: string; active?: 'true' | 'false' }) {
    const conditions: SQL[] = [];
    if (query.active !== undefined) conditions.push(eq(alertRules.isActive, query.active === 'true'));
    if (query.search) {
      const pattern = `%${query.search}%`;
      const match = or(ilike(alertRules.name, pattern), ilike(alertRules.metric, pattern));
      if (match) conditions.push(match);
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const [totalRows, rows] = await Promise.all([
      this.database.db.select({ value: count() }).from(alertRules).where(where),
      this.database.db
        .select()
        .from(alertRules)
        .where(where)
        .orderBy(asc(alertRules.name))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map((row) => ({
        id: row.id,
        name: row.name,
        metric: row.metric,
        condition: row.condition,
        threshold: row.threshold === null ? null : row.threshold.toString(),
        severity: row.severity,
        isActive: row.isActive,
        channels: Array.isArray(row.channels) ? row.channels : ['in_app'],
        createdBy: row.createdBy,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      })),
      meta: pageMeta(Number(totalRows[0]?.value ?? 0), query.page, query.pageSize),
    };
  }

  async createAlertRule(actor: RequestActor, input: AlertRuleCreate) {
    const existing = await this.database.db.select().from(alertRules).where(eq(alertRules.name, input.name)).limit(1);
    if (existing[0]) throw new KernelError('CONFLICT', 'An alert rule with this name already exists', 409);
    const inserted = await this.database.db
      .insert(alertRules)
      .values({
        name: input.name,
        metric: input.metric,
        condition: input.condition,
        threshold: String(input.threshold),
        severity: input.severity,
        isActive: input.isActive,
        channels: input.channels as unknown as Record<string, unknown>,
        createdBy: actor.adminId,
      })
      .returning();
    return { data: inserted[0], before: null };
  }

  async updateAlertRule(id: string, input: AlertRuleUpdate) {
    const rows = await this.database.db.select().from(alertRules).where(eq(alertRules.id, id)).limit(1);
    const current = rows[0];
    if (!current) throw new KernelError('NOT_FOUND', 'Alert rule not found', 404);
    if (input.name !== undefined && input.name !== current.name) {
      const duplicate = await this.database.db.select({ id: alertRules.id }).from(alertRules).where(eq(alertRules.name, input.name)).limit(1);
      if (duplicate[0]) throw new KernelError('CONFLICT', 'An alert rule with this name already exists', 409);
    }
    const updated = await this.database.db
      .update(alertRules)
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.metric !== undefined ? { metric: input.metric } : {}),
        ...(input.condition !== undefined ? { condition: input.condition } : {}),
        ...(input.threshold !== undefined ? { threshold: String(input.threshold) } : {}),
        ...(input.severity !== undefined ? { severity: input.severity } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        ...(input.channels !== undefined ? { channels: input.channels as unknown as Record<string, unknown> } : {}),
        updatedAt: new Date(),
      })
      .where(eq(alertRules.id, id))
      .returning();
    return {
      data: updated[0],
      before: {
        name: current.name,
        metric: current.metric,
        condition: current.condition,
        threshold: current.threshold?.toString() ?? null,
        severity: current.severity,
        isActive: current.isActive,
      },
    };
  }

  async deleteAlertRule(id: string) {
    const rows = await this.database.db.select().from(alertRules).where(eq(alertRules.id, id)).limit(1);
    const current = rows[0];
    if (!current) throw new KernelError('NOT_FOUND', 'Alert rule not found', 404);
    await this.database.db.delete(alertRules).where(eq(alertRules.id, id));
    return {
      data: { id, deleted: true },
      before: { name: current.name, metric: current.metric, threshold: current.threshold?.toString() ?? null },
    };
  }
}
