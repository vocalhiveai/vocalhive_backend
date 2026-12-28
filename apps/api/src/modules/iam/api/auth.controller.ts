import { Body, Controller, Delete, Get, HttpCode, Param, Post, Req, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { FastifyReply, FastifyRequest } from 'fastify';
import {
  COOKIE_NAMES,
  loginSchema,
  refreshSchema,
  sessionParamsSchema,
  stepUpSchema,
  twoFactorDisableSchema,
  twoFactorVerifySchema,
  type LoginInput,
} from '@vocalhive/contracts';
import { ZodValidationPipe } from '../../../platform/api/zod-validation.pipe.js';
import {
  AuditAction,
  Public,
  SkipAudit,
  readCookie,
  requestContext,
  type RequestActor,
} from '../../../platform/api/auth-metadata.js';
import { KernelError } from '../../../platform/domain/errors.js';
import { ConfigService } from '../../../platform/infrastructure/config.service.js';
import { AuthService } from '../application/auth.service.js';
import { constantTimeEqual } from '../domain/crypto.js';
import { clearAuthCookies, setAuthCookies } from './cookies.js';

function meta(request: FastifyRequest) {
  const ua = request.headers['user-agent'];
  return {
    ip: request.ip ?? null,
    userAgent: Array.isArray(ua) ? (ua[0] ?? null) : (ua ?? null),
    requestId: String(request.id ?? ''),
  };
}

function actorOf(request: FastifyRequest): RequestActor {
  const actor = requestContext(request).actor;
  if (!actor) throw new KernelError('UNAUTHORIZED', 'Authentication required', 401);
  return actor;
}

@ApiTags('IAM')
@Controller('api/v1/admin/auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: ConfigService,
  ) {}

  @Post('login')
  @Public()
  @HttpCode(200)
  @ApiOperation({ summary: 'Admin login (sets httpOnly session cookies and returns tokens)' })
  async login(
    @Body(new ZodValidationPipe(loginSchema)) body: LoginInput,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const result = await this.auth.login(body, meta(request));
    setAuthCookies(reply, this.config, result);
    return { data: result };
  }

  @Post('refresh')
  @Public()
  @HttpCode(200)
  @ApiOperation({ summary: 'Rotate a refresh token; reuse of an old token revokes the token family' })
  async refresh(
    @Body(new ZodValidationPipe(refreshSchema)) body: { refreshToken?: string },
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    let rawToken = body.refreshToken;
    if (!rawToken) {
      const header = request.headers['x-csrf-token'];
      const headerValue = Array.isArray(header) ? header[0] : header;
      const cookie = readCookie(request.headers.cookie, COOKIE_NAMES.csrf);
      if (!headerValue || !cookie || !constantTimeEqual(headerValue, cookie)) {
        throw new KernelError('CSRF_INVALID', 'CSRF token is missing or invalid', 403);
      }
      rawToken = readCookie(request.headers.cookie, COOKIE_NAMES.refresh);
    }
    if (!rawToken) throw new KernelError('INVALID_REFRESH_TOKEN', 'Refresh token is invalid', 401);
    const result = await this.auth.refresh(rawToken, meta(request));
    setAuthCookies(reply, this.config, result);
    return { data: result };
  }

  @Post('logout')
  @HttpCode(200)
  @SkipAudit()
  @ApiOperation({ summary: 'Logout the current admin session and clear cookies' })
  async logout(@Req() request: FastifyRequest, @Res({ passthrough: true }) reply: FastifyReply) {
    const result = await this.auth.logout(actorOf(request), meta(request));
    clearAuthCookies(reply, this.config);
    return { data: result };
  }

  @Get('me')
  @ApiOperation({ summary: 'Current admin profile, roles and permissions' })
  async me(@Req() request: FastifyRequest) {
    return { data: await this.auth.me(actorOf(request)) };
  }

  @Get('sessions')
  @ApiOperation({ summary: 'List sessions for the current admin' })
  async sessions(@Req() request: FastifyRequest) {
    return { data: await this.auth.listSessions(actorOf(request)) };
  }

  @Delete('sessions/:id')
  @AuditAction({ action: 'auth.session.revoke', module: 'auth', targetType: 'admin_session', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Revoke one of the current admin sessions' })
  async revokeSession(
    @Param(new ZodValidationPipe(sessionParamsSchema)) params: { id: string },
    @Req() request: FastifyRequest,
  ) {
    return { data: await this.auth.revokeSession(actorOf(request), params.id) };
  }

  @Post('2fa/setup')
  @HttpCode(200)
  @AuditAction({ action: 'auth.2fa.setup', module: 'auth', targetType: 'admin_user' })
  @ApiOperation({ summary: 'Generate a TOTP secret and otpauth URL for two-factor setup' })
  async setupTwoFactor(@Req() request: FastifyRequest) {
    return { data: await this.auth.setupTwoFactor(actorOf(request).adminId) };
  }

  @Post('2fa/verify')
  @HttpCode(200)
  @AuditAction({ action: 'auth.2fa.verify', module: 'auth', targetType: 'admin_user' })
  @ApiOperation({ summary: 'Verify a TOTP code, enable two-factor auth and return recovery codes once' })
  async verifyTwoFactor(
    @Body(new ZodValidationPipe(twoFactorVerifySchema)) body: { code: string },
    @Req() request: FastifyRequest,
  ) {
    return { data: await this.auth.verifyTwoFactor(actorOf(request).adminId, body.code) };
  }

  @Post('2fa/disable')
  @HttpCode(200)
  @AuditAction({ action: 'auth.2fa.disable', module: 'auth', targetType: 'admin_user' })
  @ApiOperation({ summary: 'Disable two-factor auth after re-entering the admin password' })
  async disableTwoFactor(
    @Body(new ZodValidationPipe(twoFactorDisableSchema)) body: { password: string },
    @Req() request: FastifyRequest,
  ) {
    return { data: await this.auth.disableTwoFactor(actorOf(request).adminId, body.password) };
  }

  @Post('step-up')
  @HttpCode(200)
  @AuditAction({ action: 'auth.step_up', module: 'auth', targetType: 'admin_user' })
  @ApiOperation({ summary: 'Get a 5-minute X-Step-Up-Token after re-entering password or TOTP' })
  async stepUp(
    @Body(new ZodValidationPipe(stepUpSchema)) body: { password?: string; totpCode?: string },
    @Req() request: FastifyRequest,
  ) {
    const actor = actorOf(request);
    const state = requestContext(request);
    state.auditBefore = { method: body.password !== undefined ? 'password' : 'totp' };
    return { data: await this.auth.stepUp(actor, body) };
  }
}
