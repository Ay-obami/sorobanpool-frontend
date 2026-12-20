import { describe, expect, it } from 'vitest';
import {
  invalidTierIndexes,
  validateOfferTiers,
  type OfferTierInput,
} from './offer-tiers';

describe('validateOfferTiers (table tests)', () => {
  it.each<{
    caseName: string;
    tiers: OfferTierInput[];
    expectedValid: boolean;
    expectedErrors: string[];
  }>([
    {
      caseName: 'empty tier list',
      tiers: [],
      expectedValid: false,
      expectedErrors: ['Add at least one pricing tier.'],
    },
    {
      caseName: 'single valid tier starting at 1',
      tiers: [{ minUnits: 1, priceNaira: 1500 }],
      expectedValid: true,
      expectedErrors: [],
    },
    {
      caseName: 'maximum scale (50 strictly decreasing tiers)',
      tiers: Array.from({ length: 50 }, (_, idx) => ({
        minUnits: idx === 0 ? 1 : idx * 25,
        priceNaira: 5000 - idx * 50,
      })),
      expectedValid: true,
      expectedErrors: [],
    },
    {
      caseName: 'flat price across volume tiers is allowed',
      tiers: [
        { minUnits: 1, priceNaira: 1500 },
        { minUnits: 50, priceNaira: 1500 },
        { minUnits: 200, priceNaira: 1500 },
      ],
      expectedValid: true,
      expectedErrors: [],
    },
    {
      caseName: 'first tier does not start at 1',
      tiers: [{ minUnits: 5, priceNaira: 1500 }],
      expectedValid: false,
      expectedErrors: ['The first tier must start at 1 unit.'],
    },
    {
      caseName: 'non-monotonic minUnits (duplicate/decreasing)',
      tiers: [
        { minUnits: 1, priceNaira: 1500 },
        { minUnits: 100, priceNaira: 1400 },
        { minUnits: 100, priceNaira: 1300 },
      ],
      expectedValid: false,
      expectedErrors: ['Tier minimums must increase in order.'],
    },
    {
      caseName: 'non-monotonic priceNaira (higher tier costs more)',
      tiers: [
        { minUnits: 1, priceNaira: 1500 },
        { minUnits: 100, priceNaira: 1550 },
      ],
      expectedValid: false,
      expectedErrors: ['Higher-volume tiers cannot cost more per unit.'],
    },
    {
      caseName: 'fractional minUnits rounding/integer rejection',
      tiers: [
        { minUnits: 1, priceNaira: 1500 },
        { minUnits: 10.5, priceNaira: 1400 },
      ],
      expectedValid: false,
      expectedErrors: ['Tier 2 must start at a whole number of units.'],
    },
    {
      caseName: 'sub-cent floating-point rounding near boundary',
      tiers: [
        { minUnits: 1, priceNaira: 1500.004 },
        { minUnits: 10, priceNaira: 1499.996 },
      ],
      expectedValid: true,
      expectedErrors: [],
    },
    {
      caseName: 'zero, negative, and non-finite prices',
      tiers: [
        { minUnits: 1, priceNaira: 0 },
        { minUnits: 10, priceNaira: -50 },
        { minUnits: 20, priceNaira: Number.POSITIVE_INFINITY },
      ],
      expectedValid: false,
      expectedErrors: [
        'Tier 1 must have a price greater than ₦0.',
        'Tier 2 must have a price greater than ₦0.',
        'Tier 3 must have a price greater than ₦0.',
      ],
    },
  ])('validates $caseName', ({ tiers, expectedValid, expectedErrors }) => {
    const result = validateOfferTiers(tiers);
    expect(result.valid).toBe(expectedValid);
    if (expectedErrors.length === 0) {
      expect(result.errors).toEqual([]);
    } else {
      expect(result.errors).toEqual(expect.arrayContaining(expectedErrors));
    }
  });
});

describe('invalidTierIndexes (table tests)', () => {
  it.each<{
    caseName: string;
    tiers: OfferTierInput[];
    expectedIndexes: number[];
  }>([
    {
      caseName: 'empty tier list',
      tiers: [],
      expectedIndexes: [],
    },
    {
      caseName: 'single valid tier',
      tiers: [{ minUnits: 1, priceNaira: 1500 }],
      expectedIndexes: [],
    },
    {
      caseName: 'maximum scale (25 valid decreasing tiers)',
      tiers: Array.from({ length: 25 }, (_, idx) => ({
        minUnits: idx === 0 ? 1 : idx * 10,
        priceNaira: 2000 - idx * 20,
      })),
      expectedIndexes: [],
    },
    {
      caseName: 'bad first minUnits and non-monotonic second tier',
      tiers: [
        { minUnits: 2, priceNaira: 1500 },
        { minUnits: 2, priceNaira: 1600 },
        { minUnits: 50, priceNaira: 1200 },
      ],
      expectedIndexes: [0, 1],
    },
    {
      caseName: 'fractional minUnits and rounding/price inversion',
      tiers: [
        { minUnits: 1, priceNaira: 1500 },
        { minUnits: 1.5, priceNaira: 1400 },
        { minUnits: 10, priceNaira: 1450 },
      ],
      expectedIndexes: [1, 2],
    },
    {
      caseName: 'NaN price flagged on affected row',
      tiers: [
        { minUnits: 1, priceNaira: 1500 },
        { minUnits: 20, priceNaira: Number.NaN },
      ],
      expectedIndexes: [1],
    },
  ])('returns expected indexes for $caseName', ({ tiers, expectedIndexes }) => {
    const indexes = [...invalidTierIndexes(tiers)].sort((a, b) => a - b);
    expect(indexes).toEqual(expectedIndexes);
  });
});
