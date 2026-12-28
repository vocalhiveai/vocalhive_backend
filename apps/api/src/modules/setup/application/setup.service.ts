import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  adminUserRoles,
  adminUsers,
  appSettings,
  encryptedSecrets,
  isNull,
  and,
  eq,
  migrate,
  migrationStatus,
  roles as rolesTable,
  seed,
  seedReferenceData,
} from '@vocalhive/db';
import type {
  SetupAdminAccountInput,
  SetupGeneralInput,
  SetupIntegrationsInput,
} from '@vocalhive/contracts';
import { ConfigService } from '../../../platform/infrastructure/config.service.js';
import { DatabaseService } from '../../../platform/infrastructure/database.service.js';
import { QueueService } from '../../../platform/infrastructure/queue.service.js';
import { RedisService } from '../../../platform/infrastructure/redis.service.js';
import { StorageService } from '../../../platform/infrastructure/storage.service.js';
import { assertUploadAllowed } from '../../../platform/domain/storage-policy.js';
import { errorMessage, KernelError } from '../../../platform/domain/errors.js';
import { SERVICE_VERSION } from '../../../platform/application/health.service.js';
import { AuthService } from '../../iam/application/auth.service.js';
import { AuditService } from '../../iam/infrastructure/audit.service.js';
import { RateLimitService } from '../../iam/infrastructure/rate-limit.service.js';
import { constantTimeEqual, randomToken } from '../../iam/domain/crypto.js';
import { sealSecret } from '../domain/secret-box.js';

export interface SetupProgress {
  general: boolean;
  database: boolean;
  cache: boolean;
  storage: boolean;
  adminAccount: boolean;
  integrations: boolean;
  demoData: boolean;
  complete: boolean;
}

export interface SetupCheck {
  key: string;
  label: string;
  ok: boolean;
  detail: string;
  latencyMs?: number;
}

const PROGRESS_KEY = 'setup_progress';
// PostgreSQL advisory lock key that serializes all wizard mutations across API instances.
const SETUP_MUTATION_LOCK_SQL = 'SELECT pg_advisory_lock(1447589697)';
const SETUP_MUTATION_UNLOCK_SQL = 'SELECT pg_advisory_unlock(1447589697)';
const EMPTY_PROGRESS: SetupProgress = {
  general: false,
  database: false,
  cache: false,
  storage: false,
  adminAccount: false,
  integrations: false,
  demoData: false,
  complete: false,
};

const REQUIRED_STEPS: Array<keyof SetupProgress> = [
  'general',
  'database',
  'cache',
  'storage',
  'adminAccount',
  'integrations',
  'demoData',
];

export const INTEGRATION_SECRETS: ReadonlyArray<{
  field: keyof SetupIntegrationsInput;
  name: string;
}> = [
  { field: 'paystackSecretKey', name: 'paystack_secret_key' },
  { field: 'paystackPublicKey', name: 'paystack_public_key' },
  { field: 'murekaApiKey', name: 'mureka_api_key' },
  { field: 'smtpPassword', name: 'smtp_password' },
  { field: 'smsApiKey', name: 'sms_api_key' },
  { field: 'sentryDsn', name: 'sentry_dsn' },
  { field: 'fcmServerKey', name: 'fcm_server_key' },
];

const LOGO_EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

async function timed(run: () => Promise<unknown>): Promise<{ ok: boolean; detail: string; latencyMs: number }> {
  const started = process.hrtime.bigint();
  try {
    const result = await run();
    const latencyMs = Math.round(Number(process.hrtime.bigint() - started) / 1e6);
    return { ok: true, detail: typeof result === 'string' ? result : 'ok', latencyMs };
  } catch (error) {
    const latencyMs = Math.round(Number(process.hrtime.bigint() - started) / 1e6);
    return { ok: false, detail: errorMessage(error), latencyMs };
  }
}

