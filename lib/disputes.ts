/** Pure helpers for the dispute screens. Amounts are USDC stroops (bigint). */
import { toStroops } from './format';
import type { DisputeView } from './types';

export type OutcomeKind = 'ReleaseToSupplier' | 'RefundMember' | 'Split' | 'RefundPool';

export interface OutcomeInput {
  kind: OutcomeKind;
  units?: number; // RefundMember
  bp?: number; // Split: basis points to the buyer side
}

/** What each side receives, mirroring the contract (disputes.resolve): the buyer-side share floors, the supplier gets the rest. */
export function outcomePreview(claimed: bigint, finalPrice: bigint, o: OutcomeInput): { buyer: bigint; supplier: bigint } {
  switch (o.kind) {
    case 'ReleaseToSupplier': return { buyer: 0n, supplier: claimed };
    case 'RefundPool': return { buyer: claimed, supplier: 0n };
    case 'RefundMember': {
      const buyer = BigInt(Math.max(0, o.units ?? 0)) * finalPrice;
      const capped = buyer > claimed ? claimed : buyer;
      return { buyer: capped, supplier: claimed - capped };
    }
    case 'Split': {
      const bp = BigInt(Math.min(10_000, Math.max(0, o.bp ?? 0)));
      const buyer = (claimed * bp) / 10_000n;
      return { buyer, supplier: claimed - buyer };
    }
  }
}

/** Hours left to decide, never negative. */
export const hoursLeft = (slaDueAt: string | Date, now: number): number => Math.max(0, Math.ceil((new Date(slaDueAt).getTime() - now) / 3_600_000));

/** USDC per unit shown to a supplier typing naira prices: floor, like the backend conversion. */
export function nairaToUsdcStroops(priceNgn: bigint, ngnPerUsd: number): bigint {
  const rate = BigInt(Math.round(ngnPerUsd * 1_000_000));
  return (priceNgn * 10_000_000n * 1_000_000n) / rate;
}

/** Reason codes a buyer can give when opening a dispute (same list as the report form). */
export const DISPUTE_REASONS = ['Short', 'WrongItem', 'Damaged', 'Quality', 'NotDelivered', 'Other'] as const;

export type QueueSort = 'sla' | 'value';

/** The decision time has passed: msToSla is missing or not positive. */
export const slaBreached = (d: Pick<DisputeView, 'msToSla'>): boolean => (d.msToSla ?? 0) <= 0;

/** When a dispute must be decided, in epoch ms. Uses the fixed deadline, and falls back to the time left when only that is known. */
export function deadlineMs(d: Pick<DisputeView, 'slaDueAt' | 'msToSla'>, now: number): number {
  const due = d.slaDueAt ? Date.parse(d.slaDueAt) : Number.NaN;
  return Number.isFinite(due) ? due : now + (d.msToSla ?? 0);
}

/**
 * Keep only the chosen reason (empty means all), then sort. `sla` puts the nearest response deadline first (passed
 * deadlines first); `value` puts the largest claim first. Sorting never changes the list passed in.
 */
export function sortAndFilterQueue(items: readonly DisputeView[], o: { sort: QueueSort; reason?: string }, now = Date.now()): DisputeView[] {
  const rows = items.filter((d) => !o.reason || d.reasonCode === o.reason);
  if (o.sort === 'value') {
    return rows.sort((a, b) => {
      const va = toStroops(a.claimedAmount);
      const vb = toStroops(b.claimedAmount);
      return va === vb ? 0 : va < vb ? 1 : -1;
    });
  }
  return rows.sort((a, b) => deadlineMs(a, now) - deadlineMs(b, now) || a.id.localeCompare(b.id));
}

/** Terms of the group buy the dispute is about. */
export interface CaseTerms {
  title: string;
  supplier?: string;
  totalUnits?: number;
  finalUnitPrice?: string | null;
  deliveryTerms?: string;
}

/** One thing that happened in the case, with a ready-to-show label. */
export interface CaseEvent {
  id: string;
  at: string;
  label: string;
}

/** What one party wrote about the dispute. */
export interface CaseStatement {
  id: string;
  party: 'opener' | 'supplier' | 'organizer';
  at: string;
  text: string;
}

/** Oldest first. Events with the same time keep a stable order by id. */
export function caseTimeline(events: readonly CaseEvent[]): CaseEvent[] {
  return [...events].sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id.localeCompare(b.id));
}

/** One item of dispute evidence. `party` says whose submission it is (opener, supplier or organizer). */
export interface EvidenceItem {
  id: string;
  kind: string;
  mime: string;
  createdAt: string;
  party?: 'opener' | 'supplier' | 'organizer';
}

/** One chronological list across all parties. Items with the same time keep a stable order by id. */
export function evidenceTimeline<T extends EvidenceItem>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id.localeCompare(b.id));
}

/** SHA-256 of the reasoning note as lowercase hex. This fingerprint is what goes on-chain with the decision. */
export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export type DisputeSlaState = 'on_time' | 'due_soon' | 'overdue';

export interface DisputeSlaReminder {
  state: DisputeSlaState;
  hoursRemaining: number;
  dueAtMs: number;
}

/**
 * Classifies a dispute's response deadline into `on_time`, `due_soon`, or `overdue`.
 * Respects an explicit non-positive `msToSla` from the server as well as elapsed `slaDueAt`.
 */
export function disputeSlaStatus(
  d: Pick<DisputeView, 'slaDueAt' | 'msToSla'>,
  now: number = Date.now(),
  dueSoonHours: number = 12,
): DisputeSlaReminder {
  const dueAtMs = deadlineMs(d, now);
  const explicitBreach = d.msToSla !== undefined && d.msToSla <= 0;
  if (explicitBreach || dueAtMs <= now) {
    return { state: 'overdue', hoursRemaining: 0, dueAtMs };
  }
  const hoursRemaining = hoursLeft(new Date(dueAtMs), now);
  const state: DisputeSlaState = hoursRemaining <= dueSoonHours ? 'due_soon' : 'on_time';
  return { state, hoursRemaining, dueAtMs };
}

/** Returns OPEN disputes ordered by nearest or most-overdue response deadline first. */
export function openDisputeReminders<T extends Pick<DisputeView, 'id' | 'state' | 'slaDueAt' | 'msToSla'>>(
  disputes: readonly T[],
  now: number = Date.now(),
): T[] {
  return disputes
    .filter((d) => d.state === 'OPEN')
    .sort((a, b) => deadlineMs(a, now) - deadlineMs(b, now) || a.id.localeCompare(b.id));
}
