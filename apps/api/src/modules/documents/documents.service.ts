import { ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomUUID } from 'node:crypto';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { RequestMetadata } from '../../common/auth/request-meta';
import { pageArgs, PageQueryDto, toPage } from '../../common/http/pagination';
import type { Env } from '../../config/env';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { notFound } from '../rbac/guards';
import { DocumentPolicyRegistry } from './document-policy.registry';
import { validateUpload } from './file-validation';
import { ObjectStorage } from './object-storage';

type Doc = Prisma.DocumentGetPayload<object>;

const view = (d: Doc) => ({
  id: d.id, ownerType: d.ownerType, ownerId: d.ownerId, filename: d.filename, mime: d.mime, size: d.size,
  sha256: d.sha256, uploadedBy: d.uploadedBy, createdAt: d.createdAt,
});

@Injectable()
export class DocumentsService {
  private readonly logger = new Logger(DocumentsService.name);
  readonly maxBytes: number;

  constructor(
    config: ConfigService<Env, true>,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: ObjectStorage,
    private readonly policies: DocumentPolicyRegistry,
  ) {
    this.maxBytes = config.get('MAX_UPLOAD_MB', { infer: true }) * 1024 * 1024;
  }

  private policy(ownerType: string) {
    const p = this.policies.get(ownerType);
    if (!p) throw new BusinessRuleException('UNKNOWN_OWNER_TYPE', `Unknown document owner type "${ownerType}"`, 422);
    return p;
  }

  private async assertOwner(ctx: RequestContext, ownerType: string, ownerId: string): Promise<void> {
    const exists = this.policies.ownerExists(ownerType);
    if (!exists) return;
    const ok = await this.prisma.withTenant(toTenant(ctx), (tx) => exists(tx, ctx.companyId, ownerId));
    if (!ok) throw notFound('Document owner');
  }

  private require(ctx: RequestContext, permission: string): void {
    if (!ctx.permissions.has(permission)) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Access denied' });
  }

  async upload(ctx: RequestContext, meta: RequestMetadata, ownerType: string, ownerId: string, file: { originalname: string; buffer: Buffer } | undefined) {
    const policy = this.policy(ownerType);
    this.require(ctx, policy.upload);
    await this.assertOwner(ctx, ownerType, ownerId);
    if (!file) throw new BusinessRuleException('FILE_REQUIRED', 'A file is required (multipart field "file")', 400);
    if (file.buffer.length > this.maxBytes) throw new BusinessRuleException('FILE_TOO_LARGE', 'File is too large', 413);

    const checked = validateUpload(file.originalname, file.buffer);
    if ('error' in checked) throw new BusinessRuleException('FILE_REJECTED', checked.error, 422);

    const year = new Date().getUTCFullYear();
    const storageKey = `${ctx.companyId}/${year}/${randomUUID()}`;
    const sha256 = createHash('sha256').update(file.buffer).digest('hex');

    // Bytes first, then the database row: an orphaned object is harmless and cleaned up; a row without bytes is not.
    await this.storage.put(storageKey, file.buffer, checked.mime);
    try {
      return await this.prisma.withTenant(toTenant(ctx), async (tx) => {
        const d = await tx.document.create({
          data: {
            companyId: ctx.companyId, ownerType, ownerId, filename: checked.filename, mime: checked.mime,
            size: file.buffer.length, sha256, storageKey, uploadedBy: ctx.userId,
          },
        });
        await this.audit.recordInTx(tx, {
          companyId: ctx.companyId, userId: ctx.userId, module: 'documents', action: 'upload', entityType: 'document', entityId: d.id,
          after: { ownerType, ownerId, filename: d.filename, size: d.size, sha256 }, ip: meta.ip, correlationId: meta.correlationId,
        });
        return view(d);
      });
    } catch (e) {
      await this.storage.delete(storageKey).catch((err) => this.logger.warn(`Could not remove orphaned object: ${(err as Error).message}`));
      throw e;
    }
  }

  async list(ctx: RequestContext, q: PageQueryDto & { ownerType: string; ownerId: string }) {
    this.require(ctx, this.policy(q.ownerType).view);
    await this.assertOwner(ctx, q.ownerType, q.ownerId);
    const where: Prisma.DocumentWhereInput = { companyId: ctx.companyId, ownerType: q.ownerType, ownerId: q.ownerId, deletedAt: null };
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const items = await tx.document.findMany({ where, orderBy: { createdAt: 'desc' }, ...pageArgs(q) });
      const total = await tx.document.count({ where });
      return toPage(items.map(view), total, q);
    });
  }

  /** Loads a live document the caller may see. Wrong company, deleted, or no permission -> indistinguishable 404/403. */
  private async load(ctx: RequestContext, tx: Prisma.TransactionClient, id: string, action: 'view' | 'delete'): Promise<Doc> {
    const d = await tx.document.findFirst({ where: { id, companyId: ctx.companyId, deletedAt: null } });
    if (!d) throw notFound('Document');
    const policy = this.policies.get(d.ownerType);
    if (!policy) throw notFound('Document');
    this.require(ctx, policy[action]);
    return d;
  }

  async get(ctx: RequestContext, id: string) {
    return view(await this.prisma.withTenant(toTenant(ctx), (tx) => this.load(ctx, tx, id, 'view')));
  }

  async download(ctx: RequestContext, meta: RequestMetadata, id: string) {
    const doc = await this.prisma.withTenant(toTenant(ctx), (tx) => this.load(ctx, tx, id, 'view'));
    const data = await this.storage.get(doc.storageKey);
    await this.audit.record({
      companyId: ctx.companyId, userId: ctx.userId, module: 'documents', action: 'download', entityType: 'document', entityId: id,
      after: { ownerType: doc.ownerType, ownerId: doc.ownerId }, ip: meta.ip, correlationId: meta.correlationId,
    });
    return { doc, data };
  }

  /** Soft delete: the record disappears from every listing and download; the object is kept for retention. */
  async remove(ctx: RequestContext, meta: RequestMetadata, id: string): Promise<void> {
    await this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const d = await this.load(ctx, tx, id, 'delete');
      await tx.document.update({ where: { id }, data: { deletedAt: new Date() } });
      await this.audit.recordInTx(tx, {
        companyId: ctx.companyId, userId: ctx.userId, module: 'documents', action: 'delete', entityType: 'document', entityId: id,
        before: view(d), ip: meta.ip, correlationId: meta.correlationId,
      });
    });
  }
}
