import { describe, expect, it } from 'vitest';
import { checkParam, draftIsValid, formatParamDiff, normalizeParamHistory, paramChanges, proposalHref, sortParamHistory, type ParamHistoryEntry, type ParamSpec } from './params';

const fee: ParamSpec = { key: 'fee', label: 'Platform fee', value: 200, min: 0, max: 500, unit: 'bps' };
const window_: ParamSpec = { key: 'window', label: 'Window', value: 7, min: 1, max: 30, unit: 'days' };

describe('checkParam', () => {
  it('accepts values inside the hard caps, including the edges', () => {
    expect(checkParam(fee, '0')).toEqual({ ok: true, value: 0 });
    expect(checkParam(fee, ' 500 ')).toEqual({ ok: true, value: 500 });
  });
  it('rejects values past either cap', () => {
    expect(checkParam(fee, '501')).toEqual({ ok: false, error: 'ABOVE_CAP' });
    expect(checkParam(window_, '0')).toEqual({ ok: false, error: 'BELOW_CAP' });
  });
  it('rejects empty and non-numeric input', () => {
    expect(checkParam(fee, '')).toEqual({ ok: false, error: 'NOT_A_NUMBER' });
    expect(checkParam(fee, 'abc')).toEqual({ ok: false, error: 'NOT_A_NUMBER' });
    expect(checkParam(fee, 'Infinity')).toEqual({ ok: false, error: 'NOT_A_NUMBER' });
  });
});

describe('paramChanges', () => {
  it('lists only valid fields whose value differs from the current one', () => {
    const changes = paramChanges([fee, window_], { fee: '300', window: '7' });
    expect(changes).toEqual([{ key: 'fee', label: 'Platform fee', unit: 'bps', from: 200, to: 300 }]);
  });
  it('leaves out invalid edits so they are never proposed', () => {
    expect(paramChanges([fee], { fee: '900' })).toEqual([]);
  });
});

describe('draftIsValid', () => {
  it('is false as soon as one edited field is out of range', () => {
    expect(draftIsValid([fee, window_], { fee: '300', window: '7' })).toBe(true);
    expect(draftIsValid([fee, window_], { fee: '300', window: '31' })).toBe(false);
  });
});

describe('parameter change history helpers', () => {
  const entries: ParamHistoryEntry[] = [
    {
      id: 'h1',
      proposalId: 'prop-1',
      status: 'EXECUTED',
      changedAt: '2026-10-01T10:00:00Z',
      changes: [{ key: 'fee', from: 150, to: 200 }],
    },
    {
      id: 'h2',
      proposalId: 'prop-2',
      proposalUrl: 'https://governance.example/proposals/2',
      status: 'PROPOSED',
      changedAt: '2026-10-05T10:00:00Z',
      changes: [{ key: 'window', from: 14, to: 7 }],
    },
  ];

  it('normalizes array and wrapped payloads safely', () => {
    expect(normalizeParamHistory(entries)).toHaveLength(2);
    expect(normalizeParamHistory({ history: entries })).toHaveLength(2);
    expect(normalizeParamHistory({ params: [] })).toEqual([]);
    expect(normalizeParamHistory(null)).toEqual([]);
  });

  it('sorts history newest first without mutating input', () => {
    const sorted = sortParamHistory(entries);
    expect(sorted.map((e) => e.id)).toEqual(['h2', 'h1']);
    expect(entries.map((e) => e.id)).toEqual(['h1', 'h2']);
  });

  it('formats diffs using matching spec metadata and computes delta', () => {
    expect(formatParamDiff({ key: 'fee', from: 150, to: 200 }, [fee, window_])).toEqual({
      label: 'Platform fee',
      unit: 'bps',
      from: 150,
      to: 200,
      delta: 50,
    });
    expect(formatParamDiff({ key: 'custom', label: 'Cap', unit: 'USD', from: 100, to: 40 })).toEqual({
      label: 'Cap',
      unit: 'USD',
      from: 100,
      to: 40,
      delta: -60,
    });
  });

  it('builds safe proposal links and rejects unsafe schemes', () => {
    expect(proposalHref({ proposalId: 'p 1' })).toBe('/admin/params/proposals/p%201');
    expect(proposalHref({ proposalId: 'p2', proposalUrl: 'https://governance.example/p/2' })).toBe('https://governance.example/p/2');
    expect(proposalHref({ proposalId: 'p3', proposalUrl: 'javascript:alert(1)' })).toBe('/admin/params/proposals/p3');
  });
});
