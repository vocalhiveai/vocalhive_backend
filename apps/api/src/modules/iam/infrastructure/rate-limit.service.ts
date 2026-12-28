import { Inject, Injectable } from '@nestjs/common';
import { SETUP_RATE_LIMIT_MAX, SETUP_RATE_LIMIT_WINDOW_SECONDS } from '@vocalhive/contracts';
import type { Logger } from 'pino';
import { ConfigService } from '../../../platform/infrastructure/config.service.js';
import { RedisService } from '../../../platform/infrastructure/redis.service.js';
import { APP_LOGGER } from '../../../platform/infrastructure/logger.js';
import { sha256Hex } from '../domain/crypto.js';

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
}

/** Atomic fixed-window counter: increments the key and sets its expiry on first use. */
const WINDOW_SCRIPT = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('TTL', KEYS[1])
if ttl < 0 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return {current, ttl}
`;

/** Redis-backed fixed-window rate limits for admin login and step-up attempts. */
@Injectable()
export class RateLimitService {
  constructor(
    private readonly redis: RedisService,
    private readonly config: ConfigService,
    @Inject(APP_LOGGER) private readonly logger: Logger,
  ) {}

  private async consume(bucket: string, limit: number, windowSeconds: number): Promise<RateLimitResult> {
    const key = `vh:ratelimit:${bucket}`;
    try {
      const reply = (await this.redis.client.eval(WINDOW_SCRIPT, 1, key, String(windowSeconds))) as [unknown, unknown];
      const count = Number(reply[0]);
      const ttl = Math.max(1, Number(reply[1]));
      return {
        allowed: count <= limit,
        limit,
        remaining: Math.max(0, limit - count),
        retryAfterSeconds: ttl,
      };
    } catch (error) {
      // Keep login available if Redis is down; the per-account database lockout still applies.
      this.logger.warn(
        { err: error instanceof Error ? error.message : String(error), bucket },
        'Rate limit check failed; allowing the request',
      );
      return { allowed: true, limit, remaining: limit, retryAfterSeconds: 0 };
    }
  }

  /** Limit login attempts per IP and per email address. */
  async enforceLogin(ip: string | null | undefined, email: string): Promise<RateLimitResult> {
    const windowSeconds = this.config.get('LOGIN_RATE_LIMIT_WINDOW_SECONDS');
    const ipResult = await this.consume(
      `login:ip:${ip ?? 'unknown'}`,
      this.config.get('LOGIN_RATE_LIMIT_IP_MAX'),
      windowSeconds,
    );
    if (!ipResult.allowed) return ipResult;
    return this.consume(
      `login:email:${sha256Hex(email)}`,
      this.config.get('LOGIN_RATE_LIMIT_EMAIL_MAX'),
      windowSeconds,
    );
  }

  /** Limit step-up attempts per admin account. */
  async enforceStepUp(adminId: string): Promise<RateLimitResult> {
    return this.consume(
      `step-up:admin:${adminId}`,
      this.config.get('STEP_UP_RATE_LIMIT_MAX'),
      this.config.get('STEP_UP_RATE_LIMIT_WINDOW_SECONDS'),
    );
  }

  /** Limit Installation Wizard requests per client IP. */
  async enforceSetup(ip: string | null | undefined): Promise<RateLimitResult> {
    return this.consume(`setup:ip:${ip ?? 'unknown'}`, SETUP_RATE_LIMIT_MAX, SETUP_RATE_LIMIT_WINDOW_SECONDS);
  }
}
