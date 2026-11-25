import { Module, OnModuleInit } from '@nestjs/common';
import { CrmModule } from '../crm/crm.module';
import { InventoryModule } from '../inventory/inventory.module';
import { WorkflowRegistry } from '../workflows/workflow.registry';
import { PosController } from './pos.controller';
import { PosService } from './pos.service';
import { SALES_QUOTATION_ENTITY } from './sales-pos.shared';
import { SalesController } from './sales.controller';
import { SalesService } from './sales.service';

@Module({
  imports: [CrmModule, InventoryModule],
  controllers: [SalesController, PosController],
  providers: [SalesService, PosService],
  exports: [SalesService, PosService],
})
export class SalesPosModule implements OnModuleInit {
  constructor(
    private readonly sales: SalesService,
    private readonly workflows: WorkflowRegistry,
  ) {}

  onModuleInit(): void {
    this.workflows.register(SALES_QUOTATION_ENTITY, {
      onApproved: this.sales.onQuotationWorkflowApproved,
      onRejected: this.sales.onQuotationWorkflowRejected,
      onCancelled: this.sales.onQuotationWorkflowCancelled,
    });
  }
}
