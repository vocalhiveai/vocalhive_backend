import { Body, Controller, Get, Headers, HttpCode, Ip, Post } from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  setupAdminAccountSchema,
  setupDemoDataSchema,
  setupGeneralSchema,
  setupIntegrationsSchema,
} from '@vocalhive/contracts';
import { Public, SkipAudit } from '../../../platform/api/auth-metadata.js';
import { SetupService } from '../application/setup.service.js';

/** Public Installation Wizard endpoints; every route requires x-setup-token. */
@Controller('api/v1/admin/setup')
@Public()
@SkipAudit()
@ApiTags('Setup')
@ApiHeader({ name: 'x-setup-token', required: true, description: 'One-time setup token from the installer' })
export class SetupController {
  constructor(private readonly setup: SetupService) {}

  @Get('status')
  @ApiOperation({ summary: 'Setup requirements and completed steps' })
  async status(
    @Headers('x-setup-token') token: string | undefined,
    @Ip() ip: string,
  ): Promise<{ data: Record<string, unknown> }> {
    await this.setup.assertAccess(token, ip);
    return { data: await this.setup.status() };
  }

  @Post('general')
  @HttpCode(200)
  @ApiOperation({ summary: 'Save platform identity and branding' })
  async general(
    @Headers('x-setup-token') token: string | undefined,
    @Ip() ip: string,
    @Body() body: unknown,
  ): Promise<{ data: Record<string, unknown> }> {
    await this.setup.assertAccess(token, ip);
    return { data: await this.setup.general(setupGeneralSchema.parse(body)) };
  }

  @Post('database/test')
  @HttpCode(200)
  @ApiOperation({ summary: 'Test PostgreSQL connectivity and migration state' })
  async databaseTest(
    @Headers('x-setup-token') token: string | undefined,
    @Ip() ip: string,
  ): Promise<{ data: Record<string, unknown> }> {
    await this.setup.assertAccess(token, ip);
    return { data: await this.setup.databaseTest() };
  }

  @Post('database/migrate')
  @HttpCode(200)
  @ApiOperation({ summary: 'Run pending database migrations' })
  async databaseMigrate(
    @Headers('x-setup-token') token: string | undefined,
    @Ip() ip: string,
  ): Promise<{ data: Record<string, unknown> }> {
    await this.setup.assertAccess(token, ip);
    return { data: await this.setup.databaseMigrate() };
  }

  @Post('cache/test')
  @HttpCode(200)
  @ApiOperation({ summary: 'Test Redis and queue registration' })
  async cacheTest(
    @Headers('x-setup-token') token: string | undefined,
    @Ip() ip: string,
  ): Promise<{ data: Record<string, unknown> }> {
    await this.setup.assertAccess(token, ip);
    return { data: await this.setup.cacheTest() };
  }

  @Post('storage/init')
  @HttpCode(200)
  @ApiOperation({ summary: 'Create storage buckets' })
  async storageInit(
    @Headers('x-setup-token') token: string | undefined,
    @Ip() ip: string,
  ): Promise<{ data: Record<string, unknown> }> {
    await this.setup.assertAccess(token, ip);
    return { data: await this.setup.storageInit() };
  }

  @Post('storage/test')
  @HttpCode(200)
  @ApiOperation({ summary: 'Write, read and delete a storage test object' })
  async storageTest(
    @Headers('x-setup-token') token: string | undefined,
    @Ip() ip: string,
  ): Promise<{ data: Record<string, unknown> }> {
    await this.setup.assertAccess(token, ip);
    return { data: await this.setup.storageTest() };
  }

  @Post('admin-account')
  @HttpCode(200)
  @ApiOperation({ summary: 'Create the first Super Admin account' })
  async adminAccount(
    @Headers('x-setup-token') token: string | undefined,
    @Ip() ip: string,
    @Body() body: unknown,
  ): Promise<{ data: Record<string, unknown> }> {
    await this.setup.assertAccess(token, ip);
    return { data: await this.setup.adminAccount(setupAdminAccountSchema.parse(body)) };
  }

  @Post('integrations')
  @HttpCode(200)
  @ApiOperation({ summary: 'Save integration secrets (encrypted) and non-secret config' })
  async integrations(
    @Headers('x-setup-token') token: string | undefined,
    @Ip() ip: string,
    @Body() body: unknown,
  ): Promise<{ data: Record<string, unknown> }> {
    await this.setup.assertAccess(token, ip);
    return { data: await this.setup.integrations(setupIntegrationsSchema.parse(body)) };
  }

  @Post('demo-data')
  @HttpCode(200)
  @ApiOperation({ summary: 'Seed reference data' })
  async demoData(
    @Headers('x-setup-token') token: string | undefined,
    @Ip() ip: string,
    @Body() body: unknown,
  ): Promise<{ data: Record<string, unknown> }> {
    await this.setup.assertAccess(token, ip);
    setupDemoDataSchema.parse(body);
    return { data: await this.setup.demoData() };
  }

  @Post('complete')
  @HttpCode(200)
  @ApiOperation({ summary: 'Finish installation, lock setup and rotate the setup token' })
  async complete(
    @Headers('x-setup-token') token: string | undefined,
    @Ip() ip: string,
  ): Promise<{ data: Record<string, unknown> }> {
    await this.setup.assertAccess(token, ip);
    return { data: await this.setup.complete() };
  }
}
