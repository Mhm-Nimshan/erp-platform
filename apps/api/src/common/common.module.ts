import { Module } from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { AllExceptionsFilter } from './errors/all-exceptions.filter';
import { ResponseInterceptor } from './http/response.interceptor';
import { PermissionsGuard } from './auth/permissions.guard';

@Module({
  providers: [
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_INTERCEPTOR, useClass: ResponseInterceptor },
    PermissionsGuard,
  ],
  exports: [PermissionsGuard],
})
export class CommonModule {}
