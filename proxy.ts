import { NextResponse, type NextRequest } from 'next/server';

/**
 * Per-request Content Security Policy with a script nonce.
 *
 * The policy is enforced in production and report-only in development, so local tooling is never blocked.
 * `CSP_ENFORCE=1` forces enforcing and `CSP_ENFORCE=0` forces report-only (for a staged rollout). The nonce is
 * passed to Next through the request's `Content-Security-Policy` header, which lets Next add it to its own
 * inline bootstrap scripts.
 *
 * The arbiter console is served from its own host (`ARBITER_HOST`). See docs/decisions/0005-arbiter-subdomain.md.
 */

const API_ORIGIN = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000').origin;
  } catch {
    return 'http://localhost:3000';
  }
})();

export function buildCsp(nonce: string, { dev }: { dev: boolean }): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    // Inline style attributes are used throughout; styles cannot run code, so this is the accepted trade-off.
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${API_ORIGIN}`,
    `connect-src 'self' ${API_ORIGIN}${dev ? ' ws: wss:' : ''}`,
    "font-src 'self' data:",
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(dev ? [] : ['upgrade-insecure-requests']),
  ].join('; ');
}

/** Header that carries the policy: enforcing in production unless `CSP_ENFORCE=0`, report-only in development unless `CSP_ENFORCE=1`. */
export function cspHeaderName(dev: boolean, enforceFlag = process.env.CSP_ENFORCE): 'Content-Security-Policy' | 'Content-Security-Policy-Report-Only' {
  const enforce = enforceFlag === '1' || (!dev && enforceFlag !== '0');
  return enforce ? 'Content-Security-Policy' : 'Content-Security-Policy-Report-Only';
}

/** Pages an arbiter needs besides the console itself: signing in, and the legal and offline pages. */
const ARBITER_HOST_SHARED = ['/onboarding', '/offline', '/privacy', '/terms', '/help'];

export type HostRoute = { kind: 'next' } | { kind: 'rewrite'; pathname: string } | { kind: 'redirect'; url: string };

/**
 * Splits the app across two hosts when `ARBITER_HOST` is set. The arbiter host serves only the console (and sign-in),
 * and the main host sends `/arbiter` links to it. With no `ARBITER_HOST` the console stays on the main host.
 */
export function routeByHost({ host, pathname, search = '', arbiterHost }: { host: string; pathname: string; search?: string; arbiterHost?: string }): HostRoute {
  if (!arbiterHost) return { kind: 'next' };
  const onArbiterHost = host.toLowerCase() === arbiterHost.toLowerCase();
  const isConsole = pathname === '/arbiter' || pathname.startsWith('/arbiter/');
  if (onArbiterHost) {
    if (pathname === '/') return { kind: 'rewrite', pathname: '/arbiter' };
    if (isConsole || ARBITER_HOST_SHARED.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return { kind: 'next' };
    return { kind: 'redirect', url: `https://${arbiterHost}/` };
  }
  if (isConsole) return { kind: 'redirect', url: `https://${arbiterHost}${pathname}${search}` };
  return { kind: 'next' };
}

export function proxy(request: NextRequest) {
  const route = routeByHost({
    host: request.headers.get('host') ?? request.nextUrl.host,
    pathname: request.nextUrl.pathname,
    search: request.nextUrl.search,
    arbiterHost: process.env.ARBITER_HOST,
  });
  if (route.kind === 'redirect') return NextResponse.redirect(route.url);

  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const dev = process.env.NODE_ENV !== 'production';
  const csp = buildCsp(nonce, { dev });

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('Content-Security-Policy', csp);

  const init = { request: { headers: requestHeaders } };
  const response = route.kind === 'rewrite'
    ? NextResponse.rewrite(new URL(route.pathname + request.nextUrl.search, request.url), init)
    : NextResponse.next(init);
  response.headers.set(cspHeaderName(dev), csp);
  return response;
}

export const config = {
  matcher: [
    {
      source: '/((?!_next/static|_next/image|favicon.ico|sw.js|manifest.webmanifest).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
