import { BadRequestException, Injectable } from '@nestjs/common';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { buildOrderBy, pageArgs, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AttendanceService } from '../attendance/attendance.service';
import { AuditService } from '../audit/audit.service';
import { LeaveConfigService } from '../leave/leave-config.service';
import { OutboxService } from '../outbox/outbox.service';
import { notFound, versionMismatch } from '../rbac/guards';
import { SequencesService } from '../sequences/sequences.service';
import { SettingsService } from '../settings/settings.service';
import { WorkflowOutcome } from '../workflows/workflow.registry';
import { WorkflowsService } from '../workflows/workflows.service';
import {
  ApprovePayrollRunDto,
  CancelPayrollRunDto,
  CreatePayrollRunDto,
  EmployeeBonusDto,
  ListPayrollRunsDto,
  ListPayslipsDto,
  MarkPaidPayrollRunDto,
  MyPayslipsDto,
  RecalculatePayrollRunDto,
  SubmitPayrollRunDto,
  UpdatePayrollItemSheetDto,
} from './dto/payroll.dto';
import {
  addDaysIso,
  ComponentCalcType,
  ComponentKind,
  ComponentOverrideInput,
  computePayslip,
  dec,
  money,
  monthRangeIso,
  parseIsoDate,
  parsePayslipLinesAndSheet,
  parseSalaryProfile,
  PayrollSheetData,
  PayslipLine,
  round2,
  serializePayslipLinesWithSheet,
  StatutoryBaseType,
  StatutoryRuleInput,
  StatutoryRuleType,
  StructureComponentInput,
  TaxBracket,
  toIsoDate,
  ZERO,
} from './payroll.logic';

type Tx = Prisma.TransactionClient;

export const PAYROLL_RUN_ENTITY = 'payroll_run';
const LIVE_STATUSES = ['active', 'suspended'];
const WEEKDAY_NUM: Record<string, number> = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
};

const invalidField = (field: string, message: string) =>
  new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Validation failed', details: [{ field, message }] });

interface EmployeeLite {
  id: string;
  employeeNo: string;
  firstName: string;
  lastName: string;
  branchId: string;
}

const runSummaryView = (r: Prisma.PayrollRunGetPayload<object>, itemCount?: number) => ({
  id: r.id,
  runNo: r.runNo,
  branchId: r.branchId,
  year: r.year,
  month: r.month,
  payDate: toIsoDate(r.payDate),
  currency: r.currency,
  status: r.status,
  postingStatus: r.postingStatus,
  postedJournalId: r.postedJournalId,
  workflowInstanceId: r.workflowInstanceId,
  totalGross: money(r.totalGross),
  totalDeductions: money(r.totalDeductions),
  totalNet: money(r.totalNet),
  totalEmployerContrib: money(r.totalEmployerContrib),
  ...(itemCount !== undefined ? { itemCount } : {}),
  approvedAt: r.approvedAt ? r.approvedAt.toISOString() : null,
  approvedBy: r.approvedBy,
  version: r.version,
  createdBy: r.createdBy,
  createdAt: r.createdAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
});

const payslipView = (
  item: Prisma.PayrollItemGetPayload<object>,
  emp?: EmployeeLite,
  run?: { id: string; runNo: string; year: number; month: number; payDate: Date; currency: string; status: string },
) => {
  const { lines, sheet } = parsePayslipLinesAndSheet(item.lines);
  return {
    id: item.id,
    runId: item.runId,
    ...(run
      ? {
          run: {
            id: run.id,
            runNo: run.runNo,
            year: run.year,
            month: run.month,
            payDate: toIsoDate(run.payDate),
            currency: run.currency,
            status: run.status,
          },
        }
      : {}),
    payslipNo: item.payslipNo,
    employeeId: item.employeeId,
    ...(emp
      ? {
          employee: {
            id: emp.id,
            employeeNo: emp.employeeNo,
            fullName: `${emp.firstName} ${emp.lastName}`,
            branchId: emp.branchId,
          },
        }
      : {}),
    workingDays: item.workingDays,
    unpaidLeaveDays: item.unpaidLeaveDays.toFixed(2),
    overtimeMinutes: item.overtimeMinutes,
    basicSalary: money(item.basicSalary),
    overtimePay: money(item.overtimePay),
    bonusPay: money(item.bonusPay),
    unpaidLeaveDeduction: money(item.unpaidLeaveDeduction),
    grossPay: money(item.grossPay),
    totalDeductions: money(item.totalDeductions),
    netPay: money(item.netPay),
    employerContrib: money(item.employerContrib),
    lines,
    sheet,
    createdAt: item.createdAt.toISOString(),
  };
};

const parseOverrides = (raw: Prisma.JsonValue): ComponentOverrideInput[] => {
  if (!Array.isArray(raw)) return [];
  const out: ComponentOverrideInput[] = [];
  for (const entry of raw) {
    if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
      const rec = entry as Record<string, unknown>;
      if (typeof rec.componentId === 'string' && typeof rec.amount === 'string') {
        out.push({ componentId: rec.componentId, amount: dec(rec.amount) });
      }
    }
  }
  return out;
};

const parseBrackets = (raw: Prisma.JsonValue): TaxBracket[] => {
  if (!Array.isArray(raw)) return [];
  const out: TaxBracket[] = [];
  for (const entry of raw) {
    if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
      const rec = entry as Record<string, unknown>;
      if (typeof rec.min === 'string' && typeof rec.ratePercent === 'string') {
        out.push({
          min: dec(rec.min),
          max: typeof rec.max === 'string' ? dec(rec.max) : null,
          ratePercent: dec(rec.ratePercent),
        });
      }
    }
  }
  return out;
};

