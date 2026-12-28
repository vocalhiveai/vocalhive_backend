import { Injectable, type PipeTransform } from '@nestjs/common';
import type { ZodType } from 'zod';
import { KernelError } from '../domain/errors.js';

/**
 * Zod validation pipe (build.md section 9.5).
 * Usage: @Body(new ZodValidationPipe(schema)) or @Query(new ZodValidationPipe(schema)).
 * Unknown fields are rejected when the schema uses .strict().
 */
@Injectable()
export class ZodValidationPipe implements PipeTransform {
  constructor(private readonly schema: ZodType) {}

  transform(value: unknown): unknown {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      throw new KernelError(
        'VALIDATION_ERROR',
        'Request validation failed',
        400,
        result.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      );
    }
    return result.data;
  }
}
