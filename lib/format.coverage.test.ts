/**
 * Additional edge-case coverage for lib/format.ts (issue #296).
 * Complements the existing format.edge.test.ts which covers toStroops,
 * formatUsdc, groupDigits, formatNaira, and stroopsToNairaCeil.
 *
 * New coverage: formatUsdStroops, formatNairaRate, formatUsdNumber,
 * formatNumber, percent, countdown, formatRelativeTime, shortAddress,
 * displayLocale, formatDate/Time/DateTime, watDateKey, fromWatDateTimeInput,
 * toWatDateTimeInput, relativeTimeParts — including negative/zero/huge values,
 * locale variants, and currency-symbol presence.
 */

import { describe, expect, it } from 'vitest';
import {
  countdown,
  displayLocale,
  formatDate,
  formatDateTime,
  formatNairaRate,
  formatNumber,
  formatRelativeTime,
  formatTime,
  formatUsdNumber,
  formatUsdStroops,
  fromWatDateTimeInput,
  maskAccountNumber,
  maskBankAccount,
  maskPhone,
  percent,
  relativeTimeParts,
  shortAddress,
  toWatDateTimeInput,
  watDateKey,
} from './format';

// ── displayLocale ────────────────────────────────────────────────────────────

describe('displayLocale', () => {
  it.each([
    ['en', 'en-NG'],
    ['pcm', 'pcm-NG'],
    ['fr-FR', 'fr-FR'],
    [undefined, 'en-NG'],
  ] as [string | undefined, string][])('maps %s -> %s', (input, expected) => {
    expect(displayLocale(input)).toBe(expected);
  });
});

// ── formatUsdStroops ─────────────────────────────────────────────────────────

describe('formatUsdStroops: sign-aware wrapper around formatUsdc', () => {
  const cases: [bigint | string, string][] = [
    [0n, '0'],
    [10_000_000n, '1'],
    [-10_000_000n, '-1'],
    [15_500_000n, '1.55'],
    [-15_500_000n, '-1.55'],
    [1n, '0.0000001'],
    [-1n, '-0.0000001'],
    // huge value: beyond Number.MAX_SAFE_INTEGER
    [1_000_000_000_000_000_000_000n, '100000000000000'],
    [-1_000_000_000_000_000_000_000n, '-100000000000000'],
    ['0', '0'],
    ['10000000', '1'],
  ];
  for (const [input, expected] of cases) {
    it(`${String(input)} -> "${expected}"`, () => {
      expect(formatUsdStroops(input)).toBe(expected);
    });
  }
});

// ── formatNairaRate ──────────────────────────────────────────────────────────

describe('formatNairaRate: exchange-rate display (₦ symbol, 2 decimals)', () => {
  it('prefixes the ₦ symbol', () => {
    expect(formatNairaRate(1500)).toContain('₦');
  });

  it.each([
    [0, '₦0.00'],
    [1, '₦1.00'],
    [1500, '₦1,500.00'],
    [1234.56, '₦1,234.56'],
    [-100, '-₦100.00'],
  ] as [number, string][])('%d -> "%s"', (input, expected) => {
    expect(formatNairaRate(input)).toBe(expected);
  });

  it('throws on non-finite input', () => {
    expect(() => formatNairaRate(Infinity)).toThrow();
    expect(() => formatNairaRate(NaN)).toThrow();
    expect(() => formatNairaRate(-Infinity)).toThrow();
  });
});

// ── formatUsdNumber ──────────────────────────────────────────────────────────

describe('formatUsdNumber: decimal USD amounts ($ symbol, 2 decimals)', () => {
  it('prefixes the $ (narrowSymbol) symbol', () => {
    expect(formatUsdNumber(1)).toContain('$');
  });

  it.each([
    [0, '$0.00'],
    [1, '$1.00'],
    [1234.56, '$1,234.56'],
    [-1, '-$1.00'],
    [0.01, '$0.01'],
    [999999999, '$999,999,999.00'],
  ] as [number, string][])('%d -> "%s"', (input, expected) => {
    expect(formatUsdNumber(input)).toBe(expected);
  });

  it('throws on non-finite input', () => {
    expect(() => formatUsdNumber(Infinity)).toThrow();
    expect(() => formatUsdNumber(NaN)).toThrow();
  });
});

// ── formatNumber ─────────────────────────────────────────────────────────────

describe('formatNumber: dimensionless counts (up to 2 decimal places)', () => {
  it.each([
    [0, '0'],
    [1, '1'],
    [1234, '1,234'],
    [1.5, '1.5'],
    [1.567, '1.57'], // rounds to 2 dp
    [-42, '-42'],
    [-0.5, '-0.5'],
  ] as [number, string][])('%d -> "%s"', (input, expected) => {
    expect(formatNumber(input)).toBe(expected);
  });

  it('throws on non-finite input', () => {
    expect(() => formatNumber(NaN)).toThrow();
    expect(() => formatNumber(Infinity)).toThrow();
  });
});

