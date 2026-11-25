import { Injectable } from '@nestjs/common';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { buildOrderBy, pageArgs, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { notFound, versionMismatch } from '../rbac/guards';
import { CustomersService } from './customers.service';
import { dec, money, weighted } from './crm.logic';
import { assertBranch, assertCompanyUser, branchScope, companyCurrency, invalid, isoDate, ownerScope, parseDate, Tx } from './crm.shared';
import {
  CreateOpportunityDto, ForecastDto, ListOpportunitiesDto, LoseOpportunityDto, MoveStageDto, PipelineReportDto, UpdateOpportunityDto, WinOpportunityDto,
} from './dto/opportunity.dto';

const include = {
  pipeline: { select: { id: true, name: true } },
  stage: { select: { id: true, name: true, position: true } },
  customer: { select: { id: true, customerCode: true, name: true } },
  lead: { select: { id: true, leadNo: true, firstName: true, lastName: true } },
} satisfies Prisma.CrmOpportunityInclude;
type Row = Prisma.CrmOpportunityGetPayload<{ include: typeof include }>;

export interface CreateOpportunityInput {
  name: string;
  customerId?: string | null;
  leadId?: string | null;
  pipelineId?: string | null;
  stageId?: string | null;
  value: string;
  currency?: string | null;
  expectedCloseDate?: string | null;
  probability?: number | null;
  ownerId?: string | null;
  branchId?: string | null;
}

const OPEN_ONLY = new BusinessRuleException('OPPORTUNITY_CLOSED', 'This opportunity is already closed', 422);

@Injectable()
export class OpportunitiesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly customers: CustomersService,
  ) {}

  // ------------------------------------------------------------------ views

  private view(o: Row) {
    return {
      id: o.id, name: o.name, status: o.status, pipeline: o.pipeline, stage: o.stage, customer: o.customer,
      lead: o.lead ? { id: o.lead.id, leadNo: o.lead.leadNo, name: `${o.lead.firstName} ${o.lead.lastName}` } : null,
      value: money(o.value), currency: o.currency, expectedCloseDate: isoDate(o.expectedCloseDate), probability: o.probability.toFixed(2),
      weightedValue: money(weighted(o.value, o.probability)), ownerId: o.ownerId, branchId: o.branchId, closeReason: o.closeReason, closedAt: o.closedAt,
      stageEnteredAt: o.stageEnteredAt, version: o.version, createdAt: o.createdAt,
    };
  }

  private snapshot(o: Row) {
    return { name: o.name, status: o.status, stageId: o.stageId, customerId: o.customerId, leadId: o.leadId, value: money(o.value), probability: o.probability.toFixed(2), ownerId: o.ownerId, expectedCloseDate: isoDate(o.expectedCloseDate) };
  }

  private scope(ctx: RequestContext): Prisma.CrmOpportunityWhereInput {
    return { companyId: ctx.companyId, AND: [branchScope(ctx), ownerScope(ctx, ['ownerId'])] };
  }

  private async load(tx: Tx, ctx: RequestContext, id: string): Promise<Row> {
    const o = await tx.crmOpportunity.findFirst({ where: { id, ...this.scope(ctx) }, include });
    if (!o) throw notFound('Opportunity');
    return o;
  }

  private async history(tx: Tx, ctx: RequestContext, oppId: string, change: { changeType: string; fromStageId?: string | null; toStageId?: string | null; note?: string | null }) {
    await tx.crmOpportunityHistory.create({ data: { companyId: ctx.companyId, opportunityId: oppId, changedBy: ctx.userId, ...change } });
  }

  // ---------------------------------------------------------------- queries

  async list(ctx: RequestContext, q: ListOpportunitiesDto) {
    const where: Prisma.CrmOpportunityWhereInput = {
      AND: [this.scope(ctx), {
        ...(q.status ? { status: q.status } : {}), ...(q.pipelineId ? { pipelineId: q.pipelineId } : {}), ...(q.stageId ? { stageId: q.stageId } : {}),
        ...(q.customerId ? { customerId: q.customerId } : {}), ...(q.leadId ? { leadId: q.leadId } : {}), ...(q.ownerId ? { ownerId: q.ownerId } : {}),
        ...(q.q ? { name: { contains: q.q, mode: 'insensitive' } } : {}),
      }],
    };
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const items = await tx.crmOpportunity.findMany({ where, include, orderBy: buildOrderBy(q.sort, ['name', 'value', 'expectedCloseDate', 'createdAt', 'status'], '-createdAt'), ...pageArgs(q) });
      return toPage(items.map((o) => this.view(o)), await tx.crmOpportunity.count({ where }), q);
    });
  }

  async get(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => this.view(await this.load(tx, ctx, id)));
  }

  async stageHistory(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await this.load(tx, ctx, id);
      const [rows, stages] = await Promise.all([
        tx.crmOpportunityHistory.findMany({ where: { opportunityId: id }, orderBy: { seq: 'asc' } }),
        tx.crmPipelineStage.findMany({ select: { id: true, name: true } }),
      ]);
      const name = (sid: string | null) => (sid ? (stages.find((s) => s.id === sid)?.name ?? null) : null);
      return rows.map((h) => ({ id: h.id, changeType: h.changeType, fromStage: name(h.fromStageId), toStage: name(h.toStageId), note: h.note, changedBy: h.changedBy, at: h.createdAt }));
    });
  }

  // ----------------------------------------------------------------- create

  /** Creates an opportunity in the caller's transaction (also used by lead conversion). */
  async createInTx(tx: Tx, ctx: RequestContext, meta: RequestMetadata, input: CreateOpportunityInput, opts: { skipLeadScope?: boolean } = {}) {
    if (!input.customerId && !input.leadId) throw invalid('customerId', 'an opportunity needs a customer or a lead');
    if (input.customerId) await this.customers.assertActive(tx, ctx.companyId, input.customerId);
    if (input.leadId && !opts.skipLeadScope) {
      const lead = await tx.crmLead.findFirst({ where: { id: input.leadId, companyId: ctx.companyId, AND: [branchScope(ctx), ownerScope(ctx, ['ownerId'])] }, select: { id: true } });
      if (!lead) throw notFound('Lead');
    }
    await Promise.all([assertCompanyUser(tx, ctx.companyId, input.ownerId, 'Owner'), assertBranch(tx, ctx, input.branchId)]);
    const expected = input.expectedCloseDate ? parseDate(input.expectedCloseDate, 'expectedCloseDate') : null;

    let pipelineId = input.pipelineId ?? null;
    if (input.stageId && !pipelineId) pipelineId = (await tx.crmPipelineStage.findFirst({ where: { id: input.stageId }, select: { pipelineId: true } }))?.pipelineId ?? null;
    const pipeline = pipelineId
      ? await tx.crmPipeline.findFirst({ where: { id: pipelineId, isActive: true } })
      : await tx.crmPipeline.findFirst({ where: { isDefault: true, isActive: true } });
    if (!pipeline) throw new BusinessRuleException(pipelineId ? 'PIPELINE_NOT_FOUND' : 'NO_DEFAULT_PIPELINE', pipelineId ? 'Pipeline not found or inactive' : 'No default pipeline is configured', 422);
    const stage = input.stageId
      ? await tx.crmPipelineStage.findFirst({ where: { id: input.stageId, pipelineId: pipeline.id, isActive: true } })
      : await tx.crmPipelineStage.findFirst({ where: { pipelineId: pipeline.id, isActive: true }, orderBy: { position: 'asc' } });
    if (!stage) throw new BusinessRuleException('STAGE_NOT_FOUND', 'Stage not found in this pipeline or inactive', 422);

    const created = await tx.crmOpportunity.create({
      data: {
        companyId: ctx.companyId, name: input.name.trim(), pipelineId: pipeline.id, stageId: stage.id, customerId: input.customerId ?? null, leadId: input.leadId ?? null,
        value: dec(input.value), currency: input.currency ?? (await companyCurrency(tx, ctx.companyId)), expectedCloseDate: expected,
        probability: input.probability === undefined || input.probability === null ? stage.probability : dec(input.probability),
        ownerId: input.ownerId ?? ctx.userId, branchId: input.branchId ?? null, createdBy: ctx.userId,
      },
      include,
    });
    await this.history(tx, ctx, created.id, { changeType: 'created', toStageId: stage.id });
    await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'crm', action: 'create_opportunity', entityType: 'crm_opportunity', entityId: created.id, after: this.snapshot(created) }));
    return created;
  }

  async create(ctx: RequestContext, meta: RequestMetadata, dto: CreateOpportunityDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => this.view(await this.createInTx(tx, ctx, meta, dto)));
  }

  // ----------------------------------------------------------------- update

  async update(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateOpportunityDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await this.load(tx, ctx, id);
      if (before.status !== 'open') throw OPEN_ONLY;
      if (dto.customerId) await this.customers.assertActive(tx, ctx.companyId, dto.customerId);
      if (dto.ownerId) await assertCompanyUser(tx, ctx.companyId, dto.ownerId, 'Owner');
      const res = await tx.crmOpportunity.updateMany({
        where: { id, version: dto.version, status: 'open' },
        data: {
          ...(dto.name ? { name: dto.name.trim() } : {}), ...(dto.customerId ? { customerId: dto.customerId } : {}), ...(dto.value ? { value: dec(dto.value) } : {}),
          ...(dto.expectedCloseDate !== undefined ? { expectedCloseDate: dto.expectedCloseDate ? parseDate(dto.expectedCloseDate, 'expectedCloseDate') : null } : {}),
          ...(dto.probability !== undefined ? { probability: dec(dto.probability) } : {}), ...(dto.ownerId ? { ownerId: dto.ownerId } : {}), version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();
      const after = await this.load(tx, ctx, id);
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'crm', action: 'update_opportunity', entityType: 'crm_opportunity', entityId: id, before: this.snapshot(before), after: this.snapshot(after) }));
      return this.view(after);
    });
  }

  /** Moves to another active stage of the same pipeline; the probability resets to the new stage's default. */
  async moveStage(ctx: RequestContext, meta: RequestMetadata, id: string, dto: MoveStageDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await this.load(tx, ctx, id);
      if (before.status !== 'open') throw OPEN_ONLY;
      if (before.stageId === dto.stageId) throw new BusinessRuleException('SAME_STAGE', 'The opportunity is already in that stage', 422);
      const stage = await tx.crmPipelineStage.findFirst({ where: { id: dto.stageId, pipelineId: before.pipelineId, isActive: true } });
      if (!stage) throw new BusinessRuleException('STAGE_NOT_FOUND', 'Stage not found in this opportunity\'s pipeline or inactive', 422);
      const res = await tx.crmOpportunity.updateMany({
        where: { id, version: dto.version, status: 'open' },
        data: { stageId: stage.id, probability: stage.probability, stageEnteredAt: new Date(), version: { increment: 1 } },
      });
      if (res.count === 0) throw versionMismatch();
      await this.history(tx, ctx, id, { changeType: 'stage_moved', fromStageId: before.stageId, toStageId: stage.id, note: dto.note ?? null });
      const after = await this.load(tx, ctx, id);
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'crm', action: 'move_stage', entityType: 'crm_opportunity', entityId: id, before: this.snapshot(before), after: this.snapshot(after) }));
      return this.view(after);
    });
  }

  private async close(ctx: RequestContext, meta: RequestMetadata, id: string, version: number, outcome: 'won' | 'lost', note: string | null) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await this.load(tx, ctx, id);
      if (before.status !== 'open') throw OPEN_ONLY;
      if (outcome === 'won' && before.customerId === null) {
        throw new BusinessRuleException('CUSTOMER_REQUIRED', 'Link a customer (or convert the lead) before winning the opportunity', 422);
      }
      const res = await tx.crmOpportunity.updateMany({
        where: { id, version, status: 'open' },
        data: { status: outcome, probability: dec(outcome === 'won' ? 100 : 0), closedAt: new Date(), closeReason: note, version: { increment: 1 } },
      });
      if (res.count === 0) throw versionMismatch();
      await this.history(tx, ctx, id, { changeType: outcome, fromStageId: before.stageId, toStageId: before.stageId, note });
      const after = await this.load(tx, ctx, id);
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'crm', action: `${outcome}_opportunity`, entityType: 'crm_opportunity', entityId: id, before: this.snapshot(before), after: this.snapshot(after) }));
      return this.view(after);
    });
  }

  win(ctx: RequestContext, meta: RequestMetadata, id: string, dto: WinOpportunityDto) { return this.close(ctx, meta, id, dto.version, 'won', dto.note ?? null); }
  lose(ctx: RequestContext, meta: RequestMetadata, id: string, dto: LoseOpportunityDto) { return this.close(ctx, meta, id, dto.version, 'lost', dto.reason.trim()); }

  // ---------------------------------------------------------------- reports

  /** Open value and count per stage, win rate and average cycle time of closed deals. All money as decimal strings. */
  async pipelineReport(ctx: RequestContext, q: PipelineReportDto) {
    const from = q.from ? parseDate(q.from, 'from') : null;
    const to = q.to ? parseDate(q.to, 'to') : null;
    if (from && to && to < from) throw invalid('to', 'cannot be before from');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const pipeline = q.pipelineId
        ? await tx.crmPipeline.findFirst({ where: { id: q.pipelineId }, include: { stages: true } })
        : (await tx.crmPipeline.findFirst({ where: { isDefault: true }, include: { stages: true } }));
      if (!pipeline) throw q.pipelineId ? notFound('Pipeline') : new BusinessRuleException('NO_DEFAULT_PIPELINE', 'No default pipeline is configured', 422);
      const base: Prisma.CrmOpportunityWhereInput = { AND: [this.scope(ctx), { pipelineId: pipeline.id, ...(q.ownerId ? { ownerId: q.ownerId } : {}) }] };
      const [open, closed] = await Promise.all([
        tx.crmOpportunity.findMany({ where: { AND: [base, { status: 'open' }] } }),
        tx.crmOpportunity.findMany({ where: { AND: [base, { status: { in: ['won', 'lost'] }, closedAt: { ...(from ? { gte: from } : {}), ...(to ? { lt: new Date(to.getTime() + 86_400_000) } : {}) } }] } }),
      ]);
      const stages = [...pipeline.stages].sort((a, b) => a.position - b.position).map((s) => {
        const here = open.filter((o) => o.stageId === s.id);
        return {
          stageId: s.id, name: s.name, position: s.position, probability: s.probability.toFixed(2), isActive: s.isActive, count: here.length,
          value: money(here.reduce((sum, o) => sum.add(o.value), dec(0))), weightedValue: money(here.reduce((sum, o) => sum.add(weighted(o.value, o.probability)), dec(0))),
        };
      });
      const won = closed.filter((o) => o.status === 'won');
      const lost = closed.filter((o) => o.status === 'lost');
      const sum = (rows: typeof closed) => rows.reduce((s, o) => s.add(o.value), dec(0));
      const cycleMs = won.reduce((s, o) => s + ((o.closedAt as Date).getTime() - o.createdAt.getTime()), 0);
      return {
        pipeline: { id: pipeline.id, name: pipeline.name },
        stages,
        open: { count: open.length, value: money(sum(open)), weightedValue: money(open.reduce((s, o) => s.add(weighted(o.value, o.probability)), dec(0))) },
        won: { count: won.length, value: money(sum(won)) },
        lost: { count: lost.length, value: money(sum(lost)) },
        winRatePercent: won.length + lost.length === 0 ? null : dec(won.length).mul(100).div(won.length + lost.length).toFixed(2),
        averageCycleDays: won.length === 0 ? null : dec(cycleMs).div(86_400_000).div(won.length).toFixed(1),
      };
    });
  }

  /** Weighted forecast of OPEN opportunities by expected close month (value x stage/override probability). */
  async forecast(ctx: RequestContext, q: ForecastDto) {
    const from = q.from ? parseDate(q.from, 'from') : null;
    const to = q.to ? parseDate(q.to, 'to') : null;
    if (from && to && to < from) throw invalid('to', 'cannot be before from');
    const where: Prisma.CrmOpportunityWhereInput = {
      AND: [this.scope(ctx), {
        status: 'open', ...(q.pipelineId ? { pipelineId: q.pipelineId } : {}), ...(q.ownerId ? { ownerId: q.ownerId } : {}),
        ...(from || to ? { expectedCloseDate: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
      }],
    };
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const rows = await tx.crmOpportunity.findMany({ where });
      const months = new Map<string, { count: number; value: Prisma.Decimal; weighted: Prisma.Decimal }>();
      let value = dec(0);
      let weightedTotal = dec(0);
      for (const o of rows) {
        const key = o.expectedCloseDate ? o.expectedCloseDate.toISOString().slice(0, 7) : 'unscheduled';
        const m = months.get(key) ?? { count: 0, value: dec(0), weighted: dec(0) };
        const w = weighted(o.value, o.probability);
        months.set(key, { count: m.count + 1, value: m.value.add(o.value), weighted: m.weighted.add(w) });
        value = value.add(o.value);
        weightedTotal = weightedTotal.add(w);
      }
      return {
        count: rows.length, value: money(value), weightedValue: money(weightedTotal),
        byMonth: [...months.entries()].sort(([a], [b]) => (a === 'unscheduled' ? 1 : b === 'unscheduled' ? -1 : a.localeCompare(b)))
          .map(([month, m]) => ({ month, count: m.count, value: money(m.value), weightedValue: money(m.weighted) })),
      };
    });
  }
}
