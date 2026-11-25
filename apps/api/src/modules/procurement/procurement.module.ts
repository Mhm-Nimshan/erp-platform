import { Module, OnModuleInit } from '@nestjs/common';
import { DocumentPolicyRegistry } from '../documents/document-policy.registry';
import { InventoryModule } from '../inventory/inventory.module';
import { WorkflowRegistry } from '../workflows/workflow.registry';
import { GrnInvoicesController } from './grn-invoices.controller';
import { GrnInvoicesService } from './grn-invoices.service';
import { PURCHASE_ORDER_ENTITY, REQUISITION_ENTITY, UUID_RE } from './procurement.shared';
import { PurchaseOrdersController } from './purchase-orders.controller';
import { PurchaseOrdersService } from './purchase-orders.service';
import { RequisitionsController } from './requisitions.controller';
import { RequisitionsService } from './requisitions.service';
import { SuppliersController } from './suppliers.controller';
import { SuppliersService } from './suppliers.service';

@Module({
  imports: [InventoryModule],
  controllers: [SuppliersController, RequisitionsController, PurchaseOrdersController, GrnInvoicesController],
  providers: [SuppliersService, RequisitionsService, PurchaseOrdersService, GrnInvoicesService],
  exports: [SuppliersService, PurchaseOrdersService],
})
export class ProcurementModule implements OnModuleInit {
  constructor(
    private readonly requisitions: RequisitionsService,
    private readonly orders: PurchaseOrdersService,
    private readonly workflows: WorkflowRegistry,
    private readonly documents: DocumentPolicyRegistry,
  ) {}

  onModuleInit(): void {
    this.workflows.register(REQUISITION_ENTITY, {
      onApproved: this.requisitions.onRequisitionWorkflowApproved,
      onRejected: this.requisitions.onRequisitionWorkflowRejected,
      onCancelled: this.requisitions.onRequisitionWorkflowCancelled,
    });

    this.workflows.register(PURCHASE_ORDER_ENTITY, {
      onApproved: this.orders.onPoWorkflowApproved,
      onRejected: this.orders.onPoWorkflowRejected,
      onCancelled: this.orders.onPoWorkflowCancelled,
    });

    this.documents.register(
      'supplier',
      {
        view: 'procurement.view',
        upload: 'procurement.suppliers.manage',
        delete: 'procurement.suppliers.manage',
      },
      async (tx, companyId, ownerId) =>
        UUID_RE.test(ownerId) &&
        !!(await tx.supplier.findFirst({ where: { id: ownerId, companyId, deletedAt: null }, select: { id: true } })),
    );
  }
}
