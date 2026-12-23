import { Module } from '@nestjs/common';
import { EstimatesModule } from '../estimates/estimates.module';
import { BuildingController } from './building.controller';
import { BuildingService } from './building.service';

@Module({ imports: [EstimatesModule], controllers: [BuildingController], providers: [BuildingService] })
export class BuildingModule {}
