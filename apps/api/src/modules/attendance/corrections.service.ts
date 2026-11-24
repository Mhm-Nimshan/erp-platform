import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { buildOrderBy, pageArgs, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { OutboxService } from '../outbox/outbox.service';
import { notFound } from '../rbac/guards';
import { SequencesService } from '../sequences/sequences.service';
import { SettingsService } from '../settings/settings.service';
import { WorkflowOutcome } from '../workflows/workflow.registry';
import { WorkflowsService } from '../workflows/workflows.service';
import { AttendanceComputeService, LIVE, Tx } from './attendance-compute.service';
import { addDays, isRealDate, localDate, parseInstant, toDate, toIso, toSecond } from './attendance.calc';
import { CancelCorrectionDto, CreateCorrectionDto, ListCorrectionsDto } from './dto/attendance.dto';

export const CORRECTION_ENTITY = 'attendance_correction';
const PENDING_CONSTRAINT = 'attendance_corrections_one_pending';

const include = { employee: { select: { id: true, employeeNo: true, firstName: true, lastName: true, userId: true, branchId: true } } } satisfies Prisma.AttendanceCorrectionInclude;
type Row = Prisma.AttendanceCorrectionGetPayload<{ include: typeof include }>;

const invalid = (field: string, message: string) => new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Validation failed', details: [{ field, message }] });

export const correctionView = (c: Row) => ({
  id: c.id, correctionNo: c.correctionNo, status: c.status,
  employee: { id: c.employee.id, employeeNo: c.employee.employeeNo, fullName: `${c.employee.firstName} ${c.employee.lastName}` },
  date: toIso(c.date), proposedIn: c.proposedIn, proposedOut: c.proposedOut, reason: c.reason, workflowInstanceId: c.workflowInstanceId,
  decidedAt: c.decidedAt, version: c.version, createdAt: c.createdAt,
});

/**
 * Attendance corrections. A correction never edits a punch: approval stores the decision and recomputes the day with the
 * proposed first-in / last-out taking precedence, so the audit trail of what the devices recorded stays intact.
 */
@Injectable()
export class CorrectionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly compute: AttendanceComputeService,
    private readonly settings: SettingsService,
    private readonly sequences: SequencesService,
    private readonly workflows: WorkflowsService,
    private readonly outbox: OutboxService,
    private readonly notifications: NotificationsService,
  ) {}

  private visibleToAll(ctx: RequestContext): boolean {
    return ctx.permissions.has('attendance.view') || ctx.permissions.has('attendance.approve');
  }

  async create(ctx: RequestContext, meta: RequestMetadata, dto: CreateCorrectionDto) {
    if (!isRealDate(dto.date)) throw invalid('date', 'is not a real calendar date');
    const proposedIn = dto.proposedIn ? parseInstant(dto.proposedIn) : null;
    const proposedOut = dto.proposedOut ? parseInstant(dto.proposedOut) : null;
    if (dto.proposedIn && !proposedIn) throw invalid('proposedIn', 'must be ISO 8601 with an offset, e.g. 2026-03-02T08:30:00+05:30');
    if (dto.proposedOut && !proposedOut) throw invalid('proposedOut', 'must be ISO 8601 with an offset, e.g. 2026-03-02T17:30:00+05:30');
    if (!proposedIn && !proposedOut) throw invalid('proposedIn', 'propose a check-in time, a check-out time, or both');
    const pin = proposedIn ? toSecond(proposedIn) : null;
    const pout = proposedOut ? toSecond(proposedOut) : null;
    if (pin && pout && pout <= pin) throw new BusinessRuleException('INVALID_RANGE', 'The proposed check-out must be after the proposed check-in', 422);
    const reason = dto.reason.trim();
    if (reason.length < 3) throw invalid('reason', 'is required');

    try {
      return await this.prisma.withTenant(toTenant(ctx), async (tx) => {
        const own = await tx.employee.findFirst({ where: { userId: ctx.userId, companyId: ctx.companyId } });
        let employee = own;
        if (!dto.employeeId || dto.employeeId === own?.id) {
          if (!ctx.permissions.has('ess.access')) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Access denied' });
          if (!own) throw new BusinessRuleException('NO_EMPLOYEE_RECORD', 'No employee record is linked to your login', 404);
        } else {
          if (!ctx.permissions.has('attendance.manage')) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Access denied' });
          employee = await tx.employee.findFirst({ where: { id: dto.employeeId, companyId: ctx.companyId, ...(ctx.branchIds ? { branchId: { in: [...ctx.branchIds] } } : {}) } });
          if (!employee) throw notFound('Employee');
        }
        const e = employee!;
        if (!LIVE.includes(e.status)) throw new BusinessRuleException('EMPLOYEE_INACTIVE', 'This employee has left the company', 422);

        const { timeZone, today } = await this.compute.companyNow(tx, ctx.companyId);
        if (dto.date > today) throw new BusinessRuleException('FUTURE_DATE', 'A correction can only be requested for a day that has started', 422);
        const windowDays = await this.settings.getInTx<number>(tx, ctx.companyId, 'attendance.correctionWindowDays');
        if (dto.date < addDays(today, -windowDays) && !ctx.permissions.has('attendance.manage')) {
          throw new BusinessRuleException('OUTSIDE_WINDOW', `Corrections can only be requested for the last ${windowDays} days; ask HR`, 422);
        }
        if (dto.date < toIso(e.hireDate)) throw new BusinessRuleException('BEFORE_HIRE', 'That day is before the hire date', 422);
        if (e.terminationDate && dto.date > toIso(e.terminationDate)) throw new BusinessRuleException('AFTER_TERMINATION', 'That day is after the termination date', 422);
        for (const [field, at] of [['proposedIn', pin], ['proposedOut', pout]] as const) {
          if (at && localDate(at, timeZone) !== dto.date) throw new BusinessRuleException('PROPOSAL_OUTSIDE_DAY', `${field} must fall on ${dto.date} in the company time zone`, 422);
        }

        await this.compute.lockEmployee(tx, e.id);
        const open = await tx.attendanceCorrection.findFirst({ where: { employeeId: e.id, date: toDate(dto.date), status: 'pending' }, select: { correctionNo: true } });
        if (open) throw new BusinessRuleException('CORRECTION_PENDING', `Correction ${open.correctionNo} for that day is still awaiting approval`, 409);

        const { formatted } = await this.sequences.next(tx, ctx.companyId, 'attendance_correction');
        const created = await tx.attendanceCorrection.create({
          data: { companyId: ctx.companyId, correctionNo: formatted, employeeId: e.id, date: toDate(dto.date), proposedIn: pin, proposedOut: pout, reason, createdBy: ctx.userId },
        });
        await this.audit.recordInTx(tx, auditEntry(ctx, meta, {
          module: 'attendance', action: 'request_correction', entityType: 'attendance_correction', entityId: created.id,
          after: { correctionNo: formatted, employeeId: e.id, date: dto.date, proposedIn: pin?.toISOString() ?? null, proposedOut: pout?.toISOString() ?? null, reason, onBehalf: e.id !== own?.id },
        }));
        const instance = await this.workflows.submit(tx, { userId: ctx.userId, ip: meta.ip, correlationId: meta.correlationId }, {
          companyId: ctx.companyId, entityType: CORRECTION_ENTITY, entityId: created.id,
          entityLabel: `Attendance correction ${formatted} (${e.firstName} ${e.lastName}, ${dto.date})`,
          context: { date: dto.date, employeeId: e.id, proposedIn: pin?.toISOString() ?? null, proposedOut: pout?.toISOString() ?? null },
          subjectEmployeeId: e.id,
        });
        await tx.attendanceCorrection.update({ where: { id: created.id }, data: { workflowInstanceId: instance.id } });
        return correctionView(await tx.attendanceCorrection.findUniqueOrThrow({ where: { id: created.id }, include }));
      });
    } catch (e) {
      if (String((e as Error)?.message ?? e).includes(PENDING_CONSTRAINT)) throw new BusinessRuleException('CORRECTION_PENDING', 'A correction for that day is already awaiting approval', 409);
      throw e;
    }
  }

  // ------------------------------------------------------------------ workflow completion handlers (inside the approval transaction)

  private async load(tx: Tx, o: WorkflowOutcome): Promise<Row | null> {
    await tx.$queryRaw`SELECT id FROM attendance_corrections WHERE id = ${o.entityId}::uuid FOR UPDATE`;
    const c = await tx.attendanceCorrection.findFirst({ where: { id: o.entityId, companyId: o.companyId }, include });
    return c && c.status === 'pending' ? c : null; // already decided or cancelled: nothing to do
  }

  private async notify(tx: Tx, c: Row, outcome: 'approved' | 'rejected'): Promise<void> {
    if (!c.employee.userId) return;
    await this.notifications.notifyInTx(tx, {
      companyId: c.companyId, userId: c.employee.userId, type: 'attendance.correction_decided',
      vars: { outcome, date: toIso(c.date), correctionNo: c.correctionNo }, data: { correctionId: c.id },
    });
  }

  onWorkflowApproved = async (tx: Tx, o: WorkflowOutcome): Promise<void> => {
    const c = await this.load(tx, o);
    if (!c) return;
    await tx.attendanceCorrection.update({ where: { id: c.id }, data: { status: 'approved', decidedAt: new Date(), version: { increment: 1 } } });
    const date = toIso(c.date);
    await this.compute.recomputeDay(tx, c.companyId, c.employeeId, date); // reads the approved correction; the punches stay as recorded
    const record = await tx.attendanceRecord.findFirst({ where: { employeeId: c.employeeId, date: c.date } });
    await this.audit.recordInTx(tx, {
      companyId: c.companyId, userId: null, module: 'attendance', action: 'correction_approved', entityType: 'attendance_correction', entityId: c.id,
      after: { correctionNo: c.correctionNo, employeeId: c.employeeId, date, status: record?.status ?? null, workedMinutes: record?.workedMinutes ?? null },
    });
    await this.outbox.publishInTx(tx, {
      companyId: c.companyId, type: 'attendance.corrected',
      payload: {
        correctionId: c.id, correctionNo: c.correctionNo, employeeId: c.employeeId, date, status: record?.status ?? null, workedMinutes: record?.workedMinutes ?? 0,
        lateMinutes: record?.lateMinutes ?? 0, earlyLeaveMinutes: record?.earlyLeaveMinutes ?? 0, overtimeMinutes: record?.overtimeMinutes ?? 0,
      },
    });
    await this.notify(tx, c, 'approved');
  };

  onWorkflowRejected = async (tx: Tx, o: WorkflowOutcome): Promise<void> => {
    const c = await this.load(tx, o);
    if (!c) return;
    await tx.attendanceCorrection.update({ where: { id: c.id }, data: { status: 'rejected', decidedAt: new Date(), version: { increment: 1 } } });
    await this.audit.recordInTx(tx, { companyId: c.companyId, userId: null, module: 'attendance', action: 'correction_rejected', entityType: 'attendance_correction', entityId: c.id, after: { correctionNo: c.correctionNo, date: toIso(c.date) } });
    await this.notify(tx, c, 'rejected');
  };

  onWorkflowCancelled = async (tx: Tx, o: WorkflowOutcome): Promise<void> => {
    const c = await this.load(tx, o);
    if (!c) return;
    await tx.attendanceCorrection.update({ where: { id: c.id }, data: { status: 'cancelled', decidedAt: new Date(), version: { increment: 1 } } });
    await this.audit.recordInTx(tx, { companyId: c.companyId, userId: null, module: 'attendance', action: 'correction_cancelled', entityType: 'attendance_correction', entityId: c.id, after: { correctionNo: c.correctionNo, date: toIso(c.date) } });
  };

  // ------------------------------------------------------------------ cancel and read

  async cancel(ctx: RequestContext, meta: RequestMetadata, id: string, dto: CancelCorrectionDto) {
    const found = await this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const c = await this.loadVisible(tx, ctx, id);
      return { status: c.status, instanceId: c.workflowInstanceId, owner: c.createdBy === ctx.userId || c.employee.userId === ctx.userId };
    });
    if (!found.owner && !ctx.permissions.has('attendance.manage')) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Only the requester or HR can cancel this correction' });
    if (found.status !== 'pending' || !found.instanceId) throw new BusinessRuleException('INVALID_STATE', `A ${found.status} correction cannot be cancelled`, 409);
    await this.workflows.cancel(ctx, meta, found.instanceId, { comment: dto.comment }); // its handler marks the correction cancelled
    return this.get(ctx, id);
  }

  private async loadVisible(tx: Tx, ctx: RequestContext, id: string) {
    const c = await tx.attendanceCorrection.findFirst({ where: { id, companyId: ctx.companyId }, include });
    if (!c) throw notFound('Attendance correction');
    const mine = c.createdBy === ctx.userId || c.employee.userId === ctx.userId;
    const inScope = !ctx.branchIds || ctx.branchIds.includes(c.employee.branchId);
    if (!mine && !(this.visibleToAll(ctx) && inScope)) throw notFound('Attendance correction');
    return c;
  }

  async get(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => correctionView(await this.loadVisible(tx, ctx, id)));
  }

  async list(ctx: RequestContext, q: ListCorrectionsDto) {
    for (const [f, v] of [['from', q.from], ['to', q.to]] as const) if (v && !isRealDate(v)) throw invalid(f, 'is not a real calendar date');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const own = await tx.employee.findFirst({ where: { userId: ctx.userId, companyId: ctx.companyId }, select: { id: true } });
      const all = this.visibleToAll(ctx);
      if (!all && !(ctx.permissions.has('ess.access') && own)) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Access denied' });
      const visible: Prisma.AttendanceCorrectionWhereInput = all
        ? { companyId: ctx.companyId, ...(ctx.branchIds ? { employee: { branchId: { in: [...ctx.branchIds] } } } : {}) }
        : { companyId: ctx.companyId, OR: [{ employeeId: own!.id }, { createdBy: ctx.userId }] };
      const where: Prisma.AttendanceCorrectionWhereInput = {
        AND: [visible], ...(q.employeeId ? { employeeId: q.employeeId } : {}), ...(q.status ? { status: q.status } : {}),
        ...(q.from || q.to ? { date: { ...(q.from ? { gte: toDate(q.from) } : {}), ...(q.to ? { lte: toDate(q.to) } : {}) } } : {}),
      };
      const items = await tx.attendanceCorrection.findMany({ where, include, orderBy: buildOrderBy(q.sort, ['date', 'createdAt', 'correctionNo', 'status'], '-createdAt'), ...pageArgs(q) });
      return toPage(items.map(correctionView), await tx.attendanceCorrection.count({ where }), q);
    });
  }
}
