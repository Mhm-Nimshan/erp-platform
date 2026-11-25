import { Injectable } from '@nestjs/common';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { buildOrderBy, pageArgs, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { notFound } from '../rbac/guards';
import { WorkflowOutcome } from '../workflows/workflow.registry';
import {
  CreateCostRateDto,
  CreateProjectExpenseDto,
  ListCostEntriesDto,
  ListCostRatesDto,
  ListProjectExpensesDto,
  UpsertBudgetLineDto,
  VoidProjectExpenseDto,
} from './dto/timesheets.dto';
import {
  BUDGET_CATEGORIES,
  calculateBudgetVariance,
  calculateProjectProgress,
} from './projects.logic';
import {
  assertLiveEmployee,
  D,
  employeeSummary,
  hoursStr,
  invalid,
  isoDate,
  isPrismaUniqueError,
  loadManagedProject,
  money,
  parseDate,
  rateStr,
  Tx,
} from './projects.shared';

export const PROJECT_EXPENSE_ENTITY = 'project_expense';

@Injectable()
export class ProjectCostsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // -------------------------------------------------------------- budget lines

  async listBudgetLines(ctx: RequestContext, projectId: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await loadManagedProject(tx, ctx, projectId);
      const rows = await tx.projectBudgetLine.findMany({
        where: { projectId, companyId: ctx.companyId },
        orderBy: { category: 'asc' },
      });
      const total = rows.reduce((acc, r) => acc.plus(r.amount), D(0));
      return {
        projectId,
        totalBudget: money(total),
        lines: rows.map((r) => ({ id: r.id, category: r.category, amount: money(r.amount), updatedAt: r.updatedAt })),
      };
    });
  }

  async upsertBudgetLine(ctx: RequestContext, meta: RequestMetadata, projectId: string, dto: UpsertBudgetLineDto) {
    const amount = D(dto.amount);
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await loadManagedProject(tx, ctx, projectId);
      const existing = await tx.projectBudgetLine.findFirst({
        where: { projectId, category: dto.category, companyId: ctx.companyId },
      });

      const saved = existing
        ? await tx.projectBudgetLine.update({ where: { id: existing.id }, data: { amount } })
        : await tx.projectBudgetLine.create({
            data: { companyId: ctx.companyId, projectId, category: dto.category, amount },
          });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'projects',
          action: existing ? 'budget_update' : 'budget_create',
          entityType: 'project_budget_line',
          entityId: saved.id,
          before: existing ? { category: existing.category, amount: money(existing.amount) } : undefined,
          after: { projectId, category: saved.category, amount: money(saved.amount) },
        }),
      );

      return { id: saved.id, projectId, category: saved.category, amount: money(saved.amount), updatedAt: saved.updatedAt };
    });
  }

  async deleteBudgetLine(ctx: RequestContext, meta: RequestMetadata, projectId: string, category: string) {
    if (!(BUDGET_CATEGORIES as readonly string[]).includes(category)) {
      throw invalid('category', `must be one of: ${BUDGET_CATEGORIES.join(', ')}`);
    }
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await loadManagedProject(tx, ctx, projectId);
      const existing = await tx.projectBudgetLine.findFirst({
        where: { projectId, category, companyId: ctx.companyId },
      });
      if (!existing) throw notFound('Budget line');

      await tx.projectBudgetLine.delete({ where: { id: existing.id } });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'projects',
          action: 'budget_delete',
          entityType: 'project_budget_line',
          entityId: existing.id,
          before: { projectId, category, amount: money(existing.amount) },
        }),
      );
    });
  }

  // ---------------------------------------------------------------- cost rates

  async listCostRates(ctx: RequestContext, q: ListCostRatesDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const where: Prisma.ProjectCostRateWhereInput = {
        companyId: ctx.companyId,
        ...(q.employeeId ? { employeeId: q.employeeId } : {}),
        ...(ctx.branchIds ? { employee: { branchId: { in: [...ctx.branchIds] } } } : {}),
      };
      const orderBy = buildOrderBy(q.sort, ['effectiveFrom', 'createdAt', 'hourlyRate'], '-effectiveFrom');
      const [rows, total] = await Promise.all([
        tx.projectCostRate.findMany({
          where,
          include: { employee: { select: { id: true, employeeNo: true, firstName: true, lastName: true } } },
          orderBy,
          ...pageArgs(q),
        }),
        tx.projectCostRate.count({ where }),
      ]);
      return toPage(
        rows.map((r) => ({
          id: r.id,
          employee: employeeSummary(r.employee),
          hourlyRate: rateStr(r.hourlyRate),
          effectiveFrom: isoDate(r.effectiveFrom),
          createdAt: r.createdAt,
        })),
        total,
        q,
      );
    });
  }

  async createCostRate(ctx: RequestContext, meta: RequestMetadata, dto: CreateCostRateDto) {
    const effectiveFrom = parseDate(dto.effectiveFrom, 'effectiveFrom');
    const hourlyRate = D(dto.hourlyRate);

    try {
      return await this.prisma.withTenant(toTenant(ctx), async (tx) => {
        const emp = await assertLiveEmployee(tx, ctx, dto.employeeId, { enforceBranch: true });
        const created = await tx.projectCostRate.create({
          data: {
            companyId: ctx.companyId,
            employeeId: emp.id,
            hourlyRate,
            effectiveFrom,
            createdBy: ctx.userId,
          },
        });
        // Cost rates are sensitive compensation-adjacent data; audit the metadata without exposing raw rate.
        await this.audit.recordInTx(
          tx,
          auditEntry(ctx, meta, {
            module: 'projects',
            action: 'cost_rate_create',
            entityType: 'project_cost_rate',
            entityId: created.id,
            after: { employeeId: emp.id, effectiveFrom: dto.effectiveFrom },
          }),
        );
        return {
          id: created.id,
          employee: employeeSummary(emp),
          hourlyRate: rateStr(created.hourlyRate),
          effectiveFrom: isoDate(created.effectiveFrom),
          createdAt: created.createdAt,
        };
      });
    } catch (e) {
      if (isPrismaUniqueError(e, 'project_cost_rates_employee_id_effective_from_key')) {
        throw new BusinessRuleException('COST_RATE_EXISTS', 'A cost rate already exists for this employee on that effective date', 409);
      }
      throw e;
    }
  }

  async deleteCostRate(ctx: RequestContext, meta: RequestMetadata, rateId: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const existing = await tx.projectCostRate.findFirst({
        where: {
          id: rateId,
          companyId: ctx.companyId,
          ...(ctx.branchIds ? { employee: { branchId: { in: [...ctx.branchIds] } } } : {}),
        },
      });
      if (!existing) throw notFound('Cost rate');

      await tx.projectCostRate.delete({ where: { id: rateId } });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'projects',
          action: 'cost_rate_delete',
          entityType: 'project_cost_rate',
          entityId: rateId,
          before: { employeeId: existing.employeeId, effectiveFrom: isoDate(existing.effectiveFrom) },
        }),
      );
    });
  }

  // ---------------------------------------------------------- project expenses

  private expenseView(e: Prisma.ProjectExpenseGetPayload<object>) {
    return {
      id: e.id,
      projectId: e.projectId,
      category: e.category,
      expenseDate: isoDate(e.expenseDate),
      description: e.description,
      amount: money(e.amount),
      reference: e.reference,
      status: e.status,
      voidedAt: e.voidedAt,
      voidReason: e.voidReason,
      createdAt: e.createdAt,
    };
  }

  async listExpenses(ctx: RequestContext, projectId: string, q: ListProjectExpensesDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await loadManagedProject(tx, ctx, projectId);
      const where: Prisma.ProjectExpenseWhereInput = {
        companyId: ctx.companyId,
        projectId,
        ...(q.category ? { category: q.category } : {}),
        ...(q.status ? { status: q.status } : {}),
        ...(q.q?.trim()
          ? {
              OR: [
                { description: { contains: q.q.trim(), mode: 'insensitive' } },
                { reference: { contains: q.q.trim(), mode: 'insensitive' } },
              ],
            }
          : {}),
      };
      const orderBy = buildOrderBy(q.sort, ['expenseDate', 'createdAt', 'amount', 'category', 'status'], '-expenseDate');
      const [rows, total] = await Promise.all([
        tx.projectExpense.findMany({ where, orderBy, ...pageArgs(q) }),
        tx.projectExpense.count({ where }),
      ]);
      return toPage(rows.map((e) => this.expenseView(e)), total, q);
    });
  }

  /** Records a project expense and appends its immutable cost ledger posting in the same transaction. */
  async createExpense(ctx: RequestContext, meta: RequestMetadata, projectId: string, dto: CreateProjectExpenseDto) {
    const expenseDate = parseDate(dto.expenseDate, 'expenseDate');
    const amount = D(dto.amount);
    if (amount.lte(0)) throw invalid('amount', 'amount must be greater than zero');

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const project = await loadManagedProject(tx, ctx, projectId);
      if (project.status === 'cancelled') {
        throw new BusinessRuleException('INVALID_STATE', 'Cannot record expenses against a cancelled project', 409);
      }

      const created = await tx.projectExpense.create({
        data: {
          companyId: ctx.companyId,
          projectId,
          category: dto.category,
          expenseDate,
          description: dto.description.trim(),
          amount,
          reference: dto.reference?.trim() || null,
          status: 'recorded',
          createdBy: ctx.userId,
        },
      });

      await tx.projectCostEntry.create({
        data: {
          companyId: ctx.companyId,
          projectId,
          category: created.category,
          kind: 'posting',
          sourceType: 'expense',
          sourceId: created.id,
          amount: created.amount,
          hours: D(0),
          effectiveDate: created.expenseDate,
          note: created.description,
          createdBy: ctx.userId,
        },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'projects',
          action: 'expense_create',
          entityType: 'project_expense',
          entityId: created.id,
          after: { projectId, category: created.category, amount: money(created.amount), expenseDate: dto.expenseDate },
        }),
      );

      return this.expenseView(created);
    });
  }

  /** Voids a recorded project expense and appends a negated reversal row in project_cost_entries atomically. */
  async voidExpense(
    ctx: RequestContext,
    meta: RequestMetadata,
    projectId: string,
    expenseId: string,
    dto: VoidProjectExpenseDto,
  ) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await loadManagedProject(tx, ctx, projectId);
      await tx.$queryRaw`SELECT id FROM project_expenses WHERE id = ${expenseId}::uuid FOR UPDATE`;
      const existing = await tx.projectExpense.findFirst({ where: { id: expenseId, projectId, companyId: ctx.companyId } });
      if (!existing) throw notFound('Project expense');
      if (existing.status !== 'recorded') {
        throw new BusinessRuleException('INVALID_STATE', 'This expense is already voided', 409);
      }

      const updated = await tx.projectExpense.update({
        where: { id: expenseId },
        data: { status: 'voided', voidedAt: new Date(), voidReason: dto.reason.trim() },
      });

      await tx.projectCostEntry.create({
        data: {
          companyId: ctx.companyId,
          projectId,
          category: existing.category,
          kind: 'reversal',
          sourceType: 'expense',
          sourceId: existing.id,
          amount: existing.amount.neg(),
          hours: D(0),
          effectiveDate: existing.expenseDate,
          note: `Voided: ${dto.reason.trim()}`,
          createdBy: ctx.userId,
        },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'projects',
          action: 'expense_void',
          entityType: 'project_expense',
          entityId: expenseId,
          before: { status: 'recorded', amount: money(existing.amount) },
          after: { status: 'voided', reason: dto.reason.trim() },
        }),
      );

      return this.expenseView(updated);
    });
  }

  // -- workflow completion handlers for project_expense --

  onExpenseWorkflowApproved = async (tx: Tx, o: WorkflowOutcome): Promise<void> => {
    const expense = await tx.projectExpense.findFirst({ where: { id: o.entityId, companyId: o.companyId } });
    if (!expense || expense.status !== 'recorded') return;
    const existingPosting = await tx.projectCostEntry.findFirst({
      where: { companyId: o.companyId, sourceType: 'expense', sourceId: expense.id, kind: 'posting' },
      select: { id: true },
    });
    if (existingPosting) return;
    await tx.projectCostEntry.create({
      data: {
        companyId: o.companyId,
        projectId: expense.projectId,
        category: expense.category,
        kind: 'posting',
        sourceType: 'expense',
        sourceId: expense.id,
        amount: expense.amount,
        hours: D(0),
        effectiveDate: expense.expenseDate,
        note: expense.description,
      },
    });
  };

  private voidExpenseFromWorkflow = async (tx: Tx, o: WorkflowOutcome, reason: string): Promise<void> => {
    await tx.$queryRaw`SELECT id FROM project_expenses WHERE id = ${o.entityId}::uuid FOR UPDATE`;
    const expense = await tx.projectExpense.findFirst({ where: { id: o.entityId, companyId: o.companyId } });
    if (!expense || expense.status !== 'recorded') return;
    await tx.projectExpense.update({
      where: { id: expense.id },
      data: { status: 'voided', voidedAt: new Date(), voidReason: reason },
    });
    const posted = await tx.projectCostEntry.findFirst({
      where: { companyId: o.companyId, sourceType: 'expense', sourceId: expense.id, kind: 'posting' },
      select: { id: true },
    });
    if (posted) {
      await tx.projectCostEntry.create({
        data: {
          companyId: o.companyId,
          projectId: expense.projectId,
          category: expense.category,
          kind: 'reversal',
          sourceType: 'expense',
          sourceId: expense.id,
          amount: expense.amount.neg(),
          hours: D(0),
          effectiveDate: expense.expenseDate,
          note: reason,
        },
      });
    }
  };

  onExpenseWorkflowRejected = (tx: Tx, o: WorkflowOutcome) =>
    this.voidExpenseFromWorkflow(tx, o, 'Workflow rejected');

  onExpenseWorkflowCancelled = (tx: Tx, o: WorkflowOutcome) =>
    this.voidExpenseFromWorkflow(tx, o, 'Workflow cancelled');

  // --------------------------------------------------------------- cost ledger

  async listCostEntries(ctx: RequestContext, projectId: string, q: ListCostEntriesDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await loadManagedProject(tx, ctx, projectId);
      const where: Prisma.ProjectCostEntryWhereInput = {
        companyId: ctx.companyId,
        projectId,
        ...(q.category ? { category: q.category } : {}),
        ...(q.kind ? { kind: q.kind } : {}),
        ...(q.sourceType ? { sourceType: q.sourceType } : {}),
      };
      const orderBy = buildOrderBy(q.sort, ['seq', 'effectiveDate', 'createdAt', 'amount'], '-seq');
      const [rows, total] = await Promise.all([
        tx.projectCostEntry.findMany({
          where,
          include: { employee: { select: { id: true, employeeNo: true, firstName: true, lastName: true } } },
          orderBy,
          ...pageArgs(q),
        }),
        tx.projectCostEntry.count({ where }),
      ]);
      return toPage(
        rows.map((r) => ({
          id: r.id,
          seq: r.seq,
          projectId: r.projectId,
          employee: employeeSummary(r.employee),
          category: r.category,
          kind: r.kind,
          sourceType: r.sourceType,
          sourceId: r.sourceId,
          amount: money(r.amount),
          hours: hoursStr(r.hours),
          effectiveDate: isoDate(r.effectiveDate),
          note: r.note,
          createdAt: r.createdAt,
        })),
        total,
        q,
      );
    });
  }

  // --------------------------------------------------------------- cost report

  async costReport(ctx: RequestContext, projectId: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const project = await loadManagedProject(tx, ctx, projectId);

      const [budgetLines, costEntries, approvedEntries, tasks] = await Promise.all([
        tx.projectBudgetLine.findMany({ where: { projectId, companyId: ctx.companyId } }),
        tx.projectCostEntry.findMany({
          where: { projectId, companyId: ctx.companyId },
          select: { category: true, amount: true, hours: true },
        }),
        tx.timeEntry.findMany({
          where: {
            projectId,
            companyId: ctx.companyId,
            timesheet: { status: 'approved', reversedAt: null },
          },
          select: { hours: true, isBillable: true },
        }),
        tx.projectTask.findMany({ where: { projectId, companyId: ctx.companyId }, select: { status: true } }),
      ]);

      const financial = calculateBudgetVariance(budgetLines, costEntries);
      const progress = calculateProjectProgress(tasks.map((t) => t.status));

      let billableHours = D(0);
      let nonBillableHours = D(0);
      for (const e of approvedEntries) {
        if (e.isBillable) billableHours = billableHours.plus(e.hours);
        else nonBillableHours = nonBillableHours.plus(e.hours);
      }

      const loggedHoursDec = D(financial.loggedHours);
      const budgetHours = project.budgetHours;
      const hoursVariance = budgetHours !== null ? budgetHours.minus(loggedHoursDec).toFixed(2) : null;
      const hoursBurnPct =
        budgetHours !== null && budgetHours.gt(0)
          ? loggedHoursDec.mul(100).div(budgetHours).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP).toFixed(2)
          : null;

      return {
        project: {
          id: project.id,
          projectNo: project.projectNo,
          name: project.name,
          status: project.status,
          isBillable: project.isBillable,
        },
        budget: {
          total: financial.budgetTotal,
          actual: financial.actualTotal,
          labourCost: financial.labourCost,
          expenseCost: financial.expenseCost,
          variance: financial.variance,
          burnPct: financial.burnPct,
          byCategory: financial.byCategory,
        },
        hours: {
          budgetHours: budgetHours !== null ? hoursStr(budgetHours) : null,
          loggedHours: financial.loggedHours,
          billableHours: hoursStr(billableHours),
          nonBillableHours: hoursStr(nonBillableHours),
          variance: hoursVariance,
          burnPct: hoursBurnPct,
        },
        progress,
      };
    });
  }
}
