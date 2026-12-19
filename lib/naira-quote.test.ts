/**
 * Tests for lib/naira-quote.ts — quote refresh, countdown, and expiry (#294).
 *
 * Uses Vitest fake timers (vi.useFakeTimers) where the behaviour under test
 * depends on wall-clock progression.  Pure functions that accept `nowMs`
 * directly are tested without fake timers.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EXPIRING_THRESHOLD_SECONDS,
  buildEstimatedQuote,
  computeQuoteRemaining,
  evaluateQuote,
  parseNgnToKobo,
  parseTimestampMs,
  DEFAULT_QUOTE_TTL_MS,
} from './naira-quote';

// ── parseNgnToKobo ────────────────────────────────────────────────────────────

describe('parseNgnToKobo', () => {
  it('converts a whole number string', () => expect(parseNgnToKobo('100')).toBe(10_000n));
  it('converts a decimal string with two fractional digits', () => expect(parseNgnToKobo('1.50')).toBe(150n));
  it('rounds half-up when there are more than 2 fractional digits', () => {
    expect(parseNgnToKobo('1.005')).toBe(101n); // rounds up
    expect(parseNgnToKobo('1.004')).toBe(100n); // rounds down
  });
  it('returns null for null, undefined, and empty string', () => {
    expect(parseNgnToKobo(null)).toBeNull();
    expect(parseNgnToKobo(undefined)).toBeNull();
    expect(parseNgnToKobo('')).toBeNull();
  });
  it('returns null for non-numeric strings', () => expect(parseNgnToKobo('abc')).toBeNull());
  it('converts a numeric value', () => expect(parseNgnToKobo(500)).toBe(50_000n));
});

// ── parseTimestampMs ──────────────────────────────────────────────────────────

describe('parseTimestampMs', () => {
  it('passes through a positive epoch ms number', () => expect(parseTimestampMs(1_700_000_000_000)).toBe(1_700_000_000_000));
  it('parses an ISO string', () => {
    const ms = parseTimestampMs('2024-01-01T00:00:00.000Z');
    expect(typeof ms).toBe('number');
    expect(ms).toBeGreaterThan(0);
  });
  it('returns null for null, undefined, and empty string', () => {
    expect(parseTimestampMs(null)).toBeNull();
    expect(parseTimestampMs(undefined)).toBeNull();
    expect(parseTimestampMs('')).toBeNull();
  });
  it('returns null for a negative number', () => expect(parseTimestampMs(-1)).toBeNull());
});

// ── computeQuoteRemaining — countdown ────────────────────────────────────────

describe('computeQuoteRemaining — countdown', () => {
  const BASE = 1_700_000_000_000; // arbitrary fixed epoch

  it('returns the correct remainingSeconds when well inside the window', () => {
    const expiresAtMs = BASE + 60_000; // 60 s from now
    const { remainingSeconds, timeState } = computeQuoteRemaining(expiresAtMs, BASE, 0);
    expect(remainingSeconds).toBe(60);
    expect(timeState).toBe('fresh');
  });

  it('ticks down: remainingSeconds decreases as nowMs advances', () => {
    const expiresAtMs = BASE + 60_000;
    const at0 = computeQuoteRemaining(expiresAtMs, BASE, 0);
    const at10 = computeQuoteRemaining(expiresAtMs, BASE + 10_000, 0);
    const at30 = computeQuoteRemaining(expiresAtMs, BASE + 30_000, 0);
    expect(at0.remainingSeconds).toBe(60);
    expect(at10.remainingSeconds).toBe(50);
    expect(at30.remainingSeconds).toBe(30);
  });

  it('applies clockOffsetMs when computing remaining time', () => {
    const expiresAtMs = BASE + 60_000;
    // Server is 5 s ahead of local clock
    const { remainingSeconds } = computeQuoteRemaining(expiresAtMs, BASE, 5_000);
    expect(remainingSeconds).toBe(55);
  });

  it('returns remainingSeconds = 0 and timeState expired when expiresAtMs is null', () => {
    const result = computeQuoteRemaining(null, BASE, 0);
    expect(result.remainingMs).toBe(0);
    expect(result.remainingSeconds).toBe(0);
    expect(result.timeState).toBe('expired');
  });
});

// ── computeQuoteRemaining — expiry transition ─────────────────────────────────

describe('computeQuoteRemaining — expiry transition', () => {
  const BASE = 1_700_000_000_000;

  it('transitions to "expiring" at the EXPIRING_THRESHOLD_SECONDS boundary', () => {
    const expiresAtMs = BASE + EXPIRING_THRESHOLD_SECONDS * 1_000;
    const { timeState } = computeQuoteRemaining(expiresAtMs, BASE, 0);
    expect(timeState).toBe('expiring');
  });

  it('stays "fresh" one second before the expiring boundary', () => {
    const expiresAtMs = BASE + (EXPIRING_THRESHOLD_SECONDS + 1) * 1_000;
    const { timeState } = computeQuoteRemaining(expiresAtMs, BASE, 0);
    expect(timeState).toBe('fresh');
  });

  it('reports "expired" once now reaches expiresAtMs', () => {
    const expiresAtMs = BASE + 60_000;
    const { timeState } = computeQuoteRemaining(expiresAtMs, BASE + 60_000, 0);
    expect(timeState).toBe('expired');
  });

  it('reports "expired" past the deadline', () => {
    const expiresAtMs = BASE + 60_000;
    const { timeState, remainingMs } = computeQuoteRemaining(expiresAtMs, BASE + 90_000, 0);
    expect(timeState).toBe('expired');
    expect(remainingMs).toBe(0);
  });
});

// ── computeQuoteRemaining — disabled pay when expired ────────────────────────

describe('disabled pay when expired', () => {
  const BASE = 1_700_000_000_000;

  /**
   * The component disables the Pay button when `timeState === 'expired'` and
   * `evaluated.expiresAtMs !== null` and `!refreshing`.  We verify that
   * `computeQuoteRemaining` reliably produces `timeState === 'expired'` for
   * those conditions.
   */
  it('returns expired state when the quote has lapsed — pay must be disabled', () => {
    const expiresAtMs = BASE + 1_000; // 1 s validity
    // Check at exactly the expiry moment
    const result = computeQuoteRemaining(expiresAtMs, BASE + 1_000, 0);
    expect(result.timeState).toBe('expired');
  });

  it('returns fresh state inside validity — pay should be enabled', () => {
    const expiresAtMs = BASE + 90_000; // 90 s validity
    const result = computeQuoteRemaining(expiresAtMs, BASE, 0);
    expect(result.timeState).toBe('fresh');
  });
});

