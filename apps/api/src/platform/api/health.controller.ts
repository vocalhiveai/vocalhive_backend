import { Controller, Get, Res } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiServiceUnavailableResponse, ApiTags } from '@nestjs/swagger';
import type { FastifyReply } from 'fastify';
import { HealthService } from '../application/health.service.js';
import { Public } from './auth-metadata.js';

@Public()
@ApiTags('Platform')
@Controller('api/v1/admin/health')
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get()
  @ApiOperation({ summary: 'Dependency health for database, Redis, S3, mail and queues' })
  @ApiOkResponse({ description: 'All checks are up (or only optional checks are degraded).' })
  @ApiServiceUnavailableResponse({ description: 'Database or Redis is down.' })
  async healthcheck(@Res({ passthrough: true }) reply: FastifyReply) {
    const { httpStatus, report } = await this.health.check();
    reply.status(httpStatus);
    return report;
  }

  @Get('live')
  @ApiOperation({ summary: 'Liveness probe without dependency checks' })
  @ApiOkResponse({ description: 'API process is running.' })
  live() {
    return { status: 'ok', service: 'vocalhive-api' };
  }
}
