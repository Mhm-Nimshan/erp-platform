import { Module, OnModuleInit } from '@nestjs/common';
import { LeaveModule } from '../leave/leave.module';
import { OutboxRegistry } from '../outbox/outbox.service';
import { WorkflowRegistry } from '../workflows/workflow.registry';
import { AttendanceComputeService } from './attendance-compute.service';
import { AttendanceController } from './attendance.controller';
import { AttendanceService } from './attendance.service';
import { CORRECTION_ENTITY, CorrectionsService } from './corrections.service';
import { ShiftsService } from './shifts.service';

@Module({
  imports: [LeaveModule], // holiday calendar (LeaveConfigService)
  controllers: [AttendanceController],
  providers: [AttendanceComputeService, AttendanceService, ShiftsService, CorrectionsService],
  exports: [AttendanceService],
})
export class AttendanceModule implements OnModuleInit {
  constructor(
    private readonly attendance: AttendanceService,
    private readonly corrections: CorrectionsService,
    private readonly workflows: WorkflowRegistry,
    private readonly outbox: OutboxRegistry,
  ) {}

  onModuleInit(): void {
    // Corrections are approved by the workflow engine (approver type "manager"); we apply the outcome in its transaction.
    this.workflows.register(CORRECTION_ENTITY, {
      onApproved: this.corrections.onWorkflowApproved,
      onRejected: this.corrections.onWorkflowRejected,
      onCancelled: this.corrections.onWorkflowCancelled,
    });
    // Integration with leave: approved leave marks the covered working days on_leave; cancelling undoes it.
    this.outbox.on('leave.approved', 'attendance.leave_approved', (tx, event) => this.attendance.onLeaveApproved(tx, event));
    this.outbox.on('leave.cancelled', 'attendance.leave_cancelled', (tx, event) => this.attendance.onLeaveCancelled(tx, event));
  }
}
