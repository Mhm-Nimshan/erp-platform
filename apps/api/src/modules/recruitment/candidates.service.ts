import { Injectable } from '@nestjs/common';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { buildOrderBy, pageArgs, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { notFound, versionMismatch } from '../rbac/guards';
import { SettingsService } from '../settings/settings.service';
import { AnonymiseCandidateDto, CreateCandidateDto, ListCandidatesDto, UpdateCandidateDto } from './dto/recruitment.dto';
import {
  calculateRetentionDate,
  CandidateSource,
  CandidateStatus,
  formatIsoDate,
  normalizeEmail,
  normalizePhone,
  parseCalendarDate,
  todayInTimezone,
} from './recruitment.logic';

type Tx = Prisma.TransactionClient;
type CandidateRow = Prisma.CandidateGetPayload<object>;

@Injectable()
export class CandidatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
  ) {}

  private view(c: CandidateRow) {
    return {
      id: c.id,
      firstName: c.firstName,
      lastName: c.lastName,
      fullName: `${c.firstName} ${c.lastName}`,
      email: c.email,
      phone: c.phone,
      source: c.source as CandidateSource,
      sourceDetail: c.sourceDetail,
      currentEmployer: c.currentEmployer,
      notes: c.notes,
      consentGiven: c.consentGiven,
      consentAt: c.consentAt,
      retentionUntil: formatIsoDate(c.retentionUntil),
      status: c.status as CandidateStatus,
      anonymisedAt: c.anonymisedAt,
      version: c.version,
      createdBy: c.createdBy,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
    };
  }

  /** Audit snapshots never carry candidate PII (name, email, phone, notes). */
  private auditSnapshot(c: CandidateRow) {
    return {
      source: c.source,
      status: c.status,
      consentGiven: c.consentGiven,
      retentionUntil: formatIsoDate(c.retentionUntil),
      hasEmail: c.emailNorm !== null,
      hasPhone: c.phoneNorm !== null,
    };
  }

  private async companyToday(tx: Tx, companyId: string): Promise<string> {
    const company = await tx.company.findUniqueOrThrow({ where: { id: companyId }, select: { timezone: true } });
    return todayInTimezone(company.timezone);
  }

  private async assertNoDuplicates(
    tx: Tx,
    companyId: string,
    emailNorm: string | null,
    phoneNorm: string | null,
    exceptId?: string,
  ): Promise<void> {
    const except = exceptId ? { NOT: { id: exceptId } } : {};
    if (emailNorm) {
      const dup = await tx.candidate.findFirst({ where: { companyId, emailNorm, ...except }, select: { id: true } });
      if (dup) {
        throw new BusinessRuleException('DUPLICATE_CANDIDATE_EMAIL', 'A candidate with this email address already exists', 409);
      }
    }
    if (phoneNorm) {
      const dup = await tx.candidate.findFirst({ where: { companyId, phoneNorm, ...except }, select: { id: true } });
      if (dup) {
        throw new BusinessRuleException('DUPLICATE_CANDIDATE_PHONE', 'A candidate with this phone number already exists', 409);
      }
    }
  }

  private mapUniqueError(err: unknown): never {
    const msg = String((err as Error)?.message ?? err);
    if (msg.includes('candidates_email_key')) {
      throw new BusinessRuleException('DUPLICATE_CANDIDATE_EMAIL', 'A candidate with this email address already exists', 409);
    }
    if (msg.includes('candidates_phone_key')) {
      throw new BusinessRuleException('DUPLICATE_CANDIDATE_PHONE', 'A candidate with this phone number already exists', 409);
    }
    throw err;
  }

  // ------------------------------------------------------------------ queries

  async list(ctx: RequestContext, q: ListCandidatesDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const today = q.dueForAnonymisation ? parseCalendarDate(await this.companyToday(tx, ctx.companyId), 'today') : undefined;
      const where: Prisma.CandidateWhereInput = {
        companyId: ctx.companyId,
        ...(q.status ? { status: q.status } : {}),
        ...(q.source ? { source: q.source } : {}),
        ...(q.dueForAnonymisation && today ? { status: 'active', retentionUntil: { lte: today } } : {}),
        ...(q.q
          ? {
              OR: [
                { firstName: { contains: q.q, mode: 'insensitive' } },
                { lastName: { contains: q.q, mode: 'insensitive' } },
                { emailNorm: { contains: q.q.trim().toLowerCase() } },
                { phoneNorm: { contains: q.q.replace(/\D/g, '') || q.q } },
              ],
            }
          : {}),
      };
      const items = await tx.candidate.findMany({
        where,
        orderBy: buildOrderBy(q.sort, ['firstName', 'lastName', 'createdAt', 'retentionUntil', 'status', 'source'], '-createdAt'),
        ...pageArgs(q),
      });
      const total = await tx.candidate.count({ where });
      return toPage(items.map((c) => this.view(c)), total, q);
    });
  }

  async get(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const c = await tx.candidate.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!c) throw notFound('Candidate');
      return this.view(c);
    });
  }

  // ------------------------------------------------------------------ mutations

  async create(ctx: RequestContext, meta: RequestMetadata, dto: CreateCandidateDto) {
    try {
      return await this.prisma.withTenant(toTenant(ctx), async (tx) => {
        const [callingCode, retentionMonths] = await Promise.all([
          this.settings.getInTx<string>(tx, ctx.companyId, 'recruitment.defaultCountryCallingCode'),
          this.settings.getInTx<number>(tx, ctx.companyId, 'recruitment.candidateRetentionMonths'),
        ]);
        const email = dto.email?.trim() || null;
        const emailNorm = normalizeEmail(email);
        const phone = dto.phone?.trim() || null;
        const phoneNorm = normalizePhone(phone, callingCode);

        await this.assertNoDuplicates(tx, ctx.companyId, emailNorm, phoneNorm);

        const consentGiven = dto.consentGiven ?? false;
        let consentAt: Date | null = null;
        let retentionUntil: Date | null = null;
        if (consentGiven) {
          consentAt = new Date();
          const today = await this.companyToday(tx, ctx.companyId);
          retentionUntil = parseCalendarDate(calculateRetentionDate(today, retentionMonths), 'retentionUntil');
        }

        const created = await tx.candidate.create({
          data: {
            companyId: ctx.companyId,
            firstName: dto.firstName.trim(),
            lastName: dto.lastName.trim(),
            email,
            emailNorm,
            phone,
            phoneNorm,
            source: dto.source,
            sourceDetail: dto.sourceDetail?.trim() || null,
            currentEmployer: dto.currentEmployer?.trim() || null,
            notes: dto.notes?.trim() || null,
            consentGiven,
            consentAt,
            retentionUntil,
            status: 'active',
            createdBy: ctx.userId,
          },
        });

        await this.audit.recordInTx(
          tx,
          auditEntry(ctx, meta, {
            module: 'recruitment',
            action: 'candidate_create',
            entityType: 'candidate',
            entityId: created.id,
            after: this.auditSnapshot(created),
          }),
        );
        return this.view(created);
      });
    } catch (err) {
      return this.mapUniqueError(err);
    }
  }

  async update(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateCandidateDto) {
    try {
      return await this.prisma.withTenant(toTenant(ctx), async (tx) => {
        const before = await tx.candidate.findFirst({ where: { id, companyId: ctx.companyId } });
        if (!before) throw notFound('Candidate');
        if (before.status === 'anonymised') {
          throw new BusinessRuleException('CANDIDATE_ANONYMISED', 'An anonymised candidate can no longer be edited', 409);
        }

        const [callingCode, retentionMonths] = await Promise.all([
          this.settings.getInTx<string>(tx, ctx.companyId, 'recruitment.defaultCountryCallingCode'),
          this.settings.getInTx<number>(tx, ctx.companyId, 'recruitment.candidateRetentionMonths'),
        ]);

        const email = dto.email === undefined ? before.email : dto.email?.trim() || null;
        const emailNorm = dto.email === undefined ? before.emailNorm : normalizeEmail(email);
        const phone = dto.phone === undefined ? before.phone : dto.phone?.trim() || null;
        const phoneNorm = dto.phone === undefined ? before.phoneNorm : normalizePhone(phone, callingCode);

        await this.assertNoDuplicates(tx, ctx.companyId, emailNorm, phoneNorm, id);

        let consentGiven = before.consentGiven;
        let consentAt = before.consentAt;
        let retentionUntil = before.retentionUntil;
        if (dto.consentGiven !== undefined && dto.consentGiven !== before.consentGiven) {
          consentGiven = dto.consentGiven;
          if (consentGiven) {
            consentAt = new Date();
            const today = await this.companyToday(tx, ctx.companyId);
            retentionUntil = parseCalendarDate(calculateRetentionDate(today, retentionMonths), 'retentionUntil');
          } else {
            consentAt = null;
            retentionUntil = null;
          }
        }

        const res = await tx.candidate.updateMany({
          where: { id, companyId: ctx.companyId, version: dto.version },
          data: {
            firstName: dto.firstName !== undefined ? dto.firstName.trim() : undefined,
            lastName: dto.lastName !== undefined ? dto.lastName.trim() : undefined,
            email,
            emailNorm,
            phone,
            phoneNorm,
            source: dto.source,
            sourceDetail: dto.sourceDetail === undefined ? undefined : dto.sourceDetail?.trim() || null,
            currentEmployer: dto.currentEmployer === undefined ? undefined : dto.currentEmployer?.trim() || null,
            notes: dto.notes === undefined ? undefined : dto.notes?.trim() || null,
            consentGiven,
            consentAt,
            retentionUntil,
            version: { increment: 1 },
          },
        });
        if (res.count === 0) throw versionMismatch();

        const after = await tx.candidate.findUniqueOrThrow({ where: { id } });
        await this.audit.recordInTx(
          tx,
          auditEntry(ctx, meta, {
            module: 'recruitment',
            action: 'candidate_update',
            entityType: 'candidate',
            entityId: id,
            before: this.auditSnapshot(before),
            after: this.auditSnapshot(after),
          }),
        );
        return this.view(after);
      });
    } catch (err) {
      return this.mapUniqueError(err);
    }
  }

  /**
   * PDPA anonymisation: wipes all personal contact and free-text fields from the candidate,
   * clears application/offer notes and interview feedback comments (allowed by the
   * `interview_feedback_final_guard` trigger even for submitted feedback), and preserves
   * source/stage statistics.
   */
  async anonymise(ctx: RequestContext, meta: RequestMetadata, id: string, dto: AnonymiseCandidateDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await tx.candidate.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!before) throw notFound('Candidate');
      if (before.status === 'anonymised') {
        throw new BusinessRuleException('ALREADY_ANONYMISED', 'This candidate has already been anonymised', 409);
      }

      const now = new Date();
      const res = await tx.candidate.updateMany({
        where: { id, companyId: ctx.companyId, version: dto.version, status: 'active' },
        data: {
          firstName: 'Anonymised',
          lastName: 'Candidate',
          email: null,
          emailNorm: null,
          phone: null,
          phoneNorm: null,
          sourceDetail: null,
          currentEmployer: null,
          notes: null,
          consentGiven: false,
          consentAt: null,
          retentionUntil: null,
          status: 'anonymised',
          anonymisedAt: now,
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();

      await tx.recruitmentApplication.updateMany({
        where: { companyId: ctx.companyId, candidateId: id, notes: { not: null } },
        data: { notes: null },
      });
      await tx.jobOffer.updateMany({
        where: { companyId: ctx.companyId, application: { candidateId: id }, notes: { not: null } },
        data: { notes: null },
      });
      // Submitted feedback is immutable except setting comments = NULL (explicitly permitted by DB trigger).
      const clearedFeedback = await tx.interviewFeedback.updateMany({
        where: { companyId: ctx.companyId, interview: { application: { candidateId: id } }, comments: { not: null } },
        data: { comments: null },
      });

      const after = await tx.candidate.findUniqueOrThrow({ where: { id } });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'recruitment',
          action: 'candidate_anonymise',
          entityType: 'candidate',
          entityId: id,
          before: this.auditSnapshot(before),
          after: { ...this.auditSnapshot(after), feedbackCommentsCleared: clearedFeedback.count },
        }),
      );
      return this.view(after);
    });
  }
}
