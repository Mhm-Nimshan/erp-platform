import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module';
import { BomService } from './bom.service';
import { ManufacturingController } from './manufacturing.controller';
import { ManufacturingTransfersService } from './manufacturing-transfers.service';
import { MaterialGroupsController } from './material-groups.controller';
import { MaterialGroupsService } from './material-groups.service';
import { MfgConfigController } from './mfg-config.controller';
import { MfgConfigService } from './mfg-config.service';
import { MfgIncentivesController } from './mfg-incentives.controller';
import { MfgIncentivesService } from './mfg-incentives.service';
import { MfgPlanningController } from './mfg-planning.controller';
import { MfgPlanningService } from './mfg-planning.service';
import { MfgQcController } from './mfg-qc.controller';
import { MfgQcService } from './mfg-qc.service';
import { MfgReportsController } from './mfg-reports.controller';
import { MfgReportsService } from './mfg-reports.service';
import { MfgShopfloorController } from './mfg-shopfloor.controller';
import { MfgShopfloorService } from './mfg-shopfloor.service';
import { WorkOrdersService } from './work-orders.service';

@Module({
  imports: [InventoryModule],
  controllers: [
    ManufacturingController,
    MaterialGroupsController,
    MfgConfigController,
    MfgPlanningController,
    MfgShopfloorController,
    MfgQcController,
    MfgIncentivesController,
    MfgReportsController,
  ],
  providers: [
    BomService,
    WorkOrdersService,
    ManufacturingTransfersService,
    MaterialGroupsService,
    MfgConfigService,
    MfgPlanningService,
    MfgShopfloorService,
    MfgQcService,
    MfgIncentivesService,
    MfgReportsService,
  ],
  exports: [
    BomService,
    WorkOrdersService,
    ManufacturingTransfersService,
    MaterialGroupsService,
    MfgConfigService,
    MfgPlanningService,
    MfgShopfloorService,
    MfgQcService,
    MfgIncentivesService,
    MfgReportsService,
  ],
})
export class ManufacturingModule {}