/** Installation Wizard backend (build.md section 10). */
@Injectable()
export class SetupService {
  constructor(
    private readonly database: DatabaseService,
    private readonly redis: RedisService,
    private readonly storage: StorageService,
    private readonly queues: QueueService,
    private readonly auth: AuthService,
    private readonly audit: AuditService,
    private readonly rateLimits: RateLimitService,
    private readonly config: ConfigService,
  ) {}

  /**
   * Check rate limit, lock state and setup token before every wizard call.
   * The token is compared in constant time and never logged.
   */
  async assertAccess(token: string | undefined, ip: string | null | undefined): Promise<void> {
    const limit = await this.rateLimits.enforceSetup(ip);
    if (!limit.allowed) {
      throw new KernelError('RATE_LIMITED', 'Too many setup requests. Try again later.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }
    if (await this.isInstalled()) {
      throw new KernelError('INSTALLATION_LOCKED', 'Installation is already complete', 409);
    }
    const configured = this.config.get('SETUP_TOKEN');
    if (!configured || configured.trim().length === 0 || configured.startsWith('replace-with')) {
      throw new KernelError(
        'SETUP_TOKEN_NOT_CONFIGURED',
        'SETUP_TOKEN is not configured on the server. Run the install script to generate it.',
        503,
      );
    }
    if (typeof token !== 'string' || token.length === 0 || !constantTimeEqual(token, configured)) {
      throw new KernelError('SETUP_TOKEN_INVALID', 'Setup token is missing or invalid', 401);
    }
  }

  /**
   * Serialize mutating wizard calls on a reserved PostgreSQL connection, then re-check the lock.
   * This prevents two concurrent calls from creating two Super Admins, losing step progress,
   * finishing twice, or writing after another call completed the installation.
   */
  private async withSetupLock<T>(run: () => Promise<T>, ensureSchema = true): Promise<T> {
    const reserved = await this.database.client.reserve();
    try {
      await reserved.unsafe(SETUP_MUTATION_LOCK_SQL);
      if (await this.isInstalled()) {
        throw new KernelError('INSTALLATION_LOCKED', 'Installation is already complete', 409);
      }
      // Step 2 writes app_settings before step 3 runs migrations, so create missing tables first.
      if (ensureSchema) {
        const [row] = await reserved<{ exists: boolean }[]>`
          SELECT to_regclass('public.app_settings') IS NOT NULL AS exists
        `;
        if (row?.exists !== true) await migrate(this.config.get('DATABASE_URL'));
      }
      return await run();
    } finally {
      try {
        await reserved.unsafe(SETUP_MUTATION_UNLOCK_SQL);
      } catch {
        // The connection may already be closed after a database error; closing it releases the lock.
      }
      reserved.release();
    }
  }

  async isInstalled(): Promise<boolean> {
    try {
      const rows = await this.database.db
        .select({ value: appSettings.value })
        .from(appSettings)
        .where(eq(appSettings.key, 'installed'))
        .limit(1);
      return rows[0]?.value === true;
    } catch {
      // Before the first migration the app_settings table does not exist yet.
      return false;
    }
  }

  private async getSetting<T = unknown>(key: string): Promise<T | null> {
    const rows = await this.database.db
      .select({ value: appSettings.value })
      .from(appSettings)
      .where(eq(appSettings.key, key))
      .limit(1);
    return (rows[0]?.value as T | undefined) ?? null;
  }

  private async setSetting(key: string, value: unknown): Promise<void> {
    await this.database.db
      .insert(appSettings)
      .values({ key, value })
      .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt: new Date() } });
  }

  private async getProgressSafe(): Promise<SetupProgress> {
    try {
      return await this.getProgress();
    } catch {
      return { ...EMPTY_PROGRESS };
    }
  }

  private async getProgress(): Promise<SetupProgress> {
    const stored = asRecord(await this.getSetting(PROGRESS_KEY));
    return {
      general: stored.general === true,
      database: stored.database === true,
      cache: stored.cache === true,
      storage: stored.storage === true,
      adminAccount: stored.adminAccount === true,
      integrations: stored.integrations === true,
      demoData: stored.demoData === true,
      complete: stored.complete === true,
    };
  }

  private async markStep(step: keyof SetupProgress): Promise<SetupProgress> {
    const progress = await this.getProgress();
    const next = { ...progress, [step]: true };
    await this.setSetting(PROGRESS_KEY, next);
    return next;
  }

  private async findSuperAdmin(): Promise<{ id: string; email: string } | null> {
    const rows = await this.database.db
      .select({ id: adminUsers.id, email: adminUsers.email })
      .from(adminUsers)
      .innerJoin(adminUserRoles, eq(adminUserRoles.adminUserId, adminUsers.id))
      .innerJoin(rolesTable, eq(adminUserRoles.roleId, rolesTable.id))
      .where(
        and(
          eq(rolesTable.key, 'super_admin'),
          isNull(adminUsers.deletedAt),
          eq(adminUsers.status, 'active'),
        ),
      )
      .limit(1);
    return rows[0] ?? null;
  }

  /** Step 1: requirements checks and resumable step progress. Never returns secrets. */
  async status(): Promise<Record<string, unknown>> {
    const database = await timed(() => this.database.ping().then(() => 'connected'));
    const redis = await timed(() => this.redis.ping().then(() => 'connected'));
    const storagePing = await timed(() => this.storage.ping().then(() => 'reachable'));
    const storageWritable = storagePing.ok
      ? await timed(() => this.storage.test().then((result) => `wrote, read and deleted test object in ${result.bucket}`))
      : { ok: false, detail: 'Skipped because S3 is unreachable', latencyMs: 0 };
    const nodeMajor = Number.parseInt(process.versions.node.split('.')[0] ?? '0', 10);
    const checks: SetupCheck[] = [
      { key: 'node', label: 'Node.js version', ok: nodeMajor >= 22, detail: process.version },
      { key: 'app', label: 'Application version', ok: true, detail: SERVICE_VERSION },
      { key: 'api', label: 'API', ok: true, detail: 'up' },
      {
        key: 'postgres',
        label: 'PostgreSQL',
        ok: database.ok,
        detail: database.detail,
        latencyMs: database.latencyMs,
      },
      {
        key: 'redis',
        label: 'Redis',
        ok: redis.ok,
        detail: redis.detail,
        latencyMs: redis.latencyMs,
      },
      {
        key: 'storage',
        label: 'S3 storage',
        ok: storagePing.ok,
        detail: storagePing.detail,
        latencyMs: storagePing.latencyMs,
      },
      {
        key: 'storageWritable',
        label: 'Writable storage',
        ok: storageWritable.ok,
        detail: storageWritable.detail,
        latencyMs: storageWritable.latencyMs,
      },
      { key: 'clock', label: 'Server clock', ok: true, detail: new Date().toISOString() },
    ];
    const progress = await this.getProgressSafe();
    let superAdminEmail: string | null;
    try {
      superAdminEmail = await this.getSetting<string>('super_admin_email');
    } catch {
      superAdminEmail = null;
    }
    return {
      installed: false,
      checks,
      requirementsMet: checks.every((check) => check.ok),
      steps: progress,
      superAdminEmail,
    };
  }

  /** Step 2: platform identity and branding. */
  async general(input: SetupGeneralInput): Promise<Record<string, unknown>> {
    return this.withSetupLock(() => this.persistGeneral(input));
  }

  private async persistGeneral(input: SetupGeneralInput): Promise<Record<string, unknown>> {
    let logoKey: string | null = null;
    let logoUrl: string | null = null;
    if (input.logo) {
      const bytes = Buffer.from(input.logo.base64, 'base64');
      assertUploadAllowed('public', input.logo.contentType, bytes.length);
      const extension = LOGO_EXTENSIONS[input.logo.contentType] ?? 'png';
      logoKey = `branding/setup-logo-${randomUUID()}.${extension}`;
      await this.storage.putObject('public', logoKey, bytes, input.logo.contentType);
      const origin = this.config.get('S3_PUBLIC_ORIGIN').replace(/\/+$/, '');
      logoUrl = `${origin}/${logoKey}`;
    }

    const settings: Array<[string, unknown]> = [
      ['platform_name', input.platformName],
      ['admin_url', input.adminUrl],
      ['support_email', input.supportEmail],
      ['default_currency', input.defaultCurrency],
      ['default_timezone', input.timezone],
      ['locale', input.locale],
    ];
    if (logoKey && logoUrl) {
      settings.push(['logo_key', logoKey], ['logo_url', logoUrl]);
    }
    for (const [key, value] of settings) await this.setSetting(key, value);
    const steps = await this.markStep('general');
    return {
      platformName: input.platformName,
      adminUrl: input.adminUrl,
      supportEmail: input.supportEmail,
      defaultCurrency: input.defaultCurrency,
      timezone: input.timezone,
      locale: input.locale,
      logoKey: logoKey ?? (await this.getSetting<string>('logo_key')),
      logoUrl: logoUrl ?? (await this.getSetting<string>('logo_url')),
      steps,
    };
  }

  private databaseInfo(): { host: string; port: number; database: string; sslMode: string | null } {
    try {
      const url = new URL(this.config.get('DATABASE_URL'));
      return {
        host: url.hostname,
        port: Number(url.port || '5432'),
        database: url.pathname.replace(/^\//, ''),
        sslMode: url.searchParams.get('sslmode'),
      };
    } catch {
      return { host: 'unknown', port: 5432, database: 'unknown', sslMode: null };
    }
  }

  /** Step 3a: non-secret database connectivity check. */
  async databaseTest(): Promise<Record<string, unknown>> {
    try {
      await this.database.ping();
      const migrations = await migrationStatus(this.config.get('DATABASE_URL'));
      return { ok: true, database: this.databaseInfo(), migrations };
    } catch (error) {
      throw new KernelError('DATABASE_TEST_FAILED', `Database test failed: ${errorMessage(error)}`, 503);
    }
  }

  /** Step 3b: run all pending migrations. */
  async databaseMigrate(): Promise<Record<string, unknown>> {
    return this.withSetupLock(() => this.runDatabaseMigrate(), false);
  }

  private async runDatabaseMigrate(): Promise<Record<string, unknown>> {
    try {
      const result = await migrate(this.config.get('DATABASE_URL'));
      const migrations = await migrationStatus(this.config.get('DATABASE_URL'));
      const steps = await this.markStep('database');
      return { ok: true, appliedNow: result.applied, migrations, database: this.databaseInfo(), steps };
    } catch (error) {
      throw new KernelError('MIGRATION_FAILED', `Database migration failed: ${errorMessage(error)}`, 500);
    }
  }

  /** Step 4: Redis and queue registration check. */
  async cacheTest(): Promise<Record<string, unknown>> {
    return this.withSetupLock(() => this.runCacheTest());
  }

  private async runCacheTest(): Promise<Record<string, unknown>> {
    try {
      const started = process.hrtime.bigint();
      await this.redis.ping();
      await this.queues.ping();
      const latencyMs = Math.round(Number(process.hrtime.bigint() - started) / 1e6);
      const queues = this.queues.listQueues();
      const steps = await this.markStep('cache');
      return { ok: true, redisLatencyMs: latencyMs, queueCount: queues.length, queues, steps };
    } catch (error) {
      throw new KernelError('CACHE_TEST_FAILED', `Cache test failed: ${errorMessage(error)}`, 503);
    }
  }

  /** Step 5a: create the four storage buckets. */
  async storageInit(): Promise<Record<string, unknown>> {
    return this.withSetupLock(() => this.initStorage());
  }

  private async initStorage(): Promise<Record<string, unknown>> {
    try {
      const result = await this.storage.ensureBuckets();
      const steps = await this.markStep('storage');
      return { ok: true, buckets: this.storage.buckets(), created: result.created, existing: result.existing, steps };
    } catch (error) {
      throw new KernelError('STORAGE_INIT_FAILED', `Storage initialisation failed: ${errorMessage(error)}`, 503);
    }
  }

  /** Step 5b: write, read and delete a test object. */
  async storageTest(): Promise<Record<string, unknown>> {
    return this.withSetupLock(() => this.runStorageTest());
  }

  private async runStorageTest(): Promise<Record<string, unknown>> {
    try {
      const result = await this.storage.test();
      const steps = await this.markStep('storage');
      return { ok: true, ...result, steps };
    } catch (error) {
      throw new KernelError('STORAGE_TEST_FAILED', `Storage test failed: ${errorMessage(error)}`, 503);
    }
  }

  /** Step 6: create the one and only Super Admin account. */
  async adminAccount(input: SetupAdminAccountInput): Promise<Record<string, unknown>> {
    return this.withSetupLock(() => this.createSuperAdmin(input));
  }

  private async createSuperAdmin(input: SetupAdminAccountInput): Promise<Record<string, unknown>> {
    const existing = await this.findSuperAdmin();
    if (existing) {
      throw new KernelError('SUPER_ADMIN_EXISTS', 'A Super Admin account already exists', 409);
    }
    // The role must exist before the account can be assigned to it.
    await seedReferenceData(this.database.db);
    let created: Awaited<ReturnType<AuthService['createAdmin']>>;
    try {
      created = await this.auth.createAdmin({
        email: input.email,
        fullName: input.fullName,
        password: input.password,
        roleKeys: ['super_admin'],
      });
    } catch (error) {
      if (error instanceof KernelError) throw error;
      throw new KernelError('ADMIN_CREATE_FAILED', `Super Admin account could not be created: ${errorMessage(error)}`, 500);
    }
    await this.setSetting('super_admin_email', created.email);
    const steps = await this.markStep('adminAccount');
    await this.audit.record({
      actorType: 'setup',
      actorEmail: created.email,
      action: 'install.super_admin_created',
      module: 'iam',
      targetType: 'admin_user',
      targetId: created.id,
      after: { email: created.email, fullName: created.fullName, roleKey: 'super_admin' },
    });
    return {
      id: created.id,
      email: created.email,
      fullName: created.fullName,
      status: created.status,
      roleKey: 'super_admin',
      steps,
    };
  }

  /** Step 7: save encrypted integration secrets and non-secret config. */
  async integrations(input: SetupIntegrationsInput): Promise<Record<string, unknown>> {
    return this.withSetupLock(() => this.saveIntegrations(input));
  }

  private async saveIntegrations(input: SetupIntegrationsInput): Promise<Record<string, unknown>> {
    const encryptionKey = this.config.get('ENCRYPTION_KEY');
    const saved: string[] = [];
    for (const secret of INTEGRATION_SECRETS) {
      const value = input[secret.field];
      if (typeof value !== 'string' || value.length === 0) continue;
      const sealed = sealSecret(value, encryptionKey);
      await this.database.db
        .insert(encryptedSecrets)
        .values({
          name: secret.name,
          cipherText: sealed.cipherText,
          iv: sealed.iv,
          authTag: sealed.authTag,
          keyVersion: 1,
          lastFour: sealed.lastFour,
          updatedBy: null,
        })
        .onConflictDoUpdate({
          target: encryptedSecrets.name,
          set: {
            cipherText: sealed.cipherText,
            iv: sealed.iv,
            authTag: sealed.authTag,
            keyVersion: 1,
            lastFour: sealed.lastFour,
            updatedAt: new Date(),
          },
        });
      saved.push(secret.name);
    }

    const previousConfig = asRecord(await this.getSetting('integrations_config'));
    const nextConfig: Record<string, unknown> = { ...previousConfig };
    if (input.smtpHost !== undefined) nextConfig.smtpHost = input.smtpHost;
    if (input.smtpPort !== undefined) nextConfig.smtpPort = input.smtpPort;
    if (input.smtpSecure !== undefined) nextConfig.smtpSecure = input.smtpSecure;
    if (input.smtpUser !== undefined) nextConfig.smtpUser = input.smtpUser;
    if (input.smsProvider !== undefined) nextConfig.smsProvider = input.smsProvider;
    await this.setSetting('integrations_config', nextConfig);

    const stored = await this.database.db
      .select({ name: encryptedSecrets.name, lastFour: encryptedSecrets.lastFour })
      .from(encryptedSecrets)
      .orderBy(encryptedSecrets.name);
    const steps = await this.markStep('integrations');
    return {
      saved,
      secrets: stored.map((row) => ({
        name: row.name,
        lastFour: row.lastFour,
        masked: row.lastFour ? `••••${row.lastFour}` : '••••••••',
      })),
      config: nextConfig,
      steps,
    };
  }

  /** Step 8: seed the reference data. */
  async demoData(): Promise<Record<string, unknown>> {
    return this.withSetupLock(() => this.runDemoData());
  }

  private async runDemoData(): Promise<Record<string, unknown>> {
    try {
      const result = await seed(this.database.db);
      const mode = 'empty';
      await this.setSetting('demo_data_mode', mode);
      const steps = await this.markStep('demoData');
      return { mode, seeded: result, steps };
    } catch (error) {
      throw new KernelError('SEED_FAILED', `Data seeding failed: ${errorMessage(error)}`, 500);
    }
  }

  /** Step 9: lock the installer, record audit logs and invalidate the setup token. */
  async complete(): Promise<Record<string, unknown>> {
    return this.withSetupLock(() => this.finishInstallation());
  }

  private async finishInstallation(): Promise<Record<string, unknown>> {
    const progress = await this.getProgress();
    const missing = REQUIRED_STEPS.filter((step) => !progress[step]);
    const superAdmin = await this.findSuperAdmin();
    if (!superAdmin) {
      if (!missing.includes('adminAccount')) missing.push('adminAccount');
    }
    if (missing.length > 0) {
      throw new KernelError('SETUP_INCOMPLETE', 'Complete all setup steps before finishing', 409, { missing });
    }

    const summary = {
      platformName: await this.getSetting<string>('platform_name'),
      adminUrl: await this.getSetting<string>('admin_url'),
      supportEmail: await this.getSetting<string>('support_email'),
      defaultCurrency: await this.getSetting<string>('default_currency'),
      defaultTimezone: await this.getSetting<string>('default_timezone'),
      locale: await this.getSetting<string>('locale'),
      demoDataMode: await this.getSetting<string>('demo_data_mode'),
      superAdminEmail: superAdmin?.email ?? null,
    };

    await this.setSetting('setup_completed_at', new Date().toISOString());
    await this.audit.record({
      actorType: 'system',
      actorEmail: superAdmin?.email ?? null,
      action: 'install.completed',
      module: 'platform',
      targetType: 'platform',
      after: summary,
    });
    // Lock only after the audit write succeeds, so a failed audit leaves setup retryable.
    await this.setSetting('installed', true);
    await this.setSetting(PROGRESS_KEY, { ...progress, complete: true });

    // Rotate the in-memory setup token; the installer lock also blocks all wizard routes.
    const rotated = randomToken(48);
    this.config.env.SETUP_TOKEN = rotated;
    process.env.SETUP_TOKEN = rotated;

    const email = superAdmin?.email ?? '';
    return {
      installed: true,
      superAdminEmail: email,
      redirectTo: `/login?email=${encodeURIComponent(email)}`,
      summary,
    };
  }
}
