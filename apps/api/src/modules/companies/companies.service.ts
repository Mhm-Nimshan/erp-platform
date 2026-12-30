import { Injectable } from '@nestjs/common';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { buildOrderBy, pageArgs, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Company } from '../../generated/prisma/client';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { AuditService } from '../audit/audit.service';
import { notFound } from '../rbac/guards';
import { SUPER_ADMIN_ROLE } from '../rbac/permissions.catalogue';
import { CreateCompanyDto, ListCompaniesDto, UpdateCompanyDto } from './dto/company.dto';

const view = (c: Company) => ({
  id: c.id, name: c.name, baseCurrency: c.baseCurrency, timezone: c.timezone, createdAt: c.createdAt, updatedAt: c.updatedAt,
});

@Injectable()
export class CompaniesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async current(ctx: RequestContext) {
    const c = await this.prisma.company.findUnique({ where: { id: ctx.companyId } });
    if (!c) throw notFound('Company');
    return view(c);
  }

  /**
   * Base currency is fixed after creation: changing it would silently reinterpret every stored amount.
   * (A controlled currency-conversion process is a finance-module concern.)
   */
  async updateCurrent(ctx: RequestContext, meta: RequestMetadata, dto: UpdateCompanyDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await tx.company.findUnique({ where: { id: ctx.companyId } });
      if (!before) throw notFound('Company');
      const after = await tx.company.update({ where: { id: ctx.companyId }, data: { name: dto.name, timezone: dto.timezone } });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, {
        module: 'companies', action: 'update', entityType: 'company', entityId: ctx.companyId, before: view(before), after: view(after),
      }));
      return view(after);
    });
  }

  // ---- platform level (Super Admin) ----

  async listAll(q: ListCompaniesDto) {
    const where = q.q ? { name: { contains: q.q } } : {};
    const orderBy = buildOrderBy(q.sort, ['name', 'createdAt'], 'name');
    const items = await this.prisma.company.findMany({ where, orderBy, ...pageArgs(q) });
    const total = await this.prisma.company.count({ where });
    return toPage(items.map(view), total, q);
  }

  /** Creates a company with a head-office branch and gives the creator an administrator role in it (Super Admins stay Super Admin). */
  async create(ctx: RequestContext, meta: RequestMetadata, dto: CreateCompanyDto) {
    const company = await this.prisma.company.create({
      data: { name: dto.name, baseCurrency: dto.baseCurrency ?? 'LKR', timezone: dto.timezone ?? 'Asia/Colombo' },
    });
    // Everything below runs in the new tenant's context.
    await this.prisma.withTenant({ companyId: company.id }, async (tx) => {
      const roleName = ctx.permissions.has('platform.access.manage') ? SUPER_ADMIN_ROLE : 'Company Admin';
      const adminRole = await tx.role.findFirst({ where: { companyId: null, name: roleName } });
      if (!adminRole) throw new BusinessRuleException('SEED_MISSING', `System role "${roleName}" is not seeded`, 500);
      await tx.branch.create({ data: { companyId: company.id, code: 'HO', name: 'Head Office' } });
      await tx.userRoleAssignment.create({ data: { userId: ctx.userId, roleId: adminRole.id, companyId: company.id } });
      await this.audit.recordInTx(tx, {
        companyId: company.id, userId: ctx.userId, module: 'companies', action: 'create', entityType: 'company',
        entityId: company.id, after: view(company), ip: meta.ip, correlationId: meta.correlationId,
      });
    });
    return view(company);
  }
}
