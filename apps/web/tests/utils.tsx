import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { ToastProvider } from '@/components/ui/toast';

export function renderWithProviders(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return { client, ...render(<QueryClientProvider client={client}><ToastProvider>{ui}</ToastProvider></QueryClientProvider>) };
}

/** A JSON response in the API's envelope. */
export function envelope(data: unknown, init: { status?: number; meta?: unknown; headers?: Record<string, string> } = {}): Response {
  return new Response(JSON.stringify({ success: true, message: 'OK', data, meta: init.meta ?? null }), {
    status: init.status ?? 200,
    headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  });
}

export function errorEnvelope(status: number, code: string, message: string, details: { field?: string; message: string }[] = [], correlationId = 'corr-123'): Response {
  return new Response(JSON.stringify({ success: false, message, error: { code, details, correlationId } }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** Routes a fetch mock by "METHOD /path" prefix. Unknown routes fail loudly so tests never pass by accident. */
export function routeFetch(routes: Record<string, (req: { url: string; init: RequestInit }) => Response | Promise<Response>>) {
  const calls: { method: string; url: string; init: RequestInit }[] = [];
  const fn = async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    const method = (init.method ?? 'GET').toUpperCase();
    calls.push({ method, url, init });
    const path = url.replace(/^https?:\/\/[^/]+/, '').split('?')[0]!;
    const key = Object.keys(routes).find((k) => k === `${method} ${path}`);
    if (!key) throw new Error(`Unmocked request: ${method} ${url}`);
    return routes[key]!({ url, init });
  };
  return { fn, calls };
}
