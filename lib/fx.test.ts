import { describe, expect, it } from 'vitest';
import { FX_DIVERGENCE_LIMIT, hasDiverged, nairaToUsd, rateDivergence } from './fx';

describe('nairaToUsd', () => {
  it('converts at the given rate', () => expect(nairaToUsd(1500, 1500)).toBe(1));
  it('returns null when the rate is missing or invalid', () => {
    expect(nairaToUsd(1500, null)).toBeNull();
    expect(nairaToUsd(1500, 0)).toBeNull();
    expect(nairaToUsd(1500, Number.NaN)).toBeNull();
  });
  it('returns null for a negative or non-finite price', () => {
    expect(nairaToUsd(-1, 1500)).toBeNull();
    expect(nairaToUsd(Number.POSITIVE_INFINITY, 1500)).toBeNull();
  });
});

describe('rate divergence', () => {
  it('measures the move relative to the rate the supplier saw', () => expect(rateDivergence(1000, 1050)).toBeCloseTo(0.05));
  it('allows a move up to the limit', () => expect(hasDiverged(1000, 1000 * (1 + FX_DIVERGENCE_LIMIT))).toBe(false));
  it('blocks a move past the limit, up or down', () => {
    expect(hasDiverged(1000, 1030)).toBe(true);
    expect(hasDiverged(1000, 970)).toBe(true);
  });
  it('does not block while either rate is unknown', () => {
    expect(hasDiverged(null, 1000)).toBe(false);
    expect(hasDiverged(1000, null)).toBe(false);
  });
});
