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
  CreateAccountCategoryDto, CreateGlAccountDto, ListAccountsDto, ListCategoriesDto, UpdateAccountCategoryDto, UpdateGlAccountDto,
} from './dto/accounts.dto';
import { AccountType, defaultNormalBalance, wouldCreateCycle } from './finance.logic';
import { Tx } from './finance.shared';

const categoryView = (c: Prisma.GlAccountCategoryGetPayload<object>) => ({
  id: c.id,
  code: c.code,
  name: c.name,
  cashFlowSection: c.cashFlowSection,
  createdAt: c.createdAt.toISOString(),
});

type AccountRow = Prisma.GlAccountGetPayload<{ include: { category: true } }>;

const accountView = (a: AccountRow) => ({
  id: a.id,
  code: a.code,
  name: a.name,
  type: a.type,
  categoryId: a.categoryId,
  category: a.category ? { id: a.category.id, code: a.category.code, name: a.category.name, cashFlowSection: a.category.cashFlowSection } : null,
  parentId: a.parentId,
  isPostable: a.isPostable,
  normalBalance: a.normalBalance,
  isCash: a.isCash,
  isActive: a.isActive,
  description: a.description,
  version: a.version,
  createdAt: a.createdAt.toISOString(),
  updatedAt: a.updatedAt.toISOString(),
});

export interface AccountTreeNode {
  id: string;
  code: string;
  name: string;
  type: string;
  normalBalance: string;
  isPostable: boolean;
  isCash: boolean;
  isActive: boolean;
  categoryId: string | null;
  parentId: string | null;
  version: number;
  children: AccountTreeNode[];
}

