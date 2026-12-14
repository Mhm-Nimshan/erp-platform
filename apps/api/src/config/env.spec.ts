import { validateEnv } from './env';

const valid = {
  APP_URL: 'http://localhost:3000',
  CORS_ORIGINS: 'http://localhost:3000',
  DATABASE_URL: 'mysql://u:p@localhost:3306/erp',
  REDIS_URL: 'redis://localhost:6380',
  JWT_ACCESS_SECRET: 'x'.repeat(32),
  ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
};

describe('validateEnv', () => {
  it('accepts a complete configuration and applies defaults', () => {
    const env = validateEnv(valid);
    expect(env.API_PORT).toBe(3001);
    expect(env.NODE_ENV).toBe('development');
  });
  it('rejects a short JWT secret and lists the problem', () => {
    expect(() => validateEnv({ ...valid, JWT_ACCESS_SECRET: 'short' })).toThrow(/JWT_ACCESS_SECRET/);
  });
  it('requires a 32-byte base64 encryption key', () => {
    expect(() => validateEnv({ ...valid, ENCRYPTION_KEY: 'too-short' })).toThrow(/ENCRYPTION_KEY/);
    expect(() => validateEnv({ ...valid, ENCRYPTION_KEY: Buffer.alloc(16).toString('base64') })).toThrow(/ENCRYPTION_KEY/);
  });
  it('rejects a non-MySQL database url', () => {
    expect(() => validateEnv({ ...valid, DATABASE_URL: 'postgresql://u:p@localhost:5432/erp' })).toThrow(/DATABASE_URL/);
  });
  it('treats Redis as optional', () => {
    const withoutRedis = Object.fromEntries(Object.entries(valid).filter(([k]) => k !== 'REDIS_URL'));
    expect(validateEnv(withoutRedis).REDIS_URL).toBeUndefined();
  });
  it('rejects missing variables', () => {
    expect(() => validateEnv({})).toThrow(/DATABASE_URL/);
  });
});
