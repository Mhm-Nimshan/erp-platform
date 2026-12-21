import { TtlCache } from './ttl-cache';

describe('TtlCache', () => {
  afterEach(() => jest.useRealTimers());

  it('caches loaded values until they expire', async () => {
    jest.useFakeTimers();
    const cache = new TtlCache<number>(1000);
    const loader = jest.fn().mockResolvedValue(1);
    expect(await cache.getOrLoad('k', loader)).toBe(1);
    expect(await cache.getOrLoad('k', loader)).toBe(1);
    expect(loader).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(1001);
    await cache.getOrLoad('k', loader);
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it('shares one in-flight load between concurrent callers', async () => {
    const cache = new TtlCache<string>(1000);
    let resolve!: (v: string) => void;
    const loader = jest.fn(() => new Promise<string>((r) => (resolve = r)));
    const a = cache.getOrLoad('k', loader);
    const b = cache.getOrLoad('k', loader);
    resolve('v');
    expect(await Promise.all([a, b])).toEqual(['v', 'v']);
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('never stores a result whose load started before an invalidation', async () => {
    const cache = new TtlCache<string>(1000);
    let resolve!: (v: string) => void;
    const slow = cache.getOrLoad('k', () => new Promise<string>((r) => (resolve = r)));
    cache.clear();
    resolve('stale');
    expect(await slow).toBe('stale');
    expect(cache.get('k')).toBeUndefined();
  });

  it('does not cache failures', async () => {
    const cache = new TtlCache<number>(1000);
    await expect(cache.getOrLoad('k', () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    expect(await cache.getOrLoad('k', () => Promise.resolve(2))).toBe(2);
  });

  it('evicts the least recently used entry beyond the size bound', () => {
    const cache = new TtlCache<number>(10_000, 2);
    cache.set('a', 1);
    cache.set('b', 2);
    cache.get('a'); // a is now most recent
    cache.set('c', 3);
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBe(1);
    expect(cache.get('c')).toBe(3);
  });

  it('is a pass-through when the TTL is 0', async () => {
    const cache = new TtlCache<number>(0);
    const loader = jest.fn().mockResolvedValue(1);
    await cache.getOrLoad('k', loader);
    await cache.getOrLoad('k', loader);
    expect(loader).toHaveBeenCalledTimes(2);
  });
});