@Injectable()
export class AccountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ---------------------------------------------------------------- categories

  async listCategories(ctx: RequestContext, q: ListCategoriesDto) {
    const where: Prisma.GlAccountCategoryWhereInput = q.q
      ? { OR: [{ code: { contains: q.q, mode: 'insensitive' } }, { name: { contains: q.q, mode: 'insensitive' } }] }
      : {};
    const orderBy = buildOrderBy(q.sort, ['code', 'name', 'createdAt'], 'code');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [items, total] = await Promise.all([
        tx.glAccountCategory.findMany({ where, orderBy, ...pageArgs(q) }),
        tx.glAccountCategory.count({ where }),
      ]);
      return toPage(items.map(categoryView), total, q);
    });
  }

  async createCategory(ctx: RequestContext, meta: RequestMetadata, dto: CreateAccountCategoryDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const code = dto.code.trim().toUpperCase();
      const exists = await tx.glAccountCategory.findFirst({ where: { companyId: ctx.companyId, code } });
      if (exists) throw new BusinessRuleException('DUPLICATE_CODE', `Account category ${code} already exists`, 409);
      const row = await tx.glAccountCategory.create({
        data: {
          companyId: ctx.companyId,
          code,
          name: dto.name.trim(),
          cashFlowSection: dto.cashFlowSection ?? null,
        },
      });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, { module: 'finance', action: 'create_category', entityType: 'gl_account_category', entityId: row.id, after: categoryView(row) }),
      );
      return categoryView(row);
    });
  }

  async updateCategory(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateAccountCategoryDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await tx.glAccountCategory.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!before) throw notFound('Account category');
      const after = await tx.glAccountCategory.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.cashFlowSection !== undefined ? { cashFlowSection: dto.cashFlowSection } : {}),
        },
      });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'finance',
          action: 'update_category',
          entityType: 'gl_account_category',
          entityId: id,
          before: categoryView(before),
          after: categoryView(after),
        }),
      );
      return categoryView(after);
    });
  }

  // ---------------------------------------------------------------- accounts

  async listAccounts(ctx: RequestContext, q: ListAccountsDto) {
    const where: Prisma.GlAccountWhereInput = {
      ...(q.includeInactive ? {} : { isActive: true }),
      ...(q.type ? { type: q.type } : {}),
      ...(q.categoryId ? { categoryId: q.categoryId } : {}),
      ...(q.isPostable !== undefined ? { isPostable: q.isPostable } : {}),
      ...(q.isCash !== undefined ? { isCash: q.isCash } : {}),
      ...(q.q ? { OR: [{ code: { contains: q.q, mode: 'insensitive' } }, { name: { contains: q.q, mode: 'insensitive' } }] } : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['code', 'name', 'type', 'createdAt'], 'code');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [items, total] = await Promise.all([
        tx.glAccount.findMany({ where, orderBy, include: { category: true }, ...pageArgs(q) }),
        tx.glAccount.count({ where }),
      ]);
      return toPage(items.map(accountView), total, q);
    });
  }

  async accountTree(ctx: RequestContext, includeInactive = false): Promise<AccountTreeNode[]> {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const rows = await tx.glAccount.findMany({
        where: includeInactive ? {} : { isActive: true },
        orderBy: [{ code: 'asc' }],
      });
      const map = new Map<string, AccountTreeNode>();
      for (const r of rows) {
        map.set(r.id, {
          id: r.id,
          code: r.code,
          name: r.name,
          type: r.type,
          normalBalance: r.normalBalance,
          isPostable: r.isPostable,
          isCash: r.isCash,
          isActive: r.isActive,
          categoryId: r.categoryId,
          parentId: r.parentId,
          version: r.version,
          children: [],
        });
      }
      const roots: AccountTreeNode[] = [];
      for (const node of map.values()) {
        if (node.parentId && map.has(node.parentId)) {
          map.get(node.parentId)!.children.push(node);
        } else {
          roots.push(node);
        }
      }
      return roots;
    });
  }

  async getAccount(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const row = await tx.glAccount.findFirst({ where: { id, companyId: ctx.companyId }, include: { category: true } });
      if (!row) throw notFound('GL account');
      return accountView(row);
    });
  }

  async createAccount(ctx: RequestContext, meta: RequestMetadata, dto: CreateGlAccountDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const code = dto.code.trim().toUpperCase();
      const name = dto.name.trim();
      const isPostable = dto.isPostable ?? true;
      const isCash = dto.isCash ?? false;
      const normalBalance = dto.normalBalance ?? defaultNormalBalance(dto.type as AccountType);

      if (isCash && (dto.type !== 'asset' || !isPostable)) {
        throw new BusinessRuleException('INVALID_CASH_ACCOUNT', 'Cash accounts must be postable asset accounts', 422);
      }

      const dup = await tx.glAccount.findFirst({ where: { companyId: ctx.companyId, code }, select: { id: true } });
      if (dup) throw new BusinessRuleException('DUPLICATE_CODE', `GL account ${code} already exists`, 409);

      if (dto.categoryId) {
        const cat = await tx.glAccountCategory.findFirst({ where: { id: dto.categoryId, companyId: ctx.companyId }, select: { id: true } });
        if (!cat) throw new BusinessRuleException('CATEGORY_NOT_FOUND', 'Account category not found', 422);
      }
      if (dto.parentId) {
        const parent = await tx.glAccount.findFirst({ where: { id: dto.parentId, companyId: ctx.companyId }, select: { id: true, type: true } });
        if (!parent) throw new BusinessRuleException('PARENT_NOT_FOUND', 'Parent GL account not found', 422);
        if (parent.type !== dto.type) {
          throw new BusinessRuleException('PARENT_TYPE_MISMATCH', 'Child account must have the same account type as its parent', 422);
        }
      }

      const row = await tx.glAccount.create({
        data: {
          companyId: ctx.companyId,
          code,
          name,
          type: dto.type,
          categoryId: dto.categoryId ?? null,
          parentId: dto.parentId ?? null,
          isPostable,
          normalBalance,
          isCash,
          description: dto.description?.trim() ?? null,
        },
        include: { category: true },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, { module: 'finance', action: 'create_account', entityType: 'gl_account', entityId: row.id, after: accountView(row) }),
      );
      return accountView(row);
    });
  }

  async updateAccount(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateGlAccountDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await tx.glAccount.findFirst({ where: { id, companyId: ctx.companyId }, include: { category: true } });
      if (!before) throw notFound('GL account');

      const nextPostable = dto.isPostable ?? before.isPostable;
      const nextCash = dto.isCash ?? before.isCash;

      if (nextCash && (before.type !== 'asset' || !nextPostable)) {
        throw new BusinessRuleException('INVALID_CASH_ACCOUNT', 'Cash accounts must be postable asset accounts', 422);
      }

      if (before.isPostable && dto.isPostable === false) {
        const used = await tx.journalLine.findFirst({ where: { accountId: id }, select: { id: true } });
        if (used) throw new BusinessRuleException('ACCOUNT_IN_USE', 'Cannot make an account non-postable after journal lines exist', 422);
      }

      if (before.isCash && dto.isCash === false) {
        const linkedBank = await tx.finBankAccount.findFirst({ where: { glAccountId: id }, select: { id: true } });
        if (linkedBank) throw new BusinessRuleException('BANK_ACCOUNT_LINKED', 'Cannot unset cash flag on an account linked to a bank account', 422);
      }

      if (dto.categoryId !== undefined && dto.categoryId !== null) {
        const cat = await tx.glAccountCategory.findFirst({ where: { id: dto.categoryId, companyId: ctx.companyId }, select: { id: true } });
        if (!cat) throw new BusinessRuleException('CATEGORY_NOT_FOUND', 'Account category not found', 422);
      }

      if (dto.parentId !== undefined && dto.parentId !== null) {
        if (dto.parentId === id) {
          throw new BusinessRuleException('ACCOUNT_CYCLE', 'An account cannot be its own parent', 422);
        }
        const all = await tx.glAccount.findMany({ where: { companyId: ctx.companyId }, select: { id: true, parentId: true, type: true } });
        const parentRow = all.find((a) => a.id === dto.parentId);
        if (!parentRow) throw new BusinessRuleException('PARENT_NOT_FOUND', 'Parent GL account not found', 422);
        if (parentRow.type !== before.type) {
          throw new BusinessRuleException('PARENT_TYPE_MISMATCH', 'Child account must have the same account type as its parent', 422);
        }
        const parentMap = new Map<string, string | null>(all.map((a) => [a.id, a.parentId]));
        if (wouldCreateCycle(parentMap, id, dto.parentId)) {
          throw new BusinessRuleException('ACCOUNT_CYCLE', 'Setting this parent would create a cycle in the Chart of Accounts', 422);
        }
      }

      const res = await tx.glAccount.updateMany({
        where: { id, version: dto.version },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.categoryId !== undefined ? { categoryId: dto.categoryId } : {}),
          ...(dto.parentId !== undefined ? { parentId: dto.parentId } : {}),
          ...(dto.isPostable !== undefined ? { isPostable: dto.isPostable } : {}),
          ...(dto.isCash !== undefined ? { isCash: dto.isCash } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          ...(dto.description !== undefined ? { description: dto.description?.trim() ?? null } : {}),
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();

      const after = await tx.glAccount.findUniqueOrThrow({ where: { id }, include: { category: true } });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'finance',
          action: 'update_account',
          entityType: 'gl_account',
          entityId: id,
          before: accountView(before),
          after: accountView(after),
        }),
      );
      return accountView(after);
    });
  }

  // ---------------------------------------------------------------- exported in-tx helpers

  async assertPostableAccountInTx(
    tx: Tx,
    companyId: string,
    accountId: string,
    opts: { requireCash?: boolean } = {},
  ) {
    const acc = await tx.glAccount.findFirst({ where: { id: accountId, companyId } });
    if (!acc) throw new BusinessRuleException('ACCOUNT_NOT_FOUND', 'GL account not found', 422);
    if (!acc.isActive) throw new BusinessRuleException('ACCOUNT_INACTIVE', `GL account ${acc.code} is inactive`, 422);
    if (!acc.isPostable) throw new BusinessRuleException('ACCOUNT_NOT_POSTABLE', `GL account ${acc.code} is a header account and cannot be posted to`, 422);
    if (opts.requireCash && !acc.isCash) {
      throw new BusinessRuleException('ACCOUNT_NOT_CASH', `GL account ${acc.code} is not marked as a cash/bank account`, 422);
    }
    return acc;
  }

  async findByCodeInTx(tx: Tx, companyId: string, code: string) {
    return tx.glAccount.findFirst({ where: { companyId, code: code.trim().toUpperCase() } });
  }
}
