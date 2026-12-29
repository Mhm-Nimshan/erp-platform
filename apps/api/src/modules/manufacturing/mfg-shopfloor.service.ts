import { ConflictException, Injectable } from '@nestjs/common';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { notFound } from '../rbac/guards';
import { isoDate, parseDate } from './manufacturing.shared';
import { D, r4 } from './material-groups.logic';

const ZERO = new Prisma.Decimal(0);

@Injectable()
export class MfgShopfloorService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // =========================================================================
  // Production Teams (Section 6)
  // =========================================================================

  async listTeams(ctx: RequestContext, departmentId?: string) {
    return this.prisma.withTenantRead(toTenant(ctx), async (tx) => {
      const teams = await tx.mfgTeam.findMany({
        where: { companyId: ctx.companyId, ...(departmentId ? { departmentId } : {}) },
        include: { members: { where: { isActive: true } } },
        orderBy: { name: 'asc' },
      });

      const empIds = [
        ...new Set([
          ...teams.map((t) => t.leaderEmployeeId).filter((x): x is string => !!x),
          ...teams.flatMap((t) => t.members.map((m) => m.employeeId)),
        ]),
      ];
      const deptIds = [...new Set(teams.map((t) => t.departmentId))];

      const [emps, depts] = await Promise.all([
        empIds.length
          ? tx.employee.findMany({
              where: { companyId: ctx.companyId, id: { in: empIds } },
              select: { id: true, employeeNo: true, firstName: true, lastName: true },
            })
          : [],
        deptIds.length
          ? tx.mfgDepartment.findMany({
              where: { companyId: ctx.companyId, id: { in: deptIds } },
              select: { id: true, code: true, name: true },
            })
          : [],
      ]);

      const empMap = new Map(emps.map((e) => [e.id, { ...e, fullName: `${e.firstName} ${e.lastName}`.trim() }]));
      const deptMap = new Map(depts.map((d) => [d.id, d]));

      return teams.map((t) => ({
        id: t.id,
        code: t.code,
        name: t.name,
        department: deptMap.get(t.departmentId) ?? { id: t.departmentId, code: '', name: '' },
        leader: t.leaderEmployeeId ? empMap.get(t.leaderEmployeeId) ?? null : null,
        isActive: t.isActive,
        version: t.version,
        members: t.members.map((m) => ({
          id: m.id,
          employeeId: m.employeeId,
          employee: empMap.get(m.employeeId) ?? null,
          shareWeight: m.shareWeight.toFixed(4),
        })),
      }));
    });
  }

  async createTeam(
    ctx: RequestContext,
    meta: RequestMetadata,
    dto: {
      departmentId: string;
      code: string;
      name: string;
      leaderEmployeeId?: string;
      members?: Array<{ employeeId: string; shareWeight?: string }>;
    },
  ) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const code = dto.code.trim().toUpperCase();
      const dup = await tx.mfgTeam.findFirst({ where: { companyId: ctx.companyId, code }, select: { id: true } });
      if (dup) throw new ConflictException({ code: 'CONFLICT', message: `Team code "${code}" already exists` });

      const created = await tx.mfgTeam.create({
        data: {
          companyId: ctx.companyId,
          departmentId: dto.departmentId,
          code,
          name: dto.name.trim(),
          leaderEmployeeId: dto.leaderEmployeeId || null,
          members:
            dto.members && dto.members.length > 0
              ? {
                  create: dto.members.map((m) => ({
                    companyId: ctx.companyId,
                    employeeId: m.employeeId,
                    shareWeight: D(m.shareWeight ?? '1'),
                  })),
                }
              : undefined,
        },
        include: { members: true },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'manufacturing.team.created',
          entityType: 'mfg_team',
          entityId: created.id,
          after: { code: created.code, name: created.name, membersCount: created.members.length },
        }),
      );

      return created;
    });
  }

  // =========================================================================
  // Daily Employee & Team Assignments with Conflict Detection (Section 6)
  // =========================================================================

  async listAssignments(
    ctx: RequestContext,
    q: { date?: string; workOrderId?: string; employeeId?: string; departmentId?: string },
  ) {
    return this.prisma.withTenantRead(toTenant(ctx), async (tx) => {
      const rows = await tx.workOrderAssignment.findMany({
        where: {
          companyId: ctx.companyId,
          ...(q.date ? { assignedDate: parseDate(q.date, 'date') } : {}),
          ...(q.workOrderId ? { workOrderId: q.workOrderId } : {}),
          ...(q.employeeId ? { employeeId: q.employeeId } : {}),
          ...(q.departmentId ? { workOrderStage: { departmentId: q.departmentId } } : {}),
        },
        include: {
          workOrder: { select: { id: true, workOrderNo: true, productConfiguration: true, priority: true, status: true } },
          workOrderStage: true,
        },
        orderBy: [{ assignedDate: 'desc' }, { createdAt: 'desc' }],
        take: 250,
      });

      const empIds = [...new Set(rows.map((r) => r.employeeId).filter((x): x is string => !!x))];
      const teamIds = [...new Set(rows.map((r) => r.teamId).filter((x): x is string => !!x))];
      const stageIds = [...new Set(rows.map((r) => r.workOrderStage.stageId))];

      const [emps, teams, stages] = await Promise.all([
        empIds.length
          ? tx.employee.findMany({
              where: { companyId: ctx.companyId, id: { in: empIds } },
              select: { id: true, employeeNo: true, firstName: true, lastName: true },
            })
          : [],
        teamIds.length
          ? tx.mfgTeam.findMany({ where: { companyId: ctx.companyId, id: { in: teamIds } }, select: { id: true, code: true, name: true } })
          : [],
        stageIds.length
          ? tx.mfgStage.findMany({
              where: { companyId: ctx.companyId, id: { in: stageIds } },
              include: { department: { select: { id: true, code: true, name: true } } },
            })
          : [],
      ]);

      const empMap = new Map(emps.map((e) => [e.id, { ...e, fullName: `${e.firstName} ${e.lastName}`.trim() }]));
      const teamMap = new Map(teams.map((t) => [t.id, t]));
      const stageMap = new Map(stages.map((s) => [s.id, s]));

      return rows.map((r) => {
        const st = stageMap.get(r.workOrderStage.stageId);
        return {
          id: r.id,
          assignedDate: isoDate(r.assignedDate),
          workOrder: r.workOrder,
          workOrderStageId: r.workOrderStageId,
          stageName: st?.name ?? '',
          departmentName: st?.department.name ?? '',
          stageStatus: r.workOrderStage.status,
          employee: r.employeeId ? empMap.get(r.employeeId) ?? null : null,
          team: r.teamId ? teamMap.get(r.teamId) ?? null : null,
          targetQty: r.targetQty.toFixed(4),
          setEquivalent: r.setEquivalent.toFixed(4),
          completedQty: r.completedQty.toFixed(4),
          status: r.status,
          notes: r.notes,
        };
      });
    });
  }

  async createAssignment(
    ctx: RequestContext,
    meta: RequestMetadata,
    dto: {
      workOrderId: string;
      workOrderStageId: string;
      assignedDate: string;
      employeeId?: string;
      teamId?: string;
      targetQty: string;
      setEquivalent?: string;
      notes?: string;
      allowOverload?: boolean;
    },
  ) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      if (!dto.employeeId && !dto.teamId) {
        throw new BusinessRuleException('ASSIGNEE_REQUIRED', 'Specify either an employeeId or a teamId', 422);
      }

      const stage = await tx.workOrderStage.findFirst({
        where: { id: dto.workOrderStageId, workOrderId: dto.workOrderId, companyId: ctx.companyId },
      });
      if (!stage) throw notFound('Work order stage');

      const assignedDate = parseDate(dto.assignedDate, 'assignedDate');
      const targetQty = D(dto.targetQty);
      if (targetQty.lte(ZERO)) {
        throw new BusinessRuleException('INVALID_TARGET', 'targetQty must be greater than zero', 422);
      }

      // Conflict check: prevent duplicate exact assignment on same stage & date
      const dup = await tx.workOrderAssignment.findFirst({
        where: {
          companyId: ctx.companyId,
          workOrderStageId: dto.workOrderStageId,
          assignedDate,
          status: { in: ['assigned', 'in_progress'] },
          ...(dto.employeeId ? { employeeId: dto.employeeId } : { teamId: dto.teamId }),
        },
        select: { id: true },
      });
      if (dup) {
        throw new ConflictException({
          code: 'DUPLICATE_ASSIGNMENT',
          message: 'This employee or team is already assigned to this production stage on that date',
        });
      }

      // Workload capacity check for individual employee (warn/block if > 8 sets/day unless allowOverload)
      if (dto.employeeId && !dto.allowOverload) {
        const sameDay = await tx.workOrderAssignment.findMany({
          where: {
            companyId: ctx.companyId,
            employeeId: dto.employeeId,
            assignedDate,
            status: { in: ['assigned', 'in_progress'] },
          },
          select: { targetQty: true, setEquivalent: true },
        });
        const existingSets = sameDay.reduce((acc, a) => acc.add(a.targetQty.mul(a.setEquivalent)), ZERO);
        const addedSets = targetQty.mul(D(dto.setEquivalent ?? '1'));
        if (existingSets.add(addedSets).gt(D('12'))) {
          throw new BusinessRuleException(
            'WORKLOAD_CONFLICT',
            `Employee already has ${existingSets.toFixed(2)} sets assigned on ${dto.assignedDate}; pass allowOverload=true to override`,
            422,
          );
        }
      }

      const created = await tx.workOrderAssignment.create({
        data: {
          companyId: ctx.companyId,
          workOrderId: dto.workOrderId,
          workOrderStageId: dto.workOrderStageId,
          assignedDate,
          employeeId: dto.employeeId || null,
          teamId: dto.teamId || null,
          targetQty,
          setEquivalent: D(dto.setEquivalent ?? '1'),
          assignedBy: ctx.userId,
          notes: dto.notes?.trim() || null,
        },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'manufacturing.assignment.created',
          entityType: 'work_order_assignment',
          entityId: created.id,
          after: { workOrderId: dto.workOrderId, stageId: dto.workOrderStageId, employeeId: dto.employeeId, teamId: dto.teamId },
        }),
      );

      return created;
    });
  }

  // =========================================================================
  // Shop Floor Execution, QR Scan & Stage DAG Progression (Section 8)
  // =========================================================================

  async getShopfloorQueue(ctx: RequestContext, q: { departmentId?: string; status?: string; qrCode?: string }) {
    return this.prisma.withTenantRead(toTenant(ctx), async (tx) => {
      const stages = await tx.workOrderStage.findMany({
        where: {
          companyId: ctx.companyId,
          ...(q.departmentId ? { departmentId: q.departmentId } : {}),
          ...(q.status ? { status: q.status } : { status: { in: ['ready', 'in_progress', 'paused', 'rework'] } }),
          ...(q.qrCode
            ? {
                workOrder: {
                  OR: [{ qrCode: q.qrCode }, { workOrderNo: q.qrCode }],
                },
              }
            : {}),
        },
        include: {
          workOrder: {
            select: {
              id: true,
              workOrderNo: true,
              qrCode: true,
              priority: true,
              productConfiguration: true,
              specialInstructions: true,
              requiredDeliveryDate: true,
              status: true,
            },
          },
          assignments: { orderBy: { assignedDate: 'desc' } },
          progressLogs: { orderBy: { createdAt: 'desc' }, take: 5 },
        },
        orderBy: [{ sequenceOrder: 'asc' }, { updatedAt: 'desc' }],
        take: 100,
      });

      const stageIds = [...new Set(stages.map((s) => s.stageId))];
      const stageDefs = stageIds.length
        ? await tx.mfgStage.findMany({
            where: { companyId: ctx.companyId, id: { in: stageIds } },
            include: { department: { select: { id: true, code: true, name: true } } },
          })
        : [];
      const defMap = new Map(stageDefs.map((d) => [d.id, d]));

      return stages.map((s) => {
        const def = defMap.get(s.stageId);
        return {
          id: s.id,
          workOrder: {
            ...s.workOrder,
            requiredDeliveryDate: isoDate(s.workOrder.requiredDeliveryDate),
          },
          stageId: s.stageId,
          stageCode: def?.code ?? '',
          stageName: def?.name ?? '',
          requiresQc: def?.requiresQc ?? false,
          department: def?.department ?? { id: s.departmentId, code: '', name: '' },
          status: s.status,
          targetQty: s.targetQty.toFixed(4),
          completedQty: s.completedQty.toFixed(4),
          approvedQty: s.approvedQty.toFixed(4),
          rejectedQty: s.rejectedQty.toFixed(4),
          startedAt: s.startedAt?.toISOString() ?? null,
          pausedAt: s.pausedAt?.toISOString() ?? null,
          completedAt: s.completedAt?.toISOString() ?? null,
          totalPausedSeconds: s.totalPausedSeconds,
          assignmentsCount: s.assignments.length,
          recentLogs: s.progressLogs.map((l) => ({
            id: l.id,
            eventType: l.eventType,
            qty: l.qty.toFixed(4),
            notes: l.notes,
            createdAt: l.createdAt.toISOString(),
          })),
        };
      });
    });
  }

  async performStageAction(
    ctx: RequestContext,
    meta: RequestMetadata,
    workOrderStageId: string,
    dto: {
      eventType:
        | 'start'
        | 'pause'
        | 'resume'
        | 'output'
        | 'material_request'
        | 'shortage'
        | 'wastage'
        | 'defect'
        | 'transfer_next';
      qty?: string;
      assignmentId?: string;
      notes?: string;
    },
  ) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const stage = await tx.workOrderStage.findFirst({
        where: { id: workOrderStageId, companyId: ctx.companyId },
      });
      if (!stage) throw notFound('Work order stage');

      const now = new Date();
      const qty = dto.qty ? D(dto.qty) : ZERO;
      let nextStatus = stage.status;
      let startedAt = stage.startedAt;
      let pausedAt = stage.pausedAt;
      let completedAt = stage.completedAt;
      let totalPausedSeconds = stage.totalPausedSeconds;
      let completedQty = stage.completedQty;

      switch (dto.eventType) {
        case 'start':
          if (stage.status === 'pending') {
            throw new BusinessRuleException('STAGE_BLOCKED', 'Upstream dependency stages must complete before starting this stage', 422);
          }
          nextStatus = 'in_progress';
          startedAt = startedAt ?? now;
          pausedAt = null;
          break;
        case 'pause':
          nextStatus = 'paused';
          pausedAt = now;
          break;
        case 'resume':
          nextStatus = 'in_progress';
          if (pausedAt) {
            totalPausedSeconds += Math.max(0, Math.floor((now.getTime() - pausedAt.getTime()) / 1000));
            pausedAt = null;
          }
          break;
        case 'output':
          if (qty.lte(ZERO)) throw new BusinessRuleException('INVALID_QTY', 'Output qty must be positive', 422);
          completedQty = r4(completedQty.add(qty));
          if (dto.assignmentId) {
            await tx.workOrderAssignment.updateMany({
              where: { id: dto.assignmentId, companyId: ctx.companyId },
              data: { completedQty: { increment: qty }, status: 'in_progress' },
            });
          }
          break;
        case 'transfer_next': {
          const def = await tx.mfgStage.findFirst({ where: { id: stage.stageId, companyId: ctx.companyId } });
          nextStatus = def?.requiresQc ? 'qc_pending' : 'completed';
          completedAt = now;
          if (completedQty.lte(ZERO)) completedQty = stage.targetQty;
          await tx.workOrderAssignment.updateMany({
            where: { companyId: ctx.companyId, workOrderStageId: stage.id, status: { in: ['assigned', 'in_progress'] } },
            data: { status: 'completed', completedQty: stage.targetQty },
          });
          break;
        }
        default:
          // material_request, shortage, wastage, defect — logged without altering stage status
          break;
      }

      const updated = await tx.workOrderStage.update({
        where: { id: stage.id },
        data: {
          status: nextStatus,
          startedAt,
          pausedAt,
          completedAt,
          totalPausedSeconds,
          completedQty,
          version: { increment: 1 },
        },
      });

      await tx.workOrderProgressLog.create({
        data: {
          companyId: ctx.companyId,
          workOrderId: stage.workOrderId,
          workOrderStageId: stage.id,
          assignmentId: dto.assignmentId || null,
          eventType: dto.eventType,
          qty,
          notes: dto.notes?.trim() || null,
          loggedBy: ctx.userId,
        },
      });

      // Keep WorkOrder status in sync and unlock downstream parallel/sequential stages when completed
      if (dto.eventType === 'start') {
        await tx.workOrder.updateMany({
          where: { id: stage.workOrderId, companyId: ctx.companyId, status: { in: ['scheduled', 'ready_for_production', 'approved', 'released'] } },
          data: { status: 'in_progress', startedAt: now },
        });
      }

      if (nextStatus === 'completed') {
        const allStages = await tx.workOrderStage.findMany({
          where: { companyId: ctx.companyId, workOrderId: stage.workOrderId },
        });
        const doneStageIds = new Set(allStages.filter((s) => s.status === 'completed').map((s) => s.stageId));
        for (const s of allStages) {
          if (s.status !== 'pending') continue;
          const deps = Array.isArray(s.dependsOnIdsJson) ? (s.dependsOnIdsJson as string[]) : [];
          if (deps.every((depId) => doneStageIds.has(depId))) {
            await tx.workOrderStage.update({ where: { id: s.id }, data: { status: 'ready' } });
          }
        }
      } else if (nextStatus === 'qc_pending') {
        await tx.workOrder.updateMany({
          where: { id: stage.workOrderId, companyId: ctx.companyId },
          data: { status: 'quality_inspection' },
        });
      }

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: `manufacturing.shopfloor.${dto.eventType}`,
          entityType: 'work_order_stage',
          entityId: stage.id,
          after: { eventType: dto.eventType, status: nextStatus, completedQty: completedQty.toFixed(4) },
        }),
      );

      return updated;
    });
  }
}
