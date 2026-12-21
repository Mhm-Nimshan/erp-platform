import { Injectable } from '@nestjs/common';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { PageQueryDto, pageArgs, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { notFound } from '../rbac/guards';
import { DEFAULT_TEMPLATES, escapeHtml, NOTIFICATION_TYPES, renderTemplate } from './templates';

export interface NotifyInput {
  companyId: string;
  userId: string;
  type: string;
  vars?: Record<string, unknown>;
  /** Machine readable payload for deep links, e.g. { instanceId }. */
  data?: Record<string, unknown>;
}

type Channel = 'in_app' | 'email';

@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Creates the in-app notification and queues the email (outbox row) inside the CALLER's transaction, so the
   * business change and its notification commit or roll back together. Nothing is sent here: the dispatcher
   * delivers pending emails after commit.
   */
  async notifyInTx(tx: Prisma.TransactionClient, input: NotifyInput): Promise<void> {
    const type = input.type;
    const defaults = DEFAULT_TEMPLATES[type];
    if (!defaults) throw new Error(`Unknown notification type "${type}"`);

    const [override, prefs, user] = await Promise.all([
      tx.notificationTemplate.findUnique({ where: { companyId_type: { companyId: input.companyId, type } } }),
      tx.notificationPreference.findMany({ where: { userId: input.userId, companyId: input.companyId, type: { in: [type, '*'] } } }),
      tx.user.findUnique({ where: { id: input.userId }, select: { email: true, status: true } }),
    ]);
    if (!user || user.status !== 'active') return;

    const wants = (channel: Channel): boolean => {
      const specific = prefs.find((p) => p.type === type && p.channel === channel);
      const general = prefs.find((p) => p.type === '*' && p.channel === channel);
      return (specific ?? general)?.enabled ?? true; // opt-out model
    };
    const inApp = wants('in_app');
    const email = wants('email');
    if (!inApp && !email) return;

    const tpl = override ?? defaults;
    const vars = input.vars ?? {};
    const title = renderTemplate(tpl.title, vars);
    const body = renderTemplate(tpl.body, vars);
    const subject = renderTemplate(override?.emailSubject ?? defaults.emailSubject ?? tpl.title, vars);

    const n = await tx.notification.create({
      data: {
        companyId: input.companyId, userId: input.userId, type, title, body, inApp,
        data: (input.data ?? undefined) as Prisma.InputJsonValue | undefined,
      },
    });
    if (email) {
      await tx.notificationDelivery.create({
        data: {
          notificationId: n.id, companyId: input.companyId, toAddress: user.email, subject,
          bodyText: body, bodyHtml: `<p>${escapeHtml(body).replace(/\n/g, '<br>')}</p>`,
        },
      });
    }
  }

  // ----------------------------------------------------------------------- inbox

  private view(n: { id: string; type: string; title: string; body: string; data: unknown; readAt: Date | null; createdAt: Date }) {
    return { id: n.id, type: n.type, title: n.title, body: n.body, data: n.data, read: n.readAt !== null, readAt: n.readAt, createdAt: n.createdAt };
  }

  async list(ctx: RequestContext, q: PageQueryDto & { unread?: boolean }) {
    const where: Prisma.NotificationWhereInput = {
      userId: ctx.userId, companyId: ctx.companyId, inApp: true, ...(q.unread ? { readAt: null } : {}),
    };
    return this.prisma.withTenantRead(toTenant(ctx), async (db) => {
      const [items, total] = await Promise.all([
        db.notification.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], ...pageArgs(q) }),
        db.notification.count({ where }),
      ]);
      return toPage(items.map((n) => this.view(n)), total, q);
    });
  }

  unreadCount(ctx: RequestContext): Promise<{ unread: number }> {
    return this.prisma.withTenantRead(toTenant(ctx), async (db) => ({
      unread: await db.notification.count({ where: { userId: ctx.userId, companyId: ctx.companyId, inApp: true, readAt: null } }),
    }));
  }

  /** Users can only mark their own notifications; other users' ids are indistinguishable from missing (404). */
  async markRead(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const res = await tx.notification.updateMany({ where: { id, userId: ctx.userId, companyId: ctx.companyId, readAt: null }, data: { readAt: new Date() } });
      const n = await tx.notification.findFirst({ where: { id, userId: ctx.userId, companyId: ctx.companyId } });
      if (!n) throw notFound('Notification');
      return { ...this.view(n), changed: res.count > 0 };
    });
  }

  markAllRead(ctx: RequestContext): Promise<{ updated: number }> {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const r = await tx.notification.updateMany({
        where: { userId: ctx.userId, companyId: ctx.companyId, inApp: true, readAt: null },
        data: { readAt: new Date() },
      });
      return { updated: r.count };
    });
  }

  // ----------------------------------------------------------------- preferences

  async preferences(ctx: RequestContext) {
    const rows = await this.prisma.withTenant(toTenant(ctx), (tx) =>
      tx.notificationPreference.findMany({ where: { userId: ctx.userId, companyId: ctx.companyId }, orderBy: [{ type: 'asc' }, { channel: 'asc' }] }),
    );
    return { knownTypes: NOTIFICATION_TYPES, preferences: rows.map((r) => ({ type: r.type, channel: r.channel, enabled: r.enabled })) };
  }

  async setPreference(ctx: RequestContext, p: { type: string; channel: Channel; enabled: boolean }) {
    if (p.type !== '*' && !DEFAULT_TEMPLATES[p.type]) {
      throw new BusinessRuleException('UNKNOWN_NOTIFICATION_TYPE', `Unknown notification type "${p.type}"`, 422);
    }
    await this.prisma.withTenant(toTenant(ctx), (tx) =>
      tx.notificationPreference.upsert({
        where: { userId_companyId_type_channel: { userId: ctx.userId, companyId: ctx.companyId, type: p.type, channel: p.channel } },
        update: { enabled: p.enabled },
        create: { userId: ctx.userId, companyId: ctx.companyId, type: p.type, channel: p.channel, enabled: p.enabled },
      }),
    );
    return this.preferences(ctx);
  }

  // -------------------------------------------------------------------- templates

  async listTemplates(ctx: RequestContext) {
    const overrides = await this.prisma.withTenant(toTenant(ctx), (tx) => tx.notificationTemplate.findMany());
    return NOTIFICATION_TYPES.map((type) => {
      const o = overrides.find((x) => x.type === type);
      const d = DEFAULT_TEMPLATES[type]!;
      return { type, customized: !!o, title: o?.title ?? d.title, body: o?.body ?? d.body, emailSubject: o?.emailSubject ?? d.emailSubject ?? null };
    });
  }

  async upsertTemplate(ctx: RequestContext, type: string, dto: { title: string; body: string; emailSubject?: string }) {
    if (!DEFAULT_TEMPLATES[type]) throw notFound('Notification type');
    await this.prisma.withTenant(toTenant(ctx), (tx) =>
      tx.notificationTemplate.upsert({
        where: { companyId_type: { companyId: ctx.companyId, type } },
        update: { title: dto.title, body: dto.body, emailSubject: dto.emailSubject ?? null },
        create: { companyId: ctx.companyId, type, title: dto.title, body: dto.body, emailSubject: dto.emailSubject ?? null },
      }),
    );
    return (await this.listTemplates(ctx)).find((t) => t.type === type)!;
  }

  async resetTemplate(ctx: RequestContext, type: string) {
    if (!DEFAULT_TEMPLATES[type]) throw notFound('Notification type');
    await this.prisma.withTenant(toTenant(ctx), (tx) => tx.notificationTemplate.deleteMany({ where: { companyId: ctx.companyId, type } }));
    return (await this.listTemplates(ctx)).find((t) => t.type === type)!;
  }
}
