import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { jwtVerify, SignJWT } from 'jose';
import type { Env } from '../../config/env';

const ISSUER = 'erp-api';
const AUDIENCE = 'erp-web';

export interface AccessClaims {
  sub: string;
  sid: string;
}

@Injectable()
export class TokenService {
  private readonly key: Uint8Array;
  private readonly accessTtl: number;

  constructor(config: ConfigService<Env, true>) {
    this.key = new TextEncoder().encode(config.get('JWT_ACCESS_SECRET', { infer: true }));
    this.accessTtl = config.get('ACCESS_TTL_SECONDS', { infer: true });
  }

  /** Short-lived access token. Carries identity and session only; permissions are resolved server-side. */
  signAccess(userId: string, sessionId: string): Promise<string> {
    return new SignJWT({ sid: sessionId })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(userId)
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(`${this.accessTtl}s`)
      .sign(this.key);
  }

  async verifyAccess(token: string): Promise<AccessClaims> {
    const { payload } = await jwtVerify(token, this.key, {
      issuer: ISSUER,
      audience: AUDIENCE,
      algorithms: ['HS256'],
    });
    if (typeof payload.sub !== 'string' || typeof payload.sid !== 'string') throw new Error('Malformed token');
    return { sub: payload.sub, sid: payload.sid };
  }

  /** Opaque refresh token `<sessionId>.<secret>`; only a hash of the secret is stored. */
  newRefreshToken(sessionId: string): { token: string; hash: string } {
    const secret = randomBytes(32).toString('base64url');
    return { token: `${sessionId}.${secret}`, hash: this.hash(secret) };
  }

  parseRefreshToken(token: string | undefined): { sessionId: string; secret: string } | null {
    if (!token) return null;
    const i = token.indexOf('.');
    if (i < 1 || i === token.length - 1) return null;
    return { sessionId: token.slice(0, i), secret: token.slice(i + 1) };
  }

  hash(secret: string): string {
    return createHash('sha256').update(secret).digest('hex');
  }

  hashMatches(storedHash: string, secret: string): boolean {
    const a = Buffer.from(storedHash, 'hex');
    const b = Buffer.from(this.hash(secret), 'hex');
    return a.length === b.length && timingSafeEqual(a, b);
  }

  newCsrfToken(): string {
    return randomBytes(24).toString('base64url');
  }
}
