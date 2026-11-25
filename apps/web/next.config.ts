import type { NextConfig } from 'next';

/**
 * The browser only ever talks to its own origin. `/api/v1/*` is proxied to the API (env API_URL, read at build
 * time for `next build` and at start time for `next dev`), so the httpOnly session cookies are first-party.
 */
const apiUrl = (process.env.API_URL ?? 'http://localhost:3001').replace(/\/+$/, '');

const config: NextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  async rewrites() {
    return [{ source: '/api/v1/:path*', destination: `${apiUrl}/api/v1/:path*` }];
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
    ];
  },
};
export default config;
