/** Mirrors the contract math (sp_common::math) and the backend; parity-tested against pricing-vectors.json. */
export interface Tier {
  minUnits: number;
  unitPrice: bigint;
}

export function tierIndex(tiers: readonly Tier[], totalUnits: number): number | null {
  let found: number | null = null;
  tiers.forEach((t, i) => {
    if (totalUnits >= t.minUnits) found = i;
  });
  return found;
}

/** What a member pays per unit: the price of the tier the pool is in before their units. */
export function ceilingPrice(tiers: readonly Tier[], totalBefore: number): bigint {
  return tiers[tierIndex(tiers, totalBefore) ?? 0]!.unitPrice;
}

export const finalUnitPrice = ceilingPrice;

export function cumulativeAlloc(cumBefore: number, units: number, received: number, total: number): number {
  const hi = (BigInt(cumBefore + units) * BigInt(received)) / BigInt(total);
  const lo = (BigInt(cumBefore) * BigInt(received)) / BigInt(total);
  return Number(hi - lo);
}

export const refundFor = (paid: bigint, allocatedUnits: number, finalPrice: bigint): bigint => paid - BigInt(allocatedUnits) * finalPrice;

export interface PayPreview {
  /** The most the member pays now. */
  maxNow: bigint;
  /** Price per unit if the pool closed right after this commit. */
  expectedUnitPrice: bigint;
  /** Refund the member gets if the pool closes at that price. */
  expectedRefund: bigint;
  nextBreak: { unitsToGo: number; unitPrice: bigint } | null;
}

/** The "before you pay" numbers: max you pay now, and the refund you can expect if more people join. */
export function payPreview(tiers: readonly Tier[], totalUnits: number, units: number): PayPreview {
  const maxNow = ceilingPrice(tiers, totalUnits) * BigInt(units);
  const after = totalUnits + units;
  const expectedUnitPrice = finalUnitPrice(tiers, Math.max(after, tiers[0]!.minUnits));
  const next = tiers[(tierIndex(tiers, after) ?? -1) + 1];
  return {
    maxNow,
    expectedUnitPrice,
    expectedRefund: maxNow - expectedUnitPrice * BigInt(units),
    nextBreak: next ? { unitsToGo: next.minUnits - after, unitPrice: next.unitPrice } : null,
  };
}

/** Free bond (USDC base units, 7 decimals) below which the bond page suggests a top-up. Placeholder value. */
export const LOW_FREE_BOND_THRESHOLD = BigInt(10 * 1e7);

/** Amount to deposit to bring free bond back to the threshold, or null when free bond is enough. */
export function bondTopUpSuggestion(
  totalUnits: bigint,
  reservedUnits: bigint,
  minFreeUnits: bigint = LOW_FREE_BOND_THRESHOLD,
): bigint | null {
  const free = totalUnits - reservedUnits;
  return free < minFreeUnits ? minFreeUnits - free : null;
}
/** Share of maximum pool value (in basis points) required as supplier bond before publishing (10% = 1000 bps). */
export const OFFER_BOND_RATE_BPS = 1000n;

/**
 * Computes the supplier bond (in USDC stroops, 7 decimals) required to publish an offer.
 * Returns null when the FX rate is unavailable, or 0n when units/price are not yet positive.
 */
export function computeOfferRequiredBondStroops({
  maxUnits,
  maxUnitPriceNaira,
  ngnPerUsd,
  bondRateBps = OFFER_BOND_RATE_BPS,
}: {
  maxUnits: number;
  maxUnitPriceNaira: number;
  ngnPerUsd: number | null | undefined;
  bondRateBps?: bigint;
}): bigint | null {
  if (!ngnPerUsd || !Number.isFinite(ngnPerUsd) || ngnPerUsd <= 0) return null;
  if (!Number.isFinite(maxUnits) || maxUnits <= 0 || !Number.isFinite(maxUnitPriceNaira) || maxUnitPriceNaira <= 0) {
    return 0n;
  }
  const poolMaxNaira = maxUnits * maxUnitPriceNaira;
  const stroops = Math.ceil((poolMaxNaira * Number(bondRateBps) * 10_000_000) / (ngnPerUsd * 10_000));
  return BigInt(stroops);
}

/** Checks whether the supplier's free bond covers the required bond for an offer. */
export function checkOfferBondSufficiency(
  freeBondStroops: bigint,
  requiredBondStroops: bigint,
): { sufficient: boolean; shortfallStroops: bigint } {
  if (freeBondStroops >= requiredBondStroops) {
    return { sufficient: true, shortfallStroops: 0n };
  }
  return { sufficient: false, shortfallStroops: requiredBondStroops - freeBondStroops };
}
