import { ForbiddenException, HttpException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import type { Env } from '../../config/env';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { RbacService } from '../rbac/rbac.service';
import { PasswordService } from './password.service';
import { TokenService } from './token.service';

export interface ClientMeta {
  ip?: string;
  userAgent?: string;
  correlationId?: string;
}

export interface IssuedTokens {
  access: string;
  refresh: string;
  csrf: string;
}

const INVALID = 'Invalid credentials';

@Injectable()
export class AuthService {
  private readonly maxAttempts: number;
  private readonly refreshTtlMs: number;
  private readonly refreshAbsoluteMs: number;

  constructor(
    config: ConfigService<Env, true>,
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly rbac: RbacService,
    private readonly audit: AuditService,
  ) {
    this.maxAttempts = config.get('LOGIN_MAX_ATTEMPTS', { infer: true });
    this.refreshTtlMs = config.get('REFRESH_TTL_DAYS', { infer: true }) * 86_400_000;
    this.refreshAbsoluteMs = config.get('REFRESH_ABSOLUTE_DAYS', { infer: true }) * 86_400_000;
  }

  // ------------------------------------------------------------------ login

  async login(
    input: { email: string; password: string; companyId?: string },
    meta: ClientMeta,
  ): Promise<{ tokens: IssuedTokens; profile: Awaited<ReturnType<AuthService['profile']>> }> {
    const email = input.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });

    if (!user) {
      await this.passwords.verifyDummy(input.password);
      await this.auditPlatform('login_failed', meta, { reason: 'unknown_user' });
      throw new UnauthorizedException(INVALID);
    }

    const locked = user.lockedUntil !== null && user.lockedUntil > new Date();
    if (locked || user.status !== 'active') {
      await this.passwords.verifyDummy(input.password); // keep timing uniform; never reveal lock/disabled state
      await this.auditPlatform('login_failed', meta, { reason: locked ? 'locked' : 'disabled' }, user.id);
      throw new UnauthorizedException(INVALID);
    }

    if (!(await this.passwords.verify(user.passwordHash, input.password))) {
      const updated = await this.prisma.user.update({
        where: { id: user.id },
        data: { failedAttempts: { increment: 1 } },
      });
      if (updated.failedAttempts >= this.maxAttempts) {
        // exponential lockout: 1, 2, 4 ... minutes, capped at 60
        const minutes = Math.min(60, 2 ** (updated.failedAttempts - this.maxAttempts));
        await this.prisma.user.update({
          where: { id: user.id },
          data: { lockedUntil: new Date(Date.now() + minutes * 60_000) },
        });
      }
      await this.auditPlatform('login_failed', meta, { reason: 'bad_password' }, user.id);
      throw new UnauthorizedException(INVALID);
    }

    const companies = await this.rbac.listCompanies(user.id);
    if (companies.length === 0) {
      await this.auditPlatform('login_denied', meta, { reason: 'no_company_access' }, user.id);
      throw new ForbiddenException({ code: 'NO_COMPANY_ACCESS', message: 'No company access has been granted' });
    }
    const active = input.companyId ?? companies[0]!.id;
    if (!companies.some((c) => c.id === active)) {
      throw new ForbiddenException({ code: 'NO_COMPANY_ACCESS', message: 'No access to the requested company' });
    }

    await this.prisma.user.update({ where: { id: user.id }, data: { failedAttempts: 0, lockedUntil: null } });
    const now = Date.now();
    const tokens = await this.createSession({
      userId: user.id,
      companyId: active,
      familyId: randomUUID(),
      absoluteExpiresAt: new Date(now + this.refreshAbsoluteMs),
      meta,
    });
    await this.audit.record({
      companyId: active, userId: user.id, module: 'auth', action: 'login', entityType: 'user',
      entityId: user.id, ip: meta.ip, correlationId: meta.correlationId,
    });
    return { tokens, profile: await this.profile(user.id, active) };
  }

  // ---------------------------------------------------------------- refresh

  /** Rotates the refresh token. Presenting an already-used token revokes the whole token family. */
  async refresh(refreshToken: string | undefined, meta: ClientMeta): Promise<IssuedTokens> {
    const parsed = this.tokens.parseRefreshToken(refreshToken);
    if (!parsed) throw new UnauthorizedException('Invalid session');

    const session = await this.prisma.userSession.findUnique({
      where: { id: parsed.sessionId },
      include: { user: true },
    });
    if (!session || !this.tokens.hashMatches(session.refreshHash, parsed.secret)) {
      throw new UnauthorizedException('Invalid session');
    }

    if (session.revokedAt) {
      await this.revokeFamily(session.familyId);
      await this.auditPlatform('refresh_reuse_detected', meta, { familyId: session.familyId }, session.userId);
      throw new UnauthorizedException('Invalid session');
    }
    const now = new Date();
    if (session.expiresAt < now || session.absoluteExpiresAt < now || session.user.status !== 'active') {
      throw new UnauthorizedException('Session expired');
    }

    // Atomic claim: only one concurrent request can revoke-and-rotate; the loser is treated as reuse.
    const claimed = await this.prisma.userSession.updateMany({
      where: { id: session.id, revokedAt: null },
      data: { revokedAt: now },
    });
    if (claimed.count === 0) {
      await this.revokeFamily(session.familyId);
      throw new UnauthorizedException('Invalid session');
    }

    return this.createSession({
      userId: session.userId,
      companyId: session.companyId,
      familyId: session.familyId,
      absoluteExpiresAt: session.absoluteExpiresAt,
      meta,
    });
  }

  // ----------------------------------------------------------------- logout

  /** Revokes the session family identified by the refresh token. Idempotent; never throws on unknown tokens. */
  async logout(refreshToken: string | undefined, meta: ClientMeta): Promise<void> {
    const parsed = this.tokens.parseRefreshToken(refreshToken);
    if (!parsed) return;
    const session = await this.prisma.userSession.findUnique({ where: { id: parsed.sessionId } });
    if (!session || !this.tokens.hashMatches(session.refreshHash, parsed.secret)) return;
    await this.revokeFamily(session.familyId);
    if (session.companyId) {
      await this.audit.record({
        companyId: session.companyId, userId: session.userId, module: 'auth', action: 'logout',
        entityType: 'session', entityId: session.id, ip: meta.ip, correlationId: meta.correlationId,
      });
    }
  }

  // --------------------------------------------------------- company switch

  async switchCompany(userId: string, sessionId: string, companyId: string, meta: ClientMeta) {
    if (!(await this.rbac.hasCompanyAccess(userId, companyId))) {
      // 403 with the same message whether the company exists or not
      throw new ForbiddenException({ code: 'NO_COMPANY_ACCESS', message: 'No access to the requested company' });
    }
    await this.prisma.userSession.update({ where: { id: sessionId }, data: { companyId } });
    await this.audit.record({
      companyId, userId, module: 'auth', action: 'switch_company', entityType: 'session',
      entityId: sessionId, ip: meta.ip, correlationId: meta.correlationId,
    });
    return this.profile(userId, companyId);
  }

  // --------------------------------------------------------------- sessions

  async listSessions(userId: string, currentSessionId: string) {
    const rows = await this.prisma.userSession.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { lastUsedAt: 'desc' },
    });
    return rows.map((s) => ({
      id: s.id, ip: s.ip, userAgent: s.userAgent, createdAt: s.createdAt, lastUsedAt: s.lastUsedAt,
      current: s.id === currentSessionId,
    }));
  }

  /** Revokes one of the caller's own sessions (and its refresh chain). */
  async revokeOwnSession(userId: string, sessionId: string): Promise<void> {
    const s = await this.prisma.userSession.findFirst({ where: { id: sessionId, userId } });
    if (!s) throw new HttpException({ code: 'NOT_FOUND', message: 'Session not found' }, 404);
    await this.revokeFamily(s.familyId);
  }

  // ---------------------------------------------------------------- helpers

  async profile(userId: string, companyId: string) {
    const [user, companies, access] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({ where: { id: userId } }),
      this.rbac.listCompanies(userId),
      this.rbac.loadAccess(userId, companyId),
    ]);
    return {
      user: { id: user.id, email: user.email, fullName: user.fullName, mfaEnabled: user.mfaEnabled },
      companies,
      activeCompanyId: companyId,
      permissions: [...access.permissions].sort(),
      branchIds: access.branchIds,
    };
  }

  private async createSession(p: {
    userId: string;
    companyId: string | null;
    familyId: string;
    absoluteExpiresAt: Date;
    meta: ClientMeta;
  }): Promise<IssuedTokens> {
    const id = randomUUID();
    const refresh = this.tokens.newRefreshToken(id);
    const expiresAt = new Date(Math.min(Date.now() + this.refreshTtlMs, p.absoluteExpiresAt.getTime()));
    await this.prisma.userSession.create({
      data: {
        id, userId: p.userId, familyId: p.familyId, refreshHash: refresh.hash, companyId: p.companyId,
        expiresAt, absoluteExpiresAt: p.absoluteExpiresAt, ip: p.meta.ip, userAgent: p.meta.userAgent?.slice(0, 300),
      },
    });
    return { access: await this.tokens.signAccess(p.userId, id), refresh: refresh.token, csrf: this.tokens.newCsrfToken() };
  }

  private async revokeFamily(familyId: string): Promise<void> {
    await this.prisma.userSession.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  private auditPlatform(action: string, meta: ClientMeta, after: unknown, userId?: string): Promise<void> {
    return this.audit.record({
      companyId: null, userId: userId ?? null, module: 'auth', action, entityType: 'session',
      after, ip: meta.ip, correlationId: meta.correlationId,
    });
  }
}
