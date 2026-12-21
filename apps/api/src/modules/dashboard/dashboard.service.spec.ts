import type { RequestContext } from '../../common/auth/request-context';
import type { PrismaService } from '../../database/prisma.service';
import { DashboardService } from './dashboard.service';

function makeDb() {
  return {
    company: { findUnique: jest.fn().mockResolvedValue({ timezone: 'Asia/Colombo' }) },
    workflowTask: { count: jest.fn().mockResolvedValue(4) },
    notification: { count: jest.fn().mockResolvedValue(7) },
    employee: {
      findFirst: jest.fn().mockResolvedValue({ id: 'emp-1' }),
      groupBy: jest.fn().mockResolvedValue([
        { employmentType: 'permanent', _count: { _all: 12 } },
        { employmentType: 'contract', _count: { _all: 3 } },
      ]),
    },
    leaveRequest: {
      count: jest.fn(({ where }: { where: Record<string, unknown> }) => {
        if (where.employeeId === 'emp-1') return Promise.resolve(1);
        if (where.status === 'pending') return Promise.resolve(5);
        if (where.status === 'approved') return Promise.resolve(2);
        return Promise.resolve(0);
      }),
    },
    holiday: {
      findMany: jest.fn().mockResolvedValue([
        { id: 'h1', date: new Date('2026-12-25T00:00:00.000Z'), name: 'Christmas Day' },
      ]),
    },
  };
}

function makeService(db: ReturnType<typeof makeDb>) {
  const prisma = {
    withTenantRead: jest.fn((_ctx, fn) => fn(db)),
  } as unknown as PrismaService;
  return { service: new DashboardService(prisma), prisma };
}

describe('DashboardService', () => {
  it('returns all sections in one read when caller has HR and leave permissions', async () => {
    const db = makeDb();
    const { service } = makeService(db);
    const ctx: RequestContext = {
      userId: 'u-1',
      sessionId: 's-1',
      companyId: '00000000-0000-0000-0000-000000000001',
      branchIds: null,
      permissions: new Set(['employees.view', 'leave.view', 'leave.apply']),
    };

    const res = await service.summary(ctx);

    expect(res.approvalsPending).toBe(4);
    expect(res.unreadNotifications).toBe(7);
    expect(res.myPendingLeave).toBe(1);
    expect(res.employees).toEqual({
      active: 15,
      byType: { permanent: 12, contract: 3, probation: 0, intern: 0, part_time: 0 },
    });
    expect(res.leave).toEqual({ pending: 5, onLeaveToday: 2 });
    expect(res.upcomingHolidays).toEqual([{ id: 'h1', date: '2026-12-25', name: 'Christmas Day' }]);
  });

  it('omits HR and leave sections when caller lacks those permissions', async () => {
    const db = makeDb();
    const { service } = makeService(db);
    const ctx: RequestContext = {
      userId: 'u-2',
      sessionId: 's-2',
      companyId: '00000000-0000-0000-0000-000000000001',
      branchIds: ['b-1'],
      permissions: new Set(),
    };

    const res = await service.summary(ctx);

    expect(res.approvalsPending).toBe(4);
    expect(res.unreadNotifications).toBe(7);
    expect(res.myPendingLeave).toBeNull();
    expect(res.employees).toBeNull();
    expect(res.leave).toBeNull();
    expect(db.employee.groupBy).not.toHaveBeenCalled();
    expect(db.leaveRequest.count).not.toHaveBeenCalled();
  });
});
