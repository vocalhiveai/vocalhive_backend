import 'reflect-metadata';
import { randomBytes } from 'node:crypto';
import { adminEmailSchema, adminPasswordSchema, parseEnv } from '@vocalhive/contracts';
import {
  and,
  eq,
  isNull,
  adminSessions,
  adminUsers,
  auditLogs,
  createDb,
  loadEnv,
  refreshTokens,
} from '@vocalhive/db';
import { PasswordService } from '../modules/iam/infrastructure/password.service.js';

/**
 * admin:reset-password CLI (build.md Phase 4).
 * Usage:
 *   pnpm --filter @vocalhive/api admin:reset-password -- --email admin@example.com --password 'NewStrongPass!1'
 *   pnpm --filter @vocalhive/api admin:reset-password -- --email admin@example.com   (prints a generated password)
 * Resets the Argon2id hash, clears lockout and revokes every session and refresh token for that admin.
 */
function readOption(args: string[], name: string): string | undefined {
  const prefix = `--${name}=`;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? '';
    if (arg.startsWith(prefix)) return arg.slice(prefix.length);
    if (arg === `--${name}`) return args[index + 1];
  }
  return undefined;
}

async function main(): Promise<void> {
  loadEnv();
  const env = parseEnv(process.env);
  const args = process.argv.slice(2);
  const rawEmail = readOption(args, 'email') ?? args.find((arg) => !arg.startsWith('--'));
  if (!rawEmail) {
    console.error('Usage: admin:reset-password --email <admin email> [--password <new password>]');
    process.exitCode = 1;
    return;
  }
  const emailResult = adminEmailSchema.safeParse(rawEmail);
  if (!emailResult.success) {
    console.error('A valid --email is required');
    process.exitCode = 1;
    return;
  }
  const email = emailResult.data;
  const provided = readOption(args, 'password');
  const generated = provided === undefined;
  const password = provided ?? `${randomBytes(18).toString('base64url')}Aa1!`;
  const passwordResult = adminPasswordSchema.safeParse(password);
  if (!passwordResult.success) {
    console.error(`Password does not meet policy: ${passwordResult.error.issues.map((issue) => issue.message).join('; ')}`);
    process.exitCode = 1;
    return;
  }

  const passwords = new PasswordService();
  const passwordHash = await passwords.hash(password);
  const created = createDb(env.DATABASE_URL, { max: 1 });
  try {
    const rows = await created.db
      .select({ id: adminUsers.id })
      .from(adminUsers)
      .where(and(eq(adminUsers.email, email), isNull(adminUsers.deletedAt)))
      .limit(1);
    const admin = rows[0];
    if (!admin) {
      console.error(`No active admin account found for ${email}`);
      process.exitCode = 1;
      return;
    }
    const now = new Date();
    const revokedSessions = await created.db.transaction(async (tx) => {
      await tx
        .update(adminUsers)
        .set({ passwordHash, failedLoginCount: 0, lockedUntil: null, updatedAt: now })
        .where(eq(adminUsers.id, admin.id));
      await tx
        .update(refreshTokens)
        .set({ revokedAt: now })
        .where(and(eq(refreshTokens.adminUserId, admin.id), isNull(refreshTokens.revokedAt)));
      const sessions = await tx
        .update(adminSessions)
        .set({ revokedAt: now })
        .where(and(eq(adminSessions.adminUserId, admin.id), isNull(adminSessions.revokedAt)))
        .returning({ id: adminSessions.id });
      await tx.insert(auditLogs).values({
        actorId: null,
        actorType: 'cli',
        actorEmail: email,
        action: 'auth.password_reset',
        module: 'auth',
        targetType: 'admin_user',
        targetId: admin.id,
        before: null,
        after: { passwordReset: true, lockoutCleared: true, sessionsRevoked: sessions.length },
      });
      return sessions.length;
    });
    console.log(`Password reset for ${email}. Revoked ${revokedSessions} session(s).`);
    if (generated) console.log(`Generated password: ${password}`);
  } finally {
    await created.client.end({ timeout: 5 });
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
