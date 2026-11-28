/**
 * API client. Talks to `/api/v1` on its own origin (Next.js rewrites it to the API), always with credentials.
 * Tokens live in httpOnly cookies and are never visible to this code; the only cookie it reads is the CSRF
 * double-submit token, which it echoes in `X-CSRF-Token` on state-changing requests.
 */

export interface PageMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  sort?: string;
}
export interface CursorMeta {
  nextCursor: string | null;
  limit: number;
}

export interface ApiResult<T, M = PageMeta | CursorMeta | null> {
  data: T;
  meta: M;
  message: string;
}

export interface ErrorDetail {
  field?: string;
  message: string;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly details: ErrorDetail[] = [],
    readonly correlationId?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  /** Field to message map for react-hook-form (`details[].field`, keeping the first message per field). */
  fieldErrors(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const d of this.details) {
      if (d.field && !(d.field in out)) out[d.field] = d.message;
    }
    return out;
  }

  /** Unexpected = the server failed or returned something that is not our envelope. */
  get unexpected(): boolean {
    return this.status >= 500 || this.status === 0 || this.code === 'INTERNAL_ERROR' || this.code === 'BAD_RESPONSE';
  }

  /** Message for display; unexpected errors carry the correlation id so support can find the log line. */
  get displayMessage(): string {
    if (this.unexpected) {
      return this.correlationId
        ? `${this.message} (reference ${this.correlationId})`
        : this.message;
    }
    return this.message;
  }
}

type Query = Record<string, string | number | boolean | null | undefined>;

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  query?: Query;
  body?: unknown;
  form?: FormData;
  signal?: AbortSignal;
  /** Do not try to refresh the session or redirect on 401 (login, refresh). */
  noAuthRedirect?: boolean;
}

const BASE = '/api/v1';
const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

let unauthorizedHandler: () => void = () => {
  if (typeof window === 'undefined') return;
  if (window.location.pathname.startsWith('/login')) return;
  const next = encodeURIComponent(window.location.pathname + window.location.search);
  // Hard redirect: this runs outside React (the session provider installs a router based handler).
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign(`/login?next=${next}`);
};

/** The session provider replaces the default hard redirect with a router based one. */
export function setUnauthorizedHandler(fn: (() => void) | null): void {
  unauthorizedHandler = fn ?? (() => undefined);
}

export function readCsrfToken(cookieString?: string): string | undefined {
  const source = cookieString ?? (typeof document !== 'undefined' ? document.cookie : '');
  let plain: string | undefined;
  let host: string | undefined;
  for (const part of source.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const name = part.slice(0, idx).trim();
    if (name === 'erp_csrf') plain = decodeURIComponent(part.slice(idx + 1).trim());
    else if (name === '__Host-erp_csrf') host = decodeURIComponent(part.slice(idx + 1).trim());
  }
  const isHttps = typeof window !== 'undefined' && window.location.protocol === 'https:';
  return isHttps ? (host ?? plain) : (plain ?? host);
}

export function buildUrl(path: string, query?: Query): string {
  const url = `${BASE}${path.startsWith('/') ? path : `/${path}`}`;
  if (!query) return url;
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null || v === '') continue;
    sp.set(k, String(v));
  }
  const qs = sp.toString();
  return qs ? `${url}?${qs}` : url;
}

async function parseError(res: Response): Promise<ApiError> {
  const correlation = res.headers.get('x-correlation-id') ?? undefined;
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* not JSON */
  }
  const env = (body ?? {}) as { message?: string; error?: { code?: string; details?: ErrorDetail[]; correlationId?: string } };
  if (env && typeof env === 'object' && env.error) {
    return new ApiError(
      env.message ?? 'Request failed',
      res.status,
      env.error.code ?? 'ERROR',
      Array.isArray(env.error.details) ? env.error.details : [],
      env.error.correlationId || correlation,
    );
  }
  return new ApiError(
    res.status >= 500 ? 'The server could not complete the request' : `Request failed (${res.status})`,
    res.status,
    res.status >= 500 ? 'INTERNAL_ERROR' : 'BAD_RESPONSE',
    [],
    correlation,
  );
}

let refreshing: Promise<boolean> | null = null;

async function doRefresh(): Promise<boolean> {
  try {
    const csrf = readCsrfToken();
    const res = await fetch(`${BASE}/auth/refresh`, { method: 'POST', credentials: 'include', headers: csrf ? { 'X-CSRF-Token': csrf } : {} });
    return res.ok;
  } catch {
    return false;
  }
}

/** One refresh at a time; concurrent 401s share the outcome, and the next 401 starts a fresh refresh. */
function refreshSession(): Promise<boolean> {
  refreshing ??= doRefresh().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

async function send(path: string, opts: RequestOptions): Promise<Response> {
  const method = opts.method ?? 'GET';
  const headers: Record<string, string> = { Accept: 'application/json' };
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  if (!SAFE.has(method)) {
    const csrf = readCsrfToken();
    if (csrf) headers['X-CSRF-Token'] = csrf;
  }
  try {
    return await fetch(buildUrl(path, opts.query), { method, headers, body, credentials: 'include', signal: opts.signal });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    throw new ApiError('Cannot reach the server. Check your connection and try again.', 0, 'NETWORK');
  }
}

export async function apiRequest<T = unknown, M = PageMeta | CursorMeta | null>(path: string, opts: RequestOptions = {}): Promise<ApiResult<T, M>> {
  let res = await send(path, opts);
  if (res.status === 401 && !opts.noAuthRedirect) {
    if (await refreshSession()) res = await send(path, opts);
    if (res.status === 401) {
      unauthorizedHandler();
      throw await parseError(res);
    }
  }
  if (!res.ok) throw await parseError(res);
  if (res.status === 204) return { data: null as T, meta: null as M, message: 'OK' };
  let json: { success?: boolean; message?: string; data?: T; meta?: M | null };
  try {
    json = (await res.json()) as typeof json;
  } catch {
    throw new ApiError('The server returned an unreadable response', res.status, 'BAD_RESPONSE', [], res.headers.get('x-correlation-id') ?? undefined);
  }
  if (!json || json.success !== true) {
    throw new ApiError('The server returned an unexpected response', res.status, 'BAD_RESPONSE', [], res.headers.get('x-correlation-id') ?? undefined);
  }
  return { data: json.data as T, meta: (json.meta ?? null) as M, message: json.message ?? 'OK' };
}

export const api = {
  get: <T, M = PageMeta | CursorMeta | null>(path: string, query?: Query, signal?: AbortSignal) => apiRequest<T, M>(path, { query, signal }),
  post: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: 'POST', body: body ?? {} }),
  put: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: 'PUT', body }),
  patch: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: 'PATCH', body }),
  delete: <T>(path: string) => apiRequest<T>(path, { method: 'DELETE' }),
  upload: <T>(path: string, form: FormData) => apiRequest<T>(path, { method: 'POST', form }),
};

/** GET returning just the data array of a list endpoint plus its page meta. */
export async function listOf<T>(path: string, query?: Query): Promise<{ items: T[]; meta: PageMeta }> {
  const r = await apiRequest<T[], PageMeta>(path, { query });
  return { items: r.data, meta: r.meta ?? { page: 1, pageSize: r.data.length, total: r.data.length, totalPages: 1 } };
}

export function downloadUrl(documentId: string): string {
  return `${BASE}/documents/${documentId}/download`;
}

/** Turns any thrown value into text for toasts and banners. */
export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.displayMessage;
  if (e instanceof Error) return e.message;
  return 'Something went wrong';
}
