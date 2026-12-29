import { ConflictException, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { notFound } from '../rbac/guards';
import {
  CreateMfgDepartmentDto,
  CreateMfgStageDto,
  CreateMfgWorkflowTemplateDto,
  CustomFieldEntity,
  UpdateMfgDepartmentDto,
  UpdateMfgStageDto,
  UpdateMfgWorkflowTemplateDto,
  UpsertMfgCustomFieldDto,
  UpsertMfgStatusConfigDto,
} from './dto/mfg-config.dto';
import { D } from './material-groups.logic';
import { Tx } from './manufacturing.shared';

const DEFAULT_DEPARTMENTS = [
  { code: 'TIMBER_FRAME', name: 'Timber and Frame', sortOrder: 10, dailyCapacitySets: '10', stageCode: 'STG_TIMBER', stageName: 'Timber Cutting & Frame Assembly', duration: 120, qc: false },
  { code: 'FOAM', name: 'Foam', sortOrder: 20, dailyCapacitySets: '12', stageCode: 'STG_FOAM', stageName: 'Foam Cutting & Bonding', duration: 60, qc: false },
  { code: 'FABRIC_CUTTING', name: 'Fabric Cutting', sortOrder: 30, dailyCapacitySets: '15', stageCode: 'STG_CUTTING', stageName: 'Fabric / Leather Cutting', duration: 60, qc: false },
  { code: 'SEWING', name: 'Sewing', sortOrder: 40, dailyCapacitySets: '12', stageCode: 'STG_SEWING', stageName: 'Cover Stitching & Sewing', duration: 90, qc: false },
  { code: 'UPHOLSTERY', name: 'Upholstery', sortOrder: 50, dailyCapacitySets: '10', stageCode: 'STG_UPHOLSTERY', stageName: 'Upholstery & Assembly', duration: 120, qc: false },
  { code: 'FINISHING', name: 'Finishing', sortOrder: 60, dailyCapacitySets: '12', stageCode: 'STG_FINISHING', stageName: 'Polishing, Legs & Finishing', duration: 60, qc: false },
  { code: 'QUALITY_CONTROL', name: 'Quality Control', sortOrder: 70, dailyCapacitySets: '20', stageCode: 'STG_QC', stageName: 'Final Quality Inspection', duration: 30, qc: true },
  { code: 'PACKING_DISPATCH', name: 'Packing and Dispatch', sortOrder: 80, dailyCapacitySets: '20', stageCode: 'STG_PACKING', stageName: 'Packing & Dispatch Prep', duration: 30, qc: false },
] as const;

const DEFAULT_STATUSES: Array<{
  code: string;
  label: string;
  colorTone: string;
  sortOrder: number;
  allowedNextCodes: string[];
  isTerminal: boolean;
}> = [
  { code: 'draft', label: 'Draft', colorTone: 'neutral', sortOrder: 10, allowedNextCodes: ['submitted', 'approved', 'cancelled'], isTerminal: false },
  { code: 'submitted', label: 'Submitted', colorTone: 'info', sortOrder: 20, allowedNextCodes: ['approved', 'draft', 'cancelled'], isTerminal: false },
  { code: 'approved', label: 'Approved', colorTone: 'info', sortOrder: 30, allowedNextCodes: ['scheduled', 'awaiting_materials', 'ready_for_production', 'cancelled'], isTerminal: false },
  { code: 'scheduled', label: 'Scheduled', colorTone: 'info', sortOrder: 40, allowedNextCodes: ['awaiting_materials', 'ready_for_production', 'in_progress', 'on_hold', 'cancelled'], isTerminal: false },
  { code: 'awaiting_materials', label: 'Awaiting Materials', colorTone: 'warning', sortOrder: 50, allowedNextCodes: ['ready_for_production', 'on_hold', 'cancelled'], isTerminal: false },
  { code: 'ready_for_production', label: 'Ready for Production', colorTone: 'info', sortOrder: 60, allowedNextCodes: ['in_progress', 'on_hold', 'cancelled'], isTerminal: false },
  { code: 'in_progress', label: 'In Progress', colorTone: 'info', sortOrder: 70, allowedNextCodes: ['partially_completed', 'on_hold', 'quality_inspection', 'completed', 'cancelled'], isTerminal: false },
  { code: 'partially_completed', label: 'Partially Completed', colorTone: 'warning', sortOrder: 80, allowedNextCodes: ['in_progress', 'quality_inspection', 'completed'], isTerminal: false },
  { code: 'on_hold', label: 'On Hold', colorTone: 'warning', sortOrder: 90, allowedNextCodes: ['scheduled', 'ready_for_production', 'in_progress', 'cancelled'], isTerminal: false },
  { code: 'quality_inspection', label: 'Quality Inspection', colorTone: 'info', sortOrder: 100, allowedNextCodes: ['rework_required', 'completed'], isTerminal: false },
  { code: 'rework_required', label: 'Rework Required', colorTone: 'danger', sortOrder: 110, allowedNextCodes: ['in_progress', 'quality_inspection'], isTerminal: false },
  { code: 'completed', label: 'Completed', colorTone: 'success', sortOrder: 120, allowedNextCodes: ['ready_for_dispatch', 'dispatched'], isTerminal: false },
  { code: 'ready_for_dispatch', label: 'Ready for Dispatch', colorTone: 'success', sortOrder: 130, allowedNextCodes: ['dispatched'], isTerminal: false },
  { code: 'dispatched', label: 'Dispatched', colorTone: 'success', sortOrder: 140, allowedNextCodes: [], isTerminal: true },
  { code: 'cancelled', label: 'Cancelled', colorTone: 'danger', sortOrder: 150, allowedNextCodes: [], isTerminal: true },
];

@Injectable()
export class MfgConfigService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // =========================================================================
  // Departments
  // =========================================================================

  async listDepartments(ctx: RequestContext, includeInactive = false) {
    return this.prisma.withTenantRead(toTenant(ctx), async (tx) => {
      const rows = await tx.mfgDepartment.findMany({
        where: { companyId: ctx.companyId, ...(includeInactive ? {} : { isActive: true }) },
        include: { stages: { orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] } },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      });
      return rows.map((d) => ({
        ...d,
        dailyCapacitySets: d.dailyCapacitySets.toFixed(4),
      }));
    });
  }

  async createDepartment(ctx: RequestContext, meta: RequestMetadata, dto: CreateMfgDepartmentDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const code = dto.code.trim().toUpperCase();
      const dup = await tx.mfgDepartment.findFirst({ where: { companyId: ctx.companyId, code }, select: { id: true } });
      if (dup) throw new ConflictException({ code: 'CONFLICT', message: `Department code "${code}" already exists` });

      const created = await tx.mfgDepartment.create({
        data: {
          companyId: ctx.companyId,
          code,
          name: dto.name.trim(),
          description: dto.description?.trim() || null,
          sortOrder: dto.sortOrder ?? 0,
          dailyCapacitySets: D(dto.dailyCapacitySets ?? '0'),
        },
      });

      await this.recordConfigVersion(tx, ctx, 'mfg_department', created.id, 1, created);
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'manufacturing.config.department_created',
          entityType: 'mfg_department',
          entityId: created.id,
          after: { code: created.code, name: created.name },
        }),
      );

      return { ...created, dailyCapacitySets: created.dailyCapacitySets.toFixed(4) };
    });
  }

  async updateDepartment(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateMfgDepartmentDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const existing = await tx.mfgDepartment.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!existing) throw notFound('Manufacturing department');
      if (existing.version !== dto.version) {
        throw new ConflictException({ code: 'VERSION_CONFLICT', message: 'Department was modified by another user' });
      }

      const updated = await tx.mfgDepartment.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.description !== undefined ? { description: dto.description?.trim() || null } : {}),
          ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
          ...(dto.dailyCapacitySets !== undefined ? { dailyCapacitySets: D(dto.dailyCapacitySets) } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          version: { increment: 1 },
        },
      });

      await this.recordConfigVersion(tx, ctx, 'mfg_department', updated.id, updated.version, updated);
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'manufacturing.config.department_updated',
          entityType: 'mfg_department',
          entityId: id,
          after: { name: updated.name, isActive: updated.isActive, sortOrder: updated.sortOrder },
        }),
      );

      return { ...updated, dailyCapacitySets: updated.dailyCapacitySets.toFixed(4) };
    });
  }

  // =========================================================================
  // Stages
  // =========================================================================

  async listStages(ctx: RequestContext, departmentId?: string, includeInactive = false) {
    return this.prisma.withTenantRead(toTenant(ctx), async (tx) => {
      return tx.mfgStage.findMany({
        where: {
          companyId: ctx.companyId,
          ...(departmentId ? { departmentId } : {}),
          ...(includeInactive ? {} : { isActive: true }),
        },
        include: { department: { select: { id: true, code: true, name: true } } },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      });
    });
  }

  async createStage(ctx: RequestContext, meta: RequestMetadata, dto: CreateMfgStageDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const dept = await tx.mfgDepartment.findFirst({
        where: { id: dto.departmentId, companyId: ctx.companyId },
        select: { id: true },
      });
      if (!dept) throw new BusinessRuleException('DEPARTMENT_NOT_FOUND', 'Manufacturing department not found', 422);

      const code = dto.code.trim().toUpperCase();
      const dup = await tx.mfgStage.findFirst({ where: { companyId: ctx.companyId, code }, select: { id: true } });
      if (dup) throw new ConflictException({ code: 'CONFLICT', message: `Stage code "${code}" already exists` });

      const created = await tx.mfgStage.create({
        data: {
          companyId: ctx.companyId,
          departmentId: dto.departmentId,
          code,
          name: dto.name.trim(),
          description: dto.description?.trim() || null,
          defaultDurationMinutes: dto.defaultDurationMinutes ?? 60,
          requiresQc: dto.requiresQc ?? false,
          sortOrder: dto.sortOrder ?? 0,
        },
        include: { department: { select: { id: true, code: true, name: true } } },
      });

      await this.recordConfigVersion(tx, ctx, 'mfg_stage', created.id, 1, created);
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'manufacturing.config.stage_created',
          entityType: 'mfg_stage',
          entityId: created.id,
          after: { code: created.code, name: created.name, departmentId: created.departmentId },
        }),
      );

      return created;
    });
  }

  async updateStage(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateMfgStageDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const existing = await tx.mfgStage.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!existing) throw notFound('Manufacturing stage');
      if (existing.version !== dto.version) {
        throw new ConflictException({ code: 'VERSION_CONFLICT', message: 'Stage was modified by another user' });
      }

      const updated = await tx.mfgStage.update({
        where: { id },
        data: {
          ...(dto.departmentId !== undefined ? { departmentId: dto.departmentId } : {}),
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.description !== undefined ? { description: dto.description?.trim() || null } : {}),
          ...(dto.defaultDurationMinutes !== undefined ? { defaultDurationMinutes: dto.defaultDurationMinutes } : {}),
          ...(dto.requiresQc !== undefined ? { requiresQc: dto.requiresQc } : {}),
          ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          version: { increment: 1 },
        },
        include: { department: { select: { id: true, code: true, name: true } } },
      });

      await this.recordConfigVersion(tx, ctx, 'mfg_stage', updated.id, updated.version, updated);
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'manufacturing.config.stage_updated',
          entityType: 'mfg_stage',
          entityId: id,
          after: { name: updated.name, isActive: updated.isActive },
        }),
      );

      return updated;
    });
  }

  // =========================================================================
  // Workflow Templates (with Parallel / Sequential DAG validation)
  // =========================================================================

  async listWorkflowTemplates(ctx: RequestContext, includeInactive = false) {
    return this.prisma.withTenantRead(toTenant(ctx), async (tx) => {
      const rows = await tx.mfgWorkflowTemplate.findMany({
        where: { companyId: ctx.companyId, ...(includeInactive ? {} : { isActive: true }) },
        include: {
          stages: {
            include: {
              stage: { include: { department: { select: { id: true, code: true, name: true } } } },
            },
            orderBy: { sequenceOrder: 'asc' },
          },
        },
        orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
      });

      return rows.map((t) => ({
        ...t,
        stages: t.stages.map((s) => ({
          ...s,
          targetQtyMultiplier: s.targetQtyMultiplier.toFixed(4),
          dependsOnStageIds: Array.isArray(s.dependsOnStageIdsJson) ? (s.dependsOnStageIdsJson as string[]) : [],
        })),
      }));
    });
  }

  async createWorkflowTemplate(ctx: RequestContext, meta: RequestMetadata, dto: CreateMfgWorkflowTemplateDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const code = dto.code.trim().toUpperCase();
      const dup = await tx.mfgWorkflowTemplate.findFirst({ where: { companyId: ctx.companyId, code }, select: { id: true } });
      if (dup) throw new ConflictException({ code: 'CONFLICT', message: `Workflow template code "${code}" already exists` });

      await this.validateTemplateStages(tx, ctx.companyId, dto.stages);

      if (dto.isDefault) {
        await tx.mfgWorkflowTemplate.updateMany({ where: { companyId: ctx.companyId, isDefault: true }, data: { isDefault: false } });
      }

      const created = await tx.mfgWorkflowTemplate.create({
        data: {
          companyId: ctx.companyId,
          code,
          name: dto.name.trim(),
          description: dto.description?.trim() || null,
          productCategoryId: dto.productCategoryId ?? null,
          isDefault: dto.isDefault ?? false,
          stages: {
            create: dto.stages.map((s) => ({
              companyId: ctx.companyId,
              stageId: s.stageId,
              sequenceOrder: s.sequenceOrder,
              dependsOnStageIdsJson: (s.dependsOnStageIds ?? []) as Prisma.InputJsonValue,
              targetQtyMultiplier: D(s.targetQtyMultiplier ?? '1'),
              estimatedMinutes: s.estimatedMinutes ?? 60,
            })),
          },
        },
        include: { stages: { orderBy: { sequenceOrder: 'asc' } } },
      });

      await this.recordConfigVersion(tx, ctx, 'mfg_workflow_template', created.id, 1, created);
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'manufacturing.config.workflow_template_created',
          entityType: 'mfg_workflow_template',
          entityId: created.id,
          after: { code: created.code, name: created.name, stageCount: created.stages.length },
        }),
      );

      return created;
    });
  }

  async updateWorkflowTemplate(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateMfgWorkflowTemplateDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const existing = await tx.mfgWorkflowTemplate.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!existing) throw notFound('Workflow template');
      if (existing.version !== dto.version) {
        throw new ConflictException({ code: 'VERSION_CONFLICT', message: 'Workflow template was modified by another user' });
      }

      if (dto.stages) {
        await this.validateTemplateStages(tx, ctx.companyId, dto.stages);
      }

      if (dto.isDefault) {
        await tx.mfgWorkflowTemplate.updateMany({
          where: { companyId: ctx.companyId, isDefault: true, id: { not: id } },
          data: { isDefault: false },
        });
      }

      if (dto.stages) {
        await tx.mfgWorkflowTemplateStage.deleteMany({ where: { companyId: ctx.companyId, templateId: id } });
      }

      const updated = await tx.mfgWorkflowTemplate.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.description !== undefined ? { description: dto.description?.trim() || null } : {}),
          ...(dto.productCategoryId !== undefined ? { productCategoryId: dto.productCategoryId } : {}),
          ...(dto.isDefault !== undefined ? { isDefault: dto.isDefault } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          version: { increment: 1 },
          ...(dto.stages
            ? {
                stages: {
                  create: dto.stages.map((s) => ({
                    companyId: ctx.companyId,
                    stageId: s.stageId,
                    sequenceOrder: s.sequenceOrder,
                    dependsOnStageIdsJson: (s.dependsOnStageIds ?? []) as Prisma.InputJsonValue,
                    targetQtyMultiplier: D(s.targetQtyMultiplier ?? '1'),
                    estimatedMinutes: s.estimatedMinutes ?? 60,
                  })),
                },
              }
            : {}),
        },
        include: { stages: { orderBy: { sequenceOrder: 'asc' } } },
      });

      await this.recordConfigVersion(tx, ctx, 'mfg_workflow_template', updated.id, updated.version, updated);
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'manufacturing.config.workflow_template_updated',
          entityType: 'mfg_workflow_template',
          entityId: id,
          after: { name: updated.name, isActive: updated.isActive },
        }),
      );

      return updated;
    });
  }

  // =========================================================================
  // Status Workflow Configs & Custom Fields
  // =========================================================================

  async listStatusConfigs(ctx: RequestContext) {
    return this.prisma.withTenantRead(toTenant(ctx), async (tx) => {
      const rows = await tx.mfgStatusConfig.findMany({
        where: { companyId: ctx.companyId },
        orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
      });
      return rows.map((r) => ({
        ...r,
        allowedNextCodes: Array.isArray(r.allowedNextCodesJson) ? (r.allowedNextCodesJson as string[]) : [],
      }));
    });
  }

  async upsertStatusConfig(ctx: RequestContext, meta: RequestMetadata, dto: UpsertMfgStatusConfigDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const code = dto.code.trim().toLowerCase();
      const existing = await tx.mfgStatusConfig.findFirst({ where: { companyId: ctx.companyId, code } });
      const saved = existing
        ? await tx.mfgStatusConfig.update({
            where: { id: existing.id },
            data: {
              label: dto.label.trim(),
              ...(dto.colorTone !== undefined ? { colorTone: dto.colorTone } : {}),
              ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
              ...(dto.allowedNextCodes !== undefined ? { allowedNextCodesJson: dto.allowedNextCodes as Prisma.InputJsonValue } : {}),
              ...(dto.isTerminal !== undefined ? { isTerminal: dto.isTerminal } : {}),
              ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
            },
          })
        : await tx.mfgStatusConfig.create({
            data: {
              companyId: ctx.companyId,
              code,
              label: dto.label.trim(),
              colorTone: dto.colorTone ?? 'neutral',
              sortOrder: dto.sortOrder ?? 0,
              allowedNextCodesJson: (dto.allowedNextCodes ?? []) as Prisma.InputJsonValue,
              isTerminal: dto.isTerminal ?? false,
              isActive: dto.isActive ?? true,
            },
          });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'manufacturing.config.status_upserted',
          entityType: 'mfg_status_config',
          entityId: saved.id,
          after: { code: saved.code, label: saved.label, isActive: saved.isActive },
        }),
      );

      return {
        ...saved,
        allowedNextCodes: Array.isArray(saved.allowedNextCodesJson) ? (saved.allowedNextCodesJson as string[]) : [],
      };
    });
  }

  async listCustomFields(ctx: RequestContext, entityType?: CustomFieldEntity) {
    return this.prisma.withTenantRead(toTenant(ctx), async (tx) => {
      const rows = await tx.mfgCustomField.findMany({
        where: { companyId: ctx.companyId, ...(entityType ? { entityType } : {}) },
        orderBy: [{ entityType: 'asc' }, { sortOrder: 'asc' }, { label: 'asc' }],
      });
      return rows.map((r) => ({
        ...r,
        options: Array.isArray(r.optionsJson) ? (r.optionsJson as string[]) : [],
      }));
    });
  }

  async upsertCustomField(ctx: RequestContext, meta: RequestMetadata, dto: UpsertMfgCustomFieldDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const fieldKey = dto.fieldKey.trim().toLowerCase();
      const existing = await tx.mfgCustomField.findFirst({
        where: { companyId: ctx.companyId, entityType: dto.entityType, fieldKey },
      });

      const saved = existing
        ? await tx.mfgCustomField.update({
            where: { id: existing.id },
            data: {
              label: dto.label.trim(),
              ...(dto.fieldType !== undefined ? { fieldType: dto.fieldType } : {}),
              ...(dto.options !== undefined ? { optionsJson: dto.options as Prisma.InputJsonValue } : {}),
              ...(dto.isRequired !== undefined ? { isRequired: dto.isRequired } : {}),
              ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
              ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
            },
          })
        : await tx.mfgCustomField.create({
            data: {
              companyId: ctx.companyId,
              entityType: dto.entityType,
              fieldKey,
              label: dto.label.trim(),
              fieldType: dto.fieldType ?? 'text',
              optionsJson: (dto.options ?? []) as Prisma.InputJsonValue,
              isRequired: dto.isRequired ?? false,
              sortOrder: dto.sortOrder ?? 0,
              isActive: dto.isActive ?? true,
            },
          });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'manufacturing.config.custom_field_upserted',
          entityType: 'mfg_custom_field',
          entityId: saved.id,
          after: { entityType: saved.entityType, fieldKey: saved.fieldKey, label: saved.label },
        }),
      );

      return { ...saved, options: Array.isArray(saved.optionsJson) ? (saved.optionsJson as string[]) : [] };
    });
  }

  // =========================================================================
  // Seed Default Furniture Manufacturing Configuration (Idempotent)
  // =========================================================================

  async seedFurnitureDefaults(ctx: RequestContext, meta: RequestMetadata) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const stageIdByCode = new Map<string, string>();
      let departmentsCreated = 0;
      let stagesCreated = 0;

      for (const def of DEFAULT_DEPARTMENTS) {
        let dept = await tx.mfgDepartment.findFirst({ where: { companyId: ctx.companyId, code: def.code } });
        if (!dept) {
          dept = await tx.mfgDepartment.create({
            data: {
              companyId: ctx.companyId,
              code: def.code,
              name: def.name,
              sortOrder: def.sortOrder,
              dailyCapacitySets: D(def.dailyCapacitySets),
            },
          });
          departmentsCreated++;
        }

        let stage = await tx.mfgStage.findFirst({ where: { companyId: ctx.companyId, code: def.stageCode } });
        if (!stage) {
          stage = await tx.mfgStage.create({
            data: {
              companyId: ctx.companyId,
              departmentId: dept.id,
              code: def.stageCode,
              name: def.stageName,
              defaultDurationMinutes: def.duration,
              requiresQc: def.qc,
              sortOrder: def.sortOrder,
            },
          });
          stagesCreated++;
        }
        stageIdByCode.set(def.stageCode, stage.id);
      }

      // Default Sofa Workflow Template with parallel Timber + Foam + Fabric Cutting
      let templateCreated = false;
      const existingTpl = await tx.mfgWorkflowTemplate.findFirst({
        where: { companyId: ctx.companyId, code: 'SOFA-STD' },
      });
      if (!existingTpl) {
        const idOf = (code: string) => stageIdByCode.get(code)!;
        await tx.mfgWorkflowTemplate.create({
          data: {
            companyId: ctx.companyId,
            code: 'SOFA-STD',
            name: 'Standard Sofa & Furniture Workflow',
            description: 'Parallel Timber & Frame, Foam, and Fabric Cutting feeding into Sewing, Upholstery, Finishing, QC, and Packing.',
            isDefault: true,
            stages: {
              create: [
                { companyId: ctx.companyId, stageId: idOf('STG_TIMBER'), sequenceOrder: 10, dependsOnStageIdsJson: [], estimatedMinutes: 120 },
                { companyId: ctx.companyId, stageId: idOf('STG_FOAM'), sequenceOrder: 10, dependsOnStageIdsJson: [], estimatedMinutes: 60 },
                { companyId: ctx.companyId, stageId: idOf('STG_CUTTING'), sequenceOrder: 10, dependsOnStageIdsJson: [], estimatedMinutes: 60 },
                { companyId: ctx.companyId, stageId: idOf('STG_SEWING'), sequenceOrder: 20, dependsOnStageIdsJson: [idOf('STG_CUTTING')], estimatedMinutes: 90 },
                {
                  companyId: ctx.companyId,
                  stageId: idOf('STG_UPHOLSTERY'),
                  sequenceOrder: 30,
                  dependsOnStageIdsJson: [idOf('STG_TIMBER'), idOf('STG_FOAM'), idOf('STG_SEWING')],
                  estimatedMinutes: 120,
                },
                { companyId: ctx.companyId, stageId: idOf('STG_FINISHING'), sequenceOrder: 40, dependsOnStageIdsJson: [idOf('STG_UPHOLSTERY')], estimatedMinutes: 60 },
                { companyId: ctx.companyId, stageId: idOf('STG_QC'), sequenceOrder: 50, dependsOnStageIdsJson: [idOf('STG_FINISHING')], estimatedMinutes: 30 },
                { companyId: ctx.companyId, stageId: idOf('STG_PACKING'), sequenceOrder: 60, dependsOnStageIdsJson: [idOf('STG_QC')], estimatedMinutes: 30 },
              ],
            },
          },
        });
        templateCreated = true;
      }

      let statusesCreated = 0;
      for (const s of DEFAULT_STATUSES) {
        const exists = await tx.mfgStatusConfig.findFirst({ where: { companyId: ctx.companyId, code: s.code } });
        if (!exists) {
          await tx.mfgStatusConfig.create({
            data: {
              companyId: ctx.companyId,
              code: s.code,
              label: s.label,
              colorTone: s.colorTone,
              sortOrder: s.sortOrder,
              allowedNextCodesJson: s.allowedNextCodes as Prisma.InputJsonValue,
              isTerminal: s.isTerminal,
              isSystem: true,
              isActive: true,
            },
          });
          statusesCreated++;
        }
      }

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'manufacturing.config.defaults_seeded',
          entityType: 'mfg_config',
          entityId: randomUUID(),
          after: { departmentsCreated, stagesCreated, templateCreated, statusesCreated },
        }),
      );

      return { departmentsCreated, stagesCreated, templateCreated, statusesCreated };
    });
  }

  // =========================================================================
  // Helpers
  // =========================================================================

  private async validateTemplateStages(
    tx: Tx,
    companyId: string,
    stages: { stageId: string; dependsOnStageIds?: string[] }[],
  ) {
    const ids = stages.map((s) => s.stageId);
    const unique = new Set(ids);
    if (unique.size !== ids.length) {
      throw new BusinessRuleException('DUPLICATE_STAGE', 'Duplicate stage in workflow template', 422);
    }
    const found = await tx.mfgStage.findMany({
      where: { companyId, id: { in: [...unique] } },
      select: { id: true },
    });
    if (found.length !== unique.size) {
      throw new BusinessRuleException('STAGE_NOT_FOUND', 'One or more stages in workflow template were not found', 422);
    }

    // Validate dependency references and check for cycles (Kahn's algorithm)
    const adj = new Map<string, string[]>();
    const inDeg = new Map<string, number>();
    for (const id of unique) {
      adj.set(id, []);
      inDeg.set(id, 0);
    }
    for (const s of stages) {
      for (const dep of s.dependsOnStageIds ?? []) {
        if (!unique.has(dep) || dep === s.stageId) {
          throw new BusinessRuleException('INVALID_DEPENDENCY', 'Stage dependency must reference another stage in the same template', 422);
        }
        adj.get(dep)!.push(s.stageId);
        inDeg.set(s.stageId, (inDeg.get(s.stageId) ?? 0) + 1);
      }
    }
    const queue = [...inDeg.entries()].filter(([, d]) => d === 0).map(([id]) => id);
    let visited = 0;
    while (queue.length > 0) {
      const cur = queue.shift()!;
      visited++;
      for (const next of adj.get(cur) ?? []) {
        const nd = (inDeg.get(next) ?? 0) - 1;
        inDeg.set(next, nd);
        if (nd === 0) queue.push(next);
      }
    }
    if (visited !== unique.size) {
      throw new BusinessRuleException('CYCLIC_WORKFLOW', 'Workflow template stages contain a circular dependency', 422);
    }
  }

  private async recordConfigVersion(
    tx: Tx,
    ctx: RequestContext,
    entityType: string,
    entityId: string,
    versionNumber: number,
    snapshot: unknown,
  ) {
    await tx.mfgConfigVersion.create({
      data: {
        companyId: ctx.companyId,
        entityType,
        entityId,
        versionNumber,
        snapshotJson: JSON.parse(JSON.stringify(snapshot)) as Prisma.InputJsonValue,
        changedBy: ctx.userId,
      },
    });
  }
}
