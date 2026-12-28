import { ArgumentsHost, Catch, HttpException, Inject, type ExceptionFilter } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Logger } from 'pino';
import { ZodError } from 'zod';
import { KernelError } from '../domain/errors.js';
import { APP_LOGGER } from '../infrastructure/logger.js';
import { Sentry } from '../infrastructure/sentry.js';

interface ErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
    requestId: string;
  };
}

const STATUS_CODES: Record<number, string> = {
  400: 'VALIDATION_ERROR',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  405: 'METHOD_NOT_ALLOWED',
  408: 'REQUEST_TIMEOUT',
  409: 'CONFLICT',
  413: 'PAYLOAD_TOO_LARGE',
  415: 'UNSUPPORTED_MEDIA_TYPE',
  422: 'VALIDATION_ERROR',
  429: 'RATE_LIMITED',
};

/** Fastify errors (bad JSON, body too large, ...) carry a statusCode instead of being HttpExceptions. */
function readHttpError(exception: unknown): { status: number; message: string } | undefined {
  if (typeof exception !== 'object' || exception === null) return undefined;
  const candidate = exception as { statusCode?: unknown; status?: unknown; message?: unknown };
  const status = typeof candidate.statusCode === 'number' ? candidate.statusCode : candidate.status;
  if (typeof status !== 'number' || !Number.isInteger(status) || status < 400 || status > 599) return undefined;
  const message = typeof candidate.message === 'string' && candidate.message.length > 0 ? candidate.message : 'Request failed';
  return { status, message };
}

export function errorCodeForStatus(status: number): string {
  return STATUS_CODES[status] ?? (status >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_ERROR');
}

export function buildErrorBody(input: {
  code: string;
  message: string;
  details?: unknown;
  requestId: string;
}): ErrorBody {
  return {
    error: {
      code: input.code,
      message: input.message,
      ...(input.details !== undefined ? { details: input.details } : {}),
      requestId: input.requestId,
    },
  };
}

/** Global filter: every error leaves as { error: { code, message, details, requestId } } (section 9.5). */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(@Inject(APP_LOGGER) private readonly logger: Logger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const reply = http.getResponse<FastifyReply>();
    const request = http.getRequest<FastifyRequest>();
    const requestId = String(request.id ?? 'unknown');

    let status = 500;
    let code = 'INTERNAL_ERROR';
    let message = 'Internal server error';
    let details: unknown;

    if (exception instanceof KernelError) {
      status = exception.status;
      code = exception.code;
      message = exception.message;
      details = exception.details;
    } else if (exception instanceof ZodError) {
      status = 400;
      code = 'VALIDATION_ERROR';
      message = 'Request validation failed';
      details = exception.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message }));
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      code = errorCodeForStatus(status);
      const response = exception.getResponse();
      if (typeof response === 'string') {
        message = response;
      } else if (response && typeof response === 'object' && 'message' in response) {
        const raw = (response as { message?: unknown }).message;
        message = Array.isArray(raw) ? raw.map(String).join('; ') : String(raw ?? exception.message);
      } else {
        message = exception.message;
      }
      if (status >= 500) message = 'Internal server error';
    } else {
      const httpError = readHttpError(exception);
      if (httpError) {
        status = httpError.status;
        code = errorCodeForStatus(status);
        message = status >= 500 ? 'Internal server error' : httpError.message;
      }
    }

    if (status >= 500) {
      this.logger.error(
        { err: exception, requestId, method: request.method, url: request.url, status },
        'Request failed with server error',
      );
      Sentry.captureException(exception, { tags: { requestId } });
    } else if (status !== 404) {
      this.logger.warn({ requestId, method: request.method, url: request.url, status, code }, message);
    }

    void reply.status(status).send(buildErrorBody({ code, message, details, requestId }));
  }
}
