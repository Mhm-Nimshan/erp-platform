import { Module, OnModuleInit } from '@nestjs/common';
import { DocumentPolicyRegistry } from '../documents/document-policy.registry';
import { WorkflowRegistry } from '../workflows/workflow.registry';
import { PROJECT_EXPENSE_ENTITY, ProjectCostsService } from './project-costs.service';
import { ProjectsController, TimesheetsController } from './projects.controller';
import { ProjectsService } from './projects.service';
import { TasksService } from './tasks.service';
import { TIMESHEET_ENTITY, TimesheetsService } from './timesheets.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Module({
  controllers: [ProjectsController, TimesheetsController],
  providers: [ProjectsService, TasksService, ProjectCostsService, TimesheetsService],
  exports: [ProjectsService, TimesheetsService],
})
export class ProjectsModule implements OnModuleInit {
  constructor(
    private readonly timesheets: TimesheetsService,
    private readonly costs: ProjectCostsService,
    private readonly workflows: WorkflowRegistry,
    private readonly documents: DocumentPolicyRegistry,
  ) {}

  onModuleInit(): void {
    this.workflows.register(TIMESHEET_ENTITY, {
      onApproved: this.timesheets.onWorkflowApproved,
      onRejected: this.timesheets.onWorkflowRejected,
      onCancelled: this.timesheets.onWorkflowCancelled,
    });

    this.workflows.register(PROJECT_EXPENSE_ENTITY, {
      onApproved: this.costs.onExpenseWorkflowApproved,
      onRejected: this.costs.onExpenseWorkflowRejected,
      onCancelled: this.costs.onExpenseWorkflowCancelled,
    });

    this.documents.register(
      'project',
      { view: 'projects.view', upload: 'projects.manage', delete: 'projects.manage' },
      async (tx, companyId, ownerId) =>
        UUID.test(ownerId) && !!(await tx.project.findFirst({ where: { id: ownerId, companyId }, select: { id: true } })),
    );

    this.documents.register(
      'project_expense',
      { view: 'projects.view', upload: 'projects.manage', delete: 'projects.manage' },
      async (tx, companyId, ownerId) =>
        UUID.test(ownerId) &&
        !!(await tx.projectExpense.findFirst({ where: { id: ownerId, companyId }, select: { id: true } })),
    );
  }
}
