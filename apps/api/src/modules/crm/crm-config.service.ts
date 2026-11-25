import { Injectable } from '@nestjs/common';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { buildOrderBy, pageArgs, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { notFound, versionMismatch } from '../rbac/guards';
import {
  AddStageDto, CreateCodeNameDto, CreatePipelineDto, CreateScoringRuleDto, ListConfigDto, ReorderStagesDto, UpdateCodeNameDto, UpdatePipelineDto,
  UpdateScoringRuleDto, UpdateStageDto,
} from './dto/config.dto';
import { invalid, Tx } from './crm.shared';

const stageView = (s: { id: string; name: string; position: number; probability: Prisma.Decimal; isActive: boolean; version: number }) => ({
  id: s.id, name: s.name, position: s.position, probability: s.probability.toFixed(2), isActive: s.isActive, version: s.version,
});
type PipelineRow = Prisma.CrmPipelineGetPayload<{ include: { stages: true } }>;
const pipelineView = (p: PipelineRow) => ({
  id: p.id, name: p.name, isDefault: p.isDefault, isActive: p.isActive, version: p.version,
  stages: [...p.stages].sort((a, b) => a.position - b.position).map(stageView),
});
const codeName = (r: { id: string; code: string; name: string; isActive: boolean; version: number }) => ({ id: r.id, code: r.code, name: r.name, isActive: r.isActive, version: r.version });
const ruleView = (r: Prisma.CrmScoringRuleGetPayload<object>) => ({
  id: r.id, name: r.name, field: r.field, operator: r.operator, value: r.value, points: r.points, isActive: r.isActive, version: r.version,
});

/** Lead sources, customer categories, scoring rules and pipelines: the configurable catalogues of the CRM. */
@Injectable()
export class CrmConfigService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ----------------------------------------------------- code/name catalogues

  private async listCodeName(ctx: RequestContext, q: ListConfigDto, kind: 'source' | 'category') {
    const where = { ...(q.includeInactive ? {} : { isActive: true }), ...(q.q ? { OR: [{ code: { contains: q.q, mode: 'insensitive' as const } }, { name: { contains: q.q, mode: 'insensitive' as const } }] } : {}) };
    const orderBy = buildOrderBy(q.sort, ['code', 'name'], 'name');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [items, total] = kind === 'source'
        ? await Promise.all([tx.crmLeadSource.findMany({ where, orderBy, ...pageArgs(q) }), tx.crmLeadSource.count({ where })])
        : await Promise.all([tx.crmCustomerCategory.findMany({ where, orderBy, ...pageArgs(q) }), tx.crmCustomerCategory.count({ where })]);
      return toPage(items.map(codeName), total, q);
    });
  }

  private async createCodeName(ctx: RequestContext, meta: RequestMetadata, dto: CreateCodeNameDto, kind: 'source' | 'category') {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const data = { companyId: ctx.companyId, code: dto.code.toUpperCase(), name: dto.name.trim() };
      const exists = kind === 'source'
        ? await tx.crmLeadSource.findFirst({ where: { companyId: ctx.companyId, code: data.code } })
        : await tx.crmCustomerCategory.findFirst({ where: { companyId: ctx.companyId, code: data.code } });
      if (exists) throw new BusinessRuleException('DUPLICATE_CODE', `A ${kind} with code ${data.code} already exists`, 409);
      const row = kind === 'source' ? await tx.crmLeadSource.create({ data }) : await tx.crmCustomerCategory.create({ data });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'crm', action: `create_${kind}`, entityType: `crm_${kind}`, entityId: row.id, after: codeName(row) }));
      return codeName(row);
    });
  }

  private async updateCodeName(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateCodeNameDto, kind: 'source' | 'category') {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const { version, ...fields } = dto;
      const data = { ...fields, ...(fields.name ? { name: fields.name.trim() } : {}), version: { increment: 1 } };
      const before = kind === 'source' ? await tx.crmLeadSource.findFirst({ where: { id } }) : await tx.crmCustomerCategory.findFirst({ where: { id } });
      if (!before) throw notFound(kind === 'source' ? 'Lead source' : 'Customer category');
      const res = kind === 'source'
        ? await tx.crmLeadSource.updateMany({ where: { id, version }, data })
        : await tx.crmCustomerCategory.updateMany({ where: { id, version }, data });
      if (res.count === 0) throw versionMismatch();
      const after = kind === 'source' ? await tx.crmLeadSource.findUniqueOrThrow({ where: { id } }) : await tx.crmCustomerCategory.findUniqueOrThrow({ where: { id } });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'crm', action: `update_${kind}`, entityType: `crm_${kind}`, entityId: id, before: codeName(before), after: codeName(after) }));
      return codeName(after);
    });
  }

  listSources(ctx: RequestContext, q: ListConfigDto) { return this.listCodeName(ctx, q, 'source'); }
  createSource(ctx: RequestContext, meta: RequestMetadata, dto: CreateCodeNameDto) { return this.createCodeName(ctx, meta, dto, 'source'); }
  updateSource(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateCodeNameDto) { return this.updateCodeName(ctx, meta, id, dto, 'source'); }
  listCategories(ctx: RequestContext, q: ListConfigDto) { return this.listCodeName(ctx, q, 'category'); }
  createCategory(ctx: RequestContext, meta: RequestMetadata, dto: CreateCodeNameDto) { return this.createCodeName(ctx, meta, dto, 'category'); }
  updateCategory(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateCodeNameDto) { return this.updateCodeName(ctx, meta, id, dto, 'category'); }

  // ---------------------------------------------------------- scoring rules

  async listRules(ctx: RequestContext, includeInactive: boolean) {
    const rows = await this.prisma.withTenant(toTenant(ctx), (tx) =>
      tx.crmScoringRule.findMany({ where: includeInactive ? {} : { isActive: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }));
    return rows.map(ruleView);
  }

  /** Operators that compare against a value need one; is_set / is_empty must not carry one. */
  private checkRule(r: { operator: string; value?: string | null }): void {
    const needs = !['is_set', 'is_empty'].includes(r.operator);
    if (needs && (r.value === undefined || r.value === null || r.value.trim() === '')) throw invalid('value', `is required for operator ${r.operator}`);
  }

  async createRule(ctx: RequestContext, meta: RequestMetadata, dto: CreateScoringRuleDto) {
    this.checkRule(dto);
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const keep = !['is_set', 'is_empty'].includes(dto.operator);
      const row = await tx.crmScoringRule.create({
        data: { companyId: ctx.companyId, name: dto.name.trim(), field: dto.field, operator: dto.operator, value: keep ? dto.value!.trim() : null, points: dto.points },
      });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'crm', action: 'create_scoring_rule', entityType: 'crm_scoring_rule', entityId: row.id, after: ruleView(row) }));
      return ruleView(row);
    });
  }

  async updateRule(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateScoringRuleDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await tx.crmScoringRule.findFirst({ where: { id } });
      if (!before) throw notFound('Scoring rule');
      const { version, ...fields } = dto;
      const merged = { operator: fields.operator ?? before.operator, value: fields.value === undefined ? before.value : fields.value };
      this.checkRule(merged);
      const data = {
        ...fields, ...(fields.name ? { name: fields.name.trim() } : {}),
        ...(['is_set', 'is_empty'].includes(merged.operator) ? { value: null } : fields.value !== undefined ? { value: fields.value?.trim() ?? null } : {}),
        version: { increment: 1 },
      };
      const res = await tx.crmScoringRule.updateMany({ where: { id, version }, data });
      if (res.count === 0) throw versionMismatch();
      const after = await tx.crmScoringRule.findUniqueOrThrow({ where: { id } });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'crm', action: 'update_scoring_rule', entityType: 'crm_scoring_rule', entityId: id, before: ruleView(before), after: ruleView(after) }));
      return ruleView(after);
    });
  }

  /** Active rules for the scoring engine (called inside the lead transaction). */
  activeRules(tx: Tx) {
    return tx.crmScoringRule.findMany({ where: { isActive: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
  }

  // -------------------------------------------------------------- pipelines

  async listPipelines(ctx: RequestContext, includeInactive: boolean) {
    const rows = await this.prisma.withTenant(toTenant(ctx), (tx) =>
      tx.crmPipeline.findMany({ where: includeInactive ? {} : { isActive: true }, include: { stages: true }, orderBy: [{ isDefault: 'desc' }, { name: 'asc' }] }));
    return rows.map(pipelineView);
  }

  async getPipeline(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const p = await tx.crmPipeline.findFirst({ where: { id }, include: { stages: true } });
      if (!p) throw notFound('Pipeline');
      return pipelineView(p);
    });
  }

  private async makeDefault(tx: Tx, id: string): Promise<void> {
    await tx.crmPipeline.updateMany({ where: { isDefault: true, NOT: { id } }, data: { isDefault: false } });
    await tx.crmPipeline.update({ where: { id }, data: { isDefault: true } });
  }

  async createPipeline(ctx: RequestContext, meta: RequestMetadata, dto: CreatePipelineDto) {
    const names = dto.stages.map((s) => s.name.trim().toLowerCase());
    if (new Set(names).size !== names.length) throw invalid('stages', 'stage names must be unique within a pipeline');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      if (await tx.crmPipeline.findFirst({ where: { companyId: ctx.companyId, name: dto.name.trim() } })) throw new BusinessRuleException('DUPLICATE_PIPELINE', 'A pipeline with this name already exists', 409);
      const first = (await tx.crmPipeline.count()) === 0;
      const p = await tx.crmPipeline.create({
        data: {
          companyId: ctx.companyId, name: dto.name.trim(),
          stages: { create: dto.stages.map((s, i) => ({ companyId: ctx.companyId, name: s.name.trim(), position: i + 1, probability: s.probability })) },
        },
        include: { stages: true },
      });
      if (dto.isDefault || first) await this.makeDefault(tx, p.id);
      const out = await tx.crmPipeline.findUniqueOrThrow({ where: { id: p.id }, include: { stages: true } });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'crm', action: 'create_pipeline', entityType: 'crm_pipeline', entityId: p.id, after: pipelineView(out) }));
      return pipelineView(out);
    });
  }

  async updatePipeline(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdatePipelineDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await tx.crmPipeline.findFirst({ where: { id }, include: { stages: true } });
      if (!before) throw notFound('Pipeline');
      if (dto.isActive === false && (before.isDefault || dto.isDefault)) throw new BusinessRuleException('DEFAULT_PIPELINE_ACTIVE', 'The default pipeline cannot be deactivated; make another pipeline the default first', 422);
      if (dto.isDefault === false && before.isDefault) throw new BusinessRuleException('DEFAULT_PIPELINE_REQUIRED', 'Make another pipeline the default instead', 422);
      if (dto.isActive === false) {
        const open = await tx.crmOpportunity.count({ where: { pipelineId: id, status: 'open' } });
        if (open > 0) throw new BusinessRuleException('PIPELINE_IN_USE', `${open} open opportunit${open === 1 ? 'y uses' : 'ies use'} this pipeline`, 422);
      }
      if (dto.name && (await tx.crmPipeline.findFirst({ where: { name: dto.name.trim(), NOT: { id } } }))) throw new BusinessRuleException('DUPLICATE_PIPELINE', 'A pipeline with this name already exists', 409);
      const res = await tx.crmPipeline.updateMany({
        where: { id, version: dto.version },
        data: { ...(dto.name ? { name: dto.name.trim() } : {}), ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}), version: { increment: 1 } },
      });
      if (res.count === 0) throw versionMismatch();
      if (dto.isDefault) await this.makeDefault(tx, id);
      const after = await tx.crmPipeline.findUniqueOrThrow({ where: { id }, include: { stages: true } });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'crm', action: 'update_pipeline', entityType: 'crm_pipeline', entityId: id, before: pipelineView(before), after: pipelineView(after) }));
      return pipelineView(after);
    });
  }

  private async lockPipeline(tx: Tx, id: string): Promise<void> {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM crm_pipelines WHERE id = ${id}::uuid FOR UPDATE`;
    if (rows.length === 0) throw notFound('Pipeline');
  }

  async addStage(ctx: RequestContext, meta: RequestMetadata, pipelineId: string, dto: AddStageDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await this.lockPipeline(tx, pipelineId);
      const stages = await tx.crmPipelineStage.findMany({ where: { pipelineId }, orderBy: { position: 'asc' } });
      if (stages.some((s) => s.name.toLowerCase() === dto.name.trim().toLowerCase())) throw new BusinessRuleException('DUPLICATE_STAGE', 'A stage with this name already exists in the pipeline', 409);
      if (stages.length >= 20) throw new BusinessRuleException('TOO_MANY_STAGES', 'A pipeline can have at most 20 stages', 422);
      const position = Math.min(dto.position ?? stages.length + 1, stages.length + 1);
      for (const s of stages.filter((x) => x.position >= position).reverse()) await tx.crmPipelineStage.update({ where: { id: s.id }, data: { position: s.position + 1 } });
      const created = await tx.crmPipelineStage.create({ data: { companyId: ctx.companyId, pipelineId, name: dto.name.trim(), position, probability: dto.probability } });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'crm', action: 'add_stage', entityType: 'crm_pipeline', entityId: pipelineId, after: stageView(created) }));
      return pipelineView(await tx.crmPipeline.findUniqueOrThrow({ where: { id: pipelineId }, include: { stages: true } }));
    });
  }

  async updateStage(ctx: RequestContext, meta: RequestMetadata, pipelineId: string, stageId: string, dto: UpdateStageDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await this.lockPipeline(tx, pipelineId);
      const before = await tx.crmPipelineStage.findFirst({ where: { id: stageId, pipelineId } });
      if (!before) throw notFound('Stage');
      if (dto.isActive === false) {
        const open = await tx.crmOpportunity.count({ where: { stageId, status: 'open' } });
        if (open > 0) throw new BusinessRuleException('STAGE_IN_USE', `${open} open opportunit${open === 1 ? 'y is' : 'ies are'} in this stage; move them first`, 422);
        if ((await tx.crmPipelineStage.count({ where: { pipelineId, isActive: true, NOT: { id: stageId } } })) === 0) throw new BusinessRuleException('LAST_STAGE', 'A pipeline needs at least one active stage', 422);
      }
      if (dto.name && (await tx.crmPipelineStage.findFirst({ where: { pipelineId, name: dto.name.trim(), NOT: { id: stageId } } }))) throw new BusinessRuleException('DUPLICATE_STAGE', 'A stage with this name already exists in the pipeline', 409);
      const { version, ...fields } = dto;
      const res = await tx.crmPipelineStage.updateMany({ where: { id: stageId, version }, data: { ...fields, ...(fields.name ? { name: fields.name.trim() } : {}), version: { increment: 1 } } });
      if (res.count === 0) throw versionMismatch();
      const after = await tx.crmPipelineStage.findUniqueOrThrow({ where: { id: stageId } });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'crm', action: 'update_stage', entityType: 'crm_pipeline', entityId: pipelineId, before: stageView(before), after: stageView(after) }));
      return pipelineView(await tx.crmPipeline.findUniqueOrThrow({ where: { id: pipelineId }, include: { stages: true } }));
    });
  }

  /** Reorders ALL stages of the pipeline: the request must list every stage exactly once. */
  async reorderStages(ctx: RequestContext, meta: RequestMetadata, pipelineId: string, dto: ReorderStagesDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await this.lockPipeline(tx, pipelineId);
      const stages = await tx.crmPipelineStage.findMany({ where: { pipelineId } });
      const given = new Set(dto.stageIds);
      if (given.size !== dto.stageIds.length || given.size !== stages.length || !stages.every((s) => given.has(s.id))) {
        throw invalid('stageIds', 'must list every stage of the pipeline exactly once');
      }
      for (const [i, id] of dto.stageIds.entries()) await tx.crmPipelineStage.update({ where: { id }, data: { position: i + 1 } });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'crm', action: 'reorder_stages', entityType: 'crm_pipeline', entityId: pipelineId, after: { order: dto.stageIds } }));
      return pipelineView(await tx.crmPipeline.findUniqueOrThrow({ where: { id: pipelineId }, include: { stages: true } }));
    });
  }
}
