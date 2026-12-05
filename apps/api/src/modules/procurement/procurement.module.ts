import { Module } from '@nestjs/common';
import { ProcurementController } from './procurement.controller';
import { ProcurementService } from './procurement.service';
import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';
import { PublicPoController, PublicVendorController } from './public-po.controller';

@Module({
  controllers: [ProcurementController, InventoryController, PublicPoController, PublicVendorController],
  providers: [ProcurementService, InventoryService],
})
export class ProcurementModule {}
