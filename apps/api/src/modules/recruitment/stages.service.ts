import { Injectable } from '@nestjs/common';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { notFound, versionMismatch } from '../rbac/guards';
import { CreateStageDto, ReorderStagesDto, UpdateStageDto } from './dto/recruitment.dto';
import { DEFAULT_STAGES, SPECIAL_STAGE_KINDS, StageKind } from './recruitment.logic';

type Tx = Prisma.TransactionClient;
type StageRow = Prisma.RecruitmentStageGetPayload<object>;

@Injectable()
export class StagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private view(s: StageRow) {
    return {
      id: s.id,
      code: s.code,
      name: s.name,
      kind: s.kind as StageKind,
      position: s.position,
      isActive: s.isActive,
      version: s.version,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
    };
  }

  /**
   * Auto-seeds the standard six hiring pipeline stages if a company has no stages yet.
   * Safe under concurrent first calls via `skipDuplicates`.
   */
  async ensureDefaultStagesInTx(tx: Tx, companyId: string): Promise<void> {
    const count = await tx.recruitmentStage.count({ where: { companyId } });
    if (count > 0) return;
    await tx.recruitmentStage.createMany({
      data: DEFAULT_STAGES.map((s) => ({
        companyId,
        code: s.code,
        name: s.name,
        kind: s.kind,
        position: s.position,
        isActive: true,
      })),
      skipDuplicates: true,
    });
  }

  /** Finds the single active stage for a special kind (`initial`, `hired`, or `rejected`), seeding defaults if needed. */
  async getSpecialStageInTx(tx: Tx, companyId: string, kind: 'initial' | 'hired' | 'rejected'): Promise<StageRow> {
    await this.ensureDefaultStagesInTx(tx, companyId);
    const stage = await tx.recruitmentStage.findFirst({ where: { companyId, kind, isActive: true } });
    if (!stage) {
      const code = kind === 'initial' ? 'NO_INITIAL_STAGE' : kind === 'hired' ? 'NO_HIRED_STAGE' : 'NO_REJECTED_STAGE';
      throw new BusinessRuleException(code, `No active "${kind}" recruitment stage is configured for this company`, 422);
    }
    return stage;
  }

  private async assertSpecialKindAvailable(tx: Tx, companyId: string, kind: StageKind, isActive: boolean, exceptId?: string): Promise<void> {
    if (!isActive || !SPECIAL_STAGE_KINDS.includes(kind)) return;
    const conflict = await tx.recruitmentStage.findFirst({
      where: { companyId, kind, isActive: true, ...(exceptId ? { NOT: { id: exceptId } } : {}) },
      select: { id: true, code: true },
    });
    if (conflict) {
      throw new BusinessRuleException(
        'DUPLICATE_STAGE_KIND',
        `An active "${kind}" stage already exists (${conflict.code}); deactivate it before activating another`,
        409,
      );
    }
  }

  private mapUniqueError(err: unknown): never {
    const msg = String((err as Error)?.message ?? err);
    if (msg.includes('recruitment_stages_one_special_kind')) {
      throw new BusinessRuleException('DUPLICATE_STAGE_KIND', 'Only one active initial, hired or rejected stage is allowed', 409);
    }
    if (msg.includes('recruitment_stages_company_id_code_key')) {
      throw new BusinessRuleException('DUPLICATE_STAGE_CODE', 'A recruitment stage with that code already exists', 409);
    }
    throw err;
  }

  async list(ctx: RequestContext, includeInactive = false) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await this.ensureDefaultStagesInTx(tx, ctx.companyId);
      const rows = await tx.recruitmentStage.findMany({
        where: { companyId: ctx.companyId, ...(includeInactive ? {} : { isActive: true }) },
        orderBy: [{ position: 'asc' }, { code: 'asc' }],
      });
      return rows.map((r) => this.view(r));
    });
  }

  async create(ctx: RequestContext, meta: RequestMetadata, dto: CreateStageDto) {
    const kind: StageKind = dto.kind ?? 'in_progress';
    try {
      return await this.prisma.withTenant(toTenant(ctx), async (tx) => {
        await this.ensureDefaultStagesInTx(tx, ctx.companyId);
        const existingCode = await tx.recruitmentStage.findUnique({
          where: { companyId_code: { companyId: ctx.companyId, code: dto.code } },
          select: { id: true },
        });
        if (existingCode) {
          throw new BusinessRuleException('DUPLICATE_STAGE_CODE', `Stage code "${dto.code}" already exists`, 409);
        }
        await this.assertSpecialKindAvailable(tx, ctx.companyId, kind, true);

        const created = await tx.recruitmentStage.create({
          data: {
            companyId: ctx.companyId,
            code: dto.code,
            name: dto.name.trim(),
            kind,
            position: dto.position,
            isActive: true,
          },
        });
        await this.audit.recordInTx(
          tx,
          auditEntry(ctx, meta, {
            module: 'recruitment',
            action: 'stage_create',
            entityType: 'recruitment_stage',
            entityId: created.id,
            after: { code: created.code, name: created.name, kind: created.kind, position: created.position },
          }),
        );
        return this.view(created);
      });
    } catch (err) {
      return this.mapUniqueError(err);
    }
  }

  async update(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateStageDto) {
    try {
      return await this.prisma.withTenant(toTenant(ctx), async (tx) => {
        const before = await tx.recruitmentStage.findFirst({ where: { id, companyId: ctx.companyId } });
        if (!before) throw notFound('Recruitment stage');

        const nextKind = (dto.kind ?? before.kind) as StageKind;
        const nextActive = dto.isActive ?? before.isActive;
        await this.assertSpecialKindAvailable(tx, ctx.companyId, nextKind, nextActive, id);

        const res = await tx.recruitmentStage.updateMany({
          where: { id, companyId: ctx.companyId, version: dto.version },
          data: {
            name: dto.name !== undefined ? dto.name.trim() : undefined,
            kind: dto.kind,
            position: dto.position,
            isActive: dto.isActive,
            version: { increment: 1 },
          },
        });
        if (res.count === 0) throw versionMismatch();

        const after = await tx.recruitmentStage.findUniqueOrThrow({ where: { id } });
        await this.audit.recordInTx(
          tx,
          auditEntry(ctx, meta, {
            module: 'recruitment',
            action: 'stage_update',
            entityType: 'recruitment_stage',
            entityId: id,
            before: { name: before.name, kind: before.kind, position: before.position, isActive: before.isActive },
            after: { name: after.name, kind: after.kind, position: after.position, isActive: after.isActive },
          }),
        );
        return this.view(after);
      });
    } catch (err) {
      return this.mapUniqueError(err);
    }
  }

  async reorder(ctx: RequestContext, meta: RequestMetadata, dto: ReorderStagesDto) {
    const ids = dto.items.map((i) => i.id);
    if (new Set(ids).size !== ids.length) {
      throw new BusinessRuleException('DUPLICATE_STAGE_IDS', 'Each stage may appear at most once in a reorder request', 422);
    }
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const existing = await tx.recruitmentStage.findMany({
        where: { companyId: ctx.companyId, id: { in: ids } },
        select: { id: true, code: true, position: true },
      });
      if (existing.length !== ids.length) {
        throw notFound('Recruitment stage');
      }
      for (const item of dto.items) {
        await tx.recruitmentStage.update({
          where: { id: item.id },
          data: { position: item.position, version: { increment: 1 } },
        });
      }
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'recruitment',
          action: 'stage_reorder',
          entityType: 'company',
          entityId: ctx.companyId,
          after: { items: dto.items.map((i) => ({ id: i.id, position: i.position })) },
        }),
      );
      const rows = await tx.recruitmentStage.findMany({
        where: { companyId: ctx.companyId },
        orderBy: [{ position: 'asc' }, { code: 'asc' }],
      });
      return rows.map((r) => this.view(r));
    });
  }
}
