import { describe, expect, it } from 'vitest';
import {
  buildContentSecurityPolicy,
  buildCspHeader,
  THIRD_PARTY_RESOURCES,
} from './csp-config';

describe('csp-config', () => {
  it('lists third-party resources without embedding them in script-src', () => {
    expect(THIRD_PARTY_RESOURCES.length).toBeGreaterThanOrEqual(3);
    const csp = buildContentSecurityPolicy({ apiOrigin: 'https://api.sorobanpool.com' });
    expect(csp).not.toContain('https://wa.me');
    expect(csp).not.toContain('https://stellar.expert');
  });

  it('enforces strict framing, object, and API origin directives', () => {
    const csp = buildContentSecurityPolicy({
      apiOrigin: 'https://api.sorobanpool.com',
      nonce: 'abc123',
    });
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).toContain("connect-src 'self' https://api.sorobanpool.com");
    expect(csp).toContain("'nonce-abc123'");
  });

  it('uses report-only header in dev and enforced CSP in production', () => {
    const devHeader = buildCspHeader({
      apiOrigin: 'http://localhost:3000',
      isDevelopment: true,
    });
    expect(devHeader.key).toBe('Content-Security-Policy-Report-Only');
    expect(devHeader.value).toContain("'unsafe-eval'");

    const prodHeader = buildCspHeader({
      apiOrigin: 'https://api.sorobanpool.com',
      isDevelopment: false,
    });
    expect(prodHeader.key).toBe('Content-Security-Policy');
    expect(prodHeader.value).not.toContain("'unsafe-eval'");
  });
});
