import { describe, expect, it } from 'vitest';
import {
  arbiterDraftKey,
  caseTimeline,
  clearArbiterDraft,
  deadlineMs,
  disputeSlaStatus,
  hoursLeft,
  nairaToUsdcStroops,
  openDisputeReminders,
  outcomePreview,
  readArbiterDraft,
  sha256Hex,
  slaBreached,
  sortAndFilterQueue,
  writeArbiterDraft,
  type OutcomeInput,
} from './disputes';
import type { DisputeView } from './types';

const A = 80_000_000n; // 8 USDC claimed
const P = 8_000_000n; // 0.8 USDC per unit

describe('outcomePreview', () => {
  it('pays the supplier everything on release and the buyer everything on refund-pool', () => {
    expect(outcomePreview(A, P, { kind: 'ReleaseToSupplier' })).toEqual({ buyer: 0n, supplier: A });
    expect(outcomePreview(A, P, { kind: 'RefundPool' })).toEqual({ buyer: A, supplier: 0n });
  });
  it('refunds units at the final price, capped at the claim', () => {
    expect(outcomePreview(A, P, { kind: 'RefundMember', units: 6 })).toEqual({ buyer: 48_000_000n, supplier: 32_000_000n });
    expect(outcomePreview(A, P, { kind: 'RefundMember', units: 99 })).toEqual({ buyer: A, supplier: 0n });
    expect(outcomePreview(A, P, { kind: 'RefundMember', units: -3 })).toEqual({ buyer: 0n, supplier: A });
  });
  it('splits by basis points with the remainder to the supplier, never losing a stroop', () => {
    const r = outcomePreview(10n, P, { kind: 'Split', bp: 3333 });
    expect(r.buyer + r.supplier).toBe(10n);
    expect(r.buyer).toBe(3n);
    expect(outcomePreview(A, P, { kind: 'Split', bp: 99_999 }).buyer).toBe(A); // clamped to 100%
  });
});

describe('outcome totals', () => {
  const cases: OutcomeInput[] = [
    { kind: 'ReleaseToSupplier' },
    { kind: 'RefundMember', units: 3 },
    { kind: 'RefundMember', units: 50 },
    { kind: 'Split', bp: 0 },
    { kind: 'Split', bp: 5000 },
    { kind: 'Split', bp: 10_000 },
    { kind: 'RefundPool' },
  ];
  it('always adds up to the claimed amount for every outcome', () => {
    for (const c of cases) {
      const r = outcomePreview(A, P, c);
      expect(r.buyer + r.supplier).toBe(A);
    }
  });
  it('gives a 50% split an even share', () => {
    expect(outcomePreview(A, P, { kind: 'Split', bp: 5000 })).toEqual({ buyer: 40_000_000n, supplier: 40_000_000n });
  });
});

