import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import type { Response } from 'express';
import { map, Observable } from 'rxjs';
import { CursorPage, Paginated, Result, SuccessEnvelope } from './api-response';

/** Wraps every successful controller result in the standard envelope (docs/api-standards.md section 3). */
@Injectable()
export class ResponseInterceptor implements NestInterceptor {
  intercept(host: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      map((body: unknown): unknown => {
        if (host.switchToHttp().getResponse<Response>().statusCode === 204) return body;
        if (body instanceof Paginated) {
          return { success: true, message: 'OK', data: body.items, meta: body.meta } satisfies SuccessEnvelope;
        }
        if (body instanceof CursorPage) {
          return { success: true, message: 'OK', data: body.items, meta: { nextCursor: body.nextCursor, limit: body.limit } };
        }
        if (body instanceof Result) {
          return { success: true, message: body.message, data: body.data, meta: null } satisfies SuccessEnvelope;
        }
        if (typeof body === 'object' && body !== null && 'success' in body) return body; // already enveloped
        return { success: true, message: 'OK', data: body ?? null, meta: null } satisfies SuccessEnvelope;
      }),
    );
  }
}
