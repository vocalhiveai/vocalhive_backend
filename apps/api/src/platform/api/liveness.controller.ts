import { Controller, Get } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Public } from './auth-metadata.js';

/** Plain liveness endpoint used by local checks and probes. */
@Public()
@ApiExcludeController()
@Controller('health')
export class LivenessController {
  @Get()
  live() {
    return { status: 'ok', service: 'vocalhive-api' };
  }
}
