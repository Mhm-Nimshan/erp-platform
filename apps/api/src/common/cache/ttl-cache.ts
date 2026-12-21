/**
 * Small in-process cache with a time to live, a size bound (least recently used entries are evicted first) and
 * single-flight loading: concurrent misses for the same key share one loader call instead of stampeding the database.
 *
 * Invalidation is generation based: `clear()` / `delete()` bump the generation, and a load that started before the
 * bump never writes its (possibly stale) result back. A TTL of 0 disables caching entirely (every call loads).
 *
 * The cache lives in one process. When the API runs as several instances, an invalidation only reaches the instance
 * that made the change; the others converge within the TTL, so keep TTLs short for anything security related.
 */
export class TtlCache<V> {
  private readonly entries = new Map<string, { value: V; expiresAt: number }>();
  private readonly inflight = new Map<string, Promise<V>>();
  private generation = 0;

  constructor(
    private readonly ttlMs: number,
    private readonly maxEntries = 1000,
  ) {}

  get enabled(): boolean {
    return this.ttlMs > 0;
  }

  get(key: string): V | undefined {
    const e = this.entries.get(key);
    if (!e) return undefined;
    if (e.expiresAt <= Date.now()) {
      this.entries.delete(key);
      return undefined;
    }
    // Re-insert to mark as most recently used (Map keeps insertion order).
    this.entries.delete(key);
    this.entries.set(key, e);
    return e.value;
  }

  set(key: string, value: V): void {
    if (!this.enabled) return;
    this.entries.delete(key);
    this.entries.set(key, { value, expiresAt: Date.now() + this.ttlMs });
    while (this.entries.size > this.maxEntries) {
      this.entries.delete(this.entries.keys().next().value as string);
    }
  }

  /** Returns the cached value, or runs `loader` once (shared by concurrent callers) and caches its result. */
  getOrLoad(key: string, loader: () => Promise<V>): Promise<V> {
    if (!this.enabled) return loader();
    const hit = this.get(key);
    if (hit !== undefined) return Promise.resolve(hit);
    const pending = this.inflight.get(key);
    if (pending) return pending;

    const startedAt = this.generation;
    const p: Promise<V> = loader()
      .then((value) => {
        if (startedAt === this.generation) this.set(key, value);
        return value;
      })
      .finally(() => {
        if (this.inflight.get(key) === p) this.inflight.delete(key);
      });
    this.inflight.set(key, p);
    return p;
  }

  delete(key: string): void {
    this.generation++;
    this.entries.delete(key);
    this.inflight.delete(key);
  }

  clear(): void {
    this.generation++;
    this.entries.clear();
    this.inflight.clear();
  }

  get size(): number {
    return this.entries.size;
  }
}

/** Reads a non-negative integer number of seconds from the environment (caches are off under NODE_ENV=test by default). */
export function cacheTtlMs(envName: string, defaultSeconds: number): number {
  const raw = process.env[envName];
  if (raw !== undefined && raw !== '') {
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n * 1000) : defaultSeconds * 1000;
  }
  return process.env.NODE_ENV === 'test' ? 0 : defaultSeconds * 1000;
}
