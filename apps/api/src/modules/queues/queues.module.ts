import { Module } from '@nestjs/common';
import { CrmModule } from '../crm/crm.module';
import { LeaveModule } from '../leave/leave.module';
import { SchedulerService } from './scheduler.service';

@Module({ imports: [LeaveModule, CrmModule], providers: [SchedulerService] })
export class QueuesModule {}
