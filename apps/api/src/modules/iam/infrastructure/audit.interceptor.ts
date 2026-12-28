import { Injectable, type CallHandler, type ExecutionContext, type NestInterceptor } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import { mergeMap, type Observable } from 'rxjs';
import {
  AUDIT_KEY,
  IS_PUBLIC_KEY,
  SKIP_AUDIT_KEY,
  requestContext,
  type AuditMetadata,
} from '../../../platform/api/auth-metadata.js';
import { AuditService, redactJson } from './audit.service.js';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function firstString(value: string | string[] | undefined): string | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

/** Record every successful mutating request as an audit_logs row with redacted before/after JSON. */
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly audit: AuditService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<FastifyRequest>();
    if (!MUTATING_METHODS.has(request.method)) return next.handle();

    const handler = context.getHandler();
    const cls = context.getClass();
    const skip = this.reflector.getAllAndOverride<boolean>(SKIP_AUDIT_KEY, [handler, cls]);
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [handler, cls]);
    const state = requestContext(request);
    if (skip || isPublic || !state.actor) return next.handle();

    const metadata = this.reflector.getAllAndOverride<AuditMetadata | undefined>(AUDIT_KEY, [handler, cls]);
    const actor = state.actor;
    const params = (request.params ?? {}) as Record<string, string | undefined>;

    return next.handle().pipe(
      mergeMap(async (result: unknown) => {
        const payload =
          result !== null && typeof result === 'object' && 'data' in result
            ? (result as { data: unknown }).data
            : result;
        const data = payload !== null && typeof payload === 'object' ? (payload as Record<string, unknown>) : {};
        const nestedAdmin =
          data.admin !== null && typeof data.admin === 'object' ? (data.admin as Record<string, unknown>) : undefined;
        const targetId =
          (metadata?.targetIdParam ? params[metadata.targetIdParam] : undefined) ??
          params.id ??
          (typeof data.id === 'string' ? data.id : undefined) ??
          (typeof nestedAdmin?.id === 'string' ? nestedAdmin.id : undefined) ??
          (metadata?.targetType === 'admin_user' ? actor.adminId : undefined) ??
          null;
        const before = state.auditBefore ?? (request.body && typeof request.body === 'object' ? request.body : {});
        await this.audit.record({
          actorId: actor.adminId,
          actorType: 'admin',
          actorEmail: actor.email,
          action: metadata?.action ?? `${request.method} ${request.routeOptions?.url ?? request.url}`,
          module: metadata?.module ?? 'platform',
          targetType: metadata?.targetType ?? null,
          targetId,
          before: redactJson(before),
          after: redactJson(payload),
          ip: request.ip ?? null,
          userAgent: firstString(request.headers['user-agent']),
          requestId: String(request.id ?? ''),
        });
        return result;
      }),
    );
  }
}
