import { BadRequestException, Injectable } from '@nestjs/common';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { notFound, versionMismatch } from '../rbac/guards';
import { toDate, toIso } from './leave.calendar';
import { CreateHolidayDto, CreateLeaveTypeDto, UpdateLeaveTypeDto } from './dto/leave.dto';

type LeaveTypeRow = Prisma.LeaveTypeGetPayload<object>;

export const typeView = (t: LeaveTypeRow) => ({
  id: t.id, code: t.code, name: t.name, isPaid: t.isPaid, annualDays: t.annualDays.toFixed(2), accrualMethod: t.accrualMethod,
  carryForwardMax: t.carryForwardMax.toFixed(2), allowHalfDay: t.allowHalfDay, maxConsecutiveDays: t.maxConsecutiveDays,
  requiresApproval: t.requiresApproval, isActive: t.isActive, version: t.version,
});

/** Leave types and the holiday calendar. */
@Injectable()
export class LeaveConfigService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async listTypes(ctx: RequestContext, includeInactive: boolean) {
    const rows = await this.prisma.withTenant(toTenant(ctx), (tx) =>
      tx.leaveType.findMany({ where: includeInactive ? {} : { isActive: true }, orderBy: { name: 'asc' } }),
    );
    return rows.map(typeView);
  }

  async createType(ctx: RequestContext, meta: RequestMetadata, dto: CreateLeaveTypeDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const t = await tx.leaveType.create({
        data: {
          companyId: ctx.companyId, code: dto.code, name: dto.name, isPaid: dto.isPaid ?? true, annualDays: dto.annualDays ?? 0,
          accrualMethod: dto.accrualMethod ?? 'upfront', carryForwardMax: dto.carryForwardMax ?? 0, allowHalfDay: dto.allowHalfDay ?? true,
          maxConsecutiveDays: dto.maxConsecutiveDays, requiresApproval: dto.requiresApproval ?? true,
        },
      });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'leave', action: 'create_type', entityType: 'leave_type', entityId: t.id, after: typeView(t) }));
      return typeView(t);
    });
  }

  async updateType(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateLeaveTypeDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await tx.leaveType.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!before) throw notFound('Leave type');
      const { version, ...fields } = dto;
      const res = await tx.leaveType.updateMany({ where: { id, version }, data: { ...fields, version: { increment: 1 } } });
      if (res.count === 0) throw versionMismatch();
      const after = await tx.leaveType.findUniqueOrThrow({ where: { id } });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'leave', action: 'update_type', entityType: 'leave_type', entityId: id, before: typeView(before), after: typeView(after) }));
      return typeView(after);
    });
  }

  // ---------------------------------------------------------------- holidays

  private holidayView(h: { id: string; date: Date; name: string; kind: string }) {
    return { id: h.id, date: toIso(h.date), name: h.name, kind: h.kind };
  }

  async listHolidays(ctx: RequestContext, year?: number) {
    const rows = await this.prisma.withTenant(toTenant(ctx), (tx) =>
      tx.holiday.findMany({
        where: year ? { date: { gte: toDate(`${year}-01-01`), lte: toDate(`${year}-12-31`) } } : {},
        orderBy: { date: 'asc' },
      }),
    );
    return rows.map((h) => this.holidayView(h));
  }

  async createHoliday(ctx: RequestContext, meta: RequestMetadata, dto: CreateHolidayDto) {
    const date = toDate(dto.date);
    if (Number.isNaN(date.getTime()) || toIso(date) !== dto.date) {
      throw new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Validation failed', details: [{ field: 'date', message: 'is not a real calendar date' }] });
    }
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const h = await tx.holiday.create({ data: { companyId: ctx.companyId, date, name: dto.name, kind: dto.kind ?? 'public' } });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'leave', action: 'create_holiday', entityType: 'holiday', entityId: h.id, after: this.holidayView(h) }));
      return this.holidayView(h);
    });
  }

  /**
   * Removing a holiday changes how FUTURE requests are counted; leave already approved keeps the days it was charged.
   * That is deliberate: a past decision never silently changes someone's balance.
   */
  async deleteHoliday(ctx: RequestContext, meta: RequestMetadata, id: string): Promise<void> {
    await this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const h = await tx.holiday.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!h) throw notFound('Holiday');
      await tx.holiday.delete({ where: { id } });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'leave', action: 'delete_holiday', entityType: 'holiday', entityId: id, before: this.holidayView(h) }));
    });
  }

  /** Used by the request service: set of ISO dates that are holidays within a range. */
  async holidaySet(tx: Prisma.TransactionClient, from: Date, to: Date): Promise<Set<string>> {
    const rows = await tx.holiday.findMany({ where: { date: { gte: from, lte: to } }, select: { date: true } });
    return new Set(rows.map((r) => toIso(r.date)));
  }

  assertValidRange(start: string, end: string): { start: Date; end: Date } {
    const s = toDate(start);
    const e = toDate(end);
    for (const [field, d, raw] of [['startDate', s, start], ['endDate', e, end]] as const) {
      if (Number.isNaN(d.getTime()) || toIso(d) !== raw) {
        throw new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Validation failed', details: [{ field, message: 'is not a real calendar date' }] });
      }
    }
    if (e < s) throw new BusinessRuleException('INVALID_RANGE', 'The end date cannot be before the start date', 422);
    return { start: s, end: e };
  }
}
