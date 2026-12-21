export interface HeaderEntry {
  key: string;
  value: string;
}

export interface HeaderRule {
  source: string;
  headers: HeaderEntry[];
}

const PRECOMPRESSED_MIME_TYPES: ReadonlyArray<{ ext: string; contentType: string }> = [
  { ext: 'js', contentType: 'application/javascript; charset=utf-8' },
  { ext: 'mjs', contentType: 'application/javascript; charset=utf-8' },
  { ext: 'css', contentType: 'text/css; charset=utf-8' },
  { ext: 'svg', contentType: 'image/svg+xml' },
  { ext: 'json', contentType: 'application/json; charset=utf-8' },
  { ext: 'webmanifest', contentType: 'application/manifest+json; charset=utf-8' },
  { ext: 'html', contentType: 'text/html; charset=utf-8' },
  { ext: 'txt', contentType: 'text/plain; charset=utf-8' },
];

/** Returns Next.js `headers()` rules for serving Brotli-precompressed static assets. */
export function getStaticCompressionHeaders(): HeaderRule[] {
  return [
    {
      source: '/_next/static/:path*',
      headers: [{ key: 'Vary', value: 'Accept-Encoding' }],
    },
    {
      source: '/:path*.br',
      headers: [
        { key: 'Content-Encoding', value: 'br' },
        { key: 'Vary', value: 'Accept-Encoding' },
      ],
    },
    {
      source: '/_next/static/:path*.br',
      headers: [
        { key: 'Content-Encoding', value: 'br' },
        { key: 'Vary', value: 'Accept-Encoding' },
        { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' },
      ],
    },
    ...PRECOMPRESSED_MIME_TYPES.map(({ ext, contentType }) => ({
      source: `/:path*.${ext}.br`,
      headers: [
        { key: 'Content-Type', value: contentType },
        { key: 'Content-Encoding', value: 'br' },
        { key: 'Vary', value: 'Accept-Encoding' },
      ],
    })),
  ];
}

/** Checks whether the client Accept-Encoding header accepts Brotli (`br`). */
export function acceptsBrotli(acceptEncoding: string | null | undefined): boolean {
  if (!acceptEncoding) return false;
  return acceptEncoding
    .split(',')
    .map((part) => part.trim().toLowerCase())
    .some((part) => {
      const [encoding, ...params] = part.split(';').map((s) => s.trim());
      if (encoding !== 'br') return false;
      const qParam = params.find((p) => p.startsWith('q='));
      if (!qParam) return true;
      const q = Number(qParam.slice(2));
      return Number.isFinite(q) && q > 0;
    });
}

/** Resolves response headers for a static asset request given its path and `Accept-Encoding`. */
export function resolveStaticBrotliHeaders(
  pathname: string,
  acceptEncoding: string | null | undefined,
): Record<string, string> {
  const headers: Record<string, string> = { Vary: 'Accept-Encoding' };
  if (!acceptsBrotli(acceptEncoding)) return headers;

  const basePath = pathname.endsWith('.br') ? pathname.slice(0, -3) : pathname;
  const matched = PRECOMPRESSED_MIME_TYPES.find(({ ext }) => basePath.endsWith(`.${ext}`));
  if (!matched && !pathname.endsWith('.br')) return headers;

  headers['Content-Encoding'] = 'br';
  if (matched) headers['Content-Type'] = matched.contentType;
  if (pathname.startsWith('/_next/static/')) {
    headers['Cache-Control'] = 'public, max-age=31536000, immutable';
  }
  return headers;
}
