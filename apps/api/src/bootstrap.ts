import { INestApplication, VersioningType } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { json } from 'express';
import helmet from 'helmet';
import { createValidationPipe } from './common/validation/validation.pipe';

/** Shared HTTP setup so production and tests run the exact same pipeline. */
export function configureApp(app: INestApplication, corsOrigins: string[]): void {
  app.use(helmet());
  app.use(cookieParser());
  // --- attendance --- a 1000-row biometric import is ~100 KB, above the 100 KB default; registered before Nest's own parser so it wins for this route only
  app.use('/api/v1/attendance/import', json({ limit: '1mb' }));
  app.enableCors({ origin: corsOrigins, credentials: true });
  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  app.useGlobalPipes(createValidationPipe());
  app.enableShutdownHooks();
}
