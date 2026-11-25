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
  CreateLocationDto,
  CreateWarehouseDto,
  ListLocationsDto,
  ListWarehousesDto,
  UpdateLocationDto,
  UpdateWarehouseDto,
} from './dto/warehouse.dto';
import { assertBranch, loadVisibleWarehouse, Tx, warehouseBranchScope } from './inventory.shared';

const warehouseInclude = {
  branch: { select: { id: true, code: true, name: true } },
} satisfies Prisma.WarehouseInclude;

type WarehouseRow = Prisma.WarehouseGetPayload<{ include: typeof warehouseInclude }>;

const warehouseView = (w: WarehouseRow) => ({
  id: w.id,
  code: w.code,
  name: w.name,
  branchId: w.branchId,
  branch: w.branch,
  address: w.address,
  isActive: w.isActive,
  version: w.version,
  createdAt: w.createdAt,
});

const locationView = (l: {
  id: string;
  warehouseId: string;
  code: string;
  name: string | null;
  isActive: boolean;
  version: number;
  createdAt: Date;
}) => ({
  id: l.id,
  warehouseId: l.warehouseId,
  code: l.code,
  name: l.name,
  isActive: l.isActive,
  version: l.version,
  createdAt: l.createdAt,
});

@Injectable()
export class WarehousesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(ctx: RequestContext, q: ListWarehousesDto) {
    const where: Prisma.WarehouseWhereInput = {
      companyId: ctx.companyId,
      AND: [warehouseBranchScope(ctx)],
      ...(q.includeInactive ? {} : { isActive: true }),
      ...(q.branchId ? { branchId: q.branchId } : {}),
      ...(q.q
        ? {
            OR: [
              { code: { contains: q.q, mode: 'insensitive' } },
              { name: { contains: q.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['code', 'name', 'createdAt'], 'name');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [rows, total] = await Promise.all([
        tx.warehouse.findMany({ where, include: warehouseInclude, orderBy, ...pageArgs(q) }),
        tx.warehouse.count({ where }),
      ]);
      return toPage(rows.map(warehouseView), total, q);
    });
  }

  async get(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const wh = await tx.warehouse.findFirst({
        where: { id, companyId: ctx.companyId, ...warehouseBranchScope(ctx) },
        include: {
          ...warehouseInclude,
          locations: { orderBy: [{ code: 'asc' }] },
        },
      });
      if (!wh) throw notFound('Warehouse');
      return {
        ...warehouseView(wh),
        locations: wh.locations.map(locationView),
      };
    });
  }

  async create(ctx: RequestContext, meta: RequestMetadata, dto: CreateWarehouseDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await assertBranch(tx, ctx, dto.branchId);
      const code = dto.code.trim().toUpperCase();
      if (await tx.warehouse.findFirst({ where: { companyId: ctx.companyId, code }, select: { id: true } })) {
        throw new BusinessRuleException('DUPLICATE_CODE', `Warehouse code "${code}" already exists`, 409);
      }
      const created = await tx.warehouse.create({
        data: {
          companyId: ctx.companyId,
          branchId: dto.branchId ?? null,
          code,
          name: dto.name.trim(),
          address: dto.address?.trim() || null,
        },
        include: warehouseInclude,
      });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'inventory',
          action: 'create_warehouse',
          entityType: 'warehouse',
          entityId: created.id,
          after: warehouseView(created),
        }),
      );
      return warehouseView(created);
    });
  }

  async update(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateWarehouseDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await tx.warehouse.findFirst({
        where: { id, companyId: ctx.companyId, ...warehouseBranchScope(ctx) },
        include: warehouseInclude,
      });
      if (!before) throw notFound('Warehouse');
      if (dto.branchId !== undefined) await assertBranch(tx, ctx, dto.branchId);

      const res = await tx.warehouse.updateMany({
        where: { id, companyId: ctx.companyId, version: dto.version },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.branchId !== undefined ? { branchId: dto.branchId } : {}),
          ...(dto.address !== undefined ? { address: dto.address?.trim() || null } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();
      const after = await tx.warehouse.findUniqueOrThrow({ where: { id }, include: warehouseInclude });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'inventory',
          action: 'update_warehouse',
          entityType: 'warehouse',
          entityId: id,
          before: warehouseView(before),
          after: warehouseView(after),
        }),
      );
      return warehouseView(after);
    });
  }

  // ================================================================ Locations

  async listLocations(ctx: RequestContext, warehouseId: string, q: ListLocationsDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await loadVisibleWarehouse(tx, ctx, warehouseId);
      const where: Prisma.WarehouseLocationWhereInput = {
        companyId: ctx.companyId,
        warehouseId,
        ...(q.includeInactive ? {} : { isActive: true }),
        ...(q.q
          ? {
              OR: [
                { code: { contains: q.q, mode: 'insensitive' } },
                { name: { contains: q.q, mode: 'insensitive' } },
              ],
            }
          : {}),
      };
      const orderBy = buildOrderBy(q.sort, ['code', 'name', 'createdAt'], 'code');
      const [rows, total] = await Promise.all([
        tx.warehouseLocation.findMany({ where, orderBy, ...pageArgs(q) }),
        tx.warehouseLocation.count({ where }),
      ]);
      return toPage(rows.map(locationView), total, q);
    });
  }

  async createLocation(ctx: RequestContext, meta: RequestMetadata, warehouseId: string, dto: CreateLocationDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await loadVisibleWarehouse(tx, ctx, warehouseId);
      const code = dto.code.trim().toUpperCase();
      if (await tx.warehouseLocation.findFirst({ where: { warehouseId, code }, select: { id: true } })) {
        throw new BusinessRuleException('DUPLICATE_CODE', `Location code "${code}" already exists in this warehouse`, 409);
      }
      const created = await tx.warehouseLocation.create({
        data: {
          companyId: ctx.companyId,
          warehouseId,
          code,
          name: dto.name?.trim() || null,
        },
      });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'inventory',
          action: 'create_location',
          entityType: 'warehouse_location',
          entityId: created.id,
          after: locationView(created),
        }),
      );
      return locationView(created);
    });
  }

  async updateLocation(
    ctx: RequestContext,
    meta: RequestMetadata,
    warehouseId: string,
    locationId: string,
    dto: UpdateLocationDto,
  ) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await loadVisibleWarehouse(tx, ctx, warehouseId);
      const before = await tx.warehouseLocation.findFirst({ where: { id: locationId, warehouseId, companyId: ctx.companyId } });
      if (!before) throw notFound('Warehouse location');

      const res = await tx.warehouseLocation.updateMany({
        where: { id: locationId, warehouseId, companyId: ctx.companyId, version: dto.version },
        data: {
          ...(dto.name !== undefined ? { name: dto.name?.trim() || null } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();
      const after = await tx.warehouseLocation.findUniqueOrThrow({ where: { id: locationId } });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'inventory',
          action: 'update_location',
          entityType: 'warehouse_location',
          entityId: locationId,
          before: locationView(before),
          after: locationView(after),
        }),
      );
      return locationView(after);
    });
  }

  /** Exported transactional helper for other modules validating a warehouse exists and is active. */
  async findActiveInTx(tx: Tx, companyId: string, warehouseId: string) {
    return tx.warehouse.findFirst({ where: { id: warehouseId, companyId, isActive: true } });
  }
}