// ── percent ──────────────────────────────────────────────────────────────────

describe('percent: ratio to percentage string', () => {
  it.each([
    [0, 1, '0.0%'],
    [1, 1, '100.0%'],
    [0.5, 1, '50.0%'],
    [0.0321, 1, '3.2%'],
    [0.0321, 2, '3.21%'],
    [-0.1, 1, '-10.0%'],
    [0, 0, '0%'],
  ] as [number, number, string][])('(%d, %d) -> "%s"', (ratio, digits, expected) => {
    expect(percent(ratio, digits)).toBe(expected);
  });
});

// ── shortAddress ─────────────────────────────────────────────────────────────

describe('shortAddress: truncate long Stellar addresses', () => {
  it.each([
    ['GABCDE', 'GABCDE'],                           // ≤14: unchanged
    ['GABCDEFGHIJKLMN', 'GABCD…KLMN'],          // exactly 15: > 14 → truncated
    ['GABCDE', 'GABCDE'],                            // short: unchanged
    [
      'GAHJJJKMOKYE4RVPZEWZTKH5FVI4PA3VL7GK2LFNUBSGBV3NOKT',
      'GAHJJ…NOKT',
    ],
  ] as [string, string][])('(%s) -> %s', (input, expected) => {
    expect(shortAddress(input)).toBe(expected);
  });

  it('leaves a 14-character address unchanged', () => {
    const a = 'GABCDEFGHIJKL0'; // 14 chars
    expect(shortAddress(a)).toBe(a);
  });

  it('truncates a 15-character address', () => {
    const a = 'GABCDEFGHIJKL01'; // 15 chars
    expect(shortAddress(a)).toBe('GABCD…KL01');
  });
});

// ── countdown ────────────────────────────────────────────────────────────────

describe('countdown: ms until a deadline', () => {
  const BASE = 1_700_000_000_000; // fixed reference

  it.each([
    [BASE, BASE, { done: true, days: 0, hours: 0, minutes: 0, seconds: 0 }],
    [BASE - 1000, BASE, { done: true, days: 0, hours: 0, minutes: 0, seconds: 0 }], // past deadline
    [BASE + 1000, BASE, { done: false, days: 0, hours: 0, minutes: 0, seconds: 1 }],
    [BASE + 60_000, BASE, { done: false, days: 0, hours: 0, minutes: 1, seconds: 0 }],
    [BASE + 3_600_000, BASE, { done: false, days: 0, hours: 1, minutes: 0, seconds: 0 }],
    [BASE + 86_400_000, BASE, { done: false, days: 1, hours: 0, minutes: 0, seconds: 0 }],
    [BASE + 90_061_000, BASE, { done: false, days: 1, hours: 1, minutes: 1, seconds: 1 }],
  ] as [number, number, ReturnType<typeof countdown>][])('deadline=%d, now=%d', (deadline, now, expected) => {
    expect(countdown(deadline, now)).toEqual(expected);
  });

  it('accepts string and Date deadline', () => {
    const future = new Date(BASE + 5000);
    expect(countdown(future, BASE).seconds).toBe(5);
    expect(countdown(future.toISOString(), BASE).seconds).toBe(5);
  });
});

// ── relativeTimeParts ────────────────────────────────────────────────────────

describe('relativeTimeParts: picks the right Intl unit', () => {
  it.each([
    [0, { value: 0, unit: 'second' }],
    [30, { value: 30, unit: 'second' }],
    [-45, { value: -45, unit: 'second' }],
    [59, { value: 59, unit: 'second' }],
    [60, { value: 1, unit: 'minute' }],
    [90, { value: 2, unit: 'minute' }],
    [-120, { value: -2, unit: 'minute' }],
    [3599, { value: 60, unit: 'minute' }],
    [3600, { value: 1, unit: 'hour' }],
    [7200, { value: 2, unit: 'hour' }],
    [86399, { value: 24, unit: 'hour' }],
    [86400, { value: 1, unit: 'day' }],
    [-86400, { value: -1, unit: 'day' }],
  ] as [number, { value: number; unit: string }][])('%ds -> unit=%s', (input, expected) => {
    expect(relativeTimeParts(input)).toEqual(expected);
  });
});

// ── formatRelativeTime ───────────────────────────────────────────────────────

describe('formatRelativeTime: locale-aware relative time string', () => {
  it('returns "now" for 0 seconds (en)', () => {
    expect(formatRelativeTime(0)).toBe('now');
  });

  it('returns a past string for negative values', () => {
    const result = formatRelativeTime(-3600);
    expect(result).toMatch(/hour|hr/i);
  });

  it('returns a future string for positive values', () => {
    const result = formatRelativeTime(86400);
    // 'numeric: auto' renders 1 day ahead as 'tomorrow'; any recognisable future string is correct
    expect(result).toMatch(/tomorrow|day/i);
  });

  it('works in pcm locale without throwing', () => {
    expect(() => formatRelativeTime(60, 'pcm')).not.toThrow();
  });
});

