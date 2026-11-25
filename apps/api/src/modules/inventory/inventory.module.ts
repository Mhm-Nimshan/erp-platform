import { Module, OnModuleInit } from '@nestjs/common';
import { DocumentPolicyRegistry } from '../documents/document-policy.registry';
import { WorkflowRegistry } from '../workflows/workflow.registry';
import { AdjustmentsService } from './adjustments.service';
import { CatalogController } from './catalog.controller';
import { CatalogService } from './catalog.service';
import { InventoryReportsService } from './inventory-reports.service';
import { STOCK_ADJUSTMENT_ENTITY, UUID_RE } from './inventory.shared';
import { StockController } from './stock.controller';
import { StockLedgerService } from './stock-ledger.service';
import { TransfersService } from './transfers.service';
import { WarehousesController } from './warehouses.controller';
import { WarehousesService } from './warehouses.service';

@Module({
  controllers: [CatalogController, WarehousesController, StockController],
  providers: [
    CatalogService,
    WarehousesService,
    StockLedgerService,
    TransfersService,
    AdjustmentsService,
    InventoryReportsService,
  ],
  /** Exported contracts for Procurement (GRN), Sales (reservations & dispatch), and POS (barcodes & stock issues). */
  exports: [StockLedgerService, CatalogService, WarehousesService],
})
export class InventoryModule implements OnModuleInit {
  constructor(
    private readonly adjustments: AdjustmentsService,
    private readonly workflows: WorkflowRegistry,
    private readonly documents: DocumentPolicyRegistry,
  ) {}

  onModuleInit(): void {
    this.workflows.register(STOCK_ADJUSTMENT_ENTITY, {
      onApproved: this.adjustments.onWorkflowApproved,
      onRejected: this.adjustments.onWorkflowRejected,
      onCancelled: this.adjustments.onWorkflowCancelled,
    });

    this.documents.register(
      'product',
      { view: 'inventory.view', upload: 'inventory.products.manage', delete: 'inventory.products.manage' },
      async (tx, companyId, ownerId) =>
        UUID_RE.test(ownerId) &&
        !!(await tx.product.findFirst({ where: { id: ownerId, companyId, deletedAt: null }, select: { id: true } })),
    );
  }
}
