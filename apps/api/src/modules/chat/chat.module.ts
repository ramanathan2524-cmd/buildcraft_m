import { Module } from '@nestjs/common';
import { MediaModule } from '../media/media.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { ChatAttachmentsController, ChatController, ChatPeopleController } from './chat.controller';
import { ChatAttachmentsService } from './chat-attachments.service';
import { ChatService } from './chat.service';

@Module({
  imports: [NotificationsModule, MediaModule, SubscriptionsModule],
  controllers: [ChatController, ChatPeopleController, ChatAttachmentsController],
  providers: [ChatService, ChatAttachmentsService],
})
export class ChatModule {}
