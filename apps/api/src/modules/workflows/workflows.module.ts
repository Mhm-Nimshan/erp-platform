import { Global, Module } from '@nestjs/common';
import { WorkflowApproverResolvers, WorkflowRegistry } from './workflow.registry';
import { WorkflowsController } from './workflows.controller';
import { WorkflowsService } from './workflows.service';

@Global()
@Module({
  controllers: [WorkflowsController],
  providers: [WorkflowsService, WorkflowRegistry, WorkflowApproverResolvers],
  exports: [WorkflowsService, WorkflowRegistry, WorkflowApproverResolvers],
})
export class WorkflowsModule {}
