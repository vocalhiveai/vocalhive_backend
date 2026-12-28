import type { OpenAPIObject } from '@nestjs/swagger';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { INestApplication } from '@nestjs/common';
import { SERVICE_VERSION } from './platform/application/health.service.js';

/** Shared OpenAPI document configuration for /api/docs and docs/openapi.json. */
export function buildOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('VocalHive Super Admin API')
    .setDescription(
      'Admin console API (build.md section 9.5). Errors use { error: { code, message, details, requestId } }. ' +
        'Mutating admin routes write audit_logs and high-risk actions need X-Step-Up-Token.',
    )
    .setVersion(SERVICE_VERSION)
    .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }, 'access-token')
    .addApiKey({ type: 'apiKey', in: 'header', name: 'X-Step-Up-Token' }, 'step-up-token')
    .addApiKey({ type: 'apiKey', in: 'header', name: 'X-Setup-Token' }, 'setup-token')
    .build();
  return SwaggerModule.createDocument(app, config);
}