// ── watDateKey ───────────────────────────────────────────────────────────────

describe('watDateKey: YYYY-MM-DD in WAT', () => {
  it('formats 2024-03-15T00:00:00+01:00 (WAT midnight) as 2024-03-15', () => {
    expect(watDateKey('2024-03-15T00:00:00+01:00')).toBe('2024-03-15');
  });

  it('groups a UTC timestamp that is still on the same WAT date', () => {
    // 2024-03-15T22:00:00Z = 2024-03-15T23:00:00+01:00 (WAT)
    expect(watDateKey('2024-03-15T22:00:00Z')).toBe('2024-03-15');
  });

  it('advances the WAT day when UTC rolls into the next WAT day', () => {
    // 2024-03-15T23:30:00Z = 2024-03-16T00:30:00+01:00 (WAT)
    expect(watDateKey('2024-03-15T23:30:00Z')).toBe('2024-03-16');
  });
});

// ── toWatDateTimeInput / fromWatDateTimeInput ────────────────────────────────

describe('toWatDateTimeInput and fromWatDateTimeInput round-trip', () => {
  const cases = [
    '2024-03-15T12:00',
    '2024-01-01T00:00',
    '2024-12-31T23:59',
  ];
  for (const input of cases) {
    it(`round-trips "${input}"`, () => {
      const date = fromWatDateTimeInput(input);
      expect(toWatDateTimeInput(date)).toBe(input);
    });
  }

  it('fromWatDateTimeInput throws on invalid format', () => {
    expect(() => fromWatDateTimeInput('2024-03-15')).toThrow();
    expect(() => fromWatDateTimeInput('not-a-date')).toThrow();
    expect(() => fromWatDateTimeInput('2024-02-30T00:00')).toThrow(); // Feb 30 is invalid
  });
});

// ── formatDate / formatTime / formatDateTime ─────────────────────────────────

describe('formatDate / formatTime / formatDateTime', () => {
  // A known WAT timestamp: 2024-03-15T12:30:00+01:00
  const WAT_NOON = '2024-03-15T12:30:00+01:00';

  it('formatDate includes "Mar" and "2024"', () => {
    const result = formatDate(WAT_NOON);
    expect(result).toContain('2024');
    expect(result).toMatch(/Mar/i);
  });

  it('formatTime produces an HH:MM string', () => {
    expect(formatTime(WAT_NOON)).toMatch(/12[:.]30/);
  });

  it('formatDateTime includes both date and time parts', () => {
    const result = formatDateTime(WAT_NOON);
    expect(result).toContain('2024');
    expect(result).toMatch(/12[:.]30/);
  });

  it('formatDate works in pcm locale without throwing', () => {
    expect(() => formatDate(WAT_NOON, 'pcm')).not.toThrow();
  });
});

// ── locale switching: currency symbols appear in both en and pcm ─────────────

describe('locale switching — currency symbols', () => {
  it('formatNairaRate includes ₦ in pcm locale', () => {
    expect(formatNairaRate(1500, 'pcm')).toContain('₦');
  });

  it('formatUsdNumber includes $ in pcm locale', () => {
    expect(formatUsdNumber(1, 'pcm')).toContain('$');
  });
});

// ── maskPhone / maskAccountNumber (#284) ─────────────────────────────────────

describe('maskPhone: hides middle digits by default', () => {
  it.each([
    ['', ''],
    ['+234', '••••'],
    ['12345', '•••45'],
    ['08031234567', '•••••••4567'],
    ['0803 123 4567', '•••••••4567'],
    ['+2348031234567', '+234••••••4567'],
    ['+234 803 123 4567', '+234••••••4567'],
  ] as [string, string][])('(%s) -> %s', (input, expected) => {
    expect(maskPhone(input)).toBe(expected);
  });

  it('never exposes full multi-digit phone numbers', () => {
    const masked = maskPhone('+2348031234567');
    expect(masked).not.toContain('803123');
    expect(masked).toContain('•');
  });
});

describe('maskAccountNumber / maskBankAccount: hides sensitive account digits', () => {
  it.each([
    ['', ''],
    ['1234', '••••'],
    ['12345', '•••45'],
    ['0123456789', '••••••6789'],
    ['0123-456-789', '••••••6789'],
    ['CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4', '••••••••BSC4'],
  ] as [string, string][])('(%s) -> %s', (input, expected) => {
    expect(maskAccountNumber(input)).toBe(expected);
    expect(maskBankAccount(input)).toBe(expected);
  });
});
