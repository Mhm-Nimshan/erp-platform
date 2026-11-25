import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module';
import { BomService } from './bom.service';
import { ManufacturingController } from './manufacturing.controller';
import { ManufacturingTransfersService } from './manufacturing-transfers.service';
import { WorkOrdersService } from './work-orders.service';

@Module({
  imports: [InventoryModule],
  controllers: [ManufacturingController],
  providers: [BomService, WorkOrdersService, ManufacturingTransfersService],
  exports: [BomService, WorkOrdersService, ManufacturingTransfersService],
})
export class ManufacturingModule {}
