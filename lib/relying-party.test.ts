/* eslint-disable @typescript-eslint/no-explicit-any -- this test replaces `window` with partial fakes */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getRelyingPartyId, validateRelyingPartyId } from './relying-party';

describe('relying party ID handling per environment', () => {
  const originalLocation = (globalThis as any).window?.location;
  const originalEnv = process.env.NEXT_PUBLIC_API_URL;

  beforeEach(() => {
    delete (globalThis as any).window;
  });

  afterEach(() => {
    if (originalLocation) {
      (globalThis as any).window = { location: originalLocation };
    } else {
      delete (globalThis as any).window;
    }
    if (originalEnv === undefined) {
      delete process.env.NEXT_PUBLIC_API_URL;
    } else {
      process.env.NEXT_PUBLIC_API_URL = originalEnv;
    }
  });

  describe('getRelyingPartyId (browser hostnames)', () => {
    it.each([
      { caseName: 'local host', hostname: 'localhost', expected: 'localhost' },
      { caseName: 'production root', hostname: 'sorobanpool.com', expected: 'sorobanpool.com' },
      { caseName: 'production app subdomain', hostname: 'app.sorobanpool.com', expected: 'app.sorobanpool.com' },
      { caseName: 'preview deployment', hostname: 'pr-291-sorobanpool.vercel.app', expected: 'pr-291-sorobanpool.vercel.app' },
      { caseName: 'nested subdomain', hostname: 'api.staging.example.com', expected: 'api.staging.example.com' },
      { caseName: 'deep subdomain', hostname: 'auth.v2.preview.sorobanpool.io', expected: 'auth.v2.preview.sorobanpool.io' },
      { caseName: 'unsupported loopback ip', hostname: '127.0.0.1', expected: '127.0.0.1' },
      { caseName: 'unsupported lan ip', hostname: '192.168.1.50', expected: '192.168.1.50' },
      { caseName: 'unsupported custom host', hostname: 'invalid_host', expected: 'invalid_host' },
      { caseName: 'unsupported empty hostname', hostname: '', expected: '' },
    ])('resolves $caseName ($hostname)', ({ hostname, expected }) => {
      (globalThis as any).window = { location: { hostname } };
      expect(getRelyingPartyId()).toBe(expected);
    });
  });

  describe('getRelyingPartyId (SSR NEXT_PUBLIC_API_URL)', () => {
    it.each([
      { caseName: 'default localhost', apiUrl: undefined, expected: 'localhost' },
      { caseName: 'production url', apiUrl: 'https://sorobanpool.com', expected: 'sorobanpool.com' },
      { caseName: 'preview url with port', apiUrl: 'https://pr-291.vercel.app:8443', expected: 'pr-291.vercel.app' },
      { caseName: 'subdomain url', apiUrl: 'https://api.staging.example.com/v1', expected: 'api.staging.example.com' },
      { caseName: 'unsupported ip url', apiUrl: 'http://127.0.0.1:3000', expected: '127.0.0.1' },
    ])('resolves SSR $caseName', ({ apiUrl, expected }) => {
      if (apiUrl === undefined) {
        delete process.env.NEXT_PUBLIC_API_URL;
      } else {
        process.env.NEXT_PUBLIC_API_URL = apiUrl;
      }
      expect(getRelyingPartyId()).toBe(expected);
    });
  });

  describe('validateRelyingPartyId', () => {
    it.each([
      { caseName: 'local match', hostname: 'localhost', rpId: 'localhost', expected: true },
      { caseName: 'production match', hostname: 'app.sorobanpool.com', rpId: 'app.sorobanpool.com', expected: true },
      { caseName: 'preview match', hostname: 'pr-291.vercel.app', rpId: 'pr-291.vercel.app', expected: true },
      { caseName: 'subdomain mismatch against parent', hostname: 'app.sorobanpool.com', rpId: 'sorobanpool.com', expected: false },
      { caseName: 'parent mismatch against subdomain', hostname: 'sorobanpool.com', rpId: 'app.sorobanpool.com', expected: false },
      { caseName: 'preview mismatch against prod', hostname: 'pr-291.vercel.app', rpId: 'app.sorobanpool.com', expected: false },
      { caseName: 'local mismatch against staging', hostname: 'localhost', rpId: 'staging.example.com', expected: false },
      { caseName: 'unsupported ip mismatch', hostname: '127.0.0.1', rpId: 'localhost', expected: false },
      { caseName: 'unsupported empty rp id', hostname: 'localhost', rpId: '', expected: false },
      { caseName: 'unsupported undefined rp id', hostname: 'localhost', rpId: undefined, expected: false },
    ])('validates $caseName', ({ hostname, rpId, expected }) => {
      (globalThis as any).window = { location: { hostname } };
      const options = rpId === undefined ? { rp: { name: 'SorobanPool' } } : { rp: { id: rpId, name: 'SorobanPool' } };
      expect(validateRelyingPartyId(options)).toBe(expected);
    });

    it('rejects missing rp object', () => {
      (globalThis as any).window = { location: { hostname: 'localhost' } };
      expect(validateRelyingPartyId({})).toBe(false);
    });
  });
});
