import { Module } from '@nestjs/common';
import { VendorScoresController } from './vendor-scores.controller';
import { VendorScoresService } from './vendor-scores.service';

@Module({ controllers: [VendorScoresController], providers: [VendorScoresService] })
export class VendorScoresModule {}
