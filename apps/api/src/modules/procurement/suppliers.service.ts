import { Injectable } from '@nestjs/common';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { buildOrderBy, pageArgs, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { notFound, versionMismatch } from '../rbac/guards';
import { SequencesService } from '../sequences/sequences.service';
import {
  CreateSupplierContactDto,
  CreateSupplierDto,
  ListSuppliersDto,
  UpdateSupplierContactDto,
  UpdateSupplierDto,
} from './dto/supplier.dto';
import { computeSupplierBalances, D, fmtMoney, ZERO } from './procurement.logic';
import { branchScope, isoDate, parseDate, Tx } from './procurement.shared';

const supplierInclude = {
  contacts: { orderBy: [{ isPrimary: 'desc' as const }, { name: 'asc' as const }] },
} satisfies Prisma.SupplierInclude;

type SupplierRow = Prisma.SupplierGetPayload<{ include: typeof supplierInclude }>;
type ContactRow = Prisma.SupplierContactGetPayload<object>;

function contactView(c: ContactRow) {
  return {
    id: c.id,
    supplierId: c.supplierId,
    name: c.name,
    role: c.role,
    email: c.email,
    phone: c.phone,
    isPrimary: c.isPrimary,
  };
}

function supplierView(s: SupplierRow) {
  return {
    id: s.id,
    supplierNo: s.supplierNo,
    name: s.name,
    category: s.category,
    registrationNo: s.registrationNo,
    taxId: s.taxId,
    email: s.email,
    phone: s.phone,
    address: s.address,
    paymentTermDays: s.paymentTermDays,
    currency: s.currency,
    openingBalance: fmtMoney(s.openingBalance),
    openingBalanceDate: isoDate(s.openingBalanceDate),
    status: s.status,
    version: s.version,
    createdBy: s.createdBy,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    contacts: s.contacts.map(contactView),
  };
}

@Injectable()
export class SuppliersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sequences: SequencesService,
  ) {}

  /** Exported in-tx lookup helper for other modules. */
  async findByIdInTx(tx: Tx, companyId: string, id: string) {
    const s = await tx.supplier.findFirst({
      where: { id, companyId, deletedAt: null },
      include: supplierInclude,
    });
    return s ? supplierView(s) : null;
  }

  async list(ctx: RequestContext, q: ListSuppliersDto) {
    const where: Prisma.SupplierWhereInput = {
      companyId: ctx.companyId,
      deletedAt: null,
      ...(q.status ? { status: q.status } : {}),
      ...(q.category ? { category: { equals: q.category.trim() } } : {}),
      ...(q.q
        ? {
            OR: [
              { supplierNo: { contains: q.q } },
              { name: { contains: q.q } },
              { email: { contains: q.q } },
              { taxId: { contains: q.q } },
            ],
          }
        : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['supplierNo', 'name', 'category', 'openingBalance', 'status', 'createdAt'], 'name');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [rows, total] = await Promise.all([
        tx.supplier.findMany({ where, include: supplierInclude, orderBy, ...pageArgs(q) }),
        tx.supplier.count({ where }),
      ]);
      return toPage(rows.map(supplierView), total, q);
    });
  }

  async get(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const s = await tx.supplier.findFirst({
        where: { id, companyId: ctx.companyId, deletedAt: null },
        include: supplierInclude,
      });
      if (!s) throw notFound('Supplier');
      return supplierView(s);
    });
  }

  async balances(ctx: RequestContext) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [suppliers, openInvoices] = await Promise.all([
        tx.supplier.findMany({
          where: { companyId: ctx.companyId, deletedAt: null },
          select: {
            id: true,
            supplierNo: true,
            name: true,
            currency: true,
            status: true,
            openingBalance: true,
            openingBalanceDate: true,
          },
          orderBy: { name: 'asc' },
        }),
        tx.supplierInvoice.findMany({
          where: {
            companyId: ctx.companyId,
            ...branchScope(ctx),
            status: { in: ['approved', 'partially_paid'] },
          },
          select: {
            supplierId: true,
            currency: true,
            totalAmount: true,
            paidAmount: true,
          },
        }),
      ]);

      return computeSupplierBalances(
        suppliers.map((s) => ({
          id: s.id,
          supplierNo: s.supplierNo,
          name: s.name,
          currency: s.currency,
          status: s.status,
          openingBalance: s.openingBalance,
          openingBalanceDate: isoDate(s.openingBalanceDate),
        })),
        openInvoices,
      );
    });
  }

  async create(ctx: RequestContext, meta: RequestMetadata, dto: CreateSupplierDto) {
    const openingBalance =
      dto.openingBalance !== undefined ? D(dto.openingBalance).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP) : ZERO;
    const openingBalanceDate = dto.openingBalanceDate ? parseDate(dto.openingBalanceDate, 'openingBalanceDate') : null;

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const { formatted } = await this.sequences.next(tx, ctx.companyId, 'supplier');

      // Normalize contacts so at most one contact is primary
      const contacts = dto.contacts ?? [];
      let primaryAssigned = false;
      const normalizedContacts = contacts.map((c) => {
        const isPrimary = Boolean(c.isPrimary) && !primaryAssigned;
        if (isPrimary) primaryAssigned = true;
        return {
          companyId: ctx.companyId,
          name: c.name.trim(),
          role: c.role?.trim() || null,
          email: c.email?.trim() || null,
          phone: c.phone?.trim() || null,
          isPrimary,
        };
      });

      const created = await tx.supplier.create({
        data: {
          companyId: ctx.companyId,
          supplierNo: formatted,
          name: dto.name.trim(),
          category: dto.category?.trim() || null,
          registrationNo: dto.registrationNo?.trim() || null,
          taxId: dto.taxId?.trim() || null,
          email: dto.email?.trim() || null,
          phone: dto.phone?.trim() || null,
          address: dto.address?.trim() || null,
          paymentTermDays: dto.paymentTermDays ?? 30,
          currency: dto.currency,
          openingBalance,
          openingBalanceDate,
          status: 'active',
          createdBy: ctx.userId,
          ...(normalizedContacts.length > 0 ? { contacts: { create: normalizedContacts } } : {}),
        },
        include: supplierInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'procurement',
          action: 'create_supplier',
          entityType: 'supplier',
          entityId: created.id,
          after: {
            supplierNo: created.supplierNo,
            name: created.name,
            currency: created.currency,
            paymentTermDays: created.paymentTermDays,
            openingBalance: fmtMoney(created.openingBalance),
            openingBalanceDate: isoDate(created.openingBalanceDate),
          },
        }),
      );
      return supplierView(created);
    });
  }

  async update(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateSupplierDto) {
    const openingBalance =
      dto.openingBalance !== undefined ? D(dto.openingBalance).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP) : undefined;
    const openingBalanceDate =
      dto.openingBalanceDate !== undefined
        ? dto.openingBalanceDate
          ? parseDate(dto.openingBalanceDate, 'openingBalanceDate')
          : null
        : undefined;

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM suppliers WHERE id = ${id} AND company_id = ${ctx.companyId} FOR UPDATE`;
      const existing = await tx.supplier.findFirst({
        where: { id, companyId: ctx.companyId, deletedAt: null },
        include: supplierInclude,
      });
      if (!existing) throw notFound('Supplier');
      if (existing.version !== dto.version) throw versionMismatch();

      const updated = await tx.supplier.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.category !== undefined ? { category: dto.category?.trim() || null } : {}),
          ...(dto.registrationNo !== undefined ? { registrationNo: dto.registrationNo?.trim() || null } : {}),
          ...(dto.taxId !== undefined ? { taxId: dto.taxId?.trim() || null } : {}),
          ...(dto.email !== undefined ? { email: dto.email?.trim() || null } : {}),
          ...(dto.phone !== undefined ? { phone: dto.phone?.trim() || null } : {}),
          ...(dto.address !== undefined ? { address: dto.address?.trim() || null } : {}),
          ...(dto.paymentTermDays !== undefined ? { paymentTermDays: dto.paymentTermDays } : {}),
          ...(dto.currency !== undefined ? { currency: dto.currency } : {}),
          ...(openingBalance !== undefined ? { openingBalance } : {}),
          ...(openingBalanceDate !== undefined ? { openingBalanceDate } : {}),
          ...(dto.status !== undefined ? { status: dto.status } : {}),
          version: { increment: 1 },
        },
        include: supplierInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'procurement',
          action: 'update_supplier',
          entityType: 'supplier',
          entityId: id,
          before: {
            name: existing.name,
            status: existing.status,
            paymentTermDays: existing.paymentTermDays,
            openingBalance: fmtMoney(existing.openingBalance),
            openingBalanceDate: isoDate(existing.openingBalanceDate),
          },
          after: {
            name: updated.name,
            status: updated.status,
            paymentTermDays: updated.paymentTermDays,
            openingBalance: fmtMoney(updated.openingBalance),
            openingBalanceDate: isoDate(updated.openingBalanceDate),
          },
        }),
      );
      return supplierView(updated);
    });
  }

  async softDelete(ctx: RequestContext, meta: RequestMetadata, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM suppliers WHERE id = ${id} AND company_id = ${ctx.companyId} FOR UPDATE`;
      const existing = await tx.supplier.findFirst({
        where: { id, companyId: ctx.companyId, deletedAt: null },
      });
      if (!existing) throw notFound('Supplier');

      const openPoCount = await tx.purchaseOrder.count({
        where: {
          companyId: ctx.companyId,
          supplierId: id,
          status: { in: ['draft', 'pending_approval', 'approved', 'partially_received'] },
        },
      });
      if (openPoCount > 0) {
        throw new BusinessRuleException(
          'SUPPLIER_HAS_OPEN_POS',
          `Cannot delete supplier "${existing.supplierNo}" with ${openPoCount} open purchase order(s)`,
          409,
        );
      }

      const now = new Date();
      await tx.supplier.update({
        where: { id },
        data: { deletedAt: now, status: 'inactive', version: { increment: 1 } },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'procurement',
          action: 'delete_supplier',
          entityType: 'supplier',
          entityId: id,
          before: { supplierNo: existing.supplierNo, status: existing.status },
          after: { deletedAt: now.toISOString(), status: 'inactive' },
        }),
      );
      return { id, deleted: true };
    });
  }

  // ------------------------------------------------------------------ Contacts (single primary enforced)

  async addContact(ctx: RequestContext, meta: RequestMetadata, supplierId: string, dto: CreateSupplierContactDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM suppliers WHERE id = ${supplierId} AND company_id = ${ctx.companyId} FOR UPDATE`;
      const supplier = await tx.supplier.findFirst({
        where: { id: supplierId, companyId: ctx.companyId, deletedAt: null },
        select: { id: true, supplierNo: true },
      });
      if (!supplier) throw notFound('Supplier');

      if (dto.isPrimary) {
        await tx.supplierContact.updateMany({
          where: { supplierId, companyId: ctx.companyId, isPrimary: true },
          data: { isPrimary: false },
        });
      }

      const contact = await tx.supplierContact.create({
        data: {
          companyId: ctx.companyId,
          supplierId,
          name: dto.name.trim(),
          role: dto.role?.trim() || null,
          email: dto.email?.trim() || null,
          phone: dto.phone?.trim() || null,
          isPrimary: Boolean(dto.isPrimary),
        },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'procurement',
          action: 'add_supplier_contact',
          entityType: 'supplier',
          entityId: supplierId,
          after: { contactId: contact.id, name: contact.name, isPrimary: contact.isPrimary },
        }),
      );
      return contactView(contact);
    });
  }

  async updateContact(
    ctx: RequestContext,
    meta: RequestMetadata,
    supplierId: string,
    contactId: string,
    dto: UpdateSupplierContactDto,
  ) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM suppliers WHERE id = ${supplierId} AND company_id = ${ctx.companyId} FOR UPDATE`;
      const supplier = await tx.supplier.findFirst({
        where: { id: supplierId, companyId: ctx.companyId, deletedAt: null },
        select: { id: true },
      });
      if (!supplier) throw notFound('Supplier');

      const existing = await tx.supplierContact.findFirst({
        where: { id: contactId, supplierId, companyId: ctx.companyId },
      });
      if (!existing) throw notFound('Supplier contact');

      if (dto.isPrimary === true) {
        await tx.supplierContact.updateMany({
          where: { supplierId, companyId: ctx.companyId, isPrimary: true, id: { not: contactId } },
          data: { isPrimary: false },
        });
      }

      const updated = await tx.supplierContact.update({
        where: { id: contactId },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.role !== undefined ? { role: dto.role?.trim() || null } : {}),
          ...(dto.email !== undefined ? { email: dto.email?.trim() || null } : {}),
          ...(dto.phone !== undefined ? { phone: dto.phone?.trim() || null } : {}),
          ...(dto.isPrimary !== undefined ? { isPrimary: dto.isPrimary } : {}),
        },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'procurement',
          action: 'update_supplier_contact',
          entityType: 'supplier',
          entityId: supplierId,
          before: { contactId, name: existing.name, isPrimary: existing.isPrimary },
          after: { contactId, name: updated.name, isPrimary: updated.isPrimary },
        }),
      );
      return contactView(updated);
    });
  }

  async deleteContact(ctx: RequestContext, meta: RequestMetadata, supplierId: string, contactId: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM suppliers WHERE id = ${supplierId} AND company_id = ${ctx.companyId} FOR UPDATE`;
      const existing = await tx.supplierContact.findFirst({
        where: { id: contactId, supplierId, companyId: ctx.companyId },
      });
      if (!existing) throw notFound('Supplier contact');

      await tx.supplierContact.delete({ where: { id: contactId } });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'procurement',
          action: 'delete_supplier_contact',
          entityType: 'supplier',
          entityId: supplierId,
          before: { contactId, name: existing.name },
        }),
      );
      return { id: contactId, deleted: true };
    });
  }
}