// ── computeQuoteRemaining — fake timers (interval simulation) ─────────────────

describe('countdown with fake timers', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('simulates a 60-second countdown ticking to zero', () => {
    const start = Date.now();
    const expiresAtMs = start + 60_000;

    // At t=0 fresh
    expect(computeQuoteRemaining(expiresAtMs, start, 0).timeState).toBe('fresh');

    vi.advanceTimersByTime(30_000);
    const mid = Date.now(); // fake timers advance Date.now
    expect(computeQuoteRemaining(expiresAtMs, mid, 0).remainingSeconds).toBe(30);

    vi.advanceTimersByTime(30_000);
    const end = Date.now();
    expect(computeQuoteRemaining(expiresAtMs, end, 0).timeState).toBe('expired');
  });
});

// ── evaluateQuote ─────────────────────────────────────────────────────────────

describe('evaluateQuote', () => {
  it('parses a well-formed quote', () => {
    const result = evaluateQuote({
      amountNgn: '1000',
      feeNgn: '20',
      rate: '1500',
      totalNgn: '1020',
      expiresAt: 1_700_000_060_000,
      serverTime: 1_700_000_000_000,
    });
    expect(result.hasMissingFields).toBe(false);
    expect(result.totalMismatch).toBe(false);
    expect(result.amountKobo).toBe(100_000n);
    expect(result.feeKobo).toBe(2_000n);
    expect(result.totalKobo).toBe(102_000n);
  });

  it('flags hasMissingFields when expiresAt is absent', () => {
    const result = evaluateQuote({ amountNgn: '1000', feeNgn: '20', rate: '1500' });
    expect(result.hasMissingFields).toBe(true);
    expect(result.expiresAtMs).toBeNull();
  });

  it('flags totalMismatch when anchor total disagrees', () => {
    const result = evaluateQuote({
      amountNgn: '1000',
      feeNgn: '20',
      rate: '1500',
      totalNgn: '1100', // wrong: should be 1020
      expiresAt: 1_700_000_060_000,
    });
    expect(result.totalMismatch).toBe(true);
  });
});

// ── buildEstimatedQuote ───────────────────────────────────────────────────────

describe('buildEstimatedQuote', () => {
  it('sets expiresAt to nowMs + DEFAULT_QUOTE_TTL_MS', () => {
    const nowMs = 1_700_000_000_000;
    const quote = buildEstimatedQuote(10_000_000n, 1500, nowMs);
    expect(quote.expiresAt).toBe(nowMs + DEFAULT_QUOTE_TTL_MS);
  });

  it('total equals amount plus fee exactly', () => {
    const nowMs = 1_700_000_000_000;
    const quote = buildEstimatedQuote(10_000_000n, 1500, nowMs);
    const amount = parseNgnToKobo(quote.amountNgn);
    const fee = parseNgnToKobo(quote.feeNgn);
    const total = parseNgnToKobo(quote.totalNgn);
    expect(amount).not.toBeNull();
    expect(fee).not.toBeNull();
    expect(total).not.toBeNull();
    expect(total).toBe(amount! + fee!);
  });

  it('produces a quote that evaluates without missing fields', () => {
    const nowMs = 1_700_000_000_000;
    const quote = buildEstimatedQuote(10_000_000n, 1500, nowMs);
    const result = evaluateQuote(quote);
    expect(result.hasMissingFields).toBe(false);
  });

  it('quote is fresh at nowMs and expired after DEFAULT_QUOTE_TTL_MS', () => {
    const nowMs = 1_700_000_000_000;
    const quote = buildEstimatedQuote(10_000_000n, 1500, nowMs);
    const expiresAtMs = parseTimestampMs(quote.expiresAt);
    expect(computeQuoteRemaining(expiresAtMs, nowMs, 0).timeState).toBe('fresh');
    expect(computeQuoteRemaining(expiresAtMs, nowMs + DEFAULT_QUOTE_TTL_MS, 0).timeState).toBe('expired');
  });
});
