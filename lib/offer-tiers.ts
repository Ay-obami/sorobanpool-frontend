export interface OfferTierInput { minUnits: number; priceNaira: number }
export interface OfferTierValidation { valid: boolean; errors: string[] }

/** Rules shared by offer entry, preview, and submission. */
export function validateOfferTiers(tiers: readonly OfferTierInput[]): OfferTierValidation {
  const errors: string[] = [];
  if (tiers.length === 0) return { valid: false, errors: ['Add at least one pricing tier.'] };
  if (tiers[0]?.minUnits !== 1) errors.push('The first tier must start at 1 unit.');
  for (const [index, tier] of tiers.entries()) {
    if (!Number.isInteger(tier.minUnits) || tier.minUnits < 1) errors.push(`Tier ${index + 1} must start at a whole number of units.`);
    if (!Number.isFinite(tier.priceNaira) || tier.priceNaira <= 0) errors.push(`Tier ${index + 1} must have a price greater than ₦0.`);
    const previous = tiers[index - 1];
    if (previous && tier.minUnits <= previous.minUnits) errors.push('Tier minimums must increase in order.');
    if (previous && tier.priceNaira > previous.priceNaira) errors.push('Higher-volume tiers cannot cost more per unit.');
  }
  return { valid: errors.length === 0, errors: [...new Set(errors)] };
}

/** Rows to mark invalid in the editor: a bad minimum or price, or a row that breaks the order of the one before. */
export function invalidTierIndexes(tiers: readonly OfferTierInput[]): Set<number> {
  const bad = new Set<number>();
  tiers.forEach((tier, i) => {
    const previous = tiers[i - 1];
    if (!Number.isInteger(tier.minUnits) || tier.minUnits < 1 || (i === 0 && tier.minUnits !== 1)) bad.add(i);
    if (!Number.isFinite(tier.priceNaira) || tier.priceNaira <= 0) bad.add(i);
    if (previous && (tier.minUnits <= previous.minUnits || tier.priceNaira > previous.priceNaira)) bad.add(i);
  });
  return bad;
}

/** Integer naira per unit, rounded up so the total is not understated. */
export function calculateUnitPrice(total: string, units: string): { unitPrice: bigint; remainder: bigint } | null {
  if (!/^\d+$/.test(total) || !/^\d+$/.test(units)) return null;
  const amount = BigInt(total), count = BigInt(units);
  if (count <= 0n || amount <= 0n) return null;
  const remainder = amount % count;
  return { unitPrice: amount / count + (remainder ? 1n : 0n), remainder };
}
