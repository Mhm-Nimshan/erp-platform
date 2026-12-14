import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Prisma } from '../../generated/prisma/client';

export interface ErrorDetail {
  field?: string;
  message: string;
}

const CODE_BY_STATUS: Record<number, string> = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  422: 'BUSINESS_RULE',
  429: 'RATE_LIMITED',
};

interface Normalized {
  status: number;
  code: string;
  message: string;
  details?: ErrorDetail[];
}

/** Single place that turns every thrown error into the standard error envelope. Never leaks internals. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exceptions');

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const req = http.getRequest<Request & { id?: string }>();
    const res = http.getResponse<Response>();
    const correlationId = String(req.id ?? res.getHeader('x-correlation-id') ?? '');

    const n = this.normalize(exception);
    if (n.status >= 500) {
      this.logger.error({ correlationId, err: exception }, 'Unhandled exception');
    }
    if (res.headersSent) return;
    res.status(n.status).json({
      success: false,
      message: n.message,
      error: { code: n.code, details: n.details ?? [], correlationId },
    });
  }

  private normalize(exception: unknown): Normalized {
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      const obj = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
      const code = typeof obj.code === 'string' ? obj.code : (CODE_BY_STATUS[status] ?? 'ERROR');
      const details = Array.isArray(obj.details) ? (obj.details as ErrorDetail[]) : undefined;
      let message = typeof body === 'string' ? body : typeof obj.message === 'string' ? obj.message : exception.message;
      if (code === 'VALIDATION_ERROR') message = 'Validation failed';
      return { status, code, message, details };
    }
    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002') return { status: 409, code: 'CONFLICT', message: 'A record with these values already exists' };
      if (exception.code === 'P2025') return { status: 404, code: 'NOT_FOUND', message: 'Resource not found' };
      if (exception.code === 'P2034') return { status: 409, code: 'CONFLICT', message: 'The record was changed by someone else at the same moment; please retry' };
      if (exception.code === 'P2003') return { status: 422, code: 'BUSINESS_RULE', message: 'Referenced record does not exist or is in use' };
    }
    return { status: HttpStatus.INTERNAL_SERVER_ERROR, code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' };
  }
}
