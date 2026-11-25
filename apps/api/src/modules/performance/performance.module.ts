import { Module, OnModuleInit } from '@nestjs/common';
import { DocumentPolicyRegistry } from '../documents/document-policy.registry';
import { EmployeesModule } from '../employees/employees.module';
import { PerfAppraisalsService } from './appraisals.service';
import { PerfCatalogService } from './catalog.service';
import { PerfCyclesService } from './cycles.service';
import { PerfFeedbackService } from './feedback.service';
import { PerfGoalsService } from './goals.service';
import { PerformanceController, TrainingController } from './performance.controller';
import { TrainingService } from './training.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Module({
  imports: [EmployeesModule],
  controllers: [PerformanceController, TrainingController],
  providers: [
    PerfCatalogService,
    PerfCyclesService,
    PerfGoalsService,
    PerfAppraisalsService,
    PerfFeedbackService,
    TrainingService,
  ],
  exports: [PerfAppraisalsService, PerfCyclesService, TrainingService],
})
export class PerformanceModule implements OnModuleInit {
  constructor(private readonly documents: DocumentPolicyRegistry) {}

  onModuleInit(): void {
    this.documents.register(
      'training_record',
      { view: 'training.view', upload: 'training.manage', delete: 'training.manage' },
      async (tx, companyId, ownerId) =>
        UUID.test(ownerId) && !!(await tx.trainingRecord.findFirst({ where: { id: ownerId, companyId }, select: { id: true } })),
    );
  }
}
