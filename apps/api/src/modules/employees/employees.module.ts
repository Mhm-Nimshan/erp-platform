import { Module, OnModuleInit } from '@nestjs/common';
import { DocumentPolicyRegistry } from '../documents/document-policy.registry';
import { RbacModule } from '../rbac/rbac.module';
import { WorkflowApproverResolvers } from '../workflows/workflow.registry';
import { EmployeesController, MyEmployeeController } from './employees.controller';
import { EmployeesService } from './employees.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Module({
  imports: [RbacModule],
  controllers: [EmployeesController, MyEmployeeController],
  providers: [EmployeesService],
  exports: [EmployeesService],
})
export class EmployeesModule implements OnModuleInit {
  constructor(
    private readonly documents: DocumentPolicyRegistry,
    private readonly resolvers: WorkflowApproverResolvers,
  ) {}

  /** Employee files (contracts, certificates ...) are governed by HR permissions and must belong to a real employee. */
  onModuleInit(): void {
    this.documents.register(
      'employee',
      { view: 'employees.view', upload: 'employees.update', delete: 'employees.update' },
      async (tx, companyId, ownerId) => UUID.test(ownerId) && !!(await tx.employee.findFirst({ where: { id: ownerId, companyId }, select: { id: true } })),
    );

    // "manager" approver: the line manager of the employee a request is about (or of the requester when it is their own).
    this.resolvers.register('manager', async (tx, ctx) => {
      const subjectId = (ctx.context as { _subjectEmployeeId?: string } | null)?._subjectEmployeeId;
      const subject = await tx.employee.findFirst({
        where: subjectId ? { id: subjectId, companyId: ctx.companyId } : { userId: ctx.requesterId, companyId: ctx.companyId },
        select: { managerId: true },
      });
      if (!subject?.managerId) return [];
      const manager = await tx.employee.findFirst({ where: { id: subject.managerId, status: { in: ['active', 'suspended'] } }, select: { userId: true } });
      return manager?.userId ? [manager.userId] : [];
    });
  }
}
