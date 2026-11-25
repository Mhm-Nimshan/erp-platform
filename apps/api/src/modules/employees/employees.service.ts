import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { CryptoService } from '../../common/crypto/crypto.service';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { buildOrderBy, pageArgs, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { OutboxService } from '../outbox/outbox.service';
import { notFound, versionMismatch } from '../rbac/guards';
import { RbacService } from '../rbac/rbac.service';
import { SequencesService } from '../sequences/sequences.service';
import {
  CreateAddressDto, CreateEmployeeDto, EmergencyContactDto, ListEmployeesDto, SelfUpdateDto, TerminateEmployeeDto, UpdateEmployeeDto,
} from './dto/employee.dto';

type Tx = Prisma.TransactionClient;

const LIVE = ['active', 'suspended'];
const MAX_CHAIN = 25;
const MAX_CONTACTS = 5;
const include = {
  department: { select: { id: true, code: true, name: true } },
  team: { select: { id: true, name: true } },
  designation: { select: { id: true, code: true, name: true } },
  branch: { select: { id: true, code: true, name: true } },
  manager: { select: { id: true, employeeNo: true, firstName: true, lastName: true } },
  addresses: true,
  emergencyContacts: { orderBy: { createdAt: 'asc' } },
} satisfies Prisma.EmployeeInclude;
type Row = Prisma.EmployeeGetPayload<{ include: typeof include }>;

const iso = (d: Date | null): string | null => (d ? d.toISOString().slice(0, 10) : null);
const fullName = (e: { firstName: string; lastName: string }) => `${e.firstName} ${e.lastName}`;
const invalid = (field: string, message: string) =>
  new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Validation failed', details: [{ field, message }] });

/** Parses YYYY-MM-DD as a real calendar date (rejects 2026-02-30 and the like). */
function parseDate(s: string, field: string): Date {
  const d = new Date(`${s}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) throw invalid(field, 'is not a real calendar date');
  return d;
}

export const normalizeNationalId = (v: string): string => v.toUpperCase().replace(/[\s-]/g, '');
const mask = (id: string): string => (id.length <= 4 ? '****' : '*'.repeat(id.length - 4) + id.slice(-4));

@Injectable()
export class EmployeesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly crypto: CryptoService,
    private readonly sequences: SequencesService,
    private readonly outbox: OutboxService,
    private readonly rbac: RbacService,
  ) {}

  // ------------------------------------------------------------------- views

  private brief(e: Row) {
    return {
      id: e.id, employeeNo: e.employeeNo, firstName: e.firstName, lastName: e.lastName, fullName: fullName(e), workEmail: e.workEmail,
      phone: e.phone, status: e.status, employmentType: e.employmentType, hireDate: iso(e.hireDate),
      department: e.department, team: e.team, designation: e.designation, branch: e.branch,
      manager: e.manager ? { id: e.manager.id, employeeNo: e.manager.employeeNo, fullName: fullName(e.manager) } : null,
    };
  }

  /** National IDs are always masked unless the caller holds `employees.sensitive.view`. */
  private detail(e: Row, ctx: RequestContext) {
    const nid = e.nationalIdEnc ? this.crypto.decrypt(e.nationalIdEnc) : null;
    return {
      ...this.brief(e),
      preferredName: e.preferredName, dateOfBirth: iso(e.dateOfBirth), gender: e.gender, maritalStatus: e.maritalStatus,
      nationalIdMasked: nid ? mask(nid) : null,
      ...(nid && ctx.permissions.has('employees.sensitive.view') ? { nationalId: nid } : {}),
      personalEmail: e.personalEmail, confirmationDate: iso(e.confirmationDate), terminationDate: iso(e.terminationDate),
      terminationReason: e.terminationReason, hasLogin: e.userId !== null, version: e.version, createdAt: e.createdAt,
      addresses: e.addresses.map((a) => ({ type: a.type, line1: a.line1, line2: a.line2, city: a.city, district: a.district, postalCode: a.postalCode, country: a.country })),
      emergencyContacts: e.emergencyContacts.map((c) => ({ id: c.id, name: c.name, relationship: c.relationship, phone: c.phone, email: c.email })),
    };
  }

  /** Audit snapshots never contain the national id, in clear or encrypted. */
  private snapshot(e: Row) {
    return {
      employeeNo: e.employeeNo, name: fullName(e), status: e.status, employmentType: e.employmentType, departmentId: e.departmentId, teamId: e.teamId,
      designationId: e.designationId, branchId: e.branchId, managerId: e.managerId, workEmail: e.workEmail, hireDate: iso(e.hireDate),
      terminationDate: iso(e.terminationDate), hasNationalId: e.nationalIdEnc !== null,
    };
  }

  private scope(ctx: RequestContext): Prisma.EmployeeWhereInput {
    return { companyId: ctx.companyId, ...(ctx.branchIds ? { branchId: { in: [...ctx.branchIds] } } : {}) };
  }

  private async today(tx: Tx, companyId: string): Promise<string> {
    const c = await tx.company.findUniqueOrThrow({ where: { id: companyId }, select: { timezone: true } });
    return new Intl.DateTimeFormat('en-CA', { timeZone: c.timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  }

  private async load(tx: Tx, ctx: RequestContext, id: string): Promise<Row> {
    const e = await tx.employee.findFirst({ where: { id, ...this.scope(ctx) }, include });
    if (!e) throw notFound('Employee');
    return e;
  }

  private assertEditable(e: { status: string }): void {
    if (!LIVE.includes(e.status)) throw new BusinessRuleException('EMPLOYEE_INACTIVE', 'This employee has left the company and can no longer be edited', 422);
  }

  // ----------------------------------------------------------------- queries

  async list(ctx: RequestContext, q: ListEmployeesDto) {
    const where: Prisma.EmployeeWhereInput = {
      ...this.scope(ctx),
      ...(q.departmentId ? { departmentId: q.departmentId } : {}), ...(q.teamId ? { teamId: q.teamId } : {}),
      ...(q.designationId ? { designationId: q.designationId } : {}), ...(q.branchId ? { branchId: q.branchId } : {}),
      ...(q.managerId ? { managerId: q.managerId } : {}), ...(q.status ? { status: q.status } : {}),
      ...(q.employmentType ? { employmentType: q.employmentType } : {}),
      ...(q.q ? { OR: [
        { firstName: { contains: q.q, mode: 'insensitive' } }, { lastName: { contains: q.q, mode: 'insensitive' } },
        { employeeNo: { contains: q.q, mode: 'insensitive' } }, { workEmail: { contains: q.q, mode: 'insensitive' } },
      ] } : {}),
    };
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const items = await tx.employee.findMany({ where, include, orderBy: buildOrderBy(q.sort, ['employeeNo', 'firstName', 'lastName', 'hireDate', 'status'], 'employeeNo'), ...pageArgs(q) });
      return toPage(items.map((e) => this.brief(e)), await tx.employee.count({ where }), q);
    });
  }

  async get(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => this.detail(await this.load(tx, ctx, id), ctx));
  }

  async history(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await this.load(tx, ctx, id);
      const rows = await tx.employmentHistory.findMany({ where: { employeeId: id }, orderBy: { seq: 'asc' } });
      return rows.map((h) => ({ effectiveDate: iso(h.effectiveDate), changeType: h.changeType, before: h.before, after: h.after, changedBy: h.changedBy, recordedAt: h.createdAt }));
    });
  }

  /** Reporting hierarchy of live employees. People whose manager is outside the caller's scope become roots. */
  async orgChart(ctx: RequestContext) {
    const rows = await this.prisma.withTenant(toTenant(ctx), (tx) =>
      tx.employee.findMany({ where: { ...this.scope(ctx), status: { in: LIVE } }, include, orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }], take: 5000 }),
    );
    type Node = { id: string; employeeNo: string; fullName: string; designation: string; department: string; children: Node[] };
    const nodes = new Map<string, Node>(rows.map((e) => [e.id, { id: e.id, employeeNo: e.employeeNo, fullName: fullName(e), designation: e.designation.name, department: e.department.name, children: [] }]));
    const roots: Node[] = [];
    for (const e of rows) {
      const node = nodes.get(e.id)!;
      const parent = e.managerId ? nodes.get(e.managerId) : undefined;
      (parent ? parent.children : roots).push(node);
    }
    return roots;
  }

  // ------------------------------------------------------------- validations

  private async assertRefs(tx: Tx, ctx: RequestContext, r: { departmentId: string; teamId?: string | null; designationId: string; branchId: string }): Promise<void> {
    const [dept, desig, branch] = await Promise.all([
      tx.department.findFirst({ where: { id: r.departmentId, isActive: true } }),
      tx.designation.findFirst({ where: { id: r.designationId, isActive: true } }),
      tx.branch.findFirst({ where: { id: r.branchId, companyId: ctx.companyId, isActive: true } }),
    ]);
    if (!dept) throw new BusinessRuleException('DEPARTMENT_NOT_FOUND', 'Department not found or inactive', 422);
    if (!desig) throw new BusinessRuleException('DESIGNATION_NOT_FOUND', 'Designation not found or inactive', 422);
    if (!branch) throw new BusinessRuleException('BRANCH_NOT_FOUND', 'Branch not found or inactive', 422);
    if (ctx.branchIds && !ctx.branchIds.includes(r.branchId)) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'That branch is outside your access' });
    if (r.teamId) {
      const team = await tx.team.findFirst({ where: { id: r.teamId, isActive: true } });
      if (!team) throw new BusinessRuleException('TEAM_NOT_FOUND', 'Team not found or inactive', 422);
      if (team.departmentId !== r.departmentId) throw new BusinessRuleException('TEAM_MISMATCH', 'The team does not belong to that department', 422);
    }
  }

  /** The manager must be a live employee and must not (transitively) report to the employee. */
  private async assertManager(tx: Tx, managerId: string | null | undefined, employeeId: string | null): Promise<void> {
    if (!managerId) return;
    if (managerId === employeeId) throw new BusinessRuleException('MANAGER_CYCLE', 'An employee cannot be their own manager', 422);
    let cursor: string | null = managerId;
    for (let depth = 0; cursor; depth++) {
      if (depth >= MAX_CHAIN) throw new BusinessRuleException('MANAGER_CHAIN_TOO_LONG', 'The reporting chain is too deep', 422);
      const m: { id: string; managerId: string | null; status: string } | null = await tx.employee.findFirst({ where: { id: cursor }, select: { id: true, managerId: true, status: true } });
      if (!m) throw new BusinessRuleException('MANAGER_NOT_FOUND', 'Manager not found', 422);
      if (depth === 0 && !LIVE.includes(m.status)) throw new BusinessRuleException('MANAGER_NOT_FOUND', 'The manager has left the company', 422);
      if (m.managerId === employeeId && employeeId) throw new BusinessRuleException('MANAGER_CYCLE', 'That would create a reporting loop', 422);
      cursor = m.managerId;
    }
  }

  private async assertLinkableUser(tx: Tx, userId: string, companyId: string, exceptEmployeeId?: string): Promise<void> {
    const u = await tx.user.findFirst({ where: { id: userId, status: 'active', assignments: { some: { companyId } } }, select: { id: true } });
    if (!u) throw new BusinessRuleException('USER_NOT_FOUND', 'That login does not exist or has no access to this company', 422);
    const taken = await tx.employee.findFirst({ where: { userId, NOT: exceptEmployeeId ? { id: exceptEmployeeId } : undefined }, select: { id: true } });
    if (taken) throw new BusinessRuleException('USER_ALREADY_LINKED', 'That login is already linked to another employee', 409);
  }

  private nationalIdFields(raw: string | null | undefined): { nationalIdEnc: string | null; nationalIdHash: string | null } | undefined {
    if (raw === undefined) return undefined;
    if (raw === null) return { nationalIdEnc: null, nationalIdHash: null };
    const n = normalizeNationalId(raw);
    return { nationalIdEnc: this.crypto.encrypt(n), nationalIdHash: this.crypto.blindIndex(n) };
  }

  private async assertUnique(tx: Tx, ctx: RequestContext, f: { hash?: string | null; workEmail?: string | null }, exceptId?: string): Promise<void> {
    const except = exceptId ? { NOT: { id: exceptId } } : {};
    if (f.hash && (await tx.employee.findFirst({ where: { companyId: ctx.companyId, nationalIdHash: f.hash, ...except }, select: { id: true } }))) {
      throw new BusinessRuleException('DUPLICATE_NATIONAL_ID', 'An employee with this national ID already exists', 409);
    }
    if (f.workEmail && (await tx.employee.findFirst({ where: { companyId: ctx.companyId, workEmail: f.workEmail, ...except }, select: { id: true } }))) {
      throw new BusinessRuleException('DUPLICATE_WORK_EMAIL', 'An employee with this work email already exists', 409);
    }
  }

  // ------------------------------------------------------------------ create

  async create(ctx: RequestContext, meta: RequestMetadata, dto: CreateEmployeeDto) {
    return this.prisma.withTenant(toTenant(ctx), (tx) => this.createInTx(tx, ctx, meta, dto));
  }

  // ------------------------------------------------------------------ update

  async update(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateEmployeeDto) {
    if (dto.nationalId !== undefined && !ctx.permissions.has('employees.sensitive.view')) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Changing a national ID requires access to sensitive employee data' });
    }
    const dob = dto.dateOfBirth ? parseDate(dto.dateOfBirth, 'dateOfBirth') : undefined;
    const confirmation = dto.confirmationDate ? parseDate(dto.confirmationDate, 'confirmationDate') : dto.confirmationDate;
    const effective = dto.effectiveDate ? parseDate(dto.effectiveDate, 'effectiveDate') : undefined;
    const nid = this.nationalIdFields(dto.nationalId);
    const workEmail = dto.workEmail === undefined ? undefined : (dto.workEmail?.trim().toLowerCase() ?? null);

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await this.load(tx, ctx, id);
      this.assertEditable(before);
      if (dob && dob >= before.hireDate) throw invalid('dateOfBirth', 'must be before the hire date');
      if (confirmation && confirmation < before.hireDate) throw invalid('confirmationDate', 'cannot be before the hire date');

      const departmentId = dto.departmentId ?? before.departmentId;
      // moving department clears the team unless a matching one is supplied
      const teamId = dto.teamId !== undefined ? dto.teamId : (dto.departmentId && dto.departmentId !== before.departmentId ? null : before.teamId);
      const designationId = dto.designationId ?? before.designationId;
      const branchId = dto.branchId ?? before.branchId;
      if (ctx.branchIds && dto.branchId && !ctx.branchIds.includes(dto.branchId)) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'That branch is outside your access' });
      await this.assertRefs(tx, ctx, { departmentId, teamId, designationId, branchId });
      if (dto.managerId !== undefined) await this.assertManager(tx, dto.managerId, id);
      await this.assertUnique(tx, ctx, { hash: nid?.nationalIdHash, workEmail }, id);

      const res = await tx.employee.updateMany({
        where: { id, companyId: ctx.companyId, version: dto.version },
        data: {
          firstName: dto.firstName?.trim(), lastName: dto.lastName?.trim(), preferredName: dto.preferredName, dateOfBirth: dob,
          gender: dto.gender, maritalStatus: dto.maritalStatus, ...nid, personalEmail: dto.personalEmail === undefined ? undefined : (dto.personalEmail?.toLowerCase() ?? null),
          workEmail, phone: dto.phone, departmentId, teamId, designationId, branchId, managerId: dto.managerId,
          employmentType: dto.employmentType, confirmationDate: confirmation, version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();
      const after = await this.load(tx, ctx, id);

      // one history row per kind of organisational change
      const when = effective ?? parseDate(await this.today(tx, ctx.companyId), 'effectiveDate');
      const changes: [string, (keyof Row)[]][] = [
        ['transfer', ['departmentId', 'teamId', 'branchId']], ['promotion', ['designationId']],
        ['manager_change', ['managerId']], ['type_change', ['employmentType']],
      ];
      for (const [changeType, fields] of changes) {
        if (!fields.some((f) => before[f] !== after[f])) continue;
        const pick = (r: Row) => Object.fromEntries(fields.map((f) => [f, r[f] ?? null]));
        await tx.employmentHistory.create({ data: { companyId: ctx.companyId, employeeId: id, effectiveDate: when, changeType, before: pick(before) as Prisma.InputJsonValue, after: pick(after) as Prisma.InputJsonValue, changedBy: ctx.userId } });
      }
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'employees', action: 'update', entityType: 'employee', entityId: id, before: this.snapshot(before), after: this.snapshot(after) }));
      return this.detail(after, ctx);
    });
  }

  // --------------------------------------------------------------- terminate

  async terminate(ctx: RequestContext, meta: RequestMetadata, id: string, dto: TerminateEmployeeDto) {
    const date = parseDate(dto.terminationDate, 'terminationDate');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await this.load(tx, ctx, id);
      this.assertEditable(before);
      if (date < before.hireDate) throw invalid('terminationDate', 'cannot be before the hire date');
      if (dto.terminationDate > (await this.today(tx, ctx.companyId))) throw invalid('terminationDate', 'cannot be in the future');

      const reports = await tx.employee.findMany({ where: { managerId: id, status: { in: LIVE } }, select: { id: true } });
      if (reports.length > 0) {
        if (!dto.reassignReportsTo) throw new BusinessRuleException('HAS_DIRECT_REPORTS', `This employee still has ${reports.length} active direct report(s); choose who they report to (reassignReportsTo)`, 422);
        if (dto.reassignReportsTo === id) throw new BusinessRuleException('MANAGER_CYCLE', 'Reports cannot be reassigned to the employee who is leaving', 422);
        const reportIds = new Set(reports.map((r) => r.id));
        await this.assertManager(tx, dto.reassignReportsTo, null);
        // the new manager must not sit below any of the people being reassigned
        let cursor: string | null = dto.reassignReportsTo;
        for (let i = 0; cursor && i < MAX_CHAIN; i++) {
          if (reportIds.has(cursor)) throw new BusinessRuleException('MANAGER_CYCLE', 'That would create a reporting loop', 422);
          cursor = (await tx.employee.findFirst({ where: { id: cursor }, select: { managerId: true } }))?.managerId ?? null;
        }
        await tx.employee.updateMany({ where: { id: { in: [...reportIds] } }, data: { managerId: dto.reassignReportsTo, version: { increment: 1 } } });
        for (const rid of reportIds) {
          await tx.employmentHistory.create({ data: { companyId: ctx.companyId, employeeId: rid, effectiveDate: date, changeType: 'manager_change', before: { managerId: id }, after: { managerId: dto.reassignReportsTo }, changedBy: ctx.userId } });
        }
      }
      // a leaver cannot keep leading a unit
      const headed = await tx.department.updateMany({ where: { headEmployeeId: id }, data: { headEmployeeId: null } });
      const led = await tx.team.updateMany({ where: { leadEmployeeId: id }, data: { leadEmployeeId: null } });

      const res = await tx.employee.updateMany({
        where: { id, companyId: ctx.companyId, version: dto.version },
        data: { status: dto.type, terminationDate: date, terminationReason: dto.reason.trim(), version: { increment: 1 } },
      });
      if (res.count === 0) throw versionMismatch();

      let accessRevoked = 0;
      if (before.userId && dto.revokeAccess !== false) accessRevoked = await this.rbac.revokeCompanyAccess(tx, before.userId, ctx.companyId);

      const after = await this.load(tx, ctx, id);
      await tx.employmentHistory.create({ data: { companyId: ctx.companyId, employeeId: id, effectiveDate: date, changeType: 'termination', before: { status: before.status }, after: { status: dto.type, reason: dto.reason.trim() }, changedBy: ctx.userId } });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, {
        module: 'employees', action: dto.type === 'resigned' ? 'resign' : 'terminate', entityType: 'employee', entityId: id,
        before: this.snapshot(before), after: { ...this.snapshot(after), reportsReassigned: reports.length, departmentsUnheaded: headed.count, teamsUnled: led.count, accessRevoked },
      }));
      await this.outbox.publishInTx(tx, { companyId: ctx.companyId, type: 'employee.terminated', payload: { employeeId: id, employeeNo: before.employeeNo, userId: before.userId, terminationDate: dto.terminationDate, type: dto.type } });
      return this.detail(after, ctx);
    });
  }

  // ---------------------------------------------------- addresses and contacts

  async setAddress(ctx: RequestContext, meta: RequestMetadata, employeeId: string, a: CreateAddressDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const e = await this.load(tx, ctx, employeeId);
      this.assertEditable(e);
      const data = { line1: a.line1, line2: a.line2 ?? null, city: a.city, district: a.district ?? null, postalCode: a.postalCode ?? null, country: a.country ?? 'LK' };
      await tx.employeeAddress.upsert({ where: { employeeId_type: { employeeId, type: a.type } }, update: data, create: { companyId: ctx.companyId, employeeId, type: a.type, ...data } });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'employees', action: 'set_address', entityType: 'employee', entityId: employeeId, after: { type: a.type, city: a.city } }));
      return this.detail(await this.load(tx, ctx, employeeId), ctx);
    });
  }

  async removeAddress(ctx: RequestContext, meta: RequestMetadata, employeeId: string, type: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      this.assertEditable(await this.load(tx, ctx, employeeId));
      const res = await tx.employeeAddress.deleteMany({ where: { employeeId, type } });
      if (res.count === 0) throw notFound('Address');
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'employees', action: 'remove_address', entityType: 'employee', entityId: employeeId, before: { type } }));
      return this.detail(await this.load(tx, ctx, employeeId), ctx);
    });
  }

  async addContact(ctx: RequestContext, meta: RequestMetadata, employeeId: string, c: EmergencyContactDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      this.assertEditable(await this.load(tx, ctx, employeeId));
      if ((await tx.emergencyContact.count({ where: { employeeId } })) >= MAX_CONTACTS) throw new BusinessRuleException('TOO_MANY_CONTACTS', `At most ${MAX_CONTACTS} emergency contacts are allowed`, 422);
      await tx.emergencyContact.create({ data: { companyId: ctx.companyId, employeeId, ...c } });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'employees', action: 'add_emergency_contact', entityType: 'employee', entityId: employeeId, after: { name: c.name, relationship: c.relationship } }));
      return this.detail(await this.load(tx, ctx, employeeId), ctx);
    });
  }

  async removeContact(ctx: RequestContext, meta: RequestMetadata, employeeId: string, contactId: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      this.assertEditable(await this.load(tx, ctx, employeeId));
      const res = await tx.emergencyContact.deleteMany({ where: { id: contactId, employeeId } });
      if (res.count === 0) throw notFound('Emergency contact');
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'employees', action: 'remove_emergency_contact', entityType: 'employee', entityId: employeeId, before: { contactId } }));
      return this.detail(await this.load(tx, ctx, employeeId), ctx);
    });
  }

  // ------------------------------------------------------------ self-service

  /** The signed-in user's own employee record, or null when no employee is linked to their login. */
  private async ownId(tx: Tx, ctx: RequestContext): Promise<string> {
    const e = await tx.employee.findFirst({ where: { userId: ctx.userId, companyId: ctx.companyId }, select: { id: true } });
    if (!e) throw new BusinessRuleException('NO_EMPLOYEE_RECORD', 'No employee record is linked to your login', 404);
    return e.id;
  }

  async me(ctx: RequestContext) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const e = await tx.employee.findFirstOrThrow({ where: { id: await this.ownId(tx, ctx) }, include });
      return { ...this.detail(e, { ...ctx, permissions: new Set() }) }; // never reveals the full national id, whatever the role
    });
  }

  /** Employees may change only contact details about themselves; HR-controlled fields are untouchable. */
  async updateMe(ctx: RequestContext, meta: RequestMetadata, dto: SelfUpdateDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const id = await this.ownId(tx, ctx);
      const before = await tx.employee.findFirstOrThrow({ where: { id }, include });
      this.assertEditable(before);
      await tx.employee.update({
        where: { id },
        data: {
          preferredName: dto.preferredName, phone: dto.phone, version: { increment: 1 },
          personalEmail: dto.personalEmail === undefined ? undefined : (dto.personalEmail?.toLowerCase() ?? null),
        },
      });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'employees', action: 'self_update', entityType: 'employee', entityId: id, before: { phone: before.phone, preferredName: before.preferredName }, after: { phone: dto.phone ?? before.phone, preferredName: dto.preferredName ?? before.preferredName } }));
      const e = await tx.employee.findFirstOrThrow({ where: { id }, include });
      return this.detail(e, { ...ctx, permissions: new Set() });
    });
  }

  async ownEmployeeId(ctx: RequestContext): Promise<string> {
    return this.prisma.withTenant(toTenant(ctx), (tx) => this.ownId(tx, ctx));
  }

  // --- recruitment: additive (hire flow) ---
  /**
   * Same as create() but joins the caller's open tenant transaction, so a hire can commit atomically with the
   * recruitment records. Validation, history, audit and the employee.created event are identical to create().
   */
  async createInTx(tx: Tx, ctx: RequestContext, meta: RequestMetadata, dto: CreateEmployeeDto) {
    const dob = parseDate(dto.dateOfBirth, 'dateOfBirth');
    const hire = parseDate(dto.hireDate, 'hireDate');
    const confirmation = dto.confirmationDate ? parseDate(dto.confirmationDate, 'confirmationDate') : null;
    if (dob >= hire) throw invalid('dateOfBirth', 'must be before the hire date');
    if (confirmation && confirmation < hire) throw invalid('confirmationDate', 'cannot be before the hire date');
    const addressTypes = (dto.addresses ?? []).map((a) => a.type);
    if (new Set(addressTypes).size !== addressTypes.length) throw invalid('addresses', 'only one address per type is allowed');
    const workEmail = dto.workEmail?.trim().toLowerCase();
    const nid = this.nationalIdFields(dto.nationalId);

    await this.assertRefs(tx, ctx, dto);
    await this.assertManager(tx, dto.managerId, null);
    if (dto.userId) await this.assertLinkableUser(tx, dto.userId, ctx.companyId);
    await this.assertUnique(tx, ctx, { hash: nid?.nationalIdHash, workEmail });

    const { formatted } = await this.sequences.next(tx, ctx.companyId, 'employee');
    const e = await tx.employee.create({
      data: {
        companyId: ctx.companyId, employeeNo: formatted, userId: dto.userId, firstName: dto.firstName.trim(), lastName: dto.lastName.trim(),
        preferredName: dto.preferredName, dateOfBirth: dob, gender: dto.gender, maritalStatus: dto.maritalStatus, ...nid,
        personalEmail: dto.personalEmail?.toLowerCase(), workEmail, phone: dto.phone, departmentId: dto.departmentId, teamId: dto.teamId,
        designationId: dto.designationId, branchId: dto.branchId, managerId: dto.managerId, employmentType: dto.employmentType,
        hireDate: hire, confirmationDate: confirmation, createdBy: ctx.userId,
        addresses: { create: (dto.addresses ?? []).map((a) => ({ companyId: ctx.companyId, type: a.type, line1: a.line1, line2: a.line2, city: a.city, district: a.district, postalCode: a.postalCode, country: a.country ?? 'LK' })) },
        emergencyContacts: { create: (dto.emergencyContacts ?? []).map((c) => ({ companyId: ctx.companyId, ...c })) },
      },
      include,
    });
    await tx.employmentHistory.create({
      data: { companyId: ctx.companyId, employeeId: e.id, effectiveDate: hire, changeType: 'hire', after: this.snapshot(e) as Prisma.InputJsonValue, changedBy: ctx.userId },
    });
    await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'employees', action: 'create', entityType: 'employee', entityId: e.id, after: this.snapshot(e) }));
    await this.outbox.publishInTx(tx, { companyId: ctx.companyId, type: 'employee.created', payload: { employeeId: e.id, employeeNo: e.employeeNo, userId: e.userId, branchId: e.branchId, departmentId: e.departmentId } });
    return this.detail(e, ctx);
  }

  // --- performance ---
  /** Ids of the live employees who report directly to `managerEmployeeId` (current manager relationship). */
  async directReportIds(tx: Tx, managerEmployeeId: string): Promise<string[]> {
    const rows = await tx.employee.findMany({ where: { managerId: managerEmployeeId, status: { in: LIVE } }, select: { id: true } });
    return rows.map((r) => r.id);
  }
}