describe('sha256Hex', () => {
  it('matches the standard SHA-256 test vectors', async () => {
    expect(await sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});

describe('helpers', () => {
  it('counts hours to the SLA and stops at zero', () => {
    const now = Date.UTC(2026, 9, 5, 10);
    expect(hoursLeft(new Date(now + 90 * 60_000), now)).toBe(2);
    expect(hoursLeft(new Date(now - 1000), now)).toBe(0);
  });
  it('previews USDC for naira prices, rounding down like the server', () => {
    expect(nairaToUsdcStroops(1500n, 1500)).toBe(10_000_000n);
    expect(nairaToUsdcStroops(1n, 3)).toBe(3_333_333n);
  });
});

const row = (id: string, claimedAmount: string, msToSla: number, reasonCode?: string): DisputeView =>
  ({ id, poolId: 'p', opener: 'o', state: 'OPEN', claimedAmount, openedAt: '', slaDueAt: '', msToSla, reasonCode }) as DisputeView;

describe('arbiter queue', () => {
  const queue = [row('1', '5', 7_200_000, 'Damaged'), row('2', '20', -3_600_000, 'Short'), row('3', '12', 1_000, 'Damaged')];

  it('flags breached SLAs', () => {
    expect(slaBreached({ msToSla: -1 })).toBe(true);
    expect(slaBreached({ msToSla: 0 })).toBe(true);
    expect(slaBreached({ msToSla: 1 })).toBe(false);
  });
  it('sorts by SLA with the most overdue and soonest first', () => {
    expect(sortAndFilterQueue(queue, { sort: 'sla' }).map((d) => d.id)).toEqual(['2', '3', '1']);
  });
  it('sorts by value, largest claim first', () => {
    expect(sortAndFilterQueue(queue, { sort: 'value' }).map((d) => d.id)).toEqual(['2', '3', '1']);
  });
  it('filters by reason code and keeps the sort', () => {
    expect(sortAndFilterQueue(queue, { sort: 'sla', reason: 'Damaged' }).map((d) => d.id)).toEqual(['3', '1']);
    expect(sortAndFilterQueue(queue, { sort: 'sla', reason: 'Other' })).toEqual([]);
  });
  it('does not mutate the input order', () => {
    sortAndFilterQueue(queue, { sort: 'value' });
    expect(queue.map((d) => d.id)).toEqual(['1', '2', '3']);
  });
});

describe('queue deadline order', () => {
  const now = Date.parse('2026-11-10T12:00:00Z');
  const due = (id: string, slaDueAt: string, msToSla = 0): DisputeView => ({ id, poolId: 'p', opener: 'o', state: 'OPEN', claimedAmount: '1', openedAt: '', slaDueAt, msToSla }) as DisputeView;
  it('uses the fixed deadline, not a time-left figure that may be stale', () => {
    const rows = [due('late', '2026-11-12T12:00:00Z', 1), due('soon', '2026-11-10T13:00:00Z', 999_999_999)];
    expect(sortAndFilterQueue(rows, { sort: 'sla' }, now).map((d) => d.id)).toEqual(['soon', 'late']);
  });
  it('puts passed deadlines first and breaks ties by id', () => {
    const rows = [due('b', '2026-11-11T12:00:00Z'), due('a', '2026-11-11T12:00:00Z'), due('over', '2026-11-09T12:00:00Z')];
    expect(sortAndFilterQueue(rows, { sort: 'sla' }, now).map((d) => d.id)).toEqual(['over', 'a', 'b']);
  });
  it('falls back to time left when there is no deadline', () => {
    expect(deadlineMs({ slaDueAt: '', msToSla: 60_000 }, now)).toBe(now + 60_000);
  });
});

describe('caseTimeline', () => {
  it('orders events oldest first with a stable order for equal times', () => {
    const events = [
      { id: 'c', at: '2026-11-10T10:00:00Z', label: 'Dispute opened' },
      { id: 'b', at: '2026-11-09T10:00:00Z', label: 'Delivered' },
      { id: 'a', at: '2026-11-10T10:00:00Z', label: 'Evidence added' },
    ];
    expect(caseTimeline(events).map((e) => e.id)).toEqual(['b', 'a', 'c']);
  });
});

describe('arbiter decision draft storage', () => {
  function memoryStorage() {
    const store = new Map<string, string>();
    return {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    };
  }

  it('saves, restores, and clears a draft keyed by dispute id', () => {
    const storage = memoryStorage();
    expect(readArbiterDraft('d-42', storage)).toBeNull();
    writeArbiterDraft('d-42', { kind: 'Split', units: 1, pct: 35, reasoning: 'Partial delivery verified', updatedAt: 1000 }, storage);
    expect(storage.getItem(arbiterDraftKey('d-42'))).toBeTruthy();
    expect(readArbiterDraft('d-42', storage)).toEqual({
      kind: 'Split',
      units: 1,
      pct: 35,
      reasoning: 'Partial delivery verified',
      updatedAt: 1000,
    });
    expect(readArbiterDraft('d-other', storage)).toBeNull();

    clearArbiterDraft('d-42', storage);
    expect(readArbiterDraft('d-42', storage)).toBeNull();
  });

  it('ignores corrupted JSON or invalid outcome values and handles storage failures safely', () => {
    const storage = memoryStorage();
    storage.setItem(arbiterDraftKey('d-bad'), '{not-json');
    expect(readArbiterDraft('d-bad', storage)).toBeNull();

    storage.setItem(arbiterDraftKey('d-inv'), JSON.stringify({ kind: 'BadOutcome', reasoning: 'Keep me', pct: 'NaN' }));
    expect(readArbiterDraft('d-inv', storage)).toEqual({ reasoning: 'Keep me' });

    const broken = {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('quota'); },
      removeItem: () => { throw new Error('blocked'); },
    };
    expect(() => writeArbiterDraft('d-1', { kind: 'RefundPool', units: 1, pct: 50, reasoning: 'Test note', updatedAt: 1 }, broken)).not.toThrow();
    expect(readArbiterDraft('d-1', broken)).toBeNull();
    expect(() => clearArbiterDraft('d-1', broken)).not.toThrow();
  });
});

describe('disputeSlaStatus', () => {
  const now = Date.parse('2026-11-10T12:00:00Z');
  const dueAt = (hours: number) => new Date(now + hours * 3_600_000).toISOString();

  it('classifies on_time, due_soon, and overdue states accurately', () => {
    expect(disputeSlaStatus({ slaDueAt: dueAt(24), msToSla: 24 * 3_600_000 }, now)).toMatchObject({
      state: 'on_time',
      hoursRemaining: 24,
    });
    expect(disputeSlaStatus({ slaDueAt: dueAt(12), msToSla: 12 * 3_600_000 }, now)).toMatchObject({
      state: 'due_soon',
      hoursRemaining: 12,
    });
    expect(disputeSlaStatus({ slaDueAt: dueAt(2), msToSla: 2 * 3_600_000 }, now)).toMatchObject({
      state: 'due_soon',
      hoursRemaining: 2,
    });
    expect(disputeSlaStatus({ slaDueAt: dueAt(-1), msToSla: -3_600_000 }, now)).toMatchObject({
      state: 'overdue',
      hoursRemaining: 0,
    });
  });

  it('treats explicit non-positive msToSla or past slaDueAt as overdue', () => {
    expect(disputeSlaStatus({ slaDueAt: dueAt(10), msToSla: 0 }, now).state).toBe('overdue');
    expect(disputeSlaStatus({ slaDueAt: dueAt(-2), msToSla: 60_000 }, now).state).toBe('overdue');
  });

  it('sorts open dispute reminders by nearest deadline first and excludes closed disputes', () => {
    const items = [
      { id: 'd-closed', state: 'RESOLVED' as const, slaDueAt: dueAt(-5), msToSla: -1000 },
      { id: 'd-later', state: 'OPEN' as const, slaDueAt: dueAt(24), msToSla: 24 * 3_600_000 },
      { id: 'd-overdue', state: 'OPEN' as const, slaDueAt: dueAt(-2), msToSla: -7_200_000 },
      { id: 'd-soon', state: 'OPEN' as const, slaDueAt: dueAt(3), msToSla: 3 * 3_600_000 },
    ];
    expect(openDisputeReminders(items, now).map((d) => d.id)).toEqual(['d-overdue', 'd-soon', 'd-later']);
  });
});
