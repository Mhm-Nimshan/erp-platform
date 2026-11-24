import { Injectable } from '@nestjs/common';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { buildOrderBy, pageArgs, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { notFound, versionMismatch } from '../rbac/guards';
import { dec, money } from './crm.logic';
import { assertCompanyUser, branchScope, invalid, isoDate, ownerScope, parseDate, Tx } from './crm.shared';
import { AddMembersDto, CampaignStatusDto, CreateCampaignDto, ListCampaignsDto, ListMembersDto, RespondDto, UpdateCampaignDto } from './dto/campaign.dto';

type Row = Prisma.CrmCampaignGetPayload<object>;

const TRANSITIONS: Record<string, string[]> = { draft: ['active', 'cancelled'], active: ['completed', 'cancelled'], completed: [], cancelled: [] };

const view = (c: Row) => ({
  id: c.id, name: c.name, channel: c.channel, budget: money(c.budget), actualCost: money(c.actualCost), startDate: isoDate(c.startDate), endDate: isoDate(c.endDate),
  status: c.status, description: c.description, ownerId: c.ownerId, version: c.version, createdAt: c.createdAt,
});

@Injectable()
export class CampaignsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async load(tx: Tx, id: string): Promise<Row> {
    const c = await tx.crmCampaign.findFirst({ where: { id } });
    if (!c) throw notFound('Campaign');
    return c;
  }

  private checkDates(start: Date | null, end: Date | null): void {
    if (start && end && end < start) throw invalid('endDate', 'cannot be before the start date');
  }

  private dupName(e: unknown): BusinessRuleException | null {
    return String((e as Error)?.message ?? e).includes('crm_campaigns_company_id_name_key')
      ? new BusinessRuleException('DUPLICATE_CAMPAIGN', 'A campaign with this name already exists', 409) : null;
  }

  async list(ctx: RequestContext, q: ListCampaignsDto) {
    const where: Prisma.CrmCampaignWhereInput = {
      ...(q.status ? { status: q.status } : {}), ...(q.channel ? { channel: q.channel } : {}), ...(q.q ? { name: { contains: q.q, mode: 'insensitive' } } : {}),
    };
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const items = await tx.crmCampaign.findMany({ where, orderBy: buildOrderBy(q.sort, ['name', 'status', 'startDate', 'createdAt'], '-createdAt'), ...pageArgs(q) });
      return toPage(items.map(view), await tx.crmCampaign.count({ where }), q);
    });
  }

  async get(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => view(await this.load(tx, id)));
  }

  async create(ctx: RequestContext, meta: RequestMetadata, dto: CreateCampaignDto) {
    const start = dto.startDate ? parseDate(dto.startDate, 'startDate') : null;
    const end = dto.endDate ? parseDate(dto.endDate, 'endDate') : null;
    this.checkDates(start, end);
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await assertCompanyUser(tx, ctx.companyId, dto.ownerId, 'Owner');
      let c: Row;
      try {
        c = await tx.crmCampaign.create({
          data: {
            companyId: ctx.companyId, name: dto.name.trim(), channel: dto.channel, budget: dec(dto.budget ?? '0'), startDate: start, endDate: end,
            description: dto.description?.trim() || null, ownerId: dto.ownerId ?? ctx.userId, createdBy: ctx.userId,
          },
        });
      } catch (e) {
        throw this.dupName(e) ?? e;
      }
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'crm', action: 'create_campaign', entityType: 'crm_campaign', entityId: c.id, after: view(c) }));
      return view(c);
    });
  }

  async update(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateCampaignDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await this.load(tx, id);
      if (['completed', 'cancelled'].includes(before.status)) throw new BusinessRuleException('CAMPAIGN_CLOSED', `A ${before.status} campaign cannot be changed`, 422);
      const start = dto.startDate === undefined ? before.startDate : dto.startDate ? parseDate(dto.startDate, 'startDate') : null;
      const end = dto.endDate === undefined ? before.endDate : dto.endDate ? parseDate(dto.endDate, 'endDate') : null;
      this.checkDates(start, end);
      await assertCompanyUser(tx, ctx.companyId, dto.ownerId, 'Owner');
      let res;
      try {
        res = await tx.crmCampaign.updateMany({
          where: { id, version: dto.version, status: before.status },
          data: {
            ...(dto.name ? { name: dto.name.trim() } : {}), ...(dto.channel ? { channel: dto.channel } : {}), ...(dto.budget !== undefined ? { budget: dec(dto.budget) } : {}),
            ...(dto.actualCost !== undefined ? { actualCost: dec(dto.actualCost) } : {}), startDate: start, endDate: end,
            ...(dto.description !== undefined ? { description: dto.description?.trim() || null } : {}), ...(dto.ownerId ? { ownerId: dto.ownerId } : {}), version: { increment: 1 },
          },
        });
      } catch (e) {
        throw this.dupName(e) ?? e;
      }
      if (res.count === 0) throw versionMismatch();
      const after = await this.load(tx, id);
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'crm', action: 'update_campaign', entityType: 'crm_campaign', entityId: id, before: view(before), after: view(after) }));
      return view(after);
    });
  }

  async setStatus(ctx: RequestContext, meta: RequestMetadata, id: string, dto: CampaignStatusDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await this.load(tx, id);
      if (!(TRANSITIONS[before.status] ?? []).includes(dto.status)) throw new BusinessRuleException('INVALID_CAMPAIGN_TRANSITION', `A ${before.status} campaign cannot become ${dto.status}`, 422);
      const res = await tx.crmCampaign.updateMany({ where: { id, version: dto.version, status: before.status }, data: { status: dto.status, version: { increment: 1 } } });
      if (res.count === 0) throw versionMismatch();
      const after = await this.load(tx, id);
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'crm', action: 'set_campaign_status', entityType: 'crm_campaign', entityId: id, before: { status: before.status }, after: { status: after.status } }));
      return view(after);
    });
  }

  // ---------------------------------------------------------------- members

  async listMembers(ctx: RequestContext, id: string, q: ListMembersDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await this.load(tx, id);
      const where: Prisma.CrmCampaignMemberWhereInput = {
        campaignId: id,
        ...(q.kind === 'lead' ? { leadId: { not: null } } : q.kind === 'customer' ? { customerId: { not: null } } : {}),
        ...(q.response === 'responded' ? { respondedAt: { not: null } } : q.response === 'pending' ? { respondedAt: null } : {}),
      };
      const [items, total] = await Promise.all([
        tx.crmCampaignMember.findMany({
          where, include: { lead: { select: { leadNo: true, firstName: true, lastName: true, status: true } }, customer: { select: { customerCode: true, name: true } } },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], ...pageArgs(q),
        }),
        tx.crmCampaignMember.count({ where }),
      ]);
      return toPage(items.map((m) => ({
        id: m.id, kind: m.leadId ? 'lead' : 'customer', leadId: m.leadId, customerId: m.customerId,
        name: m.lead ? `${m.lead.firstName} ${m.lead.lastName}` : (m.customer?.name ?? null), ref: m.lead?.leadNo ?? m.customer?.customerCode ?? null,
        respondedAt: m.respondedAt, note: m.note, addedAt: m.createdAt,
      })), total, q);
    });
  }

  /** Adds leads and/or customers. Unknown or invisible ids fail the whole request (404); people already in the campaign are skipped. */
  async addMembers(ctx: RequestContext, meta: RequestMetadata, id: string, dto: AddMembersDto) {
    const leadIds = [...new Set(dto.leadIds ?? [])];
    const customerIds = [...new Set(dto.customerIds ?? [])];
    if (leadIds.length + customerIds.length === 0) throw invalid('leadIds', 'give at least one lead or customer');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const c = await this.load(tx, id);
      if (!['draft', 'active'].includes(c.status)) throw new BusinessRuleException('CAMPAIGN_CLOSED', `A ${c.status} campaign cannot take new members`, 422);
      const bs = branchScope(ctx);
      const [leads, customers] = await Promise.all([
        leadIds.length ? tx.crmLead.findMany({ where: { id: { in: leadIds }, companyId: ctx.companyId, AND: [bs, ownerScope(ctx, ['ownerId'])] }, select: { id: true } }) : [],
        customerIds.length ? tx.crmCustomer.findMany({ where: { id: { in: customerIds }, companyId: ctx.companyId, status: { not: 'archived' }, ...bs }, select: { id: true } }) : [],
      ]);
      if (leads.length !== leadIds.length) throw notFound('Lead');
      if (customers.length !== customerIds.length) throw notFound('Customer');
      const rows = [
        ...leadIds.map((leadId) => ({ companyId: ctx.companyId, campaignId: id, leadId, addedBy: ctx.userId })),
        ...customerIds.map((customerId) => ({ companyId: ctx.companyId, campaignId: id, customerId, addedBy: ctx.userId })),
      ];
      const created = await tx.crmCampaignMember.createMany({ data: rows, skipDuplicates: true });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'crm', action: 'add_campaign_members', entityType: 'crm_campaign', entityId: id, after: { requested: rows.length, added: created.count } }));
      return { requested: rows.length, added: created.count, skipped: rows.length - created.count };
    });
  }

  async removeMember(ctx: RequestContext, meta: RequestMetadata, id: string, memberId: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const c = await this.load(tx, id);
      if (!['draft', 'active'].includes(c.status)) throw new BusinessRuleException('CAMPAIGN_CLOSED', `A ${c.status} campaign cannot be changed`, 422);
      const r = await tx.crmCampaignMember.deleteMany({ where: { id: memberId, campaignId: id } });
      if (r.count === 0) throw notFound('Campaign member');
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'crm', action: 'remove_campaign_member', entityType: 'crm_campaign', entityId: id, before: { memberId } }));
      return { removed: true };
    });
  }

  /** Records that the person responded to the campaign (once). */
  async recordResponse(ctx: RequestContext, meta: RequestMetadata, id: string, memberId: string, dto: RespondDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await this.load(tx, id);
      const res = await tx.crmCampaignMember.updateMany({ where: { id: memberId, campaignId: id, respondedAt: null }, data: { respondedAt: new Date(), note: dto.note?.trim() || null } });
      if (res.count === 0) {
        if (await tx.crmCampaignMember.findFirst({ where: { id: memberId, campaignId: id }, select: { id: true } })) throw new BusinessRuleException('ALREADY_RESPONDED', 'A response was already recorded for this member', 409);
        throw notFound('Campaign member');
      }
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'crm', action: 'campaign_response', entityType: 'crm_campaign', entityId: id, after: { memberId } }));
      return { recorded: true };
    });
  }

  // ------------------------------------------------------------ performance

  /**
   * Reach, response, attributed leads, conversions and cost per lead. Leads are attributed by the lead's campaign_id
   * (set when the lead was created), members are the people the campaign was sent to.
   */
  async performance(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const c = await this.load(tx, id);
      const [members, responded, leads, converted, won] = await Promise.all([
        tx.crmCampaignMember.count({ where: { campaignId: id } }),
        tx.crmCampaignMember.count({ where: { campaignId: id, respondedAt: { not: null } } }),
        tx.crmLead.count({ where: { campaignId: id } }),
        tx.crmLead.count({ where: { campaignId: id, status: 'converted' } }),
        tx.crmOpportunity.aggregate({ where: { status: 'won', lead: { campaignId: id } }, _count: true, _sum: { value: true } }),
      ]);
      return {
        campaign: { id: c.id, name: c.name, status: c.status, channel: c.channel },
        budget: money(c.budget), actualCost: money(c.actualCost), budgetRemaining: money(c.budget.sub(c.actualCost)),
        members, responded, responseRatePercent: members === 0 ? null : dec(responded).mul(100).div(members).toFixed(2),
        leads, convertedLeads: converted, conversionRatePercent: leads === 0 ? null : dec(converted).mul(100).div(leads).toFixed(2),
        costPerLead: leads === 0 ? null : money(c.actualCost.div(leads)),
        wonOpportunities: won._count, wonValue: money(won._sum.value ?? 0),
      };
    });
  }
}
