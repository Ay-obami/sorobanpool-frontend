import { describe, expect, it, vi } from 'vitest';
import {
  ClientErrorRateLimiter,
  createClientErrorReporter,
  normalizeError,
  sanitizePath,
  sanitizeText,
} from './client-error-reporter';

describe('client-error-reporter', () => {
  describe('sanitizeText & PII scrubbing', () => {
    it.each([
      {
        label: 'email address',
        input: 'Auth failed for alice@example.com',
        forbidden: 'alice@example.com',
        expectedFragment: '[REDACTED_EMAIL]',
      },
      {
        label: 'bearer token',
        input: 'Header Authorization: Bearer abc.def_123==',
        forbidden: 'abc.def_123==',
        expectedFragment: 'Bearer [REDACTED]',
      },
      {
        label: 'jwt token',
        input: 'Session eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c',
        forbidden: 'eyJhbGciOiJIUzI1NiJ9',
        expectedFragment: '[REDACTED_JWT]',
      },
      {
        label: 'query string secret',
        input: 'Request /pool?token=supersecret&page=1 failed',
        forbidden: 'supersecret',
        expectedFragment: '?token=[REDACTED]&page=1',
      },
      {
        label: 'stellar secret key',
        input: 'Signer SAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA failed',
        forbidden: 'SAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
        expectedFragment: '[REDACTED_KEY]',
      },
    ])('redacts $label', ({ input, forbidden, expectedFragment }) => {
      const output = sanitizeText(input, 500);
      expect(output).not.toContain(forbidden);
      expect(output).toContain(expectedFragment);
    });
  });

  describe('sanitizePath', () => {
    it('strips query parameters and preserves pathname', () => {
      expect(sanitizePath('https://app.sorobanpool.com/pools/12?token=secret')).toBe('/pools/12');
      expect(sanitizePath('/claim?email=user@example.com')).toBe('/claim');
    });
  });

  describe('normalizeError', () => {
    it('scrubs sensitive keys inside object payloads', () => {
      const payload = normalizeError(
        {
          message: 'Login failed',
          authorization: 'Bearer top-secret',
          nested: { password: '123', safe: 'ok' },
        },
        'manual',
        '/login?token=abc',
      );
      expect(payload.message).toContain('[REDACTED]');
      expect(payload.message).not.toContain('top-secret');
      expect(payload.path).toBe('/login');
    });
  });

  describe('ClientErrorRateLimiter & createClientErrorReporter', () => {
    it('enforces sliding window rate limits', () => {
      const limiter = new ClientErrorRateLimiter(2, 10_000);
      expect(limiter.allow(1_000)).toBe(true);
      expect(limiter.allow(2_000)).toBe(true);
      expect(limiter.allow(3_000)).toBe(false);
      expect(limiter.allow(11_500)).toBe(true);
    });

    it('drops excess reports after hitting the per-window cap', () => {
      const sender = vi.fn();
      const reporter = createClientErrorReporter({
        endpoint: '/api/client-errors',
        maxPerWindow: 2,
        windowMs: 60_000,
        sender,
      });

      expect(reporter.report(new Error('err 1 for user@example.com'), 'error', '/a')).toBe(true);
      expect(reporter.report(new Error('err 2'), 'unhandledrejection', '/b')).toBe(true);
      expect(reporter.report(new Error('err 3 dropped'), 'error', '/c')).toBe(false);

      expect(sender).toHaveBeenCalledTimes(2);
      const firstBody = String(sender.mock.calls[0][1]);
      expect(firstBody).not.toContain('user@example.com');
      expect(firstBody).toContain('[REDACTED_EMAIL]');
    });
  });
});
