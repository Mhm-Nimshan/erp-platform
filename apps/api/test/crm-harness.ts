import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { createOwnerClient } from '../src/database/owner-client';
import { PasswordService } from '../src/modules/auth/password.service';
import { seedPermissionsAndRoles } from '../src/modules/rbac/seed';
import { asOwner } from './trigger-tools';

export const PASSWORD = 'Correct-Horse-Battery-9';

/**
 * Shared set-up for the CRM e2e suites. `tag` isolates a suite: its users are `<name>@<tag>.invalid` and its
 * companies are named `CrmTest <tag> A|B`, so cleanup never touches anybody else's rows.
 */
export function crmHarness(tag: string) {
  const owner = createOwnerClient();
  const passwords = new PasswordService();
  const email = (n: string) => `${n}@${tag}.invalid`;
  const h = {
    owner, email, app: undefined as unknown as INestApplication, A: '', B: '', roles: new Map<string, string>(), ids: {} as Record<string, string>,

    async cleanup() {
      const users = await owner.user.findMany({ where: { email: { endsWith: `@${tag}.invalid` } }, select: { id: true } });
      const uids = users.map((u) => u.id);
      const cids = (await owner.company.findMany({ where: { name: { startsWith: `CrmTest ${tag} ` } }, select: { id: true } })).map((c) => c.id);
      const where = { companyId: { in: cids } };
      await owner.crmCampaignMember.deleteMany({ where });
      await owner.crmActivity.deleteMany({ where });
      await asOwner('crm_ticket_comments', () => owner.crmTicketComment.deleteMany({ where }));
      await asOwner('crm_ticket_history', () => owner.crmTicketHistory.deleteMany({ where }));
      await owner.crmTicket.deleteMany({ where });
      await asOwner('crm_opportunity_history', () => owner.crmOpportunityHistory.deleteMany({ where }));
      await owner.crmOpportunity.deleteMany({ where });
      await asOwner('crm_lead_history', () => owner.crmLeadHistory.deleteMany({ where }));
      await owner.crmLead.deleteMany({ where });
      await owner.crmCustomer.deleteMany({ where });
      await owner.crmCampaign.deleteMany({ where });
      await owner.crmPipeline.deleteMany({ where });
      await owner.crmScoringRule.deleteMany({ where });
      await owner.crmLeadSource.deleteMany({ where });
      await owner.crmCustomerCategory.deleteMany({ where });
      await owner.document.deleteMany({ where });
      await owner.outboxEvent.deleteMany({ where });
      await owner.notificationDelivery.deleteMany({ where });
      await owner.notification.deleteMany({ where });
      await owner.setting.deleteMany({ where });
      await owner.numberSequence.deleteMany({ where });
      await owner.userSession.deleteMany({ where: { userId: { in: uids } } });
      await owner.userRoleAssignment.deleteMany({ where: { OR: [{ userId: { in: uids } }, { companyId: { in: cids } }] } });
      await owner.user.deleteMany({ where: { id: { in: uids } } });
      await owner.branch.deleteMany({ where });
      await owner.company.deleteMany({ where: { id: { in: cids } } });
    },

    async mkUser(name: string, role: string, opts: { company?: string; branchId?: string } = {}) {
      const u = await owner.user.create({ data: { email: email(name), fullName: name, passwordHash: await passwords.hash(PASSWORD) } });
      await owner.userRoleAssignment.create({ data: { userId: u.id, roleId: h.roles.get(role)!, companyId: opts.company ?? h.A, branchId: opts.branchId ?? null } });
      h.ids[name] = u.id;
      return u.id;
    },

    /** Companies, branches and the app; call from beforeAll. */
    async init() {
      // The shared development database server is busy with other suites; the first connection is occasionally dropped.
      for (let attempt = 1; ; attempt++) {
        try { await owner.$queryRaw`SELECT 1`; break; } catch (e) { if (attempt >= 8) throw e; await new Promise((r) => setTimeout(r, 1500 * attempt)); }
      }
      await h.cleanup();
      h.roles = await seedPermissionsAndRoles(owner);
      h.A = (await owner.company.create({ data: { name: `CrmTest ${tag} A`, timezone: 'Asia/Colombo' } })).id;
      h.B = (await owner.company.create({ data: { name: `CrmTest ${tag} B`, timezone: 'Asia/Colombo' } })).id;
      h.ids.hq = (await owner.branch.create({ data: { companyId: h.A, code: 'HQ', name: 'Head Office' } })).id;
      h.ids.br2 = (await owner.branch.create({ data: { companyId: h.A, code: 'BR2', name: 'Second Branch' } })).id;
      h.ids.brB = (await owner.branch.create({ data: { companyId: h.B, code: 'HQ', name: 'B Head Office' } })).id;
    },

    async boot() {
      const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
      h.app = mod.createNestApplication();
      configureApp(h.app, ['http://localhost:3000']);
      await h.app.init();
    },

    async close() {
      await h.cleanup();
      await h.app.close();
      await owner.$disconnect();
    },

    async as(who: string) {
      const agent = request.agent(h.app.getHttpServer());
      const res = await agent.post('/api/v1/auth/login').send({ email: email(who), password: PASSWORD });
      expect(res.status).toBe(200);
      const csrf = /(?:^|; )erp_csrf=([^;]*)/.exec((res.headers["set-cookie"] as unknown as string[]).join("; "))![1]!;
      return {
        get: (u: string) => agent.get(`/api/v1${u}`),
        post: (u: string, b: object = {}) => agent.post(`/api/v1${u}`).set('x-csrf-token', csrf).send(b),
        patch: (u: string, b: object) => agent.patch(`/api/v1${u}`).set('x-csrf-token', csrf).send(b),
        put: (u: string, b: object) => agent.put(`/api/v1${u}`).set('x-csrf-token', csrf).send(b),
        del: (u: string) => agent.delete(`/api/v1${u}`).set('x-csrf-token', csrf),
        upload: (data: Buffer, filename: string, fields: Record<string, string>) => {
          let r = agent.post('/api/v1/documents').set('x-csrf-token', csrf);
          for (const [k, v] of Object.entries(fields)) r = r.field(k, v);
          return r.attach('file', data, { filename, contentType: 'application/octet-stream' });
        },
      };
    },
  };
  return h;
}

export type Client = Awaited<ReturnType<ReturnType<typeof crmHarness>['as']>>;
