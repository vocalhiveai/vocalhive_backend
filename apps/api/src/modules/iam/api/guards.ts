import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import { COOKIE_NAMES } from '@vocalhive/contracts';
import {
  IS_PUBLIC_KEY,
  PERMISSION_KEY,
  STEP_UP_KEY,
  readCookie,
  requestContext,
} from '../../../platform/api/auth-metadata.js';
import { KernelError } from '../../../platform/domain/errors.js';
import { verifyStepUpToken } from '../../../platform/domain/realtime-auth.js';
import { ConfigService } from '../../../platform/infrastructure/config.service.js';
import { AuthService } from '../application/auth.service.js';
import { constantTimeEqual } from '../domain/crypto.js';

function headerValue(request: FastifyRequest, name: string): string | undefined {
  const raw = request.headers[name];
  return Array.isArray(raw) ? raw[0] : raw;
}

/** Global authentication + RBAC guard. Public routes skip it; all other routes need a live admin session. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auth: AuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets);
    if (isPublic) return true;
    const request = context.switchToHttp().getRequest<FastifyRequest>();
    const state = requestContext(request);

    const authorization = headerValue(request, 'authorization');
    let token: string | undefined;
    if (authorization?.toLowerCase().startsWith('bearer ')) {
      token = authorization.slice(7).trim();
      state.authSource = 'bearer';
    }
    if (!token) {
      token = readCookie(request.headers.cookie, COOKIE_NAMES.access);
      state.authSource = 'cookie';
    }
    if (!token) throw new KernelError('UNAUTHORIZED', 'Authentication required', 401);
    const actor = await this.auth.validateAccessToken(token);
    state.actor = actor;

    const permission = this.reflector.getAllAndOverride<string | undefined>(PERMISSION_KEY, targets);
    if (permission && !actor.permissions.includes(permission)) {
      throw new KernelError('FORBIDDEN', 'You do not have permission to perform this action', 403, { permission });
    }
    return true;
  }
}

/** Double-submit CSRF check for cookie-authenticated mutations. Bearer clients are exempt. */
@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets);
    if (isPublic) return true;
    const request = context.switchToHttp().getRequest<FastifyRequest>();
    if (request.method === 'GET' || request.method === 'HEAD' || request.method === 'OPTIONS') return true;
    const state = requestContext(request);
    if (state.authSource !== 'cookie') return true;
    const header = headerValue(request, 'x-csrf-token');
    const cookie = readCookie(request.headers.cookie, COOKIE_NAMES.csrf);
    if (!header || !cookie || !constantTimeEqual(header, cookie)) {
      throw new KernelError('CSRF_INVALID', 'CSRF token is missing or invalid', 403);
    }
    return true;
  }
}

/** Require X-Step-Up-Token (5-minute token bound to the current admin session) on high-risk routes. */
@Injectable()
export class StepUpGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly config: ConfigService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<boolean>(STEP_UP_KEY, [context.getHandler(), context.getClass()]);
    if (!required) return true;
    const request = context.switchToHttp().getRequest<FastifyRequest>();
    const state = requestContext(request);
    const actor = state.actor;
    if (!actor) throw new KernelError('UNAUTHORIZED', 'Authentication required', 401);
    const token = headerValue(request, 'x-step-up-token');
    if (!token) throw new KernelError('STEP_UP_REQUIRED', 'Step-up verification is required for this action', 403);
    let claims;
    try {
      claims = verifyStepUpToken(token, this.config.get('JWT_ACCESS_SECRET'));
    } catch {
      throw new KernelError('STEP_UP_REQUIRED', 'Step-up token is invalid or expired', 403);
    }
    if (claims.sub !== actor.adminId || !claims.sid || claims.sid !== actor.sessionId) {
      throw new KernelError('STEP_UP_REQUIRED', 'Step-up token does not match this session', 403);
    }
    return true;
  }
}
