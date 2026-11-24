import { Module, OnModuleInit } from '@nestjs/common';
import { OutboxRegistry } from '../outbox/outbox.service';
import { WorkflowRegistry } from '../workflows/workflow.registry';
import { LeaveConfigService } from './leave-config.service';
import { LeaveController } from './leave.controller';
import { LEAVE_ENTITY, LeaveService } from './leave.service';

@Module({
  controllers: [LeaveController],
  providers: [LeaveService, LeaveConfigService],
  exports: [LeaveService, LeaveConfigService], // LeaveConfigService: holiday calendar for attendance
})
export class LeaveModule implements OnModuleInit {
  constructor(
    private readonly leave: LeaveService,
    private readonly workflows: WorkflowRegistry,
    private readonly outbox: OutboxRegistry,
  ) {}

  onModuleInit(): void {
    // The workflow engine tells us how each leave approval ended; we update the request and balance in its transaction.
    this.workflows.register(LEAVE_ENTITY, {
      onApproved: this.leave.onWorkflowApproved,
      onRejected: this.leave.onWorkflowRejected,
      onCancelled: this.leave.onWorkflowCancelled,
    });
    // Integration: a newly created employee automatically receives their leave entitlements.
    this.outbox.on('employee.created', 'leave.entitlements', (tx, event) => this.leave.onEmployeeCreated(tx, event));
  }
}
