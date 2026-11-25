import { Module, OnModuleInit } from '@nestjs/common';
import { DocumentPolicyRegistry } from '../documents/document-policy.registry';
import { EmployeesModule } from '../employees/employees.module';
import { WorkflowRegistry } from '../workflows/workflow.registry';
import { ApplicationsService } from './applications.service';
import { CandidatesService } from './candidates.service';
import { InterviewsService } from './interviews.service';
import { OFFER_ENTITY, OffersService } from './offers.service';
import { RecruitmentController } from './recruitment.controller';
import { UUID_RE } from './recruitment.logic';
import { StagesService } from './stages.service';
import { VACANCY_ENTITY, VacanciesService } from './vacancies.service';

@Module({
  imports: [EmployeesModule],
  controllers: [RecruitmentController],
  providers: [StagesService, VacanciesService, CandidatesService, ApplicationsService, InterviewsService, OffersService],
  exports: [VacanciesService, CandidatesService, ApplicationsService, OffersService],
})
export class RecruitmentModule implements OnModuleInit {
  constructor(
    private readonly vacancies: VacanciesService,
    private readonly offers: OffersService,
    private readonly workflows: WorkflowRegistry,
    private readonly documents: DocumentPolicyRegistry,
  ) {}

  onModuleInit(): void {
    this.workflows.register(VACANCY_ENTITY, {
      onApproved: this.vacancies.onWorkflowApproved,
      onRejected: this.vacancies.onWorkflowRejected,
      onCancelled: this.vacancies.onWorkflowCancelled,
    });

    this.workflows.register(OFFER_ENTITY, {
      onApproved: this.offers.onWorkflowApproved,
      onRejected: this.offers.onWorkflowRejected,
      onCancelled: this.offers.onWorkflowCancelled,
    });

    this.documents.register(
      'candidate',
      { view: 'recruitment.view', upload: 'recruitment.manage', delete: 'recruitment.manage' },
      async (tx, companyId, ownerId) =>
        UUID_RE.test(ownerId) && !!(await tx.candidate.findFirst({ where: { id: ownerId, companyId }, select: { id: true } })),
    );
  }
}
