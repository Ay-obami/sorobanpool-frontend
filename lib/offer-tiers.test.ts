import { describe, expect, it } from 'vitest';
import { invalidTierIndexes, validateOfferTiers } from './offer-tiers';

describe('validateOfferTiers', () => {
  it('accepts ordered decreasing price breaks', () => expect(validateOfferTiers([{ minUnits: 1, priceNaira: 1500 }, { minUnits: 100, priceNaira: 1400 }]).valid).toBe(true));
  it('rejects invalid ordering and prices', () => {
    const result = validateOfferTiers([{ minUnits: 10, priceNaira: 1500 }, { minUnits: 10, priceNaira: 1600 }]);
    expect(result.valid).toBe(false);
    expect(result.errors).toEqual(expect.arrayContaining(['The first tier must start at 1 unit.', 'Tier minimums must increase in order.', 'Higher-volume tiers cannot cost more per unit.']));
  });
  it('rejects empty and zero-priced tiers', () => {
    expect(validateOfferTiers([]).valid).toBe(false);
    expect(validateOfferTiers([{ minUnits: 1, priceNaira: 0 }]).valid).toBe(false);
  });
});

describe('invalidTierIndexes', () => {
  it('marks nothing for ordered tiers', () => expect(invalidTierIndexes([{ minUnits: 1, priceNaira: 1500 }, { minUnits: 100, priceNaira: 1400 }]).size).toBe(0));
  it('marks a row priced above the one before it', () => {
    expect([...invalidTierIndexes([{ minUnits: 1, priceNaira: 1500 }, { minUnits: 50, priceNaira: 1600 }])]).toEqual([1]);
  });
  it('marks a row whose minimum does not increase', () => {
    expect([...invalidTierIndexes([{ minUnits: 1, priceNaira: 1500 }, { minUnits: 1, priceNaira: 1400 }])]).toEqual([1]);
  });
  it('marks a first tier that does not start at 1', () => expect(invalidTierIndexes([{ minUnits: 5, priceNaira: 1500 }]).has(0)).toBe(true));
});
