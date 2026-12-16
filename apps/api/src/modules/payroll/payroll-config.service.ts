import { BadRequestException, Injectable } from '@nestjs/common';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { buildOrderBy, pageArgs, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { notFound, versionMismatch } from '../rbac/guards';
import {
  CreateEmployeeSalaryDto,
  CreateSalaryComponentDto,
  CreateSalaryStructureDto,
  CreateStatutoryRuleDto,
  ListEmployeeSalariesDto,
  ListSalaryComponentsDto,
  ListSalaryStructuresDto,
  ListStatutoryRulesDto,
  SalaryOverrideDto,
  StructureLineDto,
  TaxBracketDto,
  UpdateEmployeeSalaryDto,
  UpdateSalaryComponentDto,
  UpdateSalaryStructureDto,
  UpdateStatutoryRuleDto,
} from './dto/payroll.dto';
import {
  addDaysIso,
  dec,
  HUNDRED,
  money,
  parseIsoDate,
  parseSalaryProfile,
  rangesOverlap,
  rateStr,
  SalaryProfile,
  serializeOverridesWithProfile,
  TaxBracket,
  toIsoDate,
  validateTaxBrackets,
  ZERO,
} from './payroll.logic';

type Tx = Prisma.TransactionClient;

const structureInclude = {
  lines: {
    include: {
      component: {
        select: { id: true, code: true, name: true, kind: true, calcType: true, isTaxable: true, isStatutoryBase: true, isActive: true },
      },
    },
  },
} satisfies Prisma.SalaryStructureInclude;

type StructureRow = Prisma.SalaryStructureGetPayload<{ include: typeof structureInclude }>;

const employeeSalaryInclude = {
  structure: { select: { id: true, code: true, name: true } },
} satisfies Prisma.EmployeeSalaryInclude;

type EmployeeSalaryRow = Prisma.EmployeeSalaryGetPayload<{ include: typeof employeeSalaryInclude }>;

export interface StoredOverride {
  componentId: string;
  amount: string;
}

export interface StoredTaxBracket {
  min: string;
  max: string | null;
  ratePercent: string;
}

const invalidField = (field: string, message: string) =>
  new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Validation failed', details: [{ field, message }] });

const componentView = (c: Prisma.SalaryComponentGetPayload<object>) => ({
  id: c.id,
  code: c.code,
  name: c.name,
  kind: c.kind,
  calcType: c.calcType,
  defaultValue: money(c.defaultValue),
  isTaxable: c.isTaxable,
  isStatutoryBase: c.isStatutoryBase,
  isActive: c.isActive,
  version: c.version,
  createdAt: c.createdAt.toISOString(),
  updatedAt: c.updatedAt.toISOString(),
});

const structureView = (s: StructureRow) => ({
  id: s.id,
  code: s.code,
  name: s.name,
  description: s.description,
  isActive: s.isActive,
  version: s.version,
  lines: [...s.lines]
    .sort((a, b) => a.component.code.localeCompare(b.component.code))
    .map((l) => ({
      id: l.id,
      componentId: l.componentId,
      component: {
        id: l.component.id,
        code: l.component.code,
        name: l.component.name,
        kind: l.component.kind,
        calcType: l.component.calcType,
        isTaxable: l.component.isTaxable,
        isStatutoryBase: l.component.isStatutoryBase,
      },
      amount: money(l.amount),
    })),
  createdAt: s.createdAt.toISOString(),
  updatedAt: s.updatedAt.toISOString(),
});

const parseStoredOverrides = (raw: Prisma.JsonValue): StoredOverride[] => {
  if (!Array.isArray(raw)) return [];
  const out: StoredOverride[] = [];
  for (const item of raw) {
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      const rec = item as Record<string, unknown>;
      if (typeof rec.componentId === 'string' && typeof rec.amount === 'string') {
        out.push({ componentId: rec.componentId, amount: rec.amount });
      }
    }
  }
  return out;
};

const parseStoredBrackets = (raw: Prisma.JsonValue): StoredTaxBracket[] => {
  if (!Array.isArray(raw)) return [];
  const out: StoredTaxBracket[] = [];
  for (const item of raw) {
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      const rec = item as Record<string, unknown>;
      if (typeof rec.min === 'string' && typeof rec.ratePercent === 'string') {
        out.push({
          min: rec.min,
          max: typeof rec.max === 'string' ? rec.max : null,
          ratePercent: rec.ratePercent,
        });
      }
    }
  }
  return out;
};

