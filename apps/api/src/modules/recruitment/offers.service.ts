import { Injectable } from '@nestjs/common';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { buildOrderBy, pageArgs, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { CreateEmployeeDto, EMPLOYMENT_TYPES } from '../employees/dto/employee.dto';
import { EmployeesService } from '../employees/employees.service';
import { OutboxService } from '../outbox/outbox.service';
import { notFound, versionMismatch } from '../rbac/guards';
import { WorkflowOutcome } from '../workflows/workflow.registry';
import { WorkflowsService } from '../workflows/workflows.service';
import {
  CreateOfferDto,
  DeclineOfferDto,
  HireFromOfferDto,
  ListOffersDto,
  OfferActionDto,
  UpdateOfferDto,
} from './dto/recruitment.dto';
import {
  formatIsoDate,
  LIVE_OFFER_STATUSES,
  OfferStatus,
  parseCalendarDate,
  todayInTimezone,
} from './recruitment.logic';
import { StagesService } from './stages.service';

type Tx = Prisma.TransactionClient;
export const OFFER_ENTITY = 'job_offer';

const offerInclude = {
  application: {
    include: {
      candidate: true,
      vacancy: true,
      stage: true,
    },
  },
} satisfies Prisma.JobOfferInclude;
type OfferRow = Prisma.JobOfferGetPayload<{ include: typeof offerInclude }>;

@Injectable()
export class OffersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly workflows: WorkflowsService,
    private readonly outbox: OutboxService,
    private readonly employees: EmployeesService,
    private readonly stages: StagesService,
  ) {}

  private branchScope(ctx: RequestContext): Prisma.JobOfferWhereInput {
    return {
      companyId: ctx.companyId,
      ...(ctx.branchIds ? { application: { vacancy: { branchId: { in: [...ctx.branchIds] } } } } : {}),
    };
  }

  private view(o: OfferRow) {
    return {
      id: o.id,
      applicationId: o.applicationId,
      candidate: {
        id: o.application.candidate.id,
        fullName: `${o.application.candidate.firstName} ${o.application.candidate.lastName}`,
      },
      vacancy: {
        id: o.application.vacancy.id,
        vacancyNo: o.application.vacancy.vacancyNo,
        title: o.application.vacancy.title,
        branchId: o.application.vacancy.branchId,
      },
      offeredSalary: o.offeredSalary.toFixed(2),
      currency: o.currency.trim(),
      startDate: formatIsoDate(o.startDate),
      expiryDate: formatIsoDate(o.expiryDate),
      notes: o.notes,
      status: o.status as OfferStatus,
      workflowInstanceId: o.workflowInstanceId,
      sentAt: o.sentAt,
      respondedAt: o.respondedAt,
      declineReason: o.declineReason,
      hiredEmployeeId: o.hiredEmployeeId,
      hiredAt: o.hiredAt,
      version: o.version,
      createdBy: o.createdBy,
      createdAt: o.createdAt,
      updatedAt: o.updatedAt,
    };
  }

  /** Audit snapshots never record the salary amount. */
  private auditSnapshot(o: OfferRow) {
    return {
      applicationId: o.applicationId,
      currency: o.currency.trim(),
      startDate: formatIsoDate(o.startDate),
      expiryDate: formatIsoDate(o.expiryDate),
      status: o.status,
      hiredEmployeeId: o.hiredEmployeeId,
    };
  }

  private async load(tx: Tx, ctx: RequestContext, id: string): Promise<OfferRow> {
    const o = await tx.jobOffer.findFirst({ where: { id, ...this.branchScope(ctx) }, include: offerInclude });
    if (!o) throw notFound('Job offer');
    return o;
  }

  private async companyToday(tx: Tx, companyId: string): Promise<string> {
    const c = await tx.company.findUniqueOrThrow({ where: { id: companyId }, select: { timezone: true } });
    return todayInTimezone(c.timezone);
  }

  private parsePositiveSalary(raw: string): Prisma.Decimal {
    const d = new Prisma.Decimal(raw);
    if (!d.isFinite() || d.lte(0)) {
      throw new BusinessRuleException('INVALID_SALARY', 'Offered salary must be greater than zero', 422);
    }
    return d;
  }

  // ------------------------------------------------------------------ queries

  async list(ctx: RequestContext, q: ListOffersDto) {
    const where: Prisma.JobOfferWhereInput = {
      AND: [
        this.branchScope(ctx),
        {
          ...(q.applicationId ? { applicationId: q.applicationId } : {}),
          ...(q.vacancyId ? { application: { vacancyId: q.vacancyId } } : {}),
          ...(q.status ? { status: q.status } : {}),
        },
      ],
    };
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const items = await tx.jobOffer.findMany({
        where,
        include: offerInclude,
        orderBy: buildOrderBy(q.sort, ['createdAt', 'startDate', 'expiryDate', 'status'], '-createdAt'),
        ...pageArgs(q),
      });
      const total = await tx.jobOffer.count({ where });
      return toPage(items.map((o) => this.view(o)), total, q);
    });
  }

  async get(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => this.view(await this.load(tx, ctx, id)));
  }

  // ------------------------------------------------------------------ create / update

  async create(ctx: RequestContext, meta: RequestMetadata, dto: CreateOfferDto) {
    const salary = this.parsePositiveSalary(dto.offeredSalary);
    const startDate = parseCalendarDate(dto.startDate, 'startDate');
    const expiryDate = parseCalendarDate(dto.expiryDate, 'expiryDate');
    if (expiryDate > startDate) {
      throw new BusinessRuleException('INVALID_OFFER_DATES', 'Offer expiryDate must be on or before startDate', 422);
    }

    try {
      return await this.prisma.withTenant(toTenant(ctx), async (tx) => {
        const app = await tx.recruitmentApplication.findFirst({
          where: {
            id: dto.applicationId,
            companyId: ctx.companyId,
            ...(ctx.branchIds ? { vacancy: { branchId: { in: [...ctx.branchIds] } } } : {}),
          },
          include: { vacancy: true, candidate: true },
        });
        if (!app) throw notFound('Application');
        if (app.status !== 'active') {
          throw new BusinessRuleException('APPLICATION_CLOSED', `Cannot create an offer for a ${app.status} application`, 409);
        }
        if (app.candidate.status !== 'active') {
          throw new BusinessRuleException('CANDIDATE_ANONYMISED', 'Cannot create an offer for an anonymised candidate', 409);
        }
        if (app.vacancy.status !== 'open') {
          throw new BusinessRuleException('VACANCY_NOT_OPEN', `Vacancy ${app.vacancy.vacancyNo} is not open`, 409);
        }
        if (app.vacancy.filledCount >= app.vacancy.headcount) {
          throw new BusinessRuleException('VACANCY_FILLED', `Vacancy ${app.vacancy.vacancyNo} has no remaining headcount`, 409);
        }

        const live = await tx.jobOffer.findFirst({
          where: { companyId: ctx.companyId, applicationId: app.id, status: { in: [...LIVE_OFFER_STATUSES] } },
          select: { id: true, status: true },
        });
        if (live) {
          throw new BusinessRuleException(
            'OFFER_ALREADY_EXISTS',
            `This application already has an active job offer (${live.status})`,
            409,
          );
        }

        const currency =
          dto.currency ?? (await tx.company.findUniqueOrThrow({ where: { id: ctx.companyId }, select: { baseCurrency: true } })).baseCurrency.trim();

        const created = await tx.jobOffer.create({
          data: {
            companyId: ctx.companyId,
            applicationId: app.id,
            offeredSalary: salary,
            currency,
            startDate,
            expiryDate,
            notes: dto.notes?.trim() || null,
            status: 'draft',
            createdBy: ctx.userId,
          },
          include: offerInclude,
        });

        await this.audit.recordInTx(
          tx,
          auditEntry(ctx, meta, {
            module: 'recruitment',
            action: 'offer_create',
            entityType: 'job_offer',
            entityId: created.id,
            after: this.auditSnapshot(created),
          }),
        );
        return this.view(created);
      });
    } catch (err) {
      if (String((err as Error)?.message ?? err).includes('job_offers_one_live_per_application')) {
        throw new BusinessRuleException('OFFER_ALREADY_EXISTS', 'This application already has an active job offer', 409);
      }
      throw err;
    }
  }

  async update(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateOfferDto) {
    const nextSalary = dto.offeredSalary !== undefined ? this.parsePositiveSalary(dto.offeredSalary) : undefined;
    const parsedStart = dto.startDate !== undefined ? parseCalendarDate(dto.startDate, 'startDate') : undefined;
    const parsedExpiry = dto.expiryDate !== undefined ? parseCalendarDate(dto.expiryDate, 'expiryDate') : undefined;

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await this.load(tx, ctx, id);
      if (before.status !== 'draft') {
        throw new BusinessRuleException('INVALID_STATE', `A ${before.status} offer cannot be edited`, 409);
      }
      const finalStart = parsedStart ?? before.startDate;
      const finalExpiry = parsedExpiry ?? before.expiryDate;
      if (finalExpiry > finalStart) {
        throw new BusinessRuleException('INVALID_OFFER_DATES', 'Offer expiryDate must be on or before startDate', 422);
      }

      const res = await tx.jobOffer.updateMany({
        where: { id, companyId: ctx.companyId, version: dto.version, status: 'draft' },
        data: {
          offeredSalary: nextSalary,
          currency: dto.currency,
          startDate: parsedStart,
          expiryDate: parsedExpiry,
          notes: dto.notes === undefined ? undefined : dto.notes?.trim() || null,
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();

      const after = await tx.jobOffer.findUniqueOrThrow({ where: { id }, include: offerInclude });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'recruitment',
          action: 'offer_update',
          entityType: 'job_offer',
          entityId: id,
          before: this.auditSnapshot(before),
          after: this.auditSnapshot(after),
        }),
      );
      return this.view(after);
    });
  }

  // ------------------------------------------------------------------ workflow & lifecycle

  async submit(ctx: RequestContext, meta: RequestMetadata, id: string, dto: OfferActionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await this.load(tx, ctx, id);
      if (before.status !== 'draft') {
        throw new BusinessRuleException('INVALID_STATE', `Only a draft offer can be submitted (currently "${before.status}")`, 409);
      }

      const hasWorkflow = await this.workflows.hasActiveDefinition(tx, ctx.companyId, OFFER_ENTITY);
      if (!hasWorkflow) {
        const res = await tx.jobOffer.updateMany({
          where: { id, companyId: ctx.companyId, version: dto.version, status: 'draft' },
          data: { status: 'approved', version: { increment: 1 } },
        });
        if (res.count === 0) throw versionMismatch();
        const after = await tx.jobOffer.findUniqueOrThrow({ where: { id }, include: offerInclude });
        await this.audit.recordInTx(
          tx,
          auditEntry(ctx, meta, {
            module: 'recruitment',
            action: 'offer_approve_auto',
            entityType: 'job_offer',
            entityId: id,
            before: { status: 'draft' },
            after: { status: 'approved' },
          }),
        );
        return this.view(after);
      }

      const res = await tx.jobOffer.updateMany({
        where: { id, companyId: ctx.companyId, version: dto.version, status: 'draft' },
        data: { status: 'pending_approval', version: { increment: 1 } },
      });
      if (res.count === 0) throw versionMismatch();

      const candName = `${before.application.candidate.firstName} ${before.application.candidate.lastName}`;
      const inst = await this.workflows.submit(
        tx,
        { userId: ctx.userId, ip: meta.ip, correlationId: meta.correlationId },
        {
          companyId: ctx.companyId,
          entityType: OFFER_ENTITY,
          entityId: id,
          entityLabel: `Job offer for ${candName} (${before.application.vacancy.vacancyNo})`,
          context: {
            offeredSalary: before.offeredSalary.toFixed(2),
            currency: before.currency.trim(),
            vacancyNo: before.application.vacancy.vacancyNo,
            departmentId: before.application.vacancy.departmentId,
            branchId: before.application.vacancy.branchId,
          },
          subjectEmployeeId: before.application.vacancy.hiringManagerId ?? undefined,
        },
      );
      await tx.jobOffer.update({ where: { id }, data: { workflowInstanceId: inst.id } });
      const after = await tx.jobOffer.findUniqueOrThrow({ where: { id }, include: offerInclude });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'recruitment',
          action: 'offer_submit',
          entityType: 'job_offer',
          entityId: id,
          before: { status: 'draft' },
          after: { status: after.status, workflowInstanceId: inst.id },
        }),
      );
      return this.view(after);
    });
  }

  onWorkflowApproved = async (tx: Tx, o: WorkflowOutcome): Promise<void> => {
    await tx.$queryRaw`SELECT id FROM job_offers WHERE id = ${o.entityId}::uuid FOR UPDATE`;
    const offer = await tx.jobOffer.findFirst({ where: { id: o.entityId, companyId: o.companyId } });
    if (!offer || offer.status !== 'pending_approval') return;
    await tx.jobOffer.update({
      where: { id: offer.id },
      data: { status: 'approved', version: { increment: 1 } },
    });
    await this.audit.recordInTx(tx, {
      companyId: o.companyId,
      userId: null,
      module: 'recruitment',
      action: 'offer_approved',
      entityType: 'job_offer',
      entityId: offer.id,
      before: { status: 'pending_approval' },
      after: { status: 'approved', workflowInstanceId: o.instanceId },
    });
  };

  onWorkflowRejected = async (tx: Tx, o: WorkflowOutcome): Promise<void> => {
    const res = await tx.jobOffer.updateMany({
      where: { id: o.entityId, companyId: o.companyId, status: 'pending_approval' },
      data: { status: 'draft', version: { increment: 1 } },
    });
    if (res.count > 0) {
      await this.audit.recordInTx(tx, {
        companyId: o.companyId,
        userId: null,
        module: 'recruitment',
        action: 'offer_rejected',
        entityType: 'job_offer',
        entityId: o.entityId,
        before: { status: 'pending_approval' },
        after: { status: 'draft', workflowInstanceId: o.instanceId },
      });
    }
  };

  onWorkflowCancelled = async (tx: Tx, o: WorkflowOutcome): Promise<void> => {
    const res = await tx.jobOffer.updateMany({
      where: { id: o.entityId, companyId: o.companyId, status: 'pending_approval' },
      data: { status: 'draft', version: { increment: 1 } },
    });
    if (res.count > 0) {
      await this.audit.recordInTx(tx, {
        companyId: o.companyId,
        userId: null,
        module: 'recruitment',
        action: 'offer_approval_cancelled',
        entityType: 'job_offer',
        entityId: o.entityId,
        before: { status: 'pending_approval' },
        after: { status: 'draft', workflowInstanceId: o.instanceId },
      });
    }
  };

  async send(ctx: RequestContext, meta: RequestMetadata, id: string, dto: OfferActionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await this.load(tx, ctx, id);
      if (before.status === 'draft') {
        const hasWorkflow = await this.workflows.hasActiveDefinition(tx, ctx.companyId, OFFER_ENTITY);
        if (hasWorkflow) {
          throw new BusinessRuleException(
            'OFFER_APPROVAL_REQUIRED',
            'This offer must be submitted and approved through the approval workflow before sending',
            409,
          );
        }
      } else if (before.status !== 'approved') {
        throw new BusinessRuleException('INVALID_STATE', `An offer with status "${before.status}" cannot be sent`, 409);
      }

      const today = await this.companyToday(tx, ctx.companyId);
      const expiryIso = formatIsoDate(before.expiryDate)!;
      if (expiryIso < today) {
        throw new BusinessRuleException('OFFER_EXPIRED', 'Cannot send an offer whose expiry date has already passed', 422);
      }

      const res = await tx.jobOffer.updateMany({
        where: { id, companyId: ctx.companyId, version: dto.version },
        data: { status: 'sent', sentAt: new Date(), version: { increment: 1 } },
      });
      if (res.count === 0) throw versionMismatch();

      const after = await tx.jobOffer.findUniqueOrThrow({ where: { id }, include: offerInclude });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'recruitment',
          action: 'offer_send',
          entityType: 'job_offer',
          entityId: id,
          before: { status: before.status },
          after: { status: 'sent' },
        }),
      );
      return this.view(after);
    });
  }

  async accept(ctx: RequestContext, meta: RequestMetadata, id: string, dto: OfferActionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await this.load(tx, ctx, id);
      if (before.status !== 'sent') {
        throw new BusinessRuleException('INVALID_STATE', `Only a sent offer can be accepted (currently "${before.status}")`, 409);
      }
      const today = await this.companyToday(tx, ctx.companyId);
      if (formatIsoDate(before.expiryDate)! < today) {
        throw new BusinessRuleException('OFFER_EXPIRED', 'This offer has expired and can no longer be accepted', 422);
      }

      const res = await tx.jobOffer.updateMany({
        where: { id, companyId: ctx.companyId, version: dto.version, status: 'sent' },
        data: { status: 'accepted', respondedAt: new Date(), version: { increment: 1 } },
      });
      if (res.count === 0) throw versionMismatch();

      const after = await tx.jobOffer.findUniqueOrThrow({ where: { id }, include: offerInclude });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'recruitment',
          action: 'offer_accept',
          entityType: 'job_offer',
          entityId: id,
          before: { status: 'sent' },
          after: { status: 'accepted' },
        }),
      );
      return this.view(after);
    });
  }

  async decline(ctx: RequestContext, meta: RequestMetadata, id: string, dto: DeclineOfferDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await this.load(tx, ctx, id);
      if (before.status !== 'sent') {
        throw new BusinessRuleException('INVALID_STATE', `Only a sent offer can be declined (currently "${before.status}")`, 409);
      }
      const reason = dto.reason.trim();
      const res = await tx.jobOffer.updateMany({
        where: { id, companyId: ctx.companyId, version: dto.version, status: 'sent' },
        data: { status: 'declined', respondedAt: new Date(), declineReason: reason, version: { increment: 1 } },
      });
      if (res.count === 0) throw versionMismatch();

      const after = await tx.jobOffer.findUniqueOrThrow({ where: { id }, include: offerInclude });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'recruitment',
          action: 'offer_decline',
          entityType: 'job_offer',
          entityId: id,
          before: { status: 'sent' },
          after: { status: 'declined', declineReason: reason },
        }),
      );
      return this.view(after);
    });
  }

  async expire(ctx: RequestContext, meta: RequestMetadata, id: string, dto: OfferActionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await this.load(tx, ctx, id);
      if (before.status !== 'sent') {
        throw new BusinessRuleException('INVALID_STATE', `Only a sent offer can be marked expired (currently "${before.status}")`, 409);
      }
      const res = await tx.jobOffer.updateMany({
        where: { id, companyId: ctx.companyId, version: dto.version, status: 'sent' },
        data: { status: 'expired', version: { increment: 1 } },
      });
      if (res.count === 0) throw versionMismatch();

      const after = await tx.jobOffer.findUniqueOrThrow({ where: { id }, include: offerInclude });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'recruitment',
          action: 'offer_expire',
          entityType: 'job_offer',
          entityId: id,
          before: { status: 'sent' },
          after: { status: 'expired' },
        }),
      );
      return this.view(after);
    });
  }

  async cancel(ctx: RequestContext, meta: RequestMetadata, id: string, dto: OfferActionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await this.load(tx, ctx, id);
      if (before.hiredEmployeeId !== null) {
        throw new BusinessRuleException('ALREADY_HIRED', 'Cannot cancel an offer after the candidate has been hired', 409);
      }
      if (!['draft', 'approved', 'sent', 'accepted'].includes(before.status)) {
        throw new BusinessRuleException('INVALID_STATE', `An offer with status "${before.status}" cannot be cancelled`, 409);
      }
      const res = await tx.jobOffer.updateMany({
        where: { id, companyId: ctx.companyId, version: dto.version, hiredEmployeeId: null },
        data: { status: 'cancelled', version: { increment: 1 } },
      });
      if (res.count === 0) throw versionMismatch();

      const after = await tx.jobOffer.findUniqueOrThrow({ where: { id }, include: offerInclude });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'recruitment',
          action: 'offer_cancel',
          entityType: 'job_offer',
          entityId: id,
          before: { status: before.status },
          after: { status: 'cancelled' },
        }),
      );
      return this.view(after);
    });
  }

  // ------------------------------------------------------------------ atomic hire

  /**
   * Atomically converts an accepted offer into a real employee record:
   * - Row-locks the vacancy (`FOR UPDATE`) to prevent over-hiring races against the last headcount slot.
   * - Creates the employee via `EmployeesService.createInTx` inside the same transaction.
   * - Marks offer & application hired, appends stage history, increments `filled_count` (auto-filling vacancy if full),
   *   records audit and publishes `recruitment.candidate_hired` to the outbox.
   */
  async hire(ctx: RequestContext, meta: RequestMetadata, id: string, dto: HireFromOfferDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const initial = await this.load(tx, ctx, id);
      const vacancyId = initial.application.vacancyId;

      // Consistent lock order: vacancy first, then job_offer (eliminates deadlocks across concurrent hires).
      await tx.$queryRaw`SELECT id FROM vacancies WHERE id = ${vacancyId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM job_offers WHERE id = ${id}::uuid FOR UPDATE`;

      const offer = await tx.jobOffer.findUniqueOrThrow({ where: { id }, include: offerInclude });
      if (offer.version !== dto.version) throw versionMismatch();
      if (offer.hiredEmployeeId !== null) {
        throw new BusinessRuleException('ALREADY_HIRED', 'This offer has already been converted into an employee', 409);
      }
      if (offer.status !== 'accepted') {
        throw new BusinessRuleException('OFFER_NOT_ACCEPTED', `Only an accepted offer can be hired (currently "${offer.status}")`, 409);
      }

      const app = offer.application;
      const candidate = app.candidate;
      const vacancy = app.vacancy;

      if (app.status !== 'active') {
        throw new BusinessRuleException('APPLICATION_CLOSED', `Application is already ${app.status}`, 409);
      }
      if (candidate.status !== 'active') {
        throw new BusinessRuleException('CANDIDATE_ANONYMISED', 'Cannot hire an anonymised candidate', 409);
      }
      if (vacancy.status !== 'open') {
        throw new BusinessRuleException('VACANCY_NOT_OPEN', `Vacancy ${vacancy.vacancyNo} is not open (status: ${vacancy.status})`, 409);
      }
      if (vacancy.filledCount >= vacancy.headcount) {
        throw new BusinessRuleException('VACANCY_FILLED', `Vacancy ${vacancy.vacancyNo} has already filled all ${vacancy.headcount} slot(s)`, 409);
      }

      const hiredStage = await this.stages.getSpecialStageInTx(tx, ctx.companyId, 'hired');
      const hireDate = dto.hireDate ?? formatIsoDate(offer.startDate)!;

      const empDto: CreateEmployeeDto = {
        firstName: candidate.firstName,
        lastName: candidate.lastName,
        dateOfBirth: dto.dateOfBirth,
        gender: dto.gender,
        maritalStatus: dto.maritalStatus,
        nationalId: dto.nationalId,
        personalEmail: dto.personalEmail ?? candidate.email ?? undefined,
        workEmail: dto.workEmail,
        phone: dto.phone ?? candidate.phone ?? undefined,
        departmentId: vacancy.departmentId,
        teamId: dto.teamId,
        designationId: vacancy.designationId,
        branchId: vacancy.branchId,
        managerId: dto.managerId ?? vacancy.hiringManagerId ?? undefined,
        employmentType: vacancy.employmentType as (typeof EMPLOYMENT_TYPES)[number],
        hireDate,
        confirmationDate: dto.confirmationDate,
        userId: dto.userId,
        addresses: dto.addresses,
        emergencyContacts: dto.emergencyContacts,
      };

      const employee = await this.employees.createInTx(tx, ctx, meta, empDto);
      const now = new Date();

      await tx.jobOffer.update({
        where: { id: offer.id },
        data: { hiredEmployeeId: employee.id, hiredAt: now, version: { increment: 1 } },
      });

      await tx.recruitmentApplication.update({
        where: { id: app.id },
        data: {
          stageId: hiredStage.id,
          status: 'hired',
          decidedAt: now,
          hiredEmployeeId: employee.id,
          version: { increment: 1 },
        },
      });

      await tx.applicationStageHistory.create({
        data: {
          companyId: ctx.companyId,
          applicationId: app.id,
          fromStageId: app.stageId,
          toStageId: hiredStage.id,
          fromCode: app.stage.code,
          toCode: hiredStage.code,
          changedBy: ctx.userId,
        },
      });

      const nextFilled = vacancy.filledCount + 1;
      const nowFilled = nextFilled === vacancy.headcount;
      const updatedVacancy = await tx.vacancy.update({
        where: { id: vacancy.id },
        data: {
          filledCount: nextFilled,
          ...(nowFilled ? { status: 'filled', closedAt: now } : {}),
          version: { increment: 1 },
        },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'recruitment',
          action: 'candidate_hire',
          entityType: 'job_offer',
          entityId: offer.id,
          after: {
            applicationId: app.id,
            candidateId: candidate.id,
            vacancyId: vacancy.id,
            vacancyNo: vacancy.vacancyNo,
            vacancyStatus: updatedVacancy.status,
            filledCount: updatedVacancy.filledCount,
            employeeId: employee.id,
            employeeNo: employee.employeeNo,
            hireDate,
          },
        }),
      );

      await this.outbox.publishInTx(tx, {
        companyId: ctx.companyId,
        type: 'recruitment.candidate_hired',
        payload: {
          offerId: offer.id,
          applicationId: app.id,
          candidateId: candidate.id,
          vacancyId: vacancy.id,
          vacancyNo: vacancy.vacancyNo,
          employeeId: employee.id,
          employeeNo: employee.employeeNo,
          hireDate,
        },
      });

      const refreshedOffer = await tx.jobOffer.findUniqueOrThrow({ where: { id: offer.id }, include: offerInclude });
      return {
        offer: this.view(refreshedOffer),
        vacancy: {
          id: updatedVacancy.id,
          vacancyNo: updatedVacancy.vacancyNo,
          status: updatedVacancy.status,
          headcount: updatedVacancy.headcount,
          filledCount: updatedVacancy.filledCount,
        },
        employee,
      };
    });
  }
}
