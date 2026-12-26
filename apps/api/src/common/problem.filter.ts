import { Catch, HttpException, Logger, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { AppError, publicProblemFields, studioOnlyProblemFields } from './app-error.js';
import { errorCatalog, type ErrorCode } from './error-codes.js';

// Framework errors (unknown route, malformed JSON, oversized body) carry only an HTTP status.
const codeForStatus: Partial<Record<number, ErrorCode>> = {
  400: 'VALIDATION_FAILED',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  405: 'NOT_FOUND',
  429: 'RATE_LIMITED',
  503: 'SERVICE_UNAVAILABLE',
};

// Node network errors and PostgreSQL SQLSTATEs that mean the database cannot be reached.
const connectionCodes = new Set([
  'ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'ETIMEDOUT', 'EHOSTUNREACH', 'EAI_AGAIN',
  '57P01', '57P02', '57P03', '53300',
]);
const connectionMessages = /timeout exceeded when trying to connect|Connection terminated/;

const studioFields = [...publicProblemFields, ...studioOnlyProblemFields];

// Sends every error as application/problem+json (docs/architecture/api.md, 오류 응답).
// Only AppError fields reach the body: an exception message, SQL text or stack never does.
// Attendee and other non-studio paths get the Problem fields only, so studio fields cannot leak.
@Catch()
export class ProblemFilter implements ExceptionFilter {
  private readonly logger = new Logger(ProblemFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const request = http.getRequest<FastifyRequest>();
    const reply = http.getResponse<FastifyReply>();
    const error = this.toAppError(exception, request);
    if (reply.sent) return;

    const { status, title } = errorCatalog[error.code];
    const body: Record<string, unknown> = { code: error.code, title, status };
    for (const key of isStudio(request) ? studioFields : publicProblemFields) {
      if (error.fields[key] !== undefined) body[key] = error.fields[key];
    }
    if (error.options.retryAfter !== undefined) {
      void reply.header('retry-after', String(Math.max(0, Math.ceil(error.options.retryAfter))));
    }
    void reply.status(status).header('content-type', 'application/problem+json; charset=utf-8').send(body);
  }

  private toAppError(exception: unknown, request: FastifyRequest): AppError {
    if (exception instanceof AppError) return exception;
    const code = frameworkCode(exception);
    if (code) return new AppError(code);
    if (isConnectionFailure(exception)) {
      this.logger.warn(`${where(request)}: database unavailable (${describe(exception)})`);
      return new AppError('SERVICE_UNAVAILABLE');
    }
    this.logger.error(`${where(request)}: ${describe(exception)}`, frames(exception));
    return new AppError('INTERNAL_ERROR');
  }
}

// The code for an error the framework raised with an HTTP status.
// FastifyAdapter turns Fastify's 4xx errors (413 body too large, 415 unsupported content type)
// into HttpException; a FST_ error that reaches the filter unmapped is read the same way.
// Other errors carrying a statusCode, such as a failed outgoing call, stay 500.
function frameworkCode(exception: unknown): ErrorCode | undefined {
  let status: unknown;
  if (exception instanceof HttpException) {
    status = exception.getStatus();
  } else if (typeof exception === 'object' && exception !== null) {
    const { code, statusCode } = exception as { code?: unknown; statusCode?: unknown };
    if (typeof code === 'string' && code.startsWith('FST_')) status = statusCode;
  }
  if (typeof status !== 'number') return undefined;
  return codeForStatus[status] ?? (status >= 400 && status < 500 ? 'VALIDATION_FAILED' : undefined);
}

function isStudio(request: FastifyRequest) {
  const path = request.url.split('?', 1)[0];
  return path === '/studio' || path.startsWith('/studio/');
}

// The route pattern, not the URL, so path values and query strings stay out of the log.
function where(request: FastifyRequest) {
  return `${request.method} ${request.routeOptions?.url ?? '(no route)'} request ${request.id}`;
}

// Error names, SQLSTATE codes and constraint names down the cause chain. Messages are left out:
// a query error message holds the SQL text and its parameters, which can include emails and tokens.
function describe(error: unknown): string {
  const parts: string[] = [];
  for (let current = error, depth = 0; current && depth < 5; depth++) {
    const { code, constraint } = current as { code?: unknown; constraint?: unknown };
    // The class name: DrizzleQueryError keeps the plain name "Error".
    let part = current instanceof Error ? current.constructor.name : typeof current;
    if (typeof code === 'string') part += ` ${code}`;
    if (typeof constraint === 'string') part += ` constraint=${constraint}`;
    parts.push(part);
    current = (current as { cause?: unknown }).cause;
  }
  return parts.join(' <- ');
}

// Stack frames without the first lines, which repeat the message.
function frames(error: unknown): string | undefined {
  const stack = error instanceof Error ? error.stack : undefined;
  return stack?.split('\n').filter((line) => /^\s+at /.test(line)).slice(0, 10).join('\n');
}

function isConnectionFailure(error: unknown): boolean {
  for (let current = error, depth = 0; current && depth < 5; depth++) {
    const { code } = current as { code?: unknown };
    if (typeof code === 'string' && (connectionCodes.has(code) || code.startsWith('08'))) return true;
    if (current instanceof Error && connectionMessages.test(current.message)) return true;
    if (current instanceof AggregateError && current.errors.some(isConnectionFailure)) return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}