@Injectable()
export class PayrollRunService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly attendance: AttendanceService,
    private readonly leaveConfig: LeaveConfigService,
    private readonly settings: SettingsService,
    private readonly sequences: SequencesService,
    private readonly workflows: WorkflowsService,
    private readonly outbox: OutboxService,
  ) {}

  // ---------------------------------------------------------------- helpers

  private runBranchScope(ctx: RequestContext): Prisma.PayrollRunWhereInput {
    return {
      companyId: ctx.companyId,
      ...(ctx.branchIds ? { branchId: { in: [...ctx.branchIds] } } : {}),
    };
  }

  private assertRunInBranchScope(ctx: RequestContext, run: { branchId: string | null }): void {
    if (ctx.branchIds && (!run.branchId || !ctx.branchIds.includes(run.branchId))) {
      throw notFound('Payroll run');
    }
  }

  private parseBonusMap(bonuses?: readonly EmployeeBonusDto[]): Map<string, Prisma.Decimal> {
    const map = new Map<string, Prisma.Decimal>();
    if (!bonuses) return map;
    for (const b of bonuses) {
      if (map.has(b.employeeId)) {
        throw new BusinessRuleException('DUPLICATE_BONUS', 'Each employee may appear at most once in bonuses', 422);
      }
      map.set(b.employeeId, round2(dec(b.amount)));
    }
    return map;
  }

  /**
   * Counts approved unpaid leave days falling within [monthFrom, monthTo] for an employee.
   * Requests wholly inside the month use their recorded `days` (preserving half-day leave);
   * requests crossing a month boundary count working days inside the clamped overlap.
   */
  private async countApprovedLeaveDays(
    tx: Tx,
    companyId: string,
    employeeId: string,
    isPaid: boolean,
    monthFrom: string,
    monthTo: string,
    weekendDays: ReadonlySet<number>,
    holidays: ReadonlySet<string>,
  ): Promise<Prisma.Decimal> {
    const startDt = parseIsoDate(monthFrom)!;
    const endDt = parseIsoDate(monthTo)!;
    const requests = await tx.leaveRequest.findMany({
      where: {
        companyId,
        employeeId,
        status: 'approved',
        leaveType: { isPaid },
        startDate: { lte: endDt },
        endDate: { gte: startDt },
      },
      select: { startDate: true, endDate: true, days: true, halfDay: true },
    });

    let total = ZERO;
    for (const req of requests) {
      const rStart = toIsoDate(req.startDate);
      const rEnd = toIsoDate(req.endDate);
      if (rStart >= monthFrom && rEnd <= monthTo) {
        total = total.plus(req.days);
        continue;
      }
      const overlapStart = rStart > monthFrom ? rStart : monthFrom;
      const overlapEnd = rEnd < monthTo ? rEnd : monthTo;
      let working = 0;
      for (let d = overlapStart; d <= overlapEnd; d = addDaysIso(d, 1)) {
        const dt = parseIsoDate(d)!;
        if (!weekendDays.has(dt.getUTCDay()) && !holidays.has(d)) {
          working++;
        }
      }
      total = total.plus(new Prisma.Decimal(working));
    }
    return total.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  }

  private async countUnpaidLeaveDays(
    tx: Tx,
    companyId: string,
    employeeId: string,
    monthFrom: string,
    monthTo: string,
    weekendDays: ReadonlySet<number>,
    holidays: ReadonlySet<string>,
  ): Promise<Prisma.Decimal> {
    return this.countApprovedLeaveDays(tx, companyId, employeeId, false, monthFrom, monthTo, weekendDays, holidays);
  }

  private async countPaidLeaveDays(
    tx: Tx,
    companyId: string,
    employeeId: string,
    monthFrom: string,
    monthTo: string,
    weekendDays: ReadonlySet<number>,
    holidays: ReadonlySet<string>,
  ): Promise<Prisma.Decimal> {
    return this.countApprovedLeaveDays(tx, companyId, employeeId, true, monthFrom, monthTo, weekendDays, holidays);
  }

  private async loadEffectiveStatutoryRules(tx: Tx, companyId: string, payDate: Date): Promise<StatutoryRuleInput[]> {
    const rows = await tx.statutoryRule.findMany({
      where: {
        companyId,
        isActive: true,
        effectiveFrom: { lte: payDate },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: payDate } }],
      },
      orderBy: { code: 'asc' },
    });
    return rows.map((r) => ({
      code: r.code,
      name: r.name,
      ruleType: r.ruleType as StatutoryRuleType,
      ratePercent: r.ratePercent,
      brackets: parseBrackets(r.brackets),
      baseType: r.baseType as StatutoryBaseType,
    }));
  }

  private async buildRunItemsInTx(
    tx: Tx,
    companyId: string,
    year: number,
    month: number,
    payDate: Date,
    currency: string,
    branchFilter: string[] | null,
    bonuses: Map<string, Prisma.Decimal>,
    existingPayslipNos: Map<string, string>,
    existingSheets?: Map<string, PayrollSheetData>,
  ) {
    const { from: monthFrom, to: monthTo } = monthRangeIso(year, month);
    const monthEndDt = parseIsoDate(monthTo)!;
    const monthStartDt = parseIsoDate(monthFrom)!;

    const [workingDaysPerMonth, overtimeMultiplierNum, weekendNames, holidays, statutoryRules] = await Promise.all([
      this.settings.getInTx<number>(tx, companyId, 'payroll.workingDaysPerMonth'),
      this.settings.getInTx<number>(tx, companyId, 'payroll.overtimeRateMultiplier'),
      this.settings.getInTx<string[]>(tx, companyId, 'leave.weekendDays'),
      this.leaveConfig.holidaySet(tx, monthStartDt, monthEndDt),
      this.loadEffectiveStatutoryRules(tx, companyId, payDate),
    ]);
    const overtimeRateMultiplier = dec(overtimeMultiplierNum);
    const weekendDays = new Set(weekendNames.map((n) => WEEKDAY_NUM[n.toLowerCase()] ?? -1));

    const employees = await tx.employee.findMany({
      where: {
        companyId,
        status: { in: LIVE_STATUSES },
        hireDate: { lte: monthEndDt },
        ...(branchFilter ? { branchId: { in: branchFilter } } : {}),
      },
      select: { id: true, employeeNo: true, firstName: true, lastName: true, branchId: true },
      orderBy: { employeeNo: 'asc' },
    });

    if (employees.length === 0) {
      throw new BusinessRuleException(
        'NO_ELIGIBLE_EMPLOYEES',
        'No active employees found for this payroll period and scope',
        422,
      );
    }

    const empIds = employees.map((e) => e.id);
    const salaries = await tx.employeeSalary.findMany({
      where: {
        companyId,
        employeeId: { in: empIds },
        currency,
        effectiveFrom: { lte: payDate },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: payDate } }],
      },
      include: {
        structure: {
          include: {
            lines: {
              include: {
                component: true,
              },
            },
          },
        },
      },
      orderBy: { effectiveFrom: 'desc' },
    });

    const salaryByEmp = new Map<string, (typeof salaries)[number]>();
    for (const s of salaries) {
      if (!salaryByEmp.has(s.employeeId)) {
        salaryByEmp.set(s.employeeId, s);
      }
    }

    const eligible = employees.filter((e) => salaryByEmp.has(e.id));
    if (eligible.length === 0) {
      throw new BusinessRuleException(
        'NO_ELIGIBLE_EMPLOYEES',
        `No active employees with an effective ${currency} salary on ${toIsoDate(payDate)} found in scope`,
        422,
      );
    }

    const eligibleSet = new Set(eligible.map((e) => e.id));
    for (const bonusEmpId of bonuses.keys()) {
      if (!eligibleSet.has(bonusEmpId)) {
        throw new BusinessRuleException(
          'INVALID_BONUS_EMPLOYEE',
          'Bonus references an employee who is not eligible for this payroll run',
          422,
        );
      }
    }

    let totalGross = ZERO;
    let totalDeductions = ZERO;
    let totalNet = ZERO;
    let totalEmployerContrib = ZERO;

    const computedItems: {
      employee: EmployeeLite;
      payslipNo: string;
      workingDays: number;
      unpaidLeaveDays: Prisma.Decimal;
      overtimeMinutes: number;
      basicSalary: Prisma.Decimal;
      overtimePay: Prisma.Decimal;
      bonusPay: Prisma.Decimal;
      unpaidLeaveDeduction: Prisma.Decimal;
      grossPay: Prisma.Decimal;
      totalDeductions: Prisma.Decimal;
      netPay: Prisma.Decimal;
      employerContrib: Prisma.Decimal;
      lines: PayslipLine[];
      sheet: PayrollSheetData;
    }[] = [];

    for (const emp of eligible) {
      const sal = salaryByEmp.get(emp.id)!;
      const profile = parseSalaryProfile(sal.overrides);
      const prevSheet = existingSheets?.get(emp.id);

      // Integration I3: read attendance monthly summary (overtime minutes, working days) in the same tx
      const attSummary = await this.attendance.monthlySummary(tx, emp.id, year, month);
      const [unpaidLeaveDays, approvedPaidLeaveDays] = await Promise.all([
        this.countUnpaidLeaveDays(tx, companyId, emp.id, monthFrom, monthTo, weekendDays, holidays),
        this.countPaidLeaveDays(tx, companyId, emp.id, monthFrom, monthTo, weekendDays, holidays),
      ]);

      const components: StructureComponentInput[] = sal.structure.lines
        .filter((l) => l.component.isActive)
        .map((l) => ({
          componentId: l.componentId,
          code: l.component.code,
          name: l.component.name,
          kind: l.component.kind as ComponentKind,
          calcType: l.component.calcType as ComponentCalcType,
          amount: l.amount,
          isTaxable: l.component.isTaxable,
          isStatutoryBase: l.component.isStatutoryBase,
        }));

      const defaultDaysWorked =
        attSummary.presentDays > 0
          ? new Prisma.Decimal(attSummary.presentDays)
          : new Prisma.Decimal(workingDaysPerMonth);
      const daysWorked = prevSheet ? dec(prevSheet.daysWorked) : defaultDaysWorked;
      const effectiveApprovedLeave = approvedPaidLeaveDays.gt(ZERO)
        ? approvedPaidLeaveDays
        : prevSheet
          ? dec(prevSheet.approvedLeaveDays)
          : ZERO;
      const effectiveOtMinutes =
        attSummary.overtimeMinutes > 0
          ? attSummary.overtimeMinutes
          : prevSheet
            ? Math.round(Number(prevSheet.otHours) * 60)
            : 0;

      const calc = computePayslip({
        basicSalary: sal.basicSalary,
        components,
        overrides: parseOverrides(sal.overrides),
        workingDaysPerMonth,
        overtimeMinutes: effectiveOtMinutes,
        overtimeRateMultiplier,
        unpaidLeaveDays,
        bonusPay: bonuses.get(emp.id) ?? ZERO,
        statutoryRules,
        payType: profile.payType,
        daysWorked,
        approvedPaidLeaveDays: effectiveApprovedLeave,
        leaveSalaryRate: profile.leaveSalaryRate ? dec(profile.leaveSalaryRate) : null,
        targetBonus: prevSheet ? dec(prevSheet.targetBonus) : ZERO,
        attendanceBonus: prevSheet ? dec(prevSheet.attendanceBonus) : ZERO,
        salaryAdvance1: prevSheet ? dec(prevSheet.salaryAdvance1) : ZERO,
        salaryAdvance2: prevSheet ? dec(prevSheet.salaryAdvance2) : ZERO,
        salaryAdvance3: prevSheet ? dec(prevSheet.salaryAdvance3) : ZERO,
        recovery: prevSheet ? dec(prevSheet.recovery) : ZERO,
        overpaid: prevSheet ? dec(prevSheet.overpaid) : ZERO,
        loanOpenBalance: prevSheet ? dec(prevSheet.loanOpenBalance) : ZERO,
        loanDeduct: prevSheet ? dec(prevSheet.loanDeduct) : ZERO,
        epfNo: profile.epfNo,
        epfEnabled: profile.epfEnabled,
        epfDailyRate: profile.epfDailyRate ? dec(profile.epfDailyRate) : null,
        epfAllowance: prevSheet ? dec(prevSheet.epfAllowance) : dec(profile.epfAllowance),
      });

      const payslipNo =
        existingPayslipNos.get(emp.id) ?? (await this.sequences.next(tx, companyId, 'payslip')).formatted;

      totalGross = totalGross.plus(calc.grossPay);
      totalDeductions = totalDeductions.plus(calc.totalDeductions);
      totalNet = totalNet.plus(calc.netPay);
      totalEmployerContrib = totalEmployerContrib.plus(calc.employerContrib);

      computedItems.push({
        employee: emp,
        payslipNo,
        workingDays: attSummary.workingDays > 0 ? attSummary.workingDays : workingDaysPerMonth,
        unpaidLeaveDays,
        overtimeMinutes: effectiveOtMinutes,
        basicSalary: calc.basicSalary,
        overtimePay: calc.overtimePay,
        bonusPay: calc.bonusPay,
        unpaidLeaveDeduction: calc.unpaidLeaveDeduction,
        grossPay: calc.grossPay,
        totalDeductions: calc.totalDeductions,
        netPay: calc.netPay,
        employerContrib: calc.employerContrib,
        lines: calc.lines,
        sheet: calc.sheet,
      });
    }

    return {
      computedItems,
      totalGross: round2(totalGross),
      totalDeductions: round2(totalDeductions),
      totalNet: round2(totalNet),
      totalEmployerContrib: round2(totalEmployerContrib),
    };
  }

  private async loadDetailedRun(tx: Tx, companyId: string, runId: string) {
    const run = await tx.payrollRun.findFirst({
      where: { id: runId, companyId },
      include: { items: { orderBy: { payslipNo: 'asc' } } },
    });
    if (!run) throw notFound('Payroll run');

    const empIds = [...new Set(run.items.map((i) => i.employeeId))];
    const emps =
      empIds.length > 0
        ? await tx.employee.findMany({
            where: { companyId, id: { in: empIds } },
            select: { id: true, employeeNo: true, firstName: true, lastName: true, branchId: true },
          })
        : [];
    const empMap = new Map(emps.map((e) => [e.id, e]));

    return {
      ...runSummaryView(run, run.items.length),
      items: run.items.map((item) => payslipView(item, empMap.get(item.employeeId))),
    };
  }

  // ---------------------------------------------------------------- create & process run

  async createRun(ctx: RequestContext, meta: RequestMetadata, dto: CreatePayrollRunDto) {
    const payDate = parseIsoDate(dto.payDate);
    if (!payDate) throw invalidField('payDate', 'must be a valid calendar date (YYYY-MM-DD)');
    const bonusMap = this.parseBonusMap(dto.bonuses);

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      let effectiveBranchId: string | null = dto.branchId ?? null;
      if (effectiveBranchId) {
        if (ctx.branchIds && !ctx.branchIds.includes(effectiveBranchId)) {
          throw notFound('Branch');
        }
        const branch = await tx.branch.findFirst({
          where: { id: effectiveBranchId, companyId: ctx.companyId },
          select: { id: true },
        });
        if (!branch) throw notFound('Branch');
      } else if (ctx.branchIds && ctx.branchIds.length === 1) {
        effectiveBranchId = ctx.branchIds[0]!;
      }

      const branchFilter: string[] | null = effectiveBranchId
        ? [effectiveBranchId]
        : ctx.branchIds
          ? [...ctx.branchIds]
          : null;

      // Prevent duplicate non-cancelled run for same period & branch
      const duplicate = await tx.payrollRun.findFirst({
        where: {
          companyId: ctx.companyId,
          year: dto.year,
          month: dto.month,
          branchId: effectiveBranchId,
          status: { not: 'cancelled' },
        },
        select: { runNo: true },
      });
      if (duplicate) {
        throw new BusinessRuleException(
          'PAYROLL_RUN_EXISTS',
          `An active payroll run (${duplicate.runNo}) already exists for ${dto.year}-${String(dto.month).padStart(2, '0')}`,
          409,
        );
      }

      const company = await tx.company.findUniqueOrThrow({
        where: { id: ctx.companyId },
        select: { baseCurrency: true },
      });
      const currency = (dto.currency ?? company.baseCurrency).trim().toUpperCase();

      const built = await this.buildRunItemsInTx(
        tx,
        ctx.companyId,
        dto.year,
        dto.month,
        payDate,
        currency,
        branchFilter,
        bonusMap,
        new Map(),
      );

      const { formatted: runNo } = await this.sequences.next(tx, ctx.companyId, 'payroll_run');

      const run = await tx.payrollRun.create({
        data: {
          companyId: ctx.companyId,
          branchId: effectiveBranchId,
          runNo,
          year: dto.year,
          month: dto.month,
          payDate,
          currency,
          status: 'draft',
          postingStatus: 'none',
          totalGross: built.totalGross,
          totalDeductions: built.totalDeductions,
          totalNet: built.totalNet,
          totalEmployerContrib: built.totalEmployerContrib,
          createdBy: ctx.userId,
          items: {
            create: built.computedItems.map((it) => ({
              companyId: ctx.companyId,
              payslipNo: it.payslipNo,
              employeeId: it.employee.id,
              workingDays: it.workingDays,
              unpaidLeaveDays: it.unpaidLeaveDays,
              overtimeMinutes: it.overtimeMinutes,
              basicSalary: it.basicSalary,
              overtimePay: it.overtimePay,
              bonusPay: it.bonusPay,
              unpaidLeaveDeduction: it.unpaidLeaveDeduction,
              grossPay: it.grossPay,
              totalDeductions: it.totalDeductions,
              netPay: it.netPay,
              employerContrib: it.employerContrib,
              lines: serializePayslipLinesWithSheet(it.lines, it.sheet),
            })),
          },
        },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'payroll',
          action: 'create_run',
          entityType: 'payroll_run',
          entityId: run.id,
          after: {
            runNo,
            year: run.year,
            month: run.month,
            payDate: dto.payDate,
            branchId: run.branchId,
            currency,
            itemCount: built.computedItems.length,
            totalGross: money(built.totalGross),
            totalDeductions: money(built.totalDeductions),
            totalNet: money(built.totalNet),
            totalEmployerContrib: money(built.totalEmployerContrib),
          },
        }),
      );

      return this.loadDetailedRun(tx, ctx.companyId, run.id);
    });
  }

  // ---------------------------------------------------------------- recalculate draft run

  async recalculateRun(ctx: RequestContext, meta: RequestMetadata, id: string, dto: RecalculatePayrollRunDto) {
    const incomingBonuses = dto.bonuses !== undefined ? this.parseBonusMap(dto.bonuses) : null;

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM payroll_runs WHERE id = ${id} AND company_id = ${ctx.companyId} FOR UPDATE`;
      if (locked.length === 0) throw notFound('Payroll run');

      const run = await tx.payrollRun.findUniqueOrThrow({
        where: { id },
        include: { items: true },
      });
      this.assertRunInBranchScope(ctx, run);
      if (run.version !== dto.version) throw versionMismatch();
      if (run.status !== 'draft') {
        throw new BusinessRuleException('RUN_NOT_DRAFT', 'Only draft payroll runs can be recalculated', 409);
      }

      const existingPayslipNos = new Map(run.items.map((it) => [it.employeeId, it.payslipNo]));
      const existingSheets = new Map<string, PayrollSheetData>();
      for (const it of run.items) {
        const parsed = parsePayslipLinesAndSheet(it.lines);
        if (parsed.sheet) existingSheets.set(it.employeeId, parsed.sheet);
      }
      const bonusMap =
        incomingBonuses ??
        new Map(
          run.items
            .map((it) => {
              const s = existingSheets.get(it.employeeId);
              const sheetBonus = s ? dec(s.targetBonus).plus(dec(s.attendanceBonus)) : ZERO;
              const direct = Prisma.Decimal.max(ZERO, it.bonusPay.minus(sheetBonus));
              return [it.employeeId, direct] as const;
            })
            .filter(([, amt]) => amt.gt(ZERO)),
        );

      const branchFilter: string[] | null = run.branchId
        ? [run.branchId]
        : ctx.branchIds
          ? [...ctx.branchIds]
          : null;

      const built = await this.buildRunItemsInTx(
        tx,
        ctx.companyId,
        run.year,
        run.month,
        run.payDate,
        run.currency,
        branchFilter,
        bonusMap,
        existingPayslipNos,
        existingSheets,
      );

      await tx.payrollItem.deleteMany({ where: { runId: run.id, companyId: ctx.companyId } });
      await tx.payrollItem.createMany({
        data: built.computedItems.map((it) => ({
          companyId: ctx.companyId,
          runId: run.id,
          payslipNo: it.payslipNo,
          employeeId: it.employee.id,
          workingDays: it.workingDays,
          unpaidLeaveDays: it.unpaidLeaveDays,
          overtimeMinutes: it.overtimeMinutes,
          basicSalary: it.basicSalary,
          overtimePay: it.overtimePay,
          bonusPay: it.bonusPay,
          unpaidLeaveDeduction: it.unpaidLeaveDeduction,
          grossPay: it.grossPay,
          totalDeductions: it.totalDeductions,
          netPay: it.netPay,
          employerContrib: it.employerContrib,
          lines: serializePayslipLinesWithSheet(it.lines, it.sheet),
        })),
      });

      await tx.payrollRun.update({
        where: { id: run.id },
        data: {
          totalGross: built.totalGross,
          totalDeductions: built.totalDeductions,
          totalNet: built.totalNet,
          totalEmployerContrib: built.totalEmployerContrib,
          version: { increment: 1 },
        },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'payroll',
          action: 'recalculate_run',
          entityType: 'payroll_run',
          entityId: run.id,
          before: {
            itemCount: run.items.length,
            totalGross: money(run.totalGross),
            totalNet: money(run.totalNet),
          },
          after: {
            itemCount: built.computedItems.length,
            totalGross: money(built.totalGross),
            totalDeductions: money(built.totalDeductions),
            totalNet: money(built.totalNet),
            totalEmployerContrib: money(built.totalEmployerContrib),
          },
        }),
      );

      return this.loadDetailedRun(tx, ctx.companyId, run.id);
    });
  }

  // ---------------------------------------------------------------- update draft item sheet inputs

  async updateRunItemSheet(
    ctx: RequestContext,
    meta: RequestMetadata,
    runId: string,
    itemId: string,
    dto: UpdatePayrollItemSheetDto,
  ) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM payroll_runs WHERE id = ${runId} AND company_id = ${ctx.companyId} FOR UPDATE`;
      if (locked.length === 0) throw notFound('Payroll run');

      const run = await tx.payrollRun.findUniqueOrThrow({
        where: { id: runId },
        include: { items: true },
      });
      this.assertRunInBranchScope(ctx, run);
      if (run.version !== dto.version) throw versionMismatch();
      if (run.status !== 'draft') {
        throw new BusinessRuleException('RUN_NOT_DRAFT', 'Only draft payroll runs can be edited', 409);
      }

      const item = run.items.find((it) => it.id === itemId);
      if (!item) throw notFound('Payslip');

      const sal = await tx.employeeSalary.findFirst({
        where: {
          companyId: ctx.companyId,
          employeeId: item.employeeId,
          currency: run.currency,
          effectiveFrom: { lte: run.payDate },
          OR: [{ effectiveTo: null }, { effectiveTo: { gte: run.payDate } }],
        },
        include: { structure: { include: { lines: { include: { component: true } } } } },
        orderBy: { effectiveFrom: 'desc' },
      });
      if (!sal) {
        throw new BusinessRuleException('SALARY_NOT_FOUND', 'No effective employee salary found for this pay date', 422);
      }

      const [workingDaysPerMonth, overtimeMultiplierNum, statutoryRules] = await Promise.all([
        this.settings.getInTx<number>(tx, ctx.companyId, 'payroll.workingDaysPerMonth'),
        this.settings.getInTx<number>(tx, ctx.companyId, 'payroll.overtimeRateMultiplier'),
        this.loadEffectiveStatutoryRules(tx, ctx.companyId, run.payDate),
      ]);

      const profile = parseSalaryProfile(sal.overrides);
      const { sheet: prev } = parsePayslipLinesAndSheet(item.lines);

      const components: StructureComponentInput[] = sal.structure.lines
        .filter((l) => l.component.isActive)
        .map((l) => ({
          componentId: l.componentId,
          code: l.component.code,
          name: l.component.name,
          kind: l.component.kind as ComponentKind,
          calcType: l.component.calcType as ComponentCalcType,
          amount: l.amount,
          isTaxable: l.component.isTaxable,
          isStatutoryBase: l.component.isStatutoryBase,
        }));

      const daysWorked = dto.daysWorked !== undefined
        ? dec(dto.daysWorked)
        : prev
          ? dec(prev.daysWorked)
          : new Prisma.Decimal(item.workingDays || workingDaysPerMonth);
      const approvedLeaveDays = dto.approvedLeaveDays !== undefined
        ? dec(dto.approvedLeaveDays)
        : prev
          ? dec(prev.approvedLeaveDays)
          : ZERO;
      const otHours = dto.otHours !== undefined
        ? dec(dto.otHours)
        : prev
          ? dec(prev.otHours)
          : new Prisma.Decimal(item.overtimeMinutes).div(60);
      const overtimeMinutes = Math.round(otHours.mul(60).toNumber());

      const prevSheetBonus = prev ? dec(prev.targetBonus).plus(dec(prev.attendanceBonus)) : ZERO;
      const directBonus = Prisma.Decimal.max(ZERO, item.bonusPay.minus(prevSheetBonus));

      const calc = computePayslip({
        basicSalary: sal.basicSalary,
        components,
        overrides: parseOverrides(sal.overrides),
        workingDaysPerMonth,
        overtimeMinutes,
        overtimeRateMultiplier: dec(overtimeMultiplierNum),
        unpaidLeaveDays: item.unpaidLeaveDays,
        bonusPay: directBonus,
        statutoryRules,
        payType: profile.payType,
        daysWorked,
        approvedPaidLeaveDays: approvedLeaveDays,
        leaveSalaryRate: profile.leaveSalaryRate ? dec(profile.leaveSalaryRate) : null,
        targetBonus: dto.targetBonus !== undefined ? dec(dto.targetBonus) : prev ? dec(prev.targetBonus) : ZERO,
        attendanceBonus: dto.attendanceBonus !== undefined ? dec(dto.attendanceBonus) : prev ? dec(prev.attendanceBonus) : ZERO,
        salaryAdvance1: dto.salaryAdvance1 !== undefined ? dec(dto.salaryAdvance1) : prev ? dec(prev.salaryAdvance1) : ZERO,
        salaryAdvance2: dto.salaryAdvance2 !== undefined ? dec(dto.salaryAdvance2) : prev ? dec(prev.salaryAdvance2) : ZERO,
        salaryAdvance3: dto.salaryAdvance3 !== undefined ? dec(dto.salaryAdvance3) : prev ? dec(prev.salaryAdvance3) : ZERO,
        recovery: dto.recovery !== undefined ? dec(dto.recovery) : prev ? dec(prev.recovery) : ZERO,
        overpaid: dto.overpaid !== undefined ? dec(dto.overpaid) : prev ? dec(prev.overpaid) : ZERO,
        loanOpenBalance: dto.loanOpenBalance !== undefined ? dec(dto.loanOpenBalance) : prev ? dec(prev.loanOpenBalance) : ZERO,
        loanDeduct: dto.loanDeduct !== undefined ? dec(dto.loanDeduct) : prev ? dec(prev.loanDeduct) : ZERO,
        epfNo: profile.epfNo,
        epfEnabled: profile.epfEnabled,
        epfDailyRate: profile.epfDailyRate ? dec(profile.epfDailyRate) : null,
        epfAllowance: dto.epfAllowance !== undefined ? dec(dto.epfAllowance) : prev ? dec(prev.epfAllowance) : dec(profile.epfAllowance),
      });

      await tx.payrollItem.update({
        where: { id: item.id },
        data: {
          overtimeMinutes,
          basicSalary: calc.basicSalary,
          overtimePay: calc.overtimePay,
          bonusPay: calc.bonusPay,
          unpaidLeaveDeduction: calc.unpaidLeaveDeduction,
          grossPay: calc.grossPay,
          totalDeductions: calc.totalDeductions,
          netPay: calc.netPay,
          employerContrib: calc.employerContrib,
          lines: serializePayslipLinesWithSheet(calc.lines, calc.sheet),
        },
      });

      let totalGross = ZERO;
      let totalDeductions = ZERO;
      let totalNet = ZERO;
      let totalEmployerContrib = ZERO;
      for (const it of run.items) {
        if (it.id === item.id) {
          totalGross = totalGross.plus(calc.grossPay);
          totalDeductions = totalDeductions.plus(calc.totalDeductions);
          totalNet = totalNet.plus(calc.netPay);
          totalEmployerContrib = totalEmployerContrib.plus(calc.employerContrib);
        } else {
          totalGross = totalGross.plus(it.grossPay);
          totalDeductions = totalDeductions.plus(it.totalDeductions);
          totalNet = totalNet.plus(it.netPay);
          totalEmployerContrib = totalEmployerContrib.plus(it.employerContrib);
        }
      }

      await tx.payrollRun.update({
        where: { id: run.id },
        data: {
          totalGross: round2(totalGross),
          totalDeductions: round2(totalDeductions),
          totalNet: round2(totalNet),
          totalEmployerContrib: round2(totalEmployerContrib),
          version: { increment: 1 },
        },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'payroll',
          action: 'update_run_item_sheet',
          entityType: 'payroll_item',
          entityId: item.id,
          after: {
            runId: run.id,
            payslipNo: item.payslipNo,
            daysWorked: calc.sheet.daysWorked,
            approvedLeaveDays: calc.sheet.approvedLeaveDays,
            netPay: money(calc.netPay),
          },
        }),
      );

      return this.loadDetailedRun(tx, ctx.companyId, run.id);
    });
  }

  // ---------------------------------------------------------------- approval & lifecycle

  /** Submits a draft payroll run to the workflow engine (entityType: 'payroll_run'). */
  async submitRun(ctx: RequestContext, meta: RequestMetadata, id: string, dto: SubmitPayrollRunDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM payroll_runs WHERE id = ${id} AND company_id = ${ctx.companyId} FOR UPDATE`;
      if (locked.length === 0) throw notFound('Payroll run');

      const run = await tx.payrollRun.findUniqueOrThrow({ where: { id } });
      this.assertRunInBranchScope(ctx, run);
      if (run.version !== dto.version) throw versionMismatch();
      if (run.status !== 'draft') {
        throw new BusinessRuleException('INVALID_STATE', 'Only draft payroll runs can be submitted for approval', 409);
      }

      const hasWorkflow = await this.workflows.hasActiveDefinition(tx, ctx.companyId, PAYROLL_RUN_ENTITY);
      if (!hasWorkflow) {
        throw new BusinessRuleException(
          'NO_WORKFLOW',
          'No active approval workflow for "payroll_run"; define one or use direct approval',
          422,
        );
      }

      await tx.payrollRun.update({
        where: { id: run.id },
        data: { status: 'pending_approval', version: { increment: 1 } },
      });

      const instance = await this.workflows.submit(
        tx,
        { userId: ctx.userId, ip: meta.ip, correlationId: meta.correlationId },
        {
          companyId: ctx.companyId,
          entityType: PAYROLL_RUN_ENTITY,
          entityId: run.id,
          entityLabel: `Payroll run ${run.runNo} (${run.year}-${String(run.month).padStart(2, '0')})`,
          context: {
            runNo: run.runNo,
            year: run.year,
            month: run.month,
            totalGross: money(run.totalGross),
            totalNet: money(run.totalNet),
            currency: run.currency,
            comment: dto.comment?.trim() || null,
          },
        },
      );

      // Attach workflowInstanceId without overwriting status (submit may have auto-approved via handler)
      await tx.payrollRun.update({
        where: { id: run.id },
        data: { workflowInstanceId: instance.id },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'payroll',
          action: 'submit_run',
          entityType: 'payroll_run',
          entityId: run.id,
          after: { runNo: run.runNo, workflowInstanceId: instance.id, comment: dto.comment?.trim() || null },
        }),
      );

      return this.loadDetailedRun(tx, ctx.companyId, run.id);
    });
  }

  /**
   * Direct approval for a draft payroll run when no workflow approval is in flight.
   * Strictly refuses self-approval (approver cannot be the run creator).
   */
  async approveRun(ctx: RequestContext, meta: RequestMetadata, id: string, dto: ApprovePayrollRunDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM payroll_runs WHERE id = ${id} AND company_id = ${ctx.companyId} FOR UPDATE`;
      if (locked.length === 0) throw notFound('Payroll run');

      const run = await tx.payrollRun.findUniqueOrThrow({ where: { id } });
      this.assertRunInBranchScope(ctx, run);
      if (run.version !== dto.version) throw versionMismatch();
      if (run.status === 'pending_approval') {
        throw new BusinessRuleException(
          'WORKFLOW_APPROVAL_REQUIRED',
          'This payroll run is awaiting workflow approval; approve it via the workflow inbox',
          409,
        );
      }
      if (run.status !== 'draft') {
        throw new BusinessRuleException('INVALID_STATE', 'Only draft payroll runs can be directly approved', 409);
      }
      if (run.createdBy === ctx.userId) {
        throw new BusinessRuleException('SELF_APPROVAL', 'You cannot approve a payroll run that you created', 403);
      }

      await this.approveInTx(tx, run.id, ctx.companyId, ctx.userId, meta, dto.comment?.trim() || null);
      return this.loadDetailedRun(tx, ctx.companyId, run.id);
    });
  }

  /**
   * Shared atomic approval transition used by both direct approval and the workflow completion handler.
   * Freezes `payroll_items` (enforced by DB trigger `payroll_items_frozen_upd`) and publishes
   * `payroll.approved` outbox event (Integration I4) in the same transaction.
   */
  private async approveInTx(
    tx: Tx,
    runId: string,
    companyId: string,
    approverUserId: string,
    meta?: RequestMetadata,
    comment?: string | null,
  ): Promise<void> {
    await tx.$queryRaw`
      SELECT id FROM payroll_runs WHERE id = ${runId} AND company_id = ${companyId} FOR UPDATE`;
    const run = await tx.payrollRun.findFirst({ where: { id: runId, companyId } });
    if (!run || (run.status !== 'draft' && run.status !== 'pending_approval')) return;

    const approvedAt = new Date();
    await tx.payrollRun.update({
      where: { id: run.id },
      data: {
        status: 'approved',
        approvedAt,
        approvedBy: approverUserId,
        postingStatus: 'pending',
        version: { increment: 1 },
      },
    });

    // Integration I4: Finance consumes `payroll.approved` via PostingService
    await this.outbox.publishInTx(tx, {
      companyId,
      type: 'payroll.approved',
      payload: {
        runId: run.id,
        runNo: run.runNo,
        year: run.year,
        month: run.month,
        payDate: toIsoDate(run.payDate),
        branchId: run.branchId,
        totalGross: money(run.totalGross),
        totalDeductions: money(run.totalDeductions),
        totalNet: money(run.totalNet),
        totalEmployerContrib: money(run.totalEmployerContrib),
        currency: run.currency,
      },
    });

    await this.audit.recordInTx(tx, {
      companyId,
      userId: approverUserId,
      module: 'payroll',
      action: 'approve_run',
      entityType: 'payroll_run',
      entityId: run.id,
      before: { status: run.status, postingStatus: run.postingStatus },
      after: {
        runNo: run.runNo,
        status: 'approved',
        postingStatus: 'pending',
        approvedBy: approverUserId,
        totalGross: money(run.totalGross),
        totalNet: money(run.totalNet),
        comment: comment ?? null,
      },
      ip: meta?.ip,
      correlationId: meta?.correlationId,
    });
  }

  // ---- workflow handlers (invoked inside the workflow transaction) ----

  onWorkflowApproved = async (tx: Tx, outcome: WorkflowOutcome): Promise<void> => {
    const lastApproval = await tx.workflowAction.findFirst({
      where: { instanceId: outcome.instanceId, action: 'approve' },
      orderBy: { seq: 'desc' },
      select: { actorId: true },
    });
    const approverId = lastApproval?.actorId ?? outcome.requesterId;
    await this.approveInTx(tx, outcome.entityId, outcome.companyId, approverId);
  };

  onWorkflowRejected = async (tx: Tx, outcome: WorkflowOutcome): Promise<void> => {
    const updated = await tx.payrollRun.updateMany({
      where: { id: outcome.entityId, companyId: outcome.companyId, status: 'pending_approval' },
      data: { status: 'draft', version: { increment: 1 } },
    });
    if (updated.count > 0) {
      await this.audit.recordInTx(tx, {
        companyId: outcome.companyId,
        userId: null,
        module: 'payroll',
        action: 'workflow_rejected_run',
        entityType: 'payroll_run',
        entityId: outcome.entityId,
        before: { status: 'pending_approval' },
        after: { status: 'draft', workflowInstanceId: outcome.instanceId },
      });
    }
  };

  onWorkflowCancelled = async (tx: Tx, outcome: WorkflowOutcome): Promise<void> => {
    const updated = await tx.payrollRun.updateMany({
      where: { id: outcome.entityId, companyId: outcome.companyId, status: 'pending_approval' },
      data: { status: 'draft', version: { increment: 1 } },
    });
    if (updated.count > 0) {
      await this.audit.recordInTx(tx, {
        companyId: outcome.companyId,
        userId: null,
        module: 'payroll',
        action: 'workflow_cancelled_run',
        entityType: 'payroll_run',
        entityId: outcome.entityId,
        before: { status: 'pending_approval' },
        after: { status: 'draft', workflowInstanceId: outcome.instanceId },
      });
    }
  };

  // ---------------------------------------------------------------- mark paid & cancel

  async markPaid(ctx: RequestContext, meta: RequestMetadata, id: string, dto: MarkPaidPayrollRunDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM payroll_runs WHERE id = ${id} AND company_id = ${ctx.companyId} FOR UPDATE`;
      if (locked.length === 0) throw notFound('Payroll run');

      const run = await tx.payrollRun.findUniqueOrThrow({ where: { id } });
      this.assertRunInBranchScope(ctx, run);
      if (run.version !== dto.version) throw versionMismatch();
      if (run.status !== 'approved') {
        throw new BusinessRuleException('INVALID_STATE', 'Only approved payroll runs can be marked paid', 409);
      }

      await tx.payrollRun.update({
        where: { id: run.id },
        data: { status: 'paid', version: { increment: 1 } },
      });

      await this.outbox.publishInTx(tx, {
        companyId: ctx.companyId,
        type: 'payroll.paid',
        payload: {
          runId: run.id,
          runNo: run.runNo,
          year: run.year,
          month: run.month,
          payDate: toIsoDate(run.payDate),
          totalNet: money(run.totalNet),
          currency: run.currency,
          paymentReference: dto.paymentReference?.trim() || null,
        },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'payroll',
          action: 'mark_paid',
          entityType: 'payroll_run',
          entityId: run.id,
          before: { status: 'approved' },
          after: { status: 'paid', runNo: run.runNo, paymentReference: dto.paymentReference?.trim() || null },
        }),
      );

      return this.loadDetailedRun(tx, ctx.companyId, run.id);
    });
  }

  async cancelRun(ctx: RequestContext, meta: RequestMetadata, id: string, dto: CancelPayrollRunDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM payroll_runs WHERE id = ${id} AND company_id = ${ctx.companyId} FOR UPDATE`;
      if (locked.length === 0) throw notFound('Payroll run');

      const run = await tx.payrollRun.findUniqueOrThrow({ where: { id } });
      this.assertRunInBranchScope(ctx, run);
      if (run.version !== dto.version) throw versionMismatch();
      if (run.status !== 'draft') {
        throw new BusinessRuleException('INVALID_STATE', 'Only draft payroll runs can be cancelled', 409);
      }

      await tx.payrollRun.update({
        where: { id: run.id },
        data: { status: 'cancelled', version: { increment: 1 } },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'payroll',
          action: 'cancel_run',
          entityType: 'payroll_run',
          entityId: run.id,
          before: { status: 'draft' },
          after: { status: 'cancelled', runNo: run.runNo, reason: dto.reason?.trim() || null },
        }),
      );

      return this.loadDetailedRun(tx, ctx.companyId, run.id);
    });
  }

  // ---------------------------------------------------------------- queries (HR & self-service)

  async listRuns(ctx: RequestContext, q: ListPayrollRunsDto) {
    if (q.branchId && ctx.branchIds && !ctx.branchIds.includes(q.branchId)) {
      return toPage([], 0, q);
    }
    const where: Prisma.PayrollRunWhereInput = {
      ...this.runBranchScope(ctx),
      ...(q.year !== undefined ? { year: q.year } : {}),
      ...(q.month !== undefined ? { month: q.month } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.branchId ? { branchId: q.branchId } : {}),
      ...(q.q ? { runNo: { contains: q.q } } : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['year', 'month', 'payDate', 'runNo', 'status', 'createdAt'], '-year,-month,-createdAt');

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [runs, total] = await Promise.all([
        tx.payrollRun.findMany({
          where,
          include: { _count: { select: { items: true } } },
          orderBy,
          ...pageArgs(q),
        }),
        tx.payrollRun.count({ where }),
      ]);
      return toPage(
        runs.map((r) => runSummaryView(r, r._count.items)),
        total,
        q,
      );
    });
  }

  async getRun(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const run = await tx.payrollRun.findFirst({ where: { id, ...this.runBranchScope(ctx) }, select: { id: true } });
      if (!run) throw notFound('Payroll run');
      return this.loadDetailedRun(tx, ctx.companyId, id);
    });
  }

  async listPayslips(ctx: RequestContext, q: ListPayslipsDto) {
    const orderBy = buildOrderBy(q.sort, ['payslipNo', 'createdAt', 'netPay', 'grossPay'], '-createdAt');

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      let allowedEmpIds: string[] | undefined;
      if (ctx.branchIds) {
        const emps = await tx.employee.findMany({
          where: {
            companyId: ctx.companyId,
            branchId: { in: [...ctx.branchIds] },
            ...(q.employeeId ? { id: q.employeeId } : {}),
          },
          select: { id: true },
        });
        allowedEmpIds = emps.map((e) => e.id);
        if (allowedEmpIds.length === 0) return toPage([], 0, q);
      }

      const where: Prisma.PayrollItemWhereInput = {
        companyId: ctx.companyId,
        ...(q.runId ? { runId: q.runId } : {}),
        ...(allowedEmpIds ? { employeeId: { in: allowedEmpIds } } : q.employeeId ? { employeeId: q.employeeId } : {}),
        ...(q.year !== undefined || q.month !== undefined || ctx.branchIds
          ? {
              run: {
                ...(q.year !== undefined ? { year: q.year } : {}),
                ...(q.month !== undefined ? { month: q.month } : {}),
                ...(ctx.branchIds ? { branchId: { in: [...ctx.branchIds] } } : {}),
              },
            }
          : {}),
        ...(q.q ? { payslipNo: { contains: q.q } } : {}),
      };

      const [items, total] = await Promise.all([
        tx.payrollItem.findMany({
          where,
          include: {
            run: { select: { id: true, runNo: true, year: true, month: true, payDate: true, currency: true, status: true } },
          },
          orderBy,
          ...pageArgs(q),
        }),
        tx.payrollItem.count({ where }),
      ]);

      const empIds = [...new Set(items.map((i) => i.employeeId))];
      const emps =
        empIds.length > 0
          ? await tx.employee.findMany({
              where: { companyId: ctx.companyId, id: { in: empIds } },
              select: { id: true, employeeNo: true, firstName: true, lastName: true, branchId: true },
            })
          : [];
      const empMap = new Map(emps.map((e) => [e.id, e]));

      return toPage(
        items.map((it) => payslipView(it, empMap.get(it.employeeId), it.run)),
        total,
        q,
      );
    });
  }

  async getPayslip(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const item = await tx.payrollItem.findFirst({
        where: { id, companyId: ctx.companyId },
        include: {
          run: { select: { id: true, runNo: true, year: true, month: true, payDate: true, currency: true, status: true, branchId: true } },
        },
      });
      if (!item) throw notFound('Payslip');
      this.assertRunInBranchScope(ctx, item.run);

      const emp = await tx.employee.findFirst({
        where: {
          id: item.employeeId,
          companyId: ctx.companyId,
          ...(ctx.branchIds ? { branchId: { in: [...ctx.branchIds] } } : {}),
        },
        select: { id: true, employeeNo: true, firstName: true, lastName: true, branchId: true },
      });
      if (!emp) throw notFound('Payslip');

      return payslipView(item, emp, item.run);
    });
  }

  /** Self-service: employees see ONLY their own approved or paid payslips. */
  async myPayslips(ctx: RequestContext, q: MyPayslipsDto) {
    const orderBy = buildOrderBy(q.sort, ['payslipNo', 'createdAt'], '-createdAt');

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const own = await tx.employee.findFirst({
        where: { companyId: ctx.companyId, userId: ctx.userId },
        select: { id: true, employeeNo: true, firstName: true, lastName: true, branchId: true },
      });
      if (!own) {
        throw new BusinessRuleException('NO_EMPLOYEE_RECORD', 'No employee record is linked to your login', 404);
      }

      const where: Prisma.PayrollItemWhereInput = {
        companyId: ctx.companyId,
        employeeId: own.id,
        run: {
          status: { in: ['approved', 'paid'] },
          ...(q.year !== undefined ? { year: q.year } : {}),
          ...(q.month !== undefined ? { month: q.month } : {}),
        },
      };

      const [items, total] = await Promise.all([
        tx.payrollItem.findMany({
          where,
          include: {
            run: { select: { id: true, runNo: true, year: true, month: true, payDate: true, currency: true, status: true } },
          },
          orderBy,
          ...pageArgs(q),
        }),
        tx.payrollItem.count({ where }),
      ]);

      return toPage(
        items.map((it) => payslipView(it, own, it.run)),
        total,
        q,
      );
    });
  }

  /** Self-service: single own approved/paid payslip. Drafts and other employees' payslips return 404. */
  async getMyPayslip(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const own = await tx.employee.findFirst({
        where: { companyId: ctx.companyId, userId: ctx.userId },
        select: { id: true, employeeNo: true, firstName: true, lastName: true, branchId: true },
      });
      if (!own) {
        throw new BusinessRuleException('NO_EMPLOYEE_RECORD', 'No employee record is linked to your login', 404);
      }

      const item = await tx.payrollItem.findFirst({
        where: {
          id,
          companyId: ctx.companyId,
          employeeId: own.id,
          run: { status: { in: ['approved', 'paid'] } },
        },
        include: {
          run: { select: { id: true, runNo: true, year: true, month: true, payDate: true, currency: true, status: true } },
        },
      });
      if (!item) throw notFound('Payslip');

      return payslipView(item, own, item.run);
    });
  }
}
