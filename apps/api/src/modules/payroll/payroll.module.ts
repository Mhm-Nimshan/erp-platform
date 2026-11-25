import { Module, OnModuleInit } from '@nestjs/common';
import { AttendanceModule } from '../attendance/attendance.module';
import { EmployeesModule } from '../employees/employees.module';
import { LeaveModule } from '../leave/leave.module';
import { WorkflowRegistry } from '../workflows/workflow.registry';
import { PayrollConfigService } from './payroll-config.service';
import { PayrollController } from './payroll.controller';
import { PAYROLL_RUN_ENTITY, PayrollRunService } from './payroll-run.service';

@Module({
  imports: [AttendanceModule, EmployeesModule, LeaveModule],
  controllers: [PayrollController],
  providers: [PayrollConfigService, PayrollRunService],
  exports: [PayrollRunService],
})
export class PayrollModule implements OnModuleInit {
  constructor(
    private readonly runs: PayrollRunService,
    private readonly workflows: WorkflowRegistry,
  ) {}

  onModuleInit(): void {
    this.workflows.register(PAYROLL_RUN_ENTITY, {
      onApproved: this.runs.onWorkflowApproved,
      onRejected: this.runs.onWorkflowRejected,
      onCancelled: this.runs.onWorkflowCancelled,
    });
  }
}
