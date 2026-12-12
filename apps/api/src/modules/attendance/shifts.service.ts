import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { buildOrderBy, pageArgs, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { notFound, versionMismatch } from '../rbac/guards';
import { AttendanceComputeService, LIVE, Tx } from './attendance-compute.service';
import { workingDaysOf } from './attendance-compute.service';
import { addDays, isRealDate, shiftLengthMinutes, toDate, toIso } from './attendance.calc';
import { CreateAssignmentDto, CreateShiftDto, ListAssignmentsDto, UpdateAssignmentDto, UpdateShiftDto } from './dto/attendance.dto';

type ShiftRow = Prisma.ShiftGetPayload<object>;
const OVERLAP_CONSTRAINT = 'shift_assignments_no_overlap';
const REFRESH_WINDOW_DAYS = 93;

export const shiftView = (s: ShiftRow) => ({
  id: s.id, name: s.name, startTime: s.startTime, endTime: s.endTime, breakMinutes: s.breakMinutes, lateGraceMinutes: s.lateGraceMinutes,
  earlyGraceMinutes: s.earlyGraceMinutes, overtimeAfterMinutes: s.overtimeAfterMinutes, minOvertimeMinutes: s.minOvertimeMinutes,
  halfDayBelowMinutes: s.halfDayBelowMinutes, workingDays: workingDaysOf(s.workingDays).sort((a, b) => a - b), isActive: s.isActive, version: s.version,
});

const assignmentInclude = {
  shift: { select: { id: true, name: true, startTime: true, endTime: true } },
  employee: { select: { id: true, employeeNo: true, firstName: true, lastName: true } },
} satisfies Prisma.ShiftAssignmentInclude;
type AssignmentRow = Prisma.ShiftAssignmentGetPayload<{ include: typeof assignmentInclude }>;

export const assignmentView = (a: AssignmentRow) => ({
  id: a.id, employee: { id: a.employee.id, employeeNo: a.employee.employeeNo, fullName: `${a.employee.firstName} ${a.employee.lastName}` },
  shift: a.shift, validFrom: toIso(a.validFrom), validTo: a.validTo ? toIso(a.validTo) : null, version: a.version,
});

const invalid = (field: string, message: string) => new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Validation failed', details: [{ field, message }] });

/** Shift definitions and who works which shift when. */
@Injectable()
export class ShiftsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly compute: AttendanceComputeService,
  ) {}

  // ------------------------------------------------------------------ shifts

  private validateShift(s: Pick<ShiftRow, 'startTime' | 'endTime' | 'breakMinutes' | 'halfDayBelowMinutes'>): void {
    if (s.endTime <= s.startTime) throw invalid('endTime', 'must be later than startTime (a shift ends on the day it starts)');
    if (s.breakMinutes >= shiftLengthMinutes(s)) throw invalid('breakMinutes', 'must be shorter than the shift');
  }

  async listShifts(ctx: RequestContext, includeInactive: boolean) {
    const rows = await this.prisma.withTenant(toTenant(ctx), (tx) =>
      tx.shift.findMany({ where: { companyId: ctx.companyId, ...(includeInactive ? {} : { isActive: true }) }, orderBy: { name: 'asc' } }),
    );
    return rows.map(shiftView);
  }

  async getShift(ctx: RequestContext, id: string) {
    const s = await this.prisma.withTenant(toTenant(ctx), (tx) => tx.shift.findFirst({ where: { id, companyId: ctx.companyId } }));
    if (!s) throw notFound('Shift');
    return shiftView(s);
  }

  async createShift(ctx: RequestContext, meta: RequestMetadata, dto: CreateShiftDto) {
    const data = { breakMinutes: 0, lateGraceMinutes: 0, earlyGraceMinutes: 0, minOvertimeMinutes: 0, ...dto, name: dto.name.trim() };
    this.validateShift({ startTime: data.startTime, endTime: data.endTime, breakMinutes: data.breakMinutes, halfDayBelowMinutes: dto.halfDayBelowMinutes ?? null });
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const s = await tx.shift.create({ data: { companyId: ctx.companyId, ...data, workingDays: [...data.workingDays].sort((a, b) => a - b) } });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'attendance', action: 'create_shift', entityType: 'shift', entityId: s.id, after: shiftView(s) }));
      return shiftView(s);
    });
  }

  /** Changing a shift affects how days are computed from now on; existing records change only when recomputed. */
  async updateShift(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateShiftDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await tx.shift.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!before) throw notFound('Shift');
      const { version, ...fields } = dto;
      const merged = { ...before, ...Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) } as ShiftRow;
      this.validateShift(merged);
      const res = await tx.shift.updateMany({
        where: { id, version },
        data: { ...fields, ...(fields.name ? { name: fields.name.trim() } : {}), ...(fields.workingDays ? { workingDays: [...fields.workingDays].sort((a, b) => a - b) } : {}), version: { increment: 1 } },
      });
      if (res.count === 0) throw versionMismatch();
      const after = await tx.shift.findUniqueOrThrow({ where: { id } });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'attendance', action: 'update_shift', entityType: 'shift', entityId: id, before: shiftView(before), after: shiftView(after) }));
      return shiftView(after);
    });
  }

  // ------------------------------------------------------------------ assignments

  private checkPeriod(validFrom: string, validTo: string | null | undefined): void {
    if (!isRealDate(validFrom)) throw invalid('validFrom', 'is not a real calendar date');
    if (validTo && !isRealDate(validTo)) throw invalid('validTo', 'is not a real calendar date');
    if (validTo && validTo < validFrom) throw new BusinessRuleException('INVALID_RANGE', 'validTo cannot be before validFrom', 422);
  }

  /** Re-derives the records an assignment change touches, within a bounded recent window. */
  private async refresh(tx: Tx, companyId: string, employeeId: string, ranges: { from: string; to: string | null }[]): Promise<void> {
    const { today } = await this.compute.companyNow(tx, companyId);
    const floor = addDays(today, -(REFRESH_WINDOW_DAYS - 1));
    const from = ranges.map((r) => r.from).sort()[0]!;
    const to = ranges.some((r) => r.to === null) ? today : ranges.map((r) => r.to!).sort().reverse()[0]!;
    const start = from > floor ? from : floor;
    const end = to < today ? to : today;
    if (start <= end) await this.compute.recomputeRange(tx, companyId, employeeId, start, end);
  }

  private async assertOverlapFree(tx: Tx, employeeId: string, from: string, to: string | null, exceptId?: string): Promise<void> {
    const clash = await tx.shiftAssignment.findFirst({
      where: {
        employeeId, ...(exceptId ? { id: { not: exceptId } } : {}), validFrom: { lte: to ? toDate(to) : toDate('9999-12-31') },
        OR: [{ validTo: null }, { validTo: { gte: toDate(from) } }],
      },
      select: { validFrom: true, validTo: true },
    });
    if (clash) {
      throw new BusinessRuleException('ASSIGNMENT_OVERLAP', `The employee already has a shift assignment from ${toIso(clash.validFrom)}${clash.validTo ? ` to ${toIso(clash.validTo)}` : ' onwards'}`, 409);
    }
  }

  private mapOverlap(e: unknown): never {
    if (String((e as Error)?.message ?? e).includes(OVERLAP_CONSTRAINT)) throw new BusinessRuleException('ASSIGNMENT_OVERLAP', 'The employee already has a shift assignment in that period', 409);
    throw e;
  }

  async listAssignments(ctx: RequestContext, q: ListAssignmentsDto) {
    if (q.activeOn && !isRealDate(q.activeOn)) throw invalid('activeOn', 'is not a real calendar date');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const where: Prisma.ShiftAssignmentWhereInput = {
        companyId: ctx.companyId,
        ...(ctx.branchIds ? { employee: { branchId: { in: [...ctx.branchIds] } } } : {}),
        ...(q.employeeId ? { employeeId: q.employeeId } : {}), ...(q.shiftId ? { shiftId: q.shiftId } : {}),
        ...(q.activeOn ? { validFrom: { lte: toDate(q.activeOn) }, OR: [{ validTo: null }, { validTo: { gte: toDate(q.activeOn) } }] } : {}),
      };
      const items = await tx.shiftAssignment.findMany({ where, include: assignmentInclude, orderBy: buildOrderBy(q.sort, ['validFrom', 'validTo', 'createdAt'], '-validFrom'), ...pageArgs(q) });
      return toPage(items.map(assignmentView), await tx.shiftAssignment.count({ where }), q);
    });
  }

  async createAssignment(ctx: RequestContext, meta: RequestMetadata, dto: CreateAssignmentDto) {
    this.checkPeriod(dto.validFrom, dto.validTo);
    try {
      return await this.prisma.withTenant(toTenant(ctx), async (tx) => {
        const e = await tx.employee.findFirst({ where: { id: dto.employeeId, companyId: ctx.companyId, ...(ctx.branchIds ? { branchId: { in: [...ctx.branchIds] } } : {}) } });
        if (!e) throw notFound('Employee');
        if (!LIVE.includes(e.status)) throw new BusinessRuleException('EMPLOYEE_INACTIVE', 'This employee has left the company', 422);
        const shift = await tx.shift.findFirst({ where: { id: dto.shiftId, companyId: ctx.companyId } });
        if (!shift) throw new BusinessRuleException('SHIFT_NOT_FOUND', 'Shift not found', 422);
        if (!shift.isActive) throw new BusinessRuleException('SHIFT_INACTIVE', 'That shift is no longer in use', 422);
        await this.compute.lockEmployee(tx, e.id); // serialise assignment changes per employee (the exclusion constraint is the backstop)
        await this.assertOverlapFree(tx, e.id, dto.validFrom, dto.validTo ?? null);
        const a = await tx.shiftAssignment.create({
          data: { companyId: ctx.companyId, employeeId: e.id, shiftId: shift.id, validFrom: toDate(dto.validFrom), validTo: dto.validTo ? toDate(dto.validTo) : null, createdBy: ctx.userId },
          include: assignmentInclude,
        });
        await this.refresh(tx, ctx.companyId, e.id, [{ from: dto.validFrom, to: dto.validTo ?? null }]);
        await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'attendance', action: 'assign_shift', entityType: 'shift_assignment', entityId: a.id, after: assignmentView(a) }));
        return assignmentView(a);
      });
    } catch (e) {
      return this.mapOverlap(e);
    }
  }

  async updateAssignment(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateAssignmentDto) {
    try {
      return await this.prisma.withTenant(toTenant(ctx), async (tx) => {
        const before = await tx.shiftAssignment.findFirst({
          where: { id, companyId: ctx.companyId, ...(ctx.branchIds ? { employee: { branchId: { in: [...ctx.branchIds] } } } : {}) }, include: assignmentInclude,
        });
        if (!before) throw notFound('Shift assignment');
        const validFrom = dto.validFrom ?? toIso(before.validFrom);
        const validTo = dto.validTo === undefined ? (before.validTo ? toIso(before.validTo) : null) : dto.validTo;
        this.checkPeriod(validFrom, validTo);
        if (dto.shiftId && dto.shiftId !== before.shiftId) {
          const shift = await tx.shift.findFirst({ where: { id: dto.shiftId, companyId: ctx.companyId } });
          if (!shift) throw new BusinessRuleException('SHIFT_NOT_FOUND', 'Shift not found', 422);
          if (!shift.isActive) throw new BusinessRuleException('SHIFT_INACTIVE', 'That shift is no longer in use', 422);
        }
        await this.compute.lockEmployee(tx, before.employeeId);
        await this.assertOverlapFree(tx, before.employeeId, validFrom, validTo, id);
        const res = await tx.shiftAssignment.updateMany({
          where: { id, version: dto.version },
          data: { ...(dto.shiftId ? { shiftId: dto.shiftId } : {}), validFrom: toDate(validFrom), validTo: validTo ? toDate(validTo) : null, version: { increment: 1 } },
        });
        if (res.count === 0) throw versionMismatch();
        const after = await tx.shiftAssignment.findUniqueOrThrow({ where: { id }, include: assignmentInclude });
        await this.refresh(tx, ctx.companyId, before.employeeId, [{ from: toIso(before.validFrom), to: before.validTo ? toIso(before.validTo) : null }, { from: validFrom, to: validTo }]);
        await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'attendance', action: 'update_assignment', entityType: 'shift_assignment', entityId: id, before: assignmentView(before), after: assignmentView(after) }));
        return assignmentView(after);
      });
    } catch (e) {
      return this.mapOverlap(e);
    }
  }

  async deleteAssignment(ctx: RequestContext, meta: RequestMetadata, id: string): Promise<void> {
    await this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const a = await tx.shiftAssignment.findFirst({
        where: { id, companyId: ctx.companyId, ...(ctx.branchIds ? { employee: { branchId: { in: [...ctx.branchIds] } } } : {}) }, include: assignmentInclude,
      });
      if (!a) throw new NotFoundException('Shift assignment not found');
      await this.compute.lockEmployee(tx, a.employeeId);
      await tx.shiftAssignment.delete({ where: { id } });
      await this.refresh(tx, ctx.companyId, a.employeeId, [{ from: toIso(a.validFrom), to: a.validTo ? toIso(a.validTo) : null }]);
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'attendance', action: 'remove_assignment', entityType: 'shift_assignment', entityId: id, before: assignmentView(a) }));
    });
  }
}
