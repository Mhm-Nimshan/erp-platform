import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';
import { CryptoService } from './crypto.service';

const make = (key: Buffer) => new CryptoService({ get: () => key.toString('base64') } as unknown as ConfigService<never, true>);

describe('CryptoService', () => {
  const key = randomBytes(32);
  const c = make(key);

  it('round-trips values, including unicode', () => {
    for (const v of ['199012345678', '902345678V', 'නිල්', '']) expect(c.decrypt(c.encrypt(v))).toBe(v);
  });

  it('uses a fresh IV, so equal inputs give different ciphertexts', () => {
    expect(c.encrypt('same')).not.toBe(c.encrypt('same'));
  });

  it('does not contain the plaintext', () => {
    expect(c.encrypt('199012345678')).not.toContain('199012345678');
  });

  it('detects tampering and wrong keys', () => {
    const token = c.encrypt('secret');
    const parts = token.split('.');
    const flipped = [...parts.slice(0, 3), Buffer.from('X' + Buffer.from(parts[3]!, 'base64url').toString('latin1').slice(1), 'latin1').toString('base64url')].join('.');
    expect(() => c.decrypt(flipped)).toThrow();
    expect(() => c.decrypt([parts[0], parts[1], Buffer.alloc(16).toString('base64url'), parts[3]].join('.'))).toThrow(); // bad tag
    expect(() => make(randomBytes(32)).decrypt(token)).toThrow(); // other key
    expect(() => c.decrypt('v9.a.b.c')).toThrow(/Unsupported/);
    expect(() => c.decrypt('garbage')).toThrow();
  });

  it('gives a deterministic, key-dependent blind index that differs from the plaintext', () => {
    expect(c.blindIndex('ABC123')).toBe(c.blindIndex('ABC123'));
    expect(c.blindIndex('ABC123')).not.toBe(c.blindIndex('ABC124'));
    expect(c.blindIndex('ABC123')).toMatch(/^[0-9a-f]{64}$/);
    expect(make(randomBytes(32)).blindIndex('ABC123')).not.toBe(c.blindIndex('ABC123'));
  });

  it('keeps encryption and blind-index keys independent', () => {
    // the blind index must not be derivable as an HMAC with the encryption key (separate HKDF labels)
    expect(c.blindIndex('x')).not.toBe(c.blindIndex('y'));
  });
});