const employeeSalaryView = (
  s: EmployeeSalaryRow,
  emp?: { id: string; employeeNo: string; firstName: string; lastName: string; branchId: string },
) => {
  const profile = parseSalaryProfile(s.overrides);
  return {
    id: s.id,
    employeeId: s.employeeId,
    ...(emp
      ? {
          employee: {
            id: emp.id,
            employeeNo: emp.employeeNo,
            fullName: `${emp.firstName} ${emp.lastName}`,
            branchId: emp.branchId,
          },
        }
      : {}),
    structureId: s.structureId,
    structure: s.structure,
    basicSalary: money(s.basicSalary),
    currency: s.currency,
    effectiveFrom: toIsoDate(s.effectiveFrom),
    effectiveTo: s.effectiveTo ? toIsoDate(s.effectiveTo) : null,
    overrides: parseStoredOverrides(s.overrides),
    payType: profile.payType,
    leaveSalaryRate: profile.leaveSalaryRate,
    epfNo: profile.epfNo,
    epfEnabled: profile.epfEnabled,
    epfDailyRate: profile.epfDailyRate,
    epfAllowance: profile.epfAllowance,
    reason: s.reason,
    version: s.version,
    createdBy: s.createdBy,
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
  };
};

const statutoryRuleView = (r: Prisma.StatutoryRuleGetPayload<object>) => ({
  id: r.id,
  code: r.code,
  name: r.name,
  ruleType: r.ruleType,
  ratePercent: r.ratePercent !== null ? rateStr(r.ratePercent) : null,
  brackets: parseStoredBrackets(r.brackets),
  baseType: r.baseType,
  effectiveFrom: toIsoDate(r.effectiveFrom),
  effectiveTo: r.effectiveTo ? toIsoDate(r.effectiveTo) : null,
  isDemoSeed: r.isDemoSeed,
  isActive: r.isActive,
  version: r.version,
  createdAt: r.createdAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
});

