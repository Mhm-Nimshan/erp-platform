import { Injectable } from '@nestjs/common';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { cacheTtlMs, TtlCache } from '../../common/cache/ttl-cache';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { buildOrderBy, pageArgs, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { notFound, versionMismatch } from '../rbac/guards';
import {
  CreateScheduledReportDto,
  DashboardQueryDto,
  ExportReportQueryDto,
  ListReportExecutionsDto,
  ListScheduledReportsDto,
  ReportQueryDto,
  ScheduledReportFiltersDto,
  UpdateScheduledReportDto,
} from './dto/reporting.dto';
import {
  computeNextRunAt,
  decStr,
  isReportType,
  localIsoDate,
  MAX_REPORT_RANGE_DAYS,
  monthBounds,
  ReportCadence,
  ReportFormat,
  ReportType,
  resolveDefaultRange,
  safeReportFilename,
  serializeCsv,
  sumDecimals,
  toIsoDate,
  toUtcDate,
  validateDateRange,
  ZERO,
  zonedDayEndExclusive,
  zonedDayStart,
} from './reporting.logic';

type Tx = Prisma.TransactionClient;

const MAX_REPORT_ROWS = 20_000;
const POSTED_JOURNAL_STATUSES = ['posted', 'reversed'];
const LIVE_EMPLOYEE_STATUSES = ['active', 'suspended'];
const OPEN_LEAD_STATUSES = ['new', 'contacted', 'qualified'];
const OPEN_TICKET_STATUSES = ['open', 'in_progress', 'waiting'];
const OPEN_PO_STATUSES = ['draft', 'pending_approval', 'approved', 'partially_received'];
const REVENUE_INVOICE_STATUSES = ['issued', 'partially_paid', 'paid'];
const COMPLETED_POS_STATUSES = ['completed', 'partially_refunded', 'refunded'];

export interface TabularReportResult {
  reportType: ReportType;
  generatedAt: string;
  filters: Record<string, unknown>;
  columns: readonly string[];
  rows: Record<string, unknown>[];
  summary: Record<string, unknown>;
}

export interface ExportReportResult {
  executionId: string;
  filename: string;
  contentType: string;
  body: string;
  rowCount: number;
}

const scheduleView = (s: Prisma.ScheduledReportGetPayload<object>) => ({
  id: s.id,
  name: s.name,
  reportType: s.reportType as ReportType,
  format: s.format as ReportFormat,
  cadence: s.cadence as ReportCadence,
  filters: s.filters,
  recipients: s.recipients,
  isActive: s.isActive,
  lastRunAt: s.lastRunAt,
  nextRunAt: s.nextRunAt,
  version: s.version,
  createdBy: s.createdBy,
  createdAt: s.createdAt,
  updatedAt: s.updatedAt,
});

const executionView = (e: Prisma.ReportExecutionGetPayload<object>) => ({
  id: e.id,
  scheduledReportId: e.scheduledReportId,
  reportType: e.reportType as ReportType,
  format: e.format as ReportFormat,
  filters: e.filters,
  status: e.status,
  rowCount: e.rowCount,
  errorMessage: e.errorMessage,
  executedBy: e.executedBy,
  executedAt: e.executedAt,
});

@Injectable()
export class ReportingService {
  /**
   * Executive dashboard results, keyed by company + effective branch scope + filters (never by user: two people with the
   * same scope are entitled to the same figures, and `reports.view` is enforced by the guard before we get here).
   * REPORT_DASHBOARD_CACHE_SECONDS, default 60; `?refresh=true` recomputes.
   */
  private readonly dashboardCache = new TtlCache<Awaited<ReturnType<ReportingService['computeDashboard']>>>(
    cacheTtlMs('REPORT_DASHBOARD_CACHE_SECONDS', 60),
    500,
  );

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // --------------------------------------------------------------------------- scoping & validation helpers

  private assertReportType(raw: string): ReportType {
    if (!isReportType(raw)) {
      throw new BusinessRuleException('UNKNOWN_REPORT_TYPE', `Unknown report type "${raw}"`, 400);
    }
    return raw;
  }

  private assertDateRange(from?: string, to?: string): void {
    const check = validateDateRange(from, to, MAX_REPORT_RANGE_DAYS);
    if (!check.ok) {
      throw new BusinessRuleException(check.code, check.message, check.status);
    }
  }

  /**
   * Resolves effective branch IDs by intersecting `ctx.branchIds` (null = all branches)
   * with an optional caller-requested `branchId`.
   * Returns `null` when unrestricted, or an array (possibly empty if requested branch is out of scope).
   */
  private resolveBranchScope(
    branchIds: readonly string[] | null,
    requestedBranchId?: string,
  ): string[] | null {
    if (branchIds === null) {
      return requestedBranchId ? [requestedBranchId] : null;
    }
    if (requestedBranchId) {
      return branchIds.includes(requestedBranchId) ? [requestedBranchId] : [];
    }
    return [...branchIds];
  }

  private async companyInfo(tx: Tx, companyId: string): Promise<{ timezone: string; baseCurrency: string; today: string }> {
    const company = await tx.company.findUnique({
      where: { id: companyId },
      select: { timezone: true, baseCurrency: true },
    });
    const timezone = company?.timezone ?? 'Asia/Colombo';
    const baseCurrency = company?.baseCurrency ?? 'LKR';
    return { timezone, baseCurrency, today: localIsoDate(new Date(), timezone) };
  }

  private cleanFilters(q: ReportQueryDto | ScheduledReportFiltersDto | undefined): Record<string, unknown> {
    if (!q) return {};
    const out: Record<string, unknown> = {};
    if (q.from) out.from = q.from;
    if (q.to) out.to = q.to;
    if (q.branchId) out.branchId = q.branchId;
    if (q.departmentId) out.departmentId = q.departmentId;
    if (q.year !== undefined) out.year = q.year;
    if (q.month !== undefined) out.month = q.month;
    if (q.warehouseId) out.warehouseId = q.warehouseId;
    if (q.pipelineId) out.pipelineId = q.pipelineId;
    if (q.projectId) out.projectId = q.projectId;
    if (q.status) out.status = q.status;
    return out;
  }

  private filtersFromJson(raw: Prisma.JsonValue): ReportQueryDto {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const o = raw as Record<string, unknown>;
    const q: ReportQueryDto = {};
    if (typeof o.from === 'string') q.from = o.from;
    if (typeof o.to === 'string') q.to = o.to;
    if (typeof o.branchId === 'string') q.branchId = o.branchId;
    if (typeof o.departmentId === 'string') q.departmentId = o.departmentId;
    if (typeof o.year === 'number') q.year = o.year;
    if (typeof o.month === 'number') q.month = o.month;
    if (typeof o.warehouseId === 'string') q.warehouseId = o.warehouseId;
    if (typeof o.pipelineId === 'string') q.pipelineId = o.pipelineId;
    if (typeof o.projectId === 'string') q.projectId = o.projectId;
    if (typeof o.status === 'string') q.status = o.status;
    return q;
  }

  // --------------------------------------------------------------------------- executive dashboard (RPT-01)

  async getDashboard(ctx: RequestContext, q: DashboardQueryDto) {
    this.assertDateRange(q.from, q.to);
    const branchScope = this.resolveBranchScope(ctx.branchIds, q.branchId);
    const key = [
      ctx.companyId,
      branchScope ? [...branchScope].sort().join(',') : '*',
      q.departmentId ?? '',
      q.from ?? '',
      q.to ?? '',
    ].join('|');
    if (q.refresh) this.dashboardCache.delete(key);
    return this.dashboardCache.getOrLoad(key, () => this.computeDashboard(ctx, q, branchScope));
  }

  private async computeDashboard(ctx: RequestContext, q: DashboardQueryDto, branchScope: string[] | null) {
    // Read-only: run without a transaction so the ~20 aggregate queries below execute in parallel on pooled connections.
    return this.prisma.withTenantRead(toTenant(ctx), async (tx) => {
      const { timezone, baseCurrency, today } = await this.companyInfo(tx, ctx.companyId);
      const range = resolveDefaultRange(today, q.from, q.to);
      this.assertDateRange(range.from, range.to);

      const fromDate = toUtcDate(range.from);
      const toDate = toUtcDate(range.to);
      const todayDate = toUtcDate(today);
      const fromInstant = zonedDayStart(range.from, timezone);
      const toInstantExclusive = zonedDayEndExclusive(range.to, timezone);

      const companyId = ctx.companyId;
      const departmentId = q.departmentId;

      const empWhere: Prisma.EmployeeWhereInput = {
        companyId,
        ...(branchScope ? { branchId: { in: branchScope } } : {}),
        ...(departmentId ? { departmentId } : {}),
      };

      const [hr, crm, inventory, procurement, salesAndPos, finance, projects] = await Promise.all([
        this.dashboardHr(tx, companyId, empWhere, today, todayDate),
        this.dashboardCrm(tx, companyId, branchScope),
        this.dashboardInventory(tx, companyId, branchScope),
        this.dashboardProcurement(tx, companyId, branchScope),
        this.dashboardSalesAndPos(tx, companyId, branchScope, fromDate, toDate, fromInstant, toInstantExclusive),
        this.dashboardFinance(tx, companyId, branchScope, departmentId, fromDate, toDate),
        this.dashboardProjects(tx, companyId, branchScope, departmentId, fromDate, toDate),
      ]);

      return {
        generatedAt: new Date().toISOString(),
        currency: baseCurrency,
        timezone,
        range,
        scope: {
          branchIds: branchScope,
          departmentId: departmentId ?? null,
        },
        hr,
        crm,
        inventory,
        procurement,
        salesAndPos,
        finance,
        projects,
      };
    });
  }

  private async dashboardHr(
    tx: Tx,
    companyId: string,
    empWhere: Prisma.EmployeeWhereInput,
    today: string,
    todayDate: Date,
  ) {
    const [activeEmployees, pendingLeaveRequests, todayRecords] = await Promise.all([
      tx.employee.count({ where: { ...empWhere, status: 'active' } }),
      tx.leaveRequest.count({
        where: { companyId, status: 'pending', employee: empWhere },
      }),
      tx.attendanceRecord.groupBy({
        by: ['status'],
        where: { companyId, date: todayDate, employee: empWhere },
        _count: { _all: true },
      }),
    ]);

    const breakdown = {
      date: today,
      total: 0,
      present: 0,
      late: 0,
      halfDay: 0,
      onLeave: 0,
      absent: 0,
      holiday: 0,
      weekend: 0,
    };
    for (const g of todayRecords) {
      const c = g._count._all;
      breakdown.total += c;
      if (g.status === 'present') breakdown.present += c;
      else if (g.status === 'late') breakdown.late += c;
      else if (g.status === 'half_day') breakdown.halfDay += c;
      else if (g.status === 'on_leave') breakdown.onLeave += c;
      else if (g.status === 'absent') breakdown.absent += c;
      else if (g.status === 'holiday') breakdown.holiday += c;
      else if (g.status === 'weekend') breakdown.weekend += c;
    }

    return { activeEmployees, pendingLeaveRequests, todayAttendance: breakdown };
  }

  private async dashboardCrm(tx: Tx, companyId: string, branchScope: string[] | null) {
    const branchFilter = branchScope ? { branchId: { in: branchScope } } : {};
    const [openLeads, openOpps, openSupportTickets] = await Promise.all([
      tx.crmLead.count({
        where: { companyId, status: { in: OPEN_LEAD_STATUSES }, ...branchFilter },
      }),
      tx.crmOpportunity.findMany({
        where: { companyId, status: 'open', ...branchFilter },
        select: { value: true, probability: true },
      }),
      tx.crmTicket.count({
        where: { companyId, status: { in: OPEN_TICKET_STATUSES }, ...branchFilter },
      }),
    ]);

    let pipelineValue = ZERO;
    let weightedForecast = ZERO;
    const hundred = new Prisma.Decimal(100);
    for (const opp of openOpps) {
      pipelineValue = pipelineValue.add(opp.value);
      weightedForecast = weightedForecast.add(opp.value.mul(opp.probability).div(hundred));
    }

    return {
      openLeads,
      openOpportunities: openOpps.length,
      openPipelineValue: decStr(pipelineValue),
      weightedForecast: decStr(weightedForecast),
      openSupportTickets,
    };
  }

  private async dashboardInventory(tx: Tx, companyId: string, branchScope: string[] | null) {
    const warehouseFilter: Prisma.WarehouseWhereInput = branchScope
      ? { branchId: { in: branchScope } }
      : {};

    const [totalProducts, totalVariants, balances, reorderLevels] = await Promise.all([
      tx.product.count({ where: { companyId, isActive: true, deletedAt: null } }),
      tx.productVariant.count({ where: { companyId, isActive: true, deletedAt: null } }),
      tx.stockBalance.findMany({
        where: { companyId, ...(branchScope ? { warehouse: warehouseFilter } : {}) },
        select: { variantId: true, warehouseId: true, qtyOnHand: true, avgCost: true },
      }),
      tx.reorderLevel.findMany({
        where: { companyId, ...(branchScope ? { warehouse: warehouseFilter } : {}) },
        select: { variantId: true, warehouseId: true, reorderLevel: true },
      }),
    ]);

    let totalValuation = ZERO;
    const onHandByKey = new Map<string, Prisma.Decimal>();
    for (const b of balances) {
      totalValuation = totalValuation.add(b.qtyOnHand.mul(b.avgCost));
      onHandByKey.set(`${b.variantId}|${b.warehouseId}`, b.qtyOnHand);
    }

    let lowStockItems = 0;
    for (const r of reorderLevels) {
      const qty = onHandByKey.get(`${r.variantId}|${r.warehouseId}`) ?? ZERO;
      if (qty.lte(r.reorderLevel)) lowStockItems++;
    }

    return {
      totalProducts,
      totalVariants,
      totalValuation: decStr(totalValuation),
      lowStockItems,
    };
  }

  private async dashboardProcurement(tx: Tx, companyId: string, branchScope: string[] | null) {
    const branchFilter = branchScope ? { branchId: { in: branchScope } } : {};
    const [openPoAgg, pendingRequisitions] = await Promise.all([
      tx.purchaseOrder.aggregate({
        where: { companyId, status: { in: OPEN_PO_STATUSES }, ...branchFilter },
        _count: { _all: true },
        _sum: { totalAmount: true },
      }),
      tx.purchaseRequisition.count({
        where: { companyId, status: 'pending_approval', ...branchFilter },
      }),
    ]);

    return {
      openPurchaseOrders: openPoAgg._count._all,
      openPurchaseOrdersValue: decStr(openPoAgg._sum.totalAmount),
      pendingRequisitions,
    };
  }

  private async dashboardSalesAndPos(
    tx: Tx,
    companyId: string,
    branchScope: string[] | null,
    fromDate: Date,
    toDate: Date,
    fromInstant: Date,
    toInstantExclusive: Date,
  ) {
    const branchFilter = branchScope ? { branchId: { in: branchScope } } : {};
    const [invAgg, posAgg] = await Promise.all([
      tx.salesInvoice.aggregate({
        where: {
          companyId,
          status: { in: REVENUE_INVOICE_STATUSES },
          invoiceDate: { gte: fromDate, lte: toDate },
          ...branchFilter,
        },
        _count: { _all: true },
        _sum: { totalAmount: true },
      }),
      tx.posSale.aggregate({
        where: {
          companyId,
          status: { in: COMPLETED_POS_STATUSES },
          soldAt: { gte: fromInstant, lt: toInstantExclusive },
          ...branchFilter,
        },
        _count: { _all: true },
        _sum: { totalAmount: true },
      }),
    ]);

    const salesTotal = invAgg._sum.totalAmount ?? ZERO;
    const posTotal = posAgg._sum.totalAmount ?? ZERO;

    return {
      salesInvoicesCount: invAgg._count._all,
      salesInvoicesTotal: decStr(salesTotal),
      posSalesCount: posAgg._count._all,
      posSalesTotal: decStr(posTotal),
      combinedSalesTotal: decStr(salesTotal.add(posTotal)),
    };
  }

  private async dashboardFinance(
    tx: Tx,
    companyId: string,
    branchScope: string[] | null,
    departmentId: string | undefined,
    fromDate: Date,
    toDate: Date,
  ) {
    const lineDimFilter: Prisma.JournalLineWhereInput = {
      ...(branchScope ? { branchId: { in: branchScope } } : {}),
      ...(departmentId ? { departmentId } : {}),
    };
    const hasLineDim = Boolean(branchScope || departmentId);

    const [postedJournalsCount, cashAgg, openSubledgerDocs] = await Promise.all([
      tx.journalEntry.count({
        where: {
          companyId,
          status: 'posted',
          entryDate: { gte: fromDate, lte: toDate },
          ...(hasLineDim ? { lines: { some: lineDimFilter } } : {}),
        },
      }),
      tx.journalLine.aggregate({
        where: {
          companyId,
          account: { isCash: true },
          entry: { status: { in: POSTED_JOURNAL_STATUSES } },
          ...lineDimFilter,
        },
        _sum: { debit: true, credit: true },
      }),
      tx.finSubledgerDoc.findMany({
        where: { companyId, status: { in: ['open', 'partial'] } },
        select: { ledger: true, kind: true, amount: true, allocated: true },
      }),
    ]);

    const cashDebit = cashAgg._sum.debit ?? ZERO;
    const cashCredit = cashAgg._sum.credit ?? ZERO;
    const cashBalance = cashDebit.sub(cashCredit);

    let arOpenTotal = ZERO;
    let apOpenTotal = ZERO;
    for (const d of openSubledgerDocs) {
      const openAmt = d.amount.sub(d.allocated);
      if (d.ledger === 'ar') {
        arOpenTotal = d.kind === 'credit_note' ? arOpenTotal.sub(openAmt) : arOpenTotal.add(openAmt);
      } else if (d.ledger === 'ap') {
        apOpenTotal = d.kind === 'debit_note' ? apOpenTotal.sub(openAmt) : apOpenTotal.add(openAmt);
      }
    }

    return {
      postedJournalsCount,
      cashBalance: decStr(cashBalance),
      arOpenTotal: decStr(arOpenTotal),
      apOpenTotal: decStr(apOpenTotal),
    };
  }

  private async dashboardProjects(
    tx: Tx,
    companyId: string,
    branchScope: string[] | null,
    departmentId: string | undefined,
    fromDate: Date,
    toDate: Date,
  ) {
    const projectWhere: Prisma.ProjectWhereInput = {
      companyId,
      ...(branchScope ? { branchId: { in: branchScope } } : {}),
    };

    const [activeProjects, hoursAgg] = await Promise.all([
      tx.project.count({ where: { ...projectWhere, status: 'active' } }),
      tx.timeEntry.aggregate({
        where: {
          companyId,
          workDate: { gte: fromDate, lte: toDate },
          ...(branchScope ? { project: { branchId: { in: branchScope } } } : {}),
          ...(departmentId ? { employee: { departmentId } } : {}),
        },
        _sum: { hours: true },
      }),
    ]);

    return {
      activeProjects,
      loggedHours: decStr(hoursAgg._sum.hours),
    };
  }

  // --------------------------------------------------------------------------- tabular reports (RPT-02, RPT-03)

  async runReport(ctx: RequestContext, rawType: string, q: ReportQueryDto): Promise<TabularReportResult> {
    const reportType = this.assertReportType(rawType);
    this.assertDateRange(q.from, q.to);
    const branchScope = this.resolveBranchScope(ctx.branchIds, q.branchId);

    return this.prisma.withTenant(toTenant(ctx), (tx) =>
      this.executeReportInTx(tx, ctx.companyId, reportType, q, branchScope),
    );
  }

  async exportReport(
    ctx: RequestContext,
    meta: RequestMetadata,
    rawType: string,
    q: ExportReportQueryDto,
  ): Promise<ExportReportResult> {
    const reportType = this.assertReportType(rawType);
    this.assertDateRange(q.from, q.to);
    const format: ReportFormat = q.format ?? 'csv';
    const branchScope = this.resolveBranchScope(ctx.branchIds, q.branchId);
    const filters = this.cleanFilters(q);

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const { today } = await this.companyInfo(tx, ctx.companyId);
      const report = await this.executeReportInTx(tx, ctx.companyId, reportType, q, branchScope);

      const execution = await tx.reportExecution.create({
        data: {
          companyId: ctx.companyId,
          scheduledReportId: null,
          reportType,
          format,
          filters: filters as Prisma.InputJsonValue,
          status: 'completed',
          rowCount: report.rows.length,
          executedBy: ctx.userId,
        },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'reporting',
          action: 'export',
          entityType: 'report_execution',
          entityId: execution.id,
          after: {
            reportType,
            format,
            rowCount: report.rows.length,
            filters,
          },
        }),
      );

      const filename = safeReportFilename(reportType, format, today);
      if (format === 'json') {
        return {
          executionId: execution.id,
          filename,
          contentType: 'application/json; charset=utf-8',
          body: JSON.stringify(report, null, 2),
          rowCount: report.rows.length,
        };
      }

      return {
        executionId: execution.id,
        filename,
        contentType: 'text/csv; charset=utf-8',
        body: serializeCsv(report.columns, report.rows),
        rowCount: report.rows.length,
      };
    });
  }

  private async executeReportInTx(
    tx: Tx,
    companyId: string,
    reportType: ReportType,
    q: ReportQueryDto,
    branchScope: string[] | null,
  ): Promise<TabularReportResult> {
    const { timezone, today } = await this.companyInfo(tx, companyId);
    const generatedAt = new Date().toISOString();
    const filters = this.cleanFilters(q);

    switch (reportType) {
      case 'hr_headcount':
        return this.reportHrHeadcount(tx, companyId, q, branchScope, generatedAt, filters);
      case 'attendance_monthly':
        return this.reportAttendanceMonthly(tx, companyId, q, branchScope, today, generatedAt, filters);
      case 'payroll_summary':
        return this.reportPayrollSummary(tx, companyId, q, branchScope, generatedAt, filters);
      case 'crm_pipeline':
        return this.reportCrmPipeline(tx, companyId, q, branchScope, timezone, generatedAt, filters);
      case 'inventory_valuation':
        return this.reportInventoryValuation(tx, companyId, q, branchScope, generatedAt, filters);
      case 'sales_summary':
        return this.reportSalesSummary(tx, companyId, q, branchScope, generatedAt, filters);
      case 'pos_daily':
        return this.reportPosDaily(tx, companyId, q, branchScope, timezone, today, generatedAt, filters);
      case 'finance_trial_balance':
        return this.reportFinanceTrialBalance(tx, companyId, q, branchScope, today, generatedAt, filters);
      case 'project_costs':
        return this.reportProjectCosts(tx, companyId, q, branchScope, generatedAt, filters);
    }
  }

  private async reportHrHeadcount(
    tx: Tx,
    companyId: string,
    q: ReportQueryDto,
    branchScope: string[] | null,
    generatedAt: string,
    filters: Record<string, unknown>,
  ): Promise<TabularReportResult> {
    const columns = [
      'employeeNo',
      'fullName',
      'status',
      'employmentType',
      'departmentCode',
      'departmentName',
      'branchCode',
      'branchName',
      'designationName',
      'hireDate',
      'terminationDate',
    ] as const;

    const employees = await tx.employee.findMany({
      where: {
        companyId,
        ...(branchScope ? { branchId: { in: branchScope } } : {}),
        ...(q.departmentId ? { departmentId: q.departmentId } : {}),
        ...(q.status ? { status: q.status } : {}),
      },
      include: {
        department: { select: { code: true, name: true } },
        branch: { select: { code: true, name: true } },
        designation: { select: { name: true } },
      },
      orderBy: { employeeNo: 'asc' },
      take: MAX_REPORT_ROWS,
    });

    const byStatus: Record<string, number> = {};
    let activeEmployees = 0;

    const rows = employees.map((e) => {
      byStatus[e.status] = (byStatus[e.status] ?? 0) + 1;
      if (LIVE_EMPLOYEE_STATUSES.includes(e.status)) activeEmployees++;
      return {
        employeeNo: e.employeeNo,
        fullName: `${e.firstName} ${e.lastName}`,
        status: e.status,
        employmentType: e.employmentType,
        departmentCode: e.department.code,
        departmentName: e.department.name,
        branchCode: e.branch.code,
        branchName: e.branch.name,
        designationName: e.designation.name,
        hireDate: toIsoDate(e.hireDate),
        terminationDate: e.terminationDate ? toIsoDate(e.terminationDate) : '',
      };
    });

    return {
      reportType: 'hr_headcount',
      generatedAt,
      filters,
      columns,
      rows,
      summary: {
        totalEmployees: rows.length,
        activeEmployees,
        byStatus,
      },
    };
  }

  private async reportAttendanceMonthly(
    tx: Tx,
    companyId: string,
    q: ReportQueryDto,
    branchScope: string[] | null,
    today: string,
    generatedAt: string,
    filters: Record<string, unknown>,
  ): Promise<TabularReportResult> {
    const columns = [
      'employeeNo',
      'fullName',
      'departmentName',
      'branchName',
      'presentDays',
      'lateDays',
      'halfDays',
      'onLeaveDays',
      'absentDays',
      'holidayDays',
      'weekendDays',
      'workedMinutes',
      'lateMinutes',
      'earlyLeaveMinutes',
      'overtimeMinutes',
    ] as const;

    let range: { from: string; to: string };
    if (q.from || q.to) {
      range = resolveDefaultRange(today, q.from, q.to);
    } else {
      const year = q.year ?? Number(today.slice(0, 4));
      const month = q.month ?? Number(today.slice(5, 7));
      range = monthBounds(year, month);
    }
    this.assertDateRange(range.from, range.to);

    const employees = await tx.employee.findMany({
      where: {
        companyId,
        ...(branchScope ? { branchId: { in: branchScope } } : {}),
        ...(q.departmentId ? { departmentId: q.departmentId } : {}),
      },
      include: {
        department: { select: { name: true } },
        branch: { select: { name: true } },
      },
      orderBy: { employeeNo: 'asc' },
      take: MAX_REPORT_ROWS,
    });

    const empIds = employees.map((e) => e.id);
    const records =
      empIds.length === 0
        ? []
        : await tx.attendanceRecord.findMany({
            where: {
              companyId,
              employeeId: { in: empIds },
              date: { gte: toUtcDate(range.from), lte: toUtcDate(range.to) },
            },
            select: {
              employeeId: true,
              status: true,
              workedMinutes: true,
              lateMinutes: true,
              earlyLeaveMinutes: true,
              overtimeMinutes: true,
            },
          });

    const accByEmp = new Map<
      string,
      {
        presentDays: number;
        lateDays: number;
        halfDays: number;
        onLeaveDays: number;
        absentDays: number;
        holidayDays: number;
        weekendDays: number;
        workedMinutes: number;
        lateMinutes: number;
        earlyLeaveMinutes: number;
        overtimeMinutes: number;
      }
    >();

    for (const r of records) {
      let a = accByEmp.get(r.employeeId);
      if (!a) {
        a = {
          presentDays: 0,
          lateDays: 0,
          halfDays: 0,
          onLeaveDays: 0,
          absentDays: 0,
          holidayDays: 0,
          weekendDays: 0,
          workedMinutes: 0,
          lateMinutes: 0,
          earlyLeaveMinutes: 0,
          overtimeMinutes: 0,
        };
        accByEmp.set(r.employeeId, a);
      }
      if (r.status === 'present') a.presentDays++;
      else if (r.status === 'late') a.lateDays++;
      else if (r.status === 'half_day') a.halfDays++;
      else if (r.status === 'on_leave') a.onLeaveDays++;
      else if (r.status === 'absent') a.absentDays++;
      else if (r.status === 'holiday') a.holidayDays++;
      else if (r.status === 'weekend') a.weekendDays++;
      a.workedMinutes += r.workedMinutes;
      a.lateMinutes += r.lateMinutes;
      a.earlyLeaveMinutes += r.earlyLeaveMinutes;
      a.overtimeMinutes += r.overtimeMinutes;
    }

    let totalWorkedMinutes = 0;
    let totalLateMinutes = 0;
    let totalOvertimeMinutes = 0;

    const rows = employees.map((e) => {
      const a = accByEmp.get(e.id) ?? {
        presentDays: 0,
        lateDays: 0,
        halfDays: 0,
        onLeaveDays: 0,
        absentDays: 0,
        holidayDays: 0,
        weekendDays: 0,
        workedMinutes: 0,
        lateMinutes: 0,
        earlyLeaveMinutes: 0,
        overtimeMinutes: 0,
      };
      totalWorkedMinutes += a.workedMinutes;
      totalLateMinutes += a.lateMinutes;
      totalOvertimeMinutes += a.overtimeMinutes;
      return {
        employeeNo: e.employeeNo,
        fullName: `${e.firstName} ${e.lastName}`,
        departmentName: e.department.name,
        branchName: e.branch.name,
        ...a,
      };
    });

    return {
      reportType: 'attendance_monthly',
      generatedAt,
      filters: { ...filters, from: range.from, to: range.to },
      columns,
      rows,
      summary: {
        from: range.from,
        to: range.to,
        employeesCount: rows.length,
        totalWorkedMinutes,
        totalLateMinutes,
        totalOvertimeMinutes,
      },
    };
  }

  private async reportPayrollSummary(
    tx: Tx,
    companyId: string,
    q: ReportQueryDto,
    branchScope: string[] | null,
    generatedAt: string,
    filters: Record<string, unknown>,
  ): Promise<TabularReportResult> {
    const columns = [
      'runNo',
      'year',
      'month',
      'payDate',
      'runStatus',
      'currency',
      'payslipNo',
      'employeeNo',
      'employeeName',
      'departmentName',
      'branchName',
      'basicSalary',
      'overtimePay',
      'bonusPay',
      'grossPay',
      'totalDeductions',
      'netPay',
      'employerContrib',
    ] as const;

    const employees = await tx.employee.findMany({
      where: {
        companyId,
        ...(branchScope ? { branchId: { in: branchScope } } : {}),
        ...(q.departmentId ? { departmentId: q.departmentId } : {}),
      },
      include: {
        department: { select: { name: true } },
        branch: { select: { name: true } },
      },
    });
    const empById = new Map(employees.map((e) => [e.id, e]));
    const empIds = [...empById.keys()];

    const runWhere: Prisma.PayrollRunWhereInput = {
      companyId,
      ...(q.year !== undefined ? { year: q.year } : {}),
      ...(q.month !== undefined ? { month: q.month } : {}),
      ...(q.status ? { status: q.status } : { status: { not: 'cancelled' } }),
      ...(q.from || q.to
        ? {
            payDate: {
              ...(q.from ? { gte: toUtcDate(q.from) } : {}),
              ...(q.to ? { lte: toUtcDate(q.to) } : {}),
            },
          }
        : {}),
    };

    const items =
      empIds.length === 0
        ? []
        : await tx.payrollItem.findMany({
            where: {
              companyId,
              employeeId: { in: empIds },
              run: runWhere,
            },
            include: { run: true },
            orderBy: [{ run: { year: 'desc' } }, { run: { month: 'desc' } }, { payslipNo: 'asc' }],
            take: MAX_REPORT_ROWS,
          });

    let totalGross = ZERO;
    let totalDeductions = ZERO;
    let totalNet = ZERO;
    let totalEmployerContrib = ZERO;

    const rows = items.map((item) => {
      const emp = empById.get(item.employeeId);
      totalGross = totalGross.add(item.grossPay);
      totalDeductions = totalDeductions.add(item.totalDeductions);
      totalNet = totalNet.add(item.netPay);
      totalEmployerContrib = totalEmployerContrib.add(item.employerContrib);
      return {
        runNo: item.run.runNo,
        year: item.run.year,
        month: item.run.month,
        payDate: toIsoDate(item.run.payDate),
        runStatus: item.run.status,
        currency: item.run.currency,
        payslipNo: item.payslipNo,
        employeeNo: emp?.employeeNo ?? '',
        employeeName: emp ? `${emp.firstName} ${emp.lastName}` : '',
        departmentName: emp?.department.name ?? '',
        branchName: emp?.branch.name ?? '',
        basicSalary: decStr(item.basicSalary),
        overtimePay: decStr(item.overtimePay),
        bonusPay: decStr(item.bonusPay),
        grossPay: decStr(item.grossPay),
        totalDeductions: decStr(item.totalDeductions),
        netPay: decStr(item.netPay),
        employerContrib: decStr(item.employerContrib),
      };
    });

    return {
      reportType: 'payroll_summary',
      generatedAt,
      filters,
      columns,
      rows,
      summary: {
        itemCount: rows.length,
        totalGross: decStr(totalGross),
        totalDeductions: decStr(totalDeductions),
        totalNet: decStr(totalNet),
        totalEmployerContrib: decStr(totalEmployerContrib),
      },
    };
  }

  private async reportCrmPipeline(
    tx: Tx,
    companyId: string,
    q: ReportQueryDto,
    branchScope: string[] | null,
    timezone: string,
    generatedAt: string,
    filters: Record<string, unknown>,
  ): Promise<TabularReportResult> {
    const columns = [
      'opportunityId',
      'name',
      'pipelineName',
      'stageName',
      'customerName',
      'status',
      'currency',
      'value',
      'probability',
      'weightedValue',
      'expectedCloseDate',
      'branchId',
    ] as const;

    const opps = await tx.crmOpportunity.findMany({
      where: {
        companyId,
        ...(branchScope ? { branchId: { in: branchScope } } : {}),
        ...(q.pipelineId ? { pipelineId: q.pipelineId } : {}),
        ...(q.status ? { status: q.status } : {}),
        ...(q.from || q.to
          ? {
              createdAt: {
                ...(q.from ? { gte: zonedDayStart(q.from, timezone) } : {}),
                ...(q.to ? { lt: zonedDayEndExclusive(q.to, timezone) } : {}),
              },
            }
          : {}),
      },
      include: {
        pipeline: { select: { name: true } },
        stage: { select: { name: true, position: true } },
        customer: { select: { name: true } },
      },
      orderBy: [{ pipeline: { name: 'asc' } }, { stage: { position: 'asc' } }, { createdAt: 'desc' }],
      take: MAX_REPORT_ROWS,
    });

    const hundred = new Prisma.Decimal(100);
    let totalValue = ZERO;
    let totalWeightedValue = ZERO;

    const rows = opps.map((o) => {
      const weighted = o.value.mul(o.probability).div(hundred);
      totalValue = totalValue.add(o.value);
      totalWeightedValue = totalWeightedValue.add(weighted);
      return {
        opportunityId: o.id,
        name: o.name,
        pipelineName: o.pipeline.name,
        stageName: o.stage.name,
        customerName: o.customer?.name ?? '',
        status: o.status,
        currency: o.currency ?? '',
        value: decStr(o.value),
        probability: decStr(o.probability),
        weightedValue: decStr(weighted),
        expectedCloseDate: o.expectedCloseDate ? toIsoDate(o.expectedCloseDate) : '',
        branchId: o.branchId ?? '',
      };
    });

    return {
      reportType: 'crm_pipeline',
      generatedAt,
      filters,
      columns,
      rows,
      summary: {
        opportunityCount: rows.length,
        totalValue: decStr(totalValue),
        totalWeightedValue: decStr(totalWeightedValue),
      },
    };
  }

  private async reportInventoryValuation(
    tx: Tx,
    companyId: string,
    q: ReportQueryDto,
    branchScope: string[] | null,
    generatedAt: string,
    filters: Record<string, unknown>,
  ): Promise<TabularReportResult> {
    const columns = [
      'sku',
      'productCode',
      'productName',
      'variantName',
      'categoryName',
      'warehouseCode',
      'warehouseName',
      'qtyOnHand',
      'qtyReserved',
      'qtyAvailable',
      'avgCost',
      'totalValue',
    ] as const;

    const balances = await tx.stockBalance.findMany({
      where: {
        companyId,
        ...(q.warehouseId ? { warehouseId: q.warehouseId } : {}),
        ...(branchScope ? { warehouse: { branchId: { in: branchScope } } } : {}),
      },
      include: {
        variant: {
          select: {
            sku: true,
            name: true,
            product: {
              select: {
                code: true,
                name: true,
                category: { select: { name: true } },
              },
            },
          },
        },
        warehouse: { select: { code: true, name: true } },
      },
      orderBy: [{ warehouse: { code: 'asc' } }, { variant: { sku: 'asc' } }],
      take: MAX_REPORT_ROWS,
    });

    let totalQtyOnHand = ZERO;
    let totalValuation = ZERO;

    const rows = balances.map((b) => {
      const qtyAvailable = b.qtyOnHand.sub(b.qtyReserved);
      const totalValue = b.qtyOnHand.mul(b.avgCost);
      totalQtyOnHand = totalQtyOnHand.add(b.qtyOnHand);
      totalValuation = totalValuation.add(totalValue);
      return {
        sku: b.variant.sku,
        productCode: b.variant.product.code,
        productName: b.variant.product.name,
        variantName: b.variant.name,
        categoryName: b.variant.product.category?.name ?? '',
        warehouseCode: b.warehouse.code,
        warehouseName: b.warehouse.name,
        qtyOnHand: decStr(b.qtyOnHand, 4),
        qtyReserved: decStr(b.qtyReserved, 4),
        qtyAvailable: decStr(qtyAvailable, 4),
        avgCost: decStr(b.avgCost),
        totalValue: decStr(totalValue),
      };
    });

    return {
      reportType: 'inventory_valuation',
      generatedAt,
      filters,
      columns,
      rows,
      summary: {
        lineCount: rows.length,
        totalQtyOnHand: decStr(totalQtyOnHand, 4),
        totalValuation: decStr(totalValuation),
      },
    };
  }

  private async reportSalesSummary(
    tx: Tx,
    companyId: string,
    q: ReportQueryDto,
    branchScope: string[] | null,
    generatedAt: string,
    filters: Record<string, unknown>,
  ): Promise<TabularReportResult> {
    const columns = [
      'invoiceNo',
      'invoiceDate',
      'dueDate',
      'customerCode',
      'customerName',
      'status',
      'currency',
      'subtotal',
      'discountAmount',
      'taxAmount',
      'totalAmount',
      'paidAmount',
      'balanceDue',
    ] as const;

    const invoices = await tx.salesInvoice.findMany({
      where: {
        companyId,
        ...(branchScope ? { branchId: { in: branchScope } } : {}),
        ...(q.status ? { status: q.status } : { status: { not: 'voided' } }),
        ...(q.from || q.to
          ? {
              invoiceDate: {
                ...(q.from ? { gte: toUtcDate(q.from) } : {}),
                ...(q.to ? { lte: toUtcDate(q.to) } : {}),
              },
            }
          : {}),
      },
      orderBy: [{ invoiceDate: 'desc' }, { invoiceNo: 'asc' }],
      take: MAX_REPORT_ROWS,
    });

    const customerIds = [...new Set(invoices.map((i) => i.customerId))];
    const customers =
      customerIds.length === 0
        ? []
        : await tx.crmCustomer.findMany({
            where: { companyId, id: { in: customerIds } },
            select: { id: true, customerCode: true, name: true },
          });
    const custById = new Map(customers.map((c) => [c.id, c]));

    let totalSubtotal = ZERO;
    let totalTax = ZERO;
    let totalAmount = ZERO;
    let totalPaid = ZERO;
    let totalOutstanding = ZERO;

    const rows = invoices.map((inv) => {
      const cust = custById.get(inv.customerId);
      const balanceDue = inv.totalAmount.sub(inv.paidAmount);
      totalSubtotal = totalSubtotal.add(inv.subtotal);
      totalTax = totalTax.add(inv.taxAmount);
      totalAmount = totalAmount.add(inv.totalAmount);
      totalPaid = totalPaid.add(inv.paidAmount);
      totalOutstanding = totalOutstanding.add(balanceDue);
      return {
        invoiceNo: inv.invoiceNo,
        invoiceDate: toIsoDate(inv.invoiceDate),
        dueDate: toIsoDate(inv.dueDate),
        customerCode: cust?.customerCode ?? '',
        customerName: cust?.name ?? '',
        status: inv.status,
        currency: inv.currency,
        subtotal: decStr(inv.subtotal),
        discountAmount: decStr(inv.discountAmount),
        taxAmount: decStr(inv.taxAmount),
        totalAmount: decStr(inv.totalAmount),
        paidAmount: decStr(inv.paidAmount),
        balanceDue: decStr(balanceDue),
      };
    });

    return {
      reportType: 'sales_summary',
      generatedAt,
      filters,
      columns,
      rows,
      summary: {
        invoiceCount: rows.length,
        totalSubtotal: decStr(totalSubtotal),
        totalTax: decStr(totalTax),
        totalAmount: decStr(totalAmount),
        totalPaid: decStr(totalPaid),
        totalOutstanding: decStr(totalOutstanding),
      },
    };
  }

  private async reportPosDaily(
    tx: Tx,
    companyId: string,
    q: ReportQueryDto,
    branchScope: string[] | null,
    timezone: string,
    today: string,
    generatedAt: string,
    filters: Record<string, unknown>,
  ): Promise<TabularReportResult> {
    const columns = [
      'date',
      'branchCode',
      'branchName',
      'salesCount',
      'subtotal',
      'discountAmount',
      'taxAmount',
      'totalAmount',
      'cogsAmount',
      'grossProfit',
    ] as const;

    const range = resolveDefaultRange(today, q.from, q.to);
    this.assertDateRange(range.from, range.to);

    const sales = await tx.posSale.findMany({
      where: {
        companyId,
        ...(branchScope ? { branchId: { in: branchScope } } : {}),
        ...(q.status ? { status: q.status } : { status: { in: COMPLETED_POS_STATUSES } }),
        soldAt: {
          gte: zonedDayStart(range.from, timezone),
          lt: zonedDayEndExclusive(range.to, timezone),
        },
      },
      select: {
        branchId: true,
        soldAt: true,
        subtotal: true,
        discountAmount: true,
        taxAmount: true,
        totalAmount: true,
        cogsAmount: true,
      },
      orderBy: { soldAt: 'asc' },
      take: MAX_REPORT_ROWS,
    });

    const branchIds = [...new Set(sales.map((s) => s.branchId))];
    const branches =
      branchIds.length === 0
        ? []
        : await tx.branch.findMany({
            where: { companyId, id: { in: branchIds } },
            select: { id: true, code: true, name: true },
          });
    const branchById = new Map(branches.map((b) => [b.id, b]));

    const buckets = new Map<
      string,
      {
        date: string;
        branchId: string;
        salesCount: number;
        subtotal: Prisma.Decimal;
        discountAmount: Prisma.Decimal;
        taxAmount: Prisma.Decimal;
        totalAmount: Prisma.Decimal;
        cogsAmount: Prisma.Decimal;
      }
    >();

    for (const s of sales) {
      const day = localIsoDate(s.soldAt, timezone);
      const key = `${day}|${s.branchId}`;
      let b = buckets.get(key);
      if (!b) {
        b = {
          date: day,
          branchId: s.branchId,
          salesCount: 0,
          subtotal: ZERO,
          discountAmount: ZERO,
          taxAmount: ZERO,
          totalAmount: ZERO,
          cogsAmount: ZERO,
        };
        buckets.set(key, b);
      }
      b.salesCount++;
      b.subtotal = b.subtotal.add(s.subtotal);
      b.discountAmount = b.discountAmount.add(s.discountAmount);
      b.taxAmount = b.taxAmount.add(s.taxAmount);
      b.totalAmount = b.totalAmount.add(s.totalAmount);
      b.cogsAmount = b.cogsAmount.add(s.cogsAmount);
    }

    let totalSalesCount = 0;
    let totalAmount = ZERO;
    let totalCogs = ZERO;
    let totalGrossProfit = ZERO;

    const sortedKeys = [...buckets.keys()].sort();
    const rows = sortedKeys.map((k) => {
      const b = buckets.get(k)!;
      const br = branchById.get(b.branchId);
      const grossProfit = b.subtotal.sub(b.discountAmount).sub(b.cogsAmount);
      totalSalesCount += b.salesCount;
      totalAmount = totalAmount.add(b.totalAmount);
      totalCogs = totalCogs.add(b.cogsAmount);
      totalGrossProfit = totalGrossProfit.add(grossProfit);
      return {
        date: b.date,
        branchCode: br?.code ?? '',
        branchName: br?.name ?? '',
        salesCount: b.salesCount,
        subtotal: decStr(b.subtotal),
        discountAmount: decStr(b.discountAmount),
        taxAmount: decStr(b.taxAmount),
        totalAmount: decStr(b.totalAmount),
        cogsAmount: decStr(b.cogsAmount),
        grossProfit: decStr(grossProfit),
      };
    });

    return {
      reportType: 'pos_daily',
      generatedAt,
      filters: { ...filters, from: range.from, to: range.to },
      columns,
      rows,
      summary: {
        daysCount: rows.length,
        totalSalesCount,
        totalAmount: decStr(totalAmount),
        totalCogs: decStr(totalCogs),
        totalGrossProfit: decStr(totalGrossProfit),
      },
    };
  }

  private async reportFinanceTrialBalance(
    tx: Tx,
    companyId: string,
    q: ReportQueryDto,
    branchScope: string[] | null,
    today: string,
    generatedAt: string,
    filters: Record<string, unknown>,
  ): Promise<TabularReportResult> {
    const columns = [
      'accountCode',
      'accountName',
      'accountType',
      'normalBalance',
      'debit',
      'credit',
      'netBalance',
    ] as const;

    const entryDateFilter: Prisma.DateTimeFilter =
      q.from || q.to
        ? {
            ...(q.from ? { gte: toUtcDate(q.from) } : {}),
            ...(q.to ? { lte: toUtcDate(q.to) } : {}),
          }
        : { lte: toUtcDate(today) };

    const [accounts, grouped] = await Promise.all([
      tx.glAccount.findMany({
        where: { companyId },
        orderBy: { code: 'asc' },
      }),
      tx.journalLine.groupBy({
        by: ['accountId'],
        where: {
          companyId,
          ...(branchScope ? { branchId: { in: branchScope } } : {}),
          ...(q.departmentId ? { departmentId: q.departmentId } : {}),
          entry: {
            status: { in: POSTED_JOURNAL_STATUSES },
            entryDate: entryDateFilter,
          },
        },
        _sum: { debit: true, credit: true },
      }),
    ]);

    const sums = new Map<string, { debit: Prisma.Decimal; credit: Prisma.Decimal }>();
    for (const g of grouped) {
      sums.set(g.accountId, {
        debit: g._sum.debit ?? ZERO,
        credit: g._sum.credit ?? ZERO,
      });
    }

    let totalDebit = ZERO;
    let totalCredit = ZERO;
    const rows: Record<string, unknown>[] = [];

    for (const a of accounts) {
      const s = sums.get(a.id);
      const debit = s?.debit ?? ZERO;
      const credit = s?.credit ?? ZERO;
      if (debit.equals(ZERO) && credit.equals(ZERO)) continue;
      const net = a.normalBalance === 'debit' ? debit.sub(credit) : credit.sub(debit);
      totalDebit = totalDebit.add(debit);
      totalCredit = totalCredit.add(credit);
      rows.push({
        accountCode: a.code,
        accountName: a.name,
        accountType: a.type,
        normalBalance: a.normalBalance,
        debit: decStr(debit),
        credit: decStr(credit),
        netBalance: decStr(net),
      });
    }

    return {
      reportType: 'finance_trial_balance',
      generatedAt,
      filters,
      columns,
      rows,
      summary: {
        accountCount: rows.length,
        totalDebit: decStr(totalDebit),
        totalCredit: decStr(totalCredit),
        isBalanced: totalDebit.equals(totalCredit),
      },
    };
  }

  private async reportProjectCosts(
    tx: Tx,
    companyId: string,
    q: ReportQueryDto,
    branchScope: string[] | null,
    generatedAt: string,
    filters: Record<string, unknown>,
  ): Promise<TabularReportResult> {
    const columns = [
      'projectNo',
      'projectName',
      'clientName',
      'status',
      'branchName',
      'budgetHours',
      'loggedHours',
      'budgetAmount',
      'labourCost',
      'expenseCost',
      'totalActualCost',
      'variance',
    ] as const;

    const projects = await tx.project.findMany({
      where: {
        companyId,
        ...(branchScope ? { branchId: { in: branchScope } } : {}),
        ...(q.projectId ? { id: q.projectId } : {}),
        ...(q.status ? { status: q.status } : {}),
      },
      include: {
        branch: { select: { name: true } },
        budgetLines: { select: { amount: true } },
      },
      orderBy: { projectNo: 'asc' },
      take: MAX_REPORT_ROWS,
    });

    const projectIds = projects.map((p) => p.id);
    const dateFilter: Prisma.DateTimeFilter | undefined =
      q.from || q.to
        ? {
            ...(q.from ? { gte: toUtcDate(q.from) } : {}),
            ...(q.to ? { lte: toUtcDate(q.to) } : {}),
          }
        : undefined;

    const [costEntries, timeEntries] =
      projectIds.length === 0
        ? [[], []]
        : await Promise.all([
            tx.projectCostEntry.findMany({
              where: {
                companyId,
                projectId: { in: projectIds },
                ...(dateFilter ? { effectiveDate: dateFilter } : {}),
              },
              select: { projectId: true, category: true, amount: true },
            }),
            tx.timeEntry.findMany({
              where: {
                companyId,
                projectId: { in: projectIds },
                ...(dateFilter ? { workDate: dateFilter } : {}),
              },
              select: { projectId: true, hours: true },
            }),
          ]);

    const costByProject = new Map<string, { labour: Prisma.Decimal; expense: Prisma.Decimal }>();
    for (const ce of costEntries) {
      let c = costByProject.get(ce.projectId);
      if (!c) {
        c = { labour: ZERO, expense: ZERO };
        costByProject.set(ce.projectId, c);
      }
      if (ce.category === 'labour') c.labour = c.labour.add(ce.amount);
      else c.expense = c.expense.add(ce.amount);
    }

    const hoursByProject = new Map<string, Prisma.Decimal>();
    for (const te of timeEntries) {
      hoursByProject.set(te.projectId, (hoursByProject.get(te.projectId) ?? ZERO).add(te.hours));
    }

    let totalBudget = ZERO;
    let totalActualCost = ZERO;
    let totalVariance = ZERO;
    let totalLoggedHours = ZERO;

    const rows = projects.map((p) => {
      const budgetAmount = sumDecimals(p.budgetLines.map((b) => b.amount));
      const costs = costByProject.get(p.id) ?? { labour: ZERO, expense: ZERO };
      const actualCost = costs.labour.add(costs.expense);
      const variance = budgetAmount.sub(actualCost);
      const loggedHours = hoursByProject.get(p.id) ?? ZERO;

      totalBudget = totalBudget.add(budgetAmount);
      totalActualCost = totalActualCost.add(actualCost);
      totalVariance = totalVariance.add(variance);
      totalLoggedHours = totalLoggedHours.add(loggedHours);

      return {
        projectNo: p.projectNo,
        projectName: p.name,
        clientName: p.clientName ?? '',
        status: p.status,
        branchName: p.branch?.name ?? '',
        budgetHours: decStr(p.budgetHours),
        loggedHours: decStr(loggedHours),
        budgetAmount: decStr(budgetAmount),
        labourCost: decStr(costs.labour),
        expenseCost: decStr(costs.expense),
        totalActualCost: decStr(actualCost),
        variance: decStr(variance),
      };
    });

    return {
      reportType: 'project_costs',
      generatedAt,
      filters,
      columns,
      rows,
      summary: {
        projectCount: rows.length,
        totalBudget: decStr(totalBudget),
        totalActualCost: decStr(totalActualCost),
        totalVariance: decStr(totalVariance),
        totalLoggedHours: decStr(totalLoggedHours),
      },
    };
  }

  // --------------------------------------------------------------------------- scheduled reports CRUD (RPT-04, RPT-05)

  async listSchedules(ctx: RequestContext, q: ListScheduledReportsDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const where: Prisma.ScheduledReportWhereInput = {
        companyId: ctx.companyId,
        ...(q.reportType ? { reportType: q.reportType } : {}),
        ...(q.isActive !== undefined ? { isActive: q.isActive } : {}),
        ...(q.q ? { name: { contains: q.q.trim() } } : {}),
      };
      const orderBy = buildOrderBy(
        q.sort,
        ['name', 'reportType', 'cadence', 'isActive', 'lastRunAt', 'nextRunAt', 'createdAt'],
        '-createdAt',
      );
      const [items, total] = await Promise.all([
        tx.scheduledReport.findMany({ where, orderBy, ...pageArgs(q) }),
        tx.scheduledReport.count({ where }),
      ]);
      return toPage(items.map(scheduleView), total, q);
    });
  }

  async getSchedule(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const row = await tx.scheduledReport.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!row) throw notFound('Scheduled report');
      return scheduleView(row);
    });
  }

  async createSchedule(ctx: RequestContext, meta: RequestMetadata, dto: CreateScheduledReportDto) {
    const name = dto.name.trim();
    if (name.length < 2) {
      throw new BusinessRuleException('VALIDATION_ERROR', 'Schedule name must be at least 2 characters', 400);
    }
    this.assertDateRange(dto.filters?.from, dto.filters?.to);

    const format: ReportFormat = dto.format ?? 'csv';
    const cadence: ReportCadence = dto.cadence ?? 'weekly';
    const isActive = dto.isActive ?? true;
    const filters = this.cleanFilters(dto.filters);
    const recipients = [...new Set((dto.recipients ?? []).map((r) => r.trim().toLowerCase()))];
    const now = new Date();
    const nextRunAt = isActive ? computeNextRunAt(cadence, now) : null;

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const dup = await tx.scheduledReport.findFirst({
        where: { companyId: ctx.companyId, name },
        select: { id: true },
      });
      if (dup) {
        throw new BusinessRuleException('DUPLICATE_SCHEDULE_NAME', `A scheduled report named "${name}" already exists`, 409);
      }

      const created = await tx.scheduledReport.create({
        data: {
          companyId: ctx.companyId,
          name,
          reportType: dto.reportType,
          format,
          cadence,
          filters: filters as Prisma.InputJsonValue,
          recipients,
          isActive,
          nextRunAt,
          createdBy: ctx.userId,
        },
      });

      const view = scheduleView(created);
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'reporting',
          action: 'create_schedule',
          entityType: 'scheduled_report',
          entityId: created.id,
          after: view,
        }),
      );
      return view;
    });
  }

  async updateSchedule(
    ctx: RequestContext,
    meta: RequestMetadata,
    id: string,
    dto: UpdateScheduledReportDto,
  ) {
    if (dto.filters) {
      this.assertDateRange(dto.filters.from, dto.filters.to);
    }

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const existing = await tx.scheduledReport.findFirst({
        where: { id, companyId: ctx.companyId },
      });
      if (!existing) throw notFound('Scheduled report');
      if (existing.version !== dto.version) throw versionMismatch();

      const nextName = dto.name !== undefined ? dto.name.trim() : existing.name;
      if (nextName.length < 2) {
        throw new BusinessRuleException('VALIDATION_ERROR', 'Schedule name must be at least 2 characters', 400);
      }
      if (nextName !== existing.name) {
        const dup = await tx.scheduledReport.findFirst({
          where: { companyId: ctx.companyId, name: nextName, id: { not: id } },
          select: { id: true },
        });
        if (dup) {
          throw new BusinessRuleException('DUPLICATE_SCHEDULE_NAME', `A scheduled report named "${nextName}" already exists`, 409);
        }
      }

      const nextCadence: ReportCadence = (dto.cadence ?? existing.cadence) as ReportCadence;
      const nextIsActive = dto.isActive !== undefined ? dto.isActive : existing.isActive;
      let nextRunAt = existing.nextRunAt;
      if (!nextIsActive) {
        nextRunAt = null;
      } else if (dto.cadence !== undefined || (!existing.isActive && nextIsActive) || !existing.nextRunAt) {
        nextRunAt = computeNextRunAt(nextCadence, new Date());
      }

      const nextFilters =
        dto.filters !== undefined
          ? (this.cleanFilters(dto.filters) as Prisma.InputJsonValue)
          : (existing.filters as Prisma.InputJsonValue);
      const nextRecipients =
        dto.recipients !== undefined
          ? [...new Set(dto.recipients.map((r) => r.trim().toLowerCase()))]
          : (existing.recipients as Prisma.InputJsonValue);

      const updated = await tx.scheduledReport.updateMany({
        where: { id, companyId: ctx.companyId, version: dto.version },
        data: {
          name: nextName,
          reportType: dto.reportType ?? existing.reportType,
          format: dto.format ?? existing.format,
          cadence: nextCadence,
          filters: nextFilters,
          recipients: nextRecipients,
          isActive: nextIsActive,
          nextRunAt,
          version: { increment: 1 },
        },
      });
      if (updated.count === 0) throw versionMismatch();

      const after = await tx.scheduledReport.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!after) throw notFound('Scheduled report');

      const beforeView = scheduleView(existing);
      const afterView = scheduleView(after);
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'reporting',
          action: 'update_schedule',
          entityType: 'scheduled_report',
          entityId: id,
          before: beforeView,
          after: afterView,
        }),
      );
      return afterView;
    });
  }

  async deleteSchedule(ctx: RequestContext, meta: RequestMetadata, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const existing = await tx.scheduledReport.findFirst({
        where: { id, companyId: ctx.companyId },
      });
      if (!existing) throw notFound('Scheduled report');

      await tx.scheduledReport.delete({ where: { id } });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'reporting',
          action: 'delete_schedule',
          entityType: 'scheduled_report',
          entityId: id,
          before: scheduleView(existing),
        }),
      );
    });
  }

  async runScheduleNow(ctx: RequestContext, meta: RequestMetadata, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const schedule = await tx.scheduledReport.findFirst({
        where: { id, companyId: ctx.companyId },
      });
      if (!schedule) throw notFound('Scheduled report');

      const reportType = this.assertReportType(schedule.reportType);
      const format = schedule.format as ReportFormat;
      const cadence = schedule.cadence as ReportCadence;
      const queryFilters = this.filtersFromJson(schedule.filters);
      this.assertDateRange(queryFilters.from, queryFilters.to);
      const branchScope = this.resolveBranchScope(ctx.branchIds, queryFilters.branchId);

      const report = await this.executeReportInTx(tx, ctx.companyId, reportType, queryFilters, branchScope);
      const now = new Date();
      const nextRunAt = schedule.isActive ? computeNextRunAt(cadence, now) : null;

      const execution = await tx.reportExecution.create({
        data: {
          companyId: ctx.companyId,
          scheduledReportId: schedule.id,
          reportType,
          format,
          filters: schedule.filters as Prisma.InputJsonValue,
          status: 'completed',
          rowCount: report.rows.length,
          executedBy: ctx.userId,
          executedAt: now,
        },
      });

      const updatedSchedule = await tx.scheduledReport.update({
        where: { id: schedule.id },
        data: {
          lastRunAt: now,
          nextRunAt,
          version: { increment: 1 },
        },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'reporting',
          action: 'run_schedule',
          entityType: 'scheduled_report',
          entityId: schedule.id,
          after: {
            executionId: execution.id,
            reportType,
            format,
            rowCount: report.rows.length,
            lastRunAt: now.toISOString(),
            nextRunAt: nextRunAt ? nextRunAt.toISOString() : null,
          },
        }),
      );

      return {
        schedule: scheduleView(updatedSchedule),
        execution: executionView(execution),
        report: {
          reportType: report.reportType,
          generatedAt: report.generatedAt,
          columns: report.columns,
          rowCount: report.rows.length,
          summary: report.summary,
        },
      };
    });
  }

  async listExecutions(ctx: RequestContext, q: ListReportExecutionsDto) {
    this.assertDateRange(q.from, q.to);
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const { timezone } = await this.companyInfo(tx, ctx.companyId);
      const where: Prisma.ReportExecutionWhereInput = {
        companyId: ctx.companyId,
        ...(q.scheduledReportId ? { scheduledReportId: q.scheduledReportId } : {}),
        ...(q.reportType ? { reportType: q.reportType } : {}),
        ...(q.status ? { status: q.status } : {}),
        ...(q.from || q.to
          ? {
              executedAt: {
                ...(q.from ? { gte: zonedDayStart(q.from, timezone) } : {}),
                ...(q.to ? { lt: zonedDayEndExclusive(q.to, timezone) } : {}),
              },
            }
          : {}),
      };
      const orderBy = buildOrderBy(
        q.sort,
        ['executedAt', 'reportType', 'format', 'status', 'rowCount'],
        '-executedAt',
      );
      const [items, total] = await Promise.all([
        tx.reportExecution.findMany({ where, orderBy, ...pageArgs(q) }),
        tx.reportExecution.count({ where }),
      ]);
      return toPage(items.map(executionView), total, q);
    });
  }

  /**
   * BullMQ / cron scheduler entry point: runs all active due schedules for a single company
   * inside its own tenant transaction. Safe to call repeatedly (idempotent via `nextRunAt`).
   */
  async runDueSchedulesForCompany(
    companyId: string,
    now: Date = new Date(),
  ): Promise<{ processed: number; succeeded: number; failed: number; executionIds: string[] }> {
    return this.prisma.withTenant({ companyId }, async (tx) => {
      const due = await tx.scheduledReport.findMany({
        where: {
          companyId,
          isActive: true,
          OR: [{ nextRunAt: null }, { nextRunAt: { lte: now } }],
        },
        orderBy: { nextRunAt: 'asc' },
      });

      let succeeded = 0;
      let failed = 0;
      const executionIds: string[] = [];

      for (const schedule of due) {
        const cadence = schedule.cadence as ReportCadence;
        const nextRunAt = computeNextRunAt(cadence, now);

        try {
          const reportType = this.assertReportType(schedule.reportType);
          const queryFilters = this.filtersFromJson(schedule.filters);
          this.assertDateRange(queryFilters.from, queryFilters.to);
          const branchScope = this.resolveBranchScope(null, queryFilters.branchId);
          const report = await this.executeReportInTx(tx, companyId, reportType, queryFilters, branchScope);

          const execution = await tx.reportExecution.create({
            data: {
              companyId,
              scheduledReportId: schedule.id,
              reportType,
              format: schedule.format,
              filters: schedule.filters as Prisma.InputJsonValue,
              status: 'completed',
              rowCount: report.rows.length,
              executedBy: null,
              executedAt: now,
            },
          });

          await tx.scheduledReport.update({
            where: { id: schedule.id },
            data: { lastRunAt: now, nextRunAt, version: { increment: 1 } },
          });

          await this.audit.recordInTx(tx, {
            companyId,
            userId: null,
            module: 'reporting',
            action: 'scheduled_run',
            entityType: 'scheduled_report',
            entityId: schedule.id,
            after: {
              executionId: execution.id,
              reportType,
              format: schedule.format,
              status: 'completed',
              rowCount: report.rows.length,
            },
          });

          succeeded++;
          executionIds.push(execution.id);
        } catch (err) {
          const message = err instanceof Error ? err.message : 'Report execution failed';
          const execution = await tx.reportExecution.create({
            data: {
              companyId,
              scheduledReportId: schedule.id,
              reportType: schedule.reportType,
              format: schedule.format,
              filters: schedule.filters as Prisma.InputJsonValue,
              status: 'failed',
              rowCount: 0,
              errorMessage: message.slice(0, 500),
              executedBy: null,
              executedAt: now,
            },
          });

          await tx.scheduledReport.update({
            where: { id: schedule.id },
            data: { lastRunAt: now, nextRunAt, version: { increment: 1 } },
          });

          await this.audit.recordInTx(tx, {
            companyId,
            userId: null,
            module: 'reporting',
            action: 'scheduled_run_failed',
            entityType: 'scheduled_report',
            entityId: schedule.id,
            after: {
              executionId: execution.id,
              reportType: schedule.reportType,
              status: 'failed',
              errorMessage: message.slice(0, 500),
            },
          });

          failed++;
          executionIds.push(execution.id);
        }
      }

      return { processed: due.length, succeeded, failed, executionIds };
    });
  }
}
