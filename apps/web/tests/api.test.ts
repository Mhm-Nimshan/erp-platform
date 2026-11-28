import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api, apiRequest, buildUrl, errorMessage, readCsrfToken, setUnauthorizedHandler } from '@/lib/api';
import { envelope, errorEnvelope, routeFetch } from './utils';

describe('API client', () => {
  beforeEach(() => {
    document.cookie = 'erp_csrf=token-abc; path=/';
  });
  afterEach(() => {
    document.cookie = 'erp_csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
    setUnauthorizedHandler(null);
  });

  it('unwraps the success envelope into data, meta and message', async () => {
    const { fn } = routeFetch({
      'GET /api/v1/employees': () => envelope([{ id: '1' }], { meta: { page: 1, pageSize: 25, total: 1, totalPages: 1 } }),
    });
    vi.stubGlobal('fetch', fn);
    const r = await apiRequest<{ id: string }[]>('/employees');
    expect(r.data).toEqual([{ id: '1' }]);
    expect(r.meta).toMatchObject({ total: 1 });
    expect(r.message).toBe('OK');
  });

  it('always sends credentials and never stores tokens in web storage', async () => {
    const { fn, calls } = routeFetch({ 'GET /api/v1/auth/me': () => envelope({ user: {} }) });
    vi.stubGlobal('fetch', fn);
    await api.get('/auth/me');
    expect(calls[0]!.init.credentials).toBe('include');
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('adds the CSRF header from the erp_csrf cookie on mutating requests only', async () => {
    const { fn, calls } = routeFetch({
      'GET /api/v1/x': () => envelope(null),
      'POST /api/v1/x': () => envelope(null),
      'PATCH /api/v1/x': () => envelope(null),
      'PUT /api/v1/x': () => envelope(null),
      'DELETE /api/v1/x': () => envelope(null),
    });
    vi.stubGlobal('fetch', fn);
    await api.get('/x');
    await api.post('/x', { a: 1 });
    await api.patch('/x', {});
    await api.put('/x', {});
    await api.delete('/x');
    const header = (i: number) => (calls[i]!.init.headers as Record<string, string>)['X-CSRF-Token'];
    expect(header(0)).toBeUndefined();
    for (const i of [1, 2, 3, 4]) expect(header(i)).toBe('token-abc');
  });

  it('reads the __Host- prefixed CSRF cookie used over HTTPS', () => {
    expect(readCsrfToken('a=1; __Host-erp_csrf=secure-token; b=2')).toBe('secure-token');
    expect(readCsrfToken('__Host-erp_csrf=stale-token; erp_csrf=http-token')).toBe('http-token');
    expect(readCsrfToken('a=1')).toBeUndefined();
  });

  it('serialises JSON bodies and leaves FormData alone', async () => {
    const { fn, calls } = routeFetch({ 'POST /api/v1/x': () => envelope(null), 'POST /api/v1/documents': () => envelope(null) });
    vi.stubGlobal('fetch', fn);
    await api.post('/x', { hello: 'world' });
    expect(calls[0]!.init.body).toBe('{"hello":"world"}');
    expect((calls[0]!.init.headers as Record<string, string>)['Content-Type']).toBe('application/json');
    const form = new FormData();
    form.append('ownerType', 'employee');
    await api.upload('/documents', form);
    expect(calls[1]!.init.body).toBe(form);
    expect((calls[1]!.init.headers as Record<string, string>)['Content-Type']).toBeUndefined();
  });

  it('drops empty query values when building URLs', () => {
    expect(buildUrl('/employees', { page: 2, q: '', status: undefined, sort: '-hireDate' })).toBe('/api/v1/employees?page=2&sort=-hireDate');
    expect(buildUrl('/employees')).toBe('/api/v1/employees');
  });

  it('maps validation details to field errors', async () => {
    const { fn } = routeFetch({
      'POST /api/v1/employees': () => errorEnvelope(400, 'VALIDATION_ERROR', 'Validation failed', [
        { field: 'workEmail', message: 'must be a valid email' },
        { field: 'workEmail', message: 'second message ignored' },
        { field: 'phone', message: 'invalid phone' },
        { message: 'no field' },
      ]),
    });
    vi.stubGlobal('fetch', fn);
    const err = await api.post('/employees', {}).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    const e = err as ApiError;
    expect(e.status).toBe(400);
    expect(e.code).toBe('VALIDATION_ERROR');
    expect(e.fieldErrors()).toEqual({ workEmail: 'must be a valid email', phone: 'invalid phone' });
    expect(e.unexpected).toBe(false);
  });

  it('shows the correlation id on unexpected errors but not on expected ones', async () => {
    const { fn } = routeFetch({
      'GET /api/v1/boom': () => errorEnvelope(500, 'INTERNAL_ERROR', 'An unexpected error occurred', [], 'corr-xyz'),
      'GET /api/v1/missing': () => errorEnvelope(404, 'NOT_FOUND', 'Employee not found'),
    });
    vi.stubGlobal('fetch', fn);
    const boom = (await api.get('/boom').catch((e: unknown) => e)) as ApiError;
    expect(boom.unexpected).toBe(true);
    expect(boom.displayMessage).toContain('corr-xyz');
    const missing = (await api.get('/missing').catch((e: unknown) => e)) as ApiError;
    expect(missing.displayMessage).toBe('Employee not found');
    expect(errorMessage(boom)).toContain('corr-xyz');
  });

  it('treats a non-envelope 502 from the proxy as an unexpected error', async () => {
    vi.stubGlobal('fetch', async () => new Response('<html>Bad gateway</html>', { status: 502, headers: { 'x-correlation-id': 'proxy-1' } }));
    const e = (await api.get('/anything').catch((err: unknown) => err)) as ApiError;
    expect(e.unexpected).toBe(true);
    expect(e.correlationId).toBe('proxy-1');
  });

  it('reports a network failure without leaking internals', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    const e = (await api.get('/x').catch((err: unknown) => err)) as ApiError;
    expect(e.code).toBe('NETWORK');
    expect(e.message).toMatch(/cannot reach the server/i);
  });

  it('on 401 refreshes the session once and retries the original request', async () => {
    let me = 0;
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    const { fn, calls } = routeFetch({
      'GET /api/v1/employees': () => (++me === 1 ? errorEnvelope(401, 'UNAUTHENTICATED', 'Unauthorized') : envelope([{ id: 'a' }])),
      'POST /api/v1/auth/refresh': () => envelope(null),
    });
    vi.stubGlobal('fetch', fn);
    const r = await api.get<{ id: string }[]>('/employees');
    expect(r.data).toEqual([{ id: 'a' }]);
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual(['GET /api/v1/employees', 'POST /api/v1/auth/refresh', 'GET /api/v1/employees']);
    expect((calls[1]!.init.headers as Record<string, string>)['X-CSRF-Token']).toBe('token-abc');
    expect(handler).not.toHaveBeenCalled();
  });

  it('on 401 with a failed refresh redirects to login via the handler and throws', async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    const { fn } = routeFetch({
      'GET /api/v1/employees': () => errorEnvelope(401, 'UNAUTHENTICATED', 'Unauthorized'),
      'POST /api/v1/auth/refresh': () => errorEnvelope(401, 'UNAUTHENTICATED', 'Invalid session'),
    });
    vi.stubGlobal('fetch', fn);
    await expect(api.get('/employees')).rejects.toMatchObject({ status: 401 });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('does not refresh or redirect when noAuthRedirect is set (login)', async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    const { fn, calls } = routeFetch({ 'POST /api/v1/auth/login': () => errorEnvelope(401, 'UNAUTHENTICATED', 'Invalid email or password') });
    vi.stubGlobal('fetch', fn);
    await expect(apiRequest('/auth/login', { method: 'POST', body: {}, noAuthRedirect: true })).rejects.toMatchObject({ message: 'Invalid email or password' });
    expect(calls).toHaveLength(1);
    expect(handler).not.toHaveBeenCalled();
  });

  it('shares one refresh between concurrent 401s', async () => {
    const seen: Record<string, number> = {};
    const { fn, calls } = routeFetch({
      'GET /api/v1/a': () => (seen.a = (seen.a ?? 0) + 1) === 1 ? errorEnvelope(401, 'UNAUTHENTICATED', 'x') : envelope('a'),
      'GET /api/v1/b': () => (seen.b = (seen.b ?? 0) + 1) === 1 ? errorEnvelope(401, 'UNAUTHENTICATED', 'x') : envelope('b'),
      'POST /api/v1/auth/refresh': async () => {
        await new Promise((r) => setTimeout(r, 10));
        return envelope(null);
      },
    });
    vi.stubGlobal('fetch', fn);
    const [a, b] = await Promise.all([api.get<string>('/a'), api.get<string>('/b')]);
    expect([a.data, b.data]).toEqual(['a', 'b']);
    expect(calls.filter((c) => c.url.endsWith('/auth/refresh'))).toHaveLength(1);
  });

  it('returns null data for 204 responses', async () => {
    vi.stubGlobal('fetch', async () => new Response(null, { status: 204 }));
    const r = await api.delete('/x');
    expect(r.data).toBeNull();
  });
});
