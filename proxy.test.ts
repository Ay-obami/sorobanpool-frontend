import { describe, expect, it } from 'vitest';
import { buildCsp, cspHeaderName, routeByHost } from './proxy';

describe('buildCsp', () => {
  const csp = buildCsp('abc', { dev: false });
  it('allows scripts only from self with the nonce', () => {
    expect(csp).toContain("script-src 'self' 'nonce-abc' 'strict-dynamic'");
    expect(csp).not.toContain('unsafe-eval');
    expect(csp.split('; ').find((d) => d.startsWith('script-src'))).not.toContain('unsafe-inline');
  });
  it('blocks plugins, framing and base-tag injection', () => {
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain('upgrade-insecure-requests');
  });
  it('allows eval only in development', () => expect(buildCsp('abc', { dev: true })).toContain("'unsafe-eval'"));
});

describe('cspHeaderName', () => {
  it('enforces in production by default', () => expect(cspHeaderName(false, undefined)).toBe('Content-Security-Policy'));
  it('reports only in development by default', () => expect(cspHeaderName(true, undefined)).toBe('Content-Security-Policy-Report-Only'));
  it('lets CSP_ENFORCE override either way', () => {
    expect(cspHeaderName(false, '0')).toBe('Content-Security-Policy-Report-Only');
    expect(cspHeaderName(true, '1')).toBe('Content-Security-Policy');
  });
});

describe('routeByHost', () => {
  const arbiterHost = 'arbiter.example.org';
  it('does nothing when no arbiter host is configured', () => {
    expect(routeByHost({ host: 'example.org', pathname: '/arbiter', arbiterHost: undefined })).toEqual({ kind: 'next' });
  });
  it('sends console links on the main host to the arbiter host', () => {
    expect(routeByHost({ host: 'example.org', pathname: '/arbiter/42', search: '?sort=sla', arbiterHost })).toEqual({ kind: 'redirect', url: 'https://arbiter.example.org/arbiter/42?sort=sla' });
  });
  it('leaves other pages on the main host alone', () => {
    expect(routeByHost({ host: 'example.org', pathname: '/pools/1', arbiterHost })).toEqual({ kind: 'next' });
  });
  it('shows the queue at the root of the arbiter host', () => {
    expect(routeByHost({ host: arbiterHost, pathname: '/', arbiterHost })).toEqual({ kind: 'rewrite', pathname: '/arbiter' });
  });
  it('serves the console and sign-in on the arbiter host', () => {
    expect(routeByHost({ host: arbiterHost, pathname: '/arbiter/42', arbiterHost })).toEqual({ kind: 'next' });
    expect(routeByHost({ host: arbiterHost, pathname: '/onboarding', arbiterHost })).toEqual({ kind: 'next' });
  });
  it('keeps trader and supplier pages off the arbiter host', () => {
    expect(routeByHost({ host: arbiterHost, pathname: '/pools/1', arbiterHost })).toEqual({ kind: 'redirect', url: 'https://arbiter.example.org/' });
    expect(routeByHost({ host: arbiterHost, pathname: '/admin', arbiterHost })).toEqual({ kind: 'redirect', url: 'https://arbiter.example.org/' });
  });
  it('matches the host without regard to case', () => {
    expect(routeByHost({ host: 'ARBITER.example.org', pathname: '/arbiter', arbiterHost })).toEqual({ kind: 'next' });
  });
});
