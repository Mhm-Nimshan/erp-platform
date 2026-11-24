import { Global, Injectable, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto';
import type { Env } from '../../config/env';

const VERSION = 'v1';

/**
 * Application-level encryption for sensitive personal data (national IDs, later bank accounts).
 * - AES-256-GCM with a random 96-bit IV per value; the auth tag makes tampering detectable.
 * - Separate keys for encryption and for the blind index, both derived from ENCRYPTION_KEY with HKDF.
 * - The blind index (HMAC-SHA256 of the normalised value) lets us enforce uniqueness and look values up without
 *   storing them in clear. Rotating ENCRYPTION_KEY requires re-encrypting stored values (a future key-id scheme
 *   would allow gradual rotation; the "v1" prefix reserves room for that).
 */
@Injectable()
export class CryptoService {
  private readonly encKey: Buffer;
  private readonly macKey: Buffer;

  constructor(config: ConfigService<Env, true>) {
    const master = Buffer.from(config.get('ENCRYPTION_KEY', { infer: true }), 'base64');
    this.encKey = Buffer.from(hkdfSync('sha256', master, Buffer.alloc(0), 'erp:encrypt:v1', 32));
    this.macKey = Buffer.from(hkdfSync('sha256', master, Buffer.alloc(0), 'erp:blind-index:v1', 32));
  }

  encrypt(plaintext: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.encKey, iv);
    const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    return [VERSION, iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), ct.toString('base64url')].join('.');
  }

  /** Throws if the value was altered or encrypted under a different key. */
  decrypt(token: string): string {
    const [v, iv, tag, ct] = token.split('.');
    if (v !== VERSION || !iv || !tag || ct === undefined) throw new Error('Unsupported ciphertext format');
    const decipher = createDecipheriv('aes-256-gcm', this.encKey, Buffer.from(iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(ct, 'base64url')), decipher.final()]).toString('utf8');
  }

  blindIndex(normalised: string): string {
    return createHmac('sha256', this.macKey).update(normalised).digest('hex');
  }
}

@Global()
@Module({ providers: [CryptoService], exports: [CryptoService] })
export class CryptoModule {}
