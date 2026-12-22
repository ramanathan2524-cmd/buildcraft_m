import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { MediaController } from './media.controller';
import { MediaService } from './media.service';
import { STORAGE_PORT } from './storage/storage.port';
import { SupabaseStorageAdapter } from './storage/supabase-storage.adapter';

@Module({
  imports: [AuthModule, SubscriptionsModule],
  controllers: [MediaController],
  providers: [MediaService, { provide: STORAGE_PORT, useClass: SupabaseStorageAdapter }],
  exports: [STORAGE_PORT],
})
export class MediaModule {}
