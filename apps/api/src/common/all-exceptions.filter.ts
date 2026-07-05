import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { AppError } from '@ums/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthedRequest } from '../iam/auth/request-context';

interface ErrorBody {
  statusCode: number;
  code: string;
  message: string;
}

interface MinimalResponse {
  status(code: number): { json(body: ErrorBody): unknown };
}

/**
 * Global error boundary: maps domain {@link AppError} and Nest HttpExceptions to sanitized JSON
 * (no stack traces / internal details leak), and audits the security-relevant outcomes —
 * authorization denials (403) and server errors (5xx). Catches guard-thrown exceptions too.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  constructor(private readonly audit: AuditService) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const req = http.getRequest<AuthedRequest>();
    const res = http.getResponse<MinimalResponse>();
    const body = toBody(exception);

    if (body.statusCode === HttpStatus.FORBIDDEN || body.statusCode >= 500) {
      void this.audit.record({
        actorId: req.context?.userId ?? 'anonymous',
        actorEmail: req.context?.email,
        action: body.statusCode >= 500 ? 'request.error' : 'access.denied',
        resource: req.path,
        method: req.method,
        path: req.path,
        statusCode: body.statusCode,
        ip: req.ip,
      });
    }
    if (body.statusCode >= 500) {
      // A driver/connection error can embed credentials in a URI (e.g. mongodb://user:pass@host) —
      // strip that specific, concrete pattern before it reaches the server log (CLAUDE.md §8).
      const err = exception as Error;
      const sanitized = new Error(redactConnectionStrings(err?.message));
      sanitized.name = err?.name ?? 'Error';
      sanitized.stack = err?.stack ? redactConnectionStrings(err.stack) : undefined;
      this.logger.error(`${req.method} ${req.path} -> ${body.statusCode}`, sanitized);
    }

    res.status(body.statusCode).json(body);
  }
}

function toBody(exception: unknown): ErrorBody {
  if (exception instanceof AppError) {
    return { statusCode: exception.httpStatus, code: exception.code, message: exception.message };
  }
  if (exception instanceof HttpException) {
    const statusCode = exception.getStatus();
    return { statusCode, code: codeFromStatus(statusCode), message: exception.message };
  }
  // Unknown error: never leak internals.
  return { statusCode: 500, code: 'INTERNAL', message: 'Internal server error' };
}

/** Strip embedded `user:pass@` credentials from a URI-shaped substring (e.g. a Mongo connection string). */
function redactConnectionStrings(text: string | undefined): string {
  if (!text) return '';
  return text.replace(/:\/\/[^/\s:@]+:[^/\s@]+@/g, '://[redacted]@');
}

function codeFromStatus(status: number): string {
  switch (status) {
    case 400:
      return 'VALIDATION';
    case 401:
      return 'UNAUTHORIZED';
    case 403:
      return 'FORBIDDEN';
    case 404:
      return 'NOT_FOUND';
    case 409:
      return 'CONFLICT';
    case 429:
      return 'RATE_LIMITED';
    default:
      return status >= 500 ? 'INTERNAL' : 'ERROR';
  }
}
