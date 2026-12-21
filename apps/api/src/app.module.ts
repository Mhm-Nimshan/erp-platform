import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import { PermissionsGuard } from './common/auth/permissions.guard';
import { CommonModule } from './common/common.module';
import { CryptoModule } from './common/crypto/crypto.service';
import { validateEnv } from './config/env';
import { AuditModule } from './modules/audit/audit.module';
import { AuthGuard } from './modules/auth/auth.guard';
import { AuthModule } from './modules/auth/auth.module';
import { BranchesModule } from './modules/branches/branches.module';
import { CompaniesModule } from './modules/companies/companies.module';
import { CrmModule } from './modules/crm/crm.module';
import { DocumentsModule } from './modules/documents/documents.module';
import { EmployeesModule } from './modules/employees/employees.module';
import { LeaveModule } from './modules/leave/leave.module';
// --- attendance ---
import { AttendanceModule } from './modules/attendance/attendance.module';
// --- recruitment ---
import { RecruitmentModule } from './modules/recruitment/recruitment.module';
// --- performance ---
import { PerformanceModule } from './modules/performance/performance.module';
// --- projects ---
import { ProjectsModule } from './modules/projects/projects.module';
// --- finance ---
import { FinanceModule } from './modules/finance/finance.module';
// --- inventory ---
import { InventoryModule } from './modules/inventory/inventory.module';
// --- reporting ---
import { ReportingModule } from './modules/reporting/reporting.module';
// --- dashboard ---
import { DashboardModule } from './modules/dashboard/dashboard.module';
// --- payroll ---
import { PayrollModule } from './modules/payroll/payroll.module';
// --- procurement ---
import { ProcurementModule } from './modules/procurement/procurement.module';
// --- sales & pos ---
import { SalesPosModule } from './modules/sales-pos/sales-pos.module';
// --- manufacturing ---
import { ManufacturingModule } from './modules/manufacturing/manufacturing.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { OrganizationModule } from './modules/organization/organization.module';
import { OutboxModule } from './modules/outbox/outbox.module';
import { QueuesModule } from './modules/queues/queues.module';
import { RolesModule } from './modules/roles/roles.module';
import { SequencesModule } from './modules/sequences/sequences.module';
import { SettingsModule } from './modules/settings/settings.module';
import { WorkflowsModule } from './modules/workflows/workflows.module';
import { UsersModule } from './modules/users/users.module';
import { DatabaseModule } from './database/database.module';
import { HealthController } from './health/health.controller';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    LoggerModule.forRoot({
      pinoHttp: {
        level: process.env.LOG_LEVEL ?? 'info',
        redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
        genReqId: (req, res) => {
          const id = (req.headers['x-correlation-id'] as string) || crypto.randomUUID();
          res.setHeader('x-correlation-id', id);
          return id;
        },
      },
    }),
    // Rate limiting is disabled under NODE_ENV=test so suites can log in repeatedly (limits are not covered by tests yet).
    ThrottlerModule.forRoot({ throttlers: [{ ttl: 60_000, limit: 300 }], skipIf: () => process.env.NODE_ENV === 'test' }),
    DatabaseModule,
    CommonModule,
    CryptoModule,
    AuditModule,
    AuthModule,
    NotificationsModule,
    SettingsModule,
    SequencesModule,
    OutboxModule,
    DocumentsModule,
    WorkflowsModule,
    QueuesModule,
    OrganizationModule,
    EmployeesModule,
    LeaveModule,
    // --- attendance ---
    AttendanceModule,
    // --- crm ---
    CrmModule,
    // --- recruitment ---
    RecruitmentModule,
    // --- performance ---
    PerformanceModule,
    // --- projects ---
    ProjectsModule,
    // --- finance ---
    FinanceModule,
    // --- inventory ---
    InventoryModule,
    // --- reporting ---
    ReportingModule,
    // --- dashboard ---
    DashboardModule,
    // --- payroll ---
    PayrollModule,
    // --- procurement ---
    ProcurementModule,
    // --- sales & pos ---
    SalesPosModule,
    // --- manufacturing ---
    ManufacturingModule,
    BranchesModule,
    CompaniesModule,
    RolesModule,
    UsersModule,
  ],
  controllers: [HealthController],
  // Guard order matters: throttle -> authenticate (builds req.ctx) -> authorize.
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useExisting: AuthGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
  ],
})
export class AppModule {}
