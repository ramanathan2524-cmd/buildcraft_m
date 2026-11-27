import { Module } from '@nestjs/common';
import { ProcurementController } from './procurement.controller';
import { ProcurementService } from './procurement.service';
import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';

@Module({
  controllers: [ProcurementController, InventoryController],
  providers: [ProcurementService, InventoryService],
})
export class ProcurementModule {}
