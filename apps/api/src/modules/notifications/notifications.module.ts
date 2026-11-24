import { Global, Module } from '@nestjs/common';
import { EmailDispatcher } from './email-dispatcher.service';
import { emailTransportProvider } from './email.transport';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';

@Global()
@Module({
  controllers: [NotificationsController],
  providers: [NotificationsService, EmailDispatcher, emailTransportProvider],
  exports: [NotificationsService, EmailDispatcher],
})
export class NotificationsModule {}
