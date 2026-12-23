import { describe, expect, it } from 'vitest';
import {
  AUDIT_EXPORT_LIMIT,
  AUDIT_EXPORT_WINDOW_MS,
  auditLogsToCsv,
  checkExportRateLimit,
  disputeOverview,
  formatDetailValue,
  formatDuration,
  humanizeKey,
  maskEmail,
  maskPhone,
  readableDetails,
  shortenAddress,
  sortUserSessions,
} from './adminView';

describe('audit detail formatting', () => {
  it('masks sensitive keys and leaves other values readable', () => {
    expect(formatDetailValue('supplierBvn', '22233344455')).toBe('••••');
    expect(formatDetailValue('accessToken', 'abc')).toBe('••••');
    expect(formatDetailValue('fee', '10')).toBe('10');
    expect(formatDetailValue('note', null)).toBe('—');
    expect(formatDetailValue('items', ['a'])).toBe('["a"]');
  });

  it('humanizes keys', () => {
    expect(humanizeKey('supplierAccount_id')).toBe('supplier account id');
  });

  it('returns sorted rows and none for missing data', () => {
    expect(readableDetails(undefined)).toEqual([]);
    expect(readableDetails({ b: 1, a: 'x' }).map((r) => r.key)).toEqual(['a', 'b']);
  });
});

describe('dispute overview', () => {
  const now = Date.parse('2026-10-20T00:00:00Z');
  const h = (hours: number) => new Date(now + hours * 3_600_000).toISOString();

  it('counts within the window and finds open disputes past SLA', () => {
    const out = disputeOverview(
      [
        { id: 'a', poolId: 'p', state: 'OPEN', openedAt: h(-100), slaDueAt: h(-10), arbiterId: 'x' },
        { id: 'b', poolId: 'p', state: 'OPEN', openedAt: h(-1), slaDueAt: h(10) },
        { id: 'c', poolId: 'p', state: 'RESOLVED', openedAt: h(-30), slaDueAt: h(0), resolvedAt: h(-6) },
      ],
      7,
      now,
    );
    expect(out.total).toBe(3);
    expect(out.counts).toEqual({ OPEN: 2, RESOLVED: 1, TIMED_OUT: 0 });
    expect(out.breached.map((d) => d.id)).toEqual(['a']); // open and past SLA; 'b' is still within SLA
  });

  it('computes average resolution and workload', () => {
    const out = disputeOverview(
      [
        { id: 'r1', poolId: 'p', state: 'RESOLVED', openedAt: h(-20), slaDueAt: h(0), resolvedAt: h(-10) },
        { id: 'r2', poolId: 'p', state: 'RESOLVED', openedAt: h(-20), slaDueAt: h(0), resolvedAt: h(-14) },
        { id: 'o1', poolId: 'p', state: 'OPEN', openedAt: h(-2), slaDueAt: h(5), arbiterId: 'arb' },
        { id: 'o2', poolId: 'p', state: 'OPEN', openedAt: h(-2), slaDueAt: h(5) },
      ],
      30,
      now,
    );
    expect(out.avgResolutionMs).toBe(8 * 3_600_000); // (10h + 6h) / 2
    expect(out.workload).toEqual([
      { arbiterId: 'Unassigned', open: 1 },
      { arbiterId: 'arb', open: 1 },
    ]);
  });

  it('formats durations', () => {
    expect(formatDuration(null)).toBe('—');
    expect(formatDuration(90 * 60_000)).toBe('1h 30m');
    expect(formatDuration(50 * 3_600_000)).toBe('2d 2h');
  });
});

describe('audit log CSV export & rate limit', () => {
  it('exports filtered audit entries as CSV with sensitive fields masked and formulas escaped', () => {
    const csv = auditLogsToCsv([
      {
        id: '1',
        actorId: 'GADMIN1',
        action: 'PARAM_UPDATE',
        target: '=HYPERLINK("http://x")',
        at: '2026-11-10T10:00:00Z',
        data: { fee: 250, accessToken: 'secret-tok', note: 'hello, "world"' },
      },
    ]);
    const lines = csv.split('\n');
    expect(lines[0]).toBe('id,at,action,target,actorId,details');
    expect(lines[1]).toContain('"\'=HYPERLINK(""http://x"")"');
    expect(lines[1]).toContain('access token: ••••');
    expect(lines[1]).not.toContain('secret-tok');
    expect(lines[1]).toContain('note: hello, ""world""');
  });

  it('enforces a sliding-window export rate limit', () => {
    const now = 1_000_000;
    const under = checkExportRateLimit([now - 5000, now - 1000], now);
    expect(under.allowed).toBe(true);
    expect(under.remaining).toBe(AUDIT_EXPORT_LIMIT - 2);

    const fullHistory = Array.from({ length: AUDIT_EXPORT_LIMIT }, (_, i) => now - (AUDIT_EXPORT_LIMIT - i) * 1000);
    const blocked = checkExportRateLimit(fullHistory, now);
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterMs).toBeGreaterThan(0);

    const expired = checkExportRateLimit([now - AUDIT_EXPORT_WINDOW_MS - 1], now);
    expect(expired.allowed).toBe(true);
    expect(expired.remaining).toBe(AUDIT_EXPORT_LIMIT);
  });
});

describe('admin user masking and session helpers', () => {
  it('masks phone numbers while preserving country prefix and last 4 digits', () => {
    expect(maskPhone('+2348011119876')).toBe('+234 •••• 9876');
    expect(maskPhone('08031234567')).toBe('•••• 4567');
    expect(maskPhone('1234')).toBe('••••');
    expect(maskPhone(null)).toBe('—');
  });

  it('masks email addresses while preserving domain', () => {
    expect(maskEmail('amina@example.com')).toBe('a••••@example.com');
    expect(maskEmail('bad-email')).toBe('••••');
    expect(maskEmail(undefined)).toBe('—');
  });

  it('shortens long identifiers', () => {
    expect(shortenAddress('GADMINACCOUNTAAAA1111')).toBe('GADMI…1111');
    expect(shortenAddress('SHORT')).toBe('SHORT');
    expect(shortenAddress(null)).toBe('—');
  });

  it('sorts active sessions first and most recently active first', () => {
    const out = sortUserSessions([
      { id: 's1', device: 'Chrome', createdAt: '2026-10-01T10:00:00Z', lastActiveAt: '2026-10-02T10:00:00Z', active: false },
      { id: 's2', device: 'Safari', createdAt: '2026-10-01T10:00:00Z', lastActiveAt: '2026-10-03T10:00:00Z', active: true },
      { id: 's3', device: 'Firefox', createdAt: '2026-10-01T10:00:00Z', lastActiveAt: '2026-10-04T10:00:00Z', active: true },
    ]);
    expect(out.map((s) => s.id)).toEqual(['s3', 's2', 's1']);
  });
});
