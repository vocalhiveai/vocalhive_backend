import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { SwaggerModule } from '@nestjs/swagger';
import { parseEnv } from '@vocalhive/contracts';
import { loadEnv } from '@vocalhive/db';
import type { FastifyRequest } from 'fastify';
import { AppModule } from './app.module.js';
import { buildOpenApiDocument } from './openapi.js';
import { AppIoAdapter } from './platform/infrastructure/io-adapter.js';
import { createLogger, NestPinoLogger } from './platform/infrastructure/logger.js';
import { MetricsService } from './platform/infrastructure/metrics.service.js';
import { RedisService } from './platform/infrastructure/redis.service.js';
import { initSentry, Sentry } from './platform/infrastructure/sentry.js';

async function bootstrap(): Promise<void> {
  loadEnv();
  const env = parseEnv(process.env);
  const logger = createLogger('vocalhive-api', env.LOG_LEVEL);
  initSentry(env, 'api');

  const adapter = new FastifyAdapter({
    trustProxy: true,
    bodyLimit: 2 * 1024 * 1024,
    genReqId: (req: { headers: Record<string, string | string[] | undefined> }) => {
      const header = req.headers['x-request-id'];
      const value = Array.isArray(header) ? header[0] : header;
      return value && value.length <= 128 && /^[A-Za-z0-9._:-]+$/.test(value) ? value : randomUUID();
    },
  });

  const app = await NestFactory.create<NestFastifyApplication>(AppModule, adapter, { bufferLogs: true });
  app.useLogger(new NestPinoLogger(logger));
  app.enableCors({
    origin: env.WEB_URL,
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });
  app.enableShutdownHooks();
  app.useWebSocketAdapter(new AppIoAdapter(app, env.WEB_URL));

  await app.init();

  const fastify = app.getHttpAdapter().getInstance();
  const metrics = app.get(MetricsService);
  const redis = app.get(RedisService);

  fastify.addHook('onRequest', async (request, reply) => {
    (request as FastifyRequest & { startedAt?: bigint }).startedAt = process.hrtime.bigint();
    reply.header('x-request-id', request.id);
    reply.header('x-content-type-options', 'nosniff');
    reply.header('x-frame-options', 'DENY');
    reply.header('referrer-policy', 'strict-origin-when-cross-origin');

    // Rate limit all admin routes (except health probes). Generic admin routes use a separate bucket
    // from the stricter login and step-up limits enforced in the IAM service.
    if (request.url.startsWith('/api/v1/admin') && !request.url.startsWith('/api/v1/admin/health')) {
      try {
        const key = `vh:ratelimit:admin:${request.ip}`;
        const count = await redis.client.incr(key);
        if (count === 1) await redis.client.expire(key, 60);
        if (count > 600) {
          reply
            .code(429)
            .header('retry-after', '60')
            .send({
              error: {
                code: 'RATE_LIMITED',
                message: 'Too many admin requests. Try again shortly.',
                details: { retryAfterSeconds: 60 },
                requestId: request.id,
              },
            });
          return reply;
        }
      } catch {
        // Allow the request when Redis is unavailable; auth still requires a valid token.
      }
    }
    return undefined;
  });

  fastify.addHook('onResponse', async (request, reply) => {
    const started = (request as FastifyRequest & { startedAt?: bigint }).startedAt;
    const durationSeconds = started ? Number(process.hrtime.bigint() - started) / 1e9 : 0;
    const route = request.routeOptions?.url ?? 'unmatched';
    metrics.observeHttp(request.method, route, reply.statusCode, durationSeconds);
    logger.info(
      {
        requestId: request.id,
        method: request.method,
        url: request.url.replace(/([?&](token|setupToken|password|secret|key)=)[^&]*/gi, '$1[REDACTED]'),
        route,
        status: reply.statusCode,
        durationMs: Math.round(durationSeconds * 1000),
      },
      'request completed',
    );
  });

  const document = buildOpenApiDocument(app);
  SwaggerModule.setup('api/docs', app, document, {
    jsonDocumentUrl: 'api/docs-json',
    swaggerOptions: { persistAuthorization: true },
  });

  await app.listen(env.API_PORT, env.HOST);
  logger.info({ host: env.HOST, port: env.API_PORT }, 'VocalHive API listening');
}

bootstrap().catch((error: unknown) => {
  // The logger may not exist yet; print the startup failure once and exit non-zero.
  console.error(error instanceof Error ? error.stack ?? error.message : error);
  Sentry.captureException(error);
  process.exitCode = 1;
});
