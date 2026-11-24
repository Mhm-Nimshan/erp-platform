import { Global, Module } from '@nestjs/common';
import { OutboxDispatcher } from './outbox.dispatcher';
import { OutboxRegistry, OutboxService } from './outbox.service';

@Global()
@Module({
  providers: [OutboxService, OutboxRegistry, OutboxDispatcher],
  exports: [OutboxService, OutboxRegistry, OutboxDispatcher],
})
export class OutboxModule {}
