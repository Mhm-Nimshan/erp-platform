import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { CryptoService } from '../../common/crypto/crypto.service';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { buildOrderBy, pageArgs, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { notFound, versionMismatch } from '../rbac/guards';
import { AccountsService } from './accounts.service';
import { JournalsService } from './journals.service';
import {
  CalculateTaxDto, CreateBankAccountDto, CreateReconciliationDto, CreateTaxCodeDto, ImportStatementLinesDto, ListBankAccountsDto,
  ListReconciliationsDto, ListStatementLinesDto, ListTaxCodesDto, MatchStatementLineDto, UpdateBankAccountDto, UpdateTaxCodeDto,
} from './dto/tax-bank.dto';
import { calculateTaxAmount } from './finance.logic';
import { companyToday, dec, invalid, isoDate, money, parseDate, rateStr, Tx, ZERO } from './finance.shared';

const HUNDRED = new Prisma.Decimal(100);

const taxCodeView = (t: Prisma.FinTaxCodeGetPayload<object>) => ({
  id: t.id,
  code: t.code,
  name: t.name,
  rate: rateStr(t.rate),
  isInclusive: t.isInclusive,
  effectiveFrom: isoDate(t.effectiveFrom),
  effectiveTo: isoDate(t.effectiveTo),
  inputAccountId: t.inputAccountId,
  outputAccountId: t.outputAccountId,
  isActive: t.isActive,
  version: t.version,
  createdAt: t.createdAt.toISOString(),
  updatedAt: t.updatedAt.toISOString(),
});

type BankAccountRow = Prisma.FinBankAccountGetPayload<{ include: { glAccount: true } }>;

interface BankBalanceMeta {
  bookBalance: string;
  availableBalance: string;
  pendingInCheques: string;
  pendingOutCheques: string;
}

const bankAccountView = (b: BankAccountRow, clearNumber?: string, bal?: BankBalanceMeta) => ({
  id: b.id,
  glAccountId: b.glAccountId,
  glAccountCode: b.glAccount.code,
  glAccountName: b.glAccount.name,
  name: b.name,
  bankName: b.bankName,
  bankCode: b.bankCode,
  branchName: b.branchName,
  branchCode: b.branchCode,
  swiftCode: b.swiftCode,
  accountHolderName: b.accountHolderName,
  accountType: b.accountType,
  iban: b.iban,
  accountNumberLast4: b.accountNumberLast4,
  accountNumberMasked: `****${b.accountNumberLast4}`,
  ...(clearNumber !== undefined ? { accountNumber: clearNumber } : {}),
  currency: b.currency,
  openingBalance: money(b.openingBalance),
  openingBalanceDate: isoDate(b.openingBalanceDate),
  overdraftLimit: money(b.overdraftLimit),
  isDefault: b.isDefault,
  address: b.address,
  contactPhone: b.contactPhone,
  contactEmail: b.contactEmail,
  relationshipManager: b.relationshipManager,
  notes: b.notes,
  bookBalance: bal?.bookBalance ?? money(b.openingBalance),
  availableBalance: bal?.availableBalance ?? money(b.openingBalance.plus(b.overdraftLimit)),
  pendingInCheques: bal?.pendingInCheques ?? money(ZERO),
  pendingOutCheques: bal?.pendingOutCheques ?? money(ZERO),
  isActive: b.isActive,
  version: b.version,
  createdAt: b.createdAt.toISOString(),
  updatedAt: b.updatedAt.toISOString(),
});

const statementLineView = (l: Prisma.FinStatementLineGetPayload<object>) => ({
  id: l.id,
  bankAccountId: l.bankAccountId,
  lineDate: isoDate(l.lineDate),
  description: l.description,
  amount: money(l.amount),
  reference: l.reference,
  matchedJournalLineId: l.matchedJournalLineId,
  matchedAt: l.matchedAt ? l.matchedAt.toISOString() : null,
  matchedBy: l.matchedBy,
  reconciliationId: l.reconciliationId,
  createdAt: l.createdAt.toISOString(),
});

const reconciliationView = (
  r: Prisma.FinReconciliationGetPayload<object>,
  extra?: { reconciledGlBalance?: string; unmatchedGlTotal?: string; difference?: string; matchedLineCount?: number },
) => ({
  id: r.id,
  bankAccountId: r.bankAccountId,
  statementDate: isoDate(r.statementDate),
  statementBalance: money(r.statementBalance),
  bookBalance: r.bookBalance !== null ? money(r.bookBalance) : null,
  status: r.status,
  completedAt: r.completedAt ? r.completedAt.toISOString() : null,
  completedBy: r.completedBy,
  createdBy: r.createdBy,
  createdAt: r.createdAt.toISOString(),
  ...(extra ?? {}),
});

@Injectable()
export class TaxBankService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly crypto: CryptoService,
    private readonly accounts: AccountsService,
    private readonly journals: JournalsService,
  ) {}

  // =========================================================================
  // TAX CODES (effective-dated, zero hardcoded rates)
  // =========================================================================

  async listTaxCodes(ctx: RequestContext, q: ListTaxCodesDto) {
    const asOfDate = q.asOf ? parseDate(q.asOf, 'asOf') : undefined;
    const where: Prisma.FinTaxCodeWhereInput = {
      ...(q.includeInactive ? {} : { isActive: true }),
      ...(q.code ? { code: q.code.trim().toUpperCase() } : {}),
      ...(asOfDate
        ? {
            effectiveFrom: { lte: asOfDate },
            OR: [{ effectiveTo: null }, { effectiveTo: { gte: asOfDate } }],
          }
        : {}),
      ...(q.q
        ? { OR: [{ code: { contains: q.q } }, { name: { contains: q.q } }] }
        : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['code', 'name', 'effectiveFrom', 'rate'], 'code,-effectiveFrom');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [items, total] = await Promise.all([
        tx.finTaxCode.findMany({ where, orderBy, ...pageArgs(q) }),
        tx.finTaxCode.count({ where }),
      ]);
      return toPage(items.map(taxCodeView), total, q);
    });
  }

  async getTaxCode(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const row = await tx.finTaxCode.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!row) throw notFound('Tax code');
      return taxCodeView(row);
    });
  }

  async createTaxCode(ctx: RequestContext, meta: RequestMetadata, dto: CreateTaxCodeDto) {
    const rate = dec(dto.rate);
    if (rate.isNegative() || rate.gt(HUNDRED)) {
      throw new BusinessRuleException('INVALID_TAX_RATE', 'Tax rate must be between 0 and 100', 422);
    }
    const effectiveFrom = parseDate(dto.effectiveFrom, 'effectiveFrom');
    const effectiveTo = dto.effectiveTo ? parseDate(dto.effectiveTo, 'effectiveTo') : null;
    if (effectiveTo && effectiveTo < effectiveFrom) {
      throw invalid('effectiveTo', 'must be on or after effectiveFrom');
    }

    const code = dto.code.trim().toUpperCase();

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      if (dto.inputAccountId) await this.accounts.assertPostableAccountInTx(tx, ctx.companyId, dto.inputAccountId);
      if (dto.outputAccountId) await this.accounts.assertPostableAccountInTx(tx, ctx.companyId, dto.outputAccountId);

      // Overlap check for same (companyId, code)
      const existing = await tx.finTaxCode.findMany({ where: { companyId: ctx.companyId, code } });
      for (const e of existing) {
        const startsBeforeOtherEnds = !e.effectiveTo || effectiveFrom <= e.effectiveTo;
        const endsAfterOtherStarts = !effectiveTo || effectiveTo >= e.effectiveFrom;
        if (startsBeforeOtherEnds && endsAfterOtherStarts) {
          throw new BusinessRuleException(
            'TAX_CODE_OVERLAP',
            `Tax code ${code} already has an overlapping effective range starting ${isoDate(e.effectiveFrom)}`,
            409,
          );
        }
      }

      const row = await tx.finTaxCode.create({
        data: {
          companyId: ctx.companyId,
          code,
          name: dto.name.trim(),
          rate,
          isInclusive: dto.isInclusive ?? false,
          effectiveFrom,
          effectiveTo,
          inputAccountId: dto.inputAccountId ?? null,
          outputAccountId: dto.outputAccountId ?? null,
        },
      });
      const view = taxCodeView(row);
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, { module: 'finance', action: 'create_tax_code', entityType: 'fin_tax_code', entityId: row.id, after: view }),
      );
      return view;
    });
  }

  async updateTaxCode(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateTaxCodeDto) {
    const effectiveTo = dto.effectiveTo !== undefined ? (dto.effectiveTo ? parseDate(dto.effectiveTo, 'effectiveTo') : null) : undefined;
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await tx.finTaxCode.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!before) throw notFound('Tax code');

      if (effectiveTo !== undefined && effectiveTo !== null && effectiveTo < before.effectiveFrom) {
        throw invalid('effectiveTo', 'must be on or after effectiveFrom');
      }
      if (dto.inputAccountId) await this.accounts.assertPostableAccountInTx(tx, ctx.companyId, dto.inputAccountId);
      if (dto.outputAccountId) await this.accounts.assertPostableAccountInTx(tx, ctx.companyId, dto.outputAccountId);

      if (effectiveTo !== undefined) {
        const others = await tx.finTaxCode.findMany({ where: { companyId: ctx.companyId, code: before.code, id: { not: id } } });
        for (const e of others) {
          const startsBeforeOtherEnds = !e.effectiveTo || before.effectiveFrom <= e.effectiveTo;
          const endsAfterOtherStarts = !effectiveTo || effectiveTo >= e.effectiveFrom;
          if (startsBeforeOtherEnds && endsAfterOtherStarts) {
            throw new BusinessRuleException('TAX_CODE_OVERLAP', `Updated effective range overlaps with another version of ${before.code}`, 409);
          }
        }
      }

      const res = await tx.finTaxCode.updateMany({
        where: { id, version: dto.version },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(effectiveTo !== undefined ? { effectiveTo } : {}),
          ...(dto.inputAccountId !== undefined ? { inputAccountId: dto.inputAccountId } : {}),
          ...(dto.outputAccountId !== undefined ? { outputAccountId: dto.outputAccountId } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();

      const after = await tx.finTaxCode.findUniqueOrThrow({ where: { id } });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'finance',
          action: 'update_tax_code',
          entityType: 'fin_tax_code',
          entityId: id,
          before: taxCodeView(before),
          after: taxCodeView(after),
        }),
      );
      return taxCodeView(after);
    });
  }

  /** Exported in-tx helper so subledger & other modules resolve effective-dated tax codes cleanly. */
  async resolveTaxCodeInTx(tx: Tx, companyId: string, code: string, onDate: Date) {
    const norm = code.trim().toUpperCase();
    const row = await tx.finTaxCode.findFirst({
      where: {
        companyId,
        code: norm,
        isActive: true,
        effectiveFrom: { lte: onDate },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: onDate } }],
      },
      orderBy: { effectiveFrom: 'desc' },
    });
    if (!row) {
      throw new BusinessRuleException('TAX_CODE_NOT_FOUND', `No active tax code "${norm}" effective on ${isoDate(onDate)}`, 422);
    }
    return row;
  }

  async calculateTax(ctx: RequestContext, dto: CalculateTaxDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const dateStr = dto.date ?? (await companyToday(tx, ctx.companyId));
      const date = parseDate(dateStr, 'date');
      const tc = await this.resolveTaxCodeInTx(tx, ctx.companyId, dto.code, date);
      const isInclusive = dto.isInclusive ?? tc.isInclusive;
      const calc = calculateTaxAmount(dto.amount, tc.rate, isInclusive);
      return {
        taxCodeId: tc.id,
        code: tc.code,
        name: tc.name,
        effectiveDate: dateStr,
        rate: rateStr(tc.rate),
        isInclusive,
        net: money(calc.net),
        tax: money(calc.tax),
        gross: money(calc.gross),
        inputAccountId: tc.inputAccountId,
        outputAccountId: tc.outputAccountId,
      };
    });
  }

  // =========================================================================
  // BANK ACCOUNTS (encrypted account numbers + blind index)
  // =========================================================================

  private async computeBankBalancesMapInTx(
    tx: Tx,
    companyId: string,
    rows: BankAccountRow[],
  ): Promise<Map<string, BankBalanceMeta>> {
    const out = new Map<string, BankBalanceMeta>();
    if (rows.length === 0) return out;
    const glIds = rows.map((r) => r.glAccountId);
    const bankIds = rows.map((r) => r.id);

    const [glAgg, txnAgg, chqAgg] = await Promise.all([
      tx.journalLine.groupBy({
        by: ['accountId'],
        where: {
          companyId,
          accountId: { in: glIds },
          entry: { status: { in: ['posted', 'reversed'] } },
        },
        _sum: { debit: true, credit: true },
        _count: { id: true },
      }),
      tx.finBankTransaction.groupBy({
        by: ['bankAccountId', 'direction'],
        where: {
          companyId,
          bankAccountId: { in: bankIds },
          status: { in: ['posted', 'cleared'] },
          journalEntryId: null,
        },
        _sum: { netAmount: true },
      }),
      tx.finCheque.groupBy({
        by: ['bankAccountId', 'direction'],
        where: {
          companyId,
          bankAccountId: { in: bankIds },
          status: { in: ['pending', 'deposited'] },
        },
        _sum: { amount: true },
      }),
    ]);

    const glNet = new Map<string, { net: Prisma.Decimal; count: number }>();
    for (const g of glAgg) {
      const d = g._sum.debit ?? ZERO;
      const c = g._sum.credit ?? ZERO;
      glNet.set(g.accountId, { net: d.minus(c), count: g._count.id });
    }

    const unpostedNet = new Map<string, Prisma.Decimal>();
    for (const t of txnAgg) {
      const cur = unpostedNet.get(t.bankAccountId) ?? ZERO;
      const amt = t._sum.netAmount ?? ZERO;
      unpostedNet.set(t.bankAccountId, t.direction === 'inflow' ? cur.plus(amt) : cur.minus(amt));
    }

    const pendingIn = new Map<string, Prisma.Decimal>();
    const pendingOut = new Map<string, Prisma.Decimal>();
    for (const c of chqAgg) {
      if (!c.bankAccountId) continue;
      const amt = c._sum.amount ?? ZERO;
      if (c.direction === 'incoming') pendingIn.set(c.bankAccountId, (pendingIn.get(c.bankAccountId) ?? ZERO).plus(amt));
      else pendingOut.set(c.bankAccountId, (pendingOut.get(c.bankAccountId) ?? ZERO).plus(amt));
    }

    for (const r of rows) {
      const gl = glNet.get(r.glAccountId);
      const glBalance = gl ? gl.net : ZERO;
      const opsBalance = unpostedNet.get(r.id) ?? ZERO;
      const book = gl && gl.count > 0 ? glBalance.plus(opsBalance) : r.openingBalance.plus(opsBalance);
      const pIn = pendingIn.get(r.id) ?? ZERO;
      const pOut = pendingOut.get(r.id) ?? ZERO;
      const available = book.plus(r.overdraftLimit).minus(pOut);
      out.set(r.id, {
        bookBalance: money(book),
        availableBalance: money(available),
        pendingInCheques: money(pIn),
        pendingOutCheques: money(pOut),
      });
    }
    return out;
  }

  private async allocateCashGlAccountInTx(tx: Tx, companyId: string, displayName: string, bankName: string): Promise<string> {
    const existing = await tx.glAccount.findMany({
      where: { companyId, code: { startsWith: '112' } },
      select: { code: true },
    });
    const used = new Set(existing.map((e) => e.code.toUpperCase()));
    let code = '';
    for (let i = 1; i <= 999; i += 1) {
      const candidate = `1120-${String(i).padStart(2, '0')}`;
      if (!used.has(candidate)) {
        code = candidate;
        break;
      }
    }
    if (!code) code = `1120-${Date.now().toString().slice(-5)}`;
    const acctName = `${bankName} - ${displayName}`.slice(0, 200);
    const created = await tx.glAccount.create({
      data: {
        companyId,
        code,
        name: acctName,
        type: 'asset',
        isPostable: true,
        normalBalance: 'debit',
        isCash: true,
        description: `Auto-created cash/bank GL account for ${acctName}`,
      },
      select: { id: true },
    });
    return created.id;
  }

  async listBankAccounts(ctx: RequestContext, q: ListBankAccountsDto) {
    const where: Prisma.FinBankAccountWhereInput = {
      ...(q.includeInactive ? {} : { isActive: true }),
      ...(q.q
        ? {
            OR: [
              { name: { contains: q.q } },
              { bankName: { contains: q.q } },
              { branchName: { contains: q.q } },
              { bankCode: { contains: q.q } },
              { accountNumberLast4: { contains: q.q } },
            ],
          }
        : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['name', 'bankName', 'currency', 'createdAt', 'accountType'], 'name');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [items, total] = await Promise.all([
        tx.finBankAccount.findMany({ where, orderBy, include: { glAccount: true }, ...pageArgs(q) }),
        tx.finBankAccount.count({ where }),
      ]);
      const balances = await this.computeBankBalancesMapInTx(tx, ctx.companyId, items);
      return toPage(items.map((b) => bankAccountView(b, undefined, balances.get(b.id))), total, q);
    });
  }

  async getBankAccount(ctx: RequestContext, id: string, reveal = false) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const row = await tx.finBankAccount.findFirst({ where: { id, companyId: ctx.companyId }, include: { glAccount: true } });
      if (!row) throw notFound('Bank account');
      const clear = reveal ? this.crypto.decrypt(row.accountNumberEnc) : undefined;
      const balances = await this.computeBankBalancesMapInTx(tx, ctx.companyId, [row]);
      return bankAccountView(row, clear, balances.get(row.id));
    });
  }

  async createBankAccount(ctx: RequestContext, meta: RequestMetadata, dto: CreateBankAccountDto) {
    const cleaned = dto.accountNumber.replace(/[\s-]+/g, '').trim();
    if (cleaned.length < 4) throw invalid('accountNumber', 'must contain at least 4 alphanumeric characters');
    const last4 = cleaned.slice(-4);
    const hash = this.crypto.blindIndex(`${ctx.companyId}:${cleaned.toUpperCase()}`);
    const enc = this.crypto.encrypt(cleaned);
    const openingBalance = dto.openingBalance !== undefined ? dec(dto.openingBalance) : ZERO;
    const openingBalanceDate = dto.openingBalanceDate ? parseDate(dto.openingBalanceDate, 'openingBalanceDate') : null;
    const overdraftLimit = dto.overdraftLimit !== undefined ? dec(dto.overdraftLimit) : ZERO;

    if (!dto.glAccountId && !dto.autoCreateGlAccount) {
      throw invalid('glAccountId', 'Select a cash GL account or enable auto-create GL account');
    }

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const dup = await tx.finBankAccount.findFirst({ where: { companyId: ctx.companyId, accountNumberHash: hash }, select: { id: true } });
      if (dup) throw new BusinessRuleException('DUPLICATE_BANK_ACCOUNT', 'A bank account with this account number already exists', 409);

      let glAccountId = dto.glAccountId ?? null;
      if (glAccountId) {
        await this.accounts.assertPostableAccountInTx(tx, ctx.companyId, glAccountId, { requireCash: true });
        const glUsed = await tx.finBankAccount.findFirst({ where: { glAccountId }, select: { id: true } });
        if (glUsed) throw new BusinessRuleException('BANK_GL_ALREADY_LINKED', 'That GL cash account is already linked to a bank account', 409);
      } else {
        glAccountId = await this.allocateCashGlAccountInTx(tx, ctx.companyId, dto.name.trim(), dto.bankName.trim());
      }

      if (dto.isDefault) {
        await tx.finBankAccount.updateMany({ where: { companyId: ctx.companyId, isDefault: true }, data: { isDefault: false } });
      }

      const row = await tx.finBankAccount.create({
        data: {
          companyId: ctx.companyId,
          glAccountId,
          name: dto.name.trim(),
          bankName: dto.bankName.trim(),
          bankCode: dto.bankCode?.trim() || null,
          branchName: dto.branchName?.trim() || null,
          branchCode: dto.branchCode?.trim() || null,
          swiftCode: dto.swiftCode?.trim().toUpperCase() || null,
          accountHolderName: dto.accountHolderName?.trim() || null,
          accountType: dto.accountType ?? 'current',
          iban: dto.iban?.replace(/\s+/g, '').toUpperCase() || null,
          accountNumberEnc: enc,
          accountNumberHash: hash,
          accountNumberLast4: last4,
          currency: dto.currency.toUpperCase(),
          openingBalance,
          openingBalanceDate,
          overdraftLimit,
          isDefault: dto.isDefault ?? false,
          address: dto.address?.trim() || null,
          contactPhone: dto.contactPhone?.trim() || null,
          contactEmail: dto.contactEmail?.trim() || null,
          relationshipManager: dto.relationshipManager?.trim() || null,
          notes: dto.notes?.trim() || null,
        },
        include: { glAccount: true },
      });

      if (dto.openingOffsetAccountId && !openingBalance.eq(ZERO)) {
        const entryDate = openingBalanceDate ?? parseDate(await companyToday(tx, ctx.companyId), 'openingBalanceDate');
        const abs = openingBalance.abs();
        const isPos = openingBalance.gt(ZERO);
        await this.journals.postDirect(tx, {
          companyId: ctx.companyId,
          entryDate,
          description: `Opening balance — ${row.bankName} (${row.name})`,
          sourceType: 'bank_opening_balance',
          sourceId: row.id,
          actorUserId: ctx.userId,
          meta,
          lines: isPos
            ? [
                { accountId: glAccountId, debit: abs, credit: ZERO, memo: 'Bank opening balance' },
                { accountId: dto.openingOffsetAccountId, debit: ZERO, credit: abs, memo: 'Opening balance offset' },
              ]
            : [
                { accountId: dto.openingOffsetAccountId, debit: abs, credit: ZERO, memo: 'Opening balance offset' },
                { accountId: glAccountId, debit: ZERO, credit: abs, memo: 'Bank opening overdraft' },
              ],
        });
      }

      const balances = await this.computeBankBalancesMapInTx(tx, ctx.companyId, [row]);
      const view = bankAccountView(row, undefined, balances.get(row.id));
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, { module: 'finance', action: 'create_bank_account', entityType: 'fin_bank_account', entityId: row.id, after: view }),
      );
      return view;
    });
  }

  async updateBankAccount(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateBankAccountDto) {
    const openingBalanceDate =
      dto.openingBalanceDate !== undefined ? (dto.openingBalanceDate ? parseDate(dto.openingBalanceDate, 'openingBalanceDate') : null) : undefined;
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await tx.finBankAccount.findFirst({ where: { id, companyId: ctx.companyId }, include: { glAccount: true } });
      if (!before) throw notFound('Bank account');

      if (dto.isDefault === true) {
        await tx.finBankAccount.updateMany({ where: { companyId: ctx.companyId, isDefault: true, id: { not: id } }, data: { isDefault: false } });
      }

      const res = await tx.finBankAccount.updateMany({
        where: { id, version: dto.version },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.bankName !== undefined ? { bankName: dto.bankName.trim() } : {}),
          ...(dto.bankCode !== undefined ? { bankCode: dto.bankCode?.trim() || null } : {}),
          ...(dto.branchName !== undefined ? { branchName: dto.branchName?.trim() || null } : {}),
          ...(dto.branchCode !== undefined ? { branchCode: dto.branchCode?.trim() || null } : {}),
          ...(dto.swiftCode !== undefined ? { swiftCode: dto.swiftCode?.trim().toUpperCase() || null } : {}),
          ...(dto.accountHolderName !== undefined ? { accountHolderName: dto.accountHolderName?.trim() || null } : {}),
          ...(dto.accountType !== undefined ? { accountType: dto.accountType } : {}),
          ...(dto.iban !== undefined ? { iban: dto.iban?.replace(/\s+/g, '').toUpperCase() || null } : {}),
          ...(dto.openingBalance !== undefined ? { openingBalance: dec(dto.openingBalance) } : {}),
          ...(openingBalanceDate !== undefined ? { openingBalanceDate } : {}),
          ...(dto.overdraftLimit !== undefined ? { overdraftLimit: dec(dto.overdraftLimit) } : {}),
          ...(dto.isDefault !== undefined ? { isDefault: dto.isDefault } : {}),
          ...(dto.address !== undefined ? { address: dto.address?.trim() || null } : {}),
          ...(dto.contactPhone !== undefined ? { contactPhone: dto.contactPhone?.trim() || null } : {}),
          ...(dto.contactEmail !== undefined ? { contactEmail: dto.contactEmail?.trim() || null } : {}),
          ...(dto.relationshipManager !== undefined ? { relationshipManager: dto.relationshipManager?.trim() || null } : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes?.trim() || null } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();

      const after = await tx.finBankAccount.findUniqueOrThrow({ where: { id }, include: { glAccount: true } });
      const balances = await this.computeBankBalancesMapInTx(tx, ctx.companyId, [after]);
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'finance',
          action: 'update_bank_account',
          entityType: 'fin_bank_account',
          entityId: id,
          before: bankAccountView(before),
          after: bankAccountView(after, undefined, balances.get(after.id)),
        }),
      );
      return bankAccountView(after, undefined, balances.get(after.id));
    });
  }

  // =========================================================================
  // STATEMENT LINES & MATCHING
  // =========================================================================

  async listStatementLines(ctx: RequestContext, bankAccountId: string, q: ListStatementLinesDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const bank = await tx.finBankAccount.findFirst({ where: { id: bankAccountId, companyId: ctx.companyId }, select: { id: true } });
      if (!bank) throw notFound('Bank account');

      const where: Prisma.FinStatementLineWhereInput = {
        bankAccountId,
        ...(q.matched === true ? { matchedJournalLineId: { not: null } } : {}),
        ...(q.matched === false ? { matchedJournalLineId: null } : {}),
        ...(q.reconciliationId ? { reconciliationId: q.reconciliationId } : {}),
        ...(q.from || q.to
          ? {
              lineDate: {
                ...(q.from ? { gte: parseDate(q.from, 'from') } : {}),
                ...(q.to ? { lte: parseDate(q.to, 'to') } : {}),
              },
            }
          : {}),
        ...(q.q
          ? { OR: [{ description: { contains: q.q } }, { reference: { contains: q.q } }] }
          : {}),
      };
      const orderBy = buildOrderBy(q.sort, ['lineDate', 'amount', 'createdAt'], '-lineDate,-createdAt');
      const [items, total] = await Promise.all([
        tx.finStatementLine.findMany({ where, orderBy, ...pageArgs(q) }),
        tx.finStatementLine.count({ where }),
      ]);
      return toPage(items.map(statementLineView), total, q);
    });
  }

  async importStatementLines(ctx: RequestContext, meta: RequestMetadata, bankAccountId: string, dto: ImportStatementLinesDto) {
    const prepared = dto.lines.map((row, idx) => {
      const lineDate = parseDate(row.lineDate, `lines[${idx}].lineDate`);
      const amount = dec(row.amount);
      if (amount.eq(ZERO)) throw invalid(`lines[${idx}].amount`, 'must not be zero');
      const desc = row.description.trim();
      const ref = row.reference?.trim() || null;
      const hashInput = [row.lineDate, money(amount), ref ?? '', desc, row.externalId?.trim() ?? ''].join('|');
      const lineHash = createHash('sha256').update(hashInput).digest('hex');
      return { lineDate, amount, description: desc, reference: ref, lineHash };
    });

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const bank = await tx.finBankAccount.findFirst({ where: { id: bankAccountId, companyId: ctx.companyId }, select: { id: true } });
      if (!bank) throw notFound('Bank account');

      const result = await tx.finStatementLine.createMany({
        data: prepared.map((p) => ({
          companyId: ctx.companyId,
          bankAccountId,
          lineDate: p.lineDate,
          description: p.description,
          amount: p.amount,
          reference: p.reference,
          lineHash: p.lineHash,
        })),
        skipDuplicates: true,
      });

      const imported = result.count;
      const duplicates = prepared.length - imported;

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'finance',
          action: 'import_statement_lines',
          entityType: 'fin_bank_account',
          entityId: bankAccountId,
          after: { total: prepared.length, imported, duplicates },
        }),
      );
      return { bankAccountId, total: prepared.length, imported, duplicates };
    });
  }

  async matchStatementLine(ctx: RequestContext, meta: RequestMetadata, bankAccountId: string, lineId: string, dto: MatchStatementLineDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const bank = await tx.finBankAccount.findFirst({ where: { id: bankAccountId, companyId: ctx.companyId } });
      if (!bank) throw notFound('Bank account');

      const line = await tx.finStatementLine.findFirst({
        where: { id: lineId, bankAccountId, companyId: ctx.companyId },
        include: { reconciliation: true },
      });
      if (!line) throw notFound('Statement line');
      if (line.reconciliation?.status === 'completed') {
        throw new BusinessRuleException('RECONCILIATION_COMPLETED', 'Statement line belongs to a completed reconciliation', 409);
      }

      const jLine = await tx.journalLine.findFirst({
        where: { id: dto.journalLineId, companyId: ctx.companyId },
        include: { entry: true, bankMatch: true },
      });
      if (!jLine) throw new BusinessRuleException('JOURNAL_LINE_NOT_FOUND', 'Journal line not found', 422);
      if (jLine.accountId !== bank.glAccountId) {
        throw new BusinessRuleException('ACCOUNT_MISMATCH', 'Journal line does not belong to this bank account GL account', 422);
      }
      if (jLine.entry.status === 'draft') {
        throw new BusinessRuleException('JOURNAL_NOT_POSTED', 'Only posted journal lines can be matched to a bank statement', 422);
      }
      if (jLine.bankMatch && jLine.bankMatch.id !== line.id) {
        throw new BusinessRuleException('JOURNAL_LINE_ALREADY_MATCHED', 'Journal line is already matched to another statement line', 409);
      }

      // Signed GL impact on bank asset account: debit = inflow (+), credit = outflow (-)
      const glSigned = jLine.debit.minus(jLine.credit);
      if (!glSigned.eq(line.amount)) {
        throw new BusinessRuleException(
          'AMOUNT_MISMATCH',
          `Statement line amount (${money(line.amount)}) does not match journal line (${money(glSigned)})`,
          422,
        );
      }

      const after = await tx.finStatementLine.update({
        where: { id: line.id },
        data: { matchedJournalLineId: jLine.id, matchedAt: new Date(), matchedBy: ctx.userId },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'finance',
          action: 'match_statement_line',
          entityType: 'fin_statement_line',
          entityId: line.id,
          before: { matchedJournalLineId: line.matchedJournalLineId },
          after: { matchedJournalLineId: jLine.id },
        }),
      );
      return statementLineView(after);
    });
  }

  async unmatchStatementLine(ctx: RequestContext, meta: RequestMetadata, bankAccountId: string, lineId: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const line = await tx.finStatementLine.findFirst({
        where: { id: lineId, bankAccountId, companyId: ctx.companyId },
        include: { reconciliation: true },
      });
      if (!line) throw notFound('Statement line');
      if (line.reconciliation?.status === 'completed') {
        throw new BusinessRuleException('RECONCILIATION_COMPLETED', 'Statement line belongs to a completed reconciliation', 409);
      }

      const after = await tx.finStatementLine.update({
        where: { id: line.id },
        data: { matchedJournalLineId: null, matchedAt: null, matchedBy: null },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'finance',
          action: 'unmatch_statement_line',
          entityType: 'fin_statement_line',
          entityId: line.id,
          before: { matchedJournalLineId: line.matchedJournalLineId },
          after: { matchedJournalLineId: null },
        }),
      );
      return statementLineView(after);
    });
  }

  // =========================================================================
  // BANK RECONCILIATIONS
  // =========================================================================

  private async computeBankSnapshotInTx(tx: Tx, companyId: string, glAccountId: string, statementDate: Date) {
    const glLines = await tx.journalLine.findMany({
      where: {
        companyId,
        accountId: glAccountId,
        entry: { status: { in: ['posted', 'reversed'] }, entryDate: { lte: statementDate } },
      },
      include: { bankMatch: { select: { id: true, lineDate: true } } },
    });

    let bookBalance = ZERO;
    let unmatchedGlTotal = ZERO;
    for (const l of glLines) {
      const signed = l.debit.minus(l.credit);
      bookBalance = bookBalance.plus(signed);
      if (!l.bankMatch || l.bankMatch.lineDate > statementDate) {
        unmatchedGlTotal = unmatchedGlTotal.plus(signed);
      }
    }
    const reconciledGlBalance = bookBalance.minus(unmatchedGlTotal);
    return { bookBalance, unmatchedGlTotal, reconciledGlBalance };
  }

  async listReconciliations(ctx: RequestContext, bankAccountId: string, q: ListReconciliationsDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const bank = await tx.finBankAccount.findFirst({ where: { id: bankAccountId, companyId: ctx.companyId }, select: { id: true } });
      if (!bank) throw notFound('Bank account');

      const where: Prisma.FinReconciliationWhereInput = {
        bankAccountId,
        ...(q.status ? { status: q.status } : {}),
      };
      const orderBy = buildOrderBy(q.sort, ['statementDate', 'status', 'createdAt'], '-statementDate');
      const [items, total] = await Promise.all([
        tx.finReconciliation.findMany({ where, orderBy, ...pageArgs(q) }),
        tx.finReconciliation.count({ where }),
      ]);
      return toPage(items.map((r) => reconciliationView(r)), total, q);
    });
  }

  async getReconciliation(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const rec = await tx.finReconciliation.findFirst({
        where: { id, companyId: ctx.companyId },
        include: { bankAccount: true, lines: true },
      });
      if (!rec) throw notFound('Bank reconciliation');
      const snap = await this.computeBankSnapshotInTx(tx, ctx.companyId, rec.bankAccount.glAccountId, rec.statementDate);
      const diff = rec.statementBalance.minus(snap.reconciledGlBalance);
      return {
        ...reconciliationView(rec, {
          reconciledGlBalance: money(snap.reconciledGlBalance),
          unmatchedGlTotal: money(snap.unmatchedGlTotal),
          difference: money(diff),
          matchedLineCount: rec.lines.length,
        }),
        liveBookBalance: money(snap.bookBalance),
        lines: rec.lines.map(statementLineView),
      };
    });
  }

  async createReconciliation(ctx: RequestContext, meta: RequestMetadata, bankAccountId: string, dto: CreateReconciliationDto) {
    const statementDate = parseDate(dto.statementDate, 'statementDate');
    const statementBalance = dec(dto.statementBalance);

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const bank = await tx.finBankAccount.findFirst({ where: { id: bankAccountId, companyId: ctx.companyId } });
      if (!bank) throw notFound('Bank account');

      const existingDraft = await tx.finReconciliation.findFirst({
        where: { bankAccountId, status: 'draft' },
        select: { id: true },
      });
      if (existingDraft) {
        throw new BusinessRuleException('DRAFT_RECONCILIATION_EXISTS', 'Complete the existing draft reconciliation before starting a new one', 409);
      }

      const snap = await this.computeBankSnapshotInTx(tx, ctx.companyId, bank.glAccountId, statementDate);
      const rec = await tx.finReconciliation.create({
        data: {
          companyId: ctx.companyId,
          bankAccountId,
          statementDate,
          statementBalance,
          status: 'draft',
          createdBy: ctx.userId,
        },
      });

      const view = reconciliationView(rec, {
        reconciledGlBalance: money(snap.reconciledGlBalance),
        unmatchedGlTotal: money(snap.unmatchedGlTotal),
        difference: money(statementBalance.minus(snap.reconciledGlBalance)),
      });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, { module: 'finance', action: 'create_reconciliation', entityType: 'fin_reconciliation', entityId: rec.id, after: view }),
      );
      return view;
    });
  }

  async completeReconciliation(ctx: RequestContext, meta: RequestMetadata, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM fin_reconciliations WHERE id = ${id} AND company_id = ${ctx.companyId} FOR UPDATE`;
      if (locked.length === 0) throw notFound('Bank reconciliation');

      const rec = await tx.finReconciliation.findUniqueOrThrow({ where: { id }, include: { bankAccount: true } });
      if (rec.status === 'completed') {
        throw new BusinessRuleException('RECONCILIATION_COMPLETED', 'Reconciliation is already completed', 409);
      }

      const unmatchedStmtCount = await tx.finStatementLine.count({
        where: {
          companyId: ctx.companyId,
          bankAccountId: rec.bankAccountId,
          lineDate: { lte: rec.statementDate },
          reconciliationId: null,
          matchedJournalLineId: null,
        },
      });
      if (unmatchedStmtCount > 0) {
        throw new BusinessRuleException(
          'UNMATCHED_STATEMENT_LINES',
          `There are ${unmatchedStmtCount} unmatched statement line(s) on or before ${isoDate(rec.statementDate)}`,
          422,
        );
      }

      const snap = await this.computeBankSnapshotInTx(tx, ctx.companyId, rec.bankAccount.glAccountId, rec.statementDate);
      const diff = rec.statementBalance.minus(snap.reconciledGlBalance);
      if (!diff.eq(ZERO)) {
        throw new BusinessRuleException(
          'RECONCILIATION_UNBALANCED',
          `Statement balance (${money(rec.statementBalance)}) differs from reconciled GL balance (${money(snap.reconciledGlBalance)}) by ${money(diff)}`,
          422,
        );
      }

      // Attach all matched statement lines up to statementDate
      const attached = await tx.finStatementLine.updateMany({
        where: {
          companyId: ctx.companyId,
          bankAccountId: rec.bankAccountId,
          lineDate: { lte: rec.statementDate },
          reconciliationId: null,
          matchedJournalLineId: { not: null },
        },
        data: { reconciliationId: rec.id },
      });

      const completed = await tx.finReconciliation.update({
        where: { id: rec.id },
        data: {
          status: 'completed',
          bookBalance: snap.bookBalance,
          completedAt: new Date(),
          completedBy: ctx.userId,
        },
      });

      const view = reconciliationView(completed, {
        reconciledGlBalance: money(snap.reconciledGlBalance),
        unmatchedGlTotal: money(snap.unmatchedGlTotal),
        difference: money(ZERO),
        matchedLineCount: attached.count,
      });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'finance',
          action: 'complete_reconciliation',
          entityType: 'fin_reconciliation',
          entityId: rec.id,
          before: { status: 'draft' },
          after: view,
        }),
      );
      return view;
    });
  }
}
