import { Injectable } from '@nestjs/common';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { PrismaService } from '../../database/prisma.service';
import { dec, money } from './crm.logic';
import { branchScope, ownerScope } from './crm.shared';

/** The CRM landing page numbers. Everything respects the caller's branch and own-record scope. */
@Injectable()
export class CrmDashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async summary(ctx: RequestContext) {
    const now = new Date();
    const bs = branchScope(ctx);
    const leadWhere = { companyId: ctx.companyId, AND: [bs, ownerScope(ctx, ['ownerId'])] };
    const oppWhere = { companyId: ctx.companyId, status: 'open', AND: [bs, ownerScope(ctx, ['ownerId'])] };
    const ticketWhere = { companyId: ctx.companyId, AND: [bs, ownerScope(ctx, ['assigneeId'])] };
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [leadGroups, opps, openTickets, overdueTickets, myOpenTasks, myOverdueTasks, customers] = await Promise.all([
        tx.crmLead.groupBy({ by: ['status'], where: leadWhere, _count: true }),
        tx.crmOpportunity.findMany({ where: oppWhere, select: { value: true, probability: true } }),
        tx.crmTicket.count({ where: { ...ticketWhere, status: { notIn: ['resolved', 'closed'] } } }),
        tx.crmTicket.count({ where: { ...ticketWhere, status: { notIn: ['resolved', 'closed'] }, slaDueAt: { lt: now } } }),
        tx.crmActivity.count({ where: { companyId: ctx.companyId, type: 'task', ownerId: ctx.userId, completedAt: null } }),
        tx.crmActivity.count({ where: { companyId: ctx.companyId, type: 'task', ownerId: ctx.userId, completedAt: null, dueAt: { lt: now } } }),
        tx.crmCustomer.count({ where: { companyId: ctx.companyId, status: 'active', ...bs } }),
      ]);
      const value = opps.reduce((s, o) => s.add(o.value), dec(0));
      const weighted = opps.reduce((s, o) => s.add(o.value.mul(o.probability).div(100)), dec(0));
      return {
        leadsByStatus: Object.fromEntries(leadGroups.map((g) => [g.status, g._count])),
        openOpportunities: { count: opps.length, value: money(value), weightedValue: money(weighted) },
        openTickets, overdueTickets, myOpenTasks, myOverdueTasks, activeCustomers: customers,
      };
    });
  }
}
