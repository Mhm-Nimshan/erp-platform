import { Module } from '@nestjs/common';
import { LeaveModule } from '../leave/leave.module';
import { SchedulerService } from './scheduler.service';

@Module({ imports: [LeaveModule], providers: [SchedulerService] })
export class QueuesModule {}
