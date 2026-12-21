import { Injectable } from '@nestjs/common';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { localIsoDate, toUtcDate } from '../reporting/reporting.logic';

const EMPLOYMENT_TYPES = ['permanent', 'contract', 'probation', 'intern', 'part_time'] as const;

export interface DashboardSummary {
  /** Company-local date the figures refer to (YYYY-MM-DD). */
  today: string;
  approvalsPending: number;
  unreadNotifications: number;
  /** null when the caller cannot apply for leave or has no employee record. */
  myPendingLeave: number | null;
  /** Present only with `employees.view`. */
  employees: { active: number; byType: Record<string, number> } | null;
  /** Present only with `leave.view`. */
  leave: { pending: number; onLeaveToday: number } | null;
  upcomingHolidays: { id: string; date: string; name: string }[];
}

/**
 * Everything the home dashboard shows, in ONE request. It replaces ~14 separate calls (each paying for authentication,
 * a transaction and a full list query just to read `meta.total`) with indexed COUNT / GROUP BY queries that run in
 * parallel on pooled connections. Visibility mirrors the underlying endpoints: sections the caller lacks permission for
 * are null, and branch-restricted users only count employees and leave in their branches.
 */
@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  summary(ctx: RequestContext): Promise<DashboardSummary> {
    const { userId, companyId } = ctx;
    const canHr = ctx.permissions.has('employees.view');
    const canLeaveView = ctx.permissions.has('leave.view');
    const canLeaveApply = ctx.permissions.has('leave.apply');
    const branchIn = ctx.branchIds ? { in: [...ctx.branchIds] } : undefined;

    return this.prisma.withTenantRead(toTenant(ctx), async (db) => {
      const todayP = db.company
        .findUnique({ where: { id: companyId }, select: { timezone: true } })
        .then((c) => localIsoDate(new Date(), c?.timezone ?? 'Asia/Colombo'));

      const approvalsP = db.workflowTask.count({
        where: { userId, companyId, status: 'pending', instance: { status: 'pending' } },
      });
      const unreadP = db.notification.count({ where: { userId, companyId, inApp: true, readAt: null } });

      const myPendingP: Promise<number | null> = canLeaveApply
        ? db.employee
            .findFirst({ where: { userId, companyId }, select: { id: true } })
            .then((own) => (own ? db.leaveRequest.count({ where: { companyId, employeeId: own.id, status: 'pending' } }) : null))
        : Promise.resolve(null);

      const byTypeP = canHr
        ? db.employee.groupBy({
            by: ['employmentType'],
            where: { companyId, status: 'active', ...(branchIn ? { branchId: branchIn } : {}) },
            _count: { _all: true },
          })
        : Promise.resolve(null);

      const leaveScope: Prisma.LeaveRequestWhereInput = { companyId, ...(branchIn ? { employee: { branchId: branchIn } } : {}) };
      const pendingLeaveP = canLeaveView ? db.leaveRequest.count({ where: { ...leaveScope, status: 'pending' } }) : Promise.resolve(null);
      const onLeaveP = canLeaveView
        ? todayP.then((today) => {
            const d = toUtcDate(today);
            return db.leaveRequest.count({ where: { ...leaveScope, status: 'approved', startDate: { lte: d }, endDate: { gte: d } } });
          })
        : Promise.resolve(null);

      const holidaysP = todayP.then((today) =>
        db.holiday.findMany({
          where: { date: { gte: toUtcDate(today), lte: toUtcDate(`${today.slice(0, 4)}-12-31`) } },
          orderBy: { date: 'asc' },
          take: 3,
          select: { id: true, date: true, name: true },
        }),
      );

      const [today, approvalsPending, unreadNotifications, myPendingLeave, byType, pendingLeave, onLeaveToday, holidays] = await Promise.all([
        todayP, approvalsP, unreadP, myPendingP, byTypeP, pendingLeaveP, onLeaveP, holidaysP,
      ]);

      let employees: DashboardSummary['employees'] = null;
      if (byType) {
        const counts: Record<string, number> = Object.fromEntries(EMPLOYMENT_TYPES.map((t) => [t, 0]));
        let active = 0;
        for (const g of byType) {
          counts[g.employmentType] = (counts[g.employmentType] ?? 0) + g._count._all;
          active += g._count._all;
        }
        employees = { active, byType: counts };
      }

      return {
        today,
        approvalsPending,
        unreadNotifications,
        myPendingLeave,
        employees,
        leave: pendingLeave !== null && onLeaveToday !== null ? { pending: pendingLeave, onLeaveToday } : null,
        upcomingHolidays: holidays.map((h) => ({ id: h.id, date: h.date.toISOString().slice(0, 10), name: h.name })),
      };
    });
  }
}
