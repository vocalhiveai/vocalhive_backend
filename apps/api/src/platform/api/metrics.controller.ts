import { Controller, Get, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { FastifyReply } from 'fastify';
import { MetricsService } from '../infrastructure/metrics.service.js';
import { DatabaseService } from '../infrastructure/database.service.js';
import { QueueService } from '../infrastructure/queue.service.js';
import { Public } from './auth-metadata.js';

/** Prometheus scrape endpoint (plain text, no auth; scraped inside the private network). */
@Public()
@ApiExcludeController()
@Controller('metrics')
export class MetricsController {
  constructor(
    private readonly metrics: MetricsService,
    private readonly database: DatabaseService,
    private readonly queues: QueueService,
  ) {}

  @Get()
  async scrape(@Res() reply: FastifyReply): Promise<void> {
    await this.metrics.refreshDynamic(this.database, this.queues);
    const { contentType, body } = await this.metrics.render();
    reply.header('content-type', contentType).send(body);
  }
}
