import { Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { PlatformModule } from '../../platform/platform.module.js';
import { OverviewModule } from '../overview/overview.module.js';
import { AuthService } from './application/auth.service.js';
import { AdminUsersService } from './application/admin-users.service.js';
import { AdminSecurityService } from './application/admin-security.service.js';
import { RolesService } from './application/roles.service.js';
import { PasswordService } from './infrastructure/password.service.js';
import { AuditService } from './infrastructure/audit.service.js';
import { AuditInterceptor } from './infrastructure/audit.interceptor.js';
import { RateLimitService } from './infrastructure/rate-limit.service.js';
import { AuthController } from './api/auth.controller.js';
import { AdminsController } from './api/admins.controller.js';
import { RolesController } from './api/roles.controller.js';
import { AuditController } from './api/audit.controller.js';
import { AuthGuard, CsrfGuard, StepUpGuard } from './api/guards.js';

/**
 * IAM module (build.md Phase 4): admin authentication, 2FA, rotating refresh tokens,
 * RBAC guard, roles/permissions/admin users/invitations and the global audit interceptor.
 */
@Module({
  imports: [PlatformModule, OverviewModule],
  controllers: [AuthController, AdminsController, RolesController, AuditController],
  providers: [
    PasswordService,
    AuditService,
    RateLimitService,
    AuthService,
    AdminUsersService,
    AdminSecurityService,
    RolesService,
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: CsrfGuard },
    { provide: APP_GUARD, useClass: StepUpGuard },
    { provide: APP_INTERCEPTOR, useClass: AuditInterceptor },
  ],
  exports: [AuthService, PasswordService, AuditService, RateLimitService, AdminSecurityService],
})
export class IamModule {}
