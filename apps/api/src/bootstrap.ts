import { INestApplication, VersioningType } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { json, type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { responseCompression } from './common/http/compression.middleware';
import { createValidationPipe } from './common/validation/validation.pipe';

/** Shared HTTP setup so production and tests run the exact same pipeline. */
export function configureApp(app: INestApplication, corsOrigins: string[]): void {
  app.use(
    helmet({
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      crossOriginResourcePolicy: { policy: 'same-origin' },
      hsts: { maxAge: 31_536_000, includeSubDomains: true },
    }),
  );
  app.use(cookieParser());
  app.use(responseCompression);

  // Prevent browsers and shared proxies from caching authenticated ERP API responses on disk.
  app.use('/api/v1', (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    next();
  });

  // --- attendance --- a 1000-row biometric import is ~100 KB, above the 100 KB default; registered before Nest's own parser so it wins for this route only
  // (wrapped in an anonymous function: Nest skips installing its own JSON parser if it finds one named jsonParser)
  const importBody = json({ limit: '1mb' });
  app.use('/api/v1/attendance/import', (req: Request, res: Response, next: NextFunction) => importBody(req, res, next));
  app.enableCors({
    origin: corsOrigins,
    credentials: true,
    methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token', 'X-Correlation-Id'],
    exposedHeaders: ['X-Correlation-Id', 'Content-Disposition'],
    maxAge: 600,
  });
  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  app.useGlobalPipes(createValidationPipe());
  app.enableShutdownHooks();
}
