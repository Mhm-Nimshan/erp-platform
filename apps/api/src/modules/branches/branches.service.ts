import { ForbiddenException, Injectable } from '@nestjs/common';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { buildOrderBy, pageArgs, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Branch, Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { notFound, versionMismatch } from '../rbac/guards';
import { CreateBranchDto, ListBranchesDto, UpdateBranchDto } from './dto/branch.dto';

const view = (b: Branch) => ({
  id: b.id, code: b.code, name: b.name, isActive: b.isActive, version: b.version,
  createdAt: b.createdAt, updatedAt: b.updatedAt,
});

@Injectable()
export class BranchesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Users limited to some branches only see those branches. */
  private scope(ctx: RequestContext): Prisma.BranchWhereInput {
    return { companyId: ctx.companyId, ...(ctx.branchIds ? { id: { in: [...ctx.branchIds] } } : {}) };
  }

  async list(ctx: RequestContext, q: ListBranchesDto) {
    const where: Prisma.BranchWhereInput = {
      ...this.scope(ctx),
      ...(q.isActive !== undefined ? { isActive: q.isActive } : {}),
      ...(q.q ? { OR: [{ name: { contains: q.q, mode: 'insensitive' } }, { code: { contains: q.q, mode: 'insensitive' } }] } : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['code', 'name', 'createdAt'], 'code');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const items = await tx.branch.findMany({ where, orderBy, ...pageArgs(q) });
      const total = await tx.branch.count({ where });
      return toPage(items.map(view), total, q);
    });
  }

  async get(ctx: RequestContext, id: string) {
    const b = await this.prisma.withTenant(toTenant(ctx), (tx) => tx.branch.findFirst({ where: { id, ...this.scope(ctx) } }));
    if (!b) throw notFound('Branch');
    return view(b);
  }

  async create(ctx: RequestContext, meta: RequestMetadata, dto: CreateBranchDto) {
    if (ctx.branchIds !== null) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Creating branches requires company-wide access' });
    }
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const b = await tx.branch.create({ data: { companyId: ctx.companyId, code: dto.code, name: dto.name } });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'branches', action: 'create', entityType: 'branch', entityId: b.id, after: view(b) }));
      return view(b);
    });
  }

  async update(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateBranchDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await tx.branch.findFirst({ where: { id, ...this.scope(ctx) } });
      if (!before) throw notFound('Branch');
      const res = await tx.branch.updateMany({
        where: { id, companyId: ctx.companyId, version: dto.version },
        data: { name: dto.name, isActive: dto.isActive, version: { increment: 1 } },
      });
      if (res.count === 0) throw versionMismatch();
      const after = await tx.branch.findUniqueOrThrow({ where: { id } });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, {
        module: 'branches', action: 'update', entityType: 'branch', entityId: id, before: view(before), after: view(after),
      }));
      return view(after);
    });
  }

  /** Branches are referenced by transactions, so "delete" deactivates. */
  async deactivate(ctx: RequestContext, meta: RequestMetadata, id: string) {
    const current = await this.get(ctx, id);
    return this.update(ctx, meta, id, { version: current.version, isActive: false });
  }
}
