import { Injectable } from '@nestjs/common';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { buildOrderBy, PageQueryDto, pageArgs, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { OutboxService } from '../outbox/outbox.service';
import { notFound, versionMismatch } from '../rbac/guards';
import { SequencesService } from '../sequences/sequences.service';
import { money } from './crm.logic';
import { assertBranch, assertCompanyUser, branchScope, invalid, Tx } from './crm.shared';
import {
  ArchiveCustomerDto, CreateCustomerDto, CustomerAddressDto, CustomerContactDto, CustomerStatusDto, ListCustomersDto, UpdateContactDto, UpdateCustomerDto,
} from './dto/customer.dto';

const include = {
  category: { select: { id: true, code: true, name: true } },
  addresses: true,
  contacts: { orderBy: [{ isPrimary: 'desc' as const }, { createdAt: 'asc' as const }, { id: 'asc' as const }] },
} satisfies Prisma.CrmCustomerInclude;
type Row = Prisma.CrmCustomerGetPayload<{ include: typeof include }>;

const REG_INDEX = 'crm_customers_registration_no_key';
const MAX_CONTACTS = 50;

const norm = (v: string | null | undefined): string | null => {
  const s = v?.trim();
  return s ? s : null;
};

/** What other modules (Sales, POS ...) see of a customer. A stable, deliberately small contract. */
export interface CustomerRef {
  id: string;
  customerCode: string;
  type: string;
  name: string;
  status: string;
  email: string | null;
  phone: string | null;
  taxId: string | null;
  registrationNo: string | null;
  creditLimit: string;
  paymentTermsDays: number;
  currency: string | null;
}

export interface CreateCustomerInput {
  type: 'individual' | 'business';
  name: string;
  legalName?: string | null;
  categoryId?: string | null;
  email?: string | null;
  phone?: string | null;
  website?: string | null;
  registrationNo?: string | null;
  taxId?: string | null;
  creditLimit?: string;
  paymentTermsDays?: number;
  currency?: string | null;
  ownerId?: string | null;
  branchId?: string | null;
  notes?: string | null;
  sourceLeadId?: string | null;
  addresses?: CustomerAddressDto[];
  contacts?: CustomerContactDto[];
}

const ref = (c: Prisma.CrmCustomerGetPayload<object>): CustomerRef => ({
  id: c.id, customerCode: c.customerCode, type: c.type, name: c.name, status: c.status, email: c.email, phone: c.phone, taxId: c.taxId,
  registrationNo: c.registrationNo, creditLimit: money(c.creditLimit), paymentTermsDays: c.paymentTermsDays, currency: c.currency,
});

/**
 * Customers. The tx-first methods at the bottom (findById, search, assertActive) are the stable contract for the
 * future Sales and POS modules; everything with a RequestContext is the CRM's own API.
 */
@Injectable()
export class CustomersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sequences: SequencesService,
    private readonly outbox: OutboxService,
  ) {}

  // ------------------------------------------------------------------ views

  private brief(c: Row | (Prisma.CrmCustomerGetPayload<object> & { category?: { id: string; code: string; name: string } | null })) {
    return {
      id: c.id, customerCode: c.customerCode, type: c.type, name: c.name, legalName: c.legalName, status: c.status, email: c.email, phone: c.phone,
      category: c.category ?? null, creditLimit: money(c.creditLimit), paymentTermsDays: c.paymentTermsDays, ownerId: c.ownerId, branchId: c.branchId,
      version: c.version, createdAt: c.createdAt,
    };
  }

  private detail(c: Row) {
    return {
      ...this.brief(c), website: c.website, registrationNo: c.registrationNo, taxId: c.taxId, currency: c.currency, notes: c.notes,
      sourceLeadId: c.sourceLeadId, archivedAt: c.archivedAt,
      addresses: c.addresses.map((a) => ({ type: a.type, line1: a.line1, line2: a.line2, city: a.city, district: a.district, postalCode: a.postalCode, country: a.country })),
      contacts: c.contacts.map((k) => ({ id: k.id, name: k.name, jobTitle: k.jobTitle, email: k.email, phone: k.phone, isPrimary: k.isPrimary })),
    };
  }

  private snapshot(c: Row) {
    return {
      customerCode: c.customerCode, type: c.type, name: c.name, status: c.status, categoryId: c.categoryId, registrationNo: c.registrationNo, taxId: c.taxId,
      creditLimit: money(c.creditLimit), paymentTermsDays: c.paymentTermsDays, ownerId: c.ownerId, branchId: c.branchId,
    };
  }

  private async load(tx: Tx, ctx: RequestContext, id: string): Promise<Row> {
    const c = await tx.crmCustomer.findFirst({ where: { id, companyId: ctx.companyId, ...branchScope(ctx) }, include });
    if (!c) throw notFound('Customer');
    return c;
  }

  private async lock(tx: Tx, id: string): Promise<void> {
    await tx.$queryRaw`SELECT id FROM crm_customers WHERE id = ${id}::uuid FOR UPDATE`;
  }

  private assertEditable(c: { status: string }): void {
    if (c.status === 'archived') throw new BusinessRuleException('CUSTOMER_ARCHIVED', 'This customer is archived; restore it before changing it', 422);
  }

  // ---------------------------------------------------------------- queries

  async list(ctx: RequestContext, q: ListCustomersDto) {
    const where: Prisma.CrmCustomerWhereInput = {
      companyId: ctx.companyId, ...branchScope(ctx),
      ...(q.status ? { status: q.status } : q.includeArchived ? {} : { status: { not: 'archived' } }),
      ...(q.type ? { type: q.type } : {}), ...(q.categoryId ? { categoryId: q.categoryId } : {}),
      ...(q.ownerId ? { ownerId: q.ownerId } : {}), ...(q.branchId ? { branchId: q.branchId } : {}),
      ...(q.q ? { OR: [
        { name: { contains: q.q, mode: 'insensitive' } }, { customerCode: { contains: q.q, mode: 'insensitive' } }, { email: { contains: q.q, mode: 'insensitive' } },
        { phone: { contains: q.q } }, { registrationNo: { contains: q.q, mode: 'insensitive' } },
      ] } : {}),
    };
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const items = await tx.crmCustomer.findMany({ where, include: { category: include.category }, orderBy: buildOrderBy(q.sort, ['customerCode', 'name', 'createdAt', 'status'], 'customerCode'), ...pageArgs(q) });
      return toPage(items.map((c) => this.brief(c)), await tx.crmCustomer.count({ where }), q);
    });
  }

  async get(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => this.detail(await this.load(tx, ctx, id)));
  }

  async timeline(ctx: RequestContext, id: string, q: PageQueryDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const c = await this.load(tx, ctx, id);
      const cap = 200;
      const [acts, tickets, opps] = await Promise.all([
        tx.crmActivity.findMany({
          where: { OR: [{ customerId: id }, ...(c.sourceLeadId ? [{ leadId: c.sourceLeadId }] : []), { ticket: { customerId: id } }] },
          orderBy: { occurredAt: 'desc' }, take: cap,
        }),
        tx.crmTicket.findMany({ where: { customerId: id }, orderBy: { createdAt: 'desc' }, take: cap }),
        tx.crmOpportunity.findMany({ where: { customerId: id }, orderBy: { createdAt: 'desc' }, take: cap }),
      ]);
      const events = [
        ...acts.map((a) => ({ kind: 'activity', at: a.occurredAt, id: a.id, type: a.type, title: a.subject, detail: a.body, completed: a.completedAt !== null })),
        ...tickets.map((t) => ({ kind: 'ticket', at: t.createdAt, id: t.id, type: t.priority, title: `${t.ticketNo}: ${t.subject}`, detail: t.status, completed: ['resolved', 'closed'].includes(t.status) })),
        ...opps.map((o) => ({ kind: 'opportunity', at: o.createdAt, id: o.id, type: o.status, title: o.name, detail: money(o.value), completed: o.status !== 'open' })),
        ...(c.sourceLeadId ? [{ kind: 'lead_conversion', at: c.createdAt, id: c.sourceLeadId, type: 'converted', title: 'Converted from lead', detail: null as string | null, completed: true }] : []),
      ].sort((a, b) => b.at.getTime() - a.at.getTime() || a.id.localeCompare(b.id));
      const page = events.slice((q.page - 1) * q.pageSize, q.page * q.pageSize);
      return toPage(page, events.length, q);
    });
  }

  // ----------------------------------------------------------------- create

  private checkContacts(contacts: CustomerContactDto[] | undefined): void {
    if (!contacts?.length) return;
    if (contacts.filter((c) => c.isPrimary).length > 1) throw invalid('contacts', 'only one contact can be primary');
  }

  private checkAddresses(addresses: CustomerAddressDto[] | undefined): void {
    const types = (addresses ?? []).map((a) => a.type);
    if (new Set(types).size !== types.length) throw invalid('addresses', 'only one address per type is allowed');
  }

  private async assertCategory(tx: Tx, companyId: string, categoryId: string | null | undefined): Promise<void> {
    if (!categoryId) return;
    const c = await tx.crmCustomerCategory.findFirst({ where: { id: categoryId, companyId, isActive: true }, select: { id: true } });
    if (!c) throw new BusinessRuleException('CATEGORY_NOT_FOUND', 'Customer category not found or inactive', 422);
  }

  private async assertRegistrationFree(tx: Tx, companyId: string, registrationNo: string | null, exceptId?: string): Promise<void> {
    if (!registrationNo) return;
    const hit = await tx.crmCustomer.findFirst({
      where: { companyId, registrationNo: { equals: registrationNo, mode: 'insensitive' }, ...(exceptId ? { NOT: { id: exceptId } } : {}) }, select: { id: true },
    });
    if (hit) throw new BusinessRuleException('DUPLICATE_REGISTRATION_NO', 'A customer with this business registration number already exists', 409);
  }

  /**
   * Creates a customer inside the caller's transaction (used by POST /crm/customers and by lead conversion).
   * Publishes customer.created. The unique index on the registration number is the race-proof backstop.
   */
  async createInTx(tx: Tx, ctx: RequestContext, meta: RequestMetadata, input: CreateCustomerInput) {
    this.checkContacts(input.contacts);
    this.checkAddresses(input.addresses);
    const registrationNo = norm(input.registrationNo);
    await Promise.all([
      this.assertCategory(tx, ctx.companyId, input.categoryId), assertCompanyUser(tx, ctx.companyId, input.ownerId, 'Owner'), assertBranch(tx, ctx, input.branchId),
    ]);
    await this.assertRegistrationFree(tx, ctx.companyId, registrationNo);
    const contacts = input.contacts ?? [];
    const primaryIdx = contacts.some((c) => c.isPrimary) ? contacts.findIndex((c) => c.isPrimary) : 0;

    const { formatted } = await this.sequences.next(tx, ctx.companyId, 'customer');
    let created: Row;
    try {
      created = await tx.crmCustomer.create({
        data: {
          companyId: ctx.companyId, customerCode: formatted, type: input.type, name: input.name.trim(), legalName: norm(input.legalName),
          categoryId: input.categoryId ?? null, email: input.email?.trim().toLowerCase() ?? null, phone: norm(input.phone), website: norm(input.website),
          registrationNo, taxId: norm(input.taxId), creditLimit: new Prisma.Decimal(input.creditLimit ?? '0'), paymentTermsDays: input.paymentTermsDays ?? 0,
          currency: input.currency ?? null, ownerId: input.ownerId ?? ctx.userId, branchId: input.branchId ?? null, notes: norm(input.notes),
          sourceLeadId: input.sourceLeadId ?? null, createdBy: ctx.userId,
          addresses: { create: (input.addresses ?? []).map((a) => ({ companyId: ctx.companyId, type: a.type, line1: a.line1, line2: a.line2, city: a.city, district: a.district, postalCode: a.postalCode, country: a.country ?? 'LK' })) },
          contacts: { create: contacts.map((k, i) => ({ companyId: ctx.companyId, name: k.name.trim(), jobTitle: k.jobTitle, email: k.email?.toLowerCase(), phone: k.phone, isPrimary: i === primaryIdx })) },
        },
        include,
      });
    } catch (e) {
      if (String((e as Error)?.message ?? e).includes(REG_INDEX)) throw new BusinessRuleException('DUPLICATE_REGISTRATION_NO', 'A customer with this business registration number already exists', 409);
      throw e;
    }
    await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'crm', action: 'create_customer', entityType: 'crm_customer', entityId: created.id, after: this.snapshot(created) }));
    await this.outbox.publishInTx(tx, {
      companyId: ctx.companyId, type: 'customer.created',
      payload: { customerId: created.id, customerCode: created.customerCode, type: created.type, name: created.name, sourceLeadId: created.sourceLeadId },
    });
    return created;
  }

  async create(ctx: RequestContext, meta: RequestMetadata, dto: CreateCustomerDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => this.detail(await this.createInTx(tx, ctx, meta, dto)));
  }

  // ----------------------------------------------------------------- update

  async update(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateCustomerDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await this.load(tx, ctx, id);
      this.assertEditable(before);
      const { version, ...f } = dto;
      if (f.categoryId) await this.assertCategory(tx, ctx.companyId, f.categoryId);
      if (f.ownerId) await assertCompanyUser(tx, ctx.companyId, f.ownerId, 'Owner');
      if (f.branchId) await assertBranch(tx, ctx, f.branchId);
      const registrationNo = f.registrationNo === undefined ? undefined : norm(f.registrationNo);
      if (registrationNo) await this.assertRegistrationFree(tx, ctx.companyId, registrationNo, id);
      const data: Prisma.CrmCustomerUncheckedUpdateManyInput = {
        ...(f.type ? { type: f.type } : {}), ...(f.name ? { name: f.name.trim() } : {}),
        ...(f.legalName !== undefined ? { legalName: norm(f.legalName) } : {}), ...(f.categoryId !== undefined ? { categoryId: f.categoryId } : {}),
        ...(f.email !== undefined ? { email: f.email?.trim().toLowerCase() ?? null } : {}), ...(f.phone !== undefined ? { phone: norm(f.phone) } : {}),
        ...(f.website !== undefined ? { website: norm(f.website) } : {}), ...(registrationNo !== undefined ? { registrationNo } : {}),
        ...(f.taxId !== undefined ? { taxId: norm(f.taxId) } : {}), ...(f.creditLimit !== undefined ? { creditLimit: new Prisma.Decimal(f.creditLimit) } : {}),
        ...(f.paymentTermsDays !== undefined ? { paymentTermsDays: f.paymentTermsDays } : {}), ...(f.currency !== undefined ? { currency: f.currency } : {}),
        ...(f.ownerId !== undefined ? { ownerId: f.ownerId } : {}), ...(f.branchId !== undefined ? { branchId: f.branchId } : {}),
        ...(f.notes !== undefined ? { notes: norm(f.notes) } : {}), version: { increment: 1 },
      };
      let res;
      try {
        res = await tx.crmCustomer.updateMany({ where: { id, version }, data });
      } catch (e) {
        if (String((e as Error)?.message ?? e).includes(REG_INDEX)) throw new BusinessRuleException('DUPLICATE_REGISTRATION_NO', 'A customer with this business registration number already exists', 409);
        throw e;
      }
      if (res.count === 0) throw versionMismatch();
      const after = await this.load(tx, ctx, id);
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'crm', action: 'update_customer', entityType: 'crm_customer', entityId: id, before: this.snapshot(before), after: this.snapshot(after) }));
      return this.detail(after);
    });
  }

  async setStatus(ctx: RequestContext, meta: RequestMetadata, id: string, dto: CustomerStatusDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await this.load(tx, ctx, id);
      this.assertEditable(before);
      const res = await tx.crmCustomer.updateMany({ where: { id, version: dto.version }, data: { status: dto.status, version: { increment: 1 } } });
      if (res.count === 0) throw versionMismatch();
      const after = await this.load(tx, ctx, id);
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'crm', action: 'set_customer_status', entityType: 'crm_customer', entityId: id, before: { status: before.status }, after: { status: after.status } }));
      return this.detail(after);
    });
  }

  /** Customers are never deleted: archiving hides them and blocks new business, history stays. */
  async archive(ctx: RequestContext, meta: RequestMetadata, id: string, dto: ArchiveCustomerDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await this.load(tx, ctx, id);
      this.assertEditable(before);
      const [tickets, opps] = await Promise.all([
        tx.crmTicket.count({ where: { customerId: id, status: { notIn: ['resolved', 'closed'] } } }),
        tx.crmOpportunity.count({ where: { customerId: id, status: 'open' } }),
      ]);
      if (tickets + opps > 0) throw new BusinessRuleException('CUSTOMER_HAS_OPEN_ITEMS', `The customer still has ${tickets} open ticket(s) and ${opps} open opportunit${opps === 1 ? 'y' : 'ies'}`, 422);
      const res = await tx.crmCustomer.updateMany({ where: { id, version: dto.version }, data: { status: 'archived', archivedAt: new Date(), version: { increment: 1 } } });
      if (res.count === 0) throw versionMismatch();
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'crm', action: 'archive_customer', entityType: 'crm_customer', entityId: id, before: { status: before.status }, after: { status: 'archived' } }));
      return this.detail(await this.load(tx, ctx, id));
    });
  }

  async restore(ctx: RequestContext, meta: RequestMetadata, id: string, dto: ArchiveCustomerDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await this.load(tx, ctx, id);
      if (before.status !== 'archived') throw new BusinessRuleException('CUSTOMER_NOT_ARCHIVED', 'The customer is not archived', 422);
      const res = await tx.crmCustomer.updateMany({ where: { id, version: dto.version }, data: { status: 'active', archivedAt: null, version: { increment: 1 } } });
      if (res.count === 0) throw versionMismatch();
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'crm', action: 'restore_customer', entityType: 'crm_customer', entityId: id, before: { status: 'archived' }, after: { status: 'active' } }));
      return this.detail(await this.load(tx, ctx, id));
    });
  }

  // -------------------------------------------------------------- addresses

  async setAddress(ctx: RequestContext, meta: RequestMetadata, id: string, dto: CustomerAddressDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      this.assertEditable(await this.load(tx, ctx, id));
      const data = { line1: dto.line1, line2: dto.line2 ?? null, city: dto.city, district: dto.district ?? null, postalCode: dto.postalCode ?? null, country: dto.country ?? 'LK' };
      await tx.crmCustomerAddress.upsert({
        where: { customerId_type: { customerId: id, type: dto.type } }, update: data, create: { companyId: ctx.companyId, customerId: id, type: dto.type, ...data },
      });
      await tx.crmCustomer.update({ where: { id }, data: { version: { increment: 1 } } });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'crm', action: 'set_customer_address', entityType: 'crm_customer', entityId: id, after: { type: dto.type, city: dto.city } }));
      return this.detail(await this.load(tx, ctx, id));
    });
  }

  async removeAddress(ctx: RequestContext, meta: RequestMetadata, id: string, type: string) {
    if (type !== 'billing' && type !== 'shipping') throw invalid('type', 'must be billing or shipping');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      this.assertEditable(await this.load(tx, ctx, id));
      const r = await tx.crmCustomerAddress.deleteMany({ where: { customerId: id, type } });
      if (r.count === 0) throw notFound('Address');
      await tx.crmCustomer.update({ where: { id }, data: { version: { increment: 1 } } });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'crm', action: 'remove_customer_address', entityType: 'crm_customer', entityId: id, before: { type } }));
      return this.detail(await this.load(tx, ctx, id));
    });
  }

  // --------------------------------------------------------------- contacts

  async addContact(ctx: RequestContext, meta: RequestMetadata, id: string, dto: CustomerContactDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await this.lock(tx, id);
      this.assertEditable(await this.load(tx, ctx, id));
      const existing = await tx.crmCustomerContact.count({ where: { customerId: id } });
      if (existing >= MAX_CONTACTS) throw new BusinessRuleException('TOO_MANY_CONTACTS', `A customer can have at most ${MAX_CONTACTS} contacts`, 422);
      const primary = existing === 0 || dto.isPrimary === true;
      if (primary) await tx.crmCustomerContact.updateMany({ where: { customerId: id, isPrimary: true }, data: { isPrimary: false } });
      const k = await tx.crmCustomerContact.create({
        data: { companyId: ctx.companyId, customerId: id, name: dto.name.trim(), jobTitle: dto.jobTitle, email: dto.email?.toLowerCase(), phone: dto.phone, isPrimary: primary },
      });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'crm', action: 'add_customer_contact', entityType: 'crm_customer', entityId: id, after: { contactId: k.id, name: k.name, isPrimary: primary } }));
      return this.detail(await this.load(tx, ctx, id));
    });
  }

  private async contact(tx: Tx, id: string, contactId: string) {
    const k = await tx.crmCustomerContact.findFirst({ where: { id: contactId, customerId: id } });
    if (!k) throw notFound('Contact');
    return k;
  }

  async updateContact(ctx: RequestContext, meta: RequestMetadata, id: string, contactId: string, dto: UpdateContactDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      this.assertEditable(await this.load(tx, ctx, id));
      await this.contact(tx, id, contactId);
      await tx.crmCustomerContact.update({
        where: { id: contactId },
        data: {
          ...(dto.name ? { name: dto.name.trim() } : {}), ...(dto.jobTitle !== undefined ? { jobTitle: dto.jobTitle } : {}),
          ...(dto.email !== undefined ? { email: dto.email?.toLowerCase() ?? null } : {}), ...(dto.phone !== undefined ? { phone: dto.phone } : {}),
        },
      });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'crm', action: 'update_customer_contact', entityType: 'crm_customer', entityId: id, after: { contactId } }));
      return this.detail(await this.load(tx, ctx, id));
    });
  }

  /** Makes this contact the primary one; the previous primary is demoted in the same transaction. */
  async setPrimaryContact(ctx: RequestContext, meta: RequestMetadata, id: string, contactId: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await this.lock(tx, id);
      this.assertEditable(await this.load(tx, ctx, id));
      await this.contact(tx, id, contactId);
      await tx.crmCustomerContact.updateMany({ where: { customerId: id, isPrimary: true }, data: { isPrimary: false } });
      await tx.crmCustomerContact.update({ where: { id: contactId }, data: { isPrimary: true } });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'crm', action: 'set_primary_contact', entityType: 'crm_customer', entityId: id, after: { contactId } }));
      return this.detail(await this.load(tx, ctx, id));
    });
  }

  async removeContact(ctx: RequestContext, meta: RequestMetadata, id: string, contactId: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await this.lock(tx, id);
      this.assertEditable(await this.load(tx, ctx, id));
      const k = await this.contact(tx, id, contactId);
      const total = await tx.crmCustomerContact.count({ where: { customerId: id } });
      if (k.isPrimary && total > 1) throw new BusinessRuleException('PRIMARY_CONTACT_REQUIRED', 'Make another contact primary before removing the primary contact', 422);
      await tx.crmCustomerContact.delete({ where: { id: contactId } });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'crm', action: 'remove_customer_contact', entityType: 'crm_customer', entityId: id, before: { contactId, name: k.name } }));
      return this.detail(await this.load(tx, ctx, id));
    });
  }

  // =========================================================================================
  // Stable contract for other modules (Sales, POS, Accounting). tx is always the first parameter.
  // =========================================================================================

  /** The customer, or null when it does not exist in the company. Does not apply request scoping. */
  async findById(tx: Tx, companyId: string, id: string): Promise<CustomerRef | null> {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;
    const c = await tx.crmCustomer.findFirst({ where: { id, companyId } });
    return c ? ref(c) : null;
  }

  /** Type-ahead search by code, name, e-mail or phone. Archived customers are excluded unless asked for. */
  async search(tx: Tx, companyId: string, q: string, opts: { limit?: number; includeInactive?: boolean } = {}): Promise<CustomerRef[]> {
    const term = q.trim();
    const rows = await tx.crmCustomer.findMany({
      where: {
        companyId, status: opts.includeInactive ? { not: 'archived' } : 'active',
        ...(term ? { OR: [
          { name: { contains: term, mode: 'insensitive' } }, { customerCode: { contains: term, mode: 'insensitive' } },
          { email: { contains: term, mode: 'insensitive' } }, { phone: { contains: term } },
        ] } : {}),
      },
      orderBy: [{ name: 'asc' }, { id: 'asc' }], take: Math.min(Math.max(opts.limit ?? 20, 1), 100),
    });
    return rows.map(ref);
  }

  /**
   * Throws 404 when the customer does not exist and 422 CUSTOMER_NOT_ACTIVE when it is inactive, blocked or archived.
   * Sales and POS call this before issuing a document to a customer.
   */
  async assertActive(tx: Tx, companyId: string, id: string): Promise<CustomerRef> {
    const c = await this.findById(tx, companyId, id);
    if (!c) throw notFound('Customer');
    if (c.status !== 'active') throw new BusinessRuleException('CUSTOMER_NOT_ACTIVE', `Customer ${c.customerCode} is ${c.status} and cannot be used for new business`, 422);
    return c;
  }
}
