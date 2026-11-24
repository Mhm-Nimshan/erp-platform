import { Module, OnModuleInit } from '@nestjs/common';
import { DocumentPolicyRegistry } from '../documents/document-policy.registry';
import { ActivitiesService } from './activities.service';
import { CampaignsService } from './campaigns.service';
import { CrmConfigController, CrmDashboardController } from './crm-config.controller';
import { CrmConfigService } from './crm-config.service';
import { CrmDashboardService } from './crm-dashboard.service';
import { CustomersController, LeadsController } from './leads.controller';
import { CustomersService } from './customers.service';
import { LeadsService } from './leads.service';
import { OpportunitiesService } from './opportunities.service';
import { ActivitiesController, CrmTimelineController, OpportunitiesController } from './pipeline.controller';
import { CampaignsController, SupportController } from './support.controller';
import { SupportService } from './support.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Module({
  controllers: [
    CrmConfigController, CrmDashboardController, LeadsController, CustomersController, OpportunitiesController, ActivitiesController, CrmTimelineController,
    CampaignsController, SupportController,
  ],
  providers: [
    CrmConfigService, CrmDashboardService, CustomersService, LeadsService, OpportunitiesService, ActivitiesService, CampaignsService, SupportService,
  ],
  /** CustomersService is the stable contract for Sales and POS; ActivitiesService exposes the reminder job to the scheduler. */
  exports: [CustomersService, ActivitiesService],
})
export class CrmModule implements OnModuleInit {
  constructor(private readonly documents: DocumentPolicyRegistry) {}

  onModuleInit(): void {
    // Customer files (contracts, tax certificates, ...) follow CRM permissions and must belong to a real customer of the company.
    this.documents.register(
      'customer',
      { view: 'crm.customers.view', upload: 'crm.customers.update', delete: 'crm.customers.update' },
      async (tx, companyId, ownerId) => UUID.test(ownerId) && !!(await tx.crmCustomer.findFirst({ where: { id: ownerId, companyId }, select: { id: true } })),
    );
  }
}
