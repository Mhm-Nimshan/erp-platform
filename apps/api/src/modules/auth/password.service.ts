import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { argon2id, argon2Verify } from 'hash-wasm';

/**
 * Argon2id with OWASP-minimum parameters (19 MiB, t=2, p=1). Tune on target hardware before production.
 *
 * Uses hash-wasm (WebAssembly) instead of the native `argon2` addon: the addon ships a prebuilt binary that needs
 * glibc 2.34+, which shared cPanel hosts (CloudLinux / AlmaLinux 8) do not have, so the API crashed on start.
 * Output is the standard PHC string ($argon2id$v=19$m=19456,t=2,p=1$salt$hash), so hashes created by the old addon
 * still verify and new ones can be read by any Argon2 library.
 */
const OPTIONS = { parallelism: 1, iterations: 2, memorySize: 19_456, hashLength: 32, outputType: 'encoded' } as const;

@Injectable()
export class PasswordService {
  private dummyHash?: Promise<string>;

  hash(password: string): Promise<string> {
    return argon2id({ ...OPTIONS, password, salt: randomBytes(16) });
  }

  async verify(hash: string, password: string): Promise<boolean> {
    try {
      return await argon2Verify({ password, hash });
    } catch {
      return false;
    }
  }

  /** Burns the same time as a real verification so unknown emails are not distinguishable by latency. */
  async verifyDummy(password: string): Promise<void> {
    this.dummyHash ??= this.hash('dummy-password-for-timing');
    await this.verify(await this.dummyHash, password);
  }
}
