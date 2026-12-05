import { Module } from '@nestjs/common';
import { AssetsController } from './assets.controller';
import { AssetsService } from './assets.service';
import { PublicAssetController } from './public-asset.controller';

@Module({
  controllers: [AssetsController, PublicAssetController],
  providers: [AssetsService],
})
export class AssetsModule {}
