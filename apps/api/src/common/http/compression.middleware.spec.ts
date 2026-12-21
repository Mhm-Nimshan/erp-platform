import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import type { Request, Response } from 'express';
import { responseCompression } from './compression.middleware';

function runMiddleware(acceptEncoding: string, contentType: string, payload: string) {
  const headers = new Map<string, string>();
  headers.set('content-type', contentType);
  let sentBody: unknown;

  const req = {
    method: 'GET',
    headers: { 'accept-encoding': acceptEncoding },
  } as unknown as Request;

  const res = {
    headersSent: false,
    getHeader: (name: string) => headers.get(name.toLowerCase()),
    setHeader: (name: string, value: string) => {
      headers.set(name.toLowerCase(), value);
    },
    vary: (field: string) => {
      headers.set('vary', field);
    },
    send: (body?: unknown) => {
      sentBody = body;
      return res;
    },
  } as unknown as Response;

  const next = jest.fn();
  responseCompression(req, res, next);
  expect(next).toHaveBeenCalledTimes(1);
  res.send(payload);
  return { headers, sentBody };
}

describe('responseCompression', () => {
  const largeJson = JSON.stringify({ items: Array.from({ length: 100 }, (_, i) => ({ id: i, name: 'Employee Record' })) });

  it('compresses large JSON with brotli when supported', () => {
    const { headers, sentBody } = runMiddleware('gzip, deflate, br', 'application/json; charset=utf-8', largeJson);
    expect(headers.get('content-encoding')).toBe('br');
    expect(headers.get('vary')).toBe('Accept-Encoding');
    expect(Buffer.isBuffer(sentBody)).toBe(true);
    expect(brotliDecompressSync(sentBody as Buffer).toString('utf8')).toBe(largeJson);
  });

  it('falls back to gzip when brotli is not accepted', () => {
    const { headers, sentBody } = runMiddleware('gzip, deflate', 'application/json', largeJson);
    expect(headers.get('content-encoding')).toBe('gzip');
    expect(gunzipSync(sentBody as Buffer).toString('utf8')).toBe(largeJson);
  });

  it('skips small payloads and non-compressible content types', () => {
    const small = runMiddleware('br', 'application/json', '{"ok":true}');
    expect(small.headers.get('content-encoding')).toBeUndefined();
    expect(small.sentBody).toBe('{"ok":true}');

    const binary = runMiddleware('br', 'application/pdf', largeJson);
    expect(binary.headers.get('content-encoding')).toBeUndefined();
    expect(binary.sentBody).toBe(largeJson);
  });
});
