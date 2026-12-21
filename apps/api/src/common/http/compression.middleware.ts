import { brotliCompressSync, constants as zlibConstants, gzipSync } from 'node:zlib';
import type { NextFunction, Request, Response } from 'express';

const MIN_BYTES = 1024;
const COMPRESSIBLE_RE = /^(application\/json|text\/|application\/javascript|application\/xml|image\/svg\+xml)/i;

/**
 * Lightweight zero-dependency response compression for JSON/text API payloads.
 * Prefers Brotli (`br`) and falls back to Gzip (`gzip`) when the payload is at least 1 KB.
 * Skips already-encoded, streaming, HEAD, or binary responses and always sets `Vary: Accept-Encoding`.
 */
export function responseCompression(req: Request, res: Response, next: NextFunction): void {
  if (req.method === 'HEAD' || req.headers['x-no-compression']) {
    next();
    return;
  }

  const accept = String(req.headers['accept-encoding'] ?? '');
  const useBr = /\bbr\b/i.test(accept);
  const useGzip = !useBr && /\bgzip\b/i.test(accept);
  if (!useBr && !useGzip) {
    next();
    return;
  }

  const originalSend = res.send.bind(res);
  res.send = function compressedSend(body?: unknown): Response {
    if (res.headersSent || res.getHeader('content-encoding')) {
      return originalSend(body);
    }

    const raw =
      Buffer.isBuffer(body)
        ? body
        : typeof body === 'string'
          ? Buffer.from(body, 'utf8')
          : null;

    if (!raw || raw.length < MIN_BYTES) {
      return originalSend(body);
    }

    const contentType = String(res.getHeader('content-type') ?? '');
    if (!COMPRESSIBLE_RE.test(contentType)) {
      return originalSend(body);
    }

    const compressed = useBr
      ? brotliCompressSync(raw, {
          params: {
            [zlibConstants.BROTLI_PARAM_QUALITY]: 4,
            [zlibConstants.BROTLI_PARAM_MODE]: zlibConstants.BROTLI_MODE_TEXT,
          },
        })
      : gzipSync(raw, { level: 6 });

    if (compressed.length >= raw.length) {
      return originalSend(body);
    }

    res.setHeader('Content-Encoding', useBr ? 'br' : 'gzip');
    res.setHeader('Content-Length', String(compressed.length));
    res.vary('Accept-Encoding');
    return originalSend(compressed);
  };

  next();
}
