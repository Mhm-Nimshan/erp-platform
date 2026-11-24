import { HttpException, Injectable } from '@nestjs/common';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { buildOrderBy, pageArgs, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { OutboxService } from '../outbox/outbox.service';
import { notFound, versionMismatch } from '../rbac/guards';
import { SequencesService } from '../sequences/sequences.service';
import { SettingsService } from '../settings/settings.service';
import { CrmConfigService } from './crm-config.service';
import { LeadFacts, money, nameKey, normalizeEmail, phoneKey, scoreLead } from './crm.logic';
import { assertBranch, assertCompanyUser, branchScope, invalid, ownerScope, Tx, userName } from './crm.shared';
import { CustomersService } from './customers.service';
import { ConvertLeadDto, CreateLeadDto, DuplicateCheckDto, LeadStatusDto, ListLeadsDto, UpdateLeadDto } from './dto/lead.dto';
import { OpportunitiesService } from './opportunities.service';

const include = {
  source: { select: { id: true, code: true, name: true } },
  campaign: { select: { id: true, name: true } },
  convertedCustomer: { select: { id: true, customerCode: true, name: true } },
} satisfies Prisma.CrmLeadInclude;
type Row = Prisma.CrmLeadGetPayload<{ include: typeof include }>;

export interface DuplicateCandidate {
  type: 'lead' | 'customer';
  id: string;
  ref: string;
  name: string;
  status: string;
  matchedOn: ('email' | 'phone' | 'name')[];
}

/** Allowed manual status moves (conversion has its own endpoint, converted is terminal). */
const TRANSITIONS: Record<string, string[]> = {
  new: ['contacted', 'qualified', 'unqualified'],
  contacted: ['new', 'qualified', 'unqualified'],
  qualified: ['contacted', 'unqualified'],
  unqualified: ['new', 'contacted', 'qualified'],
  converted: [],
};

const fullName = (l: { firstName: string; lastName: string }) => `${l.firstName} ${l.lastName}`;
const clean = (v: string | null | undefined): string | null => {
  const s = v?.trim();
  return s ? s : null;
};

@Injectable()
export class LeadsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sequences: SequencesService,
    private readonly settings: SettingsService,
    private readonly outbox: OutboxService,
    private readonly notifications: NotificationsService,
    private readonly config: CrmConfigService,
    private readonly customers: CustomersService,
    private readonly opportunities: OpportunitiesService,
  ) {}

  // ------------------------------------------------------------------ views

  private view(l: Row) {
    return {
      id: l.id, leadNo: l.leadNo, firstName: l.firstName, lastName: l.lastName, fullName: fullName(l), companyName: l.companyName, jobTitle: l.jobTitle,
      email: l.email, phone: l.phone, source: l.source, campaign: l.campaign, industry: l.industry, city: l.city, country: l.country,
      estimatedValue: l.estimatedValue ? money(l.estimatedValue) : null, status: l.status, statusReason: l.statusReason, score: l.score,
      scoreDetail: l.scoreDetail, ownerId: l.ownerId, branchId: l.branchId, notes: l.notes, convertedCustomer: l.convertedCustomer,
      convertedOpportunityId: l.convertedOpportunityId, convertedAt: l.convertedAt, version: l.version, createdAt: l.createdAt,
    };
  }

  private snapshot(l: Row) {
    return {
      leadNo: l.leadNo, name: fullName(l), companyName: l.companyName, jobTitle: l.jobTitle, email: l.email, phone: l.phone, sourceId: l.sourceId,
      industry: l.industry, city: l.city, country: l.country, estimatedValue: l.estimatedValue ? money(l.estimatedValue) : null, status: l.status,
      score: l.score, ownerId: l.ownerId, branchId: l.branchId,
    };
  }

  private scope(ctx: RequestContext): Prisma.CrmLeadWhereInput {
    return { companyId: ctx.companyId, AND: [branchScope(ctx), ownerScope(ctx, ['ownerId'])] };
  }

  private async load(tx: Tx, ctx: RequestContext, id: string): Promise<Row> {
    const l = await tx.crmLead.findFirst({ where: { id, ...this.scope(ctx) }, include });
    if (!l) throw notFound('Lead');
    return l;
  }

  private async history(tx: Tx, ctx: RequestContext, leadId: string, changeType: string, before: unknown, after: unknown) {
    await tx.crmLeadHistory.create({
      data: { companyId: ctx.companyId, leadId, changeType, before: (before ?? undefined) as Prisma.InputJsonValue | undefined, after: (after ?? undefined) as Prisma.InputJsonValue | undefined, changedBy: ctx.userId },
    });
  }

  /** The recomputed score and its explanation for the given lead facts (server-side only). */
  private async computeScore(tx: Tx, l: { sourceId: string | null; industry: string | null; jobTitle: string | null; companyName: string | null; email: string | null; phone: string | null; city: string | null; country: string | null; estimatedValue: Prisma.Decimal | null; status: string }) {
    const [rules, source] = await Promise.all([this.config.activeRules(tx), l.sourceId ? tx.crmLeadSource.findFirst({ where: { id: l.sourceId } }) : Promise.resolve(null)]);
    const facts: LeadFacts = {
      source: source?.code, industry: l.industry, jobTitle: l.jobTitle, companyName: l.companyName, email: l.email, phone: l.phone, city: l.city,
      country: l.country, estimatedValue: l.estimatedValue?.toString() ?? null, status: l.status,
    };
    return scoreLead(rules, facts);
  }

  private async notifyAssigned(tx: Tx, ctx: RequestContext, ownerId: string | null | undefined, lead: { id: string; leadNo: string; firstName: string; lastName: string }) {
    if (!ownerId || ownerId === ctx.userId) return;
    await this.notifications.notifyInTx(tx, {
      companyId: ctx.companyId, userId: ownerId, type: 'crm.lead_assigned',
      vars: { actorName: await userName(tx, ctx.userId), leadNo: lead.leadNo, leadName: fullName(lead) }, data: { leadId: lead.id },
    });
  }

  // ---------------------------------------------------------------- queries

  async list(ctx: RequestContext, q: ListLeadsDto) {
    const where: Prisma.CrmLeadWhereInput = {
      AND: [this.scope(ctx), {
        ...(q.status ? { status: q.status } : {}), ...(q.ownerId ? { ownerId: q.ownerId } : {}), ...(q.sourceId ? { sourceId: q.sourceId } : {}),
        ...(q.campaignId ? { campaignId: q.campaignId } : {}), ...(q.branchId ? { branchId: q.branchId } : {}), ...(q.minScore !== undefined ? { score: { gte: q.minScore } } : {}),
        ...(q.q ? { OR: [
          { firstName: { contains: q.q, mode: 'insensitive' } }, { lastName: { contains: q.q, mode: 'insensitive' } }, { companyName: { contains: q.q, mode: 'insensitive' } },
          { email: { contains: q.q, mode: 'insensitive' } }, { leadNo: { contains: q.q, mode: 'insensitive' } }, { phone: { contains: q.q } },
        ] } : {}),
      }],
    };
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const items = await tx.crmLead.findMany({ where, include, orderBy: buildOrderBy(q.sort, ['leadNo', 'firstName', 'lastName', 'score', 'status', 'createdAt'], '-createdAt'), ...pageArgs(q) });
      return toPage(items.map((l) => this.view(l)), await tx.crmLead.count({ where }), q);
    });
  }

  async get(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => this.view(await this.load(tx, ctx, id)));
  }

  async historyOf(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await this.load(tx, ctx, id);
      const rows = await tx.crmLeadHistory.findMany({ where: { leadId: id }, orderBy: { seq: 'asc' } });
      return rows.map((h) => ({ id: h.id, changeType: h.changeType, before: h.before, after: h.after, changedBy: h.changedBy, at: h.createdAt }));
    });
  }

  // ------------------------------------------------------------- duplicates

  /**
   * Candidates that look like the given person: same normalised e-mail, same phone (last nine digits), same
   * name + company. Leads and customers are both searched, company-wide (not limited to the caller's own records,
   * otherwise two reps could each create the same lead). Callers outside the record's scope only learn that it exists.
   */
  async findDuplicates(tx: Tx, companyId: string, f: DuplicateCheckDto, opts: { leads?: boolean; customers?: boolean } = {}): Promise<DuplicateCandidate[]> {
    const email = normalizeEmail(f.email);
    const phone = phoneKey(f.phone);
    const key = f.firstName && f.lastName ? nameKey(f.firstName, f.lastName, f.companyName) : null;
    const out = new Map<string, DuplicateCandidate>();
    const add = (c: Omit<DuplicateCandidate, 'matchedOn'>, on: 'email' | 'phone' | 'name') => {
      const k = `${c.type}:${c.id}`;
      const cur = out.get(k);
      if (cur) { if (!cur.matchedOn.includes(on)) cur.matchedOn.push(on); } else out.set(k, { ...c, matchedOn: [on] });
    };

    if (opts.leads !== false && (email || phone || key)) {
      const rows = await tx.crmLead.findMany({
        where: { companyId, ...(f.excludeLeadId ? { NOT: { id: f.excludeLeadId } } : {}), OR: [...(email ? [{ emailNorm: email }] : []), ...(phone ? [{ phoneKey: phone }] : []), ...(key ? [{ nameKey: key }] : [])] },
        orderBy: { createdAt: 'asc' }, take: 20,
      });
      for (const l of rows) {
        const c = { type: 'lead' as const, id: l.id, ref: l.leadNo, name: fullName(l), status: l.status };
        if (email && l.emailNorm === email) add(c, 'email');
        if (phone && l.phoneKey === phone) add(c, 'phone');
        if (key && l.nameKey === key) add(c, 'name');
      }
    }

    if (opts.customers !== false) {
      if (email) {
        const rows = await tx.crmCustomer.findMany({
          where: { companyId, OR: [{ email: { equals: email, mode: 'insensitive' } }, { contacts: { some: { email: { equals: email, mode: 'insensitive' } } } }] }, take: 20,
        });
        for (const c of rows) add({ type: 'customer', id: c.id, ref: c.customerCode, name: c.name, status: c.status }, 'email');
      }
      if (phone) {
        const ids = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM crm_customers WHERE company_id = ${companyId}::uuid AND right(regexp_replace(coalesce(phone, ''), '\\D', '', 'g'), 9) = ${phone}
          UNION
          SELECT customer_id AS id FROM crm_customer_contacts WHERE company_id = ${companyId}::uuid AND right(regexp_replace(coalesce(phone, ''), '\\D', '', 'g'), 9) = ${phone}
          LIMIT 20`;
        const rows = await tx.crmCustomer.findMany({ where: { companyId, id: { in: ids.map((r) => r.id) } } });
        for (const c of rows) add({ type: 'customer', id: c.id, ref: c.customerCode, name: c.name, status: c.status }, 'phone');
      }
      const names = [f.companyName?.trim(), f.firstName && f.lastName ? `${f.firstName.trim()} ${f.lastName.trim()}` : null].filter((x): x is string => !!x);
      if (names.length) {
        const rows = await tx.crmCustomer.findMany({ where: { companyId, OR: names.map((n) => ({ name: { equals: n, mode: 'insensitive' as const } })) }, take: 20 });
        for (const c of rows) add({ type: 'customer', id: c.id, ref: c.customerCode, name: c.name, status: c.status }, 'name');
      }
    }
    return [...out.values()];
  }

  /** Serialises concurrent creates of the same person: transaction-scoped advisory locks on the identity keys, always in the same order. */
  private async lockIdentity(tx: Tx, companyId: string, f: { email?: string | null; phone?: string | null; firstName?: string; lastName?: string; companyName?: string | null }): Promise<void> {
    const keys = [
      normalizeEmail(f.email) ? `e:${normalizeEmail(f.email)}` : null, phoneKey(f.phone) ? `p:${phoneKey(f.phone)}` : null,
      f.firstName && f.lastName ? `n:${nameKey(f.firstName, f.lastName, f.companyName)}` : null,
    ].filter((k): k is string => k !== null).sort();
    for (const k of keys) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`crm-lead:${companyId}:${k}`}, 0))`;
  }

  private duplicateError(cands: DuplicateCandidate[]): HttpException {
    return new HttpException({
      code: 'DUPLICATE_LEAD', message: 'This looks like an existing lead or customer. Review the candidates, or repeat the request with allowDuplicate=true to override.',
      details: cands.map((c) => ({ field: c.matchedOn.join('+'), message: `${c.type} ${c.ref} (${c.id}) ${c.name} [${c.status}]` })),
    }, 409);
  }

  async check(ctx: RequestContext, dto: DuplicateCheckDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const candidates = await this.findDuplicates(tx, ctx.companyId, dto);
      return { hasDuplicates: candidates.length > 0, candidates };
    });
  }

  private async enforceNoDuplicates(tx: Tx, ctx: RequestContext, f: DuplicateCheckDto, allow: boolean | undefined): Promise<void> {
    if (allow) return;
    if (!(await this.settings.getInTx<boolean>(tx, ctx.companyId, 'crm.leadDuplicateCheck'))) return;
    const cands = await this.findDuplicates(tx, ctx.companyId, f);
    if (cands.length > 0) throw this.duplicateError(cands);
  }

  // ----------------------------------------------------------------- create

  private async assertRefs(tx: Tx, ctx: RequestContext, d: { sourceId?: string | null; campaignId?: string | null; ownerId?: string | null; branchId?: string | null }) {
    if (d.sourceId && !(await tx.crmLeadSource.findFirst({ where: { id: d.sourceId, isActive: true }, select: { id: true } }))) throw new BusinessRuleException('SOURCE_NOT_FOUND', 'Lead source not found or inactive', 422);
    if (d.campaignId && !(await tx.crmCampaign.findFirst({ where: { id: d.campaignId }, select: { id: true } }))) throw new BusinessRuleException('CAMPAIGN_NOT_FOUND', 'Campaign not found', 422);
    await Promise.all([assertCompanyUser(tx, ctx.companyId, d.ownerId, 'Owner'), assertBranch(tx, ctx, d.branchId)]);
  }

  async create(ctx: RequestContext, meta: RequestMetadata, dto: CreateLeadDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await this.assertRefs(tx, ctx, dto);
      await this.lockIdentity(tx, ctx.companyId, dto);
      await this.enforceNoDuplicates(tx, ctx, dto, dto.allowDuplicate);
      const { formatted } = await this.sequences.next(tx, ctx.companyId, 'lead');
      const fields = {
        firstName: dto.firstName.trim(), lastName: dto.lastName.trim(), companyName: clean(dto.companyName), jobTitle: clean(dto.jobTitle), email: dto.email?.trim() ?? null,
        phone: clean(dto.phone), sourceId: dto.sourceId ?? null, industry: clean(dto.industry), city: clean(dto.city), country: dto.country ?? null,
        estimatedValue: dto.estimatedValue ? new Prisma.Decimal(dto.estimatedValue) : null, status: 'new',
      };
      const scored = await this.computeScore(tx, fields);
      const lead = await tx.crmLead.create({
        data: {
          companyId: ctx.companyId, leadNo: formatted, ...fields, emailNorm: normalizeEmail(fields.email), phoneKey: phoneKey(fields.phone),
          nameKey: nameKey(fields.firstName, fields.lastName, fields.companyName), campaignId: dto.campaignId ?? null, ownerId: dto.ownerId ?? ctx.userId,
          branchId: dto.branchId ?? null, notes: clean(dto.notes), score: scored.score, scoreDetail: scored.matched as Prisma.InputJsonValue, createdBy: ctx.userId,
        },
        include,
      });
      await this.history(tx, ctx, lead.id, 'created', null, this.snapshot(lead));
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'crm', action: 'create_lead', entityType: 'crm_lead', entityId: lead.id, after: this.snapshot(lead) }));
      await this.notifyAssigned(tx, ctx, lead.ownerId, lead);
      return this.view(lead);
    });
  }

  // ----------------------------------------------------------------- update

  async update(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateLeadDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await this.load(tx, ctx, id);
      if (before.status === 'converted') throw new BusinessRuleException('LEAD_CONVERTED', 'A converted lead can no longer be edited; work on the customer instead', 422);
      const { version, allowDuplicate, ...f } = dto;
      await this.assertRefs(tx, ctx, f);
      const next = {
        firstName: f.firstName?.trim() ?? before.firstName, lastName: f.lastName?.trim() ?? before.lastName,
        companyName: f.companyName !== undefined ? clean(f.companyName) : before.companyName, jobTitle: f.jobTitle !== undefined ? clean(f.jobTitle) : before.jobTitle,
        email: f.email !== undefined ? (f.email?.trim() ?? null) : before.email, phone: f.phone !== undefined ? clean(f.phone) : before.phone,
        sourceId: f.sourceId !== undefined ? f.sourceId : before.sourceId, industry: f.industry !== undefined ? clean(f.industry) : before.industry,
        city: f.city !== undefined ? clean(f.city) : before.city, country: f.country !== undefined ? f.country : before.country,
        estimatedValue: f.estimatedValue !== undefined ? (f.estimatedValue ? new Prisma.Decimal(f.estimatedValue) : null) : before.estimatedValue, status: before.status,
      };
      const identityChanged = normalizeEmail(next.email) !== before.emailNorm || phoneKey(next.phone) !== before.phoneKey
        || nameKey(next.firstName, next.lastName, next.companyName) !== before.nameKey;
      if (identityChanged) {
        await this.lockIdentity(tx, ctx.companyId, next);
        await this.enforceNoDuplicates(tx, ctx, { ...next, email: next.email ?? undefined, phone: next.phone ?? undefined, companyName: next.companyName ?? undefined, excludeLeadId: id }, allowDuplicate);
      }
      const scored = await this.computeScore(tx, next);
      const res = await tx.crmLead.updateMany({
        where: { id, version, status: { not: 'converted' } },
        data: {
          ...next, emailNorm: normalizeEmail(next.email), phoneKey: phoneKey(next.phone), nameKey: nameKey(next.firstName, next.lastName, next.companyName),
          ...(f.ownerId !== undefined ? { ownerId: f.ownerId } : {}), ...(f.branchId !== undefined ? { branchId: f.branchId } : {}), ...(f.notes !== undefined ? { notes: clean(f.notes) } : {}),
          score: scored.score, scoreDetail: scored.matched as Prisma.InputJsonValue, version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();
      const after = await this.load(tx, ctx, id);
      const b = this.snapshot(before) as Record<string, unknown>;
      const a = this.snapshot(after) as Record<string, unknown>;
      const changed = Object.keys(a).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
      await this.history(tx, ctx, id, f.ownerId !== undefined && f.ownerId !== before.ownerId ? 'assigned' : 'updated', Object.fromEntries(changed.map((k) => [k, b[k]])), Object.fromEntries(changed.map((k) => [k, a[k]])));
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'crm', action: 'update_lead', entityType: 'crm_lead', entityId: id, before: b, after: a }));
      if (f.ownerId && f.ownerId !== before.ownerId) await this.notifyAssigned(tx, ctx, f.ownerId, after);
      return this.view(after);
    });
  }

  async setStatus(ctx: RequestContext, meta: RequestMetadata, id: string, dto: LeadStatusDto) {
    if (dto.status === 'unqualified' && !dto.reason?.trim()) throw invalid('reason', 'is required when marking a lead unqualified');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await this.load(tx, ctx, id);
      if (!(TRANSITIONS[before.status] ?? []).includes(dto.status)) {
        throw new BusinessRuleException('INVALID_LEAD_TRANSITION', `A ${before.status} lead cannot become ${dto.status}`, 422);
      }
      const scored = await this.computeScore(tx, { ...before, status: dto.status });
      const res = await tx.crmLead.updateMany({
        where: { id, version: dto.version, status: before.status },
        data: { status: dto.status, statusReason: dto.status === 'unqualified' ? dto.reason!.trim() : null, score: scored.score, scoreDetail: scored.matched as Prisma.InputJsonValue, version: { increment: 1 } },
      });
      if (res.count === 0) throw versionMismatch();
      const after = await this.load(tx, ctx, id);
      await this.history(tx, ctx, id, 'status_changed', { status: before.status, score: before.score }, { status: after.status, score: after.score, reason: after.statusReason });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'crm', action: 'set_lead_status', entityType: 'crm_lead', entityId: id, before: { status: before.status }, after: { status: after.status, reason: after.statusReason } }));
      return this.view(after);
    });
  }

  /** Re-evaluates every open lead after the scoring rules changed. Returns how many scores moved. */
  async rescoreAll(ctx: RequestContext, meta: RequestMetadata) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const leads = await tx.crmLead.findMany({ where: { companyId: ctx.companyId, status: { not: 'converted' } }, orderBy: { createdAt: 'asc' } });
      let changed = 0;
      for (const l of leads) {
        const scored = await this.computeScore(tx, l);
        const ruleIds = (d: unknown) => JSON.stringify(((d ?? []) as { ruleId: string }[]).map((m) => m.ruleId).sort()); // jsonb does not keep key order
        if (scored.score === l.score && ruleIds(scored.matched) === ruleIds(l.scoreDetail)) continue;
        await tx.crmLead.update({ where: { id: l.id }, data: { score: scored.score, scoreDetail: scored.matched as Prisma.InputJsonValue, version: { increment: 1 } } });
        await this.history(tx, ctx, l.id, 'rescored', { score: l.score }, { score: scored.score });
        changed++;
      }
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'crm', action: 'rescore_leads', entityType: 'crm_lead', after: { total: leads.length, changed } }));
      return { total: leads.length, changed };
    });
  }

  // ---------------------------------------------------------------- convert

  /**
   * Converts a lead into a customer (and optionally an opportunity) in ONE transaction. The lead row is locked first,
   * so two simultaneous conversions cannot create two customers: the loser gets 409 LEAD_ALREADY_CONVERTED.
   */
  async convert(ctx: RequestContext, meta: RequestMetadata, id: string, dto: ConvertLeadDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM crm_leads WHERE id = ${id}::uuid FOR UPDATE`;
      if (locked.length === 0) throw notFound('Lead');
      const lead = await this.load(tx, ctx, id);
      if (lead.status === 'converted') throw new BusinessRuleException('LEAD_ALREADY_CONVERTED', 'This lead has already been converted', 409);
      if (lead.status === 'unqualified') throw new BusinessRuleException('LEAD_NOT_CONVERTIBLE', 'An unqualified lead cannot be converted; reopen it first', 422);
      if (lead.version !== dto.version) throw versionMismatch();

      if (!dto.allowDuplicate && (await this.settings.getInTx<boolean>(tx, ctx.companyId, 'crm.leadDuplicateCheck'))) {
        const cands = await this.findDuplicates(tx, ctx.companyId, { email: lead.email ?? undefined, phone: lead.phone ?? undefined, firstName: lead.firstName, lastName: lead.lastName, companyName: lead.companyName ?? undefined }, { leads: false });
        if (cands.length > 0) throw this.duplicateError(cands);
      }

      const c = dto.customer ?? {};
      const type = c.type ?? (lead.companyName ? 'business' : 'individual');
      const customer = await this.customers.createInTx(tx, ctx, meta, {
        type, name: c.name ?? (type === 'business' && lead.companyName ? lead.companyName : fullName(lead)), categoryId: c.categoryId, email: lead.email, phone: lead.phone,
        registrationNo: c.registrationNo, taxId: c.taxId, creditLimit: c.creditLimit, paymentTermsDays: c.paymentTermsDays, ownerId: lead.ownerId, branchId: lead.branchId,
        notes: lead.notes, sourceLeadId: lead.id,
        contacts: [{ name: fullName(lead), jobTitle: lead.jobTitle ?? undefined, email: lead.email ?? undefined, phone: lead.phone ?? undefined, isPrimary: true }],
      });
      const opp = dto.opportunity
        ? await this.opportunities.createInTx(tx, ctx, meta, { ...dto.opportunity, customerId: customer.id, leadId: lead.id, ownerId: lead.ownerId, branchId: lead.branchId }, { skipLeadScope: true })
        : null;

      const res = await tx.crmLead.updateMany({
        where: { id, version: dto.version, status: { not: 'converted' } },
        data: { status: 'converted', convertedCustomerId: customer.id, convertedOpportunityId: opp?.id ?? null, convertedAt: new Date(), version: { increment: 1 } },
      });
      if (res.count === 0) throw new BusinessRuleException('LEAD_ALREADY_CONVERTED', 'This lead has already been converted', 409);
      const after = await this.load(tx, ctx, id);
      await this.history(tx, ctx, id, 'converted', { status: lead.status }, { status: 'converted', customerId: customer.id, customerCode: customer.customerCode, opportunityId: opp?.id ?? null });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, {
        module: 'crm', action: 'convert_lead', entityType: 'crm_lead', entityId: id, before: { status: lead.status }, after: { status: 'converted', customerId: customer.id, opportunityId: opp?.id ?? null },
      }));
      await this.outbox.publishInTx(tx, {
        companyId: ctx.companyId, type: 'lead.converted',
        payload: { leadId: id, leadNo: lead.leadNo, customerId: customer.id, customerCode: customer.customerCode, opportunityId: opp?.id ?? null, campaignId: lead.campaignId },
      });
      return { lead: this.view(after), customer: { id: customer.id, customerCode: customer.customerCode, name: customer.name }, opportunityId: opp?.id ?? null };
    });
  }
}