@Injectable()
export class PayrollConfigService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ---------------------------------------------------------------- helpers

  private parseDateOrThrow(s: string, field: string): Date {
    const dt = parseIsoDate(s);
    if (!dt) throw invalidField(field, 'must be a valid calendar date (YYYY-MM-DD)');
    return dt;
  }

  private employeeScope(ctx: RequestContext): Prisma.EmployeeWhereInput {
    return {
      companyId: ctx.companyId,
      ...(ctx.branchIds ? { branchId: { in: [...ctx.branchIds] } } : {}),
    };
  }

  private async assertComponentsActive(tx: Tx, companyId: string, componentIds: readonly string[]): Promise<void> {
    if (componentIds.length === 0) return;
    const unique = new Set(componentIds);
    if (unique.size !== componentIds.length) {
      throw new BusinessRuleException('DUPLICATE_COMPONENT', 'Each salary component may appear only once', 422);
    }
    const found = await tx.salaryComponent.findMany({
      where: { companyId, id: { in: [...unique] } },
      select: { id: true, isActive: true },
    });
    if (found.length !== unique.size) {
      throw new BusinessRuleException('COMPONENT_NOT_FOUND', 'One or more salary components were not found', 422);
    }
    if (found.some((c) => !c.isActive)) {
      throw new BusinessRuleException('COMPONENT_INACTIVE', 'Cannot reference an inactive salary component', 422);
    }
  }

  private normalizeOverrides(overrides: readonly SalaryOverrideDto[]): StoredOverride[] {
    return overrides.map((o) => ({
      componentId: o.componentId,
      amount: money(o.amount),
    }));
  }

  private normalizeAndValidateBrackets(dtos: readonly TaxBracketDto[]): StoredTaxBracket[] {
    const parsed: TaxBracket[] = dtos.map((b) => ({
      min: dec(b.min),
      max: b.max !== undefined && b.max !== null ? dec(b.max) : null,
      ratePercent: dec(b.ratePercent),
    }));
    const err = validateTaxBrackets(parsed);
    if (err) {
      throw new BusinessRuleException('INVALID_TAX_BRACKETS', err, 422);
    }
    return parsed.map((b) => ({
      min: money(b.min),
      max: b.max !== null ? money(b.max) : null,
      ratePercent: rateStr(b.ratePercent),
    }));
  }

  private validateRuleParameters(
    ruleType: string,
    ratePercent: string | null | undefined,
    brackets: readonly TaxBracketDto[] | undefined,
  ): { rate: Prisma.Decimal | null; storedBrackets: StoredTaxBracket[] } {
    if (ruleType === 'progressive_tax') {
      if (!brackets || brackets.length === 0) {
        throw new BusinessRuleException(
          'INVALID_TAX_BRACKETS',
          'Progressive tax rules require at least one bracket',
          422,
        );
      }
      return { rate: null, storedBrackets: this.normalizeAndValidateBrackets(brackets) };
    }
    if (ratePercent === undefined || ratePercent === null || ratePercent === '') {
      throw new BusinessRuleException(
        'INVALID_STATUTORY_RULE',
        `Rule type "${ruleType}" requires ratePercent`,
        422,
      );
    }
    const r = dec(ratePercent);
    if (r.lt(ZERO) || r.gt(HUNDRED)) {
      throw new BusinessRuleException('INVALID_STATUTORY_RULE', 'ratePercent must be between 0 and 100', 422);
    }
    return { rate: r, storedBrackets: [] };
  }

  // ---------------------------------------------------------------- salary components

  async listComponents(ctx: RequestContext, q: ListSalaryComponentsDto) {
    const where: Prisma.SalaryComponentWhereInput = {
      companyId: ctx.companyId,
      ...(q.kind ? { kind: q.kind } : {}),
      ...(q.includeInactive ? {} : { isActive: true }),
      ...(q.q
        ? {
            OR: [
              { code: { contains: q.q } },
              { name: { contains: q.q } },
            ],
          }
        : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['code', 'name', 'kind', 'createdAt'], 'code');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [items, total] = await Promise.all([
        tx.salaryComponent.findMany({ where, orderBy, ...pageArgs(q) }),
        tx.salaryComponent.count({ where }),
      ]);
      return toPage(items.map(componentView), total, q);
    });
  }

  async getComponent(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const row = await tx.salaryComponent.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!row) throw notFound('Salary component');
      return componentView(row);
    });
  }

  async createComponent(ctx: RequestContext, meta: RequestMetadata, dto: CreateSalaryComponentDto) {
    const code = dto.code.trim().toUpperCase();
    const defaultValue = dec(dto.defaultValue ?? '0');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const dup = await tx.salaryComponent.findFirst({ where: { companyId: ctx.companyId, code }, select: { id: true } });
      if (dup) throw new BusinessRuleException('DUPLICATE_CODE', `Salary component code "${code}" already exists`, 409);

      const created = await tx.salaryComponent.create({
        data: {
          companyId: ctx.companyId,
          code,
          name: dto.name.trim(),
          kind: dto.kind,
          calcType: dto.calcType ?? 'fixed',
          defaultValue,
          isTaxable: dto.isTaxable ?? dto.kind === 'earning',
          isStatutoryBase: dto.isStatutoryBase ?? false,
        },
      });
      const view = componentView(created);
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'payroll',
          action: 'create_component',
          entityType: 'salary_component',
          entityId: created.id,
          after: view,
        }),
      );
      return view;
    });
  }

  async updateComponent(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateSalaryComponentDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const existing = await tx.salaryComponent.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!existing) throw notFound('Salary component');
      if (existing.version !== dto.version) throw versionMismatch();

      const updated = await tx.salaryComponent.updateMany({
        where: { id, companyId: ctx.companyId, version: dto.version },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.kind !== undefined ? { kind: dto.kind } : {}),
          ...(dto.calcType !== undefined ? { calcType: dto.calcType } : {}),
          ...(dto.defaultValue !== undefined ? { defaultValue: dec(dto.defaultValue) } : {}),
          ...(dto.isTaxable !== undefined ? { isTaxable: dto.isTaxable } : {}),
          ...(dto.isStatutoryBase !== undefined ? { isStatutoryBase: dto.isStatutoryBase } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          version: { increment: 1 },
        },
      });
      if (updated.count === 0) throw versionMismatch();

      const after = await tx.salaryComponent.findUniqueOrThrow({ where: { id } });
      const view = componentView(after);
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'payroll',
          action: 'update_component',
          entityType: 'salary_component',
          entityId: id,
          before: componentView(existing),
          after: view,
        }),
      );
      return view;
    });
  }

  // ---------------------------------------------------------------- salary structures

  async listStructures(ctx: RequestContext, q: ListSalaryStructuresDto) {
    const where: Prisma.SalaryStructureWhereInput = {
      companyId: ctx.companyId,
      ...(q.includeInactive ? {} : { isActive: true }),
      ...(q.q
        ? {
            OR: [
              { code: { contains: q.q } },
              { name: { contains: q.q } },
            ],
          }
        : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['code', 'name', 'createdAt'], 'code');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [items, total] = await Promise.all([
        tx.salaryStructure.findMany({ where, include: structureInclude, orderBy, ...pageArgs(q) }),
        tx.salaryStructure.count({ where }),
      ]);
      return toPage(items.map(structureView), total, q);
    });
  }

  async getStructure(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const row = await tx.salaryStructure.findFirst({ where: { id, companyId: ctx.companyId }, include: structureInclude });
      if (!row) throw notFound('Salary structure');
      return structureView(row);
    });
  }

  async createStructure(ctx: RequestContext, meta: RequestMetadata, dto: CreateSalaryStructureDto) {
    const code = dto.code.trim().toUpperCase();
    const lines: StructureLineDto[] = dto.lines ?? [];
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const dup = await tx.salaryStructure.findFirst({ where: { companyId: ctx.companyId, code }, select: { id: true } });
      if (dup) throw new BusinessRuleException('DUPLICATE_CODE', `Salary structure code "${code}" already exists`, 409);

      await this.assertComponentsActive(
        tx,
        ctx.companyId,
        lines.map((l) => l.componentId),
      );

      const created = await tx.salaryStructure.create({
        data: {
          companyId: ctx.companyId,
          code,
          name: dto.name.trim(),
          description: dto.description?.trim() || null,
          lines: {
            create: lines.map((l) => ({
              companyId: ctx.companyId,
              componentId: l.componentId,
              amount: dec(l.amount),
            })),
          },
        },
        include: structureInclude,
      });

      const view = structureView(created);
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'payroll',
          action: 'create_structure',
          entityType: 'salary_structure',
          entityId: created.id,
          after: { code: view.code, name: view.name, lineCount: view.lines.length },
        }),
      );
      return view;
    });
  }

  async updateStructure(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateSalaryStructureDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const existing = await tx.salaryStructure.findFirst({ where: { id, companyId: ctx.companyId }, include: structureInclude });
      if (!existing) throw notFound('Salary structure');
      if (existing.version !== dto.version) throw versionMismatch();

      if (dto.lines !== undefined) {
        await this.assertComponentsActive(
          tx,
          ctx.companyId,
          dto.lines.map((l) => l.componentId),
        );
      }

      const updated = await tx.salaryStructure.updateMany({
        where: { id, companyId: ctx.companyId, version: dto.version },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.description !== undefined ? { description: dto.description?.trim() ?? null } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          version: { increment: 1 },
        },
      });
      if (updated.count === 0) throw versionMismatch();

      if (dto.lines !== undefined) {
        await tx.salaryStructureLine.deleteMany({ where: { structureId: id, companyId: ctx.companyId } });
        if (dto.lines.length > 0) {
          await tx.salaryStructureLine.createMany({
            data: dto.lines.map((l) => ({
              companyId: ctx.companyId,
              structureId: id,
              componentId: l.componentId,
              amount: dec(l.amount),
            })),
          });
        }
      }

      const after = await tx.salaryStructure.findUniqueOrThrow({ where: { id }, include: structureInclude });
      const view = structureView(after);
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'payroll',
          action: 'update_structure',
          entityType: 'salary_structure',
          entityId: id,
          before: { name: existing.name, isActive: existing.isActive, lineCount: existing.lines.length },
          after: { name: view.name, isActive: view.isActive, lineCount: view.lines.length },
        }),
      );
      return view;
    });
  }

  // ---------------------------------------------------------------- employee salaries (effective-dated)

  async listEmployeeSalaries(ctx: RequestContext, q: ListEmployeeSalariesDto) {
    const activeOnDate = q.activeOn ? this.parseDateOrThrow(q.activeOn, 'activeOn') : null;
    const orderBy = buildOrderBy(q.sort, ['effectiveFrom', 'effectiveTo', 'createdAt'], '-effectiveFrom');

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      // Honour branch scope by resolving allowed employees
      let allowedEmpIds: string[] | undefined;
      if (ctx.branchIds) {
        const emps = await tx.employee.findMany({
          where: { ...this.employeeScope(ctx), ...(q.employeeId ? { id: q.employeeId } : {}) },
          select: { id: true },
        });
        allowedEmpIds = emps.map((e) => e.id);
        if (allowedEmpIds.length === 0) return toPage([], 0, q);
      }

      const where: Prisma.EmployeeSalaryWhereInput = {
        companyId: ctx.companyId,
        ...(allowedEmpIds ? { employeeId: { in: allowedEmpIds } } : q.employeeId ? { employeeId: q.employeeId } : {}),
        ...(activeOnDate
          ? {
              effectiveFrom: { lte: activeOnDate },
              OR: [{ effectiveTo: null }, { effectiveTo: { gte: activeOnDate } }],
            }
          : {}),
      };

      const [items, total] = await Promise.all([
        tx.employeeSalary.findMany({ where, include: employeeSalaryInclude, orderBy, ...pageArgs(q) }),
        tx.employeeSalary.count({ where }),
      ]);

      const empIds = [...new Set(items.map((i) => i.employeeId))];
      const employees =
        empIds.length > 0
          ? await tx.employee.findMany({
              where: { companyId: ctx.companyId, id: { in: empIds } },
              select: { id: true, employeeNo: true, firstName: true, lastName: true, branchId: true },
            })
          : [];
      const empMap = new Map(employees.map((e) => [e.id, e]));

      return toPage(
        items.map((row) => employeeSalaryView(row, empMap.get(row.employeeId))),
        total,
        q,
      );
    });
  }

  async getEmployeeSalary(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const row = await tx.employeeSalary.findFirst({
        where: { id, companyId: ctx.companyId },
        include: employeeSalaryInclude,
      });
      if (!row) throw notFound('Employee salary');

      const emp = await tx.employee.findFirst({
        where: { id: row.employeeId, ...this.employeeScope(ctx) },
        select: { id: true, employeeNo: true, firstName: true, lastName: true, branchId: true },
      });
      if (!emp) throw notFound('Employee salary');

      return employeeSalaryView(row, emp);
    });
  }

  /**
   * Assigns or revises an employee's effective-dated salary.
   * Automatically closes any prior open-ended record (`effectiveTo = newFrom - 1 day`).
   * Sensitive salary values are intentionally excluded from audit snapshots.
   */
  async createEmployeeSalary(ctx: RequestContext, meta: RequestMetadata, dto: CreateEmployeeSalaryDto) {
    const fromDate = this.parseDateOrThrow(dto.effectiveFrom, 'effectiveFrom');
    const toDate = dto.effectiveTo ? this.parseDateOrThrow(dto.effectiveTo, 'effectiveTo') : null;
    if (toDate && dto.effectiveTo! < dto.effectiveFrom) {
      throw new BusinessRuleException('INVALID_DATE_RANGE', 'effectiveTo cannot be before effectiveFrom', 422);
    }

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      // Lock the employee row so concurrent revisions serialise cleanly
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM employees WHERE id = ${dto.employeeId} AND company_id = ${ctx.companyId} FOR UPDATE`;
      if (locked.length === 0) throw notFound('Employee');

      const emp = await tx.employee.findFirst({
        where: { id: dto.employeeId, ...this.employeeScope(ctx) },
        select: { id: true, employeeNo: true, firstName: true, lastName: true, branchId: true },
      });
      if (!emp) throw notFound('Employee');

      const structure = await tx.salaryStructure.findFirst({
        where: { id: dto.structureId, companyId: ctx.companyId },
        select: { id: true, isActive: true },
      });
      if (!structure) throw new BusinessRuleException('STRUCTURE_NOT_FOUND', 'Salary structure not found', 422);
      if (!structure.isActive) throw new BusinessRuleException('STRUCTURE_INACTIVE', 'Salary structure is inactive', 422);

      const overrides = dto.overrides ?? [];
      await this.assertComponentsActive(
        tx,
        ctx.companyId,
        overrides.map((o) => o.componentId),
      );

      const existing = await tx.employeeSalary.findMany({
        where: { companyId: ctx.companyId, employeeId: dto.employeeId },
        orderBy: { effectiveFrom: 'asc' },
      });

      // Auto-close prior open record if its effectiveFrom < newFrom
      const autoCloseTarget = existing.find(
        (r) => r.effectiveTo === null && toIsoDate(r.effectiveFrom) < dto.effectiveFrom,
      );
      const autoClosedTo = autoCloseTarget ? addDaysIso(dto.effectiveFrom, -1) : null;

      // Verify no overlaps remain with any record
      for (const r of existing) {
        const rFrom = toIsoDate(r.effectiveFrom);
        const rTo =
          autoCloseTarget && r.id === autoCloseTarget.id
            ? autoClosedTo
            : r.effectiveTo
              ? toIsoDate(r.effectiveTo)
              : null;
        if (rangesOverlap(dto.effectiveFrom, dto.effectiveTo ?? null, rFrom, rTo)) {
          throw new BusinessRuleException(
            'SALARY_OVERLAP',
            `Effective period overlaps an existing salary record starting ${rFrom}`,
            409,
          );
        }
      }

      if (autoCloseTarget && autoClosedTo) {
        await tx.employeeSalary.update({
          where: { id: autoCloseTarget.id },
          data: { effectiveTo: parseIsoDate(autoClosedTo)!, version: { increment: 1 } },
        });
      }

      const storedOverrides = this.normalizeOverrides(overrides);
      const profile: SalaryProfile = {
        payType: dto.payType ?? 'monthly',
        leaveSalaryRate: dto.leaveSalaryRate ? money(dto.leaveSalaryRate) : null,
        epfNo: dto.epfNo?.trim() || null,
        epfEnabled: dto.epfEnabled ?? true,
        epfDailyRate: dto.epfDailyRate ? money(dto.epfDailyRate) : null,
        epfAllowance: dto.epfAllowance ? money(dto.epfAllowance) : '0.00',
      };
      const created = await tx.employeeSalary.create({
        data: {
          companyId: ctx.companyId,
          employeeId: dto.employeeId,
          structureId: dto.structureId,
          basicSalary: dec(dto.basicSalary),
          currency: dto.currency.trim().toUpperCase(),
          effectiveFrom: fromDate,
          effectiveTo: toDate,
          overrides: serializeOverridesWithProfile(storedOverrides, profile),
          reason: dto.reason?.trim() || null,
          createdBy: ctx.userId,
        },
        include: employeeSalaryInclude,
      });

      // Audit without sensitive salary values!
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'payroll',
          action: 'assign_employee_salary',
          entityType: 'employee_salary',
          entityId: created.id,
          after: {
            employeeId: created.employeeId,
            structureId: created.structureId,
            currency: created.currency,
            effectiveFrom: dto.effectiveFrom,
            effectiveTo: dto.effectiveTo ?? null,
            overrideCount: storedOverrides.length,
            autoClosedRecordId: autoCloseTarget?.id ?? null,
            reason: created.reason,
          },
        }),
      );

      return employeeSalaryView(created, emp);
    });
  }

  async updateEmployeeSalary(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateEmployeeSalaryDto) {
    const newToDate =
      dto.effectiveTo !== undefined && dto.effectiveTo !== null
        ? this.parseDateOrThrow(dto.effectiveTo, 'effectiveTo')
        : undefined;

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const existing = await tx.employeeSalary.findFirst({
        where: { id, companyId: ctx.companyId },
        include: employeeSalaryInclude,
      });
      if (!existing) throw notFound('Employee salary');

      await tx.$queryRaw`
        SELECT id FROM employees WHERE id = ${existing.employeeId} AND company_id = ${ctx.companyId} FOR UPDATE`;

      const emp = await tx.employee.findFirst({
        where: { id: existing.employeeId, ...this.employeeScope(ctx) },
        select: { id: true, employeeNo: true, firstName: true, lastName: true, branchId: true },
      });
      if (!emp) throw notFound('Employee salary');
      if (existing.version !== dto.version) throw versionMismatch();

      if (dto.structureId !== undefined) {
        const structure = await tx.salaryStructure.findFirst({
          where: { id: dto.structureId, companyId: ctx.companyId },
          select: { id: true, isActive: true },
        });
        if (!structure) throw new BusinessRuleException('STRUCTURE_NOT_FOUND', 'Salary structure not found', 422);
        if (!structure.isActive) throw new BusinessRuleException('STRUCTURE_INACTIVE', 'Salary structure is inactive', 422);
      }

      if (dto.overrides !== undefined) {
        await this.assertComponentsActive(
          tx,
          ctx.companyId,
          dto.overrides.map((o) => o.componentId),
        );
      }

      const fromIso = toIsoDate(existing.effectiveFrom);
      const effectiveToIso =
        dto.effectiveTo === undefined
          ? existing.effectiveTo
            ? toIsoDate(existing.effectiveTo)
            : null
          : dto.effectiveTo;

      if (effectiveToIso !== null && effectiveToIso < fromIso) {
        throw new BusinessRuleException('INVALID_DATE_RANGE', 'effectiveTo cannot be before effectiveFrom', 422);
      }

      const siblings = await tx.employeeSalary.findMany({
        where: { companyId: ctx.companyId, employeeId: existing.employeeId, id: { not: id } },
      });
      for (const s of siblings) {
        const sFrom = toIsoDate(s.effectiveFrom);
        const sTo = s.effectiveTo ? toIsoDate(s.effectiveTo) : null;
        if (rangesOverlap(fromIso, effectiveToIso, sFrom, sTo)) {
          throw new BusinessRuleException(
            'SALARY_OVERLAP',
            `Effective period overlaps an existing salary record starting ${sFrom}`,
            409,
          );
        }
      }

      const hasProfileChange =
        dto.payType !== undefined ||
        dto.leaveSalaryRate !== undefined ||
        dto.epfNo !== undefined ||
        dto.epfEnabled !== undefined ||
        dto.epfDailyRate !== undefined ||
        dto.epfAllowance !== undefined;
      const existingProfile = parseSalaryProfile(existing.overrides);
      const nextProfile: SalaryProfile = {
        payType: dto.payType ?? existingProfile.payType,
        leaveSalaryRate:
          dto.leaveSalaryRate === undefined
            ? existingProfile.leaveSalaryRate
            : dto.leaveSalaryRate === null
              ? null
              : money(dto.leaveSalaryRate),
        epfNo:
          dto.epfNo === undefined
            ? existingProfile.epfNo
            : dto.epfNo === null
              ? null
              : dto.epfNo.trim() || null,
        epfEnabled: dto.epfEnabled ?? existingProfile.epfEnabled,
        epfDailyRate:
          dto.epfDailyRate === undefined
            ? existingProfile.epfDailyRate
            : dto.epfDailyRate === null
              ? null
              : money(dto.epfDailyRate),
        epfAllowance: dto.epfAllowance !== undefined ? money(dto.epfAllowance) : existingProfile.epfAllowance,
      };
      const nextOverridesList =
        dto.overrides !== undefined ? this.normalizeOverrides(dto.overrides) : parseStoredOverrides(existing.overrides);
      const nextOverridesJson =
        dto.overrides !== undefined || hasProfileChange
          ? serializeOverridesWithProfile(nextOverridesList, nextProfile)
          : undefined;
      const updated = await tx.employeeSalary.updateMany({
        where: { id, companyId: ctx.companyId, version: dto.version },
        data: {
          ...(dto.structureId !== undefined ? { structureId: dto.structureId } : {}),
          ...(dto.basicSalary !== undefined ? { basicSalary: dec(dto.basicSalary) } : {}),
          ...(dto.currency !== undefined ? { currency: dto.currency.trim().toUpperCase() } : {}),
          ...(dto.effectiveTo !== undefined ? { effectiveTo: dto.effectiveTo === null ? null : newToDate } : {}),
          ...(nextOverridesJson !== undefined ? { overrides: nextOverridesJson } : {}),
          ...(dto.reason !== undefined ? { reason: dto.reason?.trim() ?? null } : {}),
          version: { increment: 1 },
        },
      });
      if (updated.count === 0) throw versionMismatch();

      const after = await tx.employeeSalary.findUniqueOrThrow({ where: { id }, include: employeeSalaryInclude });

      // Audit without sensitive salary values!
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'payroll',
          action: 'update_employee_salary',
          entityType: 'employee_salary',
          entityId: id,
          before: {
            employeeId: existing.employeeId,
            structureId: existing.structureId,
            currency: existing.currency,
            effectiveFrom: fromIso,
            effectiveTo: existing.effectiveTo ? toIsoDate(existing.effectiveTo) : null,
            overrideCount: parseStoredOverrides(existing.overrides).length,
            reason: existing.reason,
          },
          after: {
            employeeId: after.employeeId,
            structureId: after.structureId,
            currency: after.currency,
            effectiveFrom: toIsoDate(after.effectiveFrom),
            effectiveTo: after.effectiveTo ? toIsoDate(after.effectiveTo) : null,
            overrideCount: parseStoredOverrides(after.overrides).length,
            reason: after.reason,
          },
        }),
      );

      return employeeSalaryView(after, emp);
    });
  }

  // ---------------------------------------------------------------- statutory rules (data-driven, effective-dated)

  async listStatutoryRules(ctx: RequestContext, q: ListStatutoryRulesDto) {
    const activeOnDate = q.activeOn ? this.parseDateOrThrow(q.activeOn, 'activeOn') : null;
    const where: Prisma.StatutoryRuleWhereInput = {
      companyId: ctx.companyId,
      ...(q.code ? { code: q.code.trim().toUpperCase() } : {}),
      ...(q.ruleType ? { ruleType: q.ruleType } : {}),
      ...(q.includeInactive ? {} : { isActive: true }),
      ...(activeOnDate
        ? {
            effectiveFrom: { lte: activeOnDate },
            OR: [{ effectiveTo: null }, { effectiveTo: { gte: activeOnDate } }],
          }
        : {}),
      ...(q.q
        ? {
            OR: [
              { code: { contains: q.q } },
              { name: { contains: q.q } },
            ],
          }
        : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['code', 'name', 'ruleType', 'effectiveFrom', 'createdAt'], 'code,-effectiveFrom');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [items, total] = await Promise.all([
        tx.statutoryRule.findMany({ where, orderBy, ...pageArgs(q) }),
        tx.statutoryRule.count({ where }),
      ]);
      return toPage(items.map(statutoryRuleView), total, q);
    });
  }

  async getStatutoryRule(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const row = await tx.statutoryRule.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!row) throw notFound('Statutory rule');
      return statutoryRuleView(row);
    });
  }

  async createStatutoryRule(ctx: RequestContext, meta: RequestMetadata, dto: CreateStatutoryRuleDto) {
    const code = dto.code.trim().toUpperCase();
    const fromDate = this.parseDateOrThrow(dto.effectiveFrom, 'effectiveFrom');
    const toDate = dto.effectiveTo ? this.parseDateOrThrow(dto.effectiveTo, 'effectiveTo') : null;
    if (toDate && dto.effectiveTo! < dto.effectiveFrom) {
      throw new BusinessRuleException('INVALID_DATE_RANGE', 'effectiveTo cannot be before effectiveFrom', 422);
    }

    const { rate, storedBrackets } = this.validateRuleParameters(dto.ruleType, dto.ratePercent, dto.brackets);
    const defaultBaseType = dto.ruleType === 'progressive_tax' ? 'taxable' : 'statutory_base';

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const siblings = await tx.statutoryRule.findMany({
        where: { companyId: ctx.companyId, code, isActive: true },
      });
      for (const s of siblings) {
        const sFrom = toIsoDate(s.effectiveFrom);
        const sTo = s.effectiveTo ? toIsoDate(s.effectiveTo) : null;
        if (rangesOverlap(dto.effectiveFrom, dto.effectiveTo ?? null, sFrom, sTo)) {
          throw new BusinessRuleException(
            'STATUTORY_RULE_OVERLAP',
            `Active statutory rule "${code}" already covers an overlapping period starting ${sFrom}`,
            409,
          );
        }
      }

      const created = await tx.statutoryRule.create({
        data: {
          companyId: ctx.companyId,
          code,
          name: dto.name.trim(),
          ruleType: dto.ruleType,
          ratePercent: rate,
          brackets: storedBrackets as unknown as Prisma.InputJsonValue,
          baseType: dto.baseType ?? defaultBaseType,
          effectiveFrom: fromDate,
          effectiveTo: toDate,
          isDemoSeed: dto.isDemoSeed ?? false,
        },
      });

      const view = statutoryRuleView(created);
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'payroll',
          action: 'create_statutory_rule',
          entityType: 'statutory_rule',
          entityId: created.id,
          after: view,
        }),
      );
      return view;
    });
  }

  async updateStatutoryRule(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateStatutoryRuleDto) {
    const newToDate =
      dto.effectiveTo !== undefined && dto.effectiveTo !== null
        ? this.parseDateOrThrow(dto.effectiveTo, 'effectiveTo')
        : undefined;

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const existing = await tx.statutoryRule.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!existing) throw notFound('Statutory rule');
      if (existing.version !== dto.version) throw versionMismatch();

      const fromIso = toIsoDate(existing.effectiveFrom);
      const effectiveToIso =
        dto.effectiveTo === undefined
          ? existing.effectiveTo
            ? toIsoDate(existing.effectiveTo)
            : null
          : dto.effectiveTo;
      if (effectiveToIso !== null && effectiveToIso < fromIso) {
        throw new BusinessRuleException('INVALID_DATE_RANGE', 'effectiveTo cannot be before effectiveFrom', 422);
      }

      const nextActive = dto.isActive ?? existing.isActive;
      const nextRateInput =
        dto.ratePercent !== undefined
          ? dto.ratePercent
          : existing.ratePercent !== null
            ? rateStr(existing.ratePercent)
            : null;
      const nextBracketsInput: TaxBracketDto[] =
        dto.brackets !== undefined
          ? dto.brackets
          : parseStoredBrackets(existing.brackets).map((b) => ({
              min: b.min,
              max: b.max,
              ratePercent: b.ratePercent,
            }));

      const { rate, storedBrackets } = this.validateRuleParameters(
        existing.ruleType,
        nextRateInput,
        nextBracketsInput,
      );

      if (nextActive) {
        const siblings = await tx.statutoryRule.findMany({
          where: { companyId: ctx.companyId, code: existing.code, isActive: true, id: { not: id } },
        });
        for (const s of siblings) {
          const sFrom = toIsoDate(s.effectiveFrom);
          const sTo = s.effectiveTo ? toIsoDate(s.effectiveTo) : null;
          if (rangesOverlap(fromIso, effectiveToIso, sFrom, sTo)) {
            throw new BusinessRuleException(
              'STATUTORY_RULE_OVERLAP',
              `Active statutory rule "${existing.code}" already covers an overlapping period starting ${sFrom}`,
              409,
            );
          }
        }
      }

      const updated = await tx.statutoryRule.updateMany({
        where: { id, companyId: ctx.companyId, version: dto.version },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ratePercent: rate,
          brackets: storedBrackets as unknown as Prisma.InputJsonValue,
          ...(dto.baseType !== undefined ? { baseType: dto.baseType } : {}),
          ...(dto.effectiveTo !== undefined ? { effectiveTo: dto.effectiveTo === null ? null : newToDate } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          version: { increment: 1 },
        },
      });
      if (updated.count === 0) throw versionMismatch();

      const after = await tx.statutoryRule.findUniqueOrThrow({ where: { id } });
      const view = statutoryRuleView(after);
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'payroll',
          action: 'update_statutory_rule',
          entityType: 'statutory_rule',
          entityId: id,
          before: statutoryRuleView(existing),
          after: view,
        }),
      );
      return view;
    });
  }
}
