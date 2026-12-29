import { ConflictException, Injectable } from '@nestjs/common';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { notFound } from '../rbac/guards';
import { SequencesService } from '../sequences/sequences.service';
import { isoDate, parseDate } from './manufacturing.shared';
import { D, r2 } from './material-groups.logic';
import { computeDailyEarnings, computeProgressiveIncentive, distributeTeamIncentive } from './mfg-incentives.logic';

const ZERO = new Prisma.Decimal(0);

@Injectable()
export class MfgIncentivesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sequences: SequencesService,
    private readonly audit: AuditService,
  ) {}

  // =========================================================================
  // Target Rules & Progressive Incentive Slabs (Section 7)
  // =========================================================================

  async listTargetRules(ctx: RequestContext, includeInactive = false) {
    return this.prisma.withTenantRead(toTenant(ctx), async (tx) => {
      const rows = await tx.mfgTargetRule.findMany({
        where: { companyId: ctx.companyId, ...(includeInactive ? {} : { isActive: true }) },
        include: { slabs: { orderBy: { slabOrder: 'asc' } } },
        orderBy: [{ effectiveFrom: 'desc' }, { name: 'asc' }],
      });
      return rows.map((r) => ({
        ...r,
        effectiveFrom: isoDate(r.effectiveFrom),
        effectiveTo: isoDate(r.effectiveTo),
        setEquivalentFactor: r.setEquivalentFactor.toFixed(4),
        partialThresholdPct: r.partialThresholdPct.toFixed(2),
        complexityMultiplier: r.complexityMultiplier.toFixed(4),
        slabs: r.slabs.map((s) => ({
          id: s.id,
          slabOrder: s.slabOrder,
          fromSet: s.fromSet.toFixed(4),
          toSet: s.toSet ? s.toSet.toFixed(4) : null,
          incentivePerSet: s.incentivePerSet.toFixed(4),
        })),
      }));
    });
  }

  async createTargetRule(
    ctx: RequestContext,
    meta: RequestMetadata,
    dto: {
      code: string;
      name: string;
      effectiveFrom: string;
      effectiveTo?: string;
      employeeId?: string;
      teamId?: string;
      departmentId?: string;
      productId?: string;
      variantId?: string;
      productConfiguration?: string;
      stageId?: string;
      ruleType?: 'progressive_slab' | 'piece_rate' | 'fixed_bonus';
      setEquivalentFactor?: string;
      partialCompletionRule?: 'pro_rata' | 'threshold_only' | 'none';
      partialThresholdPct?: string;
      teamSplitMethod?: 'equal' | 'by_weight' | 'leader_bonus';
      requireQcApproval?: boolean;
      complexityMultiplier?: string;
      currency?: string;
      slabs: Array<{ slabOrder: number; fromSet: string; toSet?: string | null; incentivePerSet: string }>;
    },
  ) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const code = dto.code.trim().toUpperCase();
      const dup = await tx.mfgTargetRule.findFirst({ where: { companyId: ctx.companyId, code }, select: { id: true } });
      if (dup) throw new ConflictException({ code: 'CONFLICT', message: `Target rule code "${code}" already exists` });

      const created = await tx.mfgTargetRule.create({
        data: {
          companyId: ctx.companyId,
          code,
          name: dto.name.trim(),
          effectiveFrom: parseDate(dto.effectiveFrom, 'effectiveFrom'),
          effectiveTo: dto.effectiveTo ? parseDate(dto.effectiveTo, 'effectiveTo') : null,
          employeeId: dto.employeeId || null,
          teamId: dto.teamId || null,
          departmentId: dto.departmentId || null,
          productId: dto.productId || null,
          variantId: dto.variantId || null,
          productConfiguration: dto.productConfiguration?.trim() || null,
          stageId: dto.stageId || null,
          ruleType: dto.ruleType ?? 'progressive_slab',
          setEquivalentFactor: D(dto.setEquivalentFactor ?? '1'),
          partialCompletionRule: dto.partialCompletionRule ?? 'pro_rata',
          partialThresholdPct: D(dto.partialThresholdPct ?? '50'),
          teamSplitMethod: dto.teamSplitMethod ?? 'equal',
          requireQcApproval: dto.requireQcApproval ?? true,
          complexityMultiplier: D(dto.complexityMultiplier ?? '1'),
          currency: (dto.currency ?? 'LKR').toUpperCase(),
          createdBy: ctx.userId,
          slabs: {
            create: dto.slabs.map((s) => ({
              companyId: ctx.companyId,
              slabOrder: s.slabOrder,
              fromSet: D(s.fromSet),
              toSet: s.toSet !== undefined && s.toSet !== null && s.toSet !== '' ? D(s.toSet) : null,
              incentivePerSet: D(s.incentivePerSet),
            })),
          },
        },
        include: { slabs: { orderBy: { slabOrder: 'asc' } } },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'manufacturing.target_rule.created',
          entityType: 'mfg_target_rule',
          entityId: created.id,
          after: { code: created.code, name: created.name, slabCount: created.slabs.length },
        }),
      );

      return created;
    });
  }

  // =========================================================================
  // Calculate, Approve, Adjust & Post Incentives to Payroll (Section 7)
  // =========================================================================

  async calculateForAssignment(
    ctx: RequestContext,
    meta: RequestMetadata,
    dto: { assignmentId: string; targetRuleId: string; workDate?: string },
  ) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const assignment = await tx.workOrderAssignment.findFirst({
        where: { id: dto.assignmentId, companyId: ctx.companyId },
        include: { workOrderStage: true, workOrder: true },
      });
      if (!assignment) throw notFound('Work order assignment');

      const rule = await tx.mfgTargetRule.findFirst({
        where: { id: dto.targetRuleId, companyId: ctx.companyId, isActive: true },
        include: { slabs: { orderBy: { slabOrder: 'asc' } } },
      });
      if (!rule) throw notFound('Target rule');

      const completedQty = assignment.completedQty.gt(ZERO) ? assignment.completedQty : assignment.targetQty;
      const calc = computeProgressiveIncentive(
        completedQty,
        rule.setEquivalentFactor,
        rule.complexityMultiplier,
        rule.partialCompletionRule as 'pro_rata' | 'threshold_only' | 'none',
        rule.partialThresholdPct,
        rule.slabs,
      );

      if (calc.grossIncentive.lte(ZERO)) {
        throw new BusinessRuleException('ZERO_INCENTIVE', 'Calculated incentive is zero for the completed quantity', 422);
      }

      // Resolve recipients (individual employee or team split)
      let recipients: Array<{ employeeId: string; amount: Prisma.Decimal }> = [];
      if (assignment.employeeId) {
        recipients = [{ employeeId: assignment.employeeId, amount: calc.grossIncentive }];
      } else if (assignment.teamId) {
        const team = await tx.mfgTeam.findFirst({
          where: { id: assignment.teamId, companyId: ctx.companyId },
          include: { members: { where: { isActive: true } } },
        });
        if (!team || team.members.length === 0) {
          throw new BusinessRuleException('EMPTY_TEAM', 'Assigned team has no active members', 422);
        }
        recipients = distributeTeamIncentive(
          calc.grossIncentive,
          team.members.map((m) => ({
            employeeId: m.employeeId,
            shareWeight: m.shareWeight,
            isLeader: m.employeeId === team.leaderEmployeeId,
          })),
          rule.teamSplitMethod as 'equal' | 'by_weight' | 'leader_bonus',
        );
      }

      const workDate = dto.workDate ? parseDate(dto.workDate, 'workDate') : assignment.assignedDate;
      const initialStatus = rule.requireQcApproval ? 'pending_qc' : 'approved';
      const createdEntries = [];

      for (const rec of recipients) {
        // Dedupe key guarantees no duplicate incentives for the same (employee, workOrder, stage)
        const dedupeKey = `${rec.employeeId}:${assignment.workOrderId}:${assignment.workOrderStageId}`;
        const existing = await tx.mfgIncentiveEntry.findFirst({
          where: { companyId: ctx.companyId, dedupeKey },
          select: { id: true, entryNo: true },
        });
        if (existing) {
          throw new ConflictException({
            code: 'DUPLICATE_INCENTIVE',
            message: `Incentive entry ${existing.entryNo} already exists for this employee and production stage`,
          });
        }

        const { formatted: entryNo } = await this.sequences.next(tx, ctx.companyId, 'mfg_incentive');
        const entry = await tx.mfgIncentiveEntry.create({
          data: {
            companyId: ctx.companyId,
            entryNo,
            workDate,
            employeeId: rec.employeeId,
            workOrderId: assignment.workOrderId,
            workOrderStageId: assignment.workOrderStageId,
            assignmentId: assignment.id,
            targetRuleId: rule.id,
            setsCompleted: calc.effectiveSets,
            qcApprovedQty: rule.requireQcApproval ? ZERO : completedQty,
            grossIncentive: rec.amount,
            netIncentive: rec.amount,
            currency: rule.currency,
            status: initialStatus,
            approvedBy: rule.requireQcApproval ? null : ctx.userId,
            approvedAt: rule.requireQcApproval ? null : new Date(),
            dedupeKey,
          },
        });
        createdEntries.push(entry);
      }

      // Roll incentive cost into WorkOrder.incentiveCost
      await tx.workOrder.update({
        where: { id: assignment.workOrderId },
        data: { incentiveCost: { increment: calc.grossIncentive }, version: { increment: 1 } },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'manufacturing.incentive.calculated',
          entityType: 'mfg_incentive_entry',
          entityId: createdEntries[0]!.id,
          after: { count: createdEntries.length, totalGross: calc.grossIncentive.toFixed(2), status: initialStatus },
        }),
      );

      return createdEntries;
    });
  }

  async listIncentives(ctx: RequestContext, q: { from?: string; to?: string; employeeId?: string; status?: string }) {
    return this.prisma.withTenantRead(toTenant(ctx), async (tx) => {
      const rows = await tx.mfgIncentiveEntry.findMany({
        where: {
          companyId: ctx.companyId,
          ...(q.employeeId ? { employeeId: q.employeeId } : {}),
          ...(q.status ? { status: q.status } : {}),
          ...(q.from || q.to
            ? {
                workDate: {
                  ...(q.from ? { gte: parseDate(q.from, 'from') } : {}),
                  ...(q.to ? { lte: parseDate(q.to, 'to') } : {}),
                },
              }
            : {}),
        },
        orderBy: [{ workDate: 'desc' }, { createdAt: 'desc' }],
        take: 250,
      });

      const empIds = [...new Set(rows.map((r) => r.employeeId))];
      const woIds = [...new Set(rows.map((r) => r.workOrderId))];
      const [emps, wos] = await Promise.all([
        empIds.length
          ? tx.employee.findMany({
              where: { companyId: ctx.companyId, id: { in: empIds } },
              select: { id: true, employeeNo: true, firstName: true, lastName: true },
            })
          : [],
        woIds.length
          ? tx.workOrder.findMany({
              where: { companyId: ctx.companyId, id: { in: woIds } },
              select: { id: true, workOrderNo: true, productConfiguration: true },
            })
          : [],
      ]);
      const empMap = new Map(emps.map((e) => [e.id, { ...e, fullName: `${e.firstName} ${e.lastName}`.trim() }]));
      const woMap = new Map(wos.map((w) => [w.id, w]));

      return rows.map((r) => ({
        ...r,
        workDate: isoDate(r.workDate),
        employee: empMap.get(r.employeeId) ?? null,
        workOrder: woMap.get(r.workOrderId) ?? null,
        setsCompleted: r.setsCompleted.toFixed(4),
        qcApprovedQty: r.qcApprovedQty.toFixed(4),
        grossIncentive: r.grossIncentive.toFixed(2),
        adjustmentAmount: r.adjustmentAmount.toFixed(2),
        netIncentive: r.netIncentive.toFixed(2),
      }));
    });
  }

  async approveOrAdjustIncentive(
    ctx: RequestContext,
    meta: RequestMetadata,
    id: string,
    dto: { action: 'approve' | 'reject'; adjustmentAmount?: string; adjustmentReason?: string },
  ) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const entry = await tx.mfgIncentiveEntry.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!entry) throw notFound('Incentive entry');
      if (entry.status === 'posted_to_payroll') {
        throw new BusinessRuleException('ALREADY_POSTED', 'Cannot modify an incentive already posted to payroll', 422);
      }

      const adj = dto.adjustmentAmount !== undefined ? D(dto.adjustmentAmount) : entry.adjustmentAmount;
      const rawNet = r2(entry.grossIncentive.add(adj));
      // Production target rules must never reduce guaranteed wages (incentive floors at 0)
      const net = rawNet.lt(ZERO) ? ZERO : rawNet;

      const updated = await tx.mfgIncentiveEntry.update({
        where: { id },
        data: {
          adjustmentAmount: adj,
          adjustmentReason: dto.adjustmentReason?.trim() ?? entry.adjustmentReason,
          netIncentive: net,
          status: dto.action === 'approve' ? 'approved' : 'rejected',
          approvedBy: ctx.userId,
          approvedAt: new Date(),
        },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: `manufacturing.incentive.${dto.action}`,
          entityType: 'mfg_incentive_entry',
          entityId: id,
          after: { status: updated.status, netIncentive: net.toFixed(2), adjustmentReason: updated.adjustmentReason },
        }),
      );

      return updated;
    });
  }

  /**
   * Daily Earnings Sheet:
   * Daily Earnings = Basic Daily Salary + Approved Production Incentives + Applicable Overtime + Other Allowances - Authorized Deductions
   */
  async getDailyEarningsSheet(ctx: RequestContext, dateStr: string) {
    const date = parseDate(dateStr, 'date');
    return this.prisma.withTenantRead(toTenant(ctx), async (tx) => {
      const [incentives, attendance, salaries, employees] = await Promise.all([
        tx.mfgIncentiveEntry.findMany({
          where: { companyId: ctx.companyId, workDate: date, status: { in: ['approved', 'posted_to_payroll'] } },
        }),
        tx.attendanceRecord.findMany({ where: { companyId: ctx.companyId, date } }),
        tx.employeeSalary.findMany({
          where: { companyId: ctx.companyId, effectiveFrom: { lte: date } },
          orderBy: { effectiveFrom: 'desc' },
        }),
        tx.employee.findMany({
          where: { companyId: ctx.companyId, status: 'active' },
          select: { id: true, employeeNo: true, firstName: true, lastName: true, department: { select: { name: true } } },
        }),
      ]);

      const incByEmp = new Map<string, { sets: Prisma.Decimal; amount: Prisma.Decimal }>();
      for (const i of incentives) {
        const cur = incByEmp.get(i.employeeId) ?? { sets: ZERO, amount: ZERO };
        cur.sets = cur.sets.add(i.setsCompleted);
        cur.amount = cur.amount.add(i.netIncentive);
        incByEmp.set(i.employeeId, cur);
      }
      const attByEmp = new Map(attendance.map((a) => [a.employeeId, a]));
      const salByEmp = new Map<string, (typeof salaries)[number]>();
      for (const s of salaries) {
        if (!salByEmp.has(s.employeeId)) salByEmp.set(s.employeeId, s);
      }

      const rows = employees
        .filter((e) => incByEmp.has(e.id) || attByEmp.has(e.id))
        .map((e) => {
          const sal = salByEmp.get(e.id);
          const att = attByEmp.get(e.id);
          const inc = incByEmp.get(e.id) ?? { sets: ZERO, amount: ZERO };

          // Support both daily payType and monthly (basic / 26 working days)
          const overrides = (sal?.overrides ?? {}) as Record<string, unknown>;
          const payType = overrides.payType === 'daily' ? 'daily' : 'monthly';
          const basicDaily = sal
            ? payType === 'daily'
              ? sal.basicSalary
              : r2(sal.basicSalary.div(26))
            : ZERO;
          const otHours = att ? D(att.overtimeMinutes).div(60) : ZERO;
          const hourlyRate = basicDaily.gt(ZERO) ? basicDaily.div(8) : ZERO;
          const otPay = r2(otHours.mul(hourlyRate).mul(D('1.5')));

          const calc = computeDailyEarnings({
            basicDailySalary: basicDaily,
            approvedIncentives: inc.amount,
            overtimePay: otPay,
            otherAllowances: ZERO,
            authorizedDeductions: ZERO,
          });

          return {
            employeeId: e.id,
            employeeNo: e.employeeNo,
            fullName: `${e.firstName} ${e.lastName}`.trim(),
            department: e.department?.name ?? '-',
            payType,
            setsCompleted: inc.sets.toFixed(2),
            basicDailySalary: calc.basicDailySalary.toFixed(2),
            approvedIncentives: calc.approvedIncentives.toFixed(2),
            overtimeMinutes: att?.overtimeMinutes ?? 0,
            overtimePay: calc.overtimePay.toFixed(2),
            otherAllowances: calc.otherAllowances.toFixed(2),
            authorizedDeductions: calc.authorizedDeductions.toFixed(2),
            netDailyEarnings: calc.netDailyEarnings.toFixed(2),
          };
        });

      return { date: dateStr, rows };
    });
  }

  /**
   * Atomically posts approved manufacturing incentives into a draft PayrollRun's PayrollItem.bonusPay
   * and marks entries as `posted_to_payroll` so they can never be double-counted.
   */
  async postIncentivesToPayrollRun(
    ctx: RequestContext,
    meta: RequestMetadata,
    dto: { payrollRunId: string; from: string; to: string },
  ) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const run = await tx.payrollRun.findFirst({
        where: { id: dto.payrollRunId, companyId: ctx.companyId },
        include: { items: true },
      });
      if (!run) throw notFound('Payroll run');
      if (run.status !== 'draft') {
        throw new BusinessRuleException('PAYROLL_NOT_DRAFT', 'Can only post manufacturing incentives into a draft payroll run', 422);
      }

      const entries = await tx.mfgIncentiveEntry.findMany({
        where: {
          companyId: ctx.companyId,
          status: 'approved',
          workDate: { gte: parseDate(dto.from, 'from'), lte: parseDate(dto.to, 'to') },
        },
      });
      if (entries.length === 0) {
        return { postedCount: 0, totalAmount: '0.00' };
      }

      const itemByEmp = new Map(run.items.map((it) => [it.employeeId, it]));
      let postedCount = 0;
      let totalPosted = ZERO;

      for (const entry of entries) {
        const item = itemByEmp.get(entry.employeeId);
        if (!item) continue;

        await tx.payrollItem.update({
          where: { id: item.id },
          data: {
            bonusPay: { increment: entry.netIncentive },
            grossPay: { increment: entry.netIncentive },
            netPay: { increment: entry.netIncentive },
          },
        });

        await tx.mfgIncentiveEntry.update({
          where: { id: entry.id },
          data: { status: 'posted_to_payroll', payrollRunId: run.id, payrollItemId: item.id },
        });

        postedCount++;
        totalPosted = r2(totalPosted.add(entry.netIncentive));
      }

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'manufacturing.incentives.posted_to_payroll',
          entityType: 'payroll_run',
          entityId: run.id,
          after: { payrollRunId: run.id, postedCount, totalAmount: totalPosted.toFixed(2) },
        }),
      );

      return { postedCount, totalAmount: totalPosted.toFixed(2) };
    });
  }
}
