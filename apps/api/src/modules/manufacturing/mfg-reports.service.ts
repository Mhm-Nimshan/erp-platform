import { Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { PrismaService } from '../../database/prisma.service';
import { isoDate, loadVariantMetaMap, parseDate } from './manufacturing.shared';
import { MaterialGroupsService } from './material-groups.service';
import { MfgIncentivesService } from './mfg-incentives.service';

export const MFG_REPORT_KEYS = [
  'daily_production',
  'branch_orders',
  'product_production',
  'department_production',
  'employee_productivity',
  'target_achievements',
  'daily_salary_incentives',
  'pending_orders',
  'production_delays',
  'raw_material_consumption',
  'timber_stock_consolidation',
  'material_wastage',
  'manufacturing_costs',
  'estimated_vs_actual',
  'qc_and_rework',
  'capacity_utilization',
  'finished_goods_dispatch',
] as const;

export type MfgReportKey = (typeof MFG_REPORT_KEYS)[number];

export interface MfgReportResult {
  reportKey: MfgReportKey;
  title: string;
  generatedAt: string;
  columns: string[];
  rows: Record<string, string | number | null>[];
  summary: Record<string, string | number>;
}

@Injectable()
export class MfgReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly materialGroups: MaterialGroupsService,
    private readonly incentives: MfgIncentivesService,
  ) {}

  async runReport(
    ctx: RequestContext,
    reportKey: string,
    q: { from?: string; to?: string; branchId?: string; employeeId?: string },
  ): Promise<MfgReportResult> {
    if (!MFG_REPORT_KEYS.includes(reportKey as MfgReportKey)) {
      throw new BusinessRuleException('UNKNOWN_REPORT', `Unknown manufacturing report "${reportKey}"`, 400);
    }
    const key = reportKey as MfgReportKey;
    const today = new Date().toISOString().slice(0, 10);
    const fromDate = q.from ? parseDate(q.from, 'from') : undefined;
    const toDate = q.to ? parseDate(q.to, 'to') : undefined;

    if (key === 'timber_stock_consolidation') {
      const page = await this.materialGroups.listGroups(ctx, { page: 1, pageSize: 200 });
      const rows = page.items.map((g) => ({
        groupCode: g.code,
        groupName: g.name,
        valuationMethod: g.valuationMethod.toUpperCase(),
        baseUnit: g.baseUnit.code,
        linkedVariants: g.membersCount,
        consolidatedOnHand: g.consolidatedOnHand,
        consolidatedReserved: g.consolidatedReserved,
        consolidatedAvailable: g.consolidatedAvailable,
        weightedUnitCost: g.weightedUnitCost,
        totalValuation: g.totalValuation,
      }));
      return {
        reportKey: key,
        title: 'Raw Material & Timber Stock Consolidation',
        generatedAt: new Date().toISOString(),
        columns: Object.keys(rows[0] ?? { groupCode: '', groupName: '', consolidatedAvailable: '', totalValuation: '' }),
        rows,
        summary: {
          groups: rows.length,
          totalValuation: rows.reduce((s, r) => s + Number(r.totalValuation), 0).toFixed(2),
        },
      };
    }

    if (key === 'daily_salary_incentives') {
      const sheet = await this.incentives.getDailyEarningsSheet(ctx, q.from || today);
      const rows = sheet.rows.filter((r) => !q.employeeId || r.employeeId === q.employeeId);
      return {
        reportKey: key,
        title: 'Daily Salary & Production Incentives',
        generatedAt: new Date().toISOString(),
        columns: ['employeeNo', 'fullName', 'department', 'payType', 'setsCompleted', 'basicDailySalary', 'approvedIncentives', 'overtimePay', 'netDailyEarnings'],
        rows,
        summary: {
          employees: rows.length,
          totalIncentives: rows.reduce((s, r) => s + Number(r.approvedIncentives), 0).toFixed(2),
          totalNetEarnings: rows.reduce((s, r) => s + Number(r.netDailyEarnings), 0).toFixed(2),
        },
      };
    }

    return this.prisma.withTenantRead<MfgReportResult>(toTenant(ctx), async (tx): Promise<MfgReportResult> => {
      const dateFilter = fromDate || toDate ? { ...(fromDate ? { gte: fromDate } : {}), ...(toDate ? { lte: toDate } : {}) } : undefined;

      if (key === 'qc_and_rework') {
        const inspections = await tx.qcInspection.findMany({
          where: { companyId: ctx.companyId, ...(dateFilter ? { createdAt: dateFilter } : {}) },
          include: { workOrder: { select: { workOrderNo: true } }, reworkOrders: true },
          orderBy: { createdAt: 'desc' },
          take: 500,
        });
        const rows = inspections.map((i) => ({
          inspectionNo: i.inspectionNo,
          workOrderNo: i.workOrder.workOrderNo,
          outcome: i.outcome,
          inspectedQty: i.inspectedQty.toFixed(2),
          acceptedQty: i.acceptedQty.toFixed(2),
          rejectedQty: i.rejectedQty.toFixed(2),
          defectCategory: i.defectCategory ?? '-',
          reworkCost: i.reworkOrders.reduce((s, r) => s + Number(r.totalReworkCost), 0).toFixed(2),
        }));
        return {
          reportKey: key,
          title: 'Quality Control & Rework Summary',
          generatedAt: new Date().toISOString(),
          columns: ['inspectionNo', 'workOrderNo', 'outcome', 'inspectedQty', 'acceptedQty', 'rejectedQty', 'defectCategory', 'reworkCost'],
          rows,
          summary: {
            inspections: rows.length,
            totalRejected: rows.reduce((s, r) => s + Number(r.rejectedQty), 0).toFixed(2),
            totalReworkCost: rows.reduce((s, r) => s + Number(r.reworkCost), 0).toFixed(2),
          },
        };
      }

      if (key === 'finished_goods_dispatch') {
        const batches = await tx.finishedGoodsBatch.findMany({
          where: { companyId: ctx.companyId, ...(dateFilter ? { createdAt: dateFilter } : {}) },
          include: { workOrder: { select: { workOrderNo: true, productConfiguration: true } } },
          orderBy: { createdAt: 'desc' },
          take: 500,
        });
        const rows = batches.map((b) => ({
          serialOrBatchNo: b.serialOrBatchNo,
          workOrderNo: b.workOrder.workOrderNo,
          configuration: b.workOrder.productConfiguration ?? '-',
          qty: b.qty.toFixed(2),
          unitCost: b.unitCost.toFixed(2),
          deliveryType: b.deliveryType,
          dispatchStatus: b.dispatchStatus,
          dispatchedAt: isoDate(b.dispatchedAt) ?? '-',
          deliveredAt: isoDate(b.deliveredAt) ?? '-',
        }));
        return {
          reportKey: key,
          title: 'Finished Goods & Dispatch Register',
          generatedAt: new Date().toISOString(),
          columns: ['serialOrBatchNo', 'workOrderNo', 'configuration', 'qty', 'unitCost', 'deliveryType', 'dispatchStatus', 'dispatchedAt', 'deliveredAt'],
          rows,
          summary: { batches: rows.length, totalUnits: rows.reduce((s, r) => s + Number(r.qty), 0).toFixed(2) },
        };
      }

      if (key === 'employee_productivity' || key === 'target_achievements') {
        const entries = await tx.mfgIncentiveEntry.findMany({
          where: {
            companyId: ctx.companyId,
            ...(q.employeeId ? { employeeId: q.employeeId } : {}),
            ...(dateFilter ? { workDate: dateFilter } : {}),
          },
          orderBy: { workDate: 'desc' },
          take: 500,
        });
        const empIds = [...new Set(entries.map((e) => e.employeeId))];
        const emps = empIds.length
          ? await tx.employee.findMany({ where: { companyId: ctx.companyId, id: { in: empIds } }, select: { id: true, employeeNo: true, firstName: true, lastName: true } })
          : [];
        const empMap = new Map(emps.map((e) => [e.id, `${e.employeeNo} — ${e.firstName} ${e.lastName}`.trim()]));
        const rows = entries.map((e) => ({
          workDate: isoDate(e.workDate) ?? '-',
          employee: empMap.get(e.employeeId) ?? e.employeeId,
          setsCompleted: e.setsCompleted.toFixed(2),
          qcApprovedQty: e.qcApprovedQty.toFixed(2),
          grossIncentive: e.grossIncentive.toFixed(2),
          netIncentive: e.netIncentive.toFixed(2),
          status: e.status,
        }));
        return {
          reportKey: key,
          title: key === 'employee_productivity' ? 'Employee Productivity Report' : 'Target Achievement & Incentives',
          generatedAt: new Date().toISOString(),
          columns: ['workDate', 'employee', 'setsCompleted', 'qcApprovedQty', 'grossIncentive', 'netIncentive', 'status'],
          rows,
          summary: {
            entries: rows.length,
            totalSets: rows.reduce((s, r) => s + Number(r.setsCompleted), 0).toFixed(2),
            totalIncentive: rows.reduce((s, r) => s + Number(r.netIncentive), 0).toFixed(2),
          },
        };
      }

      if (key === 'department_production' || key === 'capacity_utilization') {
        const [depts, stages] = await Promise.all([
          tx.mfgDepartment.findMany({ where: { companyId: ctx.companyId, isActive: true }, orderBy: { sortOrder: 'asc' } }),
          tx.workOrderStage.findMany({ where: { companyId: ctx.companyId, ...(dateFilter ? { updatedAt: dateFilter } : {}) } }),
        ]);
        const rows = depts.map((d) => {
          const ds = stages.filter((s) => s.departmentId === d.id);
          const target = ds.reduce((acc, s) => acc + Number(s.targetQty), 0);
          const completed = ds.reduce((acc, s) => acc + Number(s.completedQty), 0);
          const cap = Number(d.dailyCapacitySets);
          const util = cap > 0 ? ((completed / cap) * 100).toFixed(1) : '0.0';
          return {
            departmentCode: d.code,
            departmentName: d.name,
            dailyCapacitySets: cap.toFixed(2),
            stagesCount: ds.length,
            targetQty: target.toFixed(2),
            completedQty: completed.toFixed(2),
            utilizationPct: `${util}%`,
          };
        });
        return {
          reportKey: key,
          title: key === 'capacity_utilization' ? 'Factory Capacity Utilization' : 'Department-wise Production',
          generatedAt: new Date().toISOString(),
          columns: ['departmentCode', 'departmentName', 'dailyCapacitySets', 'stagesCount', 'targetQty', 'completedQty', 'utilizationPct'],
          rows,
          summary: { departments: rows.length },
        };
      }

      if (key === 'raw_material_consumption' || key === 'material_wastage') {
        const mats = await tx.workOrderMaterial.findMany({
          where: { companyId: ctx.companyId },
          include: { workOrder: { select: { workOrderNo: true, status: true, createdAt: true } } },
          take: 500,
        });
        const vMap = await loadVariantMetaMap(
          tx,
          ctx.companyId,
          mats.map((m) => m.componentVariantId),
        );
        const rows = mats.map((m) => {
          const vm = vMap.get(m.componentVariantId);
          return {
            workOrderNo: m.workOrder.workOrderNo,
            sku: vm?.sku ?? '',
            material: vm?.productName ?? '',
            plannedQty: m.plannedQty.toFixed(2),
            issuedQty: m.issuedQty.toFixed(2),
            wastageQty: m.wastageQty.toFixed(2),
            shortageQty: m.shortageQty.toFixed(2),
            actualUnitCost: m.actualUnitCost.toFixed(2),
            totalCost: m.totalCost.toFixed(2),
          };
        });
        return {
          reportKey: key,
          title: key === 'material_wastage' ? 'Material Wastage Report' : 'Raw Material Consumption',
          generatedAt: new Date().toISOString(),
          columns: ['workOrderNo', 'sku', 'material', 'plannedQty', 'issuedQty', 'wastageQty', 'shortageQty', 'actualUnitCost', 'totalCost'],
          rows,
          summary: {
            lines: rows.length,
            totalCost: rows.reduce((s, r) => s + Number(r.totalCost), 0).toFixed(2),
          },
        };
      }

      // Default WorkOrder-backed reports: daily_production, branch_orders, product_production, pending_orders, production_delays, manufacturing_costs, estimated_vs_actual
      const orders = await tx.workOrder.findMany({
        where: {
          companyId: ctx.companyId,
          ...(q.branchId ? { OR: [{ originBranchId: q.branchId }, { branchId: q.branchId }] } : {}),
          ...(dateFilter ? { createdAt: dateFilter } : {}),
          ...(key === 'pending_orders' ? { status: { notIn: ['completed', 'dispatched', 'cancelled'] } } : {}),
        },
        include: { bom: { select: { code: true, name: true } } },
        orderBy: { createdAt: 'desc' },
        take: 500,
      });

      const branches = await tx.branch.findMany({ where: { companyId: ctx.companyId }, select: { id: true, name: true } });
      const branchMap = new Map(branches.map((b) => [b.id, b.name]));
      const vMap = await loadVariantMetaMap(
        tx,
        ctx.companyId,
        orders.map((o) => o.finishedVariantId),
      );

      let filtered = orders;
      if (key === 'production_delays') {
        filtered = orders.filter((o) => {
          const due = isoDate(o.requiredDeliveryDate);
          return Boolean(due && due < today && !['completed', 'dispatched', 'cancelled'].includes(o.status));
        });
      }

      const rows = filtered.map((o) => {
        const vm = vMap.get(o.finishedVariantId);
        return {
          workOrderNo: o.workOrderNo,
          branch: branchMap.get(o.originBranchId ?? o.branchId ?? '') ?? 'Central',
          product: vm?.productName ?? '',
          configuration: o.productConfiguration ?? '-',
          priority: o.priority,
          status: o.status,
          plannedQty: o.plannedQty.toFixed(2),
          producedQty: o.producedQty.toFixed(2),
          scheduledDate: isoDate(o.scheduledDate) ?? '-',
          requiredDeliveryDate: isoDate(o.requiredDeliveryDate) ?? '-',
          materialCost: o.materialCost.toFixed(2),
          additionalCost: o.additionalCost.toFixed(2),
          incentiveCost: o.incentiveCost.toFixed(2),
          reworkCost: o.reworkCost.toFixed(2),
          totalManufacturingCost: o.totalManufacturingCost.toFixed(2),
        };
      });

      return {
        reportKey: key,
        title: key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
        generatedAt: new Date().toISOString(),
        columns: [
          'workOrderNo',
          'branch',
          'product',
          'configuration',
          'priority',
          'status',
          'plannedQty',
          'producedQty',
          'scheduledDate',
          'requiredDeliveryDate',
          'materialCost',
          'additionalCost',
          'incentiveCost',
          'reworkCost',
          'totalManufacturingCost',
        ],
        rows,
        summary: {
          orders: rows.length,
          totalPlannedQty: rows.reduce((s, r) => s + Number(r.plannedQty), 0).toFixed(2),
          totalProducedQty: rows.reduce((s, r) => s + Number(r.producedQty), 0).toFixed(2),
          totalCost: rows.reduce((s, r) => s + Number(r.totalManufacturingCost), 0).toFixed(2),
        },
      };
    });
  }

  async exportReportXlsx(result: MfgReportResult): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'ERP Manufacturing';
    wb.created = new Date();
    const ws = wb.addWorksheet(result.title.slice(0, 31));

    ws.columns = result.columns.map((col) => ({
      header: col.replace(/([A-Z])/g, ' $1').replace(/^./, (s) => s.toUpperCase()),
      key: col,
      width: 18,
    }));
    ws.getRow(1).font = { bold: true };
    for (const row of result.rows) {
      ws.addRow(row);
    }

    const buf = await wb.xlsx.writeBuffer();
    return Buffer.from(buf);
  }

  exportReportCsv(result: MfgReportResult): string {
    const esc = (v: unknown) => {
      const s = v === null || v === undefined ? '' : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const header = result.columns.map(esc).join(',');
    const lines = result.rows.map((r) => result.columns.map((c) => esc(r[c])).join(','));
    return [header, ...lines].join('\n');
  }
}
