import { Injectable } from '@nestjs/common';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { buildOrderBy, pageArgs, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { notFound, versionMismatch } from '../rbac/guards';
import { CreateFiscalYearDto, ListFiscalPeriodsDto, ListFiscalYearsDto, TransitionFiscalPeriodDto } from './dto/fiscal.dto';
import { generateMonthlyPeriods } from './finance.logic';
import { invalid, isoDate, parseDate, Tx } from './finance.shared';

const periodView = (p: Prisma.FiscalPeriodGetPayload<object>) => ({
  id: p.id,
  fiscalYearId: p.fiscalYearId,
  number: p.number,
  name: p.name,
  startDate: isoDate(p.startDate),
  endDate: isoDate(p.endDate),
  status: p.status,
  closedAt: p.closedAt ? p.closedAt.toISOString() : null,
  closedBy: p.closedBy,
  version: p.version,
});

type YearWithPeriods = Prisma.FiscalYearGetPayload<{ include: { periods: true } }>;

const yearView = (y: YearWithPeriods) => ({
  id: y.id,
  name: y.name,
  startDate: isoDate(y.startDate),
  endDate: isoDate(y.endDate),
  createdBy: y.createdBy,
  createdAt: y.createdAt.toISOString(),
  periods: [...y.periods].sort((a, b) => a.number - b.number).map(periodView),
});

@Injectable()
export class FiscalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async listFiscalYears(ctx: RequestContext, q: ListFiscalYearsDto) {
    const where: Prisma.FiscalYearWhereInput = q.q ? { name: { contains: q.q, mode: 'insensitive' } } : {};
    const orderBy = buildOrderBy(q.sort, ['name', 'startDate', 'createdAt'], '-startDate');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [items, total] = await Promise.all([
        tx.fiscalYear.findMany({ where, orderBy, include: { periods: true }, ...pageArgs(q) }),
        tx.fiscalYear.count({ where }),
      ]);
      return toPage(items.map(yearView), total, q);
    });
  }

  async getFiscalYear(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const row = await tx.fiscalYear.findFirst({ where: { id, companyId: ctx.companyId }, include: { periods: true } });
      if (!row) throw notFound('Fiscal year');
      return yearView(row);
    });
  }

  async createFiscalYear(ctx: RequestContext, meta: RequestMetadata, dto: CreateFiscalYearDto) {
    const startDate = parseDate(dto.startDate, 'startDate');
    const endDate = parseDate(dto.endDate, 'endDate');
    if (endDate <= startDate) throw invalid('endDate', 'must be after startDate');

    const periodSpecs = dto.periods
      ? dto.periods.map((p, idx) => {
          const ps = parseDate(p.startDate, `periods[${idx}].startDate`);
          const pe = parseDate(p.endDate, `periods[${idx}].endDate`);
          if (pe < ps) throw invalid(`periods[${idx}].endDate`, 'must be on or after startDate');
          if (ps < startDate || pe > endDate) {
            throw new BusinessRuleException('PERIOD_OUTSIDE_YEAR', 'Every period must fall within the fiscal year dates', 422);
          }
          return { number: p.number, name: p.name.trim(), startDate: ps, endDate: pe };
        })
      : generateMonthlyPeriods(startDate, endDate);

    // Check internal period overlap & duplicate numbers before hitting DB
    const seenNums = new Set<number>();
    const sorted = [...periodSpecs].sort((a, b) => a.startDate.getTime() - b.startDate.getTime());
    for (let i = 0; i < sorted.length; i++) {
      const cur = sorted[i]!;
      if (seenNums.has(cur.number)) {
        throw new BusinessRuleException('DUPLICATE_PERIOD_NUMBER', `Duplicate period number ${cur.number}`, 422);
      }
      seenNums.add(cur.number);
      if (i > 0) {
        const prev = sorted[i - 1]!;
        if (cur.startDate <= prev.endDate) {
          throw new BusinessRuleException('FISCAL_PERIOD_OVERLAP', 'Fiscal periods cannot overlap', 409);
        }
      }
    }

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const name = dto.name.trim();
      const dupName = await tx.fiscalYear.findFirst({ where: { companyId: ctx.companyId, name }, select: { id: true } });
      if (dupName) throw new BusinessRuleException('DUPLICATE_FISCAL_YEAR', `Fiscal year "${name}" already exists`, 409);

      const overlap = await tx.fiscalYear.findFirst({
        where: { companyId: ctx.companyId, startDate: { lte: endDate }, endDate: { gte: startDate } },
        select: { id: true, name: true },
      });
      if (overlap) {
        throw new BusinessRuleException('FISCAL_YEAR_OVERLAP', `Dates overlap with existing fiscal year "${overlap.name}"`, 409);
      }

      const fy = await tx.fiscalYear.create({
        data: {
          companyId: ctx.companyId,
          name,
          startDate,
          endDate,
          createdBy: ctx.userId,
          periods: {
            create: periodSpecs.map((p) => ({
              companyId: ctx.companyId,
              number: p.number,
              name: p.name,
              startDate: p.startDate,
              endDate: p.endDate,
              status: 'open',
            })),
          },
        },
        include: { periods: true },
      });

      const view = yearView(fy);
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, { module: 'finance', action: 'create_fiscal_year', entityType: 'fiscal_year', entityId: fy.id, after: view }),
      );
      return view;
    });
  }

  async listPeriods(ctx: RequestContext, q: ListFiscalPeriodsDto) {
    const where: Prisma.FiscalPeriodWhereInput = {
      ...(q.fiscalYearId ? { fiscalYearId: q.fiscalYearId } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.q ? { name: { contains: q.q, mode: 'insensitive' } } : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['number', 'startDate', 'status', 'name'], 'startDate');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [items, total] = await Promise.all([
        tx.fiscalPeriod.findMany({ where, orderBy, ...pageArgs(q) }),
        tx.fiscalPeriod.count({ where }),
      ]);
      return toPage(items.map(periodView), total, q);
    });
  }

  async closePeriod(ctx: RequestContext, meta: RequestMetadata, id: string, dto: TransitionFiscalPeriodDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      // Lock FOR UPDATE to serialize with in-flight journal postings (which take FOR SHARE in journal_entries_guard).
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM fiscal_periods WHERE id = ${id}::uuid AND company_id = ${ctx.companyId}::uuid FOR UPDATE`;
      if (locked.length === 0) throw notFound('Fiscal period');

      const before = await tx.fiscalPeriod.findUniqueOrThrow({ where: { id } });
      if (before.version !== dto.version) throw versionMismatch();
      if (before.status === 'closed') {
        throw new BusinessRuleException('PERIOD_ALREADY_CLOSED', `Fiscal period ${before.name} is already closed`, 409);
      }

      const after = await tx.fiscalPeriod.update({
        where: { id },
        data: { status: 'closed', closedAt: new Date(), closedBy: ctx.userId, version: { increment: 1 } },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'finance',
          action: 'close_period',
          entityType: 'fiscal_period',
          entityId: id,
          before: periodView(before),
          after: periodView(after),
        }),
      );
      return periodView(after);
    });
  }

  async reopenPeriod(ctx: RequestContext, meta: RequestMetadata, id: string, dto: TransitionFiscalPeriodDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM fiscal_periods WHERE id = ${id}::uuid AND company_id = ${ctx.companyId}::uuid FOR UPDATE`;
      if (locked.length === 0) throw notFound('Fiscal period');

      const before = await tx.fiscalPeriod.findUniqueOrThrow({ where: { id } });
      if (before.version !== dto.version) throw versionMismatch();
      if (before.status === 'open') {
        throw new BusinessRuleException('PERIOD_ALREADY_OPEN', `Fiscal period ${before.name} is already open`, 409);
      }

      const after = await tx.fiscalPeriod.update({
        where: { id },
        data: { status: 'open', closedAt: null, closedBy: null, version: { increment: 1 } },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'finance',
          action: 'reopen_period',
          entityType: 'fiscal_period',
          entityId: id,
          before: periodView(before),
          after: periodView(after),
        }),
      );
      return periodView(after);
    });
  }

  // ---------------------------------------------------------------- exported in-tx helper

  async findPeriodForDateInTx(tx: Tx, companyId: string, date: Date, opts: { requireOpen?: boolean } = {}) {
    const period = await tx.fiscalPeriod.findFirst({
      where: { companyId, startDate: { lte: date }, endDate: { gte: date } },
    });
    if (!period) {
      throw new BusinessRuleException('PERIOD_NOT_FOUND', `No fiscal period covers ${isoDate(date)}`, 422);
    }
    if (opts.requireOpen && period.status !== 'open') {
      throw new BusinessRuleException('PERIOD_CLOSED', `Fiscal period "${period.name}" is closed`, 422);
    }
    return period;
  }
}
